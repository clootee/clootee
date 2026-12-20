// 首次进入：选语言 → ① 勾选要安装的引擎并开始安装 → ② 选默认引擎 → ③ 选服务商（填 Key 或暂不填）。
// 服务商列表、排序、名称和可搜索下拉与「设置 → 引擎」完全共用（见 app.js 的 sortProviders / mountProviderPicker）。

const OB_STEPS = 3;

const ENGINE_META = {
  claude: { name: 'Claude Code', pkg: '@anthropic-ai/claude-code' },
  codex: { name: 'Codex', pkg: '@openai/codex' },
};
const OB_ENGINES = Object.keys(ENGINE_META);

const Onboard = {
  step: 1,
  langSet: false,        // 语言是否已显式选择（浏览器默认值不算）
  status: null,          // 引擎安装状态
  statusLoading: false,
  statusError: '',
  wanted: {},            // 用户勾选要安装的引擎 { claude: true }
  installing: '',        // 正在安装的引擎（同一时刻只装一个）
  installErrors: {},     // 失败只允许手动重试，避免自动重试循环
  stopInstallProgress: null,
  engine: '',            // 默认引擎
  providers: [],         // 后端下发并已排序的服务商目录
  providersError: '',
  provider: '',
  key: '', base: '', modelsUrl: '', model: '',
  models: [],
  busy: false,
};

async function showOnboard() {
  Object.assign(Onboard, {
    step: 1, langSet: false, busy: false, installing: '', installErrors: {}, wanted: {},
    engine: '', provider: '', key: '', base: '', modelsUrl: '', model: '', models: [],
  });
  $('onboardOverlay').hidden = false;
  renderOnboard();
}

function hideOnboard() {
  if (Onboard.stopInstallProgress) Onboard.stopInstallProgress();
  Onboard.stopInstallProgress = null;
  $('onboardOverlay').hidden = true;
}

function engineReady(id) {
  return !!((Onboard.status || {})[id] || {}).ready;
}

function renderOnboard() {
  const languageOnly = !Onboard.langSet;
  $('onboardOverlay').classList.toggle('ob-language-only', languageOnly);
  $('onboardTitle').hidden = languageOnly;
  $('onboardSub').hidden = languageOnly;
  $('onboardOverlay').querySelector('.ob-foot').hidden = languageOnly;
  if (languageOnly) { renderOnboardLanguage(); return; }

  $('onboardSteps').hidden = false;
  let html = '';
  for (let n = 1; n <= OB_STEPS; n++) {
    const cls = n === Onboard.step ? 'ob-dot on' : n < Onboard.step ? 'ob-dot done' : 'ob-dot';
    html += (n > 1 ? '<span class="ob-line"></span>' : '') + `<span class="${cls}">${n}</span>`;
  }
  $('onboardSteps').innerHTML = html;
  const skip = $('onboardSkip');
  skip.hidden = true;
  skip.onclick = null;
  $('onboardBack').hidden = false;
  $('onboardBack').textContent = T('obBack');
  $('onboardBack').disabled = !!Onboard.installing || Onboard.busy;

  if (Onboard.step === 1) renderOnboardInstall();
  else if (Onboard.step === 2) renderOnboardEngine();
  else renderOnboardProvider();
}

function renderOnboardLanguage() {
  $('onboardSteps').hidden = true;
  $('onboardBody').innerHTML = '<div class="ob-language-buttons"><button type="button" data-language="zh">中文</button><button type="button" data-language="en">English</button></div>';
  $('onboardBody').querySelectorAll('[data-language]').forEach(button => {
    button.onclick = () => {
      Onboard.langSet = true;
      setLang(button.dataset.language);
      Onboard.step = 1;
      renderOnboard();
      if (!Onboard.status && !Onboard.statusLoading) void loadOnboardStatus();
    };
  });
}

async function loadOnboardStatus() {
  Onboard.statusLoading = true;
  Onboard.statusError = '';
  try {
    Onboard.status = await api('/api/engine/status?refresh=1');
  } catch (e) {
    Onboard.statusError = e.message || String(e);
  } finally {
    Onboard.statusLoading = false;
    if (Onboard.step === 1 && Onboard.langSet) renderOnboard();
  }
}

