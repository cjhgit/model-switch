import type { AgentName, Resolved } from "../types.js";
import { agentFiles } from "../config.js";
import { fileExists, readJson, writeJson } from "../store.js";
import type { AgentModule, AgentCurrent, ApplyContext, ApplyResult } from "./common.js";
import { which } from "./common.js";

// pi supports every wire protocol. Custom providers live in
// ~/.pi/agent/models.json; the active one is pinned in settings.json.

export function readCurrent(): AgentCurrent {
  const files = agentFiles("pi");
  const settingsFile = files[0]!;
  const modelsFile = files[1]!;
  const settings = readJson<Record<string, unknown>>(settingsFile, {});
  const models = readJson<{ providers?: Record<string, unknown> }>(modelsFile, {
    providers: {},
  });
  const dp = settings.defaultProvider as string | undefined;
  const dm = settings.defaultModel as string | undefined;
  const prov = dp ? (models.providers?.[dp] as Record<string, unknown> | undefined) : undefined;
  const detail = prov
    ? `api: ${prov.api}${prov.authHeader ? " (bearer)" : ""}`
    : undefined;
  return {
    installed: fileExists(settingsFile) || fileExists(modelsFile) || which("pi"),
    configured: !!prov,
    model: dm,
    provider: dp,
    baseUrl: prov?.baseUrl as string | undefined,
    detail,
  };
}

export function apply(r: Resolved, ctx: ApplyContext): ApplyResult {
  const files = agentFiles("pi");
  const settingsFile = files[0]!;
  const modelsFile = files[1]!;
  const name = ctx.provider.name;

  const models = readJson<{ providers: Record<string, unknown> }>(modelsFile, {
    providers: {},
  });
  models.providers = models.providers ?? {};
  const modelsList: { id: string }[] = [{ id: r.model }];
  if (r.smallModel && r.smallModel !== r.model) {
    modelsList.push({ id: r.smallModel });
  }
  models.providers[name] = {
    baseUrl: r.baseUrl,
    api: r.api,
    apiKey: r.apiKey,
    authHeader: r.auth === "bearer",
    models: modelsList,
  };
  writeJson(modelsFile, models);

  const settings = readJson<Record<string, unknown>>(settingsFile, {});
  settings.defaultProvider = name;
  settings.defaultModel = r.model;
  writeJson(settingsFile, settings);

  return { written: [settingsFile, modelsFile] };
}

const module: AgentModule = { name: "pi" as AgentName, readCurrent, apply };
export default module;
