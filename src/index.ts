#!/usr/bin/env node
import { Command } from "commander";
import pc from "picocolors";
import { input, select, password } from "@inquirer/prompts";

import * as cfg from "./config.js";
import {
  AGENT_LABELS,
  APP_DIR,
  BACKUPS_DIR,
  PROVIDERS_FILE,
  STATE_FILE,
  agentFiles,
} from "./config.js";
import {
  ALL_AGENTS,
  type AgentName,
  type ApiType,
  type AuthStyle,
  type Provider,
  type SyncResult,
} from "./types.js";
import { resolveForAgent, incompatReason } from "./resolve.js";
import { probe } from "./probe.js";
import {
  getProvider,
  listProviders,
  loadState,
  normalizeName,
  removeProvider,
  upsertProvider,
  fileExists,
} from "./store.js";
import { syncProvider } from "./sync.js";
import { readAgentCurrent } from "./agents/index.js";
import { log, prettyJson, trimSlash } from "./util.js";
import fs from "node:fs";
import path from "node:path";

const program = new Command();
program
  .name("modeluse")
  .description(
    "Model switcher: register providers and sync one across Claude Code, Codex and pi — with pre-switch validation.",
  )
  .version("0.1.0");

const isTTY = process.stdin.isTTY;

// ---------------------------- helpers ----------------------------

function activeSet(): Set<string> {
  return new Set(Object.values(loadState().active).filter(Boolean) as string[]);
}

function parseAgents(raw: string): AgentName[] {
  const parts = raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean) as AgentName[];
  const bad = parts.filter((p) => !ALL_AGENTS.includes(p));
  if (bad.length) {
    log.err(`unknown agent(s): ${bad.join(", ")} (valid: ${ALL_AGENTS.join(", ")})`);
    process.exit(2);
  }
  return parts;
}

function renderResults(results: SyncResult[]): void {
  for (const r of results) {
    const label = AGENT_LABELS[r.agent].padEnd(12);
    if (r.status === "ok") {
      const w = r.written?.length ? `${r.written.length} file(s)` : "validated";
      log.ok(`${pc.bold(label)} ${pc.green("ok")}      ${r.probe?.detail ?? w}`);
    } else if (r.status === "skipped") {
      log.warn(`${pc.bold(label)} ${pc.yellow("skipped")}  ${r.reason ?? ""}`);
    } else {
      log.err(`${pc.bold(label)} ${pc.red("failed")}  ${r.reason ?? ""}`);
      log.dim(`            config NOT changed for ${AGENT_LABELS[r.agent]}`);
    }
  }
}

function exitFor(results: SyncResult[]): never {
  const failed = results.filter((r) => r.status === "failed");
  process.exit(failed.length ? 1 : 0);
}

// ---------------------------- add ----------------------------

const apiChoices: { value: ApiType; name: string }[] = [
  { value: "anthropic-messages", name: "anthropic-messages  (Claude Code proxies, Anthropic-compatible)" },
  { value: "openai-completions", name: "openai-completions  (OpenAI Chat Completions; most compatible)" },
  { value: "openai-responses", name: "openai-responses   (OpenAI Responses API)" },
];

interface AddOpts {
  baseUrl?: string;
  api?: ApiType;
  key?: string;
  model?: string;
  smallModel?: string;
  auth?: AuthStyle;
  label?: string;
  claudeModel?: string;
  claudeSmallModel?: string;
  codexBaseUrl?: string;
  codexApi?: ApiType;
  codexModel?: string;
  piModel?: string;
  force?: boolean;
}

