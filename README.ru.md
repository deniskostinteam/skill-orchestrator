<p align="center">
  <img src="assets/logo.jpg" alt="Skill Orchestrator Logo" width="128" style="border-radius: 22px;" />
</p>

<h1 align="center">Skill Orchestrator v2.0</h1>

<p align="center">
  <strong>Локальный BM25F-роутер скиллов, опциональный LLM-реранкер/рерайтер, Stop-гейт верификации и read-only MCP-каталог для AI-агентов.</strong>
</p>

<p align="center">
  <a href="./README.md">English</a> · Русский · <a href="./SECURITY.md">Безопасность</a> · <a href="./CHANGELOG.md">История изменений</a>
</p>

---

## Зачем нужен Skill Orchestrator v2?

Когда в окружении установлены десятки и сотни `SKILL.md`, плагинов, MCP-серверов и субагентов (Antigravity, Claude Code, OpenCode, Codex, Cursor, VS Code), загрузка всего каталога в контекст тратит токены и ухудшает точность выбора.

**Skill Orchestrator v2** подбирает 1–3 релевантных скилла локально за **~2 мс**, с **нулевыми runtime-зависимостями** и **без единого сетевого запроса по умолчанию**:

- **Локальный режим по умолчанию (`hint`):** Настоящий **BM25F** + встроенный RU/EN стеммер (Snowball) + стоп-слова + двуязычные синонимы по границам слов + сигналы стека репозитория + MMR-дедупликация. Ваши промпты не покидают машину, пока вы явно не включите внешний LLM.
- **Протокол решений и отмены (BambooGap):** Отправляет компактную подсказку с `routingId` / `registryHash` (~60–120 токенов), отменяет устаревшие скиллы с прошлого хода, не дублирует сырой промпт и отделяет `disable-model-invocation: true` скиллы (включая встроенный `/spec`) в ручные подсказки.
- **Опциональные LLM-режимы (`hint+rerank` и `rewrite`):** LLM-доранжирование при спорных кандидатах (`3.5с` таймаут) или структурированная техпостановка (`8с` таймаут) с редактированием секретов, nonce-тегами `<untrusted_prompt_${nonce}>`, строгой валидацией по индексу и явным fallback на `local-bm25f`.
- **Монотонный Stop-гейт и реактивные подсказки только на сбои shell:** Блокирует завершение не более одного раза за ход, если код редактировался после последнего запуска тестов/сборки (`editSeq > verifySeq`), определяет реальные команды проверки из `package.json`/`Cargo.toml`/`go.mod`/`pyproject.toml`/`Makefile`, а реактивный дебаг включается только при `exitCode !== 0`.
- **Безопасность по умолчанию:** Workspace Trust Gate (`skill-orchestrator trust <dir>`), защита от SSRF на уровне сокета/DNS, фиксация канонических URL провайдеров, атомарный конфиг `0600`, приватные сессии `0700` (без `/tmp`), read-only MCP-сервер (`readOnlyHint: true`) и Web UI по требованию с обязательной авторизацией по одноразовому `#ticket=` + `HttpOnly` cookie + CSRF + CSP даже на `127.0.0.1`.

---

## Измеренные метрики качества и скорости

Все цифры воспроизводятся локально через `npm run eval` и `npm run bench` (и проверяются в CI на Linux, macOS и Windows с Node 20 и 22):

| Метрика | Измеренный результат | Команда |
| :--- | :--- | :--- |
| **Eval-набор** | 64 двуязычных RU/EN запроса (61 технический + 3 тривиальных + ловушки подстрок) | `node dist/cli.js eval` |
| **Precision@3** | **1.0000** (100%) | `node dist/cli.js eval` |
| **Recall@5** | **1.0000** (100%) | `node dist/cli.js eval` |
| **Ошибки на ловушках** | **0** (`"build"`, `"guide"`, `"digit"`, `"планшет"`, `"ок, давай"`, `"SQL"`, `"баг"`) | `node dist/cli.js eval` |
| **Бенчмарк на 500 скиллах (p50)** | **1.52 мс** | `node dist/cli.js bench` |
| **Бенчмарк на 500 скиллах (p95)** | **2.82 мс** (бюджет: `< 50 мс`) | `node dist/cli.js bench` |
| **Runtime-зависимости** | **0** (`dependencies: {}`) | `package.json` |

---

## Матрица поддержки хостов

| Хост | Статус | Хуки авто-роутинга | Read-Only MCP | Правила | Stop-гейт | Примечание |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **Antigravity** | Проверен | Да (`PreInvocation`, `PostToolUse`, `Stop`) | Да | Да (`AGENTS.md` + `/spec`) | Да | Плагин в `~/.gemini/config/plugins/skill-orchestrator` |
| **Claude Code** | Проверен | Да (`UserPromptSubmit`, `PostToolUse`, `Stop`) | — | Да (`~/.claude/CLAUDE.md`) | Да | Сохраняет существующие хуки; создаёт `.bak` |
| **OpenCode** | Проверен | — | Да | Да (`~/.config/opencode/AGENTS.md`) | — | Локальный MCP в `~/.config/opencode/opencode.json` |
| **OpenAI Codex CLI** | Проверен | — | Да | Да (`~/.codex/AGENTS.md`) | — | Секция `[mcp_servers.skill_orchestrator]` в конце `~/.codex/config.toml` |
| **Cursor** | Проверен | — | Да | Да (`~/.cursor/rules/skill-orchestrator.mdc`) | — | MCP + правило; удаляет устаревший `beforeSubmitPrompt` |
| **VS Code (Copilot)** | Проверен | — | Да | Да (`.github/copilot-instructions.md`) | — | Требует явный флаг `--workspace <dir>` |
| **Cline** | Экспериментальный | — | Да | Да (`~/.cline/rules/skill-orchestrator.md`) | — | Путь MCP зависит от профиля VS Code |
| **Roo Code** | Экспериментальный | — | Да | Да (`~/.roo/rules/skill-orchestrator.md`) | — | Требует явный флаг `--workspace <dir>` |

