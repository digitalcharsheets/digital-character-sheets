import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getInstanceConfig, loadInstanceConfig } from '@/lib/config';

/**
 * ─── LANDMARK: INSTANCE CONFIG ─────────────────────────────────────────────
 * Проверяется порядок разрешения: умолчания → файл → `DCS_CONFIG`, и то, что
 * битый конфиг не подменяется молча умолчаниями (в нём реквизиты оператора
 * для юридического текста).
 */

let dir: string;
let file: string;
const saved = {
  path: process.env.DCS_CONFIG_PATH,
  inline: process.env.DCS_CONFIG,
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-config-'));
  file = path.join(dir, 'dcs.config.json');
  process.env.DCS_CONFIG_PATH = file;
  delete process.env.DCS_CONFIG;
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  if (saved.path === undefined) delete process.env.DCS_CONFIG_PATH;
  else process.env.DCS_CONFIG_PATH = saved.path;
  if (saved.inline === undefined) delete process.env.DCS_CONFIG;
  else process.env.DCS_CONFIG = saved.inline;
});

describe('instance config', () => {
  it('без файла работает на умолчаниях', () => {
    const config = loadInstanceConfig();
    expect(config.legal.privacy.enabled).toBe(true);
    expect(config.legal.terms.enabled).toBe(false);
    expect(config.legal.ageMinimum).toBe(16);
    expect(config.dev.allowedOrigins).toEqual([]);
    expect(config.showcase).toEqual({ presentation: false, demo: false });
  });

  it('блок showcase собирается из файла и DCS_CONFIG', () => {
    fs.writeFileSync(
      file,
      JSON.stringify({ showcase: { presentation: true } }),
    );
    process.env.DCS_CONFIG = JSON.stringify({ showcase: { demo: true } });

    expect(loadInstanceConfig().showcase).toEqual({
      presentation: true,
      demo: true,
    });
  });

  it('неверный тип showcase — исключение с именем поля', () => {
    fs.writeFileSync(
      file,
      JSON.stringify({ showcase: { presentation: 'yes' } }),
    );
    expect(() => loadInstanceConfig()).toThrow(/showcase\.presentation/);
  });

  it('путь берётся из DCS_CONFIG_PATH', () => {
    fs.writeFileSync(file, JSON.stringify({ legal: { ageMinimum: 18 } }));
    expect(loadInstanceConfig().legal.ageMinimum).toBe(18);
  });

  it('файл переопределяет умолчания, не теряя остальные поля', () => {
    fs.writeFileSync(
      file,
      JSON.stringify({
        legal: {
          privacy: { enabled: false },
          operator: { contactEmail: 'ops@example.org', name: 'Иван' },
        },
        dev: { allowedOrigins: ['dev.example.org'] },
      }),
    );

    const config = loadInstanceConfig();
    expect(config.legal.privacy.enabled).toBe(false);
    expect(config.legal.operator.contactEmail).toBe('ops@example.org');
    expect(config.legal.operator.name).toBe('Иван');
    // Не заданное в файле остаётся умолчанием.
    expect(config.legal.ageMinimum).toBe(16);
    expect(config.hosting.country).toBe('RU');
    expect(config.dev.allowedOrigins).toEqual(['dev.example.org']);
  });

  it('privacy=false и terms=true — исключение с путём legal.terms.enabled', () => {
    fs.writeFileSync(
      file,
      JSON.stringify({
        legal: {
          privacy: { enabled: false },
          terms: { enabled: true },
        },
      }),
    );

    // Условия ссылаются на политику как на договор, но при выключенной
    // политике согласие с ними не проверяется: полурежим запрещён на старте.
    expect(() => loadInstanceConfig()).toThrow(/legal\.terms\.enabled/);
    expect(() => loadInstanceConfig()).toThrow(/privacy\.enabled=false/);
  });

  it('privacy=false при выключенных по умолчанию terms работает', () => {
    fs.writeFileSync(
      file,
      JSON.stringify({ legal: { privacy: { enabled: false } } }),
    );

    const config = loadInstanceConfig();
    expect(config.legal.privacy.enabled).toBe(false);
    expect(config.legal.terms.enabled).toBe(false);
  });

  it('DCS_CONFIG накладывается поверх файла', () => {
    fs.writeFileSync(file, JSON.stringify({ legal: { ageMinimum: 18 } }));
    process.env.DCS_CONFIG = JSON.stringify({
      legal: { privacy: { enabled: false } },
    });

    const config = loadInstanceConfig();
    expect(config.legal.ageMinimum).toBe(18);
    expect(config.legal.privacy.enabled).toBe(false);
  });

  it('массив из DCS_CONFIG заменяет файл, а не склеивается', () => {
    fs.writeFileSync(file, JSON.stringify({ dev: { allowedOrigins: ['a'] } }));
    process.env.DCS_CONFIG = JSON.stringify({
      dev: { allowedOrigins: ['b'] },
    });

    expect(loadInstanceConfig().dev.allowedOrigins).toEqual(['b']);
  });

  it('без блока mail почта выключена, publicUrl пуст', () => {
    const config = loadInstanceConfig();
    expect(config.instance.publicUrl).toBe('');
    expect(config.mail).toEqual({
      enabled: false,
      transport: 'smtp',
      from: '',
      bounceTo: '',
      ratePerMinute: 30,
      smtp: {
        host: '',
        port: 587,
        secure: false,
        user: '',
        password: '',
        caFile: '',
      },
    });
  });

  it('блок mail и instance.publicUrl переопределяются файлом и DCS_CONFIG', () => {
    fs.writeFileSync(
      file,
      JSON.stringify({
        instance: { publicUrl: 'https://dcs.example.org' },
        mail: {
          enabled: true,
          from: 'Digital Character Sheets <no-reply@mail.example.org>',
          smtp: { host: 'mail.example.org', user: 'dcs@mail.example.org' },
        },
      }),
    );
    process.env.DCS_CONFIG = JSON.stringify({
      mail: { smtp: { password: 'test-password' } },
    });

    const config = loadInstanceConfig();
    expect(config.instance.publicUrl).toBe('https://dcs.example.org');
    expect(config.mail.enabled).toBe(true);
    expect(config.mail.from).toBe(
      'Digital Character Sheets <no-reply@mail.example.org>',
    );
    expect(config.mail.smtp).toEqual({
      host: 'mail.example.org',
      port: 587,
      secure: false,
      user: 'dcs@mail.example.org',
      password: 'test-password',
      caFile: '',
    });
  });

  it('неверный mail.transport — исключение с именем поля', () => {
    fs.writeFileSync(
      file,
      JSON.stringify({ mail: { transport: 'carrier-pigeon' } }),
    );
    expect(() => loadInstanceConfig()).toThrow(/mail\.transport/);
  });

  it('битый JSON — исключение, а не тихие умолчания', () => {
    fs.writeFileSync(file, '{ oops');
    expect(() => loadInstanceConfig()).toThrow(/dcs\.config\.json/);
  });

  it('неверный тип поля — исключение с именем поля', () => {
    fs.writeFileSync(
      file,
      JSON.stringify({ legal: { ageMinimum: 'шестнадцать' } }),
    );
    expect(() => loadInstanceConfig()).toThrow(/ageMinimum/);
  });

  it('getInstanceConfig кэширует, fresh перечитывает файл', () => {
    fs.writeFileSync(file, JSON.stringify({ legal: { ageMinimum: 18 } }));
    expect(getInstanceConfig({ fresh: true }).legal.ageMinimum).toBe(18);

    fs.writeFileSync(file, JSON.stringify({ legal: { ageMinimum: 21 } }));
    expect(getInstanceConfig().legal.ageMinimum).toBe(18);
    expect(getInstanceConfig({ fresh: true }).legal.ageMinimum).toBe(21);
  });
});

