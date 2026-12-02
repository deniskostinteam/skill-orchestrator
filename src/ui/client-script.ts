export const UI_CLIENT_SCRIPT = `
(function () {
  const CANONICAL_URLS = {
    gemini: 'https://generativelanguage.googleapis.com/v1beta',
    openrouter: 'https://openrouter.ai/api/v1',
    openai: 'https://api.openai.com/v1',
    anthropic: 'https://api.anthropic.com/v1',
    groq: 'https://api.groq.com/openai/v1',
    deepseek: 'https://api.deepseek.com/v1',
  };

  let csrfToken = '';
  let stateData = null;

  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    setTimeout(() => el.classList.remove('show'), 3200);
  }

  function clearNode(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === 'class') node.className = v;
        else node.setAttribute(k, v);
      }
    }
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  async function api(path, method, body) {
    const headers = { 'content-type': 'application/json' };
    if (csrfToken && method && method !== 'GET') {
      headers['x-orch-token'] = csrfToken;
    }
    const res = await fetch(path, {
      method: method || 'GET',
      credentials: 'same-origin',
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || ('HTTP ' + res.status));
    }
    return data;
  }

  async function authenticateFromHashOrTicket(manualTicket) {
    let ticket = manualTicket || '';
    if (!ticket && window.location.hash) {
      const m = window.location.hash.match(/ticket=([a-f0-9]+)/i);
      if (m && m[1]) {
        ticket = m[1];
        try {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        } catch (_) {}
      }
    }
    if (ticket) {
      const resp = await api('/api/auth', 'POST', { ticket });
      csrfToken = resp.csrfToken || '';
      return true;
    }
    try {
      const resp = await api('/api/session', 'GET');
      if (resp && resp.authenticated) {
        csrfToken = resp.csrfToken || '';
        return true;
      }
    } catch (_) {}
    return false;
  }

  function syncBaseUrlLock() {
    const kind = $('prov-kind').value;
    const baseInput = $('prov-base');
    if (CANONICAL_URLS[kind]) {
      baseInput.value = CANONICAL_URLS[kind];
      baseInput.disabled = true;
    } else {
      baseInput.disabled = false;
      if (kind === 'ollama' && !baseInput.value) {
        baseInput.value = 'http://127.0.0.1:11434/v1';
      }
    }
  }

  function renderAll(data) {
    stateData = data;
    const cfg = data.config;
    $('top-status').textContent = cfg.mode + ' · ' + cfg.activeProvider + '/' + cfg.activeModel;
    $('mode-select').value = cfg.mode;
    $('policy-select').value = cfg.rewritePolicy || 'smart';
    $('lang-select').value = cfg.language || 'auto';
    $('chk-stop-gate').checked = Boolean(cfg.stopGate);
    $('chk-reactive').checked = Boolean(cfg.reactiveOnShellError);
    $('chk-redact').checked = Boolean(cfg.redactSecrets);
    $('chk-card').checked = Boolean(cfg.showUserCard);

    const provList = $('providers-list');
    clearNode(provList);

    const localItem = el('div', { class: 'item' });
    const localInfo = el('div');
    localInfo.appendChild(el('div', { class: 'item-title' }, 'Local BM25F (local)'));
    localInfo.appendChild(el('div', { class: 'item-meta' }, 'Zero network · <50ms p95 · default in hint mode'));
    localItem.appendChild(localInfo);
    if (cfg.activeProvider === 'local') {
      localItem.appendChild(el('span', { class: 'badge ok' }, 'Active'));
    } else {
      const useBtn = el('button', { class: 'btn sm', type: 'button' }, 'Use Local');
      useBtn.onclick = async () => {
        await api('/api/settings', 'POST', { activeProvider: 'local', activeModel: 'bm25f', mode: 'hint' });
        showToast('Switched to local BM25F (hint mode)');
        await refresh();
      };
      localItem.appendChild(useBtn);
    }
    provList.appendChild(localItem);

    for (const p of data.providers || []) {
      const item = el('div', { class: 'item' });
      const info = el('div');
      info.appendChild(el('div', { class: 'item-title' }, p.name + ' (' + p.id + ')'));
      info.appendChild(
        el(
          'div',
          { class: 'item-meta' },
          p.kind + ' · Key: ' + p.maskedKey + (p.baseURL ? ' · ' + p.baseURL : ''),
        ),
      );
      item.appendChild(info);

      const actions = el('div', { class: 'row' });
      if (cfg.activeProvider === p.id) {
        actions.appendChild(el('span', { class: 'badge ok' }, 'Active: ' + cfg.activeModel));
      } else {
        const actBtn = el('button', { class: 'btn sm', type: 'button' }, 'Activate');
        actBtn.onclick = async () => {
          const model = (p.models && p.models[0]) || cfg.activeModel || 'gpt-4o-mini';
          await api('/api/settings', 'POST', { activeProvider: p.id, activeModel: model });
          showToast('Active provider: ' + p.id);
          await refresh();
        };
        actions.appendChild(actBtn);
      }

      const delBtn = el('button', { class: 'btn sm danger', type: 'button' }, 'Delete');
      delBtn.onclick = async () => {
        await api('/api/provider/' + encodeURIComponent(p.id), 'DELETE');
        showToast('Removed provider ' + p.id);
        await refresh();
      };
      actions.appendChild(delBtn);
      item.appendChild(actions);
      provList.appendChild(item);
    }

    const wsList = $('trusted-list');
    clearNode(wsList);
    if (!cfg.trustedWorkspaces || cfg.trustedWorkspaces.length === 0) {
      wsList.appendChild(el('div', { class: 'item-meta' }, 'No trusted workspaces yet. Run: skill-orchestrator trust .'));
    } else {
      for (const ws of cfg.trustedWorkspaces) {
        const item = el('div', { class: 'item' });
        item.appendChild(el('div', { class: 'item-meta' }, ws));
        const rmBtn = el('button', { class: 'btn sm danger', type: 'button' }, 'Untrust');
        rmBtn.onclick = async () => {
          await api('/api/untrust-workspace', 'POST', { dir: ws });
          showToast('Workspace untrusted');
          await refresh();
        };
        item.appendChild(rmBtn);
        wsList.appendChild(item);
      }
    }

    const hostList = $('hosts-list');
    clearNode(hostList);
    for (const h of data.hosts || []) {
      const card = el('div', { class: 'item' });
      const left = el('div', { style: 'flex:1 1 100%' });
      const head = el('div', { class: 'row', style: 'justify-content:space-between' });
      head.appendChild(el('div', { class: 'item-title' }, h.displayName + ' (' + h.host + ')'));
      head.appendChild(
        el(
          'span',
          { class: 'badge ' + (h.installed ? 'ok' : h.tier === 'experimental' ? 'warn' : '') },
          (h.installed ? 'Installed · ' : '') + h.tier,
        ),
      );
      left.appendChild(head);
      left.appendChild(el('div', { class: 'item-meta' }, h.detail));
      const wsFlag = h.requiresWorkspace ? ' --workspace /path/to/repo' : '';
      const cmd = 'skill-orchestrator install --host ' + h.host + wsFlag + ' --dry-run\nskill-orchestrator install --host ' + h.host + wsFlag;
      left.appendChild(el('div', { class: 'cmd-box' }, cmd));
      card.appendChild(left);
      hostList.appendChild(card);
    }

    $('index-summary').textContent =
      'Skills: ' + data.index.skills +
      ' · Plugins: ' + data.index.plugins +
      ' · Subagents: ' + data.index.subagents +
      ' · Conflicts: ' + data.index.conflicts +
      ' · Registry: ' + data.index.registryHash;
  }

  async function refresh() {
    const data = await api('/api/state', 'GET');
    renderAll(data);
  }

  async function boot() {
    const authed = await authenticateFromHashOrTicket();
    if (!authed) {
      $('auth-gate').style.display = 'block';
      $('app-main').style.display = 'none';
      $('auth-submit').onclick = async () => {
        try {
          const ok = await authenticateFromHashOrTicket($('ticket-input').value.trim());
          if (ok) {
            $('auth-gate').style.display = 'none';
            $('app-main').style.display = 'block';
            await refresh();
          }
        } catch (err) {
          $('auth-error').textContent = err.message;
        }
      };
      return;
    }

    $('auth-gate').style.display = 'none';
    $('app-main').style.display = 'block';

    for (const btn of document.querySelectorAll('.tab')) {
      btn.addEventListener('click', () => {
        for (const b of document.querySelectorAll('.tab')) b.classList.remove('active');
        for (const p of document.querySelectorAll('.panel')) p.classList.remove('active');
        btn.classList.add('active');
        const target = $('panel-' + btn.getAttribute('data-tab'));
        if (target) target.classList.add('active');
      });
    }

    $('prov-kind').addEventListener('change', syncBaseUrlLock);
    syncBaseUrlLock();

    $('btn-discover').onclick = async () => {
      try {
        const res = await api('/api/discover-models', 'POST', {
          kind: $('prov-kind').value,
          apiKey: $('prov-key').value.trim(),
          baseURL: $('prov-base').value.trim() || undefined,
        });
        const sel = $('prov-models');
        clearNode(sel);
        for (const m of res.models || []) {
          sel.appendChild(el('option', { value: m.id }, m.id + (m.recommended ? ' ★' : '')));
        }
        if (res.models && res.models[0]) {
          $('prov-model').value = res.models[0].id;
        }
        showToast('Loaded ' + (res.models ? res.models.length : 0) + ' models');
      } catch (err) {
        showToast('Error: ' + err.message);
      }
    };

    $('prov-models').addEventListener('change', () => {
      if ($('prov-models').value) $('prov-model').value = $('prov-models').value;
    });

    $('btn-save-provider').onclick = async () => {
      try {
        await api('/api/provider', 'POST', {
          id: $('prov-id').value.trim(),
          kind: $('prov-kind').value,
          name: $('prov-name').value.trim() || undefined,
          baseURL: $('prov-base').value.trim() || undefined,
          apiKey: $('prov-key').value.trim() || undefined,
          activeModel: $('prov-model').value.trim() || undefined,
          activate: $('prov-activate').checked,
        });
        $('prov-key').value = '';
        showToast('Provider saved');
        await refresh();
      } catch (err) {
        showToast('Error: ' + err.message);
      }
    };

    $('btn-import-opencode').onclick = async () => {
      try {
        const parsed = JSON.parse($('opencode-json').value);
        const res = await api('/api/import-opencode', 'POST', {
          payload: parsed,
          activateFirst: $('opencode-activate').checked,
        });
        showToast('Imported: ' + (res.importedIds || []).join(', '));
        await refresh();
      } catch (err) {
        showToast('Import error: ' + err.message);
      }
    };

    $('btn-save-settings').onclick = async () => {
      try {
        await api('/api/settings', 'POST', {
          mode: $('mode-select').value,
          rewritePolicy: $('policy-select').value,
          language: $('lang-select').value,
          stopGate: $('chk-stop-gate').checked,
          reactiveOnShellError: $('chk-reactive').checked,
          redactSecrets: $('chk-redact').checked,
          showUserCard: $('chk-card').checked,
        });
        showToast('Settings saved');
        await refresh();
      } catch (err) {
        showToast('Error: ' + err.message);
      }
    };

    $('btn-test-prompt').onclick = async () => {
      try {
        const res = await api('/api/test-prompt', 'POST', {
          prompt: $('test-prompt-input').value,
          disableLlm: $('test-no-llm').checked,
        });
        $('test-output').textContent = JSON.stringify(res, null, 2);
      } catch (err) {
        $('test-output').textContent = 'Error: ' + err.message;
      }
    };

    await refresh();
  }

  boot().catch((err) => showToast('Init error: ' + err.message));
})();
`;
