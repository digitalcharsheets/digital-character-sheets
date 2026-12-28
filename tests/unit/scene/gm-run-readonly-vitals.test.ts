// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GmRunWorkspaceWithSession } from '@/components/parties/gm-run-screen';
import type { SceneRosterEntry } from '@/components/scene/scene-roster';
import type { SceneSession } from '@/components/scene/use-scene-session';
import type { SceneRecord, SceneToken } from '@/lib/scene';

/**
 * ─── LANDMARK: GM RUN READONLY VITALS ─────────────────────────────────────
 * Телефонный экран ведения показывает список токенов только для чтения:
 * связанный PC с showHp получает живой HP листа из ростера, ручные виталии
 * врагов и fallback остаются как раньше, showHp:false HP листа не раскрывает.
 * Остальные части экрана подменены: проверяется именно строка списка.
 */

const ROSTER: SceneRosterEntry[] = [
  {
    memberId: 'm_1',
    memberColor: '#0B7285',
    characterId: 'ch_1',
    characterName: 'Mira Voss',
    kind: 'pc',
    available: true,
    summary: { healthVitalId: 'hp', vitals: [{ id: 'hp', value: '38/45' }] },
  },
];

function token(
  id: string,
  kind: SceneToken['kind'],
  label: string,
  extra: Partial<SceneToken> = {},
): SceneToken {
  return {
    id,
    kind,
    label,
    x: 1,
    y: 1,
    size: 1,
    visible: true,
    showHp: true,
    ...extra,
  };
}

const SCENE: SceneRecord = {
  v: 12,
  id: 'sc_AAAAAAAAAA',
  name: 'Hall of the drowned',
  grid: { cols: 8, rows: 6, unit: 'm', size: 1 },
  background: 'stone-dark',
  texture: 'off',
  primitives: [],
  tokens: [
    token('tk_mira', 'pc', 'Mira Voss', {
      memberId: 'm_1',
      characterId: 'ch_1',
      manualVitals: { current: 3, max: 10 },
    }),
    token('tk_shaman', 'enemy', 'Shaman', {
      visible: false,
      showHp: false,
      characterId: 'ch_1',
    }),
    token('tk_guard', 'enemy', 'Drowned guard', {
      manualVitals: { current: 9, max: 18 },
    }),
  ],
  visibleToPlayers: false,
  rev: 1,
  createdAt: '2026-12-11T00:00:00.000Z',
  updatedAt: '2026-12-11T00:00:00.000Z',
};

const controller = {
  list: {
    scenes: [
      {
        id: SCENE.id,
        name: SCENE.name,
        createdAt: SCENE.createdAt,
        updatedAt: SCENE.updatedAt,
      },
    ],
    chapters: [],
    locations: [],
    activeSceneId: SCENE.id,
    scenesRev: 1,
  },
  listError: false,
  retryList: vi.fn(async () => undefined),
  roster: ROSTER,
  memberColors: { m_1: '#0B7285' },
  portalTargetNames: {},
  currentSceneId: SCENE.id,
  activeSceneId: SCENE.id,
  isActive: true,
  scene: SCENE,
  sceneLoading: false,
  sceneError: false,
  selection: null,
  setSelection: vi.fn(),
  selectToken: vi.fn(),
  view: { zoom: 1, panX: 0, panY: 0 },
  applyView: vi.fn(),
  zoomBy: vi.fn(),
  resetView: vi.fn(),
  saveStatus: 'clean' as const,
  dirty: false,
  saving: false,
  saveNow: vi.fn(async () => true),
  conflictRemote: null,
  reloadFromConflict: vi.fn(),
  keepMineFromConflict: vi.fn(),
  cancelConflict: vi.fn(),
  canUndo: false,
  canRedo: false,
  undoEdit: vi.fn(),
  redoEdit: vi.fn(),
  mutate: vi.fn(),
  openScene: vi.fn(async () => undefined),
  activateCurrent: vi.fn(async () => undefined),
  transitionPortal: vi.fn(async () => undefined),
  addPlayerToken: vi.fn(() => 'added' as const),
  retryScene: vi.fn(),
  goToEditor: vi.fn(async () => undefined),
  goBack: vi.fn(async () => undefined),
};

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => `t:${key}` }),
}));

vi.mock('@/context/local-auth-context', () => ({
  useLocalAuth: () => ({ user: { uid: 'u_gm' }, isUserLoading: false }),
}));