// ── 第 1 步：勾选要安装的引擎 → 开始安装 ──
// 不再自动安装：用户自己勾一个或两个，点「开始安装」后依次安装。
function renderOnboardInstall() {
  if (Onboard.stopInstallProgress) { Onboard.stopInstallProgress(); Onboard.stopInstallProgress = null; }
  $('onboardTitle').textContent = T('obStepInstall');
  $('onboardSub').textContent = T('obStepInstallSub');
  if (Onboard.statusLoading || (!Onboard.status && !Onboard.statusError)) {
    $('onboardBody').innerHTML = `<p role="status">${escapeHtml(T('loading'))}</p>`;
    $('onboardNext').disabled = true;
    $('onboardNext').textContent = T('obNext');
    return;
  }
  if (Onboard.statusError) {
    $('onboardBody').innerHTML = `<p role="alert">${escapeHtml(Onboard.statusError)}</p><button type="button" data-reload>${escapeHtml(T('obInstallRetry'))}</button>`;
    $('onboardBody').querySelector('[data-reload]').onclick = () => { void loadOnboardStatus(); renderOnboard(); };
    $('onboardNext').disabled = true;
    return;
  }
  $('onboardBody').innerHTML = OB_ENGINES.map(onboardInstallCard).join('');
  $('onboardBody').querySelectorAll('[data-want]').forEach((box) => {
    box.onchange = () => { Onboard.wanted[box.dataset.want] = box.checked; renderOnboard(); };
  });
  const pending = OB_ENGINES.filter(id => Onboard.wanted[id] && !engineReady(id));
  const next = $('onboardNext');
  if (Onboard.installing) {
    next.textContent = T('obInstallingBtn');
    next.disabled = true;
    const id = Onboard.installing;
    Onboard.stopInstallProgress = startEngineInstallProgress($(`obInstMsg-${id}`), `${ENGINE_META[id].name} ${T('obInstalling')}`);
  } else if (pending.length) {
    next.textContent = T('obStartInstall');
    next.disabled = false;
  } else {
    next.textContent = T('obNext');
    next.disabled = !OB_ENGINES.some(engineReady);
  }
}

function onboardInstallCard(id) {
  const meta = ENGINE_META[id];
  const ready = engineReady(id);
  const busy = Onboard.installing === id;
  const error = Onboard.installErrors[id];
  const checked = ready || !!Onboard.wanted[id];
  const badge = ready
    ? `<span class="ob-badge ok">✓ ${T('obInstalled')}</span>`
    : busy ? `<span class="ob-badge warn">${T('obInstalling')}</span>`
    : error ? `<span class="ob-badge warn">${T('obNotInstalled')}</span>`
    : `<span class="ob-badge">${T('obNotInstalled')}</span>`;
  return (
    `<label class="ob-card ob-engine ob-check${checked ? ' on' : ''}">` +
    `<div class="ob-card-h"><input type="checkbox" data-want="${id}"${checked ? ' checked' : ''}${ready || Onboard.installing ? ' disabled' : ''} />` +
    `<b>${meta.name}</b>${badge}</div>` +
    `<div class="ob-card-d">${id === 'claude' ? T('obClaudeDesc') : T('obCodexDesc')}</div>` +
    (ready ? `<div class="ob-card-n">${T('obFromSystem')}</div>` : '') +
    `<div class="ob-inst-msg ob-pre" id="obInstMsg-${id}" role="status" aria-live="polite">${escapeHtml(error || '')}</div>` +
    `</label>`
  );
}

async function installOnboardEngines() {
  for (const id of OB_ENGINES) {
    if (!Onboard.wanted[id] || engineReady(id)) continue;
    Onboard.installing = id;
    delete Onboard.installErrors[id];
    renderOnboard();
    try {
      await api('/api/engine/update', { engine: id });
      Onboard.status = await api('/api/engine/status?refresh=1');
      if (!engineReady(id)) throw new Error(T('obNotInstalled'));
    } catch (e) {
      Onboard.installErrors[id] = T('obInstallFail') + (e.message || '') + '\n' + T('obInstallManual') + `\n  npm install -g ${ENGINE_META[id].pkg}`;
    } finally {
      if (Onboard.stopInstallProgress) Onboard.stopInstallProgress();
      Onboard.stopInstallProgress = null;
      Onboard.installing = '';
    }
  }
  renderOnboard();
}

