import { randomUUID } from 'crypto';
import { homedir } from 'os';
import type { IPty } from '@lydell/node-pty';
import { AntigravityBin } from '../helper/AntigravityBin';
import { RunAsUser } from '../helper/RunAsUser';
import { AntigravityProfile, accountEnv } from './AntigravityProfile';
import { Settings } from './Settings';

type Flow = {
  id: string;
  terminal: IPty;
  phase: 'starting' | 'authorize' | 'checking';
  url: string;
  deadline?: NodeJS.Timeout;
  poll?: NodeJS.Timeout;
};

// agy emits OSC 8 hyperlinks as well as visible text. Require a complete link,
// even if terminal output is split across several PTY events.
export function googleAuthUrl(output: string): string {
  for (const match of output.matchAll(/https:\/\/accounts\.google\.com\/[^\s\x00-\x1f<>"']+(?=[\s\x07\x1b])/g)) {
    const url = new URL(match[0]);
    const q = url.searchParams;
    if (/^\/o\/oauth2\/(?:v2\/)?auth$/.test(url.pathname) &&
        q.get('response_type') === 'code' && q.has('state') && q.has('client_id') &&
        q.get('code_challenge_method') === 'S256' && q.has('code_challenge') &&
        q.get('redirect_uri') === 'https://antigravity.google/oauth-callback') return url.href;
  }
  return '';
}

export class AntigravityLogin {
  private static flow?: Flow;

  static async status() {
    if (!AntigravityBin.find(Settings.effectiveHomeDir())) return { phase: 'missing' };
    try {
      await AntigravityProfile.models({ provider: 'official', apiKey: '' });
      return { phase: 'signedIn' };
    } catch (err) {
      const signedOut = /sign in|not signed|unauthenticated|login required/i.test(String(err));
      return { phase: signedOut ? 'signedOut' : 'unknown' };
    }
  }

  static session(id: string) {
    const f = this.flow;
    if (!f || f.id !== id) return { phase: 'ended' };
    return { id: f.id, phase: f.phase, url: f.url };
  }

  static cancel(id: string) {
    const f = this.flow;
    if (f && f.id === id) {
      this.flow = undefined;
      clearTimeout(f.deadline);
      clearTimeout(f.poll);
      try { f.terminal.kill(); } catch { /* already exited */ }
    }
    return { phase: 'ended' };
  }

  static submit(id: string, raw: unknown) {
    const f = this.flow;
    if (!f || id !== f.id || f.phase !== 'authorize') return { phase: 'ended' };
    const code = typeof raw === 'string' ? raw.trim() : '';
    // Never forward terminal controls, shell input, a URL or a slash command.
    if (!/^(?:4\/)?[a-zA-Z0-9._~-]{16,512}$/.test(code)) return { phase: 'invalid' };
    f.phase = 'checking';
    f.url = '';
    f.terminal.write(code + '\r');
    return this.session(id);
  }

  static start() {
    if (this.flow) return { phase: 'busy' };
    const home = Settings.effectiveHomeDir() || homedir();
    const bin = AntigravityBin.find(home);
    if (!bin) return { phase: 'missing' };
    const cmd = RunAsUser.wrap(bin, [], Settings.runAsUser());
    const env: NodeJS.ProcessEnv = { ...process.env, TERM: 'xterm-256color', NO_COLOR: '1' };
    for (const key of Object.keys(accountEnv)) delete env[key];
    let terminal: IPty;
    try {
      // Load only when needed so a missing platform binding cannot prevent boot.
      terminal = require('@lydell/node-pty').spawn(cmd.bin, cmd.args, {
        cwd: home, env, name: 'xterm-256color', cols: 1024, rows: 40,
      });
    } catch { return { phase: 'failed' }; }
    const f: Flow = { terminal, id: randomUUID(), phase: 'starting', url: '' };
    this.flow = f;
    const stop = () => this.cancel(f.id);
    const check = async () => {
      if (this.flow !== f) return;
      const result = await this.status();
      if (this.flow !== f) return;
      if (result.phase === 'signedIn') stop();
      else f.poll = setTimeout(check, 4000);
    };
    f.deadline = setTimeout(stop, 45000);
    let screen = '', selected = false;
    terminal.onExit(stop);
    terminal.onData(chunk => {
      if (this.flow !== f || f.phase !== 'starting') return;
      screen = (screen + chunk).slice(-32768);
      const text = screen.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '');
      if (!selected && /(?:>|❯)\s*1\.\s*(?:Continue with Google|Google OAuth)/i.test(text)) {
        selected = true;
        terminal.write('\r');
      }
      const url = googleAuthUrl(screen);
      if (!url || !/authorization code/i.test(text)) return;
      screen = '';
      f.url = url;
      f.phase = 'authorize';
      clearTimeout(f.deadline);
      f.deadline = setTimeout(stop, 5 * 60000);
      f.poll = setTimeout(check, 4000);
    });
    return this.session(f.id);
  }
}
