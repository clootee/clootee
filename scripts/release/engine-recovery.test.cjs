const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../../projects/claude_hub/frontend/engine-recovery.js'), 'utf8');
function fixture({ ready = [], fail } = {}) {
  const elements = {}, calls = [], installed = new Set(ready), focus = { isConnected: true, focus() {} };
  for (const id of ['Modal','Note','Progress','Install','Close','Dismiss','Title']) elements['engineRecovery' + id] = { focus() {}, setAttribute() {}, click() { this.onclick(); } };
  const dialog = elements.engineRecoveryModal;
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; dialog.onclose(); };
  let failed = false;
  const context = { Set, Promise, document: { activeElement: focus, body: { style: { overflow: 'auto' } } },
    $: id => elements[id], T: key => key, alert: message => calls.push(['alert', message]),
    startEngineInstallProgress: () => () => {},
    api: async (url, body) => {
      calls.push([url, body]);
      if (url.startsWith('/api/engine/status')) return Object.fromEntries(['claude','codex'].map(id => [id, { ready: installed.has(id) }]));
      if (url === '/api/engine/update') {
        if (body.engine === fail && !failed) { failed = true; throw Error('download failed'); }
        installed.add(body.engine);
        return { ok: true };
      }
      throw Error('unexpected API');
    },
  };
  vm.runInNewContext(source + '\nglobalThis.recovery = EngineRecovery;', context);
  return { ...context, recovery: context.recovery, elements, calls, installed, dialog };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
