import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { GAME_THEME_TOKENS } from '@/games/types';
import {
  gameAccentCss,
  gameThemeCss,
  resolveHostTheme,
} from '@/lib/game-theme';

/**
 * ─── LANDMARK: GAME THEME CONTRACT ────────────────────────────────────────
 * Тема игры — данные манифеста, а не код плагина: список токенов задаёт
 * ядро, значения проверяет схема, а в CSS они попадают скоупленными через
 * `[data-system]`. Здесь проверяется и генератор CSS, и совпадение списка
 * токенов в типах и в `plugin.schema.json` (иначе типы и валидатор разъедутся).
 */

const FIXTURE_MANIFEST = join(
  process.cwd(),
  'tests/fixtures/example-plugin/plugin.json',
);

function fixtureManifest(): Record<string, any> {
  return JSON.parse(readFileSync(FIXTURE_MANIFEST, 'utf8'));
}

async function manifestValidator(): Promise<(manifest: unknown) => string[]> {
  const { createManifestValidator } =
    (await import('../../scripts/plugins/generate.mjs')) as unknown as {
      createManifestValidator(
        schemaPath?: string,
      ): (manifest: unknown) => string[];
    };
  return createManifestValidator();
}

describe('resolveHostTheme', () => {
  it('тема игры видна только при разрешении админа и включении игроком', () => {
    expect(resolveHostTheme(false, true)).toBe(false);
    expect(resolveHostTheme(false, false)).toBe(true);
    expect(resolveHostTheme(true, true)).toBe(true);
    expect(resolveHostTheme(true, false)).toBe(true);
  });
});

describe('gameThemeCss', () => {
  it('без темы или id отдаёт пустую строку', () => {
    expect(gameThemeCss(undefined, undefined)).toBe('');
    expect(gameThemeCss('dh2', undefined)).toBe('');
    expect(gameThemeCss('dh2', { tokens: {} })).toBe('');
    expect(
      gameThemeCss('DH2', { tokens: { light: { primary: '1 2% 3%' } } }),
    ).toBe('');
  });

  it('разделяет светлый и тёмный наборы правилами по режиму сайта', () => {
    const css = gameThemeCss('dh2', {
      tokens: {
        light: { primary: '8 70% 45%', radius: '0.25rem' },
        dark: { primary: '8 70% 62%' },
      },
    });
    expect(css).toBe(
      '[data-system="dh2"]{--primary: 8 70% 45%; --radius: 0.25rem;}' +
        'html.dark [data-system="dh2"]{--primary: 8 70% 62%;}',
    );
  });

  it('тёплый режим получает своё правило, а без набора — светлый', () => {
    const withWarm = gameThemeCss('demo', {
      tokens: {
        light: { primary: '42 55% 31%' },
        dark: { primary: '42 70% 62%' },
        warm: { primary: '42 58% 30%', background: '38 30% 93%' },
      },
    });
    expect(withWarm).toBe(
      '[data-system="demo"]{--primary: 42 55% 31%;}' +
        'html.dark [data-system="demo"]{--primary: 42 70% 62%;}' +
        'html.warm [data-system="demo"]{--background: 38 30% 93%; --primary: 42 58% 30%;}',
    );

    const withoutWarm = gameThemeCss('demo', {
      tokens: { light: { primary: '42 55% 31%' } },
    });
    expect(withoutWarm).toBe('[data-system="demo"]{--primary: 42 55% 31%;}');
  });

  it('акцент карточки учитывает тёплую тему', () => {
    const css = gameAccentCss('demo', {
      tokens: {
        light: { primary: '42 55% 31%' },
        warm: { primary: '42 58% 30%' },
      },
    });
    expect(css).toContain('html.warm [data-card-accent="demo"]');
  });

  it('не подставляет пустые значения и не знает лишних токенов', () => {
    const css = gameThemeCss('dh1', {
      tokens: {
        light: {
          primary: '  ',
          accent: '20 60% 40%',
          sidebar: '1 1% 1%',
        } as any,
      },
    });
    expect(css).toBe('[data-system="dh1"]{--accent: 20 60% 40%;}');
  });
});

