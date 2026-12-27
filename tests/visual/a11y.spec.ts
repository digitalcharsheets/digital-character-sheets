import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

import { blockingViolations, seriousViolations } from './axe';
import {
  expectViewMode,
  gameCharacterId,
  getState,
  openApp,
  prepare,
  sheetPath,
  startEditing,
} from './helpers';
import { fixtureInvite } from './invite-fixture';

/**
 * ─── LANDMARK: A11Y GATE (axe) ─────────────────────────────────────────────
 * Автоматический прогон ключевых экранов и листов плагинов (D&D 5e, DH1,
 * DH2 — просмотр и правка): падаем на `serious`/`critical`, остальное
 * печатаем в отчёт. Это не замена ручной проверке фокуса и скринридера, а
 * регрессионный гейт (UI-5, UI-1).
 *
 * Разрешённые нарушения — только через `ALLOWLIST` с причиной и ссылкой на
 * находку аудита: «известный долг», а не «правило неудобное».
 */

interface AxeAllowEntry {
  rule: string;
  /** Путь, к которому относится правило; `*` — везде. */
  page: string;
  reason: string;
}

const ALLOWLIST: AxeAllowEntry[] = [];

/**
 * Безымянных иконных кнопок на листе быть не должно (UI-1): потолок — ноль
 * для всех листов и обеих ширин. Поднимать его нельзя: новая иконочная
 * кнопка обязана получить доступное имя; мобильный и десктопный лист
 * рендерят разные наборы кнопок, поэтому гейт гоняется в обоих проектах.
 */
const SHEET_BUTTON_NAME_BUDGET = 0;

/** Листы плагинов, которые входят в axe-гейт: сегмент — как в фикстуре. */
const SHEETS = [
  { name: 'D&D 5e', segment: 'dnd' },
  { name: 'Dark Heresy 1e', segment: 'dh' },
  { name: 'Dark Heresy 2e', segment: 'dh2' },
] as const;

/**
 * Общий гейт листа: ни одного безымянного иконного действия и ни одного
 * serious/critical в остальных правилах. `button-name` проверяется отдельно
 * от остальных правил, чтобы отчёт показывал точные цели, а не общий список.
 */
async function expectSheetAxe(
  page: import('@playwright/test').Page,
  label: string,
) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .analyze();

  const buttonName = results.violations.find(
    (violation) => violation.id === 'button-name',
  );
  const unnamed = buttonName?.nodes.length ?? 0;
  const targets = buttonName?.nodes.map((node) => node.target.join(' '));
  expect(
    unnamed,
    `${label}: безымянных иконочных кнопок ${unnamed} (потолок ${SHEET_BUTTON_NAME_BUDGET}, UI-1): ${JSON.stringify(targets)}`,
  ).toBeLessThanOrEqual(SHEET_BUTTON_NAME_BUDGET);

  expect(
    seriousViolations(results, 'button-name'),
    `${label}: axe serious/critical`,
  ).toEqual([]);
}

const PAGES: {
  name: string;
  path: string;
  account: 'worker' | 'admin' | 'guest';
}[] = [
  { name: 'dashboard', path: '/', account: 'worker' },
  { name: 'showcase', path: '/', account: 'guest' },
  { name: 'showcase-explicit', path: '/showcase', account: 'guest' },
  { name: 'demo', path: '/demo', account: 'guest' },
  { name: 'login', path: '/login', account: 'guest' },
  { name: 'connect', path: '/connect', account: 'guest' },
  { name: 'privacy', path: '/privacy', account: 'guest' },
  { name: 'terms', path: '/terms', account: 'guest' },
  { name: 'settings', path: '/settings', account: 'worker' },
  { name: 'admin', path: '/admin', account: 'admin' },
  { name: 'docs', path: '/docs', account: 'guest' },
  { name: 'tables', path: '/tables', account: 'worker' },
  { name: 'tables-new', path: '/tables/new', account: 'worker' },
  // Код приглашения производный от id стола и момента выпуска, поэтому
  // конкретный путь собирается в тесте из посеянных данных.
  { name: 'join', path: '/join', account: 'worker' },
];

/** Путь `/join/<code>` для посеянного стола мастера или `null` без фикстуры. */
function joinPreviewPath(): string | null {
  const parties = getState().parties;
  const inviteKey = process.env.DCS_INVITE_KEY?.trim();
  if (!parties || !inviteKey) return null;
  return `/join/${fixtureInvite(parties.gmId, inviteKey).code}`;
}

