<p align="center">
  <img src="assets/logo.jpg" alt="Skill Orchestrator Logo" width="128" style="border-radius: 22px;" />
</p>

<h1 align="center">Skill Orchestrator v2.0</h1>

<p align="center">
  <strong>Local-first BM25F skill router, opt-in LLM reranker/rewriter, Stop verification gate, and read-only MCP catalog for AI coding agents.</strong>
</p>

<p align="center">
  English · <a href="./README.ru.md">Русский</a> · <a href="./SECURITY.md">Security</a> · <a href="./CHANGELOG.md">Changelog</a>
</p>

---

## Why Skill Orchestrator v2?

Modern AI coding setups accumulate dozens or hundreds of `SKILL.md` files, plugins, MCP servers, and subagents across Antigravity, Claude Code, OpenCode, Codex, Cursor, and VS Code. Stuffing all of them into every system prompt burns context tokens and degrades recall.

**Skill Orchestrator v2** routes each prompt to the right 1–3 skills locally in **~2 ms** with **zero runtime dependencies** and **zero outbound network calls by default**:

- **Local-first default (`hint` mode):** True **BM25F** ranking + zero-dependency Russian/English Snowball stemmer + stopwords + word-bounded bilingual synonyms + workspace stack signals + MMR diversity deduplication. No prompts leave your machine unless you explicitly opt in.
- **BambooGap routing & cancellation protocol:** Emits compact `routingId` / `registryHash` hints (~60–120 tokens), cancels stale skills from previous turns, never duplicates your raw prompt, and keeps `disable-model-invocation: true` skills (including the bundled `/spec` command) strictly manual-only.
- **Opt-in LLM modes (`hint+rerank` & `rewrite`):** Turn on LLM tie-breaking (`3.5s` timeout) or structured task specs (`8s` timeout) with automatic secret redaction, nonce-tagged `<untrusted_prompt_${nonce}>` boundaries, strict index validation, and visible `local-bm25f` fallback.
- **Monotonic Stop Verification Gate & Shell-Only Reactive Hints:** Blocks completion once per turn when code files were edited after the last test/typecheck/build run (`editSeq > verifySeq`), suggests real commands detected from `package.json`/`Cargo.toml`/`go.mod`/`pyproject.toml`/`Makefile`, and injects debugging hints only on non-zero shell exit codes.
- **Defense-in-depth security:** Workspace Trust Gate (`skill-orchestrator trust <dir>`), socket-level SSRF protection, canonical provider URL locks, `0600` atomic config, private `0700` session storage (never `/tmp`), read-only MCP server (`readOnlyHint: true`), and an on-demand Web UI with always-on single-use `#ticket=` + `HttpOnly` cookie + CSRF + CSP authentication even on `127.0.0.1`.

---

## Measured Benchmarks & Routing Accuracy

All numbers below are reproducible locally via `npm run eval` and `npm run bench` (and verified on every CI run across Linux, macOS, and Windows on Node 20 & 22):

| Metric | Measured Result | Command |
| :--- | :--- | :--- |
| **Eval Dataset** | 64 bilingual RU/EN queries (61 technical + 3 trivial + substring traps) | `node dist/cli.js eval` |
| **Precision@3** | **1.0000** (100%) | `node dist/cli.js eval` |
| **Recall@5** | **1.0000** (100%) | `node dist/cli.js eval` |
| **Substring & Trivial Trap Violations** | **0** (`"build"`, `"guide"`, `"digit"`, `"планшет"`, `"ок, давай"`, `"SQL"`, `"баг"`) | `node dist/cli.js eval` |
| **500-Skill Synthetic Latency (p50)** | **1.52 ms** | `node dist/cli.js bench` |
| **500-Skill Synthetic Latency (p95)** | **2.82 ms** (budget: `< 50 ms`) | `node dist/cli.js bench` |
| **Runtime Dependencies** | **0** (`dependencies: {}`) | `package.json` |

---

## Host Support Matrix

| Host | Tier | Auto-Routing Hooks | Read-Only MCP | Rules / Instructions | Stop Gate | Notes |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **Antigravity** | Verified | Yes (`PreInvocation`, `PostToolUse`, `Stop`) | Yes | Yes (`AGENTS.md` + `/spec`) | Yes | Plugin at `~/.gemini/config/plugins/skill-orchestrator` |
| **Claude Code** | Verified | Yes (`UserPromptSubmit`, `PostToolUse`, `Stop`) | — | Yes (`~/.claude/CLAUDE.md`) | Yes | Preserves existing hooks; `.bak` backups |
| **OpenCode** | Verified | — | Yes | Yes (`~/.config/opencode/AGENTS.md`) | — | Local MCP entry in `~/.config/opencode/opencode.json` |
| **OpenAI Codex CLI** | Verified | — | Yes | Yes (`~/.codex/AGENTS.md`) | — | Appends `[mcp_servers.skill_orchestrator]` at EOF of `~/.codex/config.toml` |
| **Cursor** | Verified | — | Yes | Yes (`~/.cursor/rules/skill-orchestrator.mdc`) | — | Uses MCP + rule; cleans legacy `beforeSubmitPrompt` hooks |
| **VS Code (Copilot)** | Verified | — | Yes | Yes (`.github/copilot-instructions.md`) | — | Requires explicit `--workspace <dir>` |
| **Cline** | Experimental | — | Yes | Yes (`~/.cline/rules/skill-orchestrator.md`) | — | MCP path may vary across VS Code globalStorage profiles |
| **Roo Code** | Experimental | — | Yes | Yes (`~/.roo/rules/skill-orchestrator.md`) | — | Requires explicit `--workspace <dir>` |

