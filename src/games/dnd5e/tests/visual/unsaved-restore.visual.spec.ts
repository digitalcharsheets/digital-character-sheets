import { expect, test } from '@playwright/test';

import {
  gameCharacterId,
  openApp,
  prepare,
  sheetPath,
} from '../../../../../tests/visual/helpers';

/**
 * «Применить» старые несохранённые правки поверх более новой версии листа:
 * старый широкий патч из прошлой сессии (правка заклинания + попутный снимок
 * ячеек) не должен сбрасывать чужие уровни ячеек заклинаний. Поле, которое
 * сервер уже изменил, остаётся серверным; независимая старая правка
 * применяется.
 */
test.describe(
  'D&D: несохранённые правки и чужие уровни ячеек',
  {
    tag: '@plugin:dnd5e',
  },
  () => {
    test(
      'применение старого патча сохраняет новые уровни ячеек',
      { tag: '@desktop' },
      async ({ page, context }) => {
        await prepare(context);
        const seededId = gameCharacterId('dnd');
        const templateResponse = await page.request.get(
          `/api/characters/${seededId}`,
        );
        expect(templateResponse.status(), 'шаблон листа D&D').toBe(200);
        const template = (await templateResponse.json()) as Record<
          string,
          unknown
        >;
        const {
          id: _id,
          userId: _userId,
          rev: _rev,
          createdAt: _createdAt,
          updatedAt: _updatedAt,
          ...fields
        } = template;
        const oldSpells = [
          {
            id: 'sp-unsaved',
            name: 'Shield',
            level: 1,
            notes: '',
            prepared: true,
          },
        ];
        const oldSlots = { 1: { max: 2, current: 2 } };
        const createdResponse = await page.request.post('/api/characters', {
          data: {
            ...fields,
            name: 'Unsaved slots',
            characterClass: 'Wizard',
            level: 5,
            experiencePoints: 6500,
            isMulticlass: false,
            multiclasses: [],
            spells: oldSpells,
            spellSlots: oldSlots,
          },
        });
        expect(createdResponse.status(), 'создание временного листа D&D').toBe(
          201,
        );
        const created = (await createdResponse.json()) as {
          id: string;
          rev: number;
        };
        const baseRev = created.rev;

        // Другое устройство/окно тем временем подняло уровни ячеек.
        const newSlots = {
          1: { max: 4, current: 4 },
          2: { max: 3, current: 3 },
        };
        const external = await page.request.put(
          `/api/characters/${created.id}`,
          {
            data: { spellSlots: newSlots },
            headers: { 'If-Match': `"${baseRev}"` },
          },
        );
        expect(external.status(), 'чужое сохранение ячеек').toBe(200);

        // Старая запись с прошлой сессии: правилось только имя заклинания, а
        // ячейки попали в патч устаревшим снимком (так отправляла прежняя
        // версия секции заклинаний).
        const localName = 'Shield of Faith';
        await openApp(page, '/');
        await page.evaluate(
          async ({ id, rev, oldSpells, oldSlots, localName }) => {
            const user = JSON.parse(
              localStorage.getItem('digital_charsheets_user') ?? '{}',
            ) as { uid?: string };
            if (!user.uid) throw new Error('нет uid в localStorage');
            localStorage.setItem(
              `dcs:unsaved:v1:${user.uid}`,
              JSON.stringify([
                {
                  id,
                  page: 'page-old',
                  seq: 1,
                  data: {
                    spells: [{ ...oldSpells[0], name: localName }],
                    spellSlots: oldSlots,
                  },
                  base: { spells: oldSpells, spellSlots: oldSlots },
                  baseRev: rev,
                  savedAt: Date.now(),
                },
              ]),
            );
          },
          { id: created.id, rev: baseRev, oldSpells, oldSlots, localName },
        );

        await openApp(page, sheetPath(created.id));
        const banner = page.getByTestId('unsaved-restore-banner');
        await expect(banner).toBeVisible({ timeout: 15_000 });
        await banner.getByRole('button', { name: 'Apply' }).click();
        await expect(banner).toHaveCount(0);

        // Сервер: старая правка заклинания применилась, а чужие уровни ячеек
        // (1-й — 4, 2-й — 3) не сброшены к устаревшему снимку (1-й — 2).
        await expect
          .poll(
            async () =>
              page.evaluate(async (id) => {
                const saved = (await (
                  await fetch(`/api/characters/${id}`, { cache: 'no-store' })
                ).json()) as {
                  spells?: { name?: string }[];
                  spellSlots?: Record<string, { max: number; current: number }>;
                };
                return {
                  spell: saved.spells?.[0]?.name,
                  level1: saved.spellSlots?.['1'],
                  level2: saved.spellSlots?.['2'],
                };
              }, created.id),
            { timeout: 15_000 },
          )
          .toEqual({
            spell: localName,
            level1: { max: 4, current: 4 },
            level2: { max: 3, current: 3 },
          });

        // В интерфейсе у ячеек остались оба уровня: старый снимок оставил бы
        // только 1-й уровень с максимумом 2.
        await expect(
          page.getByLabel('Level 1: Slots Decrease').first(),
        ).toBeVisible();
        await expect(
          page.getByLabel('Level 2: Slots Decrease').first(),
        ).toBeVisible();
        await expect(
          page.getByText('Some old edits were not applied', { exact: false }),
        ).toHaveCount(0);
      },
    );
  },
);
