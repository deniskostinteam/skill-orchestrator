<p align="center">
  <img src="assets/logo.png" width="200" alt="Skill Orchestrator — AI Conductor Logo" />
</p>

<h1 align="center">Skill Orchestrator</h1>

<p align="center">
  <strong>Кросс-платформенный оркестратор скиллов, плагинов (MCP), субагентов и технического рерайта промптов для ИИ-агентов</strong>
</p>

<p align="center">
  <a href="https://github.com/deniskostinteam/skill-orchestrator/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/deniskostinteam/skill-orchestrator/ci.yml?branch=main&label=CI&style=flat-square" alt="CI Status" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20-38B27B?style=flat-square" alt="Node >= 20" />
  <img src="https://img.shields.io/badge/license-MIT-E2A84B?style=flat-square" alt="MIT License" />
  <img src="https://img.shields.io/badge/hosts-Antigravity%20%7C%20Claude%20%7C%20Cursor%20%7C%20OpenCode%20%7C%20VS%20Code%20%7C%20Cline%20%7C%20Roo%20%7C%20Codex-181B22?style=flat-square" alt="Supported Hosts" />
</p>

---

## Зачем нужен Skill Orchestrator?

Когда у вас установлены десятки или сотни скиллов (`SKILL.md`), плагинов, MCP-серверов и субагентов, возникают 3 системные проблемы:

1. **Лимит контекстного бюджета скрывает скиллы:** большинство ИИ-сред загружают в системный промпт только часть описаний — сотни остальных скиллов и скиллы с `disable-model-invocation: true` остаются «невидимыми» для агента.
2. **Обычный разговорный запрос слишком размыт:** формулировка в духе *«сделай лендинг по макету и прикрути базу пользователей»* заставляет агента гадать вместо работы по чёткому ТЗ.
3. **Нет динамического переподбора по ходу работы:** если в середине задачи команда падает с ошибкой TypeScript, скачивается `.xlsx`-таблица или открывается SQL-миграция, агент часто не вспоминает переключиться на профильный скилл или субагента.

**Skill Orchestrator** работает как **дирижёр** перед основной моделью и между её шагами:
- индексирует **100% локально установленных скиллов, плагинов, MCP и субагентов** (включая скрытые контекстным бюджетом) с двуязычным поиском **RU ↔ EN** и распознаванием **мультимодальных вложений** (`.png`/`.webp`, `.xlsx`, `.docx`, `.pptx`, `.pdf`, `.sql`);
- переписывает обычный запрос в структурированную **техническую постановку без выдумывания требований** и передаёт главной модели **парой**: дословный оригинал + ТЗ + точные пути к нужным `SKILL.md`;
- отслеживает ответы инструментов и динамически подключает нужные скиллы/плагины без повторов в рамках сессии;
- контролирует финальную проверку кода (`Stop`-гейт);
- даёт удобную **локальную Web-панель настроек** для подключения любых API-ключей, живого автопоиска доступных моделей и импорта сторонних провайдеров формата OpenCode.

---

## Архитектура

> **Интерактивная карта разработки (`/graphify`):**
> - Архитектурный отчёт с ключевыми узлами и сообществами: [graphify-out/GRAPH_REPORT.md](graphify-out/GRAPH_REPORT.md)
> - Интерактивный граф (открывается в браузере без сервера): `graphify-out/graph.html`
> - Автообновление карты после изменений кода: `npm run map` (или автоматически через `graphify hook install`)

```mermaid
flowchart TD
    subgraph P0["Контур 0 · Индексатор экосистемы"]
        SCAN["Multi-Host Scanner\n~/.gemini · ~/.claude · ~/.config/opencode · ~/.cursor · ~/.roo · ~/.agents"] --> IDX[("skill-index.json\nВсе скиллы, MCP, субагенты\n+ RU/EN синонимы + модальности")]
    end

    subgraph P1["Контур 1 · Входной рерайтер и роутер"]
        USER["Запрос пользователя + вложения"] --> BM25["BM25 + RU/EN пре-фильтр (<15 мс)\nТоп-15 кандидатов"]
        BM25 --> LLM["Нейросеть-дирижёр\n(agy CLI без ключей / Gemini / OpenRouter / OpenAI / Anthropic / OpenCode Gateway)"]
        LLM --> PAIR["Пара для главной модели:\n1) Дословный оригинал\n2) Техническое ТЗ без додумывания\n3) Точные SKILL.md + MCP + субагенты"]
    end

    subgraph P2["Контур 2 · Реакция на ответы инструментов"]
        OUT["Вывод команд / ошибки / новые файлы"] --> DET["Детектор сигналов + дедупликация сессии"]
        DET -->|"Ошибка / новый стек / формат"| INJ["Автоподключение профильного скилла или субагента"]
    end

    subgraph P3["Контур 3 · Контроль завершения (Stop-Gate)"]
        DONE["Попытка завершить ход"] --> GATE{"Правился код без проверки?"}
        GATE -->|"Да (1 раз)"| VER["Напоминание verification-before-completion"]
        GATE -->|"Нет"| OK["Завершение ответа"]
    end

    UI["Локальная Web-панель (127.0.0.1:4789)\nAPI-ключи · Автопоиск моделей · Режимы · IDE"] -.-> LLM
```

