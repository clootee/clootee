// Dependency-free MCP stdio adapter. Credentials stay inside the child process.
const { createHash } = require('node:crypto');
const readline = require('node:readline');
const text = { type: 'string', minLength: 1 };
const positive = { type: 'integer', minimum: 1 };
const sessionId = { type: ['string', 'null'], description: 'Project session ID. Null selects a fresh session at delivery. For the current session use CLOOTEE_SESSION_ID.' };
const schedule = { prompt: text, sessionId, at: { ...positive, description: 'Future Unix milliseconds' }, afterSeconds: positive };
const states = ['pending', 'sending', 'queued', 'cancelled', 'failed', 'revoked', 'unknown'];
const tools = [];
function define(name, description, properties, required = []) {
  tools.push({ name: 'wakeup_' + name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false } });
}
define('list', 'List wakeups across all sessions in this project. Pass nextCursor as cursor for the next page.',
  { status: { enum: states }, limit: { ...positive, maximum: 100 }, cursor: { type: 'integer', minimum: 0 } });
define('status', 'Read a project wakeup, including delivery state and queue task ID.', { id: text }, ['id']);
define('create', 'Schedule a one-time wakeup. Omit sessionId for a new session. Supply exactly one time and a unique idempotencyKey. Reuse that key when retrying.', { ...schedule, idempotencyKey: text }, ['prompt', 'idempotencyKey']);
define('update', 'Edit a pending wakeup. Omit unchanged fields. Pass sessionId=null for a new session. Supply at most one time.', { id: text, ...schedule }, ['id']);
define('cancel', 'Cancel a pending wakeup. Repeating cancellation is safe.', { id: text }, ['id']);
const note = description => ({ ...text, description });
tools.push({ name: 'session_handoff', description: 'Summarize the current session and start a new session in the same project that continues the work immediately. '
  + 'Use only when the user asks to hand off, continue in a new session, or 交接/新开会话继续. The new session sees nothing but these fields, so make them self-contained, in the language of the user. '
  + 'Finish or stop your own edits and background jobs first, call this last, then end your turn without continuing the work. Never include passwords, tokens or keys; name where they are stored.',
  inputSchema: { type: 'object', additionalProperties: false, required: ['goal', 'progress', 'keyInfo', 'nextSteps'], properties: {
    goal: note('What the user wants and how completion is judged. Quote important user wording.'),
    progress: note('What is done and verified, what is changed but unverified, and what failed.'),
    keyInfo: note('Facts the new session needs: user decisions and limits, absolute file paths, branches and commits, uncommitted changes, URLs, task IDs, running processes, pitfalls and rejected approaches.'),
    nextSteps: note('Ordered actions for the new session, starting with the first one, plus anything that needs user approval.'),
    sessionId: note('Current session ID. Needed only when CLOOTEE_SESSION_ID is unavailable to this tool.'),
  } } });

function handoffPrompt(args) {
  const source = args.sessionId || process.env.CLOOTEE_SESSION_ID || 'unknown';
  // The first line becomes the session title.
  return `[会话交接] ${args.goal.trim().split('\n')[0].slice(0, 60)}

来源会话 / Source session: ${source}

本会话接手来源会话的工作。先核对下面的关键信息与当前文件、Git 状态是否一致，再从「下一步」的第一项继续。来源会话已停止处理这项工作。用户没有要求时不要再次交接。
Continue the work of the source session. Check the key information against the current files and Git state, then start with the first next step. Do not hand off again unless the user asks.

## 目标 / Goal
${args.goal}

## 进展 / Progress
${args.progress}

## 关键信息 / Key information
${args.keyInfo}

## 下一步 / Next steps
${args.nextSteps}`;
}

async function call(params) {
  const tool = tools.find(t => t.name === params?.name);
  if (!tool) throw new Error('Unknown tool');
  const args = params.arguments ?? {};
  const schema = tool.inputSchema;
  if (typeof args !== 'object' || Array.isArray(args) || Object.keys(args).some(k => !Object.hasOwn(schema.properties, k))
      || schema.required.some(k => typeof args[k] !== 'string' || !args[k])) throw new Error('Invalid tool arguments');
  if (tool.name === 'session_handoff') return handoff(args);
  const { idempotencyKey, ...fields } = args;
  const operation = tool.name.slice('wakeup_'.length);
  const { ok, body } = await post(operation === 'create' ? '' : '/' + operation, fields, idempotencyKey);
  return { isError: !ok, content: [{ type: 'text', text: body }] };
}

async function post(suffix, fields, idempotencyKey) {
  const rootId = process.env.CLOOTEE_ROOT_ID;
  const token = process.env.CLOOTEE_EXTERNAL_TOKEN;
  if (!rootId || !token) throw new Error('Clootee project credentials unavailable');
  const port = Number(process.env.CLOOTEE_WAKEUP_PORT || 19873);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid scheduler port');
  const response = await fetch(`http://127.0.0.1:${port}/v1/wakeups` + suffix, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json', ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
    body: JSON.stringify({ ...fields, rootId, token }),
  });
  return { ok: response.ok, body: await response.text() };
}

// The key derives from the content, so repeating a call cannot open a second session.
async function handoff(args) {
  const prompt = handoffPrompt(args);
  const key = 'handoff-' + createHash('sha256').update(prompt).digest('hex');
  let { ok, body } = await post('', { prompt, afterSeconds: 1 }, key);
  if (!ok) return { isError: true, content: [{ type: 'text', text: body }] };
  let receipt = JSON.parse(body);
  for (let i = 0; i < 20 && ['pending', 'sending'].includes(receipt.status); i++) {
    await new Promise(resolve => setTimeout(resolve, 500));
    ({ ok, body } = await post('/status', { id: receipt.id }));
    if (ok) receipt = JSON.parse(body);
  }
  const { id, status, taskId, deliveredSessionId } = receipt;
  const message = status === 'queued' ? 'New session started. Tell the user its ID and end your turn.'
    : ['pending', 'sending'].includes(status) ? 'Not delivered yet; the scheduler keeps trying. Check wakeup_status with this id. Do not create another handoff.'
      : 'Delivery not confirmed. Report this status to the user. Do not create another handoff without checking the session list.';
  return { isError: !['queued', 'pending', 'sending'].includes(status),
    content: [{ type: 'text', text: JSON.stringify({ id, status, taskId, newSessionId: deliveredSessionId, message }) }] };
}

async function handle(line) {
  let id = null;
  const send = result => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...result }) + '\n');
  let msg;
  try { msg = JSON.parse(line); } catch { return send({ error: { code: -32700, message: 'Invalid JSON' } }); }
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return send({ error: { code: -32600, message: 'Invalid request' } });
  if (!Object.hasOwn(msg, 'id')) return;
  id = msg.id;
  switch (msg.method) {
    case 'initialize':
      return send({ result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'clootee-wakeup', version: '1.1.0' } } });
    case 'ping': return send({ result: {} });
    case 'tools/list': return send({ result: { tools } });
    case 'tools/call':
      try { return send({ result: await call(msg.params) }); }
      catch (e) { return send({ result: { isError: true, content: [{ type: 'text', text: e.message }] } }); }
    default: return send({ error: { code: -32601, message: 'Unknown method' } });
  }
}
readline.createInterface({ input: process.stdin, crlfDelay: Infinity }).on('line', handle);
