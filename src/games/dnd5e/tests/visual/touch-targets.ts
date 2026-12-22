import { expect, type Locator } from '@playwright/test';

/**
 * ─── LANDMARK: DND TOUCH TARGETS ───────────────────────────────────────────
 * Проверка тач-целей листа D&D на телефоне (UI-43). Норматив проекта:
 * 44 px для основных действий, 40 px — минимум для плотных, 32 px — дефект.
 * На листе плотные иконки и квадраты чекбоксов остаются 16–20 px, но зона
 * нажатия (сам бокс кнопки или обёртка-label чекбокса) обязана быть 40×40.
 *
 * Из проверки исключены выключенные контролы и служебные пипсы ячеек
 * заклинаний: они `disabled` и не являются целью нажатия. Шапка и рейл
 * секций живут в хосте (`header.tsx`/`CompactSidebar`) и проверяются
 * отдельными сценариями.
 */

export interface SmallTouchTarget {
  control: string;
  width: number;
  height: number;
}

const MIN_TOUCH = 40;

/** Видимые включённые контролы внутри области, чья зона нажатия < 40×40. */
export async function smallTouchTargets(
  scope: Locator,
): Promise<SmallTouchTarget[]> {
  return scope.evaluate((root, minimum) => {
    const isRendered = (el: Element): boolean => {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return false;
      const style = getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden';
    };
    const describe = (el: Element): string => {
      const name =
        el.getAttribute('aria-label') ||
        el.getAttribute('title') ||
        el.textContent?.replace(/\s+/g, ' ').trim().slice(0, 40) ||
        '';
      const role = el.getAttribute('role');
      return `${el.tagName.toLowerCase()}${role ? `[role=${role}]` : ''} «${name}»`;
    };

    const controls = root.querySelectorAll<HTMLElement>(
      'button, input, textarea, select, a[href], [role="combobox"], [role="checkbox"]',
    );
    const seen = new Set<Element>();
    const small: { control: string; width: number; height: number }[] = [];
    for (const el of controls) {
      if (seen.has(el)) continue;
      seen.add(el);
      if (
        el.hasAttribute('disabled') ||
        el.getAttribute('aria-disabled') === 'true'
      ) {
        continue;
      }
      if (!isRendered(el)) continue;
      // Чекбокс листа: квадрат 16 px остаётся визуально плотным, а нажатие
      // принимает обёртка-label 40×40 (см. kit/sheet-checkbox).
      const target =
        el.getAttribute('role') === 'checkbox'
          ? (el.closest('label') ?? el)
          : el;
      const rect = target.getBoundingClientRect();
      if (rect.width < minimum || rect.height < minimum) {
        small.push({
          control: describe(el),
          width: Math.round(rect.width * 10) / 10,
          height: Math.round(rect.height * 10) / 10,
        });
      }
    }
    return small;
  }, MIN_TOUCH);
}

/** Падает со списком контролов, не дотягивающих до 40×40 на телефоне. */
export async function expectTouchTargets(
  scope: Locator,
  label: string,
): Promise<void> {
  const box = await scope.boundingBox();
  expect(box, `${label}: область проверки видна`).not.toBeNull();
  const small = await smallTouchTargets(scope);
  expect(
    small,
    `${label}: контролы с зоной нажатия меньше ${MIN_TOUCH}×${MIN_TOUCH} px`,
  ).toEqual([]);
}