---

## Быстрая установка

### Требования
- **Node.js 20+** (`node -v`)
- `git`

### Шаг 1. Клонирование и сборка

```bash
git clone https://github.com/deniskostinteam/skill-orchestrator.git
cd skill-orchestrator
npm install
npm run build
```

*(Опционально)* Сделайте команду `skill-orchestrator` доступной глобально из любой директории:

```bash
npm link
```

### Шаг 2. Настройка через локальную Web-панель (рекомендуется)

Запустите локальный пульт управления (или установите плагин Antigravity — после этого Web UI запускается в фоне автоматически и открывается в 1 клик прямо со страницы **Plugins → Skill Orchestrator**):

```bash
node dist/cli.js ui --open
# или в фоне:
skill-orchestrator ui --daemon --open
```

Откройте в браузере **`http://127.0.0.1:4789`** (на удалённом сервере / VPS оркестратор автоматически слушает `0.0.0.0:4789`, генерирует защитный `uiAccessToken` с `HttpOnly`-сессией и подставляет готовую 1-клик ссылку вида `http://203.0.113.10:4789/?token=...` прямо на страницу **Plugins → Skill Orchestrator → Overview**; получить или перевыпустить ссылку из терминала можно командой `node dist/cli.js ui-url [--rotate-token]`).

<p align="center">
  <img src="assets/ui-preview.png" width="880" alt="Skill Orchestrator — Apple/Tesla Liquid Glass Web UI" />
</p>

В Web-панели (в светлом стиле Apple Liquid Glass × Tesla Console) доступны 4 раздела:
1. **API-ключи и модели:**
   - Вставьте API-ключ (**Google Gemini**, **OpenRouter**, **OpenAI**, **Anthropic**, **Groq**, **DeepSeek**, локальный **Ollama** или сторонний OpenAI-совместимый шлюз) или выберите бесплатный режим без ключей **Antigravity CLI (`agy`)**.
   - Нажмите **«Проверить ключ и загрузить модели»** — оркестратор сам определит провайдера по формату ключа/URL, опросит `/models`, отфильтрует не-чатовые модели (`embedding`, `tts`, `whisper`) и пометит быстрые модели значком `[быстрая]`.
   - Выберите модель и нажмите **«Сохранить и активировать»**.
   - **Импорт JSON формата OpenCode:** вставьте блок `provider` прямо в текстовое поле и нажмите **«Импортировать провайдеры»**.
2. **Режимы работы:** переключение между `smart_autopilot`, `full_autopilot` и `confirm_always`, тумблеры `Stop`-гейта и карточки в чате.
3. **Подключение к IDE:** автоопределение установленных программ и подключение в 1 клик.
4. **Тест рерайта и каталог скиллов:** живая песочница проверки промптов (включая вложения вроде `hero-mockup.png`) и поиск по всем 400+ локальным скиллам.

> Альтернатива без браузера — интерактивный мастер в терминале:
> ```bash
> node dist/cli.js init
> ```

---

## Подключение к разным ИИ-программам

Установщик использует **нативные хуки** там, где программа умеет перехватывать сообщения до вызова модели, и **локальный stdio MCP-сервер + правило `AGENTS.md`** в программах без `PreInvocation`-хуков.

