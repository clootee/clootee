// Antigravity（agy）订阅余量：agy 的账号令牌放在系统钥匙串里，本工具不去读；
// 改为让 agy 自己回答只读斜杠命令 `agy -p "/usage" --output-format json`
// （不开启对话、不消耗配额、不留会话）。该命令的 JSON 结构没有公开文档，
// 这里按字段名宽松提取：剩余比例/已用比例 + 名称 + 重置时间，兼容逐行制表符输出。
import { spawn } from 'child_process';
import { AntigravityBin } from './AntigravityBin';
import { RunAsUser } from './RunAsUser';
import { accountEnv } from '../logic_realize/AntigravityProfile';
import { Settings } from '../logic_realize/Settings';

export type UsageRow = { label: string; remaining: number; reset?: string };
export type UsageAccount = { name: string; status: string; reason?: string; rows: UsageRow[]; credits?: string };

const NAME = 'Antigravity';
const REMAINING = /^remaining_?(fraction|percent|percentage|ratio)$/i;
const USED = /^used_?(fraction|percent|percentage|ratio)$/i;
const LABEL_KEYS = ['display_label', 'displayLabel', 'label', 'display_name', 'displayName', 'model_name', 'modelName', 'title', 'name', 'model', 'model_id', 'modelId', 'id'];
const RESET_KEYS = ['reset_time', 'resetTime', 'quota_reset_time', 'quotaResetTime', 'reset_at', 'resetAt', 'resets_at', 'next_reset'];
const CREDIT_KEYS = ['remaining_credits', 'remainingCredits', 'available_credits', 'availableCredits'];

function num(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*%?\s*$/.test(v)) return parseFloat(v);
  return undefined;
}

// remaining_fraction 是 0~1，*_percent(age) 是 0~100
function percent(key: string, v: number): number {
  const p = /fraction|ratio/i.test(key) ? v * 100 : v;
  return Math.max(0, Math.min(100, p));
}

function resetOf(o: Record<string, unknown>): string | undefined {
  for (const k of RESET_KEYS) {
    const v = o[k];
    if (typeof v === 'string' && Number.isFinite(Date.parse(v))) return new Date(v).toISOString();
    if (typeof v === 'number' && v > 1e9) return new Date(v > 1e12 ? v : v * 1000).toISOString();
  }
  const secs = num(o.reset_in_seconds ?? o.resetInSeconds);
  return secs !== undefined && secs >= 0 ? new Date(Date.now() + secs * 1000).toISOString() : undefined;
}