describe('темы поставленных игр', () => {
  /**
   * `ring` — часть палитры, а не украшение: без него фокус-рамка остаётся
   * хостовой синей, и лист с окнами выглядит наполовину перекрашенным.
   * Правило общее для всех игр, поэтому проверяем весь каталог, а не DH2.
   */
  it('объявленный primary всегда сопровождается ring', () => {
    const gamesDir = join(process.cwd(), 'src', 'games');
    const offenders: string[] = [];

    for (const entry of readdirSync(gamesDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const file = join(gamesDir, entry.name, 'plugin.json');
      if (!existsSync(file)) continue;
      const manifest = JSON.parse(readFileSync(file, 'utf8')) as {
        ui?: {
          theme?: {
            tokens?: Record<string, Record<string, string> | undefined>;
          };
        };
      };
      const tokens = manifest.ui?.theme?.tokens ?? {};
      for (const mode of ['light', 'dark', 'warm'] as const) {
        const set = tokens[mode];
        if (!set) continue;
        if (set.primary && !set.ring) offenders.push(`${entry.name}:${mode}`);
      }
    }

    expect(offenders, 'режимы без ring при заданном primary').toEqual([]);
  });
});

describe('схема манифеста: ui.theme', () => {
  it('валидная тема проходит схему', async () => {
    const validate = await manifestValidator();
    const manifest = fixtureManifest();
    manifest.ui = {
      theme: {
        tokens: {
          light: { primary: '8 70% 45%', radius: '0.25rem' },
          dark: { primary: '8 70% 62%' },
        },
      },
    };
    expect(validate(manifest)).toEqual([]);
  });

  it('неизвестный токен отвергается', async () => {
    const validate = await manifestValidator();
    const manifest = fixtureManifest();
    manifest.ui = {
      theme: { tokens: { light: { sidebar: '1 1% 1%' } } },
    };
    const errors = validate(manifest);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join('\n')).toContain('sidebar');
  });

  it('тёплый набор проходит схему и отвергает неизвестный токен', async () => {
    const validate = await manifestValidator();

    const valid = fixtureManifest();
    valid.ui = {
      theme: {
        tokens: { warm: { primary: '42 58% 30%', radius: '0.25rem' } },
      },
    };
    expect(validate(valid)).toEqual([]);

    const invalid = fixtureManifest();
    invalid.ui = {
      theme: { tokens: { warm: { sidebar: '1 1% 1%' } } },
    };
    const errors = validate(invalid);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join('\n')).toContain('sidebar');
  });

  it('значение цвета должно быть HSL-триплетом', async () => {
    const validate = await manifestValidator();
    const manifest = fixtureManifest();
    manifest.ui = { theme: { tokens: { light: { primary: 'blue' } } } };
    expect(validate(manifest).length).toBeGreaterThan(0);
  });

  it('слоты без entry невалидны, тема без слотов — валидна', async () => {
    const validate = await manifestValidator();
    const withSlots = fixtureManifest();
    withSlots.ui = { slots: ['HeaderSubtitle'] };
    expect(validate(withSlots).length).toBeGreaterThan(0);

    const themeOnly = fixtureManifest();
    themeOnly.ui = { theme: { tokens: { light: { accent: '20 60% 40%' } } } };
    expect(validate(themeOnly)).toEqual([]);
  });

  it('список токенов в схеме совпадает с GAME_THEME_TOKENS', () => {
    const schema = JSON.parse(
      readFileSync(join(process.cwd(), 'src/games/plugin.schema.json'), 'utf8'),
    );
    const schemaTokens = Object.keys(
      schema.definitions.themeTokenSet.properties,
    ).sort();
    expect(schemaTokens).toEqual([...GAME_THEME_TOKENS].sort());
  });
});
