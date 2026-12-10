// 插件加载器：环境变量 CLOOTEE_PLUGINS 为逗号分隔的模块路径或包名，每个模块导出
// register(app, server, ctx)。未设置时什么都不做，行为与原来完全一致。
// 插件在登录鉴权中间件之前挂载，自行负责自身路由的鉴权。
import type { Express } from 'express';
import type { Server } from 'http';
import { Logger } from './Logger';
import { Paths } from '../paths';
import { PackageInfo } from './PackageInfo';

export interface PluginContext {
  dataRoot: string;
  version: string;
  log: (msg: string) => void;
}

export class PluginLoader {
  static load(app: Express, server: Server): void {
    const list = (process.env.CLOOTEE_PLUGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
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
        } as PluginContext);
        Logger.info('Plugin', `loaded ${spec}`);
      } catch (e) {
        Logger.error('Plugin', `failed to load ${spec}`, e);
      }
    }
  }
}
