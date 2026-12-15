// 全局设置（调度骨架）：默认引擎 / 是否允许局域网访问 / 是否优先使用内置(out_end)引擎。
// 持久化到 data/settings.json。
import { AppConfig } from '../config/AppConfig';
import { MultiEngineSettings } from '../helper/MultiEngineSettings';
import { MultiEngineEntry, SessionEngine as Engine } from '../models/Types';
import { OutEnd } from '../helper/OutEnd';
import { NetHelper } from '../helper/NetHelper';
import { PackageInfo } from '../helper/PackageInfo';
import { RunAsUser } from '../helper/RunAsUser';
import { EngineStatus } from '../logic_realize/EngineStatus';
import { PromptCache, PromptCacheMode } from '../helper/PromptCache';
import { CostPolicy, CostPolicySettings } from '../helper/CostPolicy';
import { SignatureCache } from '../helper/SignatureCache';
import { Paths } from '../paths';

// 快捷按钮：一个组内互斥（单选，可取消），组与组之间互不影响（可各选一个）
export interface QuickTag {
  label: string;   // 按钮显示文字；选中后发送时始终原样以 `[label]` 前缀插入正文最前面
  prompt?: string; // 该按钮的含义说明：不影响发送内容，而是写入项目 CLAUDE.md/AGENTS.md，帮助 AI 理解 [label] 前缀
}
export interface QuickGroup {
  name: string;    // 组名（界面提示用）
  prompt?: string; // 组提示词（可选）：该组任一按钮被选中时一并附加
  tags: QuickTag[];
}

// 每个工具各自的来源偏好：auto=本机优先 / system=只认本机 / bundled=内置优先
// 键为 ToolchainStruct 的 ToolId（node/git/claude/codex），缺省即 auto
export type ToolPrefMap = Record<string, 'auto' | 'system' | 'bundled'>;

// 自动压缩上下文（对应 claude CLI 的 `--autocompact <auto|tokens>`）。
// 对话逼近上下文上限时，引擎会把前面的内容压成摘要再继续，避免"聊着聊着就报超长"。
//   auto   = 不传该参数，跟随引擎自身默认（第三方服务商可能另有 CLAUDE_CODE_AUTO_COMPACT_WINDOW）
//   custom = 显式指定压缩窗口，取值必须在 100k–1M 之间（CLI 自己的硬性限制）
export type AutoCompactMode = 'auto' | 'custom';
export interface AutoCompactSetting {
  mode: AutoCompactMode;
  tokens: number; // custom 时生效
}
export const AUTO_COMPACT_MIN = 100000;
export const AUTO_COMPACT_MAX = 1000000;
// 自定义窗口的出厂默认值：CLI 允许的最大值，压缩频率最低。
// 旧配置里已经落盘的 200000 不会被改写（用户显式存过就尊重），只影响「没填过」的情况。
export const AUTO_COMPACT_DEFAULT_TOKENS = 1000000;

// 同时运行中的任务数量上限：超过后新任务自动排队，任务结束时按顺序补位。
// 一台机器同时跑太多构建/测试会把 CPU、内存、磁盘压满（8G 机器实测 load 冲到 288），
// 连网页都打不开，所以默认给 10，并允许用户在设置里按机器性能调整。
export const MAX_CONCURRENT_MIN = 1;
export const MAX_CONCURRENT_MAX = 20;
export const MAX_CONCURRENT_DEFAULT = 10;

export interface UiDefaults { theme?: string; listMode?: 'single' | 'favorites' | 'all' }

