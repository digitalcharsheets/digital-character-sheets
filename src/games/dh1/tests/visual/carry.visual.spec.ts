import { expect, test } from '@playwright/test';

import {
  expectNoRawI18nKeys,
  gameCharacterId,
  openApp,
  prepare,
  screenshotElement,
  screenshotPage,
  sheetPath,
} from '../../../../../tests/visual/helpers';

/**
 * ─── LANDMARK: DH CARRY ZONE ───────────────────────────────────────────────
 * Зона «Груз» Dark Heresy 1-й редакции: шкала из трёх сегментов (броня /
 * оружие / инвентарь) в долях от Ноши, одна строка легенды, текущие четыре
 * карточки и поповер «Как считается» про SB/TB. Для seeded-фикстуры задаём
 * веса, дающие 38 из 45 кг, и проверяем обычное состояние, поповер и перегруз
 * 52 из 45. Веса возвращаются к исходным в finally — лист общий с другими
 * снимками.
 */

interface WeaponLike {
  name?: string;
  weight?: string;
  equipped?: boolean;
}

interface ArmorLike {
  weight?: string;
}

interface EquipmentLike {
  armor?: Record<string, ArmorLike | null>;
  weapons?: { melee?: WeaponLike[]; ranged?: WeaponLike[] };
}

interface InventoryLike {
  id: string;
  name: string;
  status?: string;
  quantity?: number;
  weight?: number;
  notes?: string;
}

interface CharacterLike {
  id: string;
  equipment?: EquipmentLike;
  inventory?: InventoryLike[];
}

type Edition = 'dh1';

interface Seed {
  armor: Record<string, string>;
  melee: Record<string, string>;
  ranged: Record<string, string>;
  inventory: Record<string, number>;
  extra: InventoryLike;
  /** Ожидаемые значения в поповере (характеристики — из фикстуры). */
  formula: {
    strength: string;
    toughness: string;
    bonuses: string;
  };
}

const SHOTS: Record<
  Edition,
  { normal: string; tooltip: string; overload: string }
> = {
  dh1: {
    normal: 'carry-dh1-normal-en.png',
    tooltip: 'carry-dh1-tooltip-en.png',
    overload: 'carry-dh1-overload-en.png',
  },
};

const ROUNDING: Record<Edition, { line: string; other: string }> = {
  dh1: {
    line: 'Lift and Push are rounded up to whole kilograms.',
    other: 'DH2',
  },
};

const SEEDS: Record<
  Edition,
  { segment: string; name: string; normal: Seed; overload: Seed }
> = {
  dh1: {
    segment: 'dh',
    name: 'Dark Heresy 1e',
    normal: {
      armor: {
        Head: '2',
        Body: '4',
        'Left arm': '1.5',
        'Right arm': '1.5',
        'Left leg': '1.5',
        'Right leg': '1.5',
      },
      melee: { 'Mono-sword': '3' },
      ranged: { Laspistol: '2', 'Hunting rifle': '5' },
      inventory: {
        'Data-slate': 1,
        'Lho-sticks': 0.5,
        'Sanctioned psykana seal': 0.5,
      },
      extra: {
        id: 'carry-rations',
        name: 'Rations',
        status: 'default',
        quantity: 1,
        weight: 19,
        notes: '',
      },
      formula: { strength: '32', toughness: '43', bonuses: 'SB 3 + TB 4 = 7' },
    },
    overload: {
      armor: {
        Head: '3',
        Body: '6',
        'Left arm': '1',
        'Right arm': '1',
        'Left leg': '1.5',
        'Right leg': '1.5',
      },
      melee: { 'Mono-sword': '4' },
      ranged: { Laspistol: '5', 'Hunting rifle': '5' },
      inventory: {
        'Data-slate': 1,
        'Lho-sticks': 0.5,
        'Sanctioned psykana seal': 0.5,
      },
      extra: {
        id: 'carry-rations',
        name: 'Rations',
        status: 'default',
        quantity: 1,
        weight: 27,
        notes: '',
      },
      formula: { strength: '32', toughness: '43', bonuses: 'SB 3 + TB 4 = 7' },
    },
  },
};

