import { OfficialAccounts } from '../helper/OfficialAccounts';
import { EngineConfig } from '../logic_realize/EngineConfig';
import { KimiProxy } from '../logic_realize/KimiProxy';
import { MultiEngine } from '../logic_realize/MultiEngine';
// Codex 执行器（调度骨架）：对单个任务调用本地 codex CLI（codex exec --json），流式解析事件。
// 与 ClaudeRunnerStruct 对称：只负责"运行一个任务并把事件吐出去"，不负责排队/调度。
import { ProcessSpawner, SpawnHandle } from '../helper/ProcessSpawner';
import { CodexBin } from '../helper/CodexBin';
import { RunAsUser } from '../helper/RunAsUser';
import { EngineAccess } from '../helper/EngineAccess';
import { RunDiag, RunDiagInput } from '../helper/RunDiag';
import { AppConfig } from '../config/AppConfig';
import { Logger } from '../helper/Logger';
import { Session } from '../models/Types';
import { RunCallbacks } from './ClaudeRunnerStruct';
import { Settings } from '../logic_realize/Settings';
import { Toolchain } from '../logic_realize/Toolchain';
import { RootManager } from '../logic_realize/RootManager';
import { ExternalEnv } from '../helper/ExternalEnv';

// 解析器 → 骨架的「回合已结束」上报口：codex 的 turn.completed / turn.failed 是语义上的收尾信号，
// 进程退出只是物理信号；后者可能被后台子孙进程拖住，不能作为唯一依据。
export interface CodexTurnWatch {
  settled: (ok: boolean, reason?: string) => void;
}

