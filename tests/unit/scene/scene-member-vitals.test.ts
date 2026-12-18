import { describe, expect, it } from 'vitest';

import {
  runTokenHp,
  sceneMemberVitalsFromRoster,
} from '@/components/scene/scene-member-vitals';
import type { SceneRosterEntry } from '@/components/scene/scene-roster';
import type { SceneToken } from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE MEMBER VITALS ────────────────────────────────────────
 * Чистые правила живых HP: ростер → карта `characterId → HP`, и HP токена
 * для списка/панели ведения. Источник — витрина листа в ростере; ручные
 * виталии остаются fallback'ом и прежним поведением несвязанных токенов.
 */

function rosterEntry(
  overrides: Partial<SceneRosterEntry> = {},
): SceneRosterEntry {
  return {
    memberId: 'm_1',
    memberColor: '#0B7285',
    characterId: 'ch_1',
    characterName: 'Mira Voss',
    kind: 'pc',
    available: true,
    ...overrides,
  };
}

const MANUAL = { current: 9, max: 18 };

function token(overrides: Partial<SceneToken> = {}): SceneToken {
  return {
    id: 'tk_1',
    kind: 'pc',
    label: 'Mira Voss',
    x: 1,
    y: 1,
    size: 1,
    visible: true,
    showHp: true,
    ...overrides,
  };
}

describe('scene: карта HP из ростера', () => {
  it('строит characterId → HP по healthVitalId и пропускает листы без HP', () => {
    const map = sceneMemberVitalsFromRoster([
      rosterEntry({
        summary: {
          healthVitalId: 'wounds',
          vitals: [
            { id: 'wounds', value: '4/7' },
            { id: 'hp', value: '99/99' },
          ],
        },
      }),
      rosterEntry({
        memberId: 'm_2',
        characterId: 'ch_2',
        characterName: 'Kael Rourke',
        summary: {
          healthVitalId: 'hp',
          vitals: [{ id: 'hp', value: '38/45' }],
        },
      }),
    ]);

    expect(map).toEqual({
      ch_1: { current: 4, max: 7 },
      ch_2: { current: 38, max: 45 },
    });
  });

  it('available:false, mode summary (без summary) и нечисловой HP не дают записи', () => {
    const map = sceneMemberVitalsFromRoster([
      rosterEntry({ characterId: 'ch_card', available: false }),
      rosterEntry({ memberId: 'm_2', characterId: 'ch_mode' }),
      rosterEntry({
        memberId: 'm_3',
        characterId: 'ch_bad',
        summary: { healthVitalId: 'hp', vitals: [{ id: 'hp', value: '—' }] },
      }),
      rosterEntry({
        memberId: 'm_4',
        characterId: 'ch_ok',
        summary: { healthVitalId: 'hp', vitals: [{ id: 'hp', value: '7/10' }] },
      }),
    ]);

    expect(map).toEqual({ ch_ok: { current: 7, max: 10 } });
  });

  it('пустой ростер даёт пустую карту, а не undefined', () => {
    expect(sceneMemberVitalsFromRoster([])).toEqual({});
  });
});

describe('scene: HP токена для списков ведения', () => {
  const live = { ch_1: { current: 38, max: 45 } };

  it('несвязанный токен показывает ручные виталии как раньше, даже при showHp:false', () => {
    expect(
      runTokenHp(token({ showHp: false, manualVitals: MANUAL }), live),
    ).toEqual(MANUAL);
    expect(runTokenHp(token({ manualVitals: MANUAL }))).toEqual(MANUAL);
    expect(runTokenHp(token({}))).toBeNull();
  });

  it('связанный токен с showHp показывает живой HP листа', () => {
    expect(
      runTokenHp(token({ characterId: 'ch_1', manualVitals: MANUAL }), live),
    ).toEqual({ current: 38, max: 45 });
  });

  it('лист недоступен — fallback на ручные; без ручных HP нет', () => {
    expect(
      runTokenHp(token({ characterId: 'ch_1', manualVitals: MANUAL }), {}),
    ).toEqual(MANUAL);
    expect(
      runTokenHp(token({ characterId: 'ch_1', manualVitals: MANUAL }), {
        ch_other: { current: 1, max: 2 },
      }),
    ).toEqual(MANUAL);
    expect(runTokenHp(token({ characterId: 'ch_1' }), {})).toBeNull();
  });

  it('связанный токен с showHp:false HP не показывает', () => {
    expect(
      runTokenHp(
        token({ characterId: 'ch_1', showHp: false, manualVitals: MANUAL }),
        live,
      ),
    ).toBeNull();
  });

  it('без провайдера связанный токен ведёт себя как раньше', () => {
    expect(
      runTokenHp(token({ characterId: 'ch_1', manualVitals: MANUAL })),
    ).toBeNull();
  });
});
