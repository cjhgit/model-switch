# modeluse

A small TypeScript CLI that registers **model providers** and **syncs one provider
across Claude Code, Codex and pi** — writing each agent's native config format for
you.

The headline feature: **before switching, modeluse sends a real 1-token request to
the provider endpoint and only writes the config if the round-trip succeeds.** A
typo'd base URL, a wrong key, or a non-existent model can never brick the agent
that's running you.

```
modeluse add glm -b https://open.bigmodel.cn/api/anthropic -a anthropic-messages -k sk-... -m glm-5 --auth bearer
modeluse use glm
```

## Why

The three coding agents each have their own config format and location, and speak
different wire protocols:

| agent | config | speaks |
|-------|--------|--------|
| Claude Code | `~/.claude/settings.json` → `env` | Anthropic Messages only |
| Codex | `~/.codex/config.toml` + `~/.codex/auth.json` | OpenAI (chat / responses) only |
| pi | `~/.pi/agent/{settings,models,auth}.json` | Anthropic Messages, OpenAI chat/responses, Google |

`modeluse` keeps a single description of a provider and translates it into each
agent's format, skipping agents that can't speak the provider's protocol (or using
a per-agent override if you give one).

## Install

```bash
git clone <this repo> && cd model-switch
pnpm install
pnpm build
pnpm link --global      # makes `modeluse` / `moduse` available on PATH
```

Requires Node >= 20 (uses global `fetch`). pnpm recommended; npm/yarn work too.

## Commands

### `modeluse add [name]`
Register (or update) a provider. On a TTY, missing fields are prompted.

```
modeluse add glm \
  -b, --base-url https://open.bigmodel.cn/api/anthropic \
  -a, --api        anthropic-messages   # | openai-completions | openai-responses
  -k, --key        sk-...               # (prompted as password if omitted on a TTY)
  -m, --model      glm-5
  --small-model    glm-5-air            # optional, fills Claude Code's "haiku" slot
  --auth           bearer               # | apikey  (Bearer vs x-api-key)
  --label          "GLM"
```

Per-agent overrides (for providers that expose different endpoints per protocol,
e.g. an Anthropic-compatible proxy that also has an OpenAI endpoint for Codex):

```
--codex-base-url https://open.bigmodel.cn/api/paas/v4
--codex-api      openai-completions
--codex-model    glm-4
--claude-model   claude-sonnet-4-5      # different model id for Claude Code
--pi-model       glm-5.1
```

### `modeluse use <name>`
Switch the provider into agents. **Validates first.**

```
modeluse use glm                  # all compatible agents
modeluse use glm --agent pi       # only listed agents (claude,codex,pi)
modeluse use glm --dry-run        # validate + show the plan, write nothing
modeluse use glm --strict         # if any target fails, write nothing at all
modeluse use glm --force          # skip validation (dangerous)
modeluse use glm --timeout 30000  # per-request probe timeout (ms)
```

Output example:

```
• switching to glm (anthropic-messages @ https://open.bigmodel.cn/api/anthropic)
✔ Claude Code  ok     200 OK
! Codex        skipped  provider is anthropic-messages, codex needs openai-* (add an agents.codex override)
✔ pi           ok     200 OK
2 target(s) ok, 2 agent(s) updated
```

If an agent's probe fails, that agent is **not** written and its existing config
is left untouched. The exit code is non-zero if any explicitly-targeted agent
failed.

### `modeluse validate <name>`
Probe the provider's endpoint(s) without changing anything. Same classification
you'd see during `use`.

### `modeluse list` / `ls`, `modeluse show <name>`, `modeluse remove <name>`
Manage provider definitions. `list` marks providers active for some agent with
`*`. All three take `--json` where useful.

### `modeluse current`
What each agent is configured to use *right now*, read straight from the agent's
own config files. `[modeluse: x]` = driven by modeluse, `[manual]` = hand-edited,
`[unset]` = nothing.

### `modeluse doctor`
Inspect installation status, exact config file paths and current model per agent.

### `modeluse restore [agent]`
Restore the most recent modeluse backup for an agent (or all). Backups are taken
automatically before every successful write.

### `modeluse edit <name>`, `modeluse paths`
`edit` takes the same flags as `add` (plus `--clear-overrides`). `paths` prints
every file location modeluse touches.

## The safety contract

Before writing an agent's config, modeluse:

1. resolves the effective endpoint for that agent (applying overrides),
2. sends a minimal real request (1 token) to that exact endpoint with the exact
   key + model + wire protocol the agent would use,
3. only writes if the probe passes (2xx, or a benign 4xx that still proves the
   endpoint is reachable and auth works),
4. backs up the previous config first.

So if you point it at a broken provider, the agent currently running you keeps its
working config. `--force` disables validation — use it only when you know better
than the probe (some proxies reject 1-token bodies).

## What gets written, exactly

- **Claude Code** — `~/.claude/settings.json` → merges `env`:
  `ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN` (bearer) or `ANTHROPIC_API_KEY`
  (apikey), `ANTHROPIC_MODEL`, and `ANTHROPIC_DEFAULT_{SONNET,OPUS,HAIKU}_MODEL`.
  All other settings are preserved.
- **Codex** — `~/.codex/config.toml`: sets `model`, `model_provider` and a
  `[model_providers.modeluse_<name>]` block (`wire_api` = `chat`/`responses`,
  `env_key` = `MODELUSE_<NAME>_API_KEY`). `~/.codex/auth.json`: the key under that
  env key. Previous modeluse-added providers/keys are cleaned up on each switch;
  your hand-written entries are never touched.
- **pi** — `~/.pi/agent/settings.json`: `defaultProvider` + `defaultModel`.
  `~/.pi/agent/models.json`: a `providers[<name>]` entry with `baseUrl`, `api`,
  `apiKey`, `authHeader` (true for bearer), and the model list. Other providers
  are preserved.

## Data model

A provider is stored in `~/.modeluse/providers.json`:

```jsonc
{
  "name": "glm",
  "label": "GLM",
  "baseUrl": "https://open.bigmodel.cn/api/anthropic",
  "api": "anthropic-messages",      // native protocol of baseUrl
  "auth": "bearer",                 // how the key is sent
  "apiKey": "sk-...",
  "model": "glm-5",
  "smallModel": "glm-5-air",
  "agents": {                       // optional per-agent overrides
    "codex": { "api": "openai-completions", "baseUrl": "https://open.bigmodel.cn/api/paas/v4", "model": "glm-4" }
  }
}
```

State (active provider per agent + managed codex ids + backup pointers) lives in
`~/.modeluse/state.json`; backups under `~/.modeluse/backups/`.

## Development

```bash
pnpm dev <args>     # run via tsx, no build needed
pnpm build
pnpm test
```

Config locations can be redirected for testing with the env vars
`MODELUSE_HOME`, `MODELUSE_CLAUDE_DIR`, `MODELUSE_CODEX_DIR`, `MODELUSE_PI_DIR`
(the test suite uses exactly this).
