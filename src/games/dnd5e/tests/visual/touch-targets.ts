import { expect, type Locator } from '@playwright/test';

/**
 * ─── LANDMARK: DND TOUCH TARGETS ───────────────────────────────────────────
 * Проверка тач-целей листа D&D на телефоне (UI-43) и стандарта счётчиков
 * «−/+». Норматив проекта: 44 px для основных действий, 40 px — минимум для
 * плотных, 32 px — дефект. На листе плотные иконки и квадраты чекбоксов
 * остаются 16–20 px, но зона нажатия (сам бокс кнопки или обёртка-label
 * чекбокса) обязана быть 40×40. Исключение — компактная `NoteButton`
 * (16 px в ячейке): её 32×32 зону нажатия даёт псевдоэлемент, и в листе
 * спутника она встречается на телефоне, хотя секции там рендерятся без
 * phone-флага.
 *
 * Из проверки тач-целей исключены выключенные контролы и служебные пипсы
 * ячеек заклинаний: они `disabled` и не являются целью нажатия. Шапка и рейл
 * секций живут в хосте (`header.tsx`/`CompactSidebar`) и проверяются
 * отдельными сценариями.
 */

export interface SmallTouchTarget {
  control: string;
  width: number;
  height: number;
  /** Норма для этого контрола: 40 для обычных, 32 для компактной заметки. */
  minimum: number;
}

const MIN_TOUCH = 40;
const COMPACT_NOTE_TOUCH = 32;

/**
 * Видимые включённые контролы внутри области, чья зона нажатия меньше
 * нормы (40×40; компактная заметка — 32×32).
 */
export async function smallTouchTargets(
  scope: Locator,
): Promise<SmallTouchTarget[]> {
  return scope.evaluate(
    (root, limits) => {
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
      const small: {
        control: string;
        width: number;
        height: number;
        minimum: number;
      }[] = [];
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
        let width = rect.width;
        let height = rect.height;
        let required = limits.touch;
        // Компактная заметка: сам квадрат 16 px, зону 32×32 расширяет
        // псевдоэлемент `::before` (см. `src/components/ui/note-button.tsx`).
        if (el.hasAttribute('data-note-button') && rect.width <= 20) {
          const before = getComputedStyle(el, '::before');
          if (before.content !== 'none' && before.content !== 'normal') {
            width = Math.max(width, Number.parseFloat(before.width) || 0);
            height = Math.max(height, Number.parseFloat(before.height) || 0);
          }
          required = limits.compactNote;
        }
        if (width < required || height < required) {
          small.push({
            control: describe(el),
            width: Math.round(width * 10) / 10,
            height: Math.round(height * 10) / 10,
            minimum: required,
          });
        }
      }
      return small;
    },
    { touch: MIN_TOUCH, compactNote: COMPACT_NOTE_TOUCH },
  );
}

/**
 * Падает со списком контролов, не дотягивающих до нормы на телефоне:
 * 40×40 для обычных и 32×32 для компактной заметки.
 */
export async function expectTouchTargets(
  scope: Locator,
  label: string,
): Promise<void> {
  const box = await scope.boundingBox();
  expect(box, `${label}: область проверки видна`).not.toBeNull();
  const small = await smallTouchTargets(scope);
  expect(
    small,
    `${label}: контролы с зоной нажатия меньше нормы (${MIN_TOUCH}×${MIN_TOUCH}; компактная заметка ${COMPACT_NOTE_TOUCH}×${COMPACT_NOTE_TOUCH})`,
  ).toEqual([]);
}

/**
 * ─── LANDMARK: DND STEPPER STANDARD ────────────────────────────────────────
 * Единый счётчик «−/+» на листе: наружная кнопка 24×24 на десктопе и 40×40
 * на телефоне (`icon-xs-touch`), видимый квадрат `[data-stepper-visual]` —
 * 24×24 на любой ширине, иконка внутри — 16×16. Иконку задаёт база `Button`
 * (`[&_svg]:size-4`), поэтому тест фиксирует фактическую геометрию, а не
 * классы разметки. Размеры считает только живой браузер, поэтому проверка
 * живёт в visual-слое.
 */

