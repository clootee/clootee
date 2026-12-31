'use strict';
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const dist = path.resolve(__dirname, '../../projects/claude_hub/backend/dist');

test('subscription profiles keep live CLI credentials separate across switches', {
  skip: process.platform !== 'linux'
}, t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'subscription-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  Object.assign(process.env, { HOME: dir, CLOOTEE_DATA_DIR: dir,
    CODEX_HOME: path.join(dir, 'codex'), CLAUDE_CONFIG_DIR: path.join(dir, 'claude') });
  const { OfficialAccounts: profiles } = require(dist + '/helper/OfficialAccounts');
  const { Settings } = require(dist + '/logic_realize/Settings');
  Settings.effectiveHomeDir = () => undefined;
  for (const engine of ['claude', 'codex']) {
    const claude = engine === 'claude';
    const key = claude ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME';
    const file = claude ? '.credentials.json' : 'auth.json';
    const history = claude ? 'projects' : 'sessions';
    const base = process.env[key];
    fs.mkdirSync(base);
    fs.writeFileSync(path.join(base, file), 'original');
    const canceled = profiles.prepare(engine, 'cancel');
    canceled.finish(false);
    assert.equal(fs.existsSync(canceled.env[key]), false);
    assert.equal(profiles.list(engine).active, 'default');
    const first = profiles.prepare(engine, 'one');
    const home = first.env[key];
    assert.equal(fs.existsSync(path.join(home, file)), false);
    assert.equal(fs.realpathSync(path.join(home, history)), path.join(base, history));
    assert.throws(() => profiles.switchTo(engine, '../elsewhere'));
    fs.writeFileSync(path.join(home, file), JSON.stringify(claude ?
      { claudeAiOauth: { accessToken: 'fixture' } } : { tokens: { access_token: 'fixture' } }));
    first.finish(true);
    const running = profiles.env(engine);
    assert.equal(running[key], home);
    const id = profiles.list(engine).active;
    assert.equal(JSON.stringify(profiles.list(engine)).includes('fixture'), false);
    assert.throws(() => profiles.prepare(engine, 'one'));
    const other = profiles.prepare(engine, 'two');
    assert.throws(() => other.finish(true));
    assert.equal(profiles.list(engine).active, id);
    profiles.switchTo(engine, 'default');
    assert.deepEqual(profiles.env(engine), {});
    fs.writeFileSync(path.join(running[key], file), 'refreshed');
    assert.equal(fs.readFileSync(path.join(base, file), 'utf8'), 'original');
    profiles.switchTo(engine, id);
    assert.equal(fs.readFileSync(path.join(profiles.dir(engine), file), 'utf8'), 'refreshed');
    assert.equal(fs.statSync(path.join(home, file)).mode & 0o077, 0);
  }
});
