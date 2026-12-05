// 可选的百度 BOS 直传：浏览器把附件直接 PUT 到 BOS（国内上行快），服务端再从 BOS 拉回会话 tmp/。
// 默认关闭，开源版不依赖任何云账号；只有 data/bos.json（已在 .gitignore 的 data/ 下）
// 或环境变量 CLOOTEE_BOS_* 填齐时才启用。签名按 BCE v1 自行实现，不引入 SDK 依赖。
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { Paths } from '../paths';
import { Uploader } from './Uploader';
import { UploadResult } from '../logic_struct/UploaderStruct';

interface BosConfig {
  endpoint: string;        // 如 https://bj.bcebos.com
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  prefix: string;          // 对象键前缀，默认 clootee-upload/
}

const BOS_FILE = path.join(Paths.DATA_ROOT, 'bos.json');
const EXPIRE_SECONDS = 3600;

export class BosUpload {
  // 读配置：文件优先，其次环境变量；任一必填项缺失即视为未启用
  static config(): BosConfig | null {
    let raw: any = {};
    try { if (fs.existsSync(BOS_FILE)) raw = JSON.parse(fs.readFileSync(BOS_FILE, 'utf8')) || {}; } catch { raw = {}; }
    if (raw.enabled === false) return null;
    const env = process.env;
    const cfg: BosConfig = {
      endpoint: String(raw.endpoint || env.CLOOTEE_BOS_ENDPOINT || '').replace(/\/+$/, ''),
      bucket: String(raw.bucket || env.CLOOTEE_BOS_BUCKET || ''),
      accessKeyId: String(raw.accessKeyId || env.CLOOTEE_BOS_AK || ''),
      secretAccessKey: String(raw.secretAccessKey || env.CLOOTEE_BOS_SK || ''),
      prefix: String(raw.prefix || env.CLOOTEE_BOS_PREFIX || 'clootee-upload/'),
    };
    if (!/^https?:\/\//.test(cfg.endpoint) || !cfg.bucket || !cfg.accessKeyId || !cfg.secretAccessKey) return null;
    return cfg;
  }

  // 给前端的上传目标：未配置 → direct（走原 /api/session/upload）；已配置 → 预签名 PUT 地址
  static target(sessionId: string, filename: string): { mode: 'direct' } | { mode: 'bos'; url: string; key: string } {
    const cfg = this.config();
    if (!cfg) return { mode: 'direct' };
    if (!sessionId) throw new Error(`BosUpload.target: invalid sessionId=${sessionId}`);
    const safe = path.basename(String(filename || 'file').replace(/\\/g, '/')).replace(/[^\w.\-]/g, '_').slice(-80) || 'file';
    const day = new Date().toISOString().slice(0, 10);
    const key = `${cfg.prefix}${day}/${crypto.randomBytes(8).toString('hex')}-${safe}`;
    return { mode: 'bos', url: this._presign(cfg, 'PUT', key), key };
  }

  // 后台拉取中的附件：absolutePath → 拉取 Promise。发送消息前前端调 waitFor 等它们落盘
  private static _pending = new Map<string, Promise<void>>();
  // 拉取进度：前端上传进度以"落到本地"为准，轮询 progress 直到 done
  private static _progress = new Map<string, { loaded: number; total: number; done: boolean; error?: string }>();
  private static readonly STALL_MS = 120000; // 两分钟没有新数据视为卡死

  // 前端 PUT 完成后调用：先占好 tmp/ 文件名立即返回，再在后台从 BOS 流式拉回（边下边写，不占内存），
  // 拉完删掉 BOS 中转副本
  static fetchToSession(sessionId: string, filename: string, key: string): UploadResult {
    const cfg = this.config();
    if (!cfg) throw new Error('BosUpload.fetchToSession: BOS 未配置');
    if (!key || !key.startsWith(cfg.prefix) || key.includes('..')) throw new Error(`BosUpload.fetchToSession: invalid key=${key}`);
    const result = Uploader.save(sessionId, filename, Buffer.from([0]));
    const dest = result.absolutePath;
    const prog = { loaded: 0, total: 0, done: false } as { loaded: number; total: number; done: boolean; error?: string };
    this._progress.set(dest, prog);
    const job = (async () => {
      const ac = new AbortController();
      let timer: NodeJS.Timeout | undefined;
      const kick = () => { if (timer) clearTimeout(timer); timer = setTimeout(() => ac.abort(), this.STALL_MS); };
      kick();
      const tmp = dest + '.part';
      try {
        const r = await fetch(this._presign(cfg, 'GET', key), { signal: ac.signal });
        if (!r.ok || !r.body) throw new Error(`BOS 下载失败 HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`);
        prog.total = Number(r.headers.get('content-length') || 0);
        const out = fs.createWriteStream(tmp);
        const reader = (r.body as any).getReader();
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            kick();
            prog.loaded += value.length;
            if (!out.write(value)) await new Promise<void>((ok) => out.once('drain', () => ok()));
          }
        } finally {
          await new Promise<void>((ok, bad) => out.end((e: any) => (e ? bad(e) : ok())));
        }
        if (prog.total && prog.loaded !== prog.total) throw new Error(`BOS 下载不完整 ${prog.loaded}/${prog.total}`);
        fs.renameSync(tmp, dest);
        fetch(this._presign(cfg, 'DELETE', key), { method: 'DELETE' }).catch(() => {});
      } catch (e: any) {
        try { fs.unlinkSync(tmp); } catch { /* 无 */ }
        throw ac.signal.aborted ? new Error('BOS 下载超时（2 分钟无数据）') : e;
      } finally {
        if (timer) clearTimeout(timer);
      }
    })();
    job.then(() => { prog.done = true; }, (e) => {
      prog.done = true; prog.error = String(e?.message || e);
      try { fs.unlinkSync(dest); } catch { /* 已不存在 */ }
    });
    this._pending.set(dest, job);
    const cleanup = () => setTimeout(() => { this._pending.delete(dest); this._progress.delete(dest); }, 600000);
    job.then(() => { this._pending.delete(dest); cleanup(); }, cleanup);
    return result;
  }

  // 查询拉取进度；不在表里视为已完成
  static progress(p: string): { loaded: number; total: number; done: boolean; error?: string } {
    return this._progress.get(p) || { loaded: 0, total: 0, done: true };
  }

  // 等指定附件拉取完成；返回失败的文件及原因（不在列表里的视为已就绪）
  static async waitFor(paths: string[]): Promise<{ failed: Array<{ path: string; error: string }> }> {
    const failed: Array<{ path: string; error: string }> = [];
    await Promise.all(paths.map(async (p) => {
      const job = this._pending.get(p);
      if (!job) return;
      try { await job; } catch (e: any) { failed.push({ path: p, error: String(e?.message || e) }); }
    }));
    return { failed };
  }

  // BCE v1 预签名 URL（只签 host 头，query 中带 authorization）
  private static _presign(cfg: BosConfig, method: 'GET' | 'PUT' | 'DELETE', key: string): string {
    const host = new URL(cfg.endpoint).host;
    const uri = `/${cfg.bucket}/${key}`;
    const canonicalUri = uri.split('/').map(this._enc).join('/');
    const ts = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const prefix = `bce-auth-v1/${cfg.accessKeyId}/${ts}/${EXPIRE_SECONDS}`;
    const signingKey = crypto.createHmac('sha256', cfg.secretAccessKey).update(prefix).digest('hex');
    const canonical = [method, canonicalUri, '', `host:${this._enc(host)}`].join('\n');
    const sig = crypto.createHmac('sha256', signingKey).update(canonical).digest('hex');
    const auth = `${prefix}/host/${sig}`;
    return `${cfg.endpoint}${canonicalUri}?authorization=${encodeURIComponent(auth)}`;
  }

  // RFC3986 严格编码（BCE 要求 ! ' ( ) * 也编码）
  private static _enc(s: string): string {
    return encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  }
}
