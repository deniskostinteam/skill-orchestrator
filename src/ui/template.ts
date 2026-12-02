export function renderDashboardHtml(csrfToken: string): string {
  const safeToken = csrfToken.replace(/[^a-f0-9]/gi, '');
  return `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="orch-token" content="${safeToken}" />
  <title>Skill Orchestrator — Control Surface</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet" />
  <style>
    :root {
      --canvas: #eceff4;
      --canvas-deep: #dfe5ee;
      --glass-bg: rgba(255, 255, 255, 0.68);
      --glass-strong: rgba(255, 255, 255, 0.84);
      --glass-well: rgba(235, 239, 246, 0.72);
      --glass-border: rgba(15, 23, 42, 0.075);
      --glass-border-strong: rgba(15, 23, 42, 0.14);
      --glass-rim: rgba(255, 255, 255, 0.96);
      --ink: #0f141c;
      --ink-secondary: #525b6b;
      --ink-muted: #7b8494;
      --graphite: #14171f;
      --graphite-hover: #252a36;
      --status-green: #168a57;
      --status-green-bg: rgba(22, 138, 87, 0.10);
      --status-red: #c83e3e;
      --status-red-bg: rgba(200, 62, 62, 0.09);
      --radius-panel: 24px;
      --radius-group: 16px;
      --radius-control: 12px;
      --radius-pill: 999px;
      --shadow-glass:
        inset 0 1px 0 var(--glass-rim),
        inset 0 0 0 1px rgba(255, 255, 255, 0.45),
        0 1px 2px rgba(15, 23, 42, 0.03),
        0 20px 48px -16px rgba(15, 23, 42, 0.09);
      --shadow-pill:
        inset 0 1px 0 rgba(255, 255, 255, 0.95),
        0 2px 8px rgba(15, 23, 42, 0.07),
        0 1px 2px rgba(15, 23, 42, 0.04);
      --font-sans: 'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, sans-serif;
      --font-mono: 'JetBrains Mono', 'SF Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
    }

    * { box-sizing: border-box; }

    ::selection {
      background: rgba(20, 23, 31, 0.14);
      color: var(--ink);
    }

    html {
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
    }

    body {
      margin: 0;
      min-height: 100vh;
      color: var(--ink);
      font-family: var(--font-sans);
      font-size: 14px;
      line-height: 1.55;
      letter-spacing: -0.011em;
      background-color: var(--canvas);
      background-image:
        radial-gradient(ellipse 70% 55% at 12% 0%, rgba(255, 255, 255, 0.96) 0%, rgba(255, 255, 255, 0) 68%),
        radial-gradient(ellipse 60% 50% at 88% 8%, rgba(210, 220, 234, 0.72) 0%, rgba(210, 220, 234, 0) 65%),
        radial-gradient(ellipse 55% 45% at 50% 100%, rgba(223, 230, 240, 0.85) 0%, rgba(223, 230, 240, 0) 70%),
        linear-gradient(rgba(15, 23, 42, 0.025) 1px, transparent 1px),
        linear-gradient(90deg, rgba(15, 23, 42, 0.025) 1px, transparent 1px);
      background-size: 100% 100%, 100% 100%, 100% 100%, 40px 40px, 40px 40px;
      background-attachment: fixed;
    }

    /* Custom macOS-style translucent scrollbars */
    ::-webkit-scrollbar { width: 7px; height: 7px; }
    ::-webkit-scrollbar-track { background: transparent; }
    ::-webkit-scrollbar-thumb {
      background: rgba(15, 23, 42, 0.16);
      border-radius: 999px;
      border: 2px solid transparent;
      background-clip: padding-box;
    }
    ::-webkit-scrollbar-thumb:hover {
      background: rgba(15, 23, 42, 0.28);
      border: 2px solid transparent;
      background-clip: padding-box;
    }

    .shell {
      max-width: 1180px;
      margin: 0 auto;
      padding: 26px 24px 72px;
    }

    /* Header */
    header.topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 14px 20px;
      margin-bottom: 18px;
      border-radius: var(--radius-panel);
      background: var(--glass-bg);
      backdrop-filter: blur(28px) saturate(180%);
      -webkit-backdrop-filter: blur(28px) saturate(180%);
      border: 1px solid var(--glass-border);
      box-shadow: var(--shadow-glass);
      flex-wrap: wrap;
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 14px;
      min-width: 0;
    }

    .brand-logo {
      width: 48px;
      height: 48px;
      border-radius: 14px;
      object-fit: cover;
      outline: 1px solid rgba(15, 23, 42, 0.12);
      outline-offset: -1px;
      box-shadow: 0 6px 16px -4px rgba(15, 23, 42, 0.18);
      flex-shrink: 0;
    }

    .brand h1 {
      margin: 0;
      font-size: 20px;
      font-weight: 600;
      letter-spacing: -0.028em;
      color: var(--ink);
      text-wrap: balance;
    }

    .brand p {
      margin: 2px 0 0;
      color: var(--ink-secondary);
      font-size: 13px;
    }

    .topbar-right {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }

    .status-capsule {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 7px 13px;
      border-radius: var(--radius-pill);
      background: rgba(255, 255, 255, 0.78);
      border: 1px solid var(--glass-border);
      box-shadow: var(--shadow-pill);
      font-size: 12px;
      color: var(--ink);
      white-space: nowrap;
    }

    .status-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--status-green);
      box-shadow: 0 0 0 3px rgba(22, 138, 87, 0.16);
      flex-shrink: 0;
    }

    .sec-capsule {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 7px 11px;
      border-radius: var(--radius-pill);
      background: rgba(15, 23, 42, 0.045);
      border: 1px solid rgba(15, 23, 42, 0.06);
      font-size: 11.5px;
      color: var(--ink-secondary);
      white-space: nowrap;
    }

    .mono {
      font-family: var(--font-mono);
      font-size: 12px;
      font-variant-numeric: tabular-nums;
    }

    .icon {
      width: 16px;
      height: 16px;
      stroke: currentColor;
      fill: none;
      stroke-width: 1.65;
      stroke-linecap: round;
      stroke-linejoin: round;
      flex-shrink: 0;
    }

    /* Segmented Liquid Glass Navigation */
    .nav-wrap {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      margin-bottom: 22px;
      flex-wrap: wrap;
    }

    nav.tabs {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 5px;
      border-radius: var(--radius-pill);
      background: rgba(255, 255, 255, 0.56);
      backdrop-filter: blur(24px) saturate(170%);
      -webkit-backdrop-filter: blur(24px) saturate(170%);
      border: 1px solid var(--glass-border);
      box-shadow: inset 0 1px 2px rgba(15, 23, 42, 0.04), inset 0 0 0 1px rgba(255, 255, 255, 0.45);
      overflow-x: auto;
      max-width: 100%;
    }

    .tab-btn {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-height: 38px;
      padding: 8px 16px;
      border: 1px solid transparent;
      border-radius: var(--radius-pill);
      background: transparent;
      color: var(--ink-secondary);
      font-family: inherit;
      font-size: 13.5px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      transition-property: background-color, color, box-shadow, border-color, transform;
      transition-duration: 180ms;
      transition-timing-function: cubic-bezier(0.2, 0.8, 0.2, 1);
    }

    .tab-btn:hover { color: var(--ink); }
    .tab-btn:active { transform: scale(0.98); }

    .tab-btn.active {
      background: #ffffff;
      color: var(--ink);
      font-weight: 600;
      border-color: rgba(15, 23, 42, 0.06);
      box-shadow: var(--shadow-pill);
    }

    .config-path-note {
      font-size: 12px;
      color: var(--ink-muted);
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }

    /* Panels */
    .panel { display: none; }
    .panel.active {
      display: block;
      animation: panelIn 220ms cubic-bezier(0.2, 0.8, 0.2, 1);
    }

    @keyframes panelIn {
      from { opacity: 0; transform: translateY(4px); }
      to { opacity: 1; transform: translateY(0); }
    }

    .grid-2 {
      display: grid;
      grid-template-columns: minmax(0, 1.08fr) minmax(0, 0.92fr);
      gap: 20px;
      align-items: start;
    }

    @media (max-width: 860px) {
      .grid-2 { grid-template-columns: 1fr; }
    }

    .stack { display: flex; flex-direction: column; gap: 20px; }

    .glass-panel {
      background: var(--glass-bg);
      backdrop-filter: blur(28px) saturate(180%);
      -webkit-backdrop-filter: blur(28px) saturate(180%);
      border: 1px solid var(--glass-border);
      border-radius: var(--radius-panel);
      padding: 24px;
      box-shadow: var(--shadow-glass);
    }

    .panel-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 18px;
    }

    .glass-panel h2 {
      margin: 0 0 4px;
      font-size: 16.5px;
      font-weight: 600;
      letter-spacing: -0.02em;
      color: var(--ink);
      text-wrap: balance;
    }

    .glass-panel .sub {
      margin: 0;
      color: var(--ink-secondary);
      font-size: 13px;
      text-wrap: pretty;
    }

    /* Form Controls */
    .field { margin-bottom: 15px; }

    .field label {
      display: block;
      margin-bottom: 6px;
      color: var(--ink-secondary);
      font-size: 12.5px;
      font-weight: 500;
    }

    input[type="text"],
    input[type="password"],
    input[type="number"],
    select,
    textarea {
      width: 100%;
      padding: 10px 13px;
      border-radius: var(--radius-control);
      border: 1px solid var(--glass-border);
      background: var(--glass-well);
      box-shadow: inset 0 1px 2px rgba(15, 23, 42, 0.04);
      color: var(--ink);
      font-family: inherit;
      font-size: 13.5px;
      outline: none;
      transition-property: background-color, border-color, box-shadow;
      transition-duration: 160ms;
      transition-timing-function: ease-out;
    }

    input::placeholder, textarea::placeholder { color: var(--ink-muted); }

    select {
      appearance: none;
      -webkit-appearance: none;
      padding-right: 36px;
      cursor: pointer;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%23525b6b' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
      background-repeat: no-repeat;
      background-position: right 12px center;
      background-size: 15px 15px;
    }

    textarea {
      font-family: var(--font-mono);
      font-size: 12px;
      line-height: 1.5;
      resize: vertical;
    }

    input:focus, select:focus, textarea:focus {
      background: rgba(255, 255, 255, 0.96);
      border-color: rgba(15, 23, 42, 0.28);
      box-shadow: 0 0 0 3px rgba(15, 23, 42, 0.08), 0 1px 2px rgba(15, 23, 42, 0.04);
    }

    .password-wrap {
      position: relative;
      display: flex;
      align-items: center;
    }

    .password-wrap input { padding-right: 42px; }

    .eye-btn {
      position: absolute;
      right: 6px;
      width: 32px;
      height: 32px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: none;
      border-radius: 8px;
      background: transparent;
      color: var(--ink-secondary);
      cursor: pointer;
      transition-property: background-color, color;
      transition-duration: 140ms;
    }
    .eye-btn:hover { background: rgba(15, 23, 42, 0.06); color: var(--ink); }

    .row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
    .row > .grow { flex: 1; min-width: 170px; }

    /* Buttons */
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      min-height: 40px;
      padding: 9px 16px;
      border-radius: var(--radius-control);
      border: 1px solid var(--glass-border-strong);
      background: rgba(255, 255, 255, 0.78);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.95), 0 1px 2px rgba(15, 23, 42, 0.04);
      color: var(--ink);
      font-family: inherit;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      transition-property: background-color, border-color, box-shadow, transform, color;
      transition-duration: 150ms;
      transition-timing-function: ease-out;
    }

    .btn:hover {
      background: #ffffff;
      border-color: rgba(15, 23, 42, 0.22);
      box-shadow: inset 0 1px 0 #ffffff, 0 4px 12px -4px rgba(15, 23, 42, 0.12);
    }

    .btn:active { transform: scale(0.985); }
    .btn:focus-visible { outline: none; box-shadow: 0 0 0 3px rgba(15, 23, 42, 0.16); }

    .btn-sm {
      min-height: 34px;
      padding: 6px 12px;
      font-size: 12.5px;
      border-radius: 10px;
    }

    .btn-primary {
      background: var(--graphite);
      border-color: var(--graphite);
      color: #ffffff;
      font-weight: 500;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.18), 0 8px 20px -6px rgba(15, 23, 42, 0.34);
    }

    .btn-primary:hover {
      background: var(--graphite-hover);
      border-color: var(--graphite-hover);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22), 0 10px 24px -6px rgba(15, 23, 42, 0.42);
    }

    .btn-danger {
      color: var(--status-red);
      border-color: rgba(200, 62, 62, 0.22);
      background: rgba(255, 255, 255, 0.6);
    }

    .btn-danger:hover {
      background: var(--status-red-bg);
      border-color: rgba(200, 62, 62, 0.35);
    }

    .btn:disabled { opacity: 0.5; cursor: not-allowed; }

    /* Architectural Hairline Lists (no nested boxes) */
    .data-list {
      border-top: 1px solid rgba(15, 23, 42, 0.065);
    }

    .data-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      padding: 14px 4px;
      border-bottom: 1px solid rgba(15, 23, 42, 0.065);
      flex-wrap: wrap;
    }

    .data-row:last-child { border-bottom: none; padding-bottom: 2px; }

    #providersList .data-row {
      flex-direction: column;
      align-items: stretch;
      gap: 10px;
    }

    .data-row-main { min-width: 0; flex: 1; }
    .data-row-title {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 14px;
      font-weight: 600;
      color: var(--ink);
      flex-wrap: wrap;
    }
    .data-row-meta {
      margin-top: 2px;
      color: var(--ink-secondary);
      font-size: 12.5px;
      word-break: break-word;
    }

    .badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 10px;
      border-radius: var(--radius-pill);
      font-size: 11.5px;
      font-weight: 500;
      background: rgba(15, 23, 42, 0.055);
      color: var(--ink-secondary);
      white-space: nowrap;
    }

    .badge-active {
      background: var(--status-green-bg);
      color: var(--status-green);
      font-weight: 600;
    }

    /* Mode Selector */
    .mode-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
      margin-bottom: 20px;
    }

    @media (max-width: 760px) {
      .mode-grid { grid-template-columns: 1fr; }
    }

    .mode-card {
      position: relative;
      padding: 18px;
      border-radius: var(--radius-group);
      border: 1px solid var(--glass-border);
      background: rgba(255, 255, 255, 0.45);
      cursor: pointer;
      transition-property: background-color, border-color, box-shadow, transform;
      transition-duration: 160ms;
      transition-timing-function: ease-out;
    }

    .mode-card:hover {
      background: rgba(255, 255, 255, 0.78);
      border-color: rgba(15, 23, 42, 0.14);
    }

    .mode-card:active { transform: scale(0.99); }

    .mode-card.selected {
      background: #ffffff;
      border-color: var(--graphite);
      box-shadow:
        inset 0 0 0 1px var(--graphite),
        0 12px 28px -12px rgba(15, 23, 42, 0.18);
    }

    .mode-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 6px;
    }

    .mode-card h3 {
      margin: 0;
      font-size: 14.5px;
      font-weight: 600;
      letter-spacing: -0.015em;
    }

    .mode-radio {
      width: 18px;
      height: 18px;
      border-radius: 50%;
      border: 1.5px solid rgba(15, 23, 42, 0.24);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .mode-card.selected .mode-radio {
      border-color: var(--graphite);
      background: var(--graphite);
    }

    .mode-card.selected .mode-radio::after {
      content: '';
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #ffffff;
    }

    .mode-card p {
      margin: 0;
      color: var(--ink-secondary);
      font-size: 12.5px;
      line-height: 1.5;
    }

    /* iOS / Tesla Toggle Switch */
    .setting-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 15px 2px;
      border-top: 1px solid rgba(15, 23, 42, 0.065);
      gap: 16px;
    }

    .setting-row strong {
      display: block;
      font-size: 14px;
      font-weight: 600;
    }

    .setting-row span {
      display: block;
      color: var(--ink-secondary);
      font-size: 12.5px;
      margin-top: 2px;
    }

    .ios-switch {
      position: relative;
      display: inline-block;
      width: 46px;
      height: 26px;
      flex-shrink: 0;
      cursor: pointer;
    }

    .ios-switch input {
      opacity: 0;
      width: 0;
      height: 0;
      position: absolute;
    }

    .ios-slider {
      position: absolute;
      inset: 0;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.15);
      box-shadow: inset 0 1px 2px rgba(15, 23, 42, 0.12);
      transition-property: background-color;
      transition-duration: 180ms;
    }

    .ios-slider::before {
      content: '';
      position: absolute;
      width: 22px;
      height: 22px;
      left: 2px;
      top: 2px;
      border-radius: 50%;
      background: #ffffff;
      box-shadow: 0 2px 5px rgba(15, 23, 42, 0.22);
      transition-property: transform;
      transition-duration: 180ms;
      transition-timing-function: cubic-bezier(0.2, 0.8, 0.2, 1);
    }

    .ios-switch input:checked + .ios-slider { background: var(--graphite); }
    .ios-switch input:checked + .ios-slider::before { transform: translateX(20px); }
    .ios-switch input:focus-visible + .ios-slider { box-shadow: 0 0 0 3px rgba(15, 23, 42, 0.18); }

    /* Playground output & compact metrics bar */
    pre.output {
      margin: 0;
      background: var(--glass-well);
      border: 1px solid var(--glass-border);
      box-shadow: inset 0 1px 2px rgba(15, 23, 42, 0.04);
      border-radius: var(--radius-group);
      padding: 16px;
      overflow-x: auto;
      white-space: pre-wrap;
      font-family: var(--font-mono);
      font-size: 12px;
      line-height: 1.6;
      color: var(--ink);
      max-height: 380px;
    }

    .metrics-strip {
      display: inline-flex;
      align-items: center;
      gap: 18px;
      padding: 8px 16px;
      border-radius: var(--radius-pill);
      background: rgba(255, 255, 255, 0.72);
      border: 1px solid var(--glass-border);
      margin-bottom: 16px;
      flex-wrap: wrap;
    }

    .metric-item {
      display: inline-flex;
      align-items: baseline;
      gap: 6px;
      font-variant-numeric: tabular-nums;
    }

    .metric-val { font-size: 15px; font-weight: 700; color: var(--ink); }
    .metric-lbl { font-size: 12px; color: var(--ink-secondary); }

    /* Toast */
    .toast {
      position: fixed;
      right: 24px;
      bottom: 24px;
      max-width: 420px;
      padding: 12px 18px;
      border-radius: var(--radius-control);
      background: rgba(20, 23, 31, 0.92);
      backdrop-filter: blur(20px);
      -webkit-backdrop-filter: blur(20px);
      color: #ffffff;
      border: 1px solid rgba(255, 255, 255, 0.14);
      box-shadow: 0 16px 40px -10px rgba(15, 23, 42, 0.35);
      display: none;
      z-index: 100;
      font-size: 13px;
      font-weight: 500;
    }

    .toast.err {
      background: rgba(185, 48, 48, 0.94);
    }

    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation-duration: 0.01ms !important;
        transition-duration: 0.01ms !important;
      }
    }
  </style>
</head>
<body>
  <div class="shell">
    <header class="topbar">
      <div class="brand">
        <img class="brand-logo" src="/assets/logo.png" alt="Skill Orchestrator" onerror="this.style.display='none'" />
        <div>
          <h1>Skill Orchestrator</h1>
          <p>Управление API-ключами, моделями, режимами и локальными скиллами</p>
        </div>
      </div>
      <div class="topbar-right">
        <div class="status-capsule">
          <span class="status-dot"></span>
          <span id="headerStatus" class="mono">Загрузка...</span>
        </div>
        <div class="sec-capsule" title="Защищённое локальное хранилище ключей (права 0600) и CSRF-токен">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
          <span id="secBadgeText" class="mono">127.0.0.1 · 0600</span>
        </div>
      </div>
    </header>

    <div class="nav-wrap">
      <nav class="tabs" role="tablist">
        <button class="tab-btn active" data-tab="providers" role="tab">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4"/><path d="m21 2-9.6 9.6"/><circle cx="7.5" cy="15.5" r="5.5"/></svg>
          API-ключи и модели
        </button>
        <button class="tab-btn" data-tab="modes" role="tab">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="2" y1="14" x2="6" y2="14"/><line x1="10" y1="8" x2="14" y2="8"/><line x1="18" y1="16" x2="22" y2="16"/></svg>
          Режимы работы
        </button>
        <button class="tab-btn" data-tab="hosts" role="tab">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>
          Подключение к IDE
        </button>
        <button class="tab-btn" data-tab="playground" role="tab">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><polygon points="6 3 20 12 6 21 6 3"/></svg>
          Тест рерайта и скиллы
        </button>
      </nav>
      <div class="config-path-note">
        <span class="mono" id="configPathBadge">~/.config/skill-orchestrator/config.json</span>
      </div>
    </div>

    <!-- TAB 1: PROVIDERS -->
    <section id="tab-providers" class="panel active">
      <div class="grid-2">
        <div class="glass-panel">
          <div class="panel-head">
            <div>
              <h2>Подключить API-ключ или шлюз</h2>
              <p class="sub">Вставьте ключ — оркестратор определит провайдера и подгрузит доступные модели.</p>
            </div>
          </div>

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
              <label for="provId">Идентификатор</label>
              <input id="provId" type="text" placeholder="gemini, openrouter, my-gateway" />
            </div>
            <div class="field grow">
              <label for="provName">Название</label>
              <input id="provName" type="text" placeholder="My Custom Gateway" />
            </div>
          </div>

          <div class="field">
            <label for="provBaseUrl">Base URL (необязательно для стандартных провайдеров)</label>
            <input id="provBaseUrl" type="text" placeholder="https://gateway.example.com/v1" />
          </div>

          <div class="field">
            <label for="provApiKey">API-ключ или переменная окружения (\${MY_API_KEY})</label>
            <div class="password-wrap">
              <input id="provApiKey" type="password" placeholder="sk-YOUR_API_KEY_HERE" autocomplete="off" />
              <button id="btnToggleKey" type="button" class="eye-btn" aria-label="Показать или скрыть ключ" title="Показать / скрыть ключ">
                <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
              </button>
            </div>
          </div>

          <div class="row" style="margin-bottom: 16px;">
            <button id="btnDiscover" type="button" class="btn">
              <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
              Проверить ключ и загрузить модели
            </button>
            <span id="discoverHint" class="mono" style="color: var(--ink-secondary);"></span>
          </div>

          <div class="field">
            <label for="modelSelect">Найденные модели</label>
            <select id="modelSelect">
              <option value="">Сначала нажмите «Проверить ключ и загрузить модели»</option>
            </select>
          </div>

          <div class="field">
            <label for="modelManual">ID активной модели</label>
            <input id="modelManual" type="text" placeholder="gemini-4-hydrogen-low или claude-sonnet-5" />
          </div>

          <div class="row" style="padding-top: 4px;">
            <button id="btnSaveProvider" type="button" class="btn btn-primary">Сохранить и активировать</button>
          </div>
        </div>

        <div class="stack">
          <div class="glass-panel">
            <div class="panel-head">
              <div>
                <h2>Подключённые провайдеры</h2>
                <p class="sub">Сырые ключи никогда не возвращаются в браузер — показаны только маски.</p>
              </div>
            </div>
            <div id="providersList" class="data-list"></div>
          </div>

          <div class="glass-panel">
            <div class="panel-head">
              <div>
                <h2>Импорт JSON формата OpenCode</h2>
                <p class="sub">Вставьте блок <span class="mono">provider</span> с полями <span class="mono">baseURL</span>, <span class="mono">apiKey</span> и списком <span class="mono">models</span>.</p>
              </div>
            </div>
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
            <button id="btnImportOpenCode" type="button" class="btn btn-primary">Импортировать провайдеры</button>
          </div>
        </div>
      </div>
    </section>

    <!-- TAB 2: MODES -->
    <section id="tab-modes" class="panel">
      <div class="glass-panel">
        <div class="panel-head">
          <div>
            <h2>Режим поведения оркестратора</h2>
            <p class="sub">Настройте степень автономности агента после технического переписывания вашего запроса.</p>
          </div>
        </div>

        <div class="mode-grid">
          <div class="mode-card" data-mode="smart_autopilot" tabindex="0" role="radio" aria-checked="false">
            <div class="mode-card-head">
              <h3>Умный автопилот</h3>
              <span class="mode-radio"></span>
            </div>
            <p>Чёткие задачи запускает сразу с переписанным ТЗ. На размытых запросах сначала задаёт 2–3 уточняющих вопроса.</p>
          </div>
          <div class="mode-card" data-mode="full_autopilot" tabindex="0" role="radio" aria-checked="false">
            <div class="mode-card-head">
              <h3>Полный автопилот</h3>
              <span class="mode-radio"></span>
            </div>
            <p>Всегда переписывает запрос, подбирает скиллы и немедленно переходит к выполнению без пауз.</p>
          </div>
          <div class="mode-card" data-mode="confirm_always" tabindex="0" role="radio" aria-checked="false">
            <div class="mode-card-head">
              <h3>Подтверждение промпта</h3>
              <span class="mode-radio"></span>
            </div>
            <p>Всегда показывает структурированное ТЗ и выбранные скиллы и ждёт вашего «да» или «ок».</p>
          </div>
        </div>

        <div class="setting-row">
          <div>
            <strong>Контроль проверки перед завершением (Stop-гейт)</strong>
            <span>Если в ходе ответа изменялся код без запуска тестов, один раз напоминает прогнать проверку.</span>
          </div>
          <label class="ios-switch">
            <input id="chkStopGate" type="checkbox" />
            <span class="ios-slider"></span>
          </label>
        </div>

        <div class="setting-row">
          <div>
            <strong>Компактная карточка оркестратора в чате</strong>
            <span>Отображает в Antigravity аккуратную сводку технического ТЗ и подобранных скиллов.</span>
          </div>
          <label class="ios-switch">
            <input id="chkUserCard" type="checkbox" />
            <span class="ios-slider"></span>
          </label>
        </div>

        <div class="setting-row">
          <div>
            <strong>Таймаут ответа модели-рерайтера (мс)</strong>
            <span>При превышении оркестратор автоматически переключается на мгновенный локальный индекс.</span>
          </div>
          <input id="inpTimeout" type="number" min="3000" max="60000" step="1000" style="width: 118px; text-align: right;" class="mono" />
        </div>

        <div style="margin-top: 18px;">
          <button id="btnSaveSettings" type="button" class="btn btn-primary">Сохранить настройки</button>
        </div>
      </div>
    </section>

    <!-- TAB 3: HOSTS -->
    <section id="tab-hosts" class="panel">
      <div class="glass-panel">
        <div class="panel-head">
          <div>
            <h2>Подключение к ИИ-программам и IDE</h2>
            <p class="sub">Нативные хуки для Antigravity, Claude Code и Cursor; локальный MCP-сервер и правило для OpenCode, VS Code, Cline, Roo и Codex.</p>
          </div>
        </div>
        <div id="hostsList" class="data-list"></div>
      </div>
    </section>

    <!-- TAB 4: PLAYGROUND & SKILLS -->
    <section id="tab-playground" class="panel">
      <div class="stack">
        <div class="glass-panel">
          <div class="panel-head">
            <div>
              <h2>Песочница рерайта и маршрутизации</h2>
              <p class="sub">Проверьте, во что оркестратор превратит ваш запрос и какие скиллы, MCP и субагенты выберет.</p>
            </div>
          </div>
          <div class="field">
            <label for="testPromptInput">Тестовый запрос (RU / EN)</label>
            <textarea id="testPromptInput" rows="3" placeholder="сделай лендинг для кофейни по этому макету и подключи базу пользователей"></textarea>
          </div>
          <div class="row" style="margin-bottom: 16px; align-items: flex-end;">
            <div class="field grow" style="margin-bottom: 0;">
              <label for="testAttach">Вложение (например hero-mockup.png или budget.xlsx)</label>
              <input id="testAttach" type="text" placeholder="hero-mockup.png" />
            </div>
            <label style="display:inline-flex; align-items:center; gap:9px; height:40px; padding:0 8px; color:var(--ink-secondary); font-size:13px; cursor:pointer;">
              <span class="ios-switch">
                <input id="chkNoLlm" type="checkbox" />
                <span class="ios-slider"></span>
              </span>
              Без LLM (только индекс)
            </label>
            <button id="btnRunTest" type="button" class="btn btn-primary">Запустить проверку</button>
          </div>
          <pre id="testOutput" class="output">Нажмите «Запустить проверку», чтобы увидеть переписанный промпт и выбранные скиллы.</pre>
        </div>

        <div class="glass-panel">
          <div class="panel-head">
            <div>
              <h2>Индекс локальных скиллов и плагинов</h2>
              <p class="sub">Поиск по всем установленным скиллам, включая скрытые лимитом контекстного бюджета.</p>
            </div>
            <button id="btnReindex" type="button" class="btn btn-sm">
              <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>
              Пересобрать индекс
            </button>
          </div>
          <div class="metrics-strip" id="indexStats"></div>
          <div class="row" style="margin-bottom: 16px;">
            <input id="skillSearch" class="grow" type="text" placeholder="Поиск по скиллам на русском или английском (презентация, supabase, react, тесты)..." />
            <button id="btnSearchSkills" type="button" class="btn">Найти</button>
          </div>
          <div id="skillsResults" class="data-list"></div>
        </div>
      </div>
    </section>
  </div>

  <div id="toast" class="toast" role="status" aria-live="polite"></div>

  <script>
    const TOKEN = document.querySelector('meta[name="orch-token"]')?.getAttribute('content') || '';
    let currentState = null;
    let selectedMode = 'smart_autopilot';

    function showToast(msg, isError = false) {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.className = 'toast' + (isError ? ' err' : '');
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
      const activate = () => {
        selectedMode = card.dataset.mode;
        renderModeCards();
      };
      card.addEventListener('click', activate);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); }
      });
    });

    document.getElementById('btnToggleKey').addEventListener('click', () => {
      const inp = document.getElementById('provApiKey');
      inp.type = inp.type === 'password' ? 'text' : 'password';
    });

    function renderModeCards() {
      document.querySelectorAll('.mode-card').forEach((card) => {
        const isSel = card.dataset.mode === selectedMode;
        card.classList.toggle('selected', isSel);
        card.setAttribute('aria-checked', String(isSel));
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
      const secBadge = document.getElementById('secBadgeText');
      if (secBadge) {
        secBadge.textContent = state.securityMode === 'remote-token' ? 'Token Auth · 0600' : '127.0.0.1 · 0600';
      }
      document.getElementById('configPathBadge').textContent = state.configPath;
      document.getElementById('chkStopGate').checked = Boolean(state.config.stopGate);
      document.getElementById('chkUserCard').checked = Boolean(state.config.showUserCard);
      document.getElementById('inpTimeout').value = state.config.timeoutMs || 14000;
      renderModeCards();

      const provList = document.getElementById('providersList');
      provList.innerHTML = state.providers.map((p) => {
        const isActive = p.id === state.config.activeProvider;
        const modelInfo = isActive ? state.config.activeModel : (p.declaredModels[0] || 'auto');
        return '<div class="data-row">' +
          '<div class="data-row-main"><div class="data-row-title">' + escapeHtml(p.name) +
          ' <span class="mono" style="color:var(--ink-muted);font-weight:400">(' + escapeHtml(p.id) + ')</span></div>' +
          '<div class="data-row-meta">' + escapeHtml(p.kind) + (p.baseURL ? ' · ' + escapeHtml(p.baseURL) : '') + ' · Ключ: <span class="mono">' + escapeHtml(p.maskedKey) + '</span></div></div>' +
          '<div class="row">' +
          (isActive ? '<span class="badge badge-active">Активен: ' + escapeHtml(modelInfo) + '</span>' :
            '<button class="btn btn-sm btn-primary" data-activate="' + escapeHtml(p.id) + '" data-default-model="' + escapeHtml(modelInfo) + '">Активировать</button>') +
          '<button class="btn btn-sm" data-check-prov="' + escapeHtml(p.id) + '">Модели</button>' +
          (p.id !== 'agy' ? '<button class="btn btn-sm btn-danger" data-del-prov="' + escapeHtml(p.id) + '">Удалить</button>' : '') +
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
        return '<div class="data-row">' +
          '<div class="data-row-main"><div class="data-row-title">' + escapeHtml(h.label) + '</div>' +
          '<div class="data-row-meta">' + (h.mode === 'native-hooks' ? 'Нативные хуки (100% автоперехват)' : 'Локальный MCP-сервер + правило AGENTS.md') + ' · <span class="mono">' + escapeHtml(h.markerPath) + '</span></div></div>' +
          '<div class="row">' +
          (h.detected ? '<span class="badge badge-active">Найден</span>' : '<span class="badge">Не найден</span>') +
          '<button class="btn btn-sm btn-primary" data-install-host="' + escapeHtml(h.host) + '">Подключить</button>' +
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
        '<div class="metric-item"><span class="metric-val">' + state.indexStats.skills + '</span><span class="metric-lbl">скиллов</span></div>' +
        '<div class="metric-item"><span class="metric-val">' + state.indexStats.plugins + '</span><span class="metric-lbl">плагинов</span></div>' +
        '<div class="metric-item"><span class="metric-val">' + state.indexStats.subagents + '</span><span class="metric-lbl">субагентов</span></div>';
    }

    async function runDiscovery(overridePayload) {
      const hint = document.getElementById('discoverHint');
      const sel = document.getElementById('modelSelect');
      hint.textContent = 'Опрос моделей...';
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
          hint.textContent = 'Найдено: ' + res.models.length + (res.warning ? ' · ' + res.warning : '');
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
          box.innerHTML = '<div class="data-row"><div class="data-row-meta">Ничего не найдено по запросу.</div></div>';
          return;
        }
        box.innerHTML = res.skills.map((s) =>
          '<div class="data-row"><div class="data-row-main"><div class="data-row-title">' + escapeHtml(s.name) +
          ' <span class="badge">' + escapeHtml(s.source) + '</span></div>' +
          '<div class="data-row-meta">' + escapeHtml(s.description.slice(0, 180)) + '</div></div>' +
          (s.score !== undefined ? '<span class="mono" style="color:var(--ink-muted)">score ' + s.score + '</span>' : '') + '</div>'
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

export function renderAuthGateHtml(): string {
  return `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Skill Orchestrator — Авторизация</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif;
      color: #11151d;
      background-color: #eceff4;
      background-image:
        radial-gradient(ellipse 70% 55% at 12% 0%, rgba(255, 255, 255, 0.96) 0%, rgba(255, 255, 255, 0) 68%),
        radial-gradient(ellipse 60% 50% at 88% 8%, rgba(210, 220, 234, 0.72) 0%, rgba(210, 220, 234, 0) 65%),
        linear-gradient(rgba(15, 23, 42, 0.025) 1px, transparent 1px),
        linear-gradient(90deg, rgba(15, 23, 42, 0.025) 1px, transparent 1px);
      background-size: 100% 100%, 100% 100%, 40px 40px, 40px 40px;
      -webkit-font-smoothing: antialiased;
    }
    .gate {
      width: 100%;
      max-width: 440px;
      padding: 28px;
      border-radius: 24px;
      background: rgba(255, 255, 255, 0.72);
      backdrop-filter: blur(28px) saturate(180%);
      -webkit-backdrop-filter: blur(28px) saturate(180%);
      border: 1px solid rgba(15, 23, 42, 0.09);
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.96),
        0 20px 50px -20px rgba(15, 23, 42, 0.16);
    }
    .brand { display: flex; align-items: center; gap: 14px; margin-bottom: 20px; }
    .brand img { width: 44px; height: 44px; border-radius: 12px; object-fit: cover; }
    h1 { margin: 0; font-size: 19px; font-weight: 600; letter-spacing: -0.025em; }
    p { margin: 4px 0 0; font-size: 13px; color: #525b6b; line-height: 1.5; }
    label { display: block; margin: 16px 0 6px; font-size: 12.5px; font-weight: 500; color: #525b6b; }
    input {
      width: 100%;
      padding: 11px 13px;
      border-radius: 12px;
      border: 1px solid rgba(15, 23, 42, 0.12);
      background: rgba(242, 245, 250, 0.9);
      font-family: 'JetBrains Mono', monospace;
      font-size: 13px;
      outline: none;
    }
    input:focus {
      background: #ffffff;
      border-color: rgba(15, 23, 42, 0.3);
      box-shadow: 0 0 0 3px rgba(15, 23, 42, 0.08);
    }
    button {
      margin-top: 14px;
      width: 100%;
      padding: 11px 16px;
      border-radius: 12px;
      border: 1px solid #14171f;
      background: #14171f;
      color: #ffffff;
      font-family: inherit;
      font-size: 13.5px;
      font-weight: 500;
      cursor: pointer;
    }
    button:hover { background: #262c38; }
    .hint {
      margin-top: 16px;
      padding-top: 14px;
      border-top: 1px solid rgba(15, 23, 42, 0.07);
      font-size: 12px;
      color: #6b7485;
      line-height: 1.55;
    }
    code {
      font-family: 'JetBrains Mono', monospace;
      background: rgba(15, 23, 42, 0.06);
      padding: 2px 6px;
      border-radius: 6px;
      color: #11151d;
    }
    .err { margin-top: 10px; font-size: 12.5px; color: #b93030; min-height: 18px; }
  </style>
</head>
<body>
  <main class="gate">
    <div class="brand">
      <img src="/assets/logo.png" alt="Skill Orchestrator" onerror="this.style.display='none'" />
      <div>
        <h1>Skill Orchestrator</h1>
        <p>Защищённый доступ к панели настроек удалённого сервера</p>
      </div>
    </div>
    <form id="authForm">
      <label for="tokenInput">Токен доступа (uiAccessToken)</label>
      <input id="tokenInput" type="password" autocomplete="current-password" placeholder="Вставьте токен или откройте ссылку из Antigravity" required />
      <button type="submit">Войти в панель</button>
      <div id="errBox" class="err" role="alert"></div>
    </form>
    <div class="hint">
      Откройте ссылку напрямую со страницы <strong>Plugins → Skill Orchestrator → Overview</strong> в Antigravity или получите её командой <code>skill-orchestrator ui-url</code>.
    </div>
  </main>
  <script>
    document.getElementById('authForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('errBox');
      errBox.textContent = '';
      const token = document.getElementById('tokenInput').value.trim();
      try {
        const res = await fetch('/api/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          errBox.textContent = data.error || ('Ошибка ' + res.status);
          return;
        }
        window.location.replace('/');
      } catch (err) {
        errBox.textContent = 'Сетевая ошибка: ' + err.message;
      }
    });
  </script>
</body>
</html>`;
}