export interface AppSettings {
  multiEngine: { enabled: boolean; engines: MultiEngineEntry[] };
  costOptimization: CostPolicySettings;
  claudePromptCache: PromptCacheMode;
  askClaudePromptCache: boolean;
  defaultEngine: Engine;
  allowLan: boolean;      // false=仅 localhost；true=允许局域网(0.0.0.0)访问（立即生效）
  preferBundled: boolean; // 旧字段：true=优先内置。新代码请用 toolPrefs，这里仅作迁移来源
  // 运行环境面板的选择：哪个工具用本机、哪个用内置
  toolPrefs: ToolPrefMap;
  // 预设系统提示词：非空时，每次发消息前自动确保写入当前项目根目录的 CLAUDE.md / AGENTS.md
  systemPrompt: string;
  // 快捷前缀标签分组（用户可在设置里自定义；空数组=不显示标签行）
  quickGroups: QuickGroup[];
  // 对话正文、输入框与快捷标签的字号倍数（1 / 1.25 / 1.5 / 2），按账号保存在服务端
  fontScale: number;
  // 界面默认值（如多用户环境给子账号的默认主题/会话列表模式）：前端仅在浏览器里还没有该项时采用
  uiDefaults: UiDefaults;
  // 模板集合路径：设置后，该目录下每个直接子文件夹都作为一个自定义项目模板，
  // 新建/选择根目录且缺少 CLAUDE.md/AGENTS.md 时可选用，选中即把子文件夹内容复制覆盖到项目里。空=未设置。
  templateCollectionPath: string;
  // 自动压缩上下文（仅 Claude Code 有对应 CLI 开关；Codex 由其自身机制处理）
  autoCompact: AutoCompactSetting;
  // 同时运行中的任务数量（全局）。超过后新任务排队，等前面的任务结束再依次开始。
  maxConcurrentTasks: number;
  // 新手引导是否已完成（旧字段，保留兼容；判定是否强制引导请用 setupDone）
  onboarded: boolean;
  // 初始设置是否已完成（语言/主题/引擎/服务商/模型都选好了）。
  // false=新用户：必须先走完引导才能设定密码进入，不允许跳过。
  setupDone: boolean;
  platform?: string;     // 服务器运行平台（win32/linux/darwin）
  outEndReady?: boolean;  // out_end 目录是否已就绪（前端提示是否需 bootstrap）
  port?: number;          // 服务端口（前端展示局域网访问教程用）
  lanUrls?: string[];     // 本机局域网访问地址 http://<ip>:<port>（供前端「允许局域网访问」教程展示+复制）
  version?: string;       // 当前跑的软件版本（backend/package.json 的 version 字段），顶部版本徽章据此显示
  // 以哪个系统用户身份运行 claude/codex（仅 Linux/macOS 生效）。
  // 背景：claude/codex 的免确认模式明确拒绝在 root 下执行；本工具常被安装在以 root 起服务的服务器上。
  // 默认值不落盘、每次读取时动态判断：Linux/macOS 下用 root 起的服务 → 默认启用且用户名 claudeuser；
  // 其余情况（本来就是普通用户、或 Windows）→ 默认关闭。用户可在设置里覆盖，覆盖后按落盘值为准。
  runAsUserEnabled: boolean;
  runAsUserName: string;
  // 只读输出：两个引擎各自装没装（前端据此在「默认引擎」处提示）
  engineAvail?: Record<Engine, boolean>;
  // 只读输出：true = 落盘/出厂的默认引擎那个没装，实际已自动改用另一个可用引擎
  defaultEngineFallback?: boolean;
  savedDefaultEngine?: Engine; // 用户实际保存的默认引擎（未做可用性回退）
}

// 未落盘过 runAsUser* 时的动态默认值：Linux/macOS 下用 root 起的服务 → 默认启用、默认用户 claudeuser；
// 其余情况（Windows，或本来就是普通用户在跑）→ 默认关闭。
const DEFAULT_RUN_AS_USER_NAME = 'claudeuser';
// 引擎可用性由 EngineStatus 自己做进程级缓存（只在首次/装完引擎后真探测），
// 所以 SettingsStruct.get() 再频繁也不会反复起子进程。
function engineAvail(): Record<Engine, boolean> {
  try {
    const st = EngineStatus.get();
    return { claude: !!st.claude.ready, codex: !!st.codex.ready, antigravity: !!st.antigravity.ready };
  } catch {
    // 探测失败就当都可用，避免把用户锁死在错误的引擎上
    return { claude: true, codex: true, antigravity: false };
  }
}

function isRoot(): boolean {
  return process.platform !== 'win32' && typeof process.getuid === 'function' && process.getuid() === 0;
}

export class SettingsStruct {
  // 生效家目录缓存（见 effectiveHomeDir）
  private static _effectiveHomeDirCache = new SignatureCache<string>(4);

