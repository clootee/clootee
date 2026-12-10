// 访问鉴权（实现）：读写 data/auth.json + 生成随机盐。
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { AuthManagerStruct, AuthRecord } from '../logic_struct/AuthManagerStruct';
import { Paths } from '../paths';
import { Logger } from '../helper/Logger';

export class AuthManager extends AuthManagerStruct {
  protected static _read(): AuthRecord | null {
    try {
      if (!fs.existsSync(Paths.AUTH_FILE)) return null;
      const j = JSON.parse(fs.readFileSync(Paths.AUTH_FILE, 'utf8'));
      if (j && typeof j.salt === 'string' && typeof j.hash === 'string') return j as AuthRecord;
      Logger.warn('AuthAudit', 'credential record invalid', { pid: process.pid, file: Paths.AUTH_FILE });
      return null;
    } catch (error) {
      Logger.warn('AuthAudit', 'credential read failed', { pid: process.pid, file: Paths.AUTH_FILE,
        code: (error as NodeJS.ErrnoException).code || 'invalid_json' });
      return null;
    }
  }

  protected static _write(rec: AuthRecord): void {
    Logger.info('AuthAudit', 'credential write started', { pid: process.pid, file: Paths.AUTH_FILE });
    fs.mkdirSync(path.dirname(Paths.AUTH_FILE), { recursive: true });
    const temp = Paths.AUTH_FILE + '.tmp';
    fs.writeFileSync(temp, JSON.stringify(rec, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(temp, Paths.AUTH_FILE);
    const saved = this._read();
    const stat = fs.statSync(Paths.AUTH_FILE);
    Logger.info('AuthAudit', 'credential write completed', { pid: process.pid, file: Paths.AUTH_FILE,
      readBackMatches: saved?.salt === rec.salt && saved?.hash === rec.hash,
      modifiedAt: stat.mtime.toISOString(), bytes: stat.size });
  }

  protected static _genSalt(): string {
    return crypto.randomBytes(16).toString('hex');
  }

  protected static _delete(): void {
    if (fs.existsSync(Paths.AUTH_FILE)) fs.unlinkSync(Paths.AUTH_FILE);
  }
}
