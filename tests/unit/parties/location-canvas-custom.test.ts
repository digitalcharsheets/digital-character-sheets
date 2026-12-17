import { describe, expect, it } from 'vitest';

import {
  canvasSideLimit,
  isCustomCanvasSideValid,
  isPresetLocationCanvas,
  LOCATION_CANVAS_CUSTOM_MAX,
  LOCATION_CANVAS_MAX,
  LOCATION_CANVAS_MIN,
  parseCanvasSideText,
  parseLocationCanvasInput,
  validateLocationCanvasInput,
} from '@/lib/parties';

/**
 * Свой размер холста локации: UI-предел 150 клеток на сторону при
 * техническом максимуме 480 для старых записей/импорта/API. Легаси-сторона
 * больше 150 сохраняется как есть и может только уменьшаться.
 */

describe('UI-предел стороны холста', () => {
  it('150 на сторону, технический максимум остаётся 480', () => {
    expect(LOCATION_CANVAS_MIN).toBe(8);
    expect(LOCATION_CANVAS_CUSTOM_MAX).toBe(150);
    expect(LOCATION_CANVAS_MAX).toBe(480);
    expect(canvasSideLimit()).toBe(150);
    expect(canvasSideLimit(undefined)).toBe(150);
    expect(canvasSideLimit(8)).toBe(150);
    expect(canvasSideLimit(150)).toBe(150);
    expect(canvasSideLimit(200)).toBe(200);
    expect(canvasSideLimit(480)).toBe(480);
    // Выше технического максимума предел не поднимается.
    expect(canvasSideLimit(600)).toBe(480);
    expect(canvasSideLimit(Number.NaN)).toBe(150);
  });

  it('isCustomCanvasSideValid: создание — целое 8…150', () => {
    expect(isCustomCanvasSideValid(8)).toBe(true);
    expect(isCustomCanvasSideValid(96)).toBe(true);
    expect(isCustomCanvasSideValid(150)).toBe(true);
    expect(isCustomCanvasSideValid(7)).toBe(false);
    expect(isCustomCanvasSideValid(151)).toBe(false);
    expect(isCustomCanvasSideValid(12.5)).toBe(false);
    expect(isCustomCanvasSideValid(0)).toBe(false);
    expect(isCustomCanvasSideValid(-8)).toBe(false);
    expect(isCustomCanvasSideValid('60')).toBe(false);
    expect(isCustomCanvasSideValid(null)).toBe(false);
    expect(isCustomCanvasSideValid(Number.NaN)).toBe(false);
  });

  it('легаси-сторона >150 сохраняется и не растёт', () => {
    expect(isCustomCanvasSideValid(200, 200)).toBe(true);
    expect(isCustomCanvasSideValid(150, 200)).toBe(true);
    expect(isCustomCanvasSideValid(201, 200)).toBe(false);
    // Предел считается по каждой стороне отдельно: легаси-ширина не
    // разрешает увеличить вторую сторону сверх 150.
    expect(isCustomCanvasSideValid(151, 100)).toBe(false);
    expect(isCustomCanvasSideValid(150, 100)).toBe(true);
    expect(isCustomCanvasSideValid(480, 480)).toBe(true);
    expect(isCustomCanvasSideValid(481, 480)).toBe(false);
  });
});