test('missing engines prompt before installing; cancel makes no changes', async () => {
  const f = fixture(); const request = f.recovery.ensure('claude'); await tick();
  assert.equal(f.dialog.open, true);
  assert.equal(f.calls.filter(([url]) => url === '/api/engine/update').length, 0);
  f.elements.engineRecoveryDismiss.onclick();
  assert.equal(await request, false);
  assert.equal(f.document.body.style.overflow, 'auto');
});
test('one confirmation installs both missing engines sequentially; success stays visible', async () => {
  const f = fixture(); const request = f.recovery.ensure('claude'); await tick();
  await f.elements.engineRecoveryInstall.onclick();
  assert.deepEqual(f.calls.filter(([url]) => url === '/api/engine/update').map(([,body]) => body.engine), ['claude','codex']);
  assert.equal(f.dialog.open, true);
  assert.equal(f.elements.engineRecoveryInstall.hidden, true);
  f.elements.engineRecoveryClose.onclick(); assert.equal(await request, true);
});
test('partial failure can retry without reinstalling the successful engine', async () => {
  const f = fixture({ fail: 'codex' }); const request = f.recovery.ensure('claude'); await tick();
  await f.elements.engineRecoveryInstall.onclick();
  assert.equal(f.dialog.open, true); assert.equal(f.elements.engineRecoveryInstall.hidden, false);
  assert.equal(f.elements.engineRecoveryProgress.textContent, 'download failed');
  await f.elements.engineRecoveryInstall.onclick();
  assert.deepEqual(f.calls.filter(([url]) => url === '/api/engine/update').map(([,body]) => body.engine), ['claude','codex','codex']);
  f.elements.engineRecoveryClose.onclick(); assert.equal(await request, true);
});
test('concurrent detections share a single confirmation and do not double install', async () => {
  const f = fixture(); const first = f.recovery.ensure('claude'); await tick();
  const second = f.recovery.ensure('codex');
  await f.elements.engineRecoveryInstall.onclick(); f.elements.engineRecoveryClose.onclick();
  assert.equal(await first, true); assert.equal(await second, true);
  assert.equal(f.calls.filter(([url]) => url === '/api/engine/update').length, 2);
});
test('a refreshed executable path avoids unnecessary reinstallation', async () => {
  const f = fixture({ ready: ['claude','codex'] });
  assert.equal(await f.recovery.fromError('spawn claude ENOENT', 'task-1'), true);
  assert.deepEqual(f.calls.map(([url]) => url), ['/api/engine/status?refresh=1']);
  assert.ok(!f.dialog.open);
});
test('runtime missing executable errors prompt once when refresh confirms absence', async () => {
  const f = fixture({ ready: ['codex'] });
  const request = f.recovery.fromError('spawn claude ENOENT', 'task-1'); await tick();
  assert.equal(f.dialog.open, true);
  assert.equal(await f.recovery.fromError('spawn claude ENOENT', 'task-1'), false);
  await f.elements.engineRecoveryInstall.onclick();
  assert.deepEqual(f.calls.filter(([url]) => url === '/api/engine/update').map(([,body]) => body.engine), ['claude']);
  f.elements.engineRecoveryClose.onclick(); assert.equal(await request, true);
});
test('available engines and unrelated errors do not prompt or install', async () => {
  const f = fixture({ ready: ['claude','codex'] });
  assert.equal(await f.recovery.ensure('codex'), true);
  assert.equal(await f.recovery.fromError('ENOENT /project/missing.txt'), false);
  assert.equal(f.dialog.open, undefined);
});
function updaterFixture({ failVerify = false } = {}) {
  const exports = {}, calls = [];
  const context = { exports, Map, Promise, require: name => {
    if (name.includes('ClaudeBin')) return { ClaudeBin: { clearCache() {} } };
    if (name.includes('CodexBin')) return { CodexBin: { clearCache() {} } };
    if (name.includes('EngineStatus')) return { EngineStatus: { invalidate() {} } };
    throw Error(name);
  } };
  const code = fs.readFileSync(path.join(__dirname, '../../projects/claude_hub/backend/dist/logic_struct/EngineUpdaterStruct.js'), 'utf8');
  vm.runInNewContext(code, context);
  class Updater extends exports.EngineUpdaterStruct {
    static _installPrefix() { return '/test/tools'; }
    static async _pickRegistry() { return 'https://registry.example/'; }
    static async _npmInstall(pkg) { calls.push('install:' + pkg); await tick(); return 'done'; }
    static async _verify(engine) { calls.push('verify:' + engine); if (failVerify) throw Error('not runnable'); }
  }
  return { Updater, calls };
}
test('backend deduplicates same-engine installs and serializes different engines', async () => {
  const { Updater, calls } = updaterFixture();
  await Promise.all([Updater.update('claude'), Updater.update('claude'), Updater.update('codex')]);
  assert.deepEqual(calls, ['install:@anthropic-ai/claude-code','verify:claude','install:@openai/codex','verify:codex']);
});
test('backend rejects an installation whose executable verification fails', async () => {
  const { Updater } = updaterFixture({ failVerify: true });
  await assert.rejects(Updater.update('claude'), /not runnable/);
  // A failed earlier job must not block the queue forever.
  await assert.rejects(Updater.update('codex'), /not runnable/);
});

