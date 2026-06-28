// Shared types for modeluse.

/** Wire protocol a provider speaks at its base URL. */
export type ApiType =
  | "anthropic-messages"
  | "openai-completions"
  | "openai-responses";

/** How the API key is sent in the HTTP request. */
export type AuthStyle = "bearer" | "apikey";

/** Supported coding agents. */
export type AgentName = "claude" | "codex" | "pi";

export const ALL_AGENTS: AgentName[] = ["claude", "codex", "pi"];

/** Per-agent override. Any unset field falls back to the provider default. */
export interface AgentOverride {
  baseUrl?: string;
  api?: ApiType;
  model?: string;
  smallModel?: string;
  auth?: AuthStyle;
  apiKey?: string;
}

/** A provider definition stored in providers.json. */
export interface Provider {
  /** Unique short id (lowercase, [a-z0-9_-]+). Used as pi provider key. */
  name: string;
  label?: string;
  baseUrl: string;
  api: ApiType;
  auth: AuthStyle;
  apiKey: string;
  /** Primary model id to switch each agent to. */
  model: string;
  /** Optional smaller/cheaper model (e.g. Claude Code's "haiku" slot). */
  smallModel?: string;
  /** Per-agent overrides for providers that expose different endpoints per protocol. */
  agents?: Partial<Record<AgentName, AgentOverride>>;
  notes?: string;
}

export interface ProvidersFile {
  version: number;
  providers: Record<string, Provider>;
}

/** Effective resolved config for one agent, after overrides + compatibility check. */
export interface Resolved {
  agent: AgentName;
  api: ApiType;
  baseUrl: string;
  apiKey: string;
  auth: AuthStyle;
  model: string;
  smallModel?: string;
}

/** Result of a validation probe. */
export interface ProbeResult {
  ok: boolean;
  status?: number;
  detail: string;
  /** Classification for nicer reporting. */
  kind?: "ok" | "auth" | "model" | "endpoint" | "network" | "unknown";
}

export interface ManagedState {
  codex?: { providerIds: string[]; authKeys: string[] };
}

export interface StateFile {
  version: number;
  /** agent -> currently active provider name (last successfully applied). */
  active: Partial<Record<AgentName, string>>;
  /** Tracks config entries modeluse created, so we can clean them up on re-switch. */
  managed?: ManagedState;
  /** agent -> latest backup directory. */
  backups?: Partial<Record<AgentName, string>>;
}

export interface SyncOptions {
  agents?: AgentName[];
  force?: boolean;
  dryRun?: boolean;
  strict?: boolean;
  timeoutMs?: number;
}

export type SyncStatus = "ok" | "skipped" | "failed";

export interface SyncResult {
  agent: AgentName;
  status: SyncStatus;
  reason?: string;
  probe?: ProbeResult;
  written?: string[];
}
