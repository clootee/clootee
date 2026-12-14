// Antigravity 订阅余量：node backend/test/antigravity_usage.js（先构建 backend/dist）。
// 用假 agy 验证：未登录立即结束、JSON 与制表符两种输出都能解析出余量。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-usage-'));
const home = path.join(tmp, 'home');
const bin = path.join(home, '.local', 'bin');
fs.mkdirSync(bin, { recursive: true });
fs.mkdirSync(path.join(tmp, 'data'));
fs.writeFileSync(path.join(tmp, 'data', 'settings.json'), JSON.stringify({ homeDir: home }));
process.env.CLOOTEE_DATA_DIR = path.join(tmp, 'data');
process.env.HOME = home;
process.env.PATH = '/usr/bin:/bin';

const { parseUsageOutput, AntigravityUsage } = require('../dist/helper/AntigravityUsage');

(async () => {
  // 1) 嵌套 quota_info + 剩余比例（0~1）+ 重置时间；顶层 usage（token 统计）不能当成配额
  const json = JSON.stringify({
    status: 'SUCCESS', response: '', usage: { input_tokens: 0, total_tokens: 0 },
    result: { models: [
      { label: 'Gemini 3 Pro (High)', quota_info: { remaining_fraction: 0.42, reset_time: '2026-12-15T03:00:00Z' } },
      { label: 'Claude Sonnet 4.5', quota_info: { remaining_fraction: 1 } },
      { label: 'Disabled bucket', quota_info: {} },
    ], credits: { remaining_credits: 120 } },
  });
  let r = parseUsageOutput(json + '\n');
  assert.deepEqual(r.rows.map(x => [x.label, Math.round(x.remaining)]), [['Gemini 3 Pro (High)', 42], ['Claude Sonnet 4.5', 100]]);
  assert.equal(r.rows[0].reset, '2026-12-15T03:00:00.000Z');
  assert.equal(r.credits, '120');

  // 2) 以名字为键 + used_percentage
  r = parseUsageOutput(JSON.stringify({ quota: { 'gemini-flash': { used_percentage: 30, reset_in_seconds: 60 } } }));
  assert.equal(r.rows[0].label, 'gemini-flash');
  assert.equal(r.rows[0].remaining, 70);
  assert.ok(Date.parse(r.rows[0].reset) > Date.now());

  // 3) 制表符逐行（带表头 / 不带表头）
  r = parseUsageOutput('model\tremaining\treset\nGemini 3 Pro\t25%\t2026-12-15T03:00:00Z\n');
  assert.deepEqual(r.rows.map(x => [x.label, x.remaining]), [['Gemini 3 Pro', 25]]);
  r = parseUsageOutput('Gemini Flash\t80%\t2026-12-15T03:00:00Z\n');
  assert.deepEqual(r.rows.map(x => [x.label, x.remaining]), [['Gemini Flash', 80]]);
  r = parseUsageOutput(JSON.stringify({ status: 'SUCCESS', response: 'Gemini Flash\t0.5\n' }));
  assert.equal(r.rows.length, 0, '无表头时不把裸数字当百分比');

  // 4) 假 agy：未登录时打印授权链接后挂起 → 应很快返回 agy-signed-out，而不是等 60 秒
  const agy = path.join(bin, 'agy');
  fs.writeFileSync(agy, '#!/bin/sh\necho "Authentication required. Please visit the URL to log in:"\nsleep 60\n', { mode: 0o755 });
  let t = Date.now();
  let a = await AntigravityUsage.read();
  assert.equal(a.reason, 'agy-signed-out');
  assert.ok(Date.now() - t < 5000, 'signed-out must not wait for the 60s agy timeout');

  // 5) 假 agy：已登录，JSON 输出；参数必须是只读的 /usage
  fs.writeFileSync(agy, `#!/bin/sh\n[ "$1 $2 $3 $4" = "-p /usage --output-format json" ] || { echo "bad args: $*" >&2; exit 2; }\n[ -z "$GEMINI_API_KEY" ] || { echo "key leaked" >&2; exit 3; }\necho '${json}'\n`, { mode: 0o755 });
  process.env.GEMINI_API_KEY = 'should-not-pass';
  a = await AntigravityUsage.read();
  assert.equal(a.status, 'ok', JSON.stringify(a));
  assert.equal(a.rows.length, 2);

  // 6) API Key 模式没有账号额度
  fs.writeFileSync(agy, '#!/bin/sh\necho \'{"status":"ERROR","error":"/usage is not available with GEMINI_API_KEY"}\'\n', { mode: 0o755 });
  a = await AntigravityUsage.read();
  assert.equal(a.reason, 'agy-api-key');

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('antigravity_usage: ok');
})().catch(e => { console.error(e); process.exit(1); });
