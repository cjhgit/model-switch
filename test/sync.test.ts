import { describe, it, expect } from "vitest";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import { syncProvider } from "../src/sync.js";
import { upsertProvider, getProvider, loadState } from "../src/store.js";
import { agentFiles } from "../src/config.js";
import { readJson } from "../src/store.js";
import { parse as parseToml } from "@iarna/toml";
import type { Provider } from "../src/types.js";

const root = path.join(os.tmpdir(), "modeluse-vitest");

function read(file: string): string {
  return fs.readFileSync(file, "utf8");
}

const anthropic: Provider = {
  name: "glm",
  label: "GLM",
  baseUrl: "https://open.bigmodel.cn/api/anthropic",
  api: "anthropic-messages",
  auth: "bearer",
  apiKey: "sk-glm-secret",
  model: "glm-5",
  smallModel: "glm-5-air",
};

const openai: Provider = {
  name: "myov",
  baseUrl: "https://api.openai.com/v1",
  api: "openai-completions",
  auth: "bearer",
  apiKey: "sk-ov",
  model: "gpt-4o-mini",
};

describe("syncProvider — force write (no network)", () => {
  it("writes claude + pi for an anthropic provider, skips codex", async () => {
    upsertProvider(anthropic);
    const results = await syncProvider(anthropic, { force: true });

    const byAgent = Object.fromEntries(results.map((r) => [r.agent, r.status]));
    expect(byAgent.claude).toBe("ok");
    expect(byAgent.pi).toBe("ok");
    expect(byAgent.codex).toBe("skipped");

    // claude settings
    const claude = readJson<Record<string, any>>(agentFiles("claude")[0]!, {});
    expect(claude.env.ANTHROPIC_BASE_URL).toBe(anthropic.baseUrl);
    expect(claude.env.ANTHROPIC_AUTH_TOKEN).toBe("sk-glm-secret");
    expect(claude.env.ANTHROPIC_MODEL).toBe("glm-5");
    expect(claude.env.ANTHROPIC_DEFAULT_HAIKU_MODEL).toBe("glm-5-air");

    // pi settings + models
    const piSettings = readJson<Record<string, any>>(agentFiles("pi")[0]!, {});
    expect(piSettings.defaultProvider).toBe("glm");
    expect(piSettings.defaultModel).toBe("glm-5");
    const piModels = readJson<Record<string, any>>(agentFiles("pi")[1]!, {});
    expect(piModels.providers.glm.api).toBe("anthropic-messages");
    expect(piModels.providers.glm.authHeader).toBe(true);

    // state tracks active
    expect(loadState().active.claude).toBe("glm");
    expect(getProvider("glm")!.apiKey).toBe("sk-glm-secret");
  });

  it("writes codex with correct wire_api and cleans up on re-switch", async () => {
    upsertProvider(openai);
    const r1 = await syncProvider(openai, { force: true, agents: ["codex"] });
    expect(r1[0]!.status).toBe("ok");

    const toml1 = parseToml(read(agentFiles("codex")[0]!)) as Record<string, any>;
    expect(toml1.model).toBe("gpt-4o-mini");
    expect(toml1.model_provider).toBe("modeluse_myov");
    expect(toml1.model_providers["modeluse_myov"].wire_api).toBe("chat");
    expect(toml1.model_providers["modeluse_myov"].env_key).toBe("MODELUSE_MYOV_API_KEY");

    const auth1 = readJson<Record<string, string>>(agentFiles("codex")[1]!, {});
    expect(auth1.MODELUSE_MYOV_API_KEY).toBe("sk-ov");

    // switch to a responses-style provider; old entry must be removed
    const openai2: Provider = { ...openai, name: "myov2", api: "openai-responses", model: "o3" };
    upsertProvider(openai2);
    await syncProvider(openai2, { force: true, agents: ["codex"] });

    const toml2 = parseToml(read(agentFiles("codex")[0]!)) as Record<string, any>;
    expect(toml2.model_provider).toBe("modeluse_myov2");
    expect(toml2.model_providers["modeluse_myov2"].wire_api).toBe("responses");
    expect(toml2.model_providers["modeluse_myov"]).toBeUndefined(); // cleaned up

    const auth2 = readJson<Record<string, string>>(agentFiles("codex")[1]!, {});
    expect(auth2.MODELUSE_MYOV_API_KEY).toBeUndefined();
    expect(auth2.MODELUSE_MYOV2_API_KEY).toBe("sk-ov");
  });
});
