export const UI_STYLES = `
:root {
  --bg: #f3f4f6;
  --bg-grad-a: #ffffff;
  --bg-grad-b: #e5e7eb;
  --glass: rgba(255, 255, 255, 0.72);
  --glass-strong: rgba(255, 255, 255, 0.88);
  --border: rgba(15, 23, 42, 0.10);
  --border-strong: rgba(15, 23, 42, 0.18);
  --text: #0f172a;
  --muted: #475569;
  --subtle: #64748b;
  --accent: #111827;
  --accent-fg: #ffffff;
  --ok: #047857;
  --ok-bg: rgba(16, 185, 129, 0.12);
  --warn: #b45309;
  --warn-bg: rgba(245, 158, 11, 0.14);
  --err: #b91c1c;
  --err-bg: rgba(239, 68, 68, 0.12);
  --shadow: 0 12px 36px rgba(15, 23, 42, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.85);
  --radius: 18px;
  --font-sans: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Segoe UI", Roboto, system-ui, sans-serif;
  --font-mono: "SF Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

* { box-sizing: border-box; }

body {
  margin: 0;
  min-height: 100vh;
  font-family: var(--font-sans);
  color: var(--text);
  background: radial-gradient(circle at 12% 8%, var(--bg-grad-a) 0%, var(--bg) 52%, var(--bg-grad-b) 100%);
  -webkit-font-smoothing: antialiased;
}

.shell {
  max-width: 1120px;
  margin: 0 auto;
  padding: 28px 20px 64px;
}

.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 18px 22px;
  background: var(--glass);
  backdrop-filter: blur(22px) saturate(160%);
  -webkit-backdrop-filter: blur(22px) saturate(160%);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  flex-wrap: wrap;
}

.brand {
  display: flex;
  align-items: center;
  gap: 14px;
}

.brand-mark {
  width: 44px;
  height: 44px;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid var(--border-strong);
  background: linear-gradient(145deg, #111827, #334155);
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-weight: 700;
  font-size: 16px;
  letter-spacing: 0.04em;
}

.brand-mark img { width: 100%; height: 100%; object-fit: cover; display: block; }

.brand h1 { margin: 0; font-size: 19px; font-weight: 650; letter-spacing: -0.02em; }
.brand p { margin: 2px 0 0; font-size: 12.5px; color: var(--muted); }

.pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 7px 13px;
  border-radius: 999px;
  background: var(--glass-strong);
  border: 1px solid var(--border);
  font-size: 12.5px;
  font-family: var(--font-mono);
  color: var(--text);
}

.dot { width: 8px; height: 8px; border-radius: 50%; background: var(--ok); }
.dot.warn { background: var(--warn); }

.tabs {
  display: flex;
  gap: 8px;
  margin: 20px 0 18px;
  flex-wrap: wrap;
}

.tab {
  appearance: none;
  border: 1px solid var(--border);
  background: var(--glass);
  backdrop-filter: blur(14px);
  color: var(--muted);
  padding: 9px 16px;
  border-radius: 999px;
  font-size: 13.5px;
  font-weight: 550;
  cursor: pointer;
  transition: all 0.16s ease;
}

.tab:hover { border-color: var(--border-strong); color: var(--text); }
.tab.active { background: var(--accent); color: var(--accent-fg); border-color: var(--accent); }

.banner {
  padding: 12px 16px;
  border-radius: 14px;
  font-size: 13px;
  margin-bottom: 18px;
  border: 1px solid var(--border);
  background: var(--glass-strong);
  color: var(--muted);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.banner.ok { background: var(--ok-bg); border-color: rgba(4, 120, 87, 0.25); color: var(--ok); }
.banner.warn { background: var(--warn-bg); border-color: rgba(180, 83, 9, 0.25); color: var(--warn); }
.banner.err { background: var(--err-bg); border-color: rgba(185, 28, 28, 0.25); color: var(--err); }

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
  gap: 18px;
}

.card {
  background: var(--glass);
  backdrop-filter: blur(22px) saturate(160%);
  -webkit-backdrop-filter: blur(22px) saturate(160%);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  padding: 20px;
}

.card h2 { margin: 0 0 6px; font-size: 16px; font-weight: 620; letter-spacing: -0.015em; }
.card .sub { margin: 0 0 16px; font-size: 12.5px; color: var(--muted); line-height: 1.45; }

label { display: block; font-size: 12px; font-weight: 600; color: var(--muted); margin: 12px 0 5px; }

input, select, textarea {
  width: 100%;
  padding: 10px 12px;
  border-radius: 11px;
  border: 1px solid var(--border-strong);
  background: rgba(255, 255, 255, 0.85);
  color: var(--text);
  font-family: var(--font-sans);
  font-size: 13.5px;
  outline: none;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

textarea, code, pre { font-family: var(--font-mono); font-size: 12.5px; }

input:focus, select:focus, textarea:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px rgba(17, 24, 39, 0.08);
}

input:disabled { background: rgba(241, 245, 249, 0.9); color: var(--subtle); cursor: not-allowed; }

.row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.row > * { flex: 1 1 auto; }

.btn {
  appearance: none;
  border: 1px solid var(--border-strong);
  background: var(--glass-strong);
  color: var(--text);
  padding: 9px 15px;
  border-radius: 11px;
  font-size: 13px;
  font-weight: 560;
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn:hover { background: #ffffff; border-color: var(--accent); }
.btn.primary { background: var(--accent); color: var(--accent-fg); border-color: var(--accent); }
.btn.primary:hover { opacity: 0.92; }
.btn.danger { color: var(--err); border-color: rgba(185, 28, 28, 0.3); }
.btn.sm { padding: 6px 11px; font-size: 12px; border-radius: 9px; }

.list { display: flex; flex-direction: column; gap: 10px; }

.item {
  padding: 12px 14px;
  border-radius: 13px;
  background: rgba(255, 255, 255, 0.72);
  border: 1px solid var(--border);
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  flex-wrap: wrap;
}

.item-title { font-weight: 600; font-size: 13.5px; }
.item-meta { font-size: 12px; color: var(--muted); margin-top: 3px; word-break: break-word; }

.badge {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  background: rgba(15, 23, 42, 0.08);
  color: var(--text);
}

.badge.ok { background: var(--ok-bg); color: var(--ok); }
.badge.warn { background: var(--warn-bg); color: var(--warn); }

.cmd-box {
  background: #0f172a;
  color: #e2e8f0;
  padding: 10px 12px;
  border-radius: 10px;
  font-family: var(--font-mono);
  font-size: 12px;
  overflow-x: auto;
  margin-top: 8px;
  white-space: pre-wrap;
  word-break: break-all;
}

.checkbox-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
  font-size: 13px;
  color: var(--text);
}

.checkbox-row input[type="checkbox"] { width: auto; }

.panel { display: none; }
.panel.active { display: block; }

.auth-gate {
  max-width: 460px;
  margin: 60px auto;
  text-align: left;
}

.status-toast {
  position: fixed;
  right: 20px;
  bottom: 20px;
  padding: 11px 16px;
  border-radius: 12px;
  background: var(--accent);
  color: #ffffff;
  font-size: 13px;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.18);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.2s ease;
  max-width: 380px;
}

.status-toast.show { opacity: 1; }
`;
