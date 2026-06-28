import type { AgentName, Resolved } from "../types.js";
import { agentFiles } from "../config.js";
import { fileExists, readJson, writeJson } from "../store.js";
import type { AgentModule, AgentCurrent, ApplyContext, ApplyResult } from "./common.js";
import { which } from "./common.js";

// Claude Code speaks Anthropic Messages only. Routing is done entirely through
// env vars in ~/.claude/settings.json -> env.

export function readCurrent(): AgentCurrent {
  const file = agentFiles("claude")[0]!;
  const settings = readJson<Record<string, unknown>>(file, {});
  const env =
    settings.env && typeof settings.env === "object"
      ? (settings.env as Record<string, string>)
      : {};
  const detail = env.ANTHROPIC_AUTH_TOKEN
    ? "auth: Bearer (ANTHROPIC_AUTH_TOKEN)"
    : env.ANTHROPIC_API_KEY
      ? "auth: x-api-key (ANTHROPIC_API_KEY)"
      : undefined;
  return {
    installed: fileExists(file) || which("claude"),
    configured: !!env.ANTHROPIC_BASE_URL,
    model: env.ANTHROPIC_MODEL,
    provider: env.ANTHROPIC_BASE_URL,
    baseUrl: env.ANTHROPIC_BASE_URL,
    detail,
  };
}

export function apply(r: Resolved, _ctx: ApplyContext): ApplyResult {
  const file = agentFiles("claude")[0]!;
  const settings = readJson<Record<string, unknown>>(file, {});
  const env =
    settings.env && typeof settings.env === "object"
      ? (settings.env as Record<string, string>)
      : {};

  // Clear both auth slots so a stale token never lingers when switching style.
  delete env.ANTHROPIC_AUTH_TOKEN;
  delete env.ANTHROPIC_API_KEY;
  const tokenKey = r.auth === "bearer" ? "ANTHROPIC_AUTH_TOKEN" : "ANTHROPIC_API_KEY";
  env[tokenKey] = r.apiKey;
  env.ANTHROPIC_BASE_URL = r.baseUrl;
  env.ANTHROPIC_MODEL = r.model;
  env.ANTHROPIC_DEFAULT_SONNET_MODEL = r.model;
  env.ANTHROPIC_DEFAULT_OPUS_MODEL = r.model;
  env.ANTHROPIC_DEFAULT_HAIKU_MODEL = r.smallModel ?? r.model;

  settings.env = env;
  writeJson(file, settings);
  return { written: [file] };
}

const module: AgentModule = { name: "claude" as AgentName, readCurrent, apply };
export default module;
