import fs from "node:fs";
import path from "node:path";
import type {
  AgentName,
  Provider,
  ProvidersFile,
  StateFile,
} from "./types.js";
import { BACKUPS_DIR, PROVIDERS_FILE, STATE_FILE } from "./config.js";
import { slug } from "./util.js";

// ---------- low-level file IO ----------

export function readJson<T>(file: string, fallback: T): T {
  try {
    const raw = fs.readFileSync(file, "utf8");
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", "utf8");
}

export function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

export function writeText(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, "utf8");
}

export function fileExists(file: string): boolean {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

// ---------- providers.json ----------

export function emptyProviders(): ProvidersFile {
  return { version: 1, providers: {} };
}

export function loadProviders(): ProvidersFile {
  const data = readJson<ProvidersFile | null>(PROVIDERS_FILE, null);
  if (!data) return emptyProviders();
  if (!data.providers || typeof data.providers !== "object") {
    return { version: data.version ?? 1, providers: {} };
  }
  return data as ProvidersFile;
}

export function saveProviders(data: ProvidersFile): void {
  writeJson(PROVIDERS_FILE, data);
}

export function getProvider(name: string): Provider | undefined {
  return loadProviders().providers[name];
}

export function upsertProvider(p: Provider): void {
  const data = loadProviders();
  data.providers[p.name] = p;
  saveProviders(data);
}

export function removeProvider(name: string): boolean {
  const data = loadProviders();
  if (!data.providers[name]) return false;
  delete data.providers[name];
  saveProviders(data);
  return true;
}

export function listProviders(): Provider[] {
  return Object.values(loadProviders().providers).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
}

// ---------- state.json ----------

export function emptyState(): StateFile {
  return { version: 1, active: {} };
}

export function loadState(): StateFile {
  const data = readJson<StateFile | null>(STATE_FILE, null);
  if (!data) return emptyState();
  if (!data.active) data.active = {};
  return data;
}

export function saveState(state: StateFile): void {
  writeJson(STATE_FILE, state);
}

export function setActive(agent: AgentName, providerName: string | null): void {
  const state = loadState();
  if (providerName) state.active[agent] = providerName;
  else delete state.active[agent];
  saveState(state);
}

// ---------- backups ----------

/**
 * Copy the given existing config files into a timestamped backup dir.
 * Returns the backup dir path (or null if nothing existed).
 */
export function backupFiles(
  agent: AgentName,
  files: string[],
  tag: string,
): string | null {
  const ts = new Date()
    .toISOString()
    .replace(/[:.]/g, "-")
    .replace("T", "_")
    .slice(0, 19);
  const dir = path.join(BACKUPS_DIR, `${ts}__${agent}__${slug(tag)}`);
  let wrote = false;
  for (const f of files) {
    if (!fileExists(f)) continue;
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(f, path.join(dir, path.basename(f)));
    wrote = true;
  }
  return wrote ? dir : null;
}

/** Name a normalized provider before storing. */
export function normalizeName(raw: string): string {
  const s = slug(raw);
  if (!s) throw new Error(`invalid provider name: ${raw}`);
  return s;
}
