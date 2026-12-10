// 插件加载器：环境变量 CLOOTEE_PLUGINS 或数据目录 plugins.json 为逗号分隔的模块路径或包名，每个模块导出
// register(app, server, ctx)。未设置时什么都不做，行为与原来完全一致。
// 插件在登录鉴权中间件之前挂载，自行负责自身路由的鉴权。
import * as fs from 'fs';
import * as path from 'path';
import type { Express } from 'express';
import type { IncomingMessage, Server } from 'http';
import { Logger } from './Logger';
import { Paths } from '../paths';
import { PackageInfo } from './PackageInfo';

export interface PluginContext {
  dataRoot: string;
  version: string;
  log: (msg: string) => void;
  // 请求方是否为本实例的主人（已通过主密码登录或本机免密访问）
  isOwner: (req: IncomingMessage) => boolean;
}

export class PluginLoader {
  static load(app: Express, server: Server, host: { isOwner: (req: IncomingMessage) => boolean }): void {
    const list = (process.env.CLOOTEE_PLUGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    // 也可在 <数据目录>/plugins.json 写 ["模块路径", ...]；删掉该文件或清空即关闭
    try {
      const file = path.join(Paths.DATA_ROOT, 'plugins.json');
      if (fs.existsSync(file)) for (const s of JSON.parse(fs.readFileSync(file, 'utf8'))) if (typeof s === 'string' && s && !list.includes(s)) list.push(s);
    } catch (e) {
      Logger.error('Plugin', 'invalid plugins.json', e);
    }
    for (const spec of list) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const mod = require(spec);
        const register = mod.register || mod.default?.register;
        if (typeof register !== 'function') throw new Error('missing register(app, server, ctx)');
        register(app, server, {
          dataRoot: Paths.DATA_ROOT,
          version: PackageInfo.version(),
          log: (msg: string) => Logger.info('Plugin', `[${spec}] ${msg}`),
          isOwner: host.isOwner,
        } as PluginContext);
        Logger.info('Plugin', `loaded ${spec}`);
      } catch (e) {
        Logger.error('Plugin', `failed to load ${spec}`, e);
      }
    }
  }
}
