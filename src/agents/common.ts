import { execSync } from "node:child_process";
import type { AgentName, ManagedState, Provider, Resolved } from "../types.js";

export interface ApplyResult {
  written: string[];
}

export interface ApplyContext {
  provider: Provider;
  /** Live managed-state object; codex mutates this. sync() persists it. */
  managed: ManagedState;
}

export interface AgentCurrent {
  /** CLI binary present or a config file exists. */
  installed: boolean;
  /** Looks like it is driven by modeluse. */
  configured: boolean;
  model?: string;
  provider?: string;
  baseUrl?: string;
  detail?: string;
}

export interface AgentModule {
  name: AgentName;
  readCurrent(): AgentCurrent;
  apply(r: Resolved, ctx: ApplyContext): ApplyResult;
}

export function which(cmd: string): boolean {
  try {
    execSync(`command -v ${cmd}`, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

export function safeUpper(s: string): string {
  return s
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}
