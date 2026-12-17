// @vitest-environment jsdom
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  isOcclusionMode,
  OCCLUSION_MODE_DEFAULT,
  OCCLUSION_STORAGE_KEY,
  readOcclusionMode,
  useOcclusionMode,
  writeOcclusionMode,
  type OcclusionMode,
  type OcclusionStorage,
} from '@/components/scene/use-occlusion-mode';

/**
 * ─── LANDMARK: OCCLUSION MODE HOOK ────────────────────────────────────────
 * Режим перекрытий — локальная настройка устройства: по умолчанию
 * тактический, выбор хранится в localStorage, первый рендер (SSR) всегда
 * тактический, а битый или недоступный storage не ломает экран.
 */

function Probe() {
  const { mode, setMode, toggle } = useOcclusionMode();
  return createElement(
    'div',
    { 'data-testid': 'probe', 'data-mode': mode },
    createElement(
      'button',
      { type: 'button', 'data-testid': 'toggle', onClick: toggle },
      'toggle',
    ),
    createElement(
      'button',
      {
        type: 'button',
        'data-testid': 'pick-cinematic',
        onClick: () => setMode('cinematic'),
      },
      'cinematic',
    ),
    createElement(
      'button',
      {
        type: 'button',
        'data-testid': 'pick-tactical',
        onClick: () => setMode('tactical'),
      },
      'tactical',
    ),
  );
}

function modeOf(): string | null {
  return screen.getByTestId('probe').getAttribute('data-mode');
}

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const storage: OcclusionStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
  return { storage, values };
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('OcclusionMode: чистые чтение и запись', () => {
  it('ключ и значение по умолчанию — контракт сцены и ТВ', () => {
    expect(OCCLUSION_STORAGE_KEY).toBe('dcs-diorama-occlusion');
    expect(OCCLUSION_MODE_DEFAULT).toBe('tactical');
    expect(isOcclusionMode('tactical')).toBe(true);
    expect(isOcclusionMode('cinematic')).toBe(true);
    expect(isOcclusionMode('x-ray')).toBe(false);
    expect(isOcclusionMode(null)).toBe(false);
  });

  it('пустой storage и отсутствие storage дают тактический режим', () => {
    expect(readOcclusionMode(null)).toBe('tactical');
    expect(readOcclusionMode(undefined)).toBe('tactical');
    expect(readOcclusionMode(memoryStorage().storage)).toBe('tactical');
  });

  it('читает сохранённый cinematic и переживает мусор в значении', () => {
    const { storage } = memoryStorage({ [OCCLUSION_STORAGE_KEY]: 'cinematic' });
    expect(readOcclusionMode(storage)).toBe('cinematic');
    for (const broken of ['', 'TACTICAL', 'diorama', '∞']) {
      const bad = memoryStorage({ [OCCLUSION_STORAGE_KEY]: broken }).storage;
      expect(readOcclusionMode(bad), broken).toBe('tactical');
    }
  });

  it('пишет выбранный режим под общим ключом', () => {
    const { storage, values } = memoryStorage();
    writeOcclusionMode('cinematic', storage);
    expect(values.get(OCCLUSION_STORAGE_KEY)).toBe('cinematic');
    expect(readOcclusionMode(storage)).toBe('cinematic');
    writeOcclusionMode('tactical', storage);
    expect(values.get(OCCLUSION_STORAGE_KEY)).toBe('tactical');
    expect(readOcclusionMode(storage)).toBe('tactical');
  });

  it('исключение storage при чтении и записи не всплывает наружу', () => {
    const broken: OcclusionStorage = {
      getItem: () => {
        throw new Error('storage disabled');
      },
      setItem: () => {
        throw new Error('storage disabled');
      },
    };
    expect(readOcclusionMode(broken)).toBe('tactical');
    expect(() => writeOcclusionMode('cinematic', broken)).not.toThrow();
  });
});

describe('useOcclusionMode: SSR-безопасность и состояние', () => {
  it('первый серверный рендер всегда тактический, даже если в storage cinematic', () => {
    window.localStorage.setItem(OCCLUSION_STORAGE_KEY, 'cinematic');
    const markup = renderToStaticMarkup(createElement(Probe));
    expect(markup).toContain('data-mode="tactical"');
    expect(markup).not.toContain('data-mode="cinematic"');
  });

  it('после монтирования читает выбор устройства', () => {
    window.localStorage.setItem(OCCLUSION_STORAGE_KEY, 'cinematic');
    render(createElement(Probe));
    expect(modeOf()).toBe('cinematic');
  });

  it('по умолчанию тактический, toggle переключает и запоминает выбор', () => {
    render(createElement(Probe));
    expect(modeOf()).toBe('tactical');
    fireEvent.click(screen.getByTestId('toggle'));
    expect(modeOf()).toBe('cinematic');
    expect(window.localStorage.getItem(OCCLUSION_STORAGE_KEY)).toBe(
      'cinematic',
    );
    fireEvent.click(screen.getByTestId('toggle'));
    expect(modeOf()).toBe('tactical');
    expect(window.localStorage.getItem(OCCLUSION_STORAGE_KEY)).toBe('tactical');
  });

  it('setMode пишет в storage, а перемонтирование восстанавливает режим', () => {
    const first = render(createElement(Probe));
    fireEvent.click(screen.getByTestId('pick-cinematic'));
    expect(modeOf()).toBe('cinematic');
    expect(window.localStorage.getItem(OCCLUSION_STORAGE_KEY)).toBe(
      'cinematic',
    );
    first.unmount();

    render(createElement(Probe));
    expect(modeOf()).toBe('cinematic');
    fireEvent.click(screen.getByTestId('pick-tactical'));
    expect(modeOf()).toBe('tactical');
    expect(window.localStorage.getItem(OCCLUSION_STORAGE_KEY)).toBe('tactical');
  });

  it('недоступный localStorage не мешает переключению в памяти', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage disabled');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage disabled');
    });
    render(createElement(Probe));
    expect(modeOf()).toBe('tactical');
    fireEvent.click(screen.getByTestId('toggle'));
    expect(modeOf()).toBe('cinematic');
    fireEvent.click(screen.getByTestId('pick-tactical'));
    expect(modeOf()).toBe('tactical');
  });

  it('битое значение в localStorage трактуется как тактический режим', () => {
    window.localStorage.setItem(OCCLUSION_STORAGE_KEY, 'not-a-mode');
    render(createElement(Probe));
    expect(modeOf()).toBe('tactical');
  });
});

describe('OcclusionMode: тип', () => {
  it('в storage можно положить только два режима', () => {
    const modes: OcclusionMode[] = ['tactical', 'cinematic'];
    expect(modes).toHaveLength(2);
  });
});