function labelOf(o: Record<string, unknown>): string | undefined {
  for (const k of LABEL_KEYS) {
    const v = o[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return undefined;
}

export function parseUsageJson(payload: unknown, out: { rows: UsageRow[]; credits?: string } = { rows: [] }) {
  const seen = new Set<string>();
  const walk = (node: unknown, inherited: string | undefined, depth: number) => {
    if (depth > 8 || !node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const item of node) walk(item, inherited, depth + 1); return; }
    const o = node as Record<string, unknown>;
    const label = labelOf(o) || inherited;
    let remaining: number | undefined;
    for (const [k, v] of Object.entries(o)) {
      const n = num(v);
      if (n === undefined) continue;
      if (REMAINING.test(k)) { remaining = percent(k, n); break; }
      if (USED.test(k)) remaining = 100 - percent(k, n);
    }
    if (remaining !== undefined && label && !seen.has(label)) {
      seen.add(label);
      out.rows.push({ label, remaining, reset: resetOf(o) });
    }
    for (const k of CREDIT_KEYS) {
      const n = num(o[k]);
      if (n !== undefined && out.credits === undefined) out.credits = String(n);
    }
    for (const [k, v] of Object.entries(o)) {
      if (!v || typeof v !== 'object') continue;
      // quota_info 一类子对象没有自己的名字，沿用父级；以名字为键的映射用键名
      const childLabel = Array.isArray(v) || labelOf(v as Record<string, unknown>) ? label
        : /quota|info|usage|limit/i.test(k) ? label : k;
      walk(v, childLabel, depth + 1);
    }
  };
  walk(payload, undefined, 0);
  return out;
}

// 逐行制表符记录：有表头按列名取，没有表头就取第一个百分比列（agy 面板展示的是剩余比例）
export function parseUsageTsv(text: string, out: { rows: UsageRow[]; credits?: string } = { rows: [] }) {
  const lines = text.split(/\r?\n/).map(l => l.split('\t').map(s => s.trim())).filter(c => c.length > 1);
  if (!lines.length) return out;
  const head = lines[0].map(s => s.toLowerCase());
  const hasHeader = head.some(h => /remain|used|reset|model|label|name|bucket/.test(h)) && !head.some(h => /\d%/.test(h));
  const col = (re: RegExp) => hasHeader ? head.findIndex(h => re.test(h)) : -1;
  const iRemain = col(/remain/), iUsed = col(/used/), iReset = col(/reset/), iLabel = col(/model|label|name|bucket/);
  for (const cells of hasHeader ? lines.slice(1) : lines) {
    let remaining: number | undefined;
    if (iRemain >= 0) {
      remaining = num(cells[iRemain]);
      if (remaining !== undefined && remaining <= 1 && !cells[iRemain].includes('%')) remaining *= 100; // 比例写法 0.42
    } else if (iUsed >= 0) { const u = num(cells[iUsed]); remaining = u === undefined ? undefined : 100 - u; }
    else { const p = cells.find(c => /^\d+(\.\d+)?%$/.test(c)); remaining = p === undefined ? undefined : parseFloat(p); }
    const label = cells[iLabel >= 0 ? iLabel : 0];
    if (remaining === undefined || !label) {
      if (/credit/i.test(cells[0]) && num(cells[1]) !== undefined && out.credits === undefined) out.credits = String(num(cells[1]));
      continue;
    }
    const resetCell = iReset >= 0 ? cells[iReset] : cells.find(c => /^\d{4}-\d{2}-\d{2}T/.test(c));
    const reset = resetCell && Number.isFinite(Date.parse(resetCell)) ? new Date(resetCell).toISOString() : undefined;
    out.rows.push({ label, remaining: Math.max(0, Math.min(100, remaining)), reset });
  }
  return out;
}

export function parseUsageOutput(stdout: string): { rows: UsageRow[]; credits?: string; error?: string } {
  const out: { rows: UsageRow[]; credits?: string; error?: string } = { rows: [] };
  const jsonLines = stdout.split(/\r?\n/).map(l => l.trim()).filter(l => l.startsWith('{'));
  for (const line of jsonLines) {
    let data: any;
    try { data = JSON.parse(line); } catch { continue; }
    if (data?.status === 'ERROR' && typeof data.error === 'string') out.error = data.error;
    // 结构化结果可能在顶层、result/data 下，或作为字符串放在 response 里
    let response = data?.response;
    if (typeof response === 'string' && response.trim().startsWith('{')) { try { response = JSON.parse(response); } catch { /* 按文本处理 */ } }
    const { response: _r, usage: _u, ...rest } = data || {}; // 顶层 usage 是本轮 token 统计，不是配额
    parseUsageJson(rest, out);
    if (response && typeof response === 'object') parseUsageJson(response, out);
    else if (typeof response === 'string') parseUsageTsv(response, out);
  }
  if (!jsonLines.length) parseUsageTsv(stdout, out);
  return out;
}

export class AntigravityUsage {
  static read(): Promise<UsageAccount> {
    const rows: UsageRow[] = [];
    const bin = AntigravityBin.find(Settings.effectiveHomeDir());
    if (!bin) return Promise.resolve({ name: NAME, status: 'unavailable', reason: 'agy-missing', rows });
    const command = RunAsUser.wrap(bin, ['-p', '/usage', '--output-format', 'json'], Settings.runAsUser());
    return new Promise(resolve => {
      let stdout = '', stderr = '', done = false;
      const child = spawn(command.bin, command.args, {
        windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
        cwd: Settings.effectiveHomeDir() || undefined,
        env: { ...process.env, ...accountEnv, NO_COLOR: '1' },
      });
      const finish = (account: UsageAccount) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { child.kill(); } catch { /* 已退出 */ }
        resolve(account);
      };
      // 未登录时 agy 会打印授权链接并等 60 秒，看到提示立刻结束，不让设置页干等
      const signedOut = () => /Authentication required|sign in to|not signed in|authorization code/i.test(stdout + stderr);
      const timer = setTimeout(() => finish({ name: NAME, status: 'unavailable', reason: signedOut() ? 'agy-signed-out' : 'agy-timeout', rows }), 25000);
      const onData = () => { if (signedOut()) finish({ name: NAME, status: 'unavailable', reason: 'agy-signed-out', rows }); };
      child.stdout.on('data', d => { stdout = (stdout + d).slice(-262144); onData(); });
      child.stderr.on('data', d => { stderr = (stderr + d).slice(-65536); onData(); });
      child.on('error', (e: any) => finish({ name: NAME, status: 'unavailable', reason: String(e?.code || e?.message || 'error').slice(0, 120), rows }));
      child.on('close', () => {
        if (signedOut()) return finish({ name: NAME, status: 'unavailable', reason: 'agy-signed-out', rows });
        const parsed = parseUsageOutput(stdout);
        if (parsed.rows.length || parsed.credits !== undefined)
          return finish({ name: NAME, status: 'ok', rows: parsed.rows.slice(0, 16), credits: parsed.credits });
        const err = parsed.error || stderr.trim().split(/\r?\n/).pop() || '';
        const reason = /GEMINI_API_KEY|api key/i.test(err) ? 'agy-api-key' : err ? err.slice(0, 120) : 'empty-usage';
        finish({ name: NAME, status: 'unavailable', reason, rows });
      });
    });
  }
}