async function collectProvider(nameArg: string | undefined, o: AddOpts): Promise<Provider> {
  const existing = nameArg ? getProvider(normalizeName(nameArg)) : undefined;

  const name = normalizeName(
    nameArg ??
      (isTTY
        ? await input({ message: "provider name (e.g. glm, openrouter):", default: existing?.name ?? "" })
        : ""),
  );

  const baseUrl = trimSlash(
    o.baseUrl ??
      (isTTY
        ? await input({ message: "base URL:", default: existing?.baseUrl ?? "" })
        : ""),
  );
  if (!baseUrl) throw new Error("base URL is required");

  const api =
    o.api ??
    (isTTY
      ? ((await select({
          message: "wire protocol:",
          choices: apiChoices,
          default: existing?.api,
        })) as ApiType)
      : existing?.api);
  if (!api) throw new Error("api is required");

  const key =
    o.key ??
    (isTTY && !existing
      ? await password({ message: "API key:", mask: "*" })
      : existing?.apiKey);
  if (!key) throw new Error("API key is required");

  const model =
    o.model ??
    (isTTY
      ? await input({ message: "primary model id:", default: existing?.model ?? "" })
      : existing?.model);
  if (!model) throw new Error("model is required");

  const smallModel =
    o.smallModel ??
    (isTTY && !existing
      ? (await input({ message: "small/cheap model id (optional, Enter to skip):", default: "" })).trim() || undefined
      : existing?.smallModel);

  const auth =
    o.auth ??
    existing?.auth ??
    (isTTY
      ? ((await select({
          message: "auth style:",
          choices: [
            { value: "bearer", name: "bearer   (Authorization: Bearer — most proxies)" },
            { value: "apikey", name: "apikey   (x-api-key — native Anthropic)" },
          ],
          default: "bearer",
        })) as AuthStyle)
      : "bearer");

  const label = o.label ?? existing?.label;

  const agents: NonNullable<Provider["agents"]> = existing?.agents ?? {};

  // Per-agent overrides (optional). These make a provider work across protocols,
  // e.g. an Anthropic-native proxy that also exposes an OpenAI endpoint for Codex.
  if (o.claudeModel) (agents.claude ??= {}).model = o.claudeModel;
  if (o.claudeSmallModel) (agents.claude ??= {}).smallModel = o.claudeSmallModel;
  if (o.codexBaseUrl) (agents.codex ??= {}).baseUrl = trimSlash(o.codexBaseUrl);
  if (o.codexApi) (agents.codex ??= {}).api = o.codexApi;
  if (o.codexModel) (agents.codex ??= {}).model = o.codexModel;
  if (o.piModel) (agents.pi ??= {}).model = o.piModel;

  const provider: Provider = {
    name,
    label,
    baseUrl,
    api,
    auth,
    apiKey: key,
    model,
    smallModel: smallModel || undefined,
    agents: Object.keys(agents).length ? agents : undefined,
  };
  return provider;
}

program
  .command("add [name]")
  .description("register or update a provider (interactive if flags omitted on a TTY)")
  .option("-b, --base-url <url>")
  .option("-a, --api <type>", "anthropic-messages | openai-completions | openai-responses")
  .option("-k, --key <key>", "API key")
  .option("-m, --model <id>", "primary model id")
  .option("--small-model <id>")
  .option("--auth <style>", "bearer | apikey")
  .option("--label <text>")
  .option("--claude-model <id>")
  .option("--claude-small-model <id>")
  .option("--codex-base-url <url>")
  .option("--codex-api <type>")
  .option("--codex-model <id>")
  .option("--pi-model <id>")
  .action(async (nameArg: string | undefined, opts: AddOpts) => {
    const provider = await collectProvider(nameArg, opts);
    const existed = !!getProvider(provider.name);
    upsertProvider(provider);
    log.ok(`${existed ? "updated" : "added"} provider ${pc.bold(provider.name)}`);
    log.dim(`next: ${pc.cyan(`modeluse use ${provider.name}`)}`);
  });

// ---------------------------- list ----------------------------

program
  .command("list")
  .alias("ls")
  .description("list registered providers")
  .option("--json", "machine-readable output")
  .action((opts: { json?: boolean }) => {
    const providers = listProviders();
    if (opts.json) {
      console.log(prettyJson(providers));
      return;
    }
    if (!providers.length) {
      log.warn("no providers yet. Add one with: modeluse add");
      return;
    }
    const active = activeSet();
    for (const p of providers) {
      const mark = active.has(p.name) ? pc.green("*") : " ";
      const head = `${mark} ${pc.bold(p.name.padEnd(16))}`;
      const sub = pc.dim(
        `${p.api.padEnd(20)} ${p.model.padEnd(22)} ${p.baseUrl}`,
      );
      console.log(`${head} ${sub}`);
    }
    log.dim(`(* = active for some agent)  ${providers.length} provider(s)`);
  });

// ---------------------------- show ----------------------------

program
  .command("show <name>")
  .description("show a provider's resolved config per agent")
  .action((name: string) => {
    const p = getProvider(normalizeName(name));
    if (!p) {
      log.err(`no provider named ${name}`);
      process.exit(1);
    }
    console.log(prettyJson(p));
    console.log(pc.dim("\nresolved per agent:"));
    for (const a of ALL_AGENTS) {
      const r = resolveForAgent(p, a);
      if (!r) {
        console.log(`  ${a.padEnd(8)} ${pc.yellow("skip")}  ${incompatReason(p, a)}`);
        continue;
      }
      console.log(
        `  ${a.padEnd(8)} ${pc.green("ok")}    ${r.api.padEnd(18)} ${r.model.padEnd(20)} ${r.baseUrl}`,
      );
    }
  });

// ---------------------------- remove ----------------------------

