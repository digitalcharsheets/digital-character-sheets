// @vitest-environment jsdom
/**
 * Дашборд на summary-контракте:
 *   • на `/` CharacterProvider запрашивает `GET /api/characters?view=summary`,
 *     а на странице листа — полный список (и не показывает обрывок листа);
 *   • карточка рисует готовую подпись `CardSummary` с сервера;
 *   • экспорт JSON/Excel с карточки-сводки лениво догружает полный лист по id,
 *     а ошибка загрузки показывает тост, а не выгружает обрезок.
 */

import { createElement } from 'react';

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CharacterCard } from '@/components/characters/character-card';
import {
  CharacterProvider,
  useCharacterContext,
} from '@/context/character-context';
import { listGameModules } from '@/games/registry';

const SYSTEM_ID = listGameModules()[0].id;

const nav = vi.hoisted(() => ({
  pathname: '/',
  push: vi.fn(),
  replace: vi.fn(),
  back: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
}));

const toast = vi.hoisted(() => vi.fn());
const locale = vi.hoisted(() => ({ language: 'en' as 'en' | 'ru' }));
const exportJson = vi.hoisted(() =>
  vi.fn((_character: unknown, _config: unknown) => ({ success: true })),
);
const exportExcel = vi.hoisted(() =>
  vi.fn(async (_character: unknown, _now?: Date, _t?: unknown) => ({
    success: true,
  })),
);

const SUMMARY = {
  id: 'char-1',
  name: 'Hero',
  systemId: SYSTEM_ID,
  updatedAt: '2026-01-02T03:04:05.000Z',
  cardSummary: { text: 'Test summary card', badgeVariant: 'default' },
};

const FULL_SHEET = {
  id: 'char-1',
  name: 'Hero',
  systemId: SYSTEM_ID,
  rev: 3,
  stats: {},
};

const server = {
  singleStatus: 200,
  singleBody: null as unknown,
  calls: [] as string[],
};

vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => nav,
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children?: unknown;
    [key: string]: unknown;
  }) => createElement('a', { href, ...rest }, children as never),
}));

vi.mock('@/context/local-auth-context', () => {
  // Стабильный объект пользователя: как в настоящем контексте, иначе каждый
  // рендер менял бы identity и перезапускал bootstrap-эффект.
  const user = {
    uid: 'uid-1',
    username: 'hero',
    displayName: 'Hero',
    hasRecoveryPhrase: true,
    role: 'user',
  };
  const logout = vi.fn();
  return {
    useLocalAuth: () => ({
      user,
      isUserLoading: false,
      lastAuthKind: null,
      logout,
    }),
  };
});

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({
    language: locale.language,
    setLanguage: () => undefined,
    t: (key: string) => key,
    tUnsafe: (key: string) => key,
    tPlural: (key: string) => key,
  }),
}));

vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast }),
}));

vi.mock('@/hooks/use-sheet-view', () => ({
  useSheetView: () => ({
    isSmallScreen: false,
    isTabletScreen: false,
    isPhoneView: false,
    isCompactView: false,
    toggleCompactView: () => undefined,
  }),
}));

vi.mock('@/hooks/use-game-ui-slots', () => ({
  useGameUiSlots: () => undefined,
  useAllGameUiSlots: () => ({}),
}));

vi.mock('@/components/characters/delete-character-dialog', () => ({
  DeleteCharacterDialog: () => null,
}));

vi.mock('@/lib/export-utils', () => ({
  DEFAULT_EXPORT_CONFIG: { sections: ['basicInfo'] },
  exportCharacterToJSON: exportJson,
  exportCharacterToExcel: exportExcel,
}));

function respond(body: unknown, status = 200, etag = '"etag"') {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name: string) => (name.toLowerCase() === 'etag' ? etag : null),
    },
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

const fetchMock = vi.fn();
const fetchCalls = server.calls;

function serverFor(url: string): Response {
  fetchCalls.push(url);
  if (url === '/api/characters?view=summary') {
    return respond([SUMMARY], 200, '"summary-etag"');
  }
  if (url === '/api/characters') {
    return respond([FULL_SHEET], 200, '"full-etag"');
  }
  if (url.startsWith('/api/characters/')) {
    return respond(
      server.singleBody ?? FULL_SHEET,
      server.singleStatus,
      '"sheet-etag"',
    );
  }
  return respond({ error: 'not found' }, 404);
}

function ModeProbe() {
  const ctx = useCharacterContext();
  const first = ctx.characters[0];
  return createElement(
    'div',
    { 'data-testid': 'mode' },
    [
      String(ctx.isLoaded),
      first?.name ?? '-',
      first && 'stats' in first ? 'full' : 'summary',
    ].join(':'),
  );
}