const STEPPER_VISUAL = 24;
const STEPPER_ICON = 16;

export type StepperStandardHit = 24 | 40;

export interface StepperViolation {
  control: string;
  part: 'hit' | 'visual' | 'icon';
  expected: { width: number; height: number };
  actual: { width: number; height: number } | null;
}

/**
 * Кнопки степпера внутри области, разошедшиеся со стандартом. Скрытые
 * секции пропускаются, выключенные кнопки проверяются: стандарт задаёт
 * геометрию, а не доступность.
 */
export async function stepperStandardViolations(
  scope: Locator,
  expectedHit: StepperStandardHit,
): Promise<{ count: number; violations: StepperViolation[] }> {
  return scope.evaluate(
    (root, expected) => {
      const round = (value: number) => Math.round(value * 10) / 10;
      const box = (element: Element) => {
        const rect = element.getBoundingClientRect();
        return { width: round(rect.width), height: round(rect.height) };
      };
      const differs = (
        actual: { width: number; height: number },
        side: number,
      ) =>
        Math.abs(actual.width - side) > 0.5 ||
        Math.abs(actual.height - side) > 0.5;
      const isRendered = (element: Element) => {
        const rect = element.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return false;
        const style = getComputedStyle(element);
        return style.display !== 'none' && style.visibility !== 'hidden';
      };
      const describe = (element: Element) => {
        const name =
          element.getAttribute('aria-label') ||
          element.getAttribute('title') ||
          element.textContent?.replace(/\s+/g, ' ').trim().slice(0, 40) ||
          '';
        return `button «${name}»`;
      };

      const controls = [...root.querySelectorAll<HTMLElement>('button')].filter(
        (button) => button.querySelector('[data-stepper-visual]'),
      );
      const rendered = controls.filter(isRendered);
      const violations: StepperViolation[] = [];
      for (const button of rendered) {
        const control = describe(button);
        const hit = box(button);
        if (differs(hit, expected.hit)) {
          violations.push({
            control,
            part: 'hit',
            expected: { width: expected.hit, height: expected.hit },
            actual: hit,
          });
        }
        const visual = button.querySelector<HTMLElement>(
          '[data-stepper-visual]',
        );
        if (!visual) {
          violations.push({
            control,
            part: 'visual',
            expected: { width: expected.visual, height: expected.visual },
            actual: null,
          });
          continue;
        }
        const visualBox = box(visual);
        if (differs(visualBox, expected.visual)) {
          violations.push({
            control,
            part: 'visual',
            expected: { width: expected.visual, height: expected.visual },
            actual: visualBox,
          });
        }
        const icon = visual.querySelector('svg');
        if (!icon) {
          violations.push({
            control,
            part: 'icon',
            expected: { width: expected.icon, height: expected.icon },
            actual: null,
          });
          continue;
        }
        const iconBox = box(icon);
        if (differs(iconBox, expected.icon)) {
          violations.push({
            control,
            part: 'icon',
            expected: { width: expected.icon, height: expected.icon },
            actual: iconBox,
          });
        }
      }
      return { count: rendered.length, violations };
    },
    { hit: expectedHit, visual: STEPPER_VISUAL, icon: STEPPER_ICON },
  );
}

/**
 * Падает, если в области нет кнопок степпера или хоть одна разошлась со
 * стандартом: наружная зона `expectedHit`, видимый квадрат 24, иконка 16.
 */
export async function expectStepperStandard(
  scope: Locator,
  label: string,
  expectedHit: StepperStandardHit,
  options: { minControls?: number } = {},
): Promise<void> {
  const { minControls = 1 } = options;
  const { count, violations } = await stepperStandardViolations(
    scope,
    expectedHit,
  );
  expect(
    count,
    `${label}: кнопок степпера с [data-stepper-visual]`,
  ).toBeGreaterThanOrEqual(minControls);
  expect(
    violations,
    `${label}: стандарт степпера — наружная зона ${expectedHit}×${expectedHit}, видимый квадрат ${STEPPER_VISUAL}×${STEPPER_VISUAL}, иконка ${STEPPER_ICON}×${STEPPER_ICON}`,
  ).toEqual([]);
}