  static get(): AppSettings {
    const raw = this._read();
    const wanted: Engine =
      raw && (raw.defaultEngine === 'antigravity' || raw.defaultEngine === 'codex' || raw.defaultEngine === 'claude')
        ? raw.defaultEngine
        : AppConfig.DEFAULT_ENGINE;
    // 只装了其中一个引擎时，默认引擎自动落到那个装了的上面：
    // 用户只装 codex 的话，新建会话默认就该是 codex，而不是一个根本跑不起来的 claude。
    const avail = engineAvail();
    const other = (['claude', 'codex', 'antigravity'] as const).find(engine => avail[engine]) || wanted;
    const fallback = !avail[wanted] && avail[other];
    const eng: Engine = fallback ? other : wanted;
    const { enabled: runAsUserEnabled, user: runAsUserName } = this._runAsUser(raw);
    return {
      multiEngine: raw?.multiEngine || { enabled: false, engines: [] },
      claudePromptCache: PromptCache.valid(raw?.claudePromptCache) ? raw!.claudePromptCache : '1h',
      costOptimization: CostPolicy.sanitize(raw?.costOptimization),
      askClaudePromptCache: !!raw?.askClaudePromptCache,
      defaultEngine: eng,
      allowLan: !!(raw && raw.allowLan),
      preferBundled: !!(raw && raw.preferBundled),
      toolPrefs: this._sanitizeToolPrefs(raw && raw.toolPrefs, !!(raw && raw.preferBundled)),
      onboarded: !!(raw && raw.onboarded),
      setupDone: !!(raw && raw.setupDone),
      systemPrompt: raw && typeof raw.systemPrompt === 'string' ? raw.systemPrompt : '',
      quickGroups: raw && Array.isArray(raw.quickGroups)
        ? this._sanitizeQuickGroups(raw.quickGroups)
        : this.defaultQuickGroups(),
      fontScale: this._sanitizeFontScale(raw && raw.fontScale),
      uiDefaults: this._sanitizeUiDefaults(raw && raw.uiDefaults),
      templateCollectionPath:
        raw && typeof raw.templateCollectionPath === 'string' ? raw.templateCollectionPath : '',
      autoCompact: this._sanitizeAutoCompact(raw && raw.autoCompact),
      maxConcurrentTasks: this._sanitizeMaxConcurrent(raw && raw.maxConcurrentTasks),
      platform: process.platform,
      outEndReady: OutEnd.exists(),
      port: AppConfig.PORT,
      lanUrls: NetHelper.lanUrls(AppConfig.PORT),
      version: PackageInfo.version(),
      runAsUserEnabled,
      runAsUserName,
      engineAvail: avail,
      defaultEngineFallback: fallback,
      savedDefaultEngine: wanted,
    };
  }

  // 供 Runner/Login 取值：始终返回合法配置（enabled 已按「是否显式设置过」与 root 判断计算好）
  static runAsUser(): { enabled: boolean; user: string } {
    return this._runAsUser(this._read());
  }

  private static _runAsUser(raw: AppSettings | null): { enabled: boolean; user: string } {
    const hasRunAsUserEnabled = !!raw && typeof raw.runAsUserEnabled === 'boolean';
    const runAsUserEnabled = hasRunAsUserEnabled ? !!raw!.runAsUserEnabled : isRoot();
    const runAsUserName =
      raw && typeof raw.runAsUserName === 'string' && raw.runAsUserName.trim()
        ? raw.runAsUserName.trim()
        : DEFAULT_RUN_AS_USER_NAME;
    return { enabled: runAsUserEnabled, user: runAsUserName };
  }

  // claude/codex 子进程实际落地的家目录：仅当 runAsUser 真会切换身份（root + 已启用）时才不同于
  // 当前进程自己的 home——此时找会话 jsonl / claude 自身 settings.json 等必须去这个目录，否则永远读到空。
  // 未触发切换时返回 undefined，调用方按 os.homedir() 原样处理即可。
  //
  // 按 settings.json 的签名缓存：这个值在「列会话 / 解析正文」的热路径上被每个会话取用好几次，
  // 而每次计算只需读取运行身份配置，避免在引擎探测时递归加载全部设置。
  // 用户改了运行身份 → 设置文件签名变 → 自动重算；设置文件读不到时不缓存。
  static effectiveHomeDir(): string | undefined {
    const sig = SignatureCache.fileSignature(Paths.SETTINGS_FILE);
    if (!sig) return this._resolveHomeDir();
    // 缓存空串代表「undefined」——undefined 会被缓存层当成未命中，那样在 Windows 上等于没缓存
    return this._effectiveHomeDirCache.memo('effectiveHomeDir', sig, () => this._resolveHomeDir() || '') || undefined;
  }

