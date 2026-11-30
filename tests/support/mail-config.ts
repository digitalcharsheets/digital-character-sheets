import fs from 'node:fs';
import path from 'node:path';

import { getInstanceConfig } from '@/lib/config';

/**
 * Инстанс-конфиг для тестов почты: временный `dcs.config.json` + сброс кэша
 * `getInstanceConfig`. Возвращает сохранённое окружение, чтобы тест вернул
 * `DCS_CONFIG_PATH`/`DCS_CONFIG` после себя.
 */
export interface SavedMailEnv {
  path?: string;
  inline?: string;
}

export interface TestMailConfigOptions {
  publicUrl?: string;
  transport?: 'smtp' | 'file';
  smtp?: Record<string, unknown>;
}

export function saveMailEnv(): SavedMailEnv {
  return {
    path: process.env.DCS_CONFIG_PATH,
    inline: process.env.DCS_CONFIG,
  };
}

export function restoreMailEnv(saved: SavedMailEnv): void {
  if (saved.path === undefined) delete process.env.DCS_CONFIG_PATH;
  else process.env.DCS_CONFIG_PATH = saved.path;
  if (saved.inline === undefined) delete process.env.DCS_CONFIG;
  else process.env.DCS_CONFIG = saved.inline;
}

export function writeMailConfig(
  dataDir: string,
  enabled: boolean,
  options: TestMailConfigOptions = {},
): string {
  const configPath = path.join(dataDir, 'dcs.config.json');
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      instance: { publicUrl: options.publicUrl ?? 'http://127.0.0.1:3000' },
      mail: {
        enabled,
        transport: options.transport ?? 'file',
        from: 'Digital Character Sheets <no-reply@example.org>',
        smtp: {
          host: 'mail.example.org',
          user: 'dcs-test',
          password: 'test-password',
          ...options.smtp,
        },
      },
    }),
  );
  process.env.DCS_CONFIG_PATH = configPath;
  delete process.env.DCS_CONFIG;
  getInstanceConfig({ fresh: true });
  return configPath;
}
