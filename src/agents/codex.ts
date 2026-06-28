import { parse as parseToml, stringify as stringifyToml } from "@iarna/toml";
import type { AgentName } from "../types.js";
import type { Resolved } from "../types.js";
import { agentFiles } from "../config.js";
import { fileExists, readJson, readText, writeJson, writeText } from "../store.js";
import { slug } from "../util.js";
import type { AgentModule, AgentCurrent, ApplyContext, ApplyResult } from "./common.js";
import { safeUpper, which } from "./common.js";

// Codex speaks OpenAI only. Config in ~/.codex/config.toml, secrets in
// ~/.codex/auth.json keyed by the provider's env_key.

function providerId(name: string): string {
  return "modeluse_" + slug(name);
}
function envKey(name: string): string {
  return `MODELUSE_${safeUpper(name)}_API_KEY`;
}

export function readCurrent(): AgentCurrent {
  const tomlFile = agentFiles("codex")[0]!;
  const raw = readText(tomlFile);
  let model: string | undefined;
  let provider: string | undefined;
  if (raw) {
    try {
      const cfg = parseToml(raw) as Record<string, unknown>;
      model = cfg.model as string | undefined;
      provider = cfg.model_provider as string | undefined;
    } catch {
      // ignore malformed toml
    }
  }
  return {
    installed: fileExists(tomlFile) || which("codex"),
    configured: !!provider && provider.startsWith("modeluse_"),
    model,
    provider,
    detail: provider ? `provider: ${provider}` : undefined,
  };
}

export function apply(r: Resolved, ctx: ApplyContext): ApplyResult {
  const files = agentFiles("codex");
  const tomlFile = files[0]!;
  const authFile = files[1]!;
  const id = providerId(ctx.provider.name);
  const key = envKey(ctx.provider.name);

  const raw = readText(tomlFile) ?? "";
  let cfg: Record<string, any>;
  try {
    cfg = raw.trim() ? (parseToml(raw) as Record<string, any>) : {};
  } catch {
    // If the user has a broken config.toml, don't silently clobber it.
    throw new Error(
      `${tomlFile} is not valid TOML; refusing to overwrite. Fix it first.`,
    );
  }

  const providers =
    cfg.model_providers && typeof cfg.model_providers === "object"
      ? (cfg.model_providers as Record<string, any>)
      : {};
  const managed = ctx.managed.codex ?? { providerIds: [], authKeys: [] };
  // Remove providers/auth entries we added on previous switches.
  for (const old of managed.providerIds) {
    if (old !== id) delete providers[old];
  }

  providers[id] = {
    name: ctx.provider.label ?? ctx.provider.name,
    base_url: r.baseUrl,
    wire_api: r.api === "openai-responses" ? "responses" : "chat",
    env_key: key,
  };

  cfg.model = r.model;
  cfg.model_provider = id;
  cfg.model_providers = providers;
  writeText(tomlFile, stringifyToml(cfg).trimEnd() + "\n");

  const auth = readJson<Record<string, string>>(authFile, {});
  for (const old of managed.authKeys) if (old !== key) delete auth[old];
  auth[key] = r.apiKey;
  writeJson(authFile, auth);

  // Track only the current id/key so the next switch can clean it.
  ctx.managed.codex = { providerIds: [id], authKeys: [key] };
  return { written: [tomlFile, authFile] };
}

const module: AgentModule = { name: "codex" as AgentName, readCurrent, apply };
export default module;
