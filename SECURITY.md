# Security Policy

## Threat Model & Security Defaults (v2.0)

Skill Orchestrator v2.0 is designed as a **local-first, zero-runtime-dependency** developer tool with defense-in-depth defaults:

### 1. Local-First Routing Default (`hint` mode)
- By default (`mode: "hint"`, `activeProvider: "local"`), **zero network requests** are made and **no user prompts, file contents, or repository paths leave your machine**.
- Sending prompts to an external LLM (`hint+rerank` or `rewrite` mode) is strictly opt-in.
- Before any opt-in LLM call, `redactSecrets` strips common API keys, JWTs, bearer tokens, private key headers, and local home paths, and wraps untrusted prompt text and candidate descriptions inside per-call nonce-tagged `<untrusted_prompt_${nonce}>` blocks.

### 2. Workspace Trust Gate (Prompt Injection Defense)
- Untrusted repositories may contain malicious `.claude/skills/`, `.agents/skills/`, `.gemini/skills/`, `.cursor/skills/`, or `.github/skills/` `SKILL.md` files.
- Workspace-local skills are **skipped by default** until you explicitly approve the repository via `skill-orchestrator trust <dir>`.
- Workspace paths are canonicalized via `fs.realpathSync` so symlinks or directory junctions cannot bypass trust checks.

### 3. Hardened On-Demand Web UI
- The Web UI **never starts automatically** in hooks or MCP servers; start it explicitly with `skill-orchestrator ui`.
- Binds to `127.0.0.1` by default. Binding to non-loopback interfaces requires `--allow-remote-http` (SSH port forwarding `ssh -L 4789:127.0.0.1:4789 user@host` is strongly recommended for remote machines).
- **Always-on authentication even on `127.0.0.1`**: `skill-orchestrator ui` prints a single-use 5-minute login ticket in a URL fragment (`/#ticket=...`, never sent in HTTP logs or `Referer`). Exchanging it sets a signed `HttpOnly; SameSite=Strict` session cookie (12h TTL) and issues a per-session CSRF token (`x-orch-token`, validated with `crypto.timingSafeEqual` + `Origin`/`Host` checks).
- Every response sets `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and a strict `Content-Security-Policy` with zero external fonts or CDNs.
- The Web UI never writes to IDE configuration files over HTTP (it renders copyable CLI commands instead) and shuts down automatically after 30 minutes of inactivity.

### 4. SSRF & Credential Exfiltration Protection
- Outbound HTTP requests (model discovery and opt-in LLM calls) run through `src/security/ssrf.ts` using `node:http`/`node:https` with a socket-level custom DNS `lookup` hook and `maxRedirects: 0` (preventing DNS-rebinding TOCTOU and redirect bypasses).
- Private, loopback, link-local, cloud metadata (`169.254.169.254`), CGNAT (`100.64.0.0/10`), `0.0.0.0/8`, `::/128`, IPv4-mapped IPv6 (`::ffff:*`), and ULA ranges are blocked (loopback is permitted only for local Ollama when bound to `127.0.0.1`).
- Canonical provider endpoints (Gemini, OpenRouter, OpenAI, Anthropic, Groq, DeepSeek) are locked to official HTTPS URLs. Changing `baseURL` on an existing custom provider requires re-entering the `apiKey`.
- Gemini API keys are sent strictly in the `x-goog-api-key` header, never in URL query parameters.

### 5. Local Filesystem & Session Hygiene
- Config (`~/.config/skill-orchestrator/config.json`) and daemon metadata (`ui-daemon.json`) are written atomically with mode `0600`.
- Session state is stored in `~/.cache/skill-orchestrator/sessions/` (`0700` dir, `0600` files, never `/tmp`) with `lstatSync` symlink rejection and 7-day pruning.
- Host adapters refuse to overwrite corrupt JSON files, reject path traversal and reserved OS filenames, and create `.bak` backups with transactional rollback on error.

## Reporting a Vulnerability

Please open a private security advisory on GitHub (`https://github.com/deniskostinteam/skill-orchestrator/security/advisories/new`) or contact the maintainer directly before public disclosure. Do not include live API keys or private IPs in public issues.