| Программа | Механизм интеграции | Команда установки | Что создаётся / обновляется |
| :--- | :--- | :--- | :--- |
| **Antigravity (App / CLI / IDE)** | Нативный плагин + `SessionStart` / `PreInvocation` / `Stop` хуки + автозапуск Web UI (`mcp_config.json`) + логотип | `node dist/cli.js install --host antigravity` | `~/.gemini/config/plugins/skill-orchestrator/` (`plugin.json`, `hooks.json`, `mcp_config.json`, `rules/AGENTS.md`, `skills/orchestrator-ui/SKILL.md`, `assets/logo.png`) |
| **Claude Code** | Нативные хуки `UserPromptSubmit` / `PostToolUse` / `Stop` | `node dist/cli.js install --host claude-code` | `~/.claude/settings.json` |
| **Cursor** | Нативный хук `beforeSubmitPrompt` | `node dist/cli.js install --host cursor` | `~/.cursor/hooks.json` |
| **OpenCode** | Локальный MCP-сервер + глобальное правило | `node dist/cli.js install --host opencode` | `~/.config/opencode/opencode.json`, `~/.config/opencode/AGENTS.md` |
| **VS Code (Copilot / MCP)** | Workspace MCP-сервер + инструкции Copilot | `node dist/cli.js install --host vscode` | `.vscode/mcp.json`, `.github/copilot-instructions.md` |
| **Cline** | Локальный MCP-сервер + правило | `node dist/cli.js install --host cline` | `~/.cline/mcp_settings.json`, `~/.cline/rules/skill-orchestrator.md` |
| **Roo Code** | Локальный MCP-сервер + правило | `node dist/cli.js install --host roo` | `~/.roo/mcp_settings.json`, `~/.roo/rules/skill-orchestrator.md` |
| **Codex CLI** | Локальный MCP-сервер + глобальное правило | `node dist/cli.js install --host codex` | `~/.codex/skill-orchestrator-mcp.json`, `~/.codex/AGENTS.md` |
| **Все найденные сразу** | Автоопределение установленных хостов | `node dist/cli.js install --host all` | Все обнаруженные программы |

---

## Три режима оркестрации

Вы можете переключать режим в любой момент через Web-панель или командой `node dist/cli.js mode <режим>`:

| Режим | Поведение | Когда использовать |
| :--- | :--- | :--- |
| `smart_autopilot` *(по умолчанию)* | Чёткие задачи переписывает и запускает сразу. Если запрос размыт — сначала задаёт 2–3 уточняющих вопроса | Оптимальный ежедневный режим |
| `full_autopilot` | Всегда переписывает запрос в ТЗ, подключает скиллы и сразу начинает выполнение | Максимальная скорость, потоковые задачи |
| `confirm_always` | Всегда показывает переписанное ТЗ и выбранные скиллы, ожидая вашего «да» / «ок» | Критичные проекты и полный контроль |

*(Короткие реплики-подтверждения вроде «да», «ок», «продолжай», «спасибо» и слэш-команды `/...` автоматически пропускаются за 1 мс без повторного рерайта.)*

---

## Конфигурация и сторонние провайдеры (формат OpenCode)

Все настройки и ключи хранятся **вне git-репозитория** в файле `~/.config/skill-orchestrator/config.json` с правами доступа `0600`.

### Импорт готового файла OpenCode одной командой

```bash
node dist/cli.js import-opencode ~/.config/opencode/opencode.json
```

### Пример `~/.config/skill-orchestrator/config.json` со сторонним провайдером

Если сторонний шлюз не отдаёт эндпоинт `GET /v1/models`, оркестратор автоматически подхватит явно указанный список из блока `models` (а если `/v1/models` доступен — объединит оба списка):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mode": "smart_autopilot",
  "activeProvider": "my-gateway",
  "activeModel": "claude-sonnet-5",
  "stopGate": true,
  "showUserCard": true,
  "timeoutMs": 14000,
  "provider": {
    "my-gateway": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "My Custom Gateway",
      "options": {
        "baseURL": "https://gateway.example.com/v1",
        "apiKey": "sk-YOUR_API_KEY_HERE"
      },
      "models": {
        "claude-sonnet-5": { "name": "Claude Sonnet 5" },
        "gpt-6-sol": { "name": "GPT-6 Sol" }
      }
    }
  }
}
```

> **Поддержка переменных окружения:** вместо прямого ключа можно указать `"apiKey": "${MY_GATEWAY_API_KEY}"` — значение будет подставлено из окружения при запуске.

### Поддерживаемые провайдеры и автоопределение

- **`agy`** — встроенный Antigravity CLI (работает без внешних API-ключей, по умолчанию `gemini-4-hydrogen-low`, с защитой от рекурсии `SKILL_ORCHESTRATOR_INTERNAL=1`).
- **Google Gemini API** (префикс ключа `AIza...`, опрос `/v1beta/models`).
- **OpenRouter** (`sk-or-...`, опрос `/api/v1/models`).
- **OpenAI** (`sk-...`, опрос `/v1/models`).
- **Anthropic Claude API** (`sk-ant-...`, опрос `/v1/models`).
- **Groq** (`gsk_...`), **DeepSeek**, локальный **Ollama** (`http://localhost:11434/v1`) и **любые OpenAI-совместимые прокси** (`@ai-sdk/openai-compatible`).

