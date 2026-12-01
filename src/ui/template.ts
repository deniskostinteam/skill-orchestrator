export function renderDashboardHtml(csrfToken: string): string {
  const safeToken = csrfToken.replace(/[^a-f0-9]/gi, '');
  return `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="orch-token" content="${safeToken}" />
  <title>Skill Orchestrator — Пульт управления</title>
  <style>
    :root {
      --bg: #111318;
      --surface: #181b22;
      --surface-alt: #1f242e;
      --border: #272c37;
      --text: #f2efe9;
      --muted: #9ca3b0;
      --gold: #e2a84b;
      --gold-soft: rgba(226, 168, 75, 0.14);
      --green: #38b27b;
      --green-soft: rgba(56, 178, 123, 0.14);
      --red: #e05a5a;
      --red-soft: rgba(224, 90, 90, 0.14);
      --radius: 10px;
      --font-display: Georgia, 'Times New Roman', serif;
      --font-sans: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, sans-serif;
      --font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--text);
      font-family: var(--font-sans);
      font-size: 14px;
      line-height: 1.55;
      -webkit-font-smoothing: antialiased;
    }
    .shell {
      max-width: 1120px;
      margin: 0 auto;
      padding: 28px 24px 64px;
    }
    header.topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 20px;
      padding-bottom: 22px;
      border-bottom: 1px solid var(--border);
      flex-wrap: wrap;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 16px;
    }
    .brand-logo {
      width: 56px;
      height: 56px;
      border-radius: 12px;
      border: 1px solid var(--border);
      object-fit: cover;
      background: #0d0f14;
      flex-shrink: 0;
    }
    .brand h1 {
      margin: 0;
      font-family: var(--font-display);
      font-size: 26px;
      font-weight: 600;
      letter-spacing: -0.01em;
      color: var(--text);
    }
    .brand p {
      margin: 2px 0 0;
      color: var(--muted);
      font-size: 13px;
    }
    .live-pill {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      padding: 8px 14px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--surface);
      font-size: 13px;
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--green);
      flex-shrink: 0;
    }
    .mono { font-family: var(--font-mono); font-size: 12.5px; }
    nav.tabs {
      display: flex;
      gap: 6px;
      margin: 22px 0;
      border-bottom: 1px solid var(--border);
      padding-bottom: 0;
      overflow-x: auto;
    }
    .tab-btn {
      background: transparent;
      border: none;
      border-bottom: 2px solid transparent;
      color: var(--muted);
      padding: 10px 16px;
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      transition: color 0.15s ease, border-color 0.15s ease;
    }
    .tab-btn:hover { color: var(--text); }
    .tab-btn.active {
      color: var(--gold);
      border-bottom-color: var(--gold);
    }
    .panel { display: none; }
    .panel.active { display: block; }
    .grid-2 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
      gap: 20px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 20px;
    }
    .card + .card { margin-top: 20px; }
    .grid-2 .card + .card { margin-top: 0; }
    .card h2 {
      margin: 0 0 6px;
      font-size: 16px;
      font-weight: 600;
      color: var(--text);
    }
    .card .sub {
      margin: 0 0 16px;
      color: var(--muted);
      font-size: 13px;
    }
    .field { margin-bottom: 14px; }
    .field label {
      display: block;
      margin-bottom: 6px;
      color: var(--muted);
      font-size: 12.5px;
      font-weight: 500;
    }
    input[type="text"], input[type="password"], input[type="number"], select, textarea {
      width: 100%;
      padding: 9px 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--text);
      font-family: inherit;
      font-size: 13.5px;
      outline: none;
      transition: border-color 0.15s ease;
    }
    textarea { font-family: var(--font-mono); font-size: 12px; resize: vertical; }
    input:focus, select:focus, textarea:focus { border-color: var(--gold); }
    .row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
    .row > .grow { flex: 1; min-width: 160px; }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 9px 15px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--surface-alt);
      color: var(--text);
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      transition: background 0.15s ease, border-color 0.15s ease;
    }
    .btn:hover { border-color: #3d4556; background: #262c38; }
    .btn-primary {
      background: var(--gold);
      border-color: var(--gold);
      color: #14120d;
      font-weight: 600;
    }
    .btn-primary:hover { background: #ebb760; border-color: #ebb760; }
    .btn-danger { color: var(--red); border-color: rgba(224, 90, 90, 0.35); background: transparent; }
    .btn-danger:hover { background: var(--red-soft); }
    .btn:disabled { opacity: 0.55; cursor: not-allowed; }
    .badge {
      display: inline-flex;
      align-items: center;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 500;
      border: 1px solid var(--border);
      color: var(--muted);
    }
    .badge-active { background: var(--green-soft); color: var(--green); border-color: rgba(56, 178, 123, 0.35); }
    .badge-gold { background: var(--gold-soft); color: var(--gold); border-color: rgba(226, 168, 75, 0.35); }
    .list-item {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding: 12px 14px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--bg);
      margin-bottom: 10px;
      flex-wrap: wrap;
    }
    .list-item strong { display: block; font-size: 14px; }
    .list-item small { color: var(--muted); font-size: 12px; }
    .mode-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 14px;
      margin-bottom: 18px;
    }
    .mode-card {
      padding: 16px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--bg);
      cursor: pointer;
      transition: border-color 0.15s ease, background 0.15s ease;
    }
    .mode-card:hover { border-color: #464f63; }
    .mode-card.selected {
      border-color: var(--gold);
      background: var(--gold-soft);
    }
    .mode-card h3 { margin: 0 0 6px; font-size: 15px; }
    .mode-card p { margin: 0; color: var(--muted); font-size: 12.5px; }
    .toggle-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 12px 0;
      border-top: 1px solid var(--border);
      gap: 16px;
    }
    .toggle-row input[type="checkbox"] {
      width: 18px;
      height: 18px;
      accent-color: var(--gold);
      cursor: pointer;
    }
    .toast {
      position: fixed;
      right: 22px;
      bottom: 22px;
      max-width: 420px;
      padding: 12px 16px;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--surface-alt);
      color: var(--text);
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
      display: none;
      z-index: 99;
      font-size: 13px;
    }
    .toast.ok { border-color: var(--green); }
    .toast.err { border-color: var(--red); }
    pre.output {
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 14px;
      overflow-x: auto;
      white-space: pre-wrap;
      font-family: var(--font-mono);
      font-size: 12px;
      color: var(--text);
      max-height: 360px;
    }
    .security-note {
      padding: 10px 14px;
      border-radius: 8px;
      border: 1px solid rgba(56, 178, 123, 0.3);
      background: var(--green-soft);
      color: #c8f1dc;
      font-size: 12.5px;
      margin-bottom: 16px;
    }
    .stats-row {
      display: flex;
      gap: 12px;
      flex-wrap: wrap;
      margin-bottom: 16px;
    }
    .stat-box {
      padding: 10px 14px;
      border-radius: 8px;
      background: var(--bg);
      border: 1px solid var(--border);
      min-width: 130px;
    }
    .stat-box .num { font-size: 20px; font-weight: 600; color: var(--gold); }
    .stat-box .lbl { font-size: 12px; color: var(--muted); }
  </style>
</head>
<body>
  <div class="shell">
    <header class="topbar">
      <div class="brand">
        <img class="brand-logo" src="/assets/logo.png" alt="Skill Orchestrator" onerror="this.style.display='none'" />
        <div>
          <h1>Skill Orchestrator</h1>
          <p>Локальный пульт дирижёра: API-ключи, автопоиск моделей, режимы и скиллы</p>
        </div>
      </div>
      <div class="live-pill">
        <span class="dot"></span>
        <span id="headerStatus" class="mono">Загрузка конфигурации...</span>
      </div>
    </header>

    <nav class="tabs" role="tablist">
      <button class="tab-btn active" data-tab="providers">API-ключи и модели</button>
      <button class="tab-btn" data-tab="modes">Режимы работы</button>
      <button class="tab-btn" data-tab="hosts">Подключение к IDE</button>
      <button class="tab-btn" data-tab="playground">Тест рерайта и скиллы</button>
    </nav>

    <section id="tab-providers" class="panel active">
      <div class="security-note">
        Локальный сервер работает только на <span class="mono">127.0.0.1</span> с CSRF-защитой. Ключи сохраняются вне git в <span class="mono" id="configPathBadge">~/.config/skill-orchestrator/config.json</span> (права <span class="mono">0600</span>) и никогда не отправляются обратно в браузер в открытом виде.
      </div>

      <div class="grid-2">
        <div class="card">
          <h2>Подключить API-ключ или шлюз</h2>
          <p class="sub">Вставьте ключ — система сама определит провайдера и загрузит доступные ему модели.</p>

          <div class="field">
            <label for="provPreset">Тип провайдера</label>
            <select id="provPreset">
              <option value="auto">Автоопределение по ключу / URL</option>
              <option value="agy">Antigravity CLI (без ключа, agy)</option>
              <option value="gemini">Google Gemini API (AIza...)</option>
              <option value="openrouter">OpenRouter (sk-or-...)</option>
              <option value="openai">OpenAI (sk-...)</option>
              <option value="anthropic">Anthropic Claude (sk-ant-...)</option>
              <option value="groq">Groq (gsk_...)</option>
              <option value="deepseek">DeepSeek</option>
              <option value="ollama">Ollama Local (http://localhost:11434/v1)</option>
              <option value="openai-compatible">Сторонний OpenAI-совместимый шлюз</option>
            </select>
          </div>

          <div class="row">
            <div class="field grow">
              <label for="provId">Идентификатор провайдера</label>
              <input id="provId" type="text" placeholder="например: gemini, openrouter, my-gateway" />
            </div>
            <div class="field grow">
              <label for="provName">Отображаемое имя</label>
              <input id="provName" type="text" placeholder="например: My Custom Gateway" />
            </div>
          </div>

          <div class="field">
            <label for="provBaseUrl">Base URL (необязательно для стандартных провайдеров)</label>
            <input id="provBaseUrl" type="text" placeholder="https://gateway.example.com/v1" />
          </div>

          <div class="field">
            <label for="provApiKey">API-ключ или переменная окружения (например \${MY_API_KEY})</label>
            <input id="provApiKey" type="password" placeholder="sk-YOUR_API_KEY_HERE" autocomplete="off" />
          </div>

          <div class="row" style="margin-bottom: 14px;">
            <button id="btnDiscover" class="btn">Проверить ключ и загрузить модели</button>
            <span id="discoverHint" class="mono" style="color: var(--muted);"></span>
          </div>

          <div class="field">
            <label for="modelSelect">Найденные модели (выберите или введите ID вручную ниже)</label>
            <select id="modelSelect">
              <option value="">Сначала нажмите «Проверить ключ и загрузить модели»</option>
            </select>
          </div>

          <div class="field">
            <label for="modelManual">ID активной модели</label>
            <input id="modelManual" type="text" placeholder="например: gemini-4-hydrogen-low или claude-sonnet-5" />
          </div>

          <div class="row">
            <button id="btnSaveProvider" class="btn btn-primary">Сохранить и активировать</button>
          </div>
        </div>

        <div>
          <div class="card">
            <h2>Подключённые провайдеры</h2>
            <p class="sub">Переключайте активную нейросеть для рерайта запросов в один клик.</p>
            <div id="providersList"></div>
          </div>

          <div class="card" style="margin-top: 20px;">
            <h2>Импорт JSON формата OpenCode</h2>
            <p class="sub">Вставьте блок <span class="mono">provider</span> из конфигурации OpenCode (поддерживаются <span class="mono">baseURL</span>, <span class="mono">apiKey</span> и явный словарь <span class="mono">models</span>).</p>
            <div class="field">
              <textarea id="openCodeJson" rows="7" placeholder='{
  "provider": {
    "my-gateway": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "My Gateway",
      "options": { "baseURL": "https://gateway.example.com/v1", "apiKey": "sk-YOUR_API_KEY_HERE" },
      "models": {
        "claude-sonnet-5": { "name": "Claude Sonnet 5" }
      }
    }
  }
}'></textarea>
            </div>
            <div class="row">
              <button id="btnImportOpenCode" class="btn btn-primary">Импортировать провайдеры</button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section id="tab-modes" class="panel">
      <div class="card">
        <h2>Режим поведения оркестратора</h2>
        <p class="sub">Выберите, как агент должен реагировать после технического переписывания вашего запроса.</p>

        <div class="mode-grid">
          <div class="mode-card" data-mode="smart_autopilot">
            <h3>Умный автопилот</h3>
            <p>Понятные задачи запускает сразу с переписанным ТЗ. Если в запросе не хватает критичных вводных — сначала задаёт 2–3 вопроса.</p>
          </div>
          <div class="mode-card" data-mode="full_autopilot">
            <h3>Полный автопилот</h3>
            <p>Всегда переписывает запрос, подбирает скиллы и сразу приступает к выполнению без дополнительных пауз.</p>
          </div>
          <div class="mode-card" data-mode="confirm_always">
            <h3>Подтверждение промпта</h3>
            <p>Всегда сначала показывает вам структурированное ТЗ и подобранные скиллы и ждёт подтверждения («да» / «ок»).</p>
          </div>
        </div>

        <div class="toggle-row">
          <div>
            <strong>Контроль проверки перед завершением (Stop-гейт)</strong>
            <div style="color: var(--muted); font-size: 12.5px;">Если в ходе ответа правился исходный код без запуска тестов, один раз напоминает проверить результат.</div>
          </div>
          <input id="chkStopGate" type="checkbox" />
        </div>

        <div class="toggle-row">
          <div>
            <strong>Показывать компактную карточку оркестратора в чате</strong>
            <div style="color: var(--muted); font-size: 12.5px;">В интерфейсе Antigravity выводит плашку с переписанным ТЗ и выбранными скиллами.</div>
          </div>
          <input id="chkUserCard" type="checkbox" />
        </div>

        <div class="toggle-row">
          <div>
            <strong>Таймаут ответа нейросети-рерайтера (мс)</strong>
            <div style="color: var(--muted); font-size: 12.5px;">При превышении оркестратор мгновенно переходит на локальный BM25-фолбэк.</div>
          </div>
          <input id="inpTimeout" type="number" min="3000" max="60000" step="1000" style="width: 120px;" />
        </div>

        <div style="margin-top: 16px;">
          <button id="btnSaveSettings" class="btn btn-primary">Сохранить настройки</button>
        </div>
      </div>
    </section>

    <section id="tab-hosts" class="panel">
      <div class="card">
        <h2>Подключение к ИИ-программам и IDE</h2>
        <p class="sub">Нативные хуки для Antigravity / Claude Code / Cursor и универсальный локальный MCP-сервер + правило для OpenCode / VS Code / Cline / Roo / Codex.</p>
        <div id="hostsList"></div>
      </div>
    </section>

    <section id="tab-playground" class="panel">
      <div class="card">
        <h2>Песочница технического рерайта и подбора скиллов</h2>
        <p class="sub">Проверьте, как оркестратор перепишет любой ваш запрос и какие скиллы, MCP и субагенты подключит.</p>
        <div class="field">
          <label for="testPromptInput">Тестовый запрос (на русском или английском)</label>
          <textarea id="testPromptInput" rows="3" placeholder="сделай лендинг для кофейни по этому макету и подключи базу пользователей"></textarea>
        </div>
        <div class="row" style="margin-bottom: 14px;">
          <div class="field grow" style="margin-bottom: 0;">
            <label for="testAttach">Вложение (необязательно, например hero-mockup.png или report.xlsx)</label>
            <input id="testAttach" type="text" placeholder="hero-mockup.png" />
          </div>
          <label style="display:flex; align-items:center; gap:6px; margin-top:20px; color:var(--muted); font-size:13px;">
            <input id="chkNoLlm" type="checkbox" /> Только быстрый локальный индекс (без LLM)
          </label>
          <button id="btnRunTest" class="btn btn-primary" style="margin-top: 18px;">Запустить проверку</button>
        </div>
        <pre id="testOutput" class="output">Нажмите «Запустить проверку», чтобы увидеть результат рерайта и маршрутизации.</pre>
      </div>

      <div class="card">
        <div class="row" style="justify-content: space-between; margin-bottom: 12px;">
          <div>
            <h2 style="margin:0;">Индекс локальных скиллов и плагинов</h2>
            <p class="sub" style="margin:2px 0 0;">Полный поиск по всем установленным скиллам, включая скрытые лимитом контекста.</p>
          </div>
          <button id="btnReindex" class="btn">Пересобрать индекс</button>
        </div>
        <div class="stats-row" id="indexStats"></div>
        <div class="row" style="margin-bottom: 14px;">
          <input id="skillSearch" class="grow" type="text" placeholder="Поиск по скиллам на русском или английском (например: презентация, supabase, react, тесты)..." />
          <button id="btnSearchSkills" class="btn">Найти</button>
        </div>
        <div id="skillsResults"></div>
      </div>
    </section>
  </div>

  <div id="toast" class="toast"></div>

  <script>
    const TOKEN = document.querySelector('meta[name="orch-token"]')?.getAttribute('content') || '';
    let currentState = null;
    let selectedMode = 'smart_autopilot';

    function showToast(msg, isError = false) {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.className = 'toast ' + (isError ? 'err' : 'ok');
      el.style.display = 'block';
      clearTimeout(el._timer);
      el._timer = setTimeout(() => { el.style.display = 'none'; }, 4200);
    }

    async function api(path, options = {}) {
      const headers = { 'Content-Type': 'application/json', 'x-orch-token': TOKEN, ...(options.headers || {}) };
      const res = await fetch(path, { ...options, headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
      return data;
    }

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
      });
    });

    document.querySelectorAll('.mode-card').forEach((card) => {
      card.addEventListener('click', () => {
        selectedMode = card.dataset.mode;
        renderModeCards();
      });
    });

    function renderModeCards() {
      document.querySelectorAll('.mode-card').forEach((card) => {
        card.classList.toggle('selected', card.dataset.mode === selectedMode);
      });
    }

    function escapeHtml(str) {
      return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function renderState(state) {
      currentState = state;
      selectedMode = state.config.mode;
      document.getElementById('headerStatus').textContent =
        state.config.activeProvider + ' / ' + state.config.activeModel + ' · ' + state.config.mode;
      document.getElementById('configPathBadge').textContent = state.configPath;
      document.getElementById('chkStopGate').checked = Boolean(state.config.stopGate);
      document.getElementById('chkUserCard').checked = Boolean(state.config.showUserCard);
      document.getElementById('inpTimeout').value = state.config.timeoutMs || 14000;
      renderModeCards();

      const provList = document.getElementById('providersList');
      provList.innerHTML = state.providers.map((p) => {
        const isActive = p.id === state.config.activeProvider;
        const modelInfo = isActive ? state.config.activeModel : (p.declaredModels[0] || 'auto');
        return '<div class="list-item">' +
          '<div><strong>' + escapeHtml(p.name) + ' <span class="mono" style="color:var(--muted)">(' + escapeHtml(p.id) + ')</span></strong>' +
          '<small>' + escapeHtml(p.kind) + (p.baseURL ? ' · ' + escapeHtml(p.baseURL) : '') + ' · Ключ: ' + escapeHtml(p.maskedKey) + '</small></div>' +
          '<div class="row">' +
          (isActive ? '<span class="badge badge-active">Активен: ' + escapeHtml(modelInfo) + '</span>' :
            '<button class="btn" data-activate="' + escapeHtml(p.id) + '" data-default-model="' + escapeHtml(modelInfo) + '">Активировать</button>') +
          '<button class="btn" data-check-prov="' + escapeHtml(p.id) + '">Модели</button>' +
          (p.id !== 'agy' ? '<button class="btn btn-danger" data-del-prov="' + escapeHtml(p.id) + '">Удалить</button>' : '') +
          '</div></div>';
      }).join('');

      provList.querySelectorAll('[data-activate]').forEach((b) => {
        b.addEventListener('click', async () => {
          try {
            const id = b.getAttribute('data-activate');
            const defModel = b.getAttribute('data-default-model');
            const modelToUse = defModel && defModel !== 'auto' ? defModel : (id === 'agy' ? 'gemini-4-hydrogen-low' : currentState.config.activeModel);
            await api('/api/settings', { method: 'POST', body: JSON.stringify({ activeProvider: id, activeModel: modelToUse }) });
            showToast('Активирован провайдер ' + id);
            await refresh();
          } catch (e) { showToast(e.message, true); }
        });
      });

      provList.querySelectorAll('[data-check-prov]').forEach((b) => {
        b.addEventListener('click', async () => {
          const id = b.getAttribute('data-check-prov');
          document.getElementById('provId').value = id;
          await runDiscovery({ providerId: id });
        });
      });

      provList.querySelectorAll('[data-del-prov]').forEach((b) => {
        b.addEventListener('click', async () => {
          try {
            const id = b.getAttribute('data-del-prov');
            await api('/api/provider', { method: 'DELETE', body: JSON.stringify({ id }) });
            showToast('Провайдер ' + id + ' удалён');
            await refresh();
          } catch (e) { showToast(e.message, true); }
        });
      });

      const hostsList = document.getElementById('hostsList');
      hostsList.innerHTML = state.hosts.map((h) => {
        return '<div class="list-item">' +
          '<div><strong>' + escapeHtml(h.label) + '</strong>' +
          '<small>' + (h.mode === 'native-hooks' ? 'Нативные хуки (100% автоперехват)' : 'Локальный MCP-сервер + правило AGENTS.md') + ' · ' + escapeHtml(h.markerPath) + '</small></div>' +
          '<div class="row">' +
          (h.detected ? '<span class="badge badge-active">Найден</span>' : '<span class="badge">Не найден</span>') +
          '<button class="btn btn-primary" data-install-host="' + escapeHtml(h.host) + '">Подключить</button>' +
          '</div></div>';
      }).join('');

      hostsList.querySelectorAll('[data-install-host]').forEach((b) => {
        b.addEventListener('click', async () => {
          try {
            const host = b.getAttribute('data-install-host');
            const res = await api('/api/install-host', { method: 'POST', body: JSON.stringify({ host }) });
            showToast(res.message || ('Подключено: ' + host));
            await refresh();
          } catch (e) { showToast(e.message, true); }
        });
      });

      document.getElementById('indexStats').innerHTML =
        '<div class="stat-box"><div class="num">' + state.indexStats.skills + '</div><div class="lbl">Скиллов</div></div>' +
        '<div class="stat-box"><div class="num">' + state.indexStats.plugins + '</div><div class="lbl">Плагинов</div></div>' +
        '<div class="stat-box"><div class="num">' + state.indexStats.subagents + '</div><div class="lbl">Субагентов</div></div>';
    }

    async function runDiscovery(overridePayload) {
      const hint = document.getElementById('discoverHint');
      const sel = document.getElementById('modelSelect');
      hint.textContent = 'Опрос доступных моделей...';
      try {
        const preset = document.getElementById('provPreset').value;
        const payload = overridePayload || {
          providerId: document.getElementById('provId').value.trim() || undefined,
          kind: preset === 'auto' ? undefined : preset,
          baseURL: document.getElementById('provBaseUrl').value.trim() || undefined,
          apiKey: document.getElementById('provApiKey').value.trim() || undefined,
        };
        const res = await api('/api/discover-models', { method: 'POST', body: JSON.stringify(payload) });
        if (!document.getElementById('provId').value.trim() && res.providerId) {
          document.getElementById('provId').value = res.providerId;
        }
        sel.innerHTML = '';
        if (res.models.length === 0) {
          sel.innerHTML = '<option value="">Модели не найдены — введите ID вручную ниже</option>';
          hint.textContent = res.warning || '0 моделей';
        } else {
          res.models.forEach((m) => {
            const opt = document.createElement('option');
            opt.value = m.id;
            opt.textContent = m.id + (m.recommended ? ' [быстрая]' : '') + ' (' + m.source + ')';
            sel.appendChild(opt);
          });
          document.getElementById('modelManual').value = res.models[0].id;
          hint.textContent = 'Найдено моделей: ' + res.models.length + (res.warning ? ' · ' + res.warning : '');
        }
      } catch (e) {
        hint.textContent = 'Ошибка: ' + e.message;
        showToast(e.message, true);
      }
    }

    document.getElementById('modelSelect').addEventListener('change', (e) => {
      if (e.target.value) document.getElementById('modelManual').value = e.target.value;
    });

    document.getElementById('btnDiscover').addEventListener('click', () => runDiscovery());

    document.getElementById('btnSaveProvider').addEventListener('click', async () => {
      try {
        const preset = document.getElementById('provPreset').value;
        const id = document.getElementById('provId').value.trim();
        const name = document.getElementById('provName').value.trim();
        const baseURL = document.getElementById('provBaseUrl').value.trim();
        const apiKey = document.getElementById('provApiKey').value.trim();
        const model = document.getElementById('modelManual').value.trim() || document.getElementById('modelSelect').value;
        const res = await api('/api/provider', {
          method: 'POST',
          body: JSON.stringify({
            id: id || undefined,
            kind: preset === 'auto' ? undefined : preset,
            name: name || undefined,
            baseURL: baseURL || undefined,
            apiKey: apiKey || undefined,
            model: model || undefined,
            setActive: true,
          }),
        });
        document.getElementById('provApiKey').value = '';
        showToast('Сохранено (0600) и активировано: ' + res.activeProvider + ' / ' + res.activeModel);
        await refresh();
      } catch (e) { showToast(e.message, true); }
    });

    document.getElementById('btnImportOpenCode').addEventListener('click', async () => {
      try {
        const rawJson = document.getElementById('openCodeJson').value.trim();
        const res = await api('/api/import-opencode-json', { method: 'POST', body: JSON.stringify({ rawJson }) });
        document.getElementById('openCodeJson').value = '';
        showToast('Импортировано провайдеров: ' + res.importedIds.join(', '));
        await refresh();
      } catch (e) { showToast(e.message, true); }
    });

    document.getElementById('btnSaveSettings').addEventListener('click', async () => {
      try {
        await api('/api/settings', {
          method: 'POST',
          body: JSON.stringify({
            mode: selectedMode,
            stopGate: document.getElementById('chkStopGate').checked,
            showUserCard: document.getElementById('chkUserCard').checked,
            timeoutMs: Number(document.getElementById('inpTimeout').value) || 14000,
          }),
        });
        showToast('Настройки оркестрации сохранены');
        await refresh();
      } catch (e) { showToast(e.message, true); }
    });

    document.getElementById('btnRunTest').addEventListener('click', async () => {
      const out = document.getElementById('testOutput');
      const prompt = document.getElementById('testPromptInput').value.trim();
      if (!prompt) { showToast('Введите тестовый запрос', true); return; }
      out.textContent = 'Выполняется анализ и рерайт...';
      try {
        const att = document.getElementById('testAttach').value.trim();
        const disableLlm = document.getElementById('chkNoLlm').checked;
        const res = await api('/api/test-prompt', {
          method: 'POST',
          body: JSON.stringify({ prompt, attachments: att ? [att] : [], disableLlm }),
        });
        out.textContent = res.userCard + '\\n\\n' + '─'.repeat(50) + '\\n\\n' + res.systemInstruction;
      } catch (e) {
        out.textContent = 'Ошибка: ' + e.message;
        showToast(e.message, true);
      }
    });

    async function searchSkills() {
      const q = document.getElementById('skillSearch').value.trim();
      const box = document.getElementById('skillsResults');
      try {
        const res = await api('/api/skills?q=' + encodeURIComponent(q), { method: 'GET' });
        if (res.skills.length === 0) {
          box.innerHTML = '<p style="color:var(--muted)">Ничего не найдено.</p>';
          return;
        }
        box.innerHTML = res.skills.map((s) =>
          '<div class="list-item"><div><strong>' + escapeHtml(s.name) + ' <span class="badge">' + escapeHtml(s.source) + '</span></strong>' +
          '<small>' + escapeHtml(s.description.slice(0, 180)) + '</small></div>' +
          '<span class="mono" style="color:var(--muted)">' + (s.score !== undefined ? 'score ' + s.score : '') + '</span></div>'
        ).join('');
      } catch (e) { showToast(e.message, true); }
    }

    document.getElementById('btnSearchSkills').addEventListener('click', searchSkills);
    document.getElementById('skillSearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') searchSkills(); });
    document.getElementById('btnReindex').addEventListener('click', async () => {
      try {
        const res = await api('/api/reindex', { method: 'POST', body: '{}' });
        showToast('Индекс пересобран: ' + res.skills + ' скиллов');
        await refresh();
      } catch (e) { showToast(e.message, true); }
    });

    async function refresh() {
      const state = await api('/api/state', { method: 'GET' });
      renderState(state);
    }

    refresh().then(searchSkills).catch((e) => showToast(e.message, true));
  </script>
</body>
</html>`;
}