function queueFixture() {
  const calls = [], exports = {};
  const session = { id: 'root_test:draft-test', rootId: 'root_test', engine: 'codex', tasks: [], messages: [] };
  let removed = false, callbacks;
  const manager = {
    getRuntimeSession() { if (removed) throw Error('getSession: not found'); return session; },
    getSessionFull() { return session; },
    removeSession(id) { calls.push(['remove', id]); removed = true; },
  };
  const mocks = {
    MultiEngine: { parentRoot: id => id, withSession: (_session, run) => run(), ensureIdentity() {} },
    SessionManager: manager, RootManager: { getRoot: id => ({ id, path: '/test-project' }) },
    SessionLimit: { status: () => ({ count: 0, max: 100 }) }, Settings: { get: () => ({}) },
    CostOptimizer: { consume() {} }, CostPolicy: { cache() {} }, SUBSCRIPTION_PROVIDERS: [],
    EngineConfig: { get: () => ({ claude: {}, codex: {} }) }, CodexRunner: { billingMeta: () => ({}) },
    TraceStore: { record: (id, ev) => calls.push(['trace', id, ev.kind]) },
  };
  const queueFile = path.join(process.env.HUB_TEST_DIST || path.join(__dirname,
    '../../projects/claude_hub/backend/dist'), 'logic_struct/TaskQueueStruct.js');
  vm.runInNewContext(fs.readFileSync(queueFile, 'utf8'), {
    exports, require: () => mocks,
  });
  class Queue extends exports.TaskQueueStruct {
    static _ensureProjectPrompt() {}
    static _traceSessionId() { return manager.getRuntimeSession().id; }
    static _markRunning(id, taskId) { session.tasks.find(t => t.id === taskId).status = 'running'; }
    static _recordUserMessage() {}
    static _setHandle() {}
    static _launchRunner(runner, s, root, prompt, cb) { callbacks = cb; return {}; }
    static _reconcileSessionId(id, realId) { manager.getRuntimeSession().claudeSessionId = realId; }
    static _setPaused() { calls.push(['pause']); session.paused = true; }
    static _currentRunningTaskId() { return session.tasks.find(t => t.status === 'running')?.id; }
    static _killHandle() { calls.push(['kill']); }
    static _finishTask(id, taskId, status) { session.tasks.find(t => t.id === taskId).status = status; }
    static _consumeKilled() { return removed; }
  }
  return { Queue, session, calls, callbacks: () => callbacks };
}
test('deleting a running draft stops its runner before removal; late engine events cannot throw', () => {
  const f = queueFixture(), task = { id: 'task-test', prompt: 'test', status: 'pending' };
  f.session.tasks.push(task);
  f.Queue._startTask(f.session, task);
  f.callbacks().onEvent({ kind: 'raw' });
  f.callbacks().onSessionId('real-test');
  assert.equal(f.session.claudeSessionId, 'real-test');
  f.Queue.removeSession('root_test:real-test');
  assert.equal(task.status, 'stopped');
  assert.deepEqual(f.calls.slice(-3), [['pause'], ['kill'], ['remove', f.session.id]]);
  const count = f.calls.length;
  assert.doesNotThrow(() => f.callbacks().onEvent({ kind: 'raw' }));
  assert.doesNotThrow(() => f.callbacks().onSessionId('late-id'));
  assert.doesNotThrow(() => f.callbacks().onDone(true));
  assert.equal(f.calls.length, count);
});
test('batch deletion isolates failures and rejects malformed requests', () => {
  const f = queueFixture();
  const result = f.Queue.removeSessions([f.session.id, 'missing']);
  assert.deepEqual(Array.from(result.removed), [f.session.id]);
  assert.deepEqual(Array.from(result.failed), ['missing']);
  assert.throws(() => f.Queue.removeSessions(null), /invalid ids/);
});

test('Linux credentials are accepted only after an engine write failure and successful retry clears it',
  { skip: process.platform !== 'linux' || process.getuid() === 0 }, async () => {
    const { EngineUpdater, EngineWriteDenied } = require('../../projects/claude_hub/backend/dist/logic_realize/EngineUpdater');
    const calls = [];
    let failure = new Error('network unavailable');
    class Updater extends EngineUpdater {
      static async prepareInstallDir(username) { calls.push(username); }
      static async update(engine) { if (failure) throw failure; return { engine }; }
    }
    const admin = { username: 'admin', password: 'test-only' };
    await assert.rejects(Updater.requestUpdate('codex'), /network unavailable/);
    await assert.rejects(Updater.requestUpdate('codex', admin), /先尝试/);
    failure = new EngineWriteDenied('EACCES');
    await assert.rejects(Updater.requestUpdate('codex'), EngineWriteDenied);
    await assert.rejects(Updater.requestUpdate('claude', admin), /先尝试/);
    failure = null;
    assert.deepEqual(await Updater.requestUpdate('codex', admin), { engine: 'codex' });
    assert.deepEqual(calls, ['admin']);
    await assert.rejects(Updater.requestUpdate('codex', admin), /先尝试/);
  });
