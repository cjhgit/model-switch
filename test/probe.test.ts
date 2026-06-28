import { describe, it, expect } from "vitest";
import {
  anthropicMessagesUrl,
  openaiChatUrl,
  openaiResponsesUrl,
} from "../src/probe.js";

describe("endpoint url builders", () => {
  it("anthropic-messages normalizes trailing slashes and /v1", () => {
    expect(anthropicMessagesUrl("https://a.com")).toBe("https://a.com/v1/messages");
    expect(anthropicMessagesUrl("https://a.com/v1")).toBe("https://a.com/v1/messages");
    expect(anthropicMessagesUrl("https://a.com/v1/messages")).toBe("https://a.com/v1/messages");
    expect(anthropicMessagesUrl("https://a.com/v1/")).toBe("https://a.com/v1/messages");
    expect(anthropicMessagesUrl("https://a.com/api/anthropic")).toBe("https://a.com/api/anthropic/v1/messages");
  });

  it("openai chat appends /chat/completions", () => {
    expect(openaiChatUrl("https://a.com/v1")).toBe("https://a.com/v1/chat/completions");
    expect(openaiChatUrl("https://a.com")).toBe("https://a.com/v1/chat/completions");
    expect(openaiChatUrl("https://a.com/v1/chat/completions")).toBe("https://a.com/v1/chat/completions");
  });

  it("openai responses appends /responses", () => {
    expect(openaiResponsesUrl("https://a.com/v1")).toBe("https://a.com/v1/responses");
    expect(openaiResponsesUrl("https://a.com")).toBe("https://a.com/v1/responses");
  });
});