// ── 第 2 步：选默认引擎（只列已安装的）──
function renderOnboardEngine() {
  $('onboardTitle').textContent = T('obStepDefaultEngine');
  $('onboardSub').textContent = T('obStepDefaultEngineSub');
  const ready = OB_ENGINES.filter(engineReady);
  if (!ready.includes(Onboard.engine)) Onboard.engine = ready.length === 1 ? ready[0] : '';
  $('onboardBody').innerHTML = ready.map(id =>
    obCard(Onboard.engine === id, `data-engine="${id}"`, `<b>${ENGINE_META[id].name}</b>`, id === 'claude' ? T('obClaudeDesc') : T('obCodexDesc'))).join('');
  $('onboardBody').querySelectorAll('[data-engine]').forEach((el) => {
    el.onclick = () => { Onboard.engine = el.dataset.engine; renderOnboard(); };
  });
  $('onboardNext').textContent = T('obNext');
  $('onboardNext').disabled = !Onboard.engine;
}

// 选中态：.on（左侧色条 + 高亮边框 + 底色）+ ✓「已选」角标
function obCard(selected, dataAttr, headHtml, descHtml) {
  return `<div class="ob-card${selected ? ' on' : ''}" ${dataAttr}>
    <div class="ob-card-h">${headHtml}${selected ? `<span class="ob-sel">✓ ${T('obSelected')}</span>` : ''}</div>
    ${descHtml ? `<div class="ob-card-d">${descHtml}</div>` : ''}
  </div>`;
}

// ── 第 3 步：服务商（与设置相同的可搜索下拉）+ Key / 登录 ──
async function loadOnboardProviders() {
  Onboard.providersError = '';
  try {
    const r = await api('/api/engine/providers');
    Onboard.providers = sortProviders(r && r.providers);
    if (!Onboard.providers.length) throw new Error(T('obProviderLoadFailed'));
    if (!EngineProviderCatalog.length) EngineProviderCatalog = Onboard.providers;
  } catch (e) {
    Onboard.providersError = e.message || T('obProviderLoadFailed');
  }
  if (Onboard.step === 3) renderOnboard();
}

function onboardProviderMeta(id) {
  return Onboard.providers.find((p) => p.id === id) || null;
}

function renderOnboardProvider() {
  $('onboardTitle').textContent = T('obStepProvider');
  $('onboardSub').textContent = T('obStepProviderSub');
  const next = $('onboardNext');
  next.textContent = T('obDone');
  const skip = $('onboardSkip');
  skip.hidden = false;
  skip.textContent = T('obSkipKey');
  skip.disabled = Onboard.busy;
  skip.onclick = () => { if (!Onboard.busy) void onboardFinish(true); };
  if (!Onboard.providers.length) {
    $('onboardBody').innerHTML = Onboard.providersError
      ? `<p role="alert">${escapeHtml(Onboard.providersError)}</p><button type="button" data-reload>${escapeHtml(T('obInstallRetry'))}</button>`
      : `<p role="status">${escapeHtml(T('loading'))}</p>`;
    const retry = $('onboardBody').querySelector('[data-reload]');
    if (retry) retry.onclick = () => { Onboard.providersError = ''; renderOnboard(); void loadOnboardProviders(); };
    else if (!Onboard.providersError) void loadOnboardProviders();
    next.disabled = true;
    return;
  }
  const list = Onboard.providers.filter(p => !p.engines || p.engines.includes(Onboard.engine));
  if (!list.some(p => p.id === Onboard.provider)) Onboard.provider = list[0] ? list[0].id : '';
  $('onboardBody').innerHTML = `<label class="ob-lbl" for="onboardProvider">${T('engProviderLabel')}</label>
    <select id="onboardProvider"></select>
    <div id="onboardProviderBody"></div>
    <div class="ob-note" id="onboardKeyMsg" role="status"></div>`;
  const select = $('onboardProvider');
  for (const p of list) select.appendChild(new Option(providerOptionText(Onboard.engine, p.id, p.label), p.id));
  mountProviderPicker(select);
  select.value = Onboard.provider;
  select.onchange = () => {
    Onboard.provider = select.value;
    Onboard.key = ''; Onboard.base = ''; Onboard.modelsUrl = ''; Onboard.model = ''; Onboard.models = [];
    renderOnboardProviderBody();
  };
  renderOnboardProviderBody();
  next.disabled = Onboard.busy;
}

