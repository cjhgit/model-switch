import type {
  AgentName,
  ApiType,
  AuthStyle,
  Provider,
  Resolved,
} from "./types.js";
import { trimSlash } from "./util.js";

/**
 * Resolve the effective config for an agent, applying per-agent overrides and
 * enforcing protocol compatibility.
 *
 * Compatibility rules (these agents only speak one wire protocol):
 *  - claude  -> anthropic-messages only
 *  - codex   -> openai-completions (chat) or openai-responses only
 *  - pi      -> any
 *
 * Returns null when the agent cannot be driven by this provider (no compatible
 * protocol and no override). Callers treat that as "skip this agent".
 */
export function resolveForAgent(
  p: Provider,
  agent: AgentName,
): Resolved | null {
  const ov = p.agents?.[agent] ?? {};
  const api: ApiType = ov.api ?? p.api;
  const baseUrl = trimSlash(ov.baseUrl ?? p.baseUrl);
  const apiKey = ov.apiKey ?? p.apiKey;
  const auth: AuthStyle = ov.auth ?? p.auth;
  const model = ov.model ?? p.model;
  const smallModel = ov.smallModel ?? p.smallModel;

  if (agent === "claude" && api !== "anthropic-messages") return null;
  if (
    agent === "codex" &&
    api !== "openai-completions" &&
    api !== "openai-responses"
  ) {
    return null;
  }

  return { agent, api, baseUrl, apiKey, auth, model, smallModel };
}

/** Human-readable reason for incompatibility, for reporting. */
export function incompatReason(p: Provider, agent: AgentName): string {
  const api = p.agents?.[agent]?.api ?? p.api;
  const need =
    agent === "claude"
      ? "anthropic-messages"
      : agent === "codex"
        ? "openai-*"
        : "any";
  return `provider is ${api}, ${agent} needs ${need} (add an agents.${agent} override)`;
}