function seedPayload(
  original: CharacterLike,
  seed: Seed,
): { equipment: EquipmentLike; inventory: InventoryLike[] } {
  const equipment = structuredClone(original.equipment ?? {});
  for (const [slot, weight] of Object.entries(seed.armor)) {
    const piece = equipment.armor?.[slot];
    if (!piece) throw new Error(`нет слота брони ${slot}`);
    piece.weight = weight;
  }
  for (const kind of ['melee', 'ranged'] as const) {
    for (const weapon of equipment.weapons?.[kind] ?? []) {
      const weight = seed[kind][weapon.name ?? ''];
      if (weight !== undefined) weapon.weight = weight;
    }
  }
  const inventory = (original.inventory ?? []).map((item) => ({
    ...item,
    ...(item.name in seed.inventory
      ? { weight: seed.inventory[item.name] }
      : {}),
  }));
  inventory.push({ ...seed.extra });
  return { equipment, inventory };
}

async function restore(
  page: import('@playwright/test').Page,
  id: string,
  original: CharacterLike,
) {
  const response = await page.request.put(`/api/characters/${id}`, {
    headers: { 'If-Match': '*' },
    data: {
      equipment: original.equipment,
      inventory: original.inventory,
    },
  });
  expect(response.status(), 'возврат весов груза').toBe(200);
}