describe('неизвестные ключи конфига', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('находит лишние ключи на верхнем и вложенных уровнях, кроме $comment', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fs.writeFileSync(
      file,
      JSON.stringify({
        $comment: 'шаблон',
        extra: true,
        legal: { privacy: { enabled: true }, typo: 1 },
        mail: { smtp: { hostt: 'mail.example.org', host: 'smtp' } },
      }),
    );
    expect(loadInstanceConfig().legal.privacy.enabled).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
    const entry = JSON.parse(String(warn.mock.calls[0]?.[0])) as {
      event?: string;
      keys?: string[];
    };
    expect(entry.event).toBe('config.unknown_keys');
    expect(entry.keys).toEqual(['extra', 'legal.typo', 'mail.smtp.hostt']);
  });

  it('шаблон с $comment не даёт предупреждений', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fs.writeFileSync(
      file,
      JSON.stringify({
        $comment: 'скопированный шаблон',
        legal: { ageMinimum: 18 },
      }),
    );
    expect(loadInstanceConfig().legal.ageMinimum).toBe(18);
    expect(warn).not.toHaveBeenCalled();
  });

  it('лишний ключ не ломает загрузку, но попадает в предупреждение', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fs.writeFileSync(
      file,
      JSON.stringify({
        legal: { ageMinimum: 18 },
        mail: { smtp: { hostt: 'mail.example.org' } },
      }),
    );
    const config = loadInstanceConfig();
    expect(config.legal.ageMinimum).toBe(18);
    const line = warn.mock.calls.map((call) => String(call[0])).join('\n');
    expect(line).toContain('config.unknown_keys');
    expect(line).toContain('mail.smtp.hostt');
  });
});
