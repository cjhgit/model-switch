import type { ApiType, AuthStyle, ProbeResult, Resolved } from "./types.js";
import { trimSlash } from "./util.js";

/**
 * Build the concrete request URL + headers + minimal body for a 1-token "ping".
 * We send the smallest legal request the upstream understands so a real round
 * trip happens (auth + model + endpoint all exercised) without burning tokens.
 */
function buildRequest(r: Resolved): {
  url: string;
  headers: Record<string, string>;
  body: unknown;
} {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (r.api === "anthropic-messages") {
    headers["anthropic-version"] = "2023-06-01";
    if (r.auth === "bearer") headers["authorization"] = `Bearer ${r.apiKey}`;
    else headers["x-api-key"] = r.apiKey;
    return {
      url: anthropicMessagesUrl(r.baseUrl),
      headers,
      body: {
        model: r.model,
        max_tokens: 1,
        messages: [{ role: "user", content: "ping" }],
      },
    };
  }

  // openai family always uses Bearer
  headers["authorization"] = `Bearer ${r.apiKey}`;
  if (r.api === "openai-completions") {
    return {
      url: openaiChatUrl(r.baseUrl),
      headers,
      body: {
        model: r.model,
        max_tokens: 1,
        messages: [{ role: "user", content: "ping" }],
      },
    };
  }
  // openai-responses
  return {
    url: openaiResponsesUrl(r.baseUrl),
    headers,
    body: { model: r.model, input: "ping", max_output_tokens: 1 },
  };
}

export function anthropicMessagesUrl(baseUrl: string): string {
  const b = trimSlash(baseUrl);
  if (b.endsWith("/v1/messages")) return b;
  if (b.endsWith("/v1")) return `${b}/messages`;
  if (b.endsWith("/messages")) return b;
  return `${b}/v1/messages`;
}

export function openaiChatUrl(baseUrl: string): string {
  const b = trimSlash(baseUrl);
  if (b.endsWith("/chat/completions")) return b;
  if (b.endsWith("/v1")) return `${b}/chat/completions`;
  return `${b}/v1/chat/completions`;
}

export function openaiResponsesUrl(baseUrl: string): string {
  const b = trimSlash(baseUrl);
  if (b.endsWith("/responses")) return b;
  if (b.endsWith("/v1")) return `${b}/responses`;
  return `${b}/v1/responses`;
}

function classifyBody(text: string): "auth" | "model" | "unknown" {
  const t = text.toLowerCase();
  if (
    t.includes("invalid_api_key") ||
    t.includes("unauthorized") ||
    t.includes("authentication") ||
    t.includes("api key") ||
    t.includes("apikey")
  ) {
    return "auth";
  }
  if (t.includes("model") && (t.includes("not") || t.includes("invalid") || t.includes("does not exist"))) {
    return "model";
  }
  return "unknown";
}

/**
 * Send a real 1-token request to the resolved endpoint and classify the result.
 * Used before writing any agent config so a broken provider never bricks the
 * agent that is running you.
 */
export async function probe(
  r: Resolved,
  timeoutMs = 20_000,
): Promise<ProbeResult> {
  const { url, headers, body } = buildRequest(r);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (e) {
    const v = e as { name?: string; message?: string };
    if (v?.name === "AbortError") {
      return { ok: false, kind: "network", detail: `timeout after ${timeoutMs}ms` };
    }
    return {
      ok: false,
      kind: "network",
      detail: `network error: ${v?.message ?? String(e)}`,
    };
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text().catch(() => "");
  const snippet = text.slice(0, 160).replace(/\s+/g, " ").trim();

  if (res.status >= 200 && res.status < 300) {
    return { ok: true, status: res.status, kind: "ok", detail: "200 OK" };
  }
  if (res.status === 401 || res.status === 403) {
    return {
      ok: false,
      status: res.status,
      kind: "auth",
      detail: `auth failed (${res.status})${snippet ? ": " + snippet : ""}`,
    };
  }
  if (res.status === 404) {
    return {
      ok: false,
      status: res.status,
      kind: "endpoint",
      detail: `endpoint not found (404) — check base URL${snippet ? ": " + snippet : ""}`,
    };
  }
  if (res.status >= 400 && res.status < 500) {
    const c = classifyBody(text);
    if (c === "auth") {
      return { ok: false, status: res.status, kind: "auth", detail: `auth failed (${res.status}): ${snippet}` };
    }
    if (c === "model") {
      return { ok: false, status: res.status, kind: "model", detail: `model rejected (${res.status}): ${snippet}` };
    }
    // Other 4xx (e.g. strict max_tokens validation) means the endpoint is
    // reachable and auth worked — treat as pass so we don't block legit providers.
    return {
      ok: true,
      status: res.status,
      kind: "ok",
      detail: `reachable (${res.status}); assuming ok — ${snippet || "no body"}`,
    };
  }
  return {
    ok: false,
    status: res.status,
    kind: "unknown",
    detail: `server error (${res.status})${snippet ? ": " + snippet : ""}`,
  };
}

export type { ApiType, AuthStyle };
