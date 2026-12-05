// 解析 claude 可执行文件路径（业务无关）。
// 关键：Windows 上若用 shell:true 启动 claude.cmd，含换行/引号的参数（如 --append-system-prompt）
// 会被 cmd.exe 重新解析、命令行被截断 → 后续的 --resume 丢失 → claude 误新建会话（会话"分裂"）。
// 解法：把 claude.cmd 解析到它底层的 claude.exe 或 `node cli.js`，用 shell:false 直接 spawn，
// 参数走 argv 数组不经 shell，换行/引号都安全。绝不回退到 shell:true。
//
// 优先级（preferBundled 控制）：
//   preferBundled=false（默认）：优先电脑内置(系统 PATH)，找不到才用 out_end 内置便携版。
//   preferBundled=true：优先 out_end 内置便携版，缺失才回退系统。
import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { OutEnd } from './OutEnd';

export interface ResolvedBin {
  bin: string;          // 实际用于 spawn 的命令/路径（可能是 node）
  prefixArgs: string[]; // 前置到用户参数前（如 [cli.js]，当 bin=node 时）
  useShell: boolean;    // 恒为 false（保留字段以兼容调用方签名）
}

export class ClaudeBin {
  private static _cache: Record<string, ResolvedBin> = {};

  static resolve(configured: string, preferBundled = false): ResolvedBin {
    const key = `${preferBundled ? 'B' : 'S'}:${configured}`;
    const hit = this._cache[key];
    // 缓存的绝对路径失效（引擎被升级/删除）→ 重新解析，避免一直 spawn ENOENT
    if (hit && (!path.isAbsolute(hit.bin) || fs.existsSync(hit.bin)) && hit.prefixArgs.every(a => fs.existsSync(a))) return hit;
    const r = this._compute(configured, preferBundled);
    this._cache[key] = r;
    return r;
  }

  // 测试/更新后清缓存
  static clearCache(): void {
    this._cache = {};
  }

  private static _compute(configured: string, preferBundled: boolean): ResolvedBin {
    // 显式配置了 .exe 绝对路径 → 直接用（优先级最高）
    if (configured && /\.exe$/i.test(configured)) {
      if (!fs.existsSync(configured))
        throw new Error(`ClaudeBin: 配置的 CLAUDE_BIN 不存在: ${configured}`);
      return { bin: configured, prefixArgs: [], useShell: false };
    }

    const bundled = () => this._resolveBundled();
    const system = () => this._resolveSystem(configured);

    const salvage = () => this._resolveSalvage(configured);
    const order = preferBundled ? [bundled, system, salvage] : [system, bundled, salvage];
    for (const fn of order) {
      const r = fn();
      if (r) return r;
    }
    throw new Error(
      'ClaudeBin: 未找到 claude（系统 PATH 与 out_end 内置均无）。' +
        '请安装 claude，或运行 out_end 的 bootstrap 下载内置版，或用 CLAUDE_BIN 指定 claude.exe 绝对路径。',
    );
  }

  // 系统安装（PATH）
  private static _resolveSystem(configured: string): ResolvedBin | null {
    if (process.platform !== 'win32') {
      const bin = configured || 'claude';
      // 服务进程的 PATH 往往比登录 shell 窄（systemd/宝塔起的服务没走 /etc/profile.d），
      // 例如 codex 装在 /www/server/nodejs/vX/bin 就只在登录 PATH 里 → 这里再用登录 shell 兜底解析绝对路径。
      if (!path.isAbsolute(bin) && !this._existsOnPath(bin)) {
        const abs = this._loginShellWhich(bin);
        return abs ? { bin: abs, prefixArgs: [], useShell: false } : null;
      }
      // Unix 下 claude 是带 shebang 的脚本/软链；解析成绝对路径并确认软链目标真实存在
      const abs = this._which(bin);
      return abs ? { bin: abs, prefixArgs: [], useShell: false } : null;
    }
    const direct = this._whereExe('claude.exe');
    if (direct) return { bin: direct, prefixArgs: [], useShell: false };
    const fromCmd = this._resolveFromCmd(this._whereFirst('claude.cmd'));
    return fromCmd;
  }