program
  .command("remove <name>")
  .alias("rm")
  .description("remove a provider (does not change agent configs)")
  .action((name: string) => {
    if (removeProvider(normalizeName(name))) {
      log.ok(`removed ${name}`);
    } else {
      log.err(`no provider named ${name}`);
      process.exit(1);
    }
  });

// ---------------------------- use (the main event) ----------------------------

interface UseOpts {
  agent?: string;
  force?: boolean;
  dryRun?: boolean;
  strict?: boolean;
  json?: boolean;
  timeout?: string;
}

program
  .command("use <name>")
  .description("switch an agent (or all agents) to a provider, validating first")
  .option("-A, --agent <a,b>", "only these agents (claude,codex,pi)")
  .option("-f, --force", "skip validation (dangerous)")
  .option("-n, --dry-run", "validate + show plan, write nothing")
  .option("--strict", "abort all writes if any target fails")
  .option("--json", "machine-readable output")
  .option("-t, --timeout <ms>", "per-request timeout in ms")
  .action(async (name: string, opts: UseOpts) => {
    const p = getProvider(normalizeName(name));
    if (!p) {
      log.err(`no provider named ${name}. Try: modeluse list`);
      process.exit(1);
    }
    const agents = opts.agent ? parseAgents(opts.agent) : undefined;

    if (!opts.json) {
      log.info(`switching to ${pc.bold(p.name)} (${p.api} @ ${p.baseUrl})`);
      if (opts.force) log.warn("--force: skipping validation (you are on your own)");
      if (opts.dryRun) log.info("dry-run: no files will be written");
    }

    const results = await syncProvider(p, {
      agents,
      force: opts.force,
      dryRun: opts.dryRun,
      strict: opts.strict,
      timeoutMs: opts.timeout ? Number(opts.timeout) : undefined,
    });

    if (opts.json) {
      console.log(
        prettyJson({ provider: p.name, dryRun: !!opts.dryRun, results }),
      );
    } else {
      renderResults(results);
      const okCount = results.filter((r) => r.status === "ok").length;
      const written = results.filter((r) => r.status === "ok" && r.written?.length).length;
      if (!opts.dryRun) {
        log.dim(`${okCount} target(s) ok, ${written} agent(s) updated`);
      }
    }
    exitFor(results);
  });

// ---------------------------- validate ----------------------------

program
  .command("validate <name>")
  .description("probe a provider's endpoints without changing configs")
  .option("-A, --agent <a,b>")
  .option("-t, --timeout <ms>")
  .action(async (name: string, opts: { agent?: string; timeout?: string }) => {
    const p = getProvider(normalizeName(name));
    if (!p) {
      log.err(`no provider named ${name}`);
      process.exit(1);
    }
    const agents = opts.agent ? parseAgents(opts.agent) : [...ALL_AGENTS];
    let anyFail = false;
    for (const a of agents) {
      const r = resolveForAgent(p, a);
      if (!r) {
        log.warn(`${pc.bold(AGENT_LABELS[a].padEnd(12))} skip   ${incompatReason(p, a)}`);
        continue;
      }
      const pr = await probe(r, opts.timeout ? Number(opts.timeout) : undefined);
      if (pr.ok) log.ok(`${pc.bold(AGENT_LABELS[a].padEnd(12))} ${pr.detail}`);
      else {
        anyFail = true;
        log.err(`${pc.bold(AGENT_LABELS[a].padEnd(12))} ${pr.detail}`);
      }
    }
    process.exit(anyFail ? 1 : 0);
  });

// ---------------------------- current ----------------------------

program
  .command("current")
  .description("show what each agent is configured to use right now")
  .option("--json")
  .action((opts: { json?: boolean }) => {
    const state = loadState();
    const rows = ALL_AGENTS.map((a) => {
      const cur = readAgentCurrent(a);
      return {
        agent: a,
        label: AGENT_LABELS[a],
        installed: cur.installed,
        configured: cur.configured,
        model: cur.model,
        provider: cur.provider,
        baseUrl: cur.baseUrl,
        modeluseActive: state.active[a] ?? null,
        detail: cur.detail,
      };
    });
    if (opts.json) {
      console.log(prettyJson(rows));
      return;
    }
    for (const r of rows) {
      const inst = r.installed ? pc.green("installed") : pc.dim("not found");
      const tag =
        r.modeluseActive && r.configured
          ? pc.cyan(`[modeluse: ${r.modeluseActive}]`)
          : r.configured
            ? pc.yellow("[manual]")
            : pc.dim("[unset]");
      const model = r.model ? pc.bold(r.model) : pc.dim("?");
      const where = r.baseUrl ?? r.provider ?? "";
      console.log(`${pc.bold(r.label.padEnd(12))} ${inst.padEnd(0)}  ${tag}  ${model}  ${pc.dim(where)}`);
      if (r.detail) log.dim(`              ${r.detail}`);
    }
  });