function renderOnboardProviderBody() {
  const box = $('onboardProviderBody');
  const id = Onboard.provider;
  const meta = onboardProviderMeta(id) || {};
  const note = providerNote(id, meta.note);
  const noteHtml = note ? `<div class="ob-note">${escapeHtml(note)}</div>` : '';
  if (id === 'clootee') {
    box.innerHTML = `${noteHtml}<div class="ob-note">${escapeHtml(T('obClooteeHint'))}</div>`;
    return;
  }
  if (id === 'official') {
    box.innerHTML = `${noteHtml}<div id="obLoginBox"></div>`;
    const render = Onboard.engine === 'claude' ? renderClaudeLogin : renderCodexLogin;
    render($('obLoginBox'), { forceOfficial: true });
    return;
  }
  const custom = id === 'custom';
  const links = !custom && (meta.signupUrl || meta.docsUrl)
    ? `<div class="ob-links">${meta.signupUrl ? `<a href="${escapeHtml(meta.signupUrl)}" target="_blank" rel="noreferrer">${T('obOpenConsole')}</a>` : ''}${meta.docsUrl ? `<a href="${escapeHtml(meta.docsUrl)}" target="_blank" rel="noreferrer">${T('obOfficialDocs')}</a>` : ''}</div>`
    : '';
  box.innerHTML = `${noteHtml}${links}
    ${custom ? `<label class="ob-lbl" for="onboardBase">${T(Onboard.engine === 'claude' ? 'engBaseUrlClaude' : 'engBaseUrlCodex')}</label>
      <input id="onboardBase" spellcheck="false" placeholder="${escapeHtml(T(Onboard.engine === 'claude' ? 'engBaseUrlPhClaude' : 'engBaseUrlPhCodex'))}" />
      <label class="ob-lbl" for="onboardModelsUrl">${T('engModelsUrlLabel')}</label>
      <input id="onboardModelsUrl" spellcheck="false" placeholder="${escapeHtml(T('engModelsUrlPh'))}" />` : ''}
    <label class="ob-lbl" for="onboardKey">API Key</label>
    <input type="password" id="onboardKey" placeholder="${escapeHtml(T('obKeyPlaceholder'))}" autocomplete="off" />
    <div class="ob-model-head"><label class="ob-lbl" for="onboardModel">${T('obPickModel')}</label>
      <button type="button" id="onboardFetch">${T('obFetchModels')}</button></div>
    <input id="onboardModel" list="onboardModelList" spellcheck="false" placeholder="${escapeHtml(T('engModelPh'))}" />
    <datalist id="onboardModelList"></datalist>
    <div class="ob-note">${T('obKeySkipHint')}</div>`;
  const bind = (elId, field) => {
    const el = $(elId);
    if (!el) return;
    el.value = Onboard[field] || '';
    el.oninput = () => { Onboard[field] = el.value.trim(); };
  };
  bind('onboardBase', 'base');
  bind('onboardModelsUrl', 'modelsUrl');
  bind('onboardKey', 'key');
  bind('onboardModel', 'model');
  $('onboardModelList').replaceChildren(...Onboard.models.map((m) => new Option(m, m)));
  $('onboardFetch').onclick = onboardFetchModels;
}