vi.mock('@/components/tables/data/use-table-resource', () => ({
  useTableResource: () => ({
    data: { party: { id: 'p_AAAAAAAAAA', role: 'gm', archivedAt: null } },
    status: 'ready',
    notFound: false,
    reload: vi.fn(),
  }),
}));

vi.mock('@/hooks/use-viewport-flags', () => ({
  useViewportFlags: () => ({ isSmallScreen: true, isTabletScreen: false }),
}));

vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

vi.mock('@/components/parties/use-tv-view', () => ({
  useTvViewOverride: () => ({
    tvView: null,
    tvViewBusy: false,
    pushTvView: vi.fn(async () => true),
  }),
}));

vi.mock('@/components/scene/use-occlusion-mode', () => ({
  useOcclusionMode: () => ({ mode: 'tactical', toggle: vi.fn() }),
}));

vi.mock('@/components/parties/use-gm-run', () => ({
  useGmRunWithSession: () => controller,
}));

vi.mock('@/components/parties/gm-run-header', () => ({
  GmRunHeader: () => null,
}));
vi.mock('@/components/parties/gm-run-scenes', () => ({
  GmRunScenes: () => null,
}));
vi.mock('@/components/parties/gm-run-token-panel', () => ({
  GmRunTokenPanel: () => null,
}));
vi.mock('@/components/parties/gm-run-add-pc-dialog', () => ({
  GmRunAddPcDialog: () => null,
}));
vi.mock('@/components/parties/scene-conflict-dialog', () => ({
  SceneConflictDialog: () => null,
}));
vi.mock('@/components/scene/scene-canvas', () => ({
  SceneCanvas: () => null,
}));

afterEach(cleanup);

function readonlyRow(label: string): HTMLElement {
  const rows = Array.from(
    screen.getByTestId('gm-run-readonly-tokens').querySelectorAll('li'),
  );
  const row = rows.find((item) => item.textContent?.includes(label));
  if (!row) throw new Error(`строка «${label}» не найдена`);
  return row;
}

const SESSION = {} as SceneSession;

describe('GmRunScreen: живые HP в телефонном списке токенов', () => {
  it('связанный PC получает HP листа, ручные и showHp:false — по правилам', () => {
    render(
      createElement(GmRunWorkspaceWithSession, {
        session: SESSION,
        partyId: 'p_AAAAAAAAAA',
        readOnly: true,
      }),
    );
    expect(screen.getByTestId('gm-run-readonly-tokens')).toBeTruthy();

    const mira = readonlyRow('Mira Voss');
    expect(
      mira.querySelector('[data-testid="gm-run-readonly-hp"]')?.textContent,
    ).toBe('38/45');
    // Ручные виталии врага показываются как раньше.
    expect(
      readonlyRow('Drowned guard').querySelector(
        '[data-testid="gm-run-readonly-hp"]',
      )?.textContent,
    ).toBe('9/18');
    // showHp:false не раскрывает HP листа даже в списке мастера.
    expect(
      readonlyRow('Shaman').querySelector('[data-testid="gm-run-readonly-hp"]'),
    ).toBeNull();
    // Скрытый токен при этом остаётся в списке с маркером Hidden.
    expect(readonlyRow('Shaman').textContent).toContain('t:scenes.hiddenToken');
  });

  it('группа токенов в телефонном списке показывает «Группа (N)» без редактирования', () => {
    const original = controller.scene;
    controller.scene = {
      ...SCENE,
      tokens: SCENE.tokens.map((token, index) =>
        index === 0 || index === 2
          ? { ...token, groupId: 'grp_AAAAAAAAAA' }
          : token,
      ),
    };
    try {
      render(
        createElement(GmRunWorkspaceWithSession, {
          session: SESSION,
          partyId: 'p_AAAAAAAAAA',
          readOnly: true,
        }),
      );
      const mira = readonlyRow('Mira Voss');
      expect(
        mira.querySelector('[data-testid="gm-run-readonly-group"]')
          ?.textContent,
      ).toBe('t:scenes.tokenGroupLabel');
      // Кнопок группировки в телефонном readOnly-списке нет.
      expect(mira.querySelector('button')).toBeNull();
      expect(
        readonlyRow('Shaman').querySelector(
          '[data-testid="gm-run-readonly-group"]',
        ),
      ).toBeNull();
    } finally {
      controller.scene = original;
    }
  });
});