  private static _resolveHomeDir(): string | undefined {
    const cfg = this.runAsUser();
    return RunAsUser.isActive(cfg) ? RunAsUser.homeDirFor(cfg.user) : undefined;
  }

  static setDefaultEngine(engine: Engine): AppSettings {
    if (engine !== 'claude' && engine !== 'codex' && engine !== 'antigravity')
      throw new Error(`setDefaultEngine: invalid engine=${engine}`);
    return this._patch({ defaultEngine: engine });
  }

  // 出厂分组：默认新用户不预置任何快捷标签分组（用户可自行在设置里添加）
  static defaultQuickGroups(): QuickGroup[] {
    return [];
  }

  // 批量更新（前端设置面板）；只接受已知字段
  static update(patch: Omit<Partial<AppSettings>, 'multiEngine'> & { multiEngine?: Partial<AppSettings['multiEngine']> }): AppSettings {
    const next: Partial<AppSettings> = {};
    if (patch.multiEngine !== undefined) {
      const incoming = patch.multiEngine;
      if (!incoming || typeof incoming !== 'object') throw new Error('Invalid multi-engine settings');
      const current = this.get().multiEngine;
      if (incoming.engines === undefined) {
        if (typeof incoming.enabled !== 'boolean') throw new Error('Invalid multi-engine toggle');
        // The switch is independent of configuration drafts, including first-time setup.
        next.multiEngine = { enabled: incoming.enabled, engines: current.engines };
      } else {
        next.multiEngine = MultiEngineSettings.validate({ enabled: incoming.enabled ?? current.enabled, engines: incoming.engines });
      }
    }
    if (patch.costOptimization !== undefined) next.costOptimization = CostPolicy.sanitize(patch.costOptimization);
    if (patch.claudePromptCache !== undefined) {
      if (!PromptCache.valid(patch.claudePromptCache)) throw new Error('Invalid Claude prompt cache mode');
      next.claudePromptCache = patch.claudePromptCache;
    }
    if (typeof patch.askClaudePromptCache === 'boolean') next.askClaudePromptCache = patch.askClaudePromptCache;
    if (patch.defaultEngine === 'claude' || patch.defaultEngine === 'codex' || patch.defaultEngine === 'antigravity')
      next.defaultEngine = patch.defaultEngine;
    if (typeof patch.allowLan === 'boolean') next.allowLan = patch.allowLan;
    if (typeof patch.preferBundled === 'boolean') next.preferBundled = patch.preferBundled;
    if (patch.toolPrefs && typeof patch.toolPrefs === 'object')
      next.toolPrefs = this._sanitizeToolPrefs(patch.toolPrefs, false);
    if (typeof patch.onboarded === 'boolean') next.onboarded = patch.onboarded;
    if (typeof patch.setupDone === 'boolean') next.setupDone = patch.setupDone;
    if (typeof patch.systemPrompt === 'string') next.systemPrompt = patch.systemPrompt;
    if (Array.isArray(patch.quickGroups)) next.quickGroups = this._sanitizeQuickGroups(patch.quickGroups);
    if (patch.fontScale !== undefined) next.fontScale = this._sanitizeFontScale(patch.fontScale);
    if (patch.uiDefaults !== undefined) next.uiDefaults = this._sanitizeUiDefaults(patch.uiDefaults);
    if (typeof patch.templateCollectionPath === 'string')
      next.templateCollectionPath = patch.templateCollectionPath.trim();
    if (patch.autoCompact) next.autoCompact = this._sanitizeAutoCompact(patch.autoCompact);
    if (patch.maxConcurrentTasks !== undefined) next.maxConcurrentTasks = this._sanitizeMaxConcurrent(patch.maxConcurrentTasks);
    if (next.multiEngine?.enabled) next.maxConcurrentTasks = Math.max(next.maxConcurrentTasks ?? this.get().maxConcurrentTasks, next.multiEngine.engines.filter(e => e.enabled !== false).length);
    if (typeof patch.runAsUserEnabled === 'boolean') next.runAsUserEnabled = patch.runAsUserEnabled;
    if (typeof patch.runAsUserName === 'string') {
      const name = patch.runAsUserName.trim();
      if (!name) throw new Error('update: runAsUserName 不能为空');
      next.runAsUserName = name;
    }
    return this._patch(next);
  }

