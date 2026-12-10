const vscode = require('vscode');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');

const address = 'http://127.0.0.1:18970';
const unpack = promisify(execFile);

async function prepare(context) {
  const home = context.globalStorageUri.fsPath;
  const root = path.join(home, context.extension.packageJSON.version);
  const entry = path.join('projects', 'claude_hub', 'backend', 'dist', 'index.js');
  try {
    await fs.access(path.join(root, entry));
    return root;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await fs.mkdir(home, { recursive: true });
  const stage = await fs.mkdtemp(path.join(home, 'install-'));
  try {
    await unpack('tar', ['-xzf', context.asAbsolutePath('runtime.tgz'), '-C', stage]);
    const hub = path.join(stage, 'projects', 'claude_hub');
    for (const name of ['data', 'out_end']) {
      const shared = path.join(home, name);
      await fs.mkdir(shared, { recursive: true });
      const local = path.join(hub, name);
      if (name === 'out_end') {
        await fs.cp(local, shared, { recursive: true, force: false });
        await fs.rm(local, { recursive: true });
      }
      await fs.symlink(shared, local, process.platform === 'win32' ? 'junction' : 'dir');
    }
    try {
      await fs.rename(stage, root);
    } catch (error) {
      // Another VS Code window can finish installing the same release first.
      await fs.access(path.join(root, entry)).catch(() => { throw error; });
    }
  } finally {
    await fs.rm(stage, { recursive: true, force: true });
  }
  return root;
}

async function running() {
  let response;
  try {
    response = await fetch(address + '/api/auth/status', { signal: AbortSignal.timeout(1500), redirect: 'manual' });
  } catch (error) {
    if (error.cause?.code === 'ECONNREFUSED') return false;
    throw error;
  }
  const status = await response.json().catch(() => ({}));
  if (status.success && typeof status.data?.recoveryCommand === 'string' && status.data.instance) return true;
  throw new Error(t('portBusy'));
}

async function start(context) {
  if (await running()) return;
  const root = await prepare(context);
  if (await running()) return;
  const backend = path.join(root, 'projects', 'claude_hub', 'backend');
  const terminal = vscode.window.createTerminal({
    name: t('terminal'), cwd: backend, shellPath: process.execPath,
    shellArgs: [path.join(backend, 'dist', 'index.js')],
    env: { ELECTRON_RUN_AS_NODE: '1', PORT: '18970', KIMI_PROXY_PORT: '18972', CLOOTEE_LOOPBACK_ONLY: '1' },
    isTransient: true
  });
  for (let attempt = 0; attempt < 100; attempt++) {
    await delay(300);
    if (await running()) return;
    if (terminal.exitStatus) break;
  }
  terminal.show(true);
  throw new Error(t('startFailed'));
}

const TEXT = {
  zh: {
    portBusy: '端口 18970 已被其他服务占用。', terminal: 'Clootee 服务', startFailed: '服务启动失败，请查看「Clootee 服务」终端。',
    remote: '请在本地 VS Code 桌面窗口中打开工作台。', opening: '正在打开 Clootee 工作台…',
    tagline: 'Claude Code / Codex 可视化工作台', open: '打开工作台', browser: '在浏览器中打开',
    points: ['一键安装 Claude Code 与 Codex，无需 Node / 终端', '界面内授权登录，自动检测网络', '多会话任务队列，工具调用全程可见'],
    expand: '大窗口', retry: '重试', starting: '正在启动工作台，首次需要解压运行环境…',
    language: '语言', site: '官网', source: 'GitHub 开源', pick: '选择 Clootee 语言', auto: '跟随 VS Code'
  },
  en: {
    portBusy: 'Port 18970 is already used by another service.', terminal: 'Clootee Service', startFailed: 'The service failed to start. Check the "Clootee Service" terminal.',
    remote: 'Please open the workbench in a local VS Code desktop window.', opening: 'Opening Clootee workbench…',
    tagline: 'Visual workbench for Claude Code / Codex', open: 'Open Workbench', browser: 'Open in Browser',
    points: ['One-click install for Claude Code & Codex — no Node or terminal', 'Sign in inside the UI, with a network check', 'Multi-session task queues with full tool-call transparency'],
    expand: 'Full view', retry: 'Retry', starting: 'Starting the workbench (first run unpacks the runtime)…',
    language: 'Language', site: 'Website', source: 'Open source on GitHub', pick: 'Choose Clootee language', auto: 'Follow VS Code'
  }
};
function lang() {
  const set = vscode.workspace.getConfiguration('clootee').get('language', 'auto');
  if (set === 'zh' || set === 'en') return set;
  return vscode.env.language.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}
const t = key => TEXT[lang()][key];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// 把 VS Code 当前打开的项目目录登记为工作台目录（同路径复用），返回首个目录的 rootId 作为默认项目
async function ensureFolders() {
  let first = '';
  for (const folder of vscode.workspace.workspaceFolders || []) {
    if (folder.uri.scheme !== 'file') continue;
    try {
      const res = await fetch(address + '/api/root/ensure', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path: folder.uri.fsPath, create: false }), signal: AbortSignal.timeout(5000)
      });
      const json = await res.json();
      if (json.success && !first) first = json.data.id;
    } catch { /* 设置了访问密码等情况：跳过，工作台内可手动添加目录 */ }
  }
  return first;
}

