import { OfficialAccounts } from '../helper/OfficialAccounts';
import { Paths } from '../paths';
// Codex 执行器（实现）：填充参数组装与 codex --json 事件解析细节。
import { CodexRunnerStruct, CodexTurnWatch } from '../logic_struct/CodexRunnerStruct';
import { RunCallbacks } from '../logic_struct/ClaudeRunnerStruct';
import { CodexStoreHelper } from '../helper/CodexStoreHelper';
import { Settings } from './Settings';
import { Logger } from '../helper/Logger';
import { Session } from '../models/Types';
import { EngineConfig } from './EngineConfig';
import { AppConfig } from '../config/AppConfig';
import { CODEX_DEFAULT_MODEL } from '../config/ClaudePricing';
import * as fs from 'fs';
import * as path from 'path';

export class CodexRunner extends CodexRunnerStruct {
  // 模型：设置里选定的 > ~/.codex/config.toml 顶层 model > CLI 默认；登录方式读 ~/.codex/auth.json 的 auth_mode
  protected static _billingMeta(): { model: string; codexAuth: string } {
    const home = CodexStoreHelper.codexHome(Settings.effectiveHomeDir());
    let model = (EngineConfig.get().codex.model || '').trim();
    if (!model) {
      try {
        const toml = fs.readFileSync(path.join(home, 'config.toml'), 'utf8').split(/\r?\n\s*\[/)[0];
        model = (toml.match(/^\s*model\s*=\s*"([^"]+)"/m) || [])[1] || '';
      } catch { /* 没有 config.toml */ }
    }
    let codexAuth = '';
    try {
      const auth = JSON.parse(fs.readFileSync(path.join(OfficialAccounts.dir('codex'), 'auth.json'), 'utf8'));
      codexAuth = String(auth.auth_mode || (auth.tokens ? 'chatgpt' : auth.OPENAI_API_KEY ? 'apikey' : '')).toLowerCase();
    } catch { /* 未登录 */ }
    return { model: model || CODEX_DEFAULT_MODEL, codexAuth };
  }

  protected static _buildArgs(session: Session, _rootPath: string): string[] {
    // 无人值守：跳过 git 仓库检查 + 跳过审批与沙箱（等价 claude 的 bypassPermissions）。
    const common = [
      '--json',
      '--skip-git-repo-check',
      '--dangerously-bypass-approvals-and-sandbox',
    ];
    if (fs.existsSync(Paths.WAKEUP_MCP)) {
      common.push('-c', `mcp_servers.clootee_wakeup.command=${JSON.stringify(process.execPath)}`,
        '-c', `mcp_servers.clootee_wakeup.args=${JSON.stringify([Paths.WAKEUP_MCP])}`,
        '-c', 'mcp_servers.clootee_wakeup.env_vars=["CLOOTEE_ROOT_ID","CLOOTEE_EXTERNAL_TOKEN"]');
    }
    // 模型与思考强度：设置里选定则覆盖；为空=自动（沿用 codex config.toml）
    const cfg = EngineConfig.get().codex;
    const isolated = session.multiGroup || EngineConfig.hasOverride('codex');
    if (isolated) {
      if (cfg.provider === 'official') common.push('-c', 'model_provider="openai"');
      else {
        common.push('-c', 'model_provider="divide"', '-c', 'model_providers.divide.name="Multi engine"',
          '-c', `model_providers.divide.base_url="http://127.0.0.1:${AppConfig.KIMI_PROXY_PORT}/v1"`,
          '-c', `model_providers.divide.env_key="CLOOTEE_DIVIDE_KEY"`,
          '-c', 'model_providers.divide.wire_api="responses"', '-c', 'model_providers.divide.requires_openai_auth=false');
        // Token is passed only through the child environment, never through CLI arguments.
      }
    }
    const model = (cfg.model || (isolated && cfg.provider === 'official' ? CODEX_DEFAULT_MODEL : '')).trim();
    if (model) common.push('-m', model);
    // codex 没有 --effort，走 `-c model_reasoning_effort=<level>` 覆盖 config.toml。
    // 它只认 low/medium/high，故 xhigh/max 按 EFFORT_LEVELS 的映射降级到 high。
    const effort = EngineConfig.codexEffort() || (session.multiGroup ? 'medium' : '');
    if (effort) common.push('-c', `model_reasoning_effort=${effort}`);
    // 续接：仅当已有 codex 会话 id 且其 rollout 文件真实存在时才 resume；
    // 否则首跑（不 resume），codex 生成新 id 并经 thread.started 回报，再由 _reconcileSessionId 校正。
    if (session.claudeSessionId && CodexStoreHelper.sessionExists(session.claudeSessionId, Settings.effectiveHomeDir())) {
      // codex exec resume [OPTIONS] <SESSION_ID> [PROMPT]；'-' = 从 stdin 读 prompt
      return ['exec', 'resume', ...common, session.claudeSessionId, '-'];
    }
    if (session.claudeSessionId) {
      Logger.warn('CodexRunner', 'stale codexSessionId, rollout 不存在，改为首跑新建', {
        sessionId: session.id,
        codexSessionId: session.claudeSessionId,
      });
    }
    return ['exec', ...common, '-'];
  }

  protected static _parseLine(line: string, cb: RunCallbacks, turn: CodexTurnWatch): void {
    let evt: any;
    try {
      evt = JSON.parse(line);
    } catch {
      cb.onOutput(line);
      cb.onEvent?.({ kind: 'raw', name: 'non-json-line', text: line, engine: 'codex' });
      return;
    }
    if (!evt || typeof evt !== 'object') return;

    // 每一行 codex 事件都完整进轨迹（codex 无 stream-json 分块语义，整帧留存最保险）
    cb.onEvent?.({
      kind: evt.type === 'item.completed' ? this._traceKind(evt.item) : 'raw',
      name: evt.type === 'item.completed' ? String(evt.item?.type || 'item') : String(evt.type || 'unknown'),
      toolId: evt.item?.id ? String(evt.item.id) : undefined,
      text: evt.type === 'item.completed' ? String(evt.item?.text || evt.item?.summary || '') : undefined,
      input: evt.type === 'item.completed' ? evt.item : undefined,
      usage: evt.usage,
      raw: evt,
      engine: 'codex',
    });

    // 会话 id：codex 在 thread.started 里给出 thread_id（= rollout 文件 uuid）
    if (evt.type === 'thread.started' && typeof evt.thread_id === 'string' && evt.thread_id) {
      cb.onSessionId?.(evt.thread_id);
      return;
    }

    // 单个 item 完成：按类型分发（agent_message=最终消息，reasoning=思考，其余=过程/工具）
    if (evt.type === 'item.completed' && evt.item && typeof evt.item === 'object') {
      this._dispatchItem(evt.item, cb);
      return;
    }

    // 顶层错误 / 回合失败：归入过程视图（不致命的模型元信息告警等）
    if (evt.type === 'error' && evt.message) cb.onOutput(`[error] ${evt.message}`);
    else if (evt.type === 'turn.failed') {
      const reason = `codex 回合失败：${this._short(evt.error || evt.message || evt)}`;
      cb.onOutput(`[turn.failed] ${this._short(evt.error)}`);
      turn.settled(false, reason);
    }
    // 回合结束：不在这里 onDone。codex 进程在 turn.completed 之后还要 1~2 秒才退出/写完 rollout，
    // 提前收尾会让队列以为会话空闲并立刻起下一个 resume，撞上 codex 的 thread 写锁。
    // 这里只把「语义上已结束」告诉骨架：骨架等进程退出（正常路径），
    // 超过宽限期进程仍不退则按完成收尾并强杀（兜底路径，避免界面一直转圈）。
    if (evt.type === 'turn.completed') turn.settled(true);
  }

  private static _dispatchItem(item: any, cb: RunCallbacks): void {
    switch (item.type) {
      case 'agent_message':
        if (item.text) cb.onFinal(String(item.text));
        break;
      case 'reasoning':
        if (item.text || item.summary) cb.onThinking(String(item.text || item.summary));
        break;
      case 'command_execution':
        cb.onTool('command', this._short(item.command || item.aggregated_output || item));
        break;
      case 'file_change':
        cb.onTool('file_change', this._short(item.changes || item.path || item));
        break;
      case 'mcp_tool_call':
        cb.onTool(`${item.server || 'mcp'}.${item.tool || ''}`, this._short(item.arguments || item));
        break;
      case 'web_search':
        cb.onTool('web_search', this._short(item.query || ''));
        break;
      case 'todo_list':
        cb.onTool('todo', this._short(item.items || item));
        break;
      case 'error':
        cb.onOutput(`[error] ${this._short(item.message || item)}`);
        break;
      default:
        // 其它 item 类型：作为过程输出，避免信息丢失
        cb.onOutput(this._short(item));
    }
  }

  // codex item 类型 → 轨迹事件种类（reasoning=思考、agent_message=正文、其余动作类=工具调用）
  private static _traceKind(item: any): 'thinking' | 'text' | 'tool_use' | 'raw' {
    const t = item && item.type;
    if (t === 'reasoning') return 'thinking';
    if (t === 'agent_message') return 'text';
    if (['command_execution', 'file_change', 'mcp_tool_call', 'web_search', 'todo_list'].includes(t))
      return 'tool_use';
    return 'raw';
  }

  private static _short(v: unknown): string {
    try {
      const s = typeof v === 'string' ? v : JSON.stringify(v);
      return s.length > 400 ? s.slice(0, 400) + '…' : s;
    } catch {
      return String(v);
    }
  }
}