Каждый установщик поддерживает `--dry-run`, транзакционные бэкапы `.bak` с откатом, отказ от перезаписи битого JSON и чистое удаление (`uninstall`).

---

## Быстрый старт

### 1. Сборка из исходников (Node >= 20)

```bash
git clone https://github.com/deniskostinteam/skill-orchestrator.git
cd skill-orchestrator
npm ci
npm run build
npm link   # опционально: делает команду `skill-orchestrator` доступной глобально
```

### 2. Предпросмотр и установка для IDE / CLI

```bash
# Сначала посмотрите план изменений через --dry-run
skill-orchestrator install --host antigravity --dry-run
skill-orchestrator install --host antigravity

# Другие проверенные хосты:
skill-orchestrator install --host claude-code
skill-orchestrator install --host opencode
skill-orchestrator install --host codex
skill-orchestrator install --host cursor
skill-orchestrator install --host vscode --workspace /path/to/repo

# Диагностика установки
skill-orchestrator doctor
```

### 3. Доверие к скиллам репозитория (Workspace Trust Gate)

Локальные `SKILL.md` внутри проекта (`.claude/skills`, `.agents/skills`, `.gemini/skills`, `.cursor/skills`, `.github/skills`) игнорируются до явного подтверждения:

```bash
skill-orchestrator trust /path/to/repo
skill-orchestrator untrust /path/to/repo
```

### 4. Режимы работы

```bash
skill-orchestrator mode hint                      # По умолчанию: 100% локально (BM25F, 0 сети)
skill-orchestrator mode hint+rerank               # Локальный BM25F + LLM только при спорном топ-2
skill-orchestrator mode rewrite --policy smart    # Опциональная техпостановка (8с таймаут)
skill-orchestrator mode off                       # Временное отключение
```

---

## Веб-панель настроек (по требованию)

Веб-панель **никогда не запускается автоматически** в хуках или MCP. Запускайте её вручную при необходимости:

```bash
skill-orchestrator ui
```

Сервер слушает `127.0.0.1:4789`, выводит одноразовую ссылку входа (`http://127.0.0.1:4789/#ticket=...`, действительна 5 минут), устанавливает подписанную `HttpOnly; SameSite=Strict` cookie с CSRF-защитой и автоматически останавливается после 30 минут простоя.

### Запуск на удалённом Linux-сервере

Оставьте привязку к `127.0.0.1` и пробросьте порт через SSH-туннель:

```bash
# На локальном компьютере:
ssh -L 4789:127.0.0.1:4789 user@your-server-host

# На сервере:
skill-orchestrator ui
```

Откройте выведенную ссылку `http://127.0.0.1:4789/#ticket=...` в браузере на локальном компьютере.

---

## Основные команды CLI

```bash
skill-orchestrator init                                  # Интерактивная настройка (скрытый ввод ключа)
skill-orchestrator install --host <id> [--dry-run] [--workspace <dir>]
skill-orchestrator uninstall --host <id> [--dry-run] [--workspace <dir>]
skill-orchestrator doctor [--workspace <dir>] [--json]   # Проверка конфига, индекса, доверия и хостов
skill-orchestrator status [--json]                       # Текущий режим, провайдер и индекс
skill-orchestrator trust [dir] / untrust [dir]           # Управление доверенными проектами
skill-orchestrator index [--force] [--show-conflicts]    # Пересборка индекса и поиск дублей
skill-orchestrator changes                               # Список новых/изменённых/удалённых скиллов
skill-orchestrator check [--json]                        # Линтер SKILL.md (размер, истечение, конфликты)
skill-orchestrator search <запрос> [--limit N]           # Локальный BM25F-поиск
skill-orchestrator test-prompt "<запрос>" [--no-llm]     # Проверка роутинга без вызова агента
skill-orchestrator mcp-test <tool> [json-args]           # Локальная проверка MCP-инструментов
skill-orchestrator eval                                  # Оценка precision@3 и recall@5 (64 запроса)
skill-orchestrator bench                                 # Замер задержки p50/p95 на 500 скиллах
skill-orchestrator logs [--limit N]                      # Просмотр диагностического лога
skill-orchestrator ui [--port 4789] [--open]             # Запуск Web UI по требованию
```

---

Подробная модель угроз — в [SECURITY.md](./SECURITY.md), список изменений v2.0 — в [CHANGELOG.md](./CHANGELOG.md).

## Лицензия

MIT