async function onboardFetchModels() {
  const msg = $('onboardKeyMsg');
  const provider = Onboard.provider;
  if (!Onboard.key) { msg.textContent = T('obNeedKeyFirst'); return; }
  if (provider === 'custom' && !Onboard.base) { msg.textContent = T('modelNeedBase'); return; }
  msg.textContent = T('obConnecting');
  try {
    const r = await api('/api/engine/models', {
      engine: Onboard.engine, provider, apiKey: Onboard.key, baseUrl: Onboard.base, modelsUrl: Onboard.modelsUrl,
    });
    if (Onboard.provider !== provider) return;
    Onboard.models = ((r && r.models) || []).map(m => typeof m === 'string' ? m : m.id);
    if (!Onboard.models.length) throw new Error(T('modelEmptyList'));
    $('onboardModelList').replaceChildren(...Onboard.models.map((m) => new Option(m, m)));
    if (!Onboard.model) Onboard.model = (r.recommended && Onboard.models.includes(r.recommended) && r.recommended) || Onboard.models[0];
    $('onboardModel').value = Onboard.model;
    msg.textContent = `${Onboard.models.length} ${T('obGotModels')}`;
  } catch (e) {
    if (Onboard.provider === provider) msg.textContent = T('obFetchFail') + (e.message || '');
  }
}

// ── 上一步 / 下一步 ──
function onboardBack() {
  if (Onboard.installing || Onboard.busy) return;
  if (Onboard.step === 1) { Onboard.langSet = false; renderOnboard(); return; }
  Onboard.step -= 1;
  renderOnboard();
}

async function onboardNext() {
  if (Onboard.busy || Onboard.installing || !Onboard.langSet) return;
  if (Onboard.step === 1) {
    if (OB_ENGINES.some(id => Onboard.wanted[id] && !engineReady(id))) { await installOnboardEngines(); return; }
    if (!OB_ENGINES.some(engineReady)) return;
    Onboard.step = 2;
    renderOnboard();
    return;
  }
  if (Onboard.step === 2) {
    if (!Onboard.engine || !engineReady(Onboard.engine)) return;
    Onboard.step = 3;
    renderOnboard();
    return;
  }
  const msg = $('onboardKeyMsg');
  const p = Onboard.provider;
  if (p !== 'clootee' && p !== 'official') {
    if (p === 'custom' && !Onboard.base) { msg.textContent = T('modelNeedBase'); return; }
    if (!Onboard.key) { msg.textContent = T('obNeedKeyOrSkip'); return; }
    if (!Onboard.model) { msg.textContent = T('obNeedModel'); return; }
  }
  await onboardFinish(false);
}

// 保存：默认引擎 +（不跳过时）服务商/Key/模型 + 标记引导完成。
// skipped=true 即「暂不填」：只记默认引擎，服务商留到「设置 → 引擎」里再配。
async function onboardFinish(skipped) {
  Onboard.busy = true;
  const btn = $('onboardNext');
  btn.disabled = true;
  $('onboardSkip').disabled = true;
  btn.textContent = T('obSaving');
  try {
    if (!skipped) {
      if (Onboard.provider === 'clootee') {
        const status = await api('/api/console/status');
        if (!status.registered || status.error) await Clootee.signIn();
        await api('/api/console/activate', {});
      }
      if (Onboard.provider !== 'clootee' || Onboard.model) {
        await api('/api/engine/config', {
          engine: Onboard.engine,
          provider: Onboard.provider,
          apiKey: Onboard.key,
          model: Onboard.model || '',
          baseUrl: Onboard.provider === 'custom' ? Onboard.base : '',
          modelsUrl: Onboard.provider === 'custom' ? Onboard.modelsUrl : '',
        });
      }
    }
    if (!saveBrowserDefaultEngine(Onboard.engine)) throw new Error(T('engSaveFailShort'));
    await api('/api/settings', { onboarded: true, setupDone: true });
    Onboard.busy = false;
    hideOnboard();
    applyText();
    if (typeof startApp === 'function') await startApp();
    if (typeof loadSettings === 'function') await loadSettings();
  } catch (e) {
    const msg = $('onboardKeyMsg') || $('onboardSub');
    msg.textContent = T('obSaveFail') + (e.message || '');
    btn.disabled = false;
    $('onboardSkip').disabled = false;
    btn.textContent = T('obDone');
  } finally {
    Onboard.busy = false;
  }
}
