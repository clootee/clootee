// 多账号体系下的普通用户实例（CLOOTEE_UPSTREAM_ONLY=1）：项目目录固定在 <用户主目录>/projects，
// 用户不能改到别处，也不能浏览/登记这个目录以外的路径。只读的路径判断，不含业务逻辑。
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export class ManagedProjects {
  static base(): string {
    return path.join(process.env.HOME || os.homedir(), 'projects');
  }

  static ensureBase(): string {
    const b = this.base();
    fs.mkdirSync(b, { recursive: true });
    return b;
  }

  // 解析符号链接后判断是否在 base 内（不存在的路径按最近的已存在上级解析，防止 ../ 与软链逃逸）
  static inside(p: string): boolean {
    if (!p || !p.trim()) return false;
    const real = (x: string): string => {
      let cur = path.resolve(x);
      const tail: string[] = [];
      while (!fs.existsSync(cur)) {
        const up = path.dirname(cur);
        if (up === cur) break;
        tail.unshift(path.basename(cur));
        cur = up;
      }
      try { cur = fs.realpathSync(cur); } catch { /* 保留 resolve 结果 */ }
      return path.join(cur, ...tail);
    };
    const base = real(this.ensureBase());
    const target = real(p);
    return target === base || target.startsWith(base + path.sep);
  }
}