test.describe('axe: ключевые экраны', { tag: '@fast' }, () => {
  for (const entry of PAGES) {
    test(`${entry.name}: нет serious/critical`, async ({ page, context }) => {
      const path = entry.name === 'join' ? joinPreviewPath() : entry.path;
      test.skip(
        path === null,
        'нет столов или DCS_INVITE_KEY: join-превью не проверить',
      );
      if (path === null) return;

      await prepare(context, {
        authenticated: entry.account !== 'guest',
        account: entry.account === 'admin' ? 'admin' : 'worker',
      });
      await openApp(page, path);
      if (entry.name === 'join') {
        // Код фикстуры обязан разрешаться в стол: иначе страница покажет
        // «приглашение недействительно» и проверяем не тот экран.
        await expect(page.getByTestId('join-preview')).toBeVisible();
      }

      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa'])
        .analyze();

      const allowed = (rule: string) =>
        ALLOWLIST.some(
          (item) =>
            item.rule === rule && (item.page === '*' || item.page === path),
        );

      const blocking = results.violations
        .filter(
          (violation) =>
            violation.impact === 'serious' || violation.impact === 'critical',
        )
        .filter((violation) => !allowed(violation.id))
        .map((violation) => ({
          id: violation.id,
          impact: violation.impact,
          help: violation.help,
          nodes: violation.nodes
            .map((node) => node.target.join(' '))
            .slice(0, 5),
        }));

      expect(blocking, `${path}: axe serious/critical`).toEqual([]);
    });
  }

  /**
   * Листы плагинов: D&D 5e и обе редакции Dark Heresy, просмотр и правка.
   * Правка проверяется отдельно: в ней появляются поля, удаления и
   * перетаскивание, которых нет в просмотре; на десктопе видны все секции,
   * на телефоне — активная секция и закреплённая полоса характеристик.
   */
  for (const sheet of SHEETS) {
    test(`${sheet.name}: просмотр — нет serious/critical`, async ({
      page,
      context,
    }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId(sheet.segment)));
      await expectViewMode(page);
      await expectSheetAxe(page, `${sheet.name} (просмотр)`);
    });

    test(`${sheet.name}: правка — нет serious/critical`, async ({
      page,
      context,
    }) => {
      await prepare(context);
      await openApp(page, sheetPath(gameCharacterId(sheet.segment)));
      await startEditing(page);
      // Поля правки появляются после переключения состояния React.
      await expect(page.locator('input:visible').first()).toBeVisible();
      await expectSheetAxe(page, `${sheet.name} (правка)`);
    });
  }
});

test.describe('axe: русская локаль', { tag: '@fast' }, () => {
  test('dashboard (ru): нет serious/critical', async ({ page, context }) => {
    await prepare(context, { language: 'ru' });
    await openApp(page, '/');

    const blocking = await blockingViolations(page);
    expect(blocking, '/ (ru): axe serious/critical').toEqual([]);
  });
});

/**
 * Тёмная и тёплая темы на экранах, где Rule 10 проявлялся в тексте, а не в
 * иконке. Axe проверяет `color-contrast` только у текстовых узлов, поэтому
 * иконки на `bg-primary/10` стережёт гейт `text-primary` в
 * `tests/unit/ui-rule10.test.ts`, а текстовые пары — `theme-contrast.test.ts`.
 * В тёмной теме `text-primary` давал 2.78:1 на карточке, 3.12:1 на фоне и
 * 2.74:1 на `bg-primary/15` — axe помечает это `serious`.
 *
 * Остальные PAGES в темах не дублируем: здесь важны затронутые Rule 10 места —
 * ссылки правовых страниц и форм (`button` `variant="link"`), а также
 * выполненный шаг обоих мастеров (`?game=dnd` открывает второй шаг, где
 * первый уже несёт чип `bg-primary/15`). `reset-password` без токена в стенде
 * с выключенной почтой показывает только ссылку возврата на фон.
 */
const THEMED_PAGES: {
  name: string;
  path: string;
  account: 'guest' | 'worker';
  readyTestId?: string;
}[] = [
  { name: 'terms', path: '/terms', account: 'guest' },
  { name: 'privacy', path: '/privacy', account: 'guest' },
  { name: 'login', path: '/login', account: 'guest' },
  { name: 'reset-password', path: '/reset-password', account: 'guest' },
  {
    name: 'wizard-done-step',
    path: '/new?game=dnd',
    account: 'worker',
    readyTestId: 'create-step-edition',
  },
  {
    name: 'tables-wizard-done-step',
    path: '/tables/new?game=dnd',
    account: 'worker',
    readyTestId: 'tables-step-edition',
  },
];

// Акцент редакции на карточках задаётся цветом плагина (`--card-accent`) и в
// тёмной/тёплой теме берётся другой набор токенов — контраст проверяем там же.
for (const theme of ['dark', 'warm'] as const) {
  test.describe(`axe: ${theme}`, { tag: ['@fast', '@desktop'] }, () => {
    test(`dashboard (${theme}): нет serious/critical`, async ({
      page,
      context,
    }) => {
      await prepare(context, { theme });
      await openApp(page, '/');

      const blocking = await blockingViolations(page);
      expect(blocking, `/ (${theme}): axe serious/critical`).toEqual([]);
    });

    for (const entry of THEMED_PAGES) {
      test(`${entry.name} (${theme}): нет serious/critical`, async ({
        page,
        context,
      }) => {
        await prepare(context, {
          theme,
          authenticated: entry.account !== 'guest',
          account: 'worker',
        });
        await openApp(page, entry.path);
        if (entry.readyTestId) {
          // Ждём нужный шаг мастера: иначе axe проверит загрузку без
          // выполненного шага и чипа `bg-primary/15`.
          await expect(page.getByTestId(entry.readyTestId)).toBeVisible();
        }

        const blocking = await blockingViolations(page);
        expect(
          blocking,
          `${entry.path} (${theme}): axe serious/critical`,
        ).toEqual([]);
      });
    }
  });
}
