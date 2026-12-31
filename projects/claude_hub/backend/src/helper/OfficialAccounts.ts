import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { Settings } from '../logic_realize/Settings';
import { ClaudeStoreHelper } from './ClaudeStoreHelper';
import { CodexStoreHelper } from './CodexStoreHelper';

type Engine = 'claude' | 'codex';
type Account = { id: string; label: string };
type State = { active: string; accounts: Account[] };

// Linux file-based CLI logins. Never copy or swap live tokens. Each spawned
// process keeps its own home, including during refresh after a switch.
export class OfficialAccounts {
  private static base(engine: Engine) {
    const home = Settings.effectiveHomeDir();
    return engine === 'claude' ? ClaudeStoreHelper.configDir(home) : CodexStoreHelper.codexHome(home);
  }

  private static root(engine: Engine) {
    return path.join(this.base(engine), '.clootee-accounts');
  }

  static list(engine: Engine): State | undefined {
    if (process.platform !== 'linux' || Settings.effectiveHomeDir()) return;
    const file = path.join(this.root(engine), 'index.json');
    if (!fs.existsSync(file)) return { active: 'default', accounts: [{ id: 'default', label: '' }] };
    const state: State = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!state.accounts.every(a => a.id === 'default' || /^[a-f0-9-]{36}$/.test(a.id))
      || !state.accounts.some(a => a.id === state.active)) throw Error('Invalid account index');
    return state;
  }

  static dir(engine: Engine) {
    const id = this.list(engine)?.active;
    return !id || id === 'default' ? this.base(engine) : path.join(this.root(engine), id);
  }

  private static save(engine: Engine, state: State) {
    const file = path.join(this.root(engine), 'index.json');
    const tmp = file + '.' + randomUUID();
    fs.writeFileSync(tmp, JSON.stringify(state), { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, file);
    return state;
  }

  static switchTo(engine: Engine, id: string) {
    const state = this.list(engine);
    if (!state?.accounts.some(a => a.id === id)) throw Error('Unknown account');
    if (id === state.active) return state;
    if (id !== 'default' && !fs.existsSync(path.join(this.root(engine), id))) throw Error('Account directory missing');
    return this.save(engine, { ...state, active: id });
  }

  static env(engine: Engine, dir = this.dir(engine)): NodeJS.ProcessEnv {
    const base = this.base(engine);
    if (dir === base) return {};
    if (!fs.existsSync(dir)) throw Error('Account directory missing');
    return engine === 'claude'
      ? { CLAUDE_CONFIG_DIR: dir, CLAUDE_CODE_OAUTH_TOKEN: undefined, ANTHROPIC_API_KEY: undefined, ANTHROPIC_AUTH_TOKEN: undefined }
      : { CODEX_HOME: dir, CODEX_SQLITE_HOME: process.env.CODEX_SQLITE_HOME || base, OPENAI_API_KEY: undefined, CODEX_API_KEY: undefined };
  }

  static prepare(engine: Engine, label: string) {
    const state = this.list(engine);
    if (!state || typeof label !== 'string' || !label.trim() || label.length > 48) throw Error('Invalid account name');
    label = label.trim();
    if (state.accounts.some(a => a.label === label)) throw Error('账号名称已存在 / Name already used');
    const id = randomUUID();
    const base = this.base(engine);
    const dir = path.join(this.root(engine), id);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    // Share project history and CLI configuration, never the credential files.
    const names = engine === 'claude'
      ? ['projects', 'settings.json', 'CLAUDE.md', 'skills', 'commands', 'agents', 'plugins', 'file-history']
      : ['sessions', 'archived_sessions', 'thread-writer-locks', 'config.toml', 'AGENTS.md', 'skills', 'rules', 'plugins'];
    for (const name of names) {
      const source = path.join(base, name);
      if (['projects','sessions','thread-writer-locks'].includes(name)) fs.mkdirSync(source, { recursive: true, mode: 0o700 });
      if (fs.existsSync(source)) fs.symlinkSync(source, path.join(dir, name));
    }
    if (engine === 'claude') {
      const config = process.env.CLAUDE_CONFIG_DIR ? path.join(base, '.claude.json') : base + '.json';
      if (fs.existsSync(config)) {
        const { mcpServers } = JSON.parse(fs.readFileSync(config, 'utf8'));
        fs.writeFileSync(path.join(dir, '.claude.json'), JSON.stringify({ mcpServers }), { mode: 0o600 });
      }
    }
    return {
      env: this.env(engine, dir),
      finish: (success: boolean) => {
        if (!success) return fs.rmSync(dir, { recursive: true, force: true });
        const file = path.join(dir, engine === 'claude' ? '.credentials.json' : 'auth.json');
        const auth = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (!(engine === 'claude' ? auth.claudeAiOauth?.accessToken : auth.tokens?.access_token))
          throw Error('Missing subscription login');
        fs.chmodSync(file, 0o600);
        this.save(engine, { active: id, accounts: [...state.accounts, { id, label }] });
      }
    };
  }
}