// ---------------------------- doctor ----------------------------

program
  .command("doctor")
  .description("inspect agent installation, config locations and current models")
  .option("--json")
  .action((opts: { json?: boolean }) => {
    const state = loadState();
    const providers = listProviders();
    const data = {
      appDir: APP_DIR,
      providersFile: PROVIDERS_FILE,
      stateFile: STATE_FILE,
      backupsDir: BACKUPS_DIR,
      providers: providers.length,
      agents: ALL_AGENTS.map((a) => {
        const cur = readAgentCurrent(a);
        return {
          agent: a,
          label: AGENT_LABELS[a],
          installed: cur.installed,
          dir: cfg.agentDir(a),
          files: agentFiles(a),
          model: cur.model,
          provider: cur.provider,
          baseUrl: cur.baseUrl,
          modeluseActive: state.active[a] ?? null,
        };
      }),
    };
    if (opts.json) {
      console.log(prettyJson(data));
      return;
    }
    log.info(`modeluse home: ${pc.cyan(APP_DIR)}`);
    log.dim(`providers: ${providers.length}   backups: ${BACKUPS_DIR}`);
    for (const a of data.agents) {
      const status = a.installed ? pc.green("found") : pc.dim("not found");
      const model = a.model ? pc.bold(a.model) : pc.dim("?");
      console.log(
        `${pc.bold(a.label.padEnd(12))} ${status}   ${model}  ${pc.dim(a.baseUrl ?? a.provider ?? "")}`,
      );
      for (const f of a.files) {
        const exists = fileExists(f) ? pc.green("✓") : pc.dim("·");
        console.log(`              ${exists} ${f}`);
      }
    }
  });

// ---------------------------- edit ----------------------------

program
  .command("edit <name>")
  .description("update fields on an existing provider (same flags as add)")
  .option("-b, --base-url <url>")
  .option("-a, --api <type>")
  .option("-k, --key <key>")
  .option("-m, --model <id>")
  .option("--small-model <id>")
  .option("--auth <style>")
  .option("--label <text>")
  .option("--claude-model <id>")
  .option("--claude-small-model <id>")
  .option("--codex-base-url <url>")
  .option("--codex-api <type>")
  .option("--codex-model <id>")
  .option("--pi-model <id>")
  .option("--clear-overrides", "drop all per-agent overrides")
  .action(async (name: string, opts: AddOpts & { clearOverrides?: boolean }) => {
    const existing = getProvider(normalizeName(name));
    if (!existing) {
      log.err(`no provider named ${name}`);
      process.exit(1);
    }
    const updated = await collectProvider(name, { ...existing, ...opts });
    if (opts.clearOverrides) updated.agents = undefined;
    else if (!updated.agents && existing.agents) updated.agents = existing.agents;
    upsertProvider(updated);
    log.ok(`updated provider ${pc.bold(updated.name)}`);
  });

// ---------------------------- restore ----------------------------

program
  .command("restore [agent]")
  .description("restore the latest modeluse backup for an agent (or all)")
  .action((agentArg?: string) => {
    const state = loadState();
    const agents: AgentName[] = agentArg
      ? parseAgents(agentArg)
      : ALL_AGENTS;
    let did = false;
    for (const a of agents) {
      const dir = state.backups?.[a];
      if (!dir || !fs.existsSync(dir)) {
        log.warn(`${pc.bold(AGENT_LABELS[a].padEnd(12))} no backup recorded`);
        continue;
      }
      const files = agentFiles(a);
      for (const f of files) {
        const base = path.basename(f);
        const src = path.join(dir, base);
        if (!fs.existsSync(src)) continue;
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.copyFileSync(src, f);
        log.ok(`${pc.bold(AGENT_LABELS[a].padEnd(12))} restored ${f}`);
        did = true;
      }
    }
    if (!did) process.exit(1);
  });

// ---------------------------- paths ----------------------------

program
  .command("paths")
  .description("print all file locations modeluse uses")
  .action(() => {
    console.log(prettyJson({
      appDir: APP_DIR,
      providersFile: PROVIDERS_FILE,
      stateFile: STATE_FILE,
      backupsDir: BACKUPS_DIR,
      agents: Object.fromEntries(
        ALL_AGENTS.map((a) => [a, { dir: cfg.agentDir(a), files: agentFiles(a) }]),
      ),
    }));
  });

program.parseAsync(process.argv).catch((e: unknown) => {
  const msg = e instanceof Error ? e.message : String(e);
  log.err(msg);
  process.exit(1);
});