describe('validateLocationCanvasInput', () => {
  it('создание: 8×8, 96×80 и 150×150 ok; 7/151 invalid', () => {
    expect(validateLocationCanvasInput(8, 8)).toBe('ok');
    expect(validateLocationCanvasInput(96, 80)).toBe('ok');
    expect(validateLocationCanvasInput(150, 150)).toBe('ok');
    expect(validateLocationCanvasInput(7, 32)).toBe('invalid');
    expect(validateLocationCanvasInput(32, 7)).toBe('invalid');
    expect(validateLocationCanvasInput(151, 32)).toBe('invalid');
    expect(validateLocationCanvasInput(32, 151)).toBe('invalid');
    expect(validateLocationCanvasInput(151, 151)).toBe('invalid');
    // Нецелые и нечисловые значения не проходят.
    expect(validateLocationCanvasInput(96.5, 80)).toBe('invalid');
    expect(validateLocationCanvasInput(96, 80.5)).toBe('invalid');
    expect(validateLocationCanvasInput(Number.NaN, 80)).toBe('invalid');
    expect(validateLocationCanvasInput('96', 80)).toBe('invalid');
    // `null`/`undefined` initial — создание.
    expect(validateLocationCanvasInput(150, 150, null)).toBe('ok');
    expect(validateLocationCanvasInput(151, 150, null)).toBe('invalid');
    expect(validateLocationCanvasInput(150, 150, undefined)).toBe('ok');
  });

  it('редактирование 200×100: сторона ≤ initial, вторая — ≤150', () => {
    const initial = { cols: 200, rows: 100 };
    expect(validateLocationCanvasInput(200, 100, initial)).toBe('ok');
    expect(validateLocationCanvasInput(180, 100, initial)).toBe('ok');
    expect(validateLocationCanvasInput(150, 100, initial)).toBe('ok');
    expect(validateLocationCanvasInput(120, 120, initial)).toBe('ok');
    // Ширина выше исходной легаси-стороны запрещена.
    expect(validateLocationCanvasInput(201, 100, initial)).toBe('invalid');
    // Высота выше 150 и выше исходной 100 запрещена.
    expect(validateLocationCanvasInput(200, 151, initial)).toBe('invalid');
    expect(validateLocationCanvasInput(180, 151, initial)).toBe('invalid');
    expect(validateLocationCanvasInput(7, 100, initial)).toBe('invalid');
    expect(validateLocationCanvasInput(200, 7, initial)).toBe('invalid');
  });

  it('редактирование обычного холста: до 150, увеличивать можно, 151 нельзя', () => {
    const initial = { cols: 72, rows: 48 };
    expect(validateLocationCanvasInput(72, 48, initial)).toBe('ok');
    expect(validateLocationCanvasInput(100, 90, initial)).toBe('ok');
    expect(validateLocationCanvasInput(150, 150, initial)).toBe('ok');
    expect(validateLocationCanvasInput(151, 48, initial)).toBe('invalid');
    expect(validateLocationCanvasInput(72, 151, initial)).toBe('invalid');
    expect(validateLocationCanvasInput(72, 48.5, initial)).toBe('invalid');
  });

  it('легаси 480×32: ширина до 480, но не выше; высота до 150', () => {
    const initial = { cols: 480, rows: 32 };
    expect(validateLocationCanvasInput(480, 32, initial)).toBe('ok');
    expect(validateLocationCanvasInput(481, 32, initial)).toBe('invalid');
    expect(validateLocationCanvasInput(480, 150, initial)).toBe('ok');
    expect(validateLocationCanvasInput(480, 151, initial)).toBe('invalid');
  });
});

describe('текстовые поля и пресеты', () => {
  it('parseCanvasSideText: только целое; пустое, дробное, знак и мусор — null', () => {
    expect(parseCanvasSideText('8')).toBe(8);
    expect(parseCanvasSideText(' 96 ')).toBe(96);
    expect(parseCanvasSideText('060')).toBe(60);
    expect(parseCanvasSideText('')).toBeNull();
    expect(parseCanvasSideText('   ')).toBeNull();
    expect(parseCanvasSideText('12.5')).toBeNull();
    expect(parseCanvasSideText('-8')).toBeNull();
    expect(parseCanvasSideText('+8')).toBeNull();
    expect(parseCanvasSideText('1e2')).toBeNull();
    expect(parseCanvasSideText('abc')).toBeNull();
    expect(parseCanvasSideText('99999999999999999999')).toBeNull();
  });

  it('parseLocationCanvasInput: пара строк или null', () => {
    expect(parseLocationCanvasInput('96', '80')).toEqual({
      cols: 96,
      rows: 80,
    });
    expect(parseLocationCanvasInput('', '80')).toBeNull();
    expect(parseLocationCanvasInput('96', '')).toBeNull();
    expect(parseLocationCanvasInput('96', '80.5')).toBeNull();
    // Диапазон здесь не проверяется: это делает validateLocationCanvasInput.
    expect(parseLocationCanvasInput('151', '7')).toEqual({
      cols: 151,
      rows: 7,
    });
  });

  it('isPresetLocationCanvas: только 48×32 и 72×48', () => {
    expect(isPresetLocationCanvas(48, 32)).toBe(true);
    expect(isPresetLocationCanvas(72, 48)).toBe(true);
    expect(isPresetLocationCanvas(60, 40)).toBe(false);
    expect(isPresetLocationCanvas(150, 150)).toBe(false);
  });
});
