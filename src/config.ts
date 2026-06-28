import os from "node:os";
import path from "node:path";
import type { AgentName } from "./types.js";

export const HOME = os.homedir();

/** Root dir for modeluse's own data. Override with MODELUSE_HOME (used in tests). */
export const APP_DIR = process.env.MODELUSE_HOME
  ? path.resolve(process.env.MODELUSE_HOME)
  : path.join(HOME, ".modeluse");

export const PROVIDERS_FILE = path.join(APP_DIR, "providers.json");
export const STATE_FILE = path.join(APP_DIR, "state.json");
export const BACKUPS_DIR = path.join(APP_DIR, "backups");

/** Per-agent config directory. Each overridable for tests. */
export function agentDir(agent: AgentName): string {
  const base = process.env[`MODELUSE_${agent.toUpperCase()}_DIR`];
  if (base) return path.resolve(base);
  switch (agent) {
    case "claude":
      return path.join(HOME, ".claude");
    case "codex":
      return path.join(HOME, ".codex");
    case "pi":
      return path.join(HOME, ".pi", "agent");
  }
}

/** Config files modeluse manages for each agent. */
export function agentFiles(agent: AgentName): string[] {
  const dir = agentDir(agent);
  switch (agent) {
    case "claude":
      return [path.join(dir, "settings.json")];
    case "codex":
      return [path.join(dir, "config.toml"), path.join(dir, "auth.json")];
    case "pi":
      return [path.join(dir, "settings.json"), path.join(dir, "models.json")];
  }
}

export const AGENT_LABELS: Record<AgentName, string> = {
  claude: "Claude Code",
  codex: "Codex",
  pi: "pi",
};