test.describe('зона «Груз» DH1', { tag: '@plugin:dh1' }, () => {
  for (const edition of ['dh1'] as const) {
    const config = SEEDS[edition];

    test(
      `${config.name}: шкала груза, легенда, подсказка и перегруз`,
      { tag: ['@fast', '@desktop'] },
      async ({ page, context }) => {
        await prepare(context, { language: 'en', theme: 'dark' });
        const id = gameCharacterId(config.segment);
        const list = (await (
          await page.request.get('/api/characters')
        ).json()) as CharacterLike[];
        const original = list.find((entry) => entry.id === id);
        expect(original, 'персонаж фикстуры найден').toBeTruthy();

        try {
          // ── Обычное состояние: 38 / 45 кг (12 + 5 + 21).
          const normal = seedPayload(original!, config.normal);
          let response = await page.request.put(`/api/characters/${id}`, {
            headers: { 'If-Match': '*' },
            data: normal,
          });
          expect(response.status(), 'подготовка весов груза').toBe(200);

          await openApp(page, sheetPath(id));
          const carry = page
            .locator('[data-testid="carry-summary"]:visible')
            .first();
          await expect(carry).toBeVisible();
          await expectNoRawI18nKeys(page, `груз ${edition} (en)`);

          // Бар и легенда: три сегмента и запас, а не дублирующие карточки.
          const bar = carry.getByTestId('carry-bar');
          await expect(bar).toBeVisible();
          await expect(bar).toHaveAttribute(
            'aria-label',
            /armour 12 kg, weapons 5 kg, inventory 21 kg of 45 kg/,
          );
          await expect(carry.getByTestId('carry-legend-armor')).toContainText(
            'Armour 12 kg',
          );
          await expect(carry.getByTestId('carry-legend-weapons')).toContainText(
            'Weapons 5 kg',
          );
          await expect(
            carry.getByTestId('carry-legend-inventory'),
          ).toContainText('Inventory 21 kg');
          await expect(carry.getByTestId('carry-legend-free')).toContainText(
            'Free 7 kg',
          );
          await expect(carry.getByTestId('carry-marker')).toHaveCount(0);
          await expect(carry.getByTestId('carry-over-zone')).toHaveCount(0);
          await expect(carry).not.toContainText('Encumbered');
          // «Модификаторы» — ручная заметка, и это написано рядом с полем.
          await expect(carry).toContainText(
            'Manual note; does not affect calculations.',
          );
          // Состав веса живёт только в поповере «Как считается».
          await expect(carry).not.toContainText('Total weight:');

          // Доли сегментов — от Ноши: 12/45, 5/45, 21/45.
          const widths = await bar.evaluate((element) => {
            const barRect = element.getBoundingClientRect();
            const width = (kind: string) => {
              const segment = element.querySelector(
                `[data-carry-segment="${kind}"]`,
              ) as HTMLElement;
              return segment.getBoundingClientRect().width / barRect.width;
            };
            return {
              armor: width('armor'),
              weapons: width('weapons'),
              inventory: width('inventory'),
            };
          });
          expect(widths.armor).toBeCloseTo(12 / 45, 3);
          expect(widths.weapons).toBeCloseTo(5 / 45, 3);
          expect(widths.inventory).toBeCloseTo(21 / 45, 3);

          await screenshotElement(carry, SHOTS[edition].normal);

          // ── Поповер «Как считается»: характеристики, формула, редакции.
          await carry.getByTestId('carry-info').click();
          const info = page.getByTestId('carry-info-content');
          await expect(info).toBeVisible();
          await expect(info).toContainText('How it works');
          // Состав веса — в поповере: инвентарь × количество + броня + оружие.
          await expect(info).toContainText(
            'Total weight: inventory rows (weight × quantity; “lost” rows excluded) + all filled armour slots + equipped weapons. An empty weight field counts as 0.',
          );
          await expect(info).toContainText(
            'Carry, Lift and Push come from the Strength and Toughness bonus table',
          );
          await expect(info).toContainText('Strength bonus');
          await expect(info).toContainText(
            `Strength ${config.normal.formula.strength} → 3`,
          );
          await expect(info).toContainText('Toughness bonus');
          await expect(info).toContainText(
            `Toughness ${config.normal.formula.toughness} → 4`,
          );
          await expect(info).toContainText(
            `${config.normal.formula.bonuses} → Carry 45 · Lift 90 · Push 180 kg`,
          );
          // Внутри редакции — только её правило, без упоминания соседней.
          await expect(info).toContainText(ROUNDING[edition].line);
          await expect(info).not.toContainText(ROUNDING[edition].other);
          await screenshotPage(page, SHOTS[edition].tooltip);

          // ── Перегруз: 52 / 45 кг (14 + 9 + 29), риска Ноши и штриховка.
          await page.keyboard.press('Escape');
          const overload = seedPayload(original!, config.overload);
          response = await page.request.put(`/api/characters/${id}`, {
            headers: { 'If-Match': '*' },
            data: overload,
          });
          expect(response.status(), 'подготовка перегруза').toBe(200);
          await page.reload();
          await page.waitForLoadState('networkidle');

          const overCarry = page
            .locator('[data-testid="carry-summary"]:visible')
            .first();
          await expect(overCarry).toBeVisible();
          await expect(overCarry).toContainText('Encumbered');
          await expect(
            overCarry.getByTestId('carry-legend-armor'),
          ).toContainText('Armour 14 kg');
          await expect(
            overCarry.getByTestId('carry-legend-weapons'),
          ).toContainText('Weapons 9 kg');
          await expect(
            overCarry.getByTestId('carry-legend-inventory'),
          ).toContainText('Inventory 29 kg');
          await expect(
            overCarry.getByTestId('carry-legend-free'),
          ).toContainText('Overload +7 kg');
          await expect(overCarry.getByTestId('carry-over-zone')).toBeVisible();
          const marker = overCarry.getByTestId('carry-marker');
          await expect(marker).toBeVisible();
          // Риска стоит на 45 / 52 длины шкалы, а не на 100%.
          const markerLeft = await marker.evaluate((element) => {
            const pct = element.style.left;
            return Number.parseFloat(pct);
          });
          expect(markerLeft).toBeCloseTo((45 / 52) * 100, 1);
          await screenshotElement(overCarry, SHOTS[edition].overload);
        } finally {
          await restore(page, id, original!);
        }
      },
    );
  }
});
