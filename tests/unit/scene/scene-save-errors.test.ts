import { describe, expect, it } from 'vitest';

import {
  sceneSaveErrorKey,
  type SceneSaveErrorInfo,
} from '@/components/scene/scene-save-errors';
import { translations } from '@/lib/i18n/translations';

/**
 * Маппинг машинных кодов отказа PATCH сцены в ключи словаря. `use-scene-save`
 * передаёт `{reason, code}` из 409, `handleSaveError` показывает только
 * заголовок: ключи раскладки обязаны быть без `{vars}`, иначе тост покажет
 * плейсхолдеры как есть.
 */

describe('sceneSaveErrorKey: коды раскладки', () => {
  const layoutCases: Array<[string, string]> = [
    ['resize_no_space', 'scenes.layoutErrorResizeNoSpace'],
    ['scene_out_of_canvas', 'scenes.layoutErrorSceneOutOfCanvasGeneric'],
    ['placement_overlap', 'scenes.layoutErrorOverlap'],
    ['no_free_space', 'scenes.layoutErrorNoSpace'],
    ['grid_mismatch', 'scenes.layoutErrorGrid'],
    ['background_mismatch', 'scenes.layoutErrorBackground'],
  ];

  it.each(layoutCases)('layout_conflict с code %s → %s', (code, key) => {
    expect(sceneSaveErrorKey({ reason: 'layout_conflict', code })).toBe(key);
  });

  it('ключи раскладки есть в обеих локалях и без {vars}: тост показывает только заголовок', () => {
    for (const [code] of layoutCases) {
      const key = sceneSaveErrorKey({ reason: 'layout_conflict', code });
      expect(translations.en[key], `en ${key}`).toBeTruthy();
      expect(translations.ru[key], `ru ${key}`).toBeTruthy();
      expect(translations.en[key]).not.toContain('{');
      expect(translations.ru[key]).not.toContain('{');
    }
  });

  it('код из broken_reference с тем же нарушением тоже получает понятный текст', () => {
    // `getPartyLayout` отдаёт broken_reference с кодом нарушения сохранённой
    // раскладки; сообщение по коду остаётся верным и там.
    expect(
      sceneSaveErrorKey({
        reason: 'broken_reference',
        code: 'placement_overlap',
      }),
    ).toBe('scenes.layoutErrorOverlap');
  });

  it('неизвестный код layout_conflict падает в общую ошибку сцены', () => {
    expect(
      sceneSaveErrorKey({ reason: 'layout_conflict', code: 'unknown_code' }),
    ).toBe('scenes.saveError');
    expect(sceneSaveErrorKey({ reason: 'layout_conflict' })).toBe(
      'scenes.saveError',
    );
  });
});

describe('sceneSaveErrorKey: порталы и прежние причины', () => {
  const portalCases: Array<[string, string]> = [
    ['portal_target_unknown', 'scenes.portalTargetMissing'],
    ['portal_target_mismatch', 'scenes.portalTargetMismatch'],
    ['portal_target_self', 'scenes.portalTargetSelf'],
    ['portal_on_non_location', 'scenes.portalOnNonLocation'],
  ];

  it.each(portalCases)('портал %s → %s', (code, key) => {
    expect(sceneSaveErrorKey({ reason: 'layout_conflict', code })).toBe(key);
  });

  it('причины без кода маппятся как раньше', () => {
    const cases: Array<[SceneSaveErrorInfo | undefined, string]> = [
      [{ reason: 'over_limits' }, 'scenes.overLimits'],
      [{ reason: 'quota_exceeded' }, 'scenes.overLimits'],
      [{ reason: 'empty_text' }, 'scenes.saveEmptyText'],
      [{ reason: 'invalid_scene' }, 'scenes.saveInvalid'],
      [{ reason: 'rev_mismatch' }, 'scenes.saveError'],
      [{}, 'scenes.saveError'],
      [undefined, 'scenes.saveError'],
    ];
    for (const [info, key] of cases) {
      expect(sceneSaveErrorKey(info)).toBe(key);
    }
  });
});
