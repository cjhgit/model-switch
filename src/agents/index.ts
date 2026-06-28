import type { AgentName, Provider, Resolved } from "../types.js";
import claude from "./claude.js";
import codex from "./codex.js";
import pi from "./pi.js";
import type { AgentCurrent, AgentModule, ApplyContext } from "./common.js";

export const AGENT_MODULES: Record<AgentName, AgentModule> = {
  claude,
  codex,
  pi,
};

export function getAgentModule(agent: AgentName): AgentModule {
  return AGENT_MODULES[agent];
}

export function readAgentCurrent(agent: AgentName): AgentCurrent {
  return AGENT_MODULES[agent].readCurrent();
}

export function applyAgent(
  agent: AgentName,
  resolved: Resolved,
  ctx: ApplyContext,
): string[] {
  return AGENT_MODULES[agent].apply(resolved, ctx).written;
}

export type { AgentCurrent, ApplyContext, Provider };