  static readonly FONT_SCALES = [1, 1.25, 1.5, 2];
  protected static _sanitizeUiDefaults(v: unknown): UiDefaults {
    const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
    const out: UiDefaults = {};
    if (typeof o.theme === 'string' && /^[a-z-]{1,20}$/.test(o.theme)) out.theme = o.theme;
    if (o.listMode === 'single' || o.listMode === 'favorites' || o.listMode === 'all') out.listMode = o.listMode;
    return out;
  }
  protected static _sanitizeFontScale(v: unknown): number {
    const n = Number(v);
    return this.FONT_SCALES.includes(n) ? n : 1;
  }

  private static _patch(patch: Partial<AppSettings>): AppSettings {
    const cur = this.get();
    // 落盘时保留用户原本选的引擎：get() 返回的可能是「那个没装、临时换成另一个」的结果，
    // 不能把这种临时回退写成用户的正式选择
    const raw = this._read();
    const savedEngine: Engine =
      raw && (raw.defaultEngine === 'claude' || raw.defaultEngine === 'codex' || raw.defaultEngine === 'antigravity')
        ? raw.defaultEngine
        : cur.defaultEngine;
    const merged: AppSettings = {
      multiEngine: patch.multiEngine ?? cur.multiEngine,
      claudePromptCache: patch.claudePromptCache ?? cur.claudePromptCache,
      costOptimization: patch.costOptimization ?? cur.costOptimization,
      askClaudePromptCache: patch.askClaudePromptCache ?? cur.askClaudePromptCache,
      defaultEngine: patch.defaultEngine ?? savedEngine,
      allowLan: patch.allowLan ?? cur.allowLan,
      preferBundled: patch.preferBundled ?? cur.preferBundled,
      toolPrefs: patch.toolPrefs ?? cur.toolPrefs,
      onboarded: patch.onboarded ?? cur.onboarded,
      setupDone: patch.setupDone ?? cur.setupDone,
      systemPrompt: patch.systemPrompt ?? cur.systemPrompt,
      quickGroups: patch.quickGroups ?? cur.quickGroups,
      fontScale: patch.fontScale ?? cur.fontScale,
      uiDefaults: patch.uiDefaults ?? cur.uiDefaults,
      templateCollectionPath: patch.templateCollectionPath ?? cur.templateCollectionPath,
      autoCompact: patch.autoCompact ?? cur.autoCompact,
      maxConcurrentTasks: patch.maxConcurrentTasks ?? cur.maxConcurrentTasks,
      runAsUserEnabled: patch.runAsUserEnabled ?? cur.runAsUserEnabled,
      runAsUserName: patch.runAsUserName ?? cur.runAsUserName,
    };
    this._write(merged);
    return this.get();
  }

  // 自动压缩要不要显式传给 claude CLI：custom 才传，返回 `--autocompact` 的取值；
  // auto（默认）返回 ''＝一个参数都不传，完全跟随引擎/服务商自己的设定。
  static autoCompactArg(): string {
    const ac = this.get().autoCompact;
    return ac.mode === 'custom' ? String(ac.tokens) : '';
  }

  // ── IO 钩子（realize 实现）──
  protected static _read(): AppSettings | null {
    throw new Error('Not implemented');
  }
  protected static _write(_s: AppSettings): void {
    throw new Error('Not implemented');
  }
  // 清洗用户自定义分组（去空标签/空组、去重、长度上限）
  protected static _sanitizeQuickGroups(_raw: unknown): QuickGroup[] {
    throw new Error('Not implemented');
  }
  // 清洗工具来源偏好：只保留已知工具与合法取值；
  // _legacyPreferBundled 为旧字段 preferBundled 的迁移来源（未显式设置过的工具取它）
  protected static _sanitizeToolPrefs(_raw: unknown, _legacyPreferBundled: boolean): ToolPrefMap {
    throw new Error('Not implemented');
  }
  // 清洗自动压缩设置：模式只认 auto/custom，窗口夹到 100k–1M（CLI 只接受这个区间）
  protected static _sanitizeAutoCompact(_raw: unknown): AutoCompactSetting {
    throw new Error('Not implemented');
  }
  // 清洗「同时运行中的任务数量」：正整数，夹到 1–20，缺省 10
  protected static _sanitizeMaxConcurrent(_raw: unknown): number {
    throw new Error('Not implemented');
  }
}