export class CodexRunnerStruct {
  // ── 调度骨架：execute ──
  static execute(
    session: Session,
    rootPath: string,
    prompt: string,
    cb: RunCallbacks,
  ): SpawnHandle {
    return MultiEngine.withSession(session, () => this._executeConfigured(session, rootPath, prompt, cb));
  }
  private static _executeConfigured(session: Session, rootPath: string, prompt: string, cb: RunCallbacks): SpawnHandle {
    if (!session || !session.id) throw new Error('execute: invalid session');
    if (!rootPath) throw new Error(`execute: invalid rootPath=${rootPath}`);
    // 切用户跑时先确认引擎进得去这个工作目录（首次检查后进程内缓存，几乎无开销）：
    // /root/projects/xxx 这类目录 root 建得出来、claudeuser 却进不去，不修的话整个会话所有
    // 文件操作都是 EACCES。
    EngineAccess.ensureDir(rootPath, Settings.runAsUser());
    if (!prompt || !prompt.trim()) throw new Error('execute: empty prompt');

    const cliArgs = this._buildArgs(session, rootPath);
    const resolved = CodexBin.resolve(AppConfig.CODEX_BIN, Toolchain.preferBundled('codex'));
    const useShell = resolved.useShell;
    // 同 ClaudeRunnerStruct：codex 的免确认模式在 root 下同样会被拒绝，默认切到 claudeuser
    const { bin, args } = RunAsUser.wrap(resolved.bin, [...resolved.prefixArgs, ...cliArgs], Settings.runAsUser());

    Logger.info('CodexRunner', 'execute start', {
      sessionId: session.id,
      bin,
      args,
      cwd: rootPath,
      resume: !!session.claudeSessionId,
      codexSessionId: session.claudeSessionId,
      promptLen: prompt.length,
      promptHead: prompt.slice(0, 120),
    });

    let stderrBuf = '';
    let sawOutput = false; // 是否收到过任何输出（用于判定「跑完了却一声不吭」）
    const startedAt = Date.now();
    // 诊断上下文：所有报错都带上它，用户一眼能看出跑的是哪个 codex、在哪跑的
    const diag = (extra: Partial<RunDiagInput>) =>
      RunDiag.format({ bin, args, cwd: rootPath, ...extra });

    // 收尾策略：
    //   正常路径 → 进程退出（onExit）后按退出码收尾；
    //   兜底路径 → 走到 turn.completed 后 ENGINE_TURN_GRACE_MS 仍未退出，
    //              说明进程被部署/构建时拉起的后台子孙进程拖住（他们的 stdout 继承自我们，
    //              'exit' 也可能永远等不到），此时按「回合已完成」收尾并强杀整棵进程树。
    // 两条路径共用 done 闸门，谁先到谁生效，后到的退出回调只记日志。
    let done = false;
    let turnResult: { ok: boolean; reason?: string } | null = null;
    let graceTimer: NodeJS.Timeout | null = null;
    let handle: SpawnHandle;

    const finish = (success: boolean, error?: string) => {
      if (done) return;
      done = true;
      if (graceTimer) clearTimeout(graceTimer);
      graceTimer = null;
      cb.onDone(success, error);
    };

    // 强杀后略等进程真正消失再通知队列，避免下一个 resume 撞上 codex 的 thread 写锁
    const forceFinish = (success: boolean, error?: string) => {
      if (done) return;
      done = true;
      if (graceTimer) clearTimeout(graceTimer);
      graceTimer = null;
      Logger.warn('CodexRunner', 'turn settled but process still alive, force finish', {
        sessionId: session.id,
        elapsedMs: Date.now() - startedAt,
      });
      try {
        handle.kill(true);
      } catch {
        /* 进程可能已退出 */
      }
      setTimeout(() => cb.onDone(success, error), 300);
    };

    const turn: CodexTurnWatch = {
      settled: (ok, reason) => {
        if (done) return;
        turnResult = { ok, reason };
        if (graceTimer) return;
        Logger.info('CodexRunner', 'turn settled, waiting for process exit', {
          sessionId: session.id,
          ok,
          elapsedMs: Date.now() - startedAt,
        });
        graceTimer = setTimeout(() => {
          graceTimer = null;
          forceFinish(ok, reason);
        }, AppConfig.ENGINE_TURN_GRACE_MS);
      },
    };

    // prompt 通过 stdin 传入（args 里用 '-' 占位），避免命令行参数被 shell 截断
    handle = ProcessSpawner.run(
      bin,
      args,
      rootPath,
      {
        onLine: (line) => {
          sawOutput = true;
          this._parseLine(line, cb, turn);
        },
        onStderr: (chunk) => {
          sawOutput = true;
          stderrBuf += chunk;
          Logger.warn('CodexRunner', 'stderr', { sessionId: session.id, chunk });
          cb.onOutput(`[stderr] ${chunk}`);
        },
        // 启动后长时间零输出：进程还活着，但界面上什么都没有 → 主动把现场信息推给用户
        onStartupSilence: (elapsedMs) => {
          Logger.warn('CodexRunner', 'no output since start', {
            sessionId: session.id,
            bin,
            cwd: rootPath,
            elapsedMs,
          });
          cb.onNotice?.(
            'warn',
            `codex 已启动 ${Math.round(elapsedMs / 1000)} 秒，但没有任何输出。\n` +
              diag({ elapsedMs, hint: AppConfig.ENGINE_SILENT_HINT }),
          );
        },
        onExit: (code) => {
          const stderr = stderrBuf.trim();
          const elapsedMs = Date.now() - startedAt;
          // 退出码 0 却全程零输出 = 静默失败，绝不能当成功（否则界面上什么都不显示）
          if (code === 0 && !sawOutput) {
            Logger.error('CodexRunner', 'exit 0 without any output', {
              sessionId: session.id,
              bin,
              cwd: rootPath,
            });
            finish(
              false,
              `codex 退出码 0，但全程没有任何输出。\n` +
                diag({ exitCode: code, elapsedMs, hint: AppConfig.ENGINE_SILENT_HINT }),
            );
            return;
          }
          if (code === 0 && turnResult?.ok !== false) {
            Logger.info('CodexRunner', 'execute done', { sessionId: session.id, code });
            finish(true);
            return;
          }
          Logger.error('CodexRunner', 'execute failed', {
            sessionId: session.id,
            code,
            cwd: rootPath,
            reason: turnResult?.reason || '',
            stderr: stderr.slice(0, 2000),
          });
          finish(
            false,
            `${turnResult?.reason || 'codex 执行失败。'}\n` +
              diag({ exitCode: code, elapsedMs, stderr, hint: stderr || turnResult?.reason ? '' : AppConfig.ENGINE_SILENT_HINT }),
          );
        },
        onError: (err) => {
          Logger.error('CodexRunner', 'spawn error', {
            sessionId: session.id,
            bin,
            cwd: rootPath,
            message: err.message,
          });
          finish(
            false,
            `${RunDiag.explain(err, bin)}\n工作目录：${rootPath}\n${AppConfig.ENGINE_SILENT_HINT}`,
          );
        },
      },
      prompt,
      useShell,
      AppConfig.ENGINE_SILENCE_WARN_MS,
      { ...(EngineConfig.get().codex.provider === 'official' ? OfficialAccounts.env('codex') : {}),
        ...ExternalEnv.build(RootManager.ensureExternalApi(session.rootId), session.id),
        ...((session.multiGroup || EngineConfig.hasOverride('codex')) && EngineConfig.get().codex.provider !== 'official' ? { CLOOTEE_DIVIDE_KEY: KimiProxy.registerEngine(EngineConfig.get().codex) } : {}) },
    );
    return handle;
  }

  // 组装 codex 参数：已有会话 id 且其 rollout 存在 → resume 续接；否则首跑（codex 生成新 id 并经 --json 回报）
  // 计费元信息：本轮实际用的模型 + 登录方式（chatgpt=订阅 / apikey=按量），写进 task_start 供 ApiCost 计价
  static billingMeta(): { model: string; codexAuth: string } {
    return this._billingMeta();
  }

  protected static _billingMeta(): { model: string; codexAuth: string } {
    throw new Error('CodexRunner._billingMeta: not implemented');
  }

  protected static _buildArgs(_session: Session, _rootPath: string): string[] {
    throw new Error('Not implemented');
  }

  // 解析一行 codex --json 事件，分发到对应回调；
  // 顶层回合结束（turn.completed / turn.failed）通过 turn.settled 上报，驱动兜底收尾
  protected static _parseLine(_line: string, _cb: RunCallbacks, _turn: CodexTurnWatch): void {
    throw new Error('Not implemented');
  }
}
