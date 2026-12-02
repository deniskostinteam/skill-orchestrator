import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UI_CLIENT_SCRIPT } from './client-script.js';
import { UI_STYLES } from './styles.js';

function findRootDir(): string {
  let dir = resolve(dirname(fileURLToPath(import.meta.url)));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, 'package.json'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
}

function loadLogoDataUri(): string | null {
  try {
    const root = findRootDir();
    const candidates = [
      join(root, 'assets', 'logo.jpg'),
      join(root, 'assets', 'logo.png'),
    ];
    for (const p of candidates) {
      if (existsSync(p)) {
        const mime = p.endsWith('.png') ? 'image/png' : 'image/jpeg';
        const b64 = readFileSync(p).toString('base64');
        return `data:${mime};base64,${b64}`;
      }
    }
  } catch {
    // Fallback to text monogram
  }
  return null;
}

export function renderWebUiHtml(bindHost: string): string {
  const logoUri = loadLogoDataUri();
  const brandVisual = logoUri
    ? `<img src="${logoUri}" alt="Skill Orchestrator Logo">`
    : 'SO';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Skill Orchestrator v2 — Control Deck</title>
  <style>${UI_STYLES}</style>
</head>
<body>
  <div class="shell">
    <div id="auth-gate" class="card auth-gate" style="display:none">
      <h2>Authentication Required</h2>
      <p class="sub">
        Skill Orchestrator Web UI requires a single-use login ticket even on <code>127.0.0.1</code>.
        Open the URL printed by <code>skill-orchestrator ui</code> or paste your ticket below.
      </p>
      <label for="ticket-input">One-time ticket</label>
      <input id="ticket-input" type="password" placeholder="Paste login ticket">
      <div id="auth-error" class="item-meta" style="color:#b91c1c;margin-top:8px"></div>
      <div style="margin-top:14px">
        <button id="auth-submit" class="btn primary" type="button">Unlock Session</button>
      </div>
    </div>

    <div id="app-main" style="display:none">
      <header class="topbar">
        <div class="brand">
          <div class="brand-mark">${brandVisual}</div>
          <div>
            <h1>Skill Orchestrator v2</h1>
            <p>Local-first BM25F router · Opt-in LLM · Workspace Trust Gate</p>
          </div>
        </div>
        <div class="pill"><span class="dot"></span><span id="top-status">loading...</span></div>
      </header>

      <div class="banner ok" style="margin-top:16px">
        <span>Bound to <code>${bindHost}</code> · HttpOnly cookie + CSRF + CSP active · Idle auto-shutdown enabled</span>
        <span id="index-summary">Loading index...</span>
      </div>

      <nav class="tabs" role="tablist">
        <button class="tab active" data-tab="providers" type="button">Providers &amp; Keys</button>
        <button class="tab" data-tab="modes" type="button">Routing &amp; Trust</button>
        <button class="tab" data-tab="hosts" type="button">IDE Install Commands</button>
        <button class="tab" data-tab="tester" type="button">Prompt Tester</button>
      </nav>

      <section id="panel-providers" class="panel active">
        <div class="grid">
          <div class="card">
            <h2>Add or Update Provider</h2>
            <p class="sub">
              Standard provider URLs are locked to canonical HTTPS endpoints. Changing a custom baseURL requires re-entering the API key.
            </p>
            <label for="prov-kind">Provider Type</label>
            <select id="prov-kind">
              <option value="gemini">Google Gemini</option>
              <option value="openrouter">OpenRouter</option>
              <option value="openai">OpenAI</option>
              <option value="anthropic">Anthropic</option>
              <option value="groq">Groq</option>
              <option value="deepseek">DeepSeek</option>
              <option value="ollama">Ollama (Local)</option>
              <option value="openai-compatible">Custom OpenAI-Compatible</option>
            </select>

            <div class="row">
              <div>
                <label for="prov-id">Provider ID</label>
                <input id="prov-id" placeholder="e.g. gemini or my-gateway">
              </div>
              <div>
                <label for="prov-name">Display Name</label>
                <input id="prov-name" placeholder="Optional label">
              </div>
            </div>

            <label for="prov-base">Base URL</label>
            <input id="prov-base" placeholder="https://gateway.example.com/v1">

            <label for="prov-key">API Key or \${ENV_VAR}</label>
            <input id="prov-key" type="password" placeholder="Paste key or \${OPENAI_API_KEY}">

            <div class="row" style="margin-top:12px">
              <button id="btn-discover" class="btn" type="button">Check Key &amp; Fetch Models</button>
            </div>

            <label for="prov-models">Discovered Models</label>
            <select id="prov-models"><option value="">Run discovery or type model ID below</option></select>

            <label for="prov-model">Active Model ID</label>
            <input id="prov-model" placeholder="e.g. gemini-2.5-flash or gpt-4o-mini">

            <label class="checkbox-row">
              <input id="prov-activate" type="checkbox">
              <span>Set as active provider immediately</span>
            </label>

            <div style="margin-top:14px">
              <button id="btn-save-provider" class="btn primary" type="button">Save Provider</button>
            </div>
          </div>

          <div class="list">
            <div class="card">
              <h2>Configured Providers</h2>
              <p class="sub">API keys are stored with mode 0600 outside git and never returned in plaintext.</p>
              <div id="providers-list" class="list"></div>
            </div>

            <div class="card">
              <h2>Import OpenCode JSON</h2>
              <p class="sub">Paste a JSON object with a <code>provider</code> block. Active provider is preserved unless checked.</p>
              <textarea id="opencode-json" rows="6" placeholder='{"provider":{"my-gw":{"options":{"baseURL":"https://...","apiKey":"\${MY_KEY}"},"models":{"model-a":{"name":"Model A"}}}}}'></textarea>
              <label class="checkbox-row">
                <input id="opencode-activate" type="checkbox">
                <span>Activate first imported provider</span>
              </label>
              <div style="margin-top:12px">
                <button id="btn-import-opencode" class="btn" type="button">Import Providers</button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="panel-modes" class="panel">
        <div class="grid">
          <div class="card">
            <h2>Routing Mode &amp; Guards</h2>
            <p class="sub">Default <code>hint</code> mode runs 100% locally in &lt;50ms with zero network requests.</p>

            <label for="mode-select">Orchestrator Mode</label>
            <select id="mode-select">
              <option value="hint">hint — Local BM25F only (0 network, default)</option>
              <option value="hint+rerank">hint+rerank — Local BM25F + LLM tie-breaker (3.5s cap)</option>
              <option value="rewrite">rewrite — Opt-in LLM technical spec (8s cap)</option>
              <option value="off">off — Disabled</option>
            </select>

            <label for="policy-select">Rewrite Policy (applies in rewrite mode)</label>
            <select id="policy-select">
              <option value="smart">smart — Clarify only when ambiguous</option>
              <option value="full">full — Proceed without clarifying questions</option>
              <option value="confirm">confirm — Always show clarifying questions</option>
            </select>

            <label for="lang-select">Response Language</label>
            <select id="lang-select">
              <option value="auto">auto — Match prompt language (RU/EN)</option>
              <option value="ru">ru — Russian</option>
              <option value="en">en — English</option>
            </select>

            <label class="checkbox-row"><input id="chk-stop-gate" type="checkbox"><span>Stop Verification Gate after unverified code edits</span></label>
            <label class="checkbox-row"><input id="chk-reactive" type="checkbox"><span>Reactive debugging hints on failed shell commands</span></label>
            <label class="checkbox-row"><input id="chk-redact" type="checkbox"><span>Redact API keys/secrets before any LLM call</span></label>
            <label class="checkbox-row"><input id="chk-card" type="checkbox"><span>Show compact routing status card in host UI</span></label>

            <div style="margin-top:16px">
              <button id="btn-save-settings" class="btn primary" type="button">Save Settings</button>
            </div>
          </div>

          <div class="card">
            <h2>Trusted Workspaces</h2>
            <p class="sub">Workspace-local <code>SKILL.md</code> files are ignored until explicitly approved via <code>skill-orchestrator trust &lt;dir&gt;</code>.</p>
            <div id="trusted-list" class="list"></div>
          </div>
        </div>
      </section>

      <section id="panel-hosts" class="panel">
        <div class="card">
          <h2>IDE &amp; CLI Integrations</h2>
          <p class="sub">
            For security, Web UI never modifies IDE config files directly. Copy and run the CLI commands below (use <code>--dry-run</code> first to inspect planned changes).
          </p>
          <div id="hosts-list" class="list"></div>
        </div>
      </section>

      <section id="panel-tester" class="panel">
        <div class="card">
          <h2>Test Skill Routing</h2>
          <p class="sub">Inspect exact BM25F matches, manual-only commands, and routing metadata.</p>
          <label for="test-prompt-input">Sample Prompt</label>
          <textarea id="test-prompt-input" rows="3" placeholder="e.g. Помоги отладить падающий pytest тест в Django API"></textarea>
          <label class="checkbox-row">
            <input id="test-no-llm" type="checkbox" checked>
            <span>Force local BM25F only (--no-llm)</span>
          </label>
          <div style="margin-top:12px">
            <button id="btn-test-prompt" class="btn primary" type="button">Run Routing Test</button>
          </div>
          <pre id="test-output" class="cmd-box" style="margin-top:14px">Output will appear here...</pre>
        </div>
      </section>
    </div>
  </div>
  <div id="toast" class="status-toast" role="status"></div>
  <script>${UI_CLIENT_SCRIPT}</script>
</body>
</html>
`;
}
