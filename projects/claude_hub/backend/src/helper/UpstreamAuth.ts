// 受信上游鉴权：设置环境变量 CLOOTEE_UPSTREAM_SECRET 后，携带合法签名头的请求视为已登录。
// 用于 clootee-cloud 等网关在前面统一做账号登录，再把请求转发给本实例；未设置该变量时完全不生效。
// 请求头 x-clootee-upstream: <unix毫秒>.<hex(HMAC-SHA256(secret, unix毫秒))>，5 分钟内有效。
import * as crypto from 'crypto';
import type { IncomingMessage } from 'http';

const HEADER = 'x-clootee-upstream';
const MAX_SKEW_MS = 5 * 60 * 1000;

export class UpstreamAuth {
  static enabled(): boolean {
    return !!process.env.CLOOTEE_UPSTREAM_SECRET;
  }

  // CLOOTEE_UPSTREAM_ONLY=1：只认网关签名，连本机回环请求也拒绝（多用户实例必须开，防止同机其他用户直连端口）
  static only(): boolean {
    return this.enabled() && process.env.CLOOTEE_UPSTREAM_ONLY === '1';
  }

  static sign(secret: string, now = Date.now()): string {
    const ts = String(now);
    return `${ts}.${crypto.createHmac('sha256', secret).update(ts).digest('hex')}`;
  }

  static verify(req: IncomingMessage): boolean {
    const secret = process.env.CLOOTEE_UPSTREAM_SECRET;
    if (!secret) return false;
    const raw = req.headers[HEADER];
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (!value) return false;
    const [ts, mac] = value.split('.');
    const n = Number(ts);
    if (!ts || !mac || !Number.isFinite(n) || Math.abs(Date.now() - n) > MAX_SKEW_MS) return false;
    const expect = Buffer.from(this.sign(secret, n).split('.')[1], 'hex');
    const got = Buffer.from(mac, 'hex');
    return got.length === expect.length && crypto.timingSafeEqual(got, expect);
  }
}