---

## Справочник CLI и MCP-инструментов

### Команды CLI

```bash
# Запустить локальную Web-панель настроек (http://127.0.0.1:4789)
node dist/cli.js ui [--port 4789]

# Интерактивный терминальный мастер настройки
node dist/cli.js init

# Показать активный режим, провайдер, модель и статистику индекса
node dist/cli.js status

# Переключить режим оркестрации
node dist/cli.js mode <smart_autopilot|full_autopilot|confirm_always>

# Узнать доступные модели для провайдера или проверить произвольный ключ
node dist/cli.js models --provider agy
node dist/cli.js models --provider my-gateway
node dist/cli.js models --key "sk-YOUR_API_KEY_HERE" [--base-url https://.../v1]

# Импортировать секцию provider из OpenCode JSON
node dist/cli.js import-opencode /path/to/opencode.json

# Пересобрать индекс всех установленных скиллов, плагинов и субагентов
node dist/cli.js index

# Протестировать рерайт и маршрутизацию на любом запросе (dry-run)
node dist/cli.js test-prompt "сделай лендинг по макету и подключи postgres" --attachment hero.png
node dist/cli.js test-prompt "разбери ошибку сборки" --no-llm

# Подключить к IDE / агентам
node dist/cli.js install --host <antigravity|claude-code|cursor|opencode|vscode|cline|roo|codex|all>

# Запустить stdio JSON-RPC 2.0 MCP-сервер
node dist/cli.js mcp
```

### MCP-инструменты (`dist/mcp.js`)

Для программ без нативных хуков (VS Code, OpenCode, Cline, Roo Code, Codex) предоставляются 4 инструмента:
- `orchestrate_prompt(prompt, attachments?, cwd?, conversationId?)` — рерайт запроса + подбор скиллов/MCP/субагентов.
- `orchestrate_reaction(toolOutput, conversationId?)` — реактивный подбор новых скиллов по ошибкам/файлам в ответе.
- `search_all_skills(query, limit?)` — поиск по всему локальному индексу скиллов (RU/EN).
- `orchestrator_status()` — текущие настройки и статистика индекса.

---

## Безопасность и приватность

- **Ключи вне репозитория:** файл `~/.config/skill-orchestrator/config.json` создаётся с правами `0600` (доступен только владельцу).
- **Только `127.0.0.1`:** локальная Web-панель не слушает внешние сетевые интерфейсы.
- **CSRF-защита:** все изменяющие `POST`/`DELETE`-запросы Web-панели проверяют случайный сессионный заголовок `x-orch-token` и `Host`.
- **Маскирование секретов:** `GET /api/state` никогда не возвращает сырые API-ключи в браузер (только маскированный вид `sk-a...9f2c`).
- **Fail-open хуки и защита от рекурсии:** при таймауте или недоступности сети хук мгновенно переключается на локальный BM25-фолбэк, а переменная `SKILL_ORCHESTRATOR_INTERNAL=1` исключает рекурсивные вызовы `agy`.

---

## Разработка и тесты

```bash
npm run typecheck   # Проверка типов TypeScript (strict)
npm run build       # Сборка автономных бандлов dist/cli.js, dist/hook.js, dist/mcp.js
npm test            # Запуск модульных и интеграционных тестов (node --test)
```

---

## English Quick Start

**Skill Orchestrator** is a cross-platform AI prompt rewriter and skill/plugin router supporting **Antigravity, Claude Code, Cursor, OpenCode, VS Code, Cline, Roo Code, and Codex**.

```bash
git clone https://github.com/deniskostinteam/skill-orchestrator.git
cd skill-orchestrator
npm install && npm run build

# Launch the local Web Settings Panel (http://127.0.0.1:4789)
node dist/cli.js ui

# Or install directly into your AI coding environment(s)
node dist/cli.js install --host all
```

- **Hybrid LLM Rewriting:** Zero-key native `agy` CLI mode out of the box, plus live model auto-discovery for Gemini, OpenRouter, OpenAI, Anthropic, Groq, DeepSeek, Ollama, and OpenCode-format custom OpenAI-compatible gateways.
- **Full Skill Indexing:** Indexes every local `SKILL.md`, plugin, MCP server, and subagent across hosts so context-budget truncation never hides relevant skills.
- **3 Selectable Modes:** `smart_autopilot`, `full_autopilot`, and `confirm_always`.

## License

[MIT](LICENSE)
