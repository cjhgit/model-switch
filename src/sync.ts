import type {
  AgentName,
  Provider,
  ProbeResult,
  Resolved,
  StateFile,
  SyncOptions,
  SyncResult,
} from "./types.js";
import { ALL_AGENTS } from "./types.js";
import { agentFiles } from "./config.js";
import { resolveForAgent, incompatReason } from "./resolve.js";
import { probe } from "./probe.js";
import { applyAgent } from "./agents/index.js";
import { backupFiles, loadState, saveState } from "./store.js";

/**
 * Switch a provider into the targeted agents, validating each before writing.
 *
 * Contract (why you can't brick yourself):
 *  - Every agent we *write* must first pass a real probe request. A failed
 *    probe means we skip that agent (never write a broken config).
 *  - If the agent currently running you is among the targets and its probe
 *    fails, it is simply not written -> it keeps its working config.
 *  - `--strict` makes any failure abort the whole switch (write nothing).
 *  - `--force` skips validation entirely (dangerous; write whatever).
 *  - `--dry-run` validates + reports, writes nothing.
 */
export async function syncProvider(
  provider: Provider,
  opts: SyncOptions,
): Promise<SyncResult[]> {
  const targets = opts.agents ?? [...ALL_AGENTS];
  const timeoutMs = opts.timeoutMs ?? 20_000;

  const results: SyncResult[] = [];

  for (const agent of targets) {
    const resolved = resolveForAgent(provider, agent);
    if (!resolved) {
      const explicitlyRequested = !!opts.agents;
      results.push({
        agent,
        status: explicitlyRequested ? "failed" : "skipped",
        reason: incompatReason(provider, agent),
      });
      continue;
    }

    let pr: ProbeResult;
    if (opts.force) {
      pr = { ok: true, kind: "ok", detail: "validation skipped (--force)" };
    } else {
      pr = await probe(resolved, timeoutMs);
    }

    results.push({
      agent,
      status: pr.ok ? "ok" : "failed",
      probe: pr,
      reason: pr.ok ? undefined : pr.detail,
    });
  }

  if (opts.dryRun) {
    return results;
  }

  if (opts.strict && results.some((r) => r.status === "failed")) {
    // Leave everything untouched; caller reports.
    return results;
  }

  // Persist only the validated agents.
  const state: StateFile = loadState();
  state.managed = state.managed ?? {};
  for (const r of results) {
    if (r.status !== "ok") continue;
    const resolved = resolveForAgent(provider, r.agent);
    if (!resolved) continue;

    const files = agentFiles(r.agent);
    const backupDir = backupFiles(r.agent, files, provider.name);
    if (backupDir) {
      state.backups = state.backups ?? {};
      state.backups[r.agent] = backupDir;
    }

    const written = applyAgent(r.agent, resolved, {
      provider,
      managed: state.managed!,
    });
    state.active[r.agent] = provider.name;
    r.written = written;
  }

  saveState(state);
  return results;
}