function CardHarness() {
  const { characters, isLoaded } = useCharacterContext();
  if (!isLoaded || !characters[0]) {
    return createElement('div', { 'data-testid': 'card-loading' });
  }
  return createElement(CharacterCard, {
    character: characters[0],
    summaryMode: true,
  });
}

beforeEach(() => {
  nav.pathname = '/';
  locale.language = 'en';
  server.singleStatus = 200;
  server.singleBody = null;
  server.calls.length = 0;
  fetchCalls.length = 0;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (input: unknown) =>
    serverFor(String(input)),
  );
  vi.stubGlobal('fetch', fetchMock);
  toast.mockClear();
  exportJson.mockClear();
  exportExcel.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('дашборд: summary-загрузка и ленивый экспорт', () => {
  it('на / просит ?view=summary, на листе — полный список', async () => {
    const view = render(
      createElement(CharacterProvider, null, createElement(ModeProbe)),
    );
    await waitFor(() =>
      expect(view.getByTestId('mode').textContent).toBe('true:Hero:summary'),
    );
    expect(fetchCalls).toEqual(['/api/characters?view=summary']);

    // Переход на лист: провайдер переключает режим и не отдаёт summary как лист.
    nav.pathname = '/character/char-1';
    view.rerender(
      createElement(CharacterProvider, null, createElement(ModeProbe)),
    );
    await waitFor(() =>
      expect(view.getByTestId('mode').textContent).toBe('true:Hero:full'),
    );
    expect(fetchCalls).toEqual([
      '/api/characters?view=summary',
      '/api/characters',
    ]);
  });

  it('смена языка перечитывает summary-список: подпись локализована', async () => {
    const view = render(
      createElement(CharacterProvider, null, createElement(ModeProbe)),
    );
    await waitFor(() =>
      expect(view.getByTestId('mode').textContent).toBe('true:Hero:summary'),
    );
    expect(fetchCalls).toEqual(['/api/characters?view=summary']);

    locale.language = 'ru';
    view.rerender(
      createElement(CharacterProvider, null, createElement(ModeProbe)),
    );
    await waitFor(() => expect(fetchCalls.length).toBe(2));
    expect(fetchCalls).toEqual([
      '/api/characters?view=summary',
      '/api/characters?view=summary',
    ]);
  });

  it('карточка рисует серверную подпись, а экспорт догружает полный лист', async () => {
    render(createElement(CharacterProvider, null, createElement(CardHarness)));
    await screen.findByTestId('export-json');
    expect(screen.getByText('Test summary card')).toBeInTheDocument();
    expect(fetchCalls).toEqual(['/api/characters?view=summary']);

    fireEvent.click(screen.getByTestId('export-json'));
    await waitFor(() => expect(exportJson).toHaveBeenCalledTimes(1));
    expect(exportJson).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'char-1',
        rev: 3,
        stats: expect.anything(),
      }),
      { sections: ['basicInfo'] },
    );
    expect(fetchCalls).toContain('/api/characters/char-1');

    fireEvent.click(screen.getByTestId('export-excel'));
    await waitFor(() => expect(exportExcel).toHaveBeenCalledTimes(1));
    expect(exportExcel.mock.calls[0][0]).toMatchObject({
      id: 'char-1',
      rev: 3,
    });
    expect(toast).not.toHaveBeenCalled();
  });

  it('карточка целиком ведёт на лист, отдельной кнопки «Просмотр листа» нет', async () => {
    render(createElement(CharacterProvider, null, createElement(CardHarness)));
    await screen.findByTestId('export-json');

    expect(
      screen.getByRole('link', { name: 'common.viewSheet: Hero' }),
    ).toHaveAttribute('href', '/character/char-1');
    expect(
      screen.queryByRole('button', { name: 'common.viewSheet' }),
    ).toBeNull();
  });

  it('ошибка догрузки полного листа — тост, а не экспорт обрезка', async () => {
    server.singleStatus = 500;
    server.singleBody = { error: 'boom' };
    render(createElement(CharacterProvider, null, createElement(CardHarness)));
    await screen.findByTestId('export-json');
    // Серверная подпись на месте, но полный лист не отдаётся.
    expect(screen.getByText('Test summary card')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('export-json'));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: 'destructive',
          description: 'io.exportFailed',
        }),
      ),
    );
    expect(exportJson).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('export-excel'));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'io.exportFailed' }),
      ),
    );
    expect(exportExcel).not.toHaveBeenCalled();
  });
});
