import { expect, type Locator } from '@playwright/test';

/**
 * ─── LANDMARK: SHEET UI STANDARD HELPERS ───────────────────────────────────
 * Живые проверки двух стандартов листов:
 * - иконка заметки (`NoteButton`): без фона, пусто — `muted-foreground`,
 *   записано — `primary` игры; row 24/40, compact 16/32;
 * - кнопка «Добавить» (`AddButton`): просмотр — `background` + рамка (outline),
 *   правка — `primary` с `primary-foreground`.
 *
 * Токены читаются из ближайшего `[data-system]` (тема игры) с откатом на
 * `:root`, поэтому проверка одна для всех редакций и тем. Перед замером
 * курсор уводится в угол: иначе `:hover` мог бы изменить цвет иконки.
 */

export type NoteState = 'empty' | 'filled';
export type AddState = 'view' | 'edit';

interface Tone {
  background: string;
  color: string;
  borderTopWidth: string;
}

interface Tokens {
  background: string;
  primary: string;
  primaryForeground: string;
  mutedForeground: string;
}

async function readTone(
  locator: Locator,
): Promise<{ element: Tone; tokens: Tokens }> {
  await locator.page().mouse.move(0, 0);
  // `transition-colors` у Button: после смены режима/наведения цвет и фон
  // доезжают за ~150 мс. Ждём два кадра (чтобы переход начался) и его конец,
  // иначе замер поймает промежуточный тон.
  await locator.evaluate(async (node) => {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
    const animations =
      typeof node.getAnimations === 'function' ? node.getAnimations() : [];
    await Promise.allSettled(animations.map((animation) => animation.finished));
  });
  return locator.evaluate((node) => {
    const scope = node.closest('[data-system]') ?? document.documentElement;
    const root = document.documentElement;
    const raw = (name: string): string =>
      getComputedStyle(scope).getPropertyValue(name).trim() ||
      getComputedStyle(root).getPropertyValue(name).trim();
    const probe = document.createElement('span');
    document.body.appendChild(probe);
    const resolve = (name: string): string => {
      probe.style.color = `hsl(${raw(name)})`;
      const color = getComputedStyle(probe).color;
      return color;
    };
    const tokens = {
      background: resolve('--background'),
      primary: resolve('--primary'),
      primaryForeground: resolve('--primary-foreground'),
      mutedForeground: resolve('--muted-foreground'),
    };
    probe.remove();
    const style = getComputedStyle(node);
    return {
      element: {
        background: style.backgroundColor,
        color: style.color,
        borderTopWidth: style.borderTopWidth,
      },
      tokens,
    };
  });
}

/**
 * Иконка заметки по стандарту: прозрачный фон, без рамки, цвет токена
 * состояния; для `row` допускается видимый квадрат 24 (десктоп) или 40
 * (телефон), для `compact` — 16.
 */
export async function expectNoteButtonStandard(
  locator: Locator,
  state: NoteState,
  options: { size?: 'row' | 'compact'; label?: string } = {},
): Promise<void> {
  const { size = 'row', label = 'иконка заметки' } = options;
  await expect(locator, label).toBeVisible();
  await expect(locator, `${label}: тип`).toHaveAttribute(
    'data-note-button',
    '',
  );
  await expect(locator, `${label}: состояние`).toHaveAttribute(
    'data-note-state',
    state,
  );

  const { element, tokens } = await readTone(locator);
  expect(element.background, `${label}: фон должен быть прозрачным`).toBe(
    'rgba(0, 0, 0, 0)',
  );
  expect(
    Number.parseFloat(element.borderTopWidth),
    `${label}: рамки быть не должно`,
  ).toBe(0);
  expect(element.color, `${label}: цвет иконки`).toBe(
    state === 'filled' ? tokens.primary : tokens.mutedForeground,
  );

  const box = await locator.boundingBox();
  expect(box, `${label}: геометрия`).not.toBeNull();
  const side = Math.round(box!.width);
  expect(Math.round(box!.height), `${label}: квадрат`).toBe(side);
  if (size === 'compact') {
    expect(side, `${label}: компактный квадрат 16`).toBe(16);
  } else {
    expect([24, 40], `${label}: ряд 24/40`).toContain(side);
  }
}

/**
 * Кнопка «Добавить» по стандарту: в просмотре — светлая outline
 * (`background` + рамка), в правке — акцентная (`primary` +
 * `primary-foreground`). `data-add-state` обязан совпадать с режимом.
 */
export async function expectAddButtonStandard(
  locator: Locator,
  state: AddState,
  label = 'кнопка «Добавить»',
): Promise<void> {
  await expect(locator, label).toBeVisible();
  await expect(locator, `${label}: тип`).toHaveAttribute('data-add-button', '');
  await expect(locator, `${label}: состояние`).toHaveAttribute(
    'data-add-state',
    state,
  );

  const { element, tokens } = await readTone(locator);
  if (state === 'edit') {
    expect(element.background, `${label}: фон правки`).toBe(tokens.primary);
    expect(element.color, `${label}: текст правки`).toBe(
      tokens.primaryForeground,
    );
    return;
  }
  expect(element.background, `${label}: светлый фон просмотра`).toBe(
    tokens.background,
  );
  expect(element.background, `${label}: не акцент`).not.toBe(tokens.primary);
  expect(
    Number.parseFloat(element.borderTopWidth),
    `${label}: рамка просмотра`,
  ).toBeGreaterThanOrEqual(1);
}
