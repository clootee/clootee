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
  throw new Error('端口 18970 已被其他服务占用。');
}

async function start(context) {
  if (await running()) return;
  const root = await prepare(context);
  if (await running()) return;
  const backend = path.join(root, 'projects', 'claude_hub', 'backend');
  const terminal = vscode.window.createTerminal({
    name: 'Clootee 服务', cwd: backend, shellPath: process.execPath,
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
  throw new Error('服务启动失败，请查看 Clootee 服务终端。');
}

function activate(context) {
  let starting;
  for (const [command, external] of [['clootee.open', false], ['clootee.browser', true]]) {
    context.subscriptions.push(vscode.commands.registerCommand(command, async () => {
      try {
        if (vscode.env.remoteName) throw new Error('请在本地 VS Code 桌面窗口中打开工作台。');
        starting ??= vscode.window.withProgress({
          location: vscode.ProgressLocation.Notification, title: '正在打开 Clootee 工作台…'
        }, () => start(context)).then(() => { starting = undefined; }, error => { starting = undefined; throw error; });
        await starting;
        if (external) await vscode.env.openExternal(vscode.Uri.parse(address));
        else await vscode.commands.executeCommand('simpleBrowser.show', address);
      } catch (error) {
        await vscode.window.showErrorMessage('Clootee：' + error.message);
      }
    }));
  }
}
module.exports = { activate };
