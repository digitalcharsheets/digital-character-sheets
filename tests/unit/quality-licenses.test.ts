import { describe, expect, it } from 'vitest';

import {
  ATTRIBUTION,
  evaluateExpression,
  explainDenial,
  parseExpression,
} from '../../scripts/quality/licenses/policy.mjs';

describe('licenses: разбор SPDX-выражений', () => {
  it('разбирает простой идентификатор и WITH-исключение', () => {
    expect(parseExpression('MIT')).toMatchObject({ type: 'id', id: 'MIT' });
    expect(
      parseExpression('GPL-2.0-only WITH Classpath-exception-2.0'),
    ).toMatchObject({ type: 'id', exception: 'Classpath-exception-2.0' });
  });

  it('сообщает о незакрытой скобке и лишних токенах', () => {
    expect(() => parseExpression('(MIT OR')).toThrow();
    expect(() => parseExpression('MIT ISC')).toThrow();
  });
});

describe('licenses: политика', () => {
  it('пропускает permissive-лицензии', () => {
    for (const id of ['MIT', 'ISC', 'Apache-2.0', 'BSD-3-Clause', '0BSD']) {
      expect(evaluateExpression(id, 'pkg').ok).toBe(true);
    }
  });

  it('трактует OR как выбор допустимой ветки', () => {
    expect(evaluateExpression('(MIT OR CC0-1.0)', 'pkg').ok).toBe(true);
    expect(evaluateExpression('GPL-3.0-only OR MIT', 'pkg').ok).toBe(true);
    expect(evaluateExpression('GPL-3.0-only OR AGPL-3.0-only', 'pkg').ok).toBe(
      false,
    );
  });

  it('требует обе ветки для AND', () => {
    expect(evaluateExpression('MIT AND Zlib', 'pkg').ok).toBe(true);
    expect(evaluateExpression('MIT AND GPL-3.0-only', 'pkg').ok).toBe(false);
  });

  it('запрещает GPL и AGPL', () => {
    expect(evaluateExpression('GPL-2.0', 'pkg').ok).toBe(false);
    expect(evaluateExpression('AGPL-3.0-or-later', 'pkg').ok).toBe(false);
  });

  it('разрешает LGPL только нативным бинарникам sharp', () => {
    expect(
      evaluateExpression('LGPL-3.0-or-later', '@img/sharp-linux-x64').ok,
    ).toBe(true);
    expect(
      evaluateExpression(
        'Apache-2.0 AND LGPL-3.0-or-later',
        '@img/sharp-win32-x64',
      ).ok,
    ).toBe(true);
    expect(evaluateExpression('LGPL-3.0-or-later', 'left-pad').ok).toBe(false);
  });

  it('пропускает лицензии с обязательной атрибуцией, но помечает их', () => {
    for (const id of ['MPL-2.0', 'CC-BY-4.0']) {
      expect(ATTRIBUTION.has(id)).toBe(true);
      expect(evaluateExpression(id, 'pkg').ok).toBe(true);
    }
  });

  it('не пропускает неизвестные идентификаторы', () => {
    const result = evaluateExpression('UNKNOWN', 'pkg');
    expect(result.ok).toBe(false);
    expect(result.failing).toContain('UNKNOWN');
    expect(explainDenial('UNKNOWN')).toContain('allowlist');
  });

  it('не падает на мусорном выражении и объясняет отказ', () => {
    const result = evaluateExpression('MIT AND', 'pkg');
    expect(result.ok).toBe(false);
    expect(result.error).toBeTruthy();
    expect(explainDenial('GPL-3.0-only')).toContain('copyleft');
  });
});
