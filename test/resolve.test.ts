import { describe, it, expect } from "vitest";
import { resolveForAgent, incompatReason } from "../src/resolve.js";
import type { Provider } from "../src/types.js";

const anthropic: Provider = {
  name: "p",
  baseUrl: "https://x",
  api: "anthropic-messages",
  auth: "bearer",
  apiKey: "k",
  model: "m",
};

const openai: Provider = { ...anthropic, api: "openai-completions" };
const responses: Provider = { ...anthropic, api: "openai-responses" };

describe("resolveForAgent — protocol compatibility", () => {
  it("claude accepts anthropic-messages only", () => {
    expect(resolveForAgent(anthropic, "claude")?.api).toBe("anthropic-messages");
    expect(resolveForAgent(openai, "claude")).toBeNull();
    expect(resolveForAgent(responses, "claude")).toBeNull();
  });

  it("codex accepts openai-* only", () => {
    expect(resolveForAgent(anthropic, "codex")).toBeNull();
    expect(resolveForAgent(openai, "codex")?.api).toBe("openai-completions");
    expect(resolveForAgent(responses, "codex")?.api).toBe("openai-responses");
  });

  it("pi accepts any protocol", () => {
    expect(resolveForAgent(anthropic, "pi")?.api).toBe("anthropic-messages");
    expect(resolveForAgent(openai, "pi")?.api).toBe("openai-completions");
    expect(resolveForAgent(responses, "pi")?.api).toBe("openai-responses");
  });
});

describe("resolveForAgent — overrides", () => {
  it("applies per-agent endpoint overrides without affecting other agents", () => {
    const p: Provider = {
      ...anthropic,
      agents: {
        codex: { api: "openai-completions", baseUrl: "https://o/v1", model: "gpt" },
      },
    };
    const r = resolveForAgent(p, "codex");
    expect(r?.api).toBe("openai-completions");
    expect(r?.baseUrl).toBe("https://o/v1");
    expect(r?.model).toBe("gpt");
    // claude still uses the provider default
    expect(resolveForAgent(p, "claude")?.api).toBe("anthropic-messages");
  });

  it("incompatReason mentions the needed protocol", () => {
    expect(incompatReason(anthropic, "codex")).toContain("openai");
    expect(incompatReason(openai, "claude")).toContain("anthropic-messages");
  });
});