Every installer supports `--dry-run`, transactional `.bak` backups with rollback on failure, corrupt-JSON refusal, and clean `uninstall`.

---

## Quick Start

### 1. Build from Source (Node >= 20)

```bash
git clone https://github.com/deniskostinteam/skill-orchestrator.git
cd skill-orchestrator
npm ci
npm run build
npm link   # optional: exposes `skill-orchestrator` globally
```

### 2. Preview & Install for Your Host

```bash
# Always preview file changes first with --dry-run
skill-orchestrator install --host antigravity --dry-run
skill-orchestrator install --host antigravity

# Other verified hosts:
skill-orchestrator install --host claude-code
skill-orchestrator install --host opencode
skill-orchestrator install --host codex
skill-orchestrator install --host cursor
skill-orchestrator install --host vscode --workspace /path/to/your/repo

# Verify installation health
skill-orchestrator doctor
```

### 3. Approve Workspace Skills (Workspace Trust Gate)

Workspace-local `SKILL.md` files (`.claude/skills`, `.agents/skills`, `.gemini/skills`, `.cursor/skills`, `.github/skills`) are ignored until you trust the repository:

```bash
skill-orchestrator trust /path/to/your/repo
skill-orchestrator untrust /path/to/your/repo
```

### 4. Routing Modes

| Mode | Network | Behavior |
| :--- | :---: | :--- |
| `hint` *(default)* | **0 calls** | Local BM25F + RU/EN stemmer + MMR diversity (~2 ms p95). |
| `hint+rerank` | Opt-in (`3.5s` cap) | Runs local BM25F first; invokes configured LLM only when top-2 candidates are close/ambiguous. |
| `rewrite` | Opt-in (`8s` cap) | Produces an advisory structured spec + skill selection (never duplicates raw prompt). |
| `off` | **0 calls** | Disables hooks without uninstalling. |

```bash
skill-orchestrator mode hint
skill-orchestrator mode hint+rerank
skill-orchestrator mode rewrite --policy smart
skill-orchestrator mode off
```

---

## On-Demand Web UI (Control Deck)

The Web UI **never starts automatically** in hooks or MCP. Launch it explicitly when you want a visual settings panel:

```bash
skill-orchestrator ui
```

It binds to `127.0.0.1:4789`, prints a single-use 5-minute login link (`http://127.0.0.1:4789/#ticket=...`), sets an `HttpOnly; SameSite=Strict` session cookie with CSRF protection and strict CSP, and shuts down automatically after 30 minutes of inactivity.

### Using Web UI on a Remote Linux Server

Keep the server bound to `127.0.0.1` and forward the port over SSH:

```bash
# On your local machine:
ssh -L 4789:127.0.0.1:4789 user@your-server-host

# On the server:
skill-orchestrator ui
```

Then open the printed `http://127.0.0.1:4789/#ticket=...` URL in your local browser.

---

## CLI Reference

```bash
skill-orchestrator init                                  # Interactive setup (masked API key input)
skill-orchestrator install --host <id> [--dry-run] [--workspace <dir>]
skill-orchestrator uninstall --host <id> [--dry-run] [--workspace <dir>]
skill-orchestrator doctor [--workspace <dir>] [--json]   # Config, index, trust & host checks
skill-orchestrator status [--json]                       # Active mode, provider, index summary
skill-orchestrator mode <hint|hint+rerank|rewrite|off>   # Switch routing mode
skill-orchestrator trust [dir] / untrust [dir]           # Manage workspace skill trust
skill-orchestrator index [--force] [--show-conflicts]    # Rebuild index & inspect name conflicts
skill-orchestrator changes                               # Diff skills vs cached index
skill-orchestrator check [--json]                        # Lint SKILL.md sizes, expiry, conflicts
skill-orchestrator search <query> [--limit N]            # Local BM25F search
skill-orchestrator test-prompt "<text>" [--no-llm]       # Dry-run full routing pipeline
skill-orchestrator mcp-test <tool> [json-args]           # Test read-only MCP tools locally
skill-orchestrator eval                                  # Run 64-query RU/EN precision/recall eval
skill-orchestrator bench                                 # Run 500-skill latency benchmark
skill-orchestrator logs [--limit N]                      # View diagnostic JSONL logs
skill-orchestrator ui [--port 4789] [--open]             # Start on-demand Web UI
```

---

## Development & Verification

```bash
npm run typecheck
npm run build
npm test
npm run eval
npm run bench
```

See [SECURITY.md](./SECURITY.md) for the complete security architecture and threat model, and [CHANGELOG.md](./CHANGELOG.md) for v2.0.0 release details.

## License

MIT