class Sidebar {
  constructor(context, boot) { this.context = context; this.boot = boot; this.state = 'idle'; }
  resolveWebviewView(view) {
    this.view = view;
    view.webview.options = { enableScripts: true, localResourceRoots: [this.context.extensionUri] };
    view.webview.onDidReceiveMessage(async message => {
      if (message.type === 'command') await vscode.commands.executeCommand(message.command);
      if (message.type === 'language') await vscode.workspace.getConfiguration('clootee').update('language', message.value, vscode.ConfigurationTarget.Global);
      if (message.type === 'link') await vscode.env.openExternal(vscode.Uri.parse(message.url));
      if (message.type === 'retry') this.load();
    });
    view.onDidChangeVisibility(() => { if (view.visible && this.state === 'error') this.load(); });
    this.load();
  }
  async load() {
    if (vscode.env.remoteName) { this.state = 'error'; this.error = t('remote'); return this.render(); }
    this.state = 'loading'; this.render();
    try {
      await this.boot();
      const rootId = await ensureFolders();
      const target = await vscode.env.asExternalUri(vscode.Uri.parse(address + '/' + (rootId ? '?rootId=' + encodeURIComponent(rootId) : '')));
      this.url = target.toString(true);
      this.state = 'ready';
    } catch (error) {
      this.state = 'error'; this.error = error.message;
    }
    this.render();
  }
  // 工作区目录变化：重新登记并切到新的首个目录
  refresh() { if (this.view && this.state !== 'loading') this.load(); }
  render() {
    if (!this.view) return;
    const L = TEXT[lang()];
    const set = vscode.workspace.getConfiguration('clootee').get('language', 'auto');
    const logo = this.view.webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'icon.png'));
    const nonce = Math.random().toString(36).slice(2);
    const option = (value, label) => `<option value="${value}"${set === value ? ' selected' : ''}>${esc(label)}</option>`;
    const ready = this.state === 'ready';
    const body = ready
      ? `<iframe src="${esc(this.url)}" allow="clipboard-read; clipboard-write"></iframe>
<div class="bar"><select id="lang" title="${esc(L.language)}">${option('auto', L.auto)}${option('zh', '中文')}${option('en', 'English')}</select>
<a data-cmd="clootee.open" title="${esc(L.open)}">${esc(L.expand)}</a><a data-cmd="clootee.browser">${esc(L.browser)}</a></div>`
      : `<div class="card"><div class="head"><img src="${logo}" alt=""><div><b>Clootee</b><div class="tag">${esc(L.tagline)}</div></div></div>
${this.state === 'error' ? `<p class="err">${esc(this.error)}</p><button id="retry">${esc(L.retry)}</button>` : `<p class="tag">${esc(L.starting)}</p>`}
<ul>${L.points.map(p => `<li>${esc(p)}</li>`).join('')}</ul>
<label>${esc(L.language)}<select id="lang">${option('auto', L.auto)}${option('zh', '中文')}${option('en', 'English')}</select></label>
<div class="links"><a data-url="https://clootee.com">${esc(L.site)}</a> · <a data-url="https://github.com/clootee/clootee">${esc(L.source)}</a></div></div>`;
    this.view.webview.html = `<!DOCTYPE html><html lang="${lang()}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src http://127.0.0.1:18970 ${ready ? new URL(this.url).origin : ''}; img-src ${this.view.webview.cspSource}; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<style>
html,body{height:100%;margin:0;padding:0;overflow:hidden}
body{font-family:var(--vscode-font-family);color:var(--vscode-foreground);display:flex;flex-direction:column}
iframe{flex:1;border:0;width:100%;background:#fff}
.bar{display:flex;align-items:center;gap:10px;padding:3px 8px;font-size:11px;border-top:1px solid var(--vscode-panel-border)}
.bar select{max-width:110px}.bar a,.links a{color:var(--vscode-textLink-foreground);cursor:pointer;text-decoration:none}
.card{padding:12px 10px;overflow:auto}
.head{display:flex;align-items:center;gap:10px;margin-bottom:10px}.head img{width:36px;height:36px;border-radius:8px}
.head b{font-size:15px}.tag{opacity:.8;font-size:12px}.err{color:var(--vscode-errorForeground);font-size:12px}
button{display:block;width:100%;margin:6px 0;padding:6px;border:none;border-radius:3px;cursor:pointer;color:var(--vscode-button-foreground);background:var(--vscode-button-background)}
ul{padding-left:18px;margin:12px 0;font-size:12px;line-height:1.6;opacity:.9}
label{font-size:12px;display:flex;align-items:center;gap:8px;margin:12px 0}
select{flex:1;padding:2px;color:var(--vscode-dropdown-foreground);background:var(--vscode-dropdown-background);border:1px solid var(--vscode-dropdown-border)}
.links{font-size:12px}
</style></head><body>${body}
<script nonce="${nonce}">
const vs = acquireVsCodeApi();
document.querySelectorAll('[data-cmd]').forEach(b => b.onclick = () => vs.postMessage({ type: 'command', command: b.dataset.cmd }));
document.querySelectorAll('[data-url]').forEach(a => a.onclick = () => vs.postMessage({ type: 'link', url: a.dataset.url }));
const lang = document.getElementById('lang'); if (lang) lang.onchange = e => vs.postMessage({ type: 'language', value: e.target.value });
const retry = document.getElementById('retry'); if (retry) retry.onclick = () => vs.postMessage({ type: 'retry' });
</script></body></html>`;
  }
}