  // 兜底：PATH 上的 claude 软链断了（npm 全局包的 bin/claude.exe 被自更新/中断安装删掉，
  // 但平台包里的原生二进制还在），或装在常见目录却不在服务 PATH 里 → 直接找真实可执行文件。
  private static _resolveSalvage(configured: string): ResolvedBin | null {
    if (process.platform === 'win32') return null;
    const name = configured && !path.isAbsolute(configured) ? configured : 'claude';
    const ok = (p: string) => { try { fs.accessSync(p, fs.constants.X_OK); return fs.statSync(p).isFile(); } catch { return false; } };
    const pkgDirs = new Set<string>();
    const dirs = [...String(process.env.PATH || '').split(':'), '/usr/local/bin', '/usr/bin'];
    for (const dir of dirs) {
      if (!dir) continue;
      const link = path.join(dir, name);
      try {
        if (!fs.lstatSync(link).isSymbolicLink()) continue;
        const target = path.resolve(dir, fs.readlinkSync(link));
        // 逐层跟随（可能是软链的软链），只要指向 @anthropic-ai/claude-code 就记下包目录
        let cur = target;
        for (let i = 0; i < 5; i++) {
          const m = /^(.*\/@anthropic-ai\/claude-code)(?:\/|$)/.exec(cur);
          if (m) { pkgDirs.add(m[1]); break; }
          try { cur = path.resolve(path.dirname(cur), fs.readlinkSync(cur)); } catch { break; }
        }
      } catch { /* 不存在 */ }
    }
    const plat = `${process.platform}-${process.arch}`;
    for (const pkg of pkgDirs) {
      for (const sub of [plat, `${plat}-musl`]) {
        const exe = path.join(pkg, 'node_modules', '@anthropic-ai', `claude-code-${sub}`, 'claude');
        if (ok(exe)) return { bin: exe, prefixArgs: [], useShell: false };
      }
      const cli = path.join(pkg, 'cli.js');
      if (fs.existsSync(cli)) return { bin: OutEnd.nodeExe() || process.execPath, prefixArgs: [cli], useShell: false };
    }
    const home = process.env.HOME || '';
    for (const p of [home && path.join(home, '.local/bin/claude'), home && path.join(home, '.claude/local/claude')]) {
      if (p && ok(p)) return { bin: p, prefixArgs: [], useShell: false };
    }
    return null;
  }

  // out_end 内置便携版
  private static _resolveBundled(): ResolvedBin | null {
    const cmd = OutEnd.claudeCmd();
    if (!cmd) return null;
    if (process.platform !== 'win32') {
      // Unix：out_end/tools/bin/claude 是脚本/软链，shell:false 直接执行
      return { bin: cmd, prefixArgs: [], useShell: false };
    }
    // Windows：从 .cmd 解析底层 cli.js 或 claude.exe
    return this._resolveFromCmd(cmd);
  }

  private static _which(bin: string): string | null {
    if (path.isAbsolute(bin)) return fs.existsSync(bin) ? bin : null;
    try {
      const out = execSync(`command -v ${bin}`, { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      const p = out.trim().split(/\r?\n/)[0] || '';
      return p && path.isAbsolute(p) && fs.existsSync(p) ? p : null;
    } catch {
      return null;
    }
  }

  private static _existsOnPath(bin: string): boolean {
    if (path.isAbsolute(bin)) return fs.existsSync(bin);
    try {
      execSync(`command -v ${bin}`, { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      return true;
    } catch {
      return false;
    }
  }

  // 用登录 shell（读 /etc/profile、profile.d）解析命令绝对路径，兜底服务进程 PATH 过窄的情况
  private static _loginShellWhich(bin: string): string | null {
    if (process.platform === 'win32') return null;
    try {
      const out = execSync(`bash -lc 'command -v ${bin}'`, {
        encoding: 'utf8',
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const p = out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).pop() || '';
      return p && path.isAbsolute(p) && fs.existsSync(p) ? p : null;
    } catch {
      return null;
    }
  }

  private static _whereFirst(name: string): string | null {
    try {
      const out = execSync(`where ${name}`, { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      const p = out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
      return p && fs.existsSync(p) ? p : null;
    } catch {
      return null;
    }
  }

  private static _whereExe(name: string): string | null {
    const p = this._whereFirst(name);
    return p;
  }

  // 从 .cmd 解析出底层 claude.exe 或 `node cli.js`。
  private static _resolveFromCmd(cmdPath: string | null): ResolvedBin | null {
    try {
      if (!cmdPath || !fs.existsSync(cmdPath)) return null;
      const content = fs.readFileSync(cmdPath, 'utf8');
      const dir = path.dirname(cmdPath);
      // 情况 A：.cmd 引用了 claude.exe
      const exeM = content.match(/"([^"]*claude\.exe)"/i);
      if (exeM) {
        const rel = exeM[1].replace(/^%[^%]*%/, '');
        const exe = path.win32.normalize(dir + path.win32.sep + rel);
        if (fs.existsSync(exe)) return { bin: exe, prefixArgs: [], useShell: false };
      }
      // 情况 B：.cmd 是 `node ...cli.js`（npm 安装的垫片）
      const jsM = content.match(/"([^"]*\.js)"/i);
      if (jsM) {
        const rel = jsM[1].replace(/^%[^%]*%/, '');
        const js = path.win32.normalize(dir + path.win32.sep + rel);
        if (fs.existsSync(js)) {
          const localNode = path.join(dir, 'node.exe');
          const node = fs.existsSync(localNode) ? localNode : OutEnd.nodeExe() || 'node';
          return { bin: node, prefixArgs: [js], useShell: false };
        }
      }
      return null;
    } catch {
      return null;
    }
  }
}