function activate(context) {
  let starting;
  const boot = () => {
    starting ??= start(context).then(() => { starting = undefined; }, error => { starting = undefined; throw error; });
    return starting;
  };
  const sidebar = new Sidebar(context, boot);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('clootee.home', sidebar),
    vscode.workspace.onDidChangeConfiguration(event => { if (event.affectsConfiguration('clootee.language')) sidebar.render(); }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => sidebar.refresh()),
    vscode.commands.registerCommand('clootee.language', async () => {
      const items = [{ label: t('auto'), value: 'auto' }, { label: '中文', value: 'zh' }, { label: 'English', value: 'en' }];
      const choice = await vscode.window.showQuickPick(items, { placeHolder: t('pick') });
      if (choice) await vscode.workspace.getConfiguration('clootee').update('language', choice.value, vscode.ConfigurationTarget.Global);
    })
  );
  for (const [command, external] of [['clootee.open', false], ['clootee.browser', true]]) {
    context.subscriptions.push(vscode.commands.registerCommand(command, async () => {
      try {
        if (vscode.env.remoteName) throw new Error(t('remote'));
        await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: t('opening') }, boot);
        if (external) await vscode.env.openExternal(vscode.Uri.parse(address));
        else await vscode.commands.executeCommand('simpleBrowser.show', address);
      } catch (error) {
        await vscode.window.showErrorMessage('Clootee: ' + error.message);
      }
    }));
  }
}
module.exports = { activate };
