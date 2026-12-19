// @vitest-environment jsdom
import { createElement } from 'react';

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SceneCreateDialog } from '@/components/parties/scene-create-dialog';
import {
  SceneTemplatePicker,
  templateChoiceForId,
  templateChoiceGrid,
  templateChoiceKey,
  templateFitsCanvas,
  type SceneCreateRequest,
} from '@/components/scene/scene-template-picker';
import {
  addUserTemplate,
  readUserTemplates,
  userTemplateFromScene,
  type SceneUserTemplate,
} from '@/lib/scene';

import { G5_IDS, g5LayersScene } from '@tests/support/scene-g5-fixtures';
import { renderInEnglish, toastMock } from '@tests/support/scene-ui-test';

vi.mock(
  '@/hooks/use-toast',
  async () => (await import('@tests/support/scene-ui-test')).toastModuleMock,
);

/**
 * Диалог создания сцены (G5.3): «Пустая сцена» сохраняет прежние пресеты
 * размера, выбор встроенного/пользовательского шаблона блокирует пресеты и
 * уходит в `onCreate`; пользовательские шаблоны читаются с устройства, их
 * можно удалить; не влезающие в холст локации плитки недоступны.
 */

afterEach(() => {
  cleanup();
  toastMock.mockReset();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

function renderDialog(
  options: {
    onCreate?: (request: SceneCreateRequest) => Promise<boolean>;
    canvas?: { cols: number; rows: number };
    locationName?: string;
    partyId?: string;
  } = {},
) {
  const onCreate = options.onCreate ?? vi.fn(async () => true);
  const onOpenChange = vi.fn();
  render(
    renderInEnglish(
      createElement(SceneCreateDialog, {
        open: true,
        onOpenChange,
        onCreate,
        partyId: options.partyId ?? G5_IDS.party,
        ...(options.locationName === undefined
          ? {}
          : { locationName: options.locationName }),
        ...(options.canvas === undefined ? {} : { canvas: options.canvas }),
      }),
    ),
  );
  return { onCreate, onOpenChange };
}

function seedUserTemplate(
  partyId: string,
  name: string,
  id: string,
  description?: string,
): SceneUserTemplate {
  const scene = g5LayersScene({
    name,
    primitives: g5LayersScene().primitives.slice(0, 2),
  });
  const template = userTemplateFromScene(scene, {
    name,
    id,
    ...(description === undefined ? {} : { description }),
  });
  const result = addUserTemplate(window.localStorage, partyId, template);
  expect(result.ok).toBe(true);
  return template;
}

const fillName = (value: string) =>
  fireEvent.change(screen.getByLabelText('Scene name'), {
    target: { value },
  });

describe('создание сцены: шаблоны и пресеты', () => {
  it('по умолчанию — «Пустая сцена» и пресет 24×16; запрос уходит как раньше', async () => {
    const { onCreate, onOpenChange } = renderDialog();
    expect(screen.getByTestId('scene-template-empty')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('scene-grid-preset-24x16')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    for (const id of ['room', 'corridor', 'arena', 'camp']) {
      expect(screen.getByTestId(`scene-template-${id}`)).toBeTruthy();
    }
    fillName('  Hall  ');
    fireEvent.click(screen.getByTestId('scene-create-submit'));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate).toHaveBeenCalledWith({
      name: 'Hall',
      preset: { cols: 24, rows: 16 },
      template: { kind: 'blank' },
    });
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it('выбор пресета «Комната» блокирует размер и передаёт builtin-шаблон', async () => {
    const { onCreate } = renderDialog();
    fireEvent.click(screen.getByTestId('scene-grid-preset-16x12'));
    fireEvent.click(screen.getByTestId('scene-template-room'));
    expect(screen.getByTestId('scene-template-room')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('scene-template-empty')).not.toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('scene-grid-preset-24x16')).toBeDisabled();
    expect(screen.getByTestId('scene-grid-preset-16x12')).toBeDisabled();
    expect(screen.getByTestId('scene-template-grid-note')).toHaveTextContent(
      'The grid, background and texture come from the template.',
    );
    fillName('Room');
    fireEvent.click(screen.getByTestId('scene-create-submit'));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate).toHaveBeenCalledWith({
      name: 'Room',
      preset: { cols: 16, rows: 12 },
      template: { kind: 'builtin', id: 'room' },
    });
  });

  it('неудачное создание оставляет диалог открытым и снимает submitting', async () => {
    const onCreate = vi.fn(async () => false);
    const { onOpenChange } = renderDialog({ onCreate });
    fillName('Broken');
    fireEvent.click(screen.getByTestId('scene-create-submit'));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByTestId('scene-create-submit')).toBeEnabled();
  });

  it('пользовательский шаблон: пометка «на устройстве», выбор и удаление', async () => {
    const first = seedUserTemplate(
      G5_IDS.party,
      'My hall',
      'tpl_0000000001',
      'Warm hall for four',
    );
    seedUserTemplate(G5_IDS.party, 'Second map', 'tpl_0000000002');
    const { onCreate } = renderDialog();
    await waitFor(() =>
      expect(screen.getAllByTestId('scene-template-user')).toHaveLength(2),
    );
    expect(
      screen.getByTestId(`scene-template-user-${first.id}`),
    ).toHaveTextContent('My hall');
    expect(
      screen.getByTestId(`scene-template-user-${first.id}`),
    ).toHaveTextContent('Warm hall for four');
    expect(
      screen.getByTestId(`scene-template-user-${first.id}`),
    ).toHaveTextContent('On this device');
    expect(screen.getByTestId('scene-template-local-hint')).toHaveTextContent(
      'Your templates are stored only in this browser on this device.',
    );
    fireEvent.click(screen.getByTestId(`scene-template-user-${first.id}`));
    expect(screen.getByTestId('scene-template-grid-note')).toBeTruthy();
    fillName('From user template');
    fireEvent.click(screen.getByTestId('scene-create-submit'));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate).toHaveBeenCalledWith({
      name: 'From user template',
      preset: { cols: 24, rows: 16 },
      template: { kind: 'user', id: first.id },
    });
  });

  it('удаление выбранного пользовательского шаблона возвращает «Пустую сцену»', async () => {
    const template = seedUserTemplate(
      G5_IDS.party,
      'To delete',
      'tpl_0000000003',
    );
    renderDialog();
    await waitFor(() =>
      expect(screen.getAllByTestId('scene-template-user')).toHaveLength(1),
    );
    fireEvent.click(screen.getByTestId(`scene-template-user-${template.id}`));
    expect(screen.getByTestId('scene-template-grid-note')).toBeTruthy();
    fireEvent.click(
      document.querySelector(
        `[data-testid="scene-template-delete"][data-template-id="${template.id}"]`,
      )!,
    );
    await waitFor(() =>
      expect(screen.queryAllByTestId('scene-template-user')).toHaveLength(0),
    );
    expect(screen.getByTestId('scene-template-empty')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(readUserTemplates(window.localStorage, G5_IDS.party)).toEqual([]);
  });

  it('сбой хранилища при удалении показывает тост и оставляет плитку', async () => {
    const template = seedUserTemplate(
      G5_IDS.party,
      'Keep me',
      'tpl_0000000004',
    );
    renderDialog();
    await waitFor(() =>
      expect(screen.getAllByTestId('scene-template-user')).toHaveLength(1),
    );
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    fireEvent.click(
      document.querySelector(
        `[data-testid="scene-template-delete"][data-template-id="${template.id}"]`,
      )!,
    );
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith({
        variant: 'destructive',
        title:
          'Could not save the template: the browser storage is unavailable or full.',
      }),
    );
    expect(screen.getAllByTestId('scene-template-user')).toHaveLength(1);
  });

  it('в холст локации не влезающие шаблоны и пресеты недоступны, 16×12 выбран сам', async () => {
    const { onCreate } = renderDialog({
      canvas: { cols: 16, rows: 12 },
      locationName: 'Tiny room',
    });
    expect(screen.getByTestId('scene-template-empty')).toBeEnabled();
    for (const id of ['room', 'corridor', 'arena', 'camp']) {
      expect(screen.getByTestId(`scene-template-${id}`)).toBeDisabled();
      expect(screen.getByTestId(`scene-template-${id}`)).toHaveTextContent(
        'Does not fit 16×12',
      );
    }
    expect(screen.getByTestId('scene-grid-preset-24x16')).toBeDisabled();
    expect(screen.getByTestId('scene-grid-preset-24x24')).toBeDisabled();
    expect(screen.getByTestId('scene-grid-preset-16x12')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fillName('Storeroom');
    fireEvent.click(screen.getByTestId('scene-create-submit'));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate).toHaveBeenCalledWith({
      name: 'Storeroom',
      preset: { cols: 16, rows: 12 },
      template: { kind: 'blank' },
    });
  });

  it('в холст 48×32 влезают все встроенные шаблоны', () => {
    const { onCreate } = renderDialog({
      canvas: { cols: 48, rows: 32 },
      locationName: 'Wide hall',
    });
    for (const id of ['room', 'corridor', 'arena', 'camp']) {
      expect(screen.getByTestId(`scene-template-${id}`)).toBeEnabled();
    }
    fillName('Arena');
    fireEvent.click(screen.getByTestId('scene-template-arena'));
    expect(
      screen.getByTestId('scene-template-location-note'),
    ).toHaveTextContent('Cell size and background follow the location');
    fireEvent.click(screen.getByTestId('scene-create-submit'));
    expect(onCreate).toBeDefined();
  });
});

describe('хелперы выбора шаблона', () => {
  it('сетка выбора: пресет для пустой, сетка шаблона для builtin/user', () => {
    const user = seedUserTemplate(G5_IDS.party, 'User', 'tpl_0000000005');
    const preset = { cols: 16, rows: 12 };
    expect(templateChoiceGrid({ kind: 'blank' }, [], preset)).toEqual(preset);
    expect(
      templateChoiceGrid({ kind: 'builtin', id: 'arena' }, [], preset),
    ).toEqual({ cols: 24, rows: 24 });
    expect(
      templateChoiceGrid({ kind: 'user', id: user.id }, [user], preset),
    ).toEqual({ cols: 16, rows: 12 });
    expect(
      templateChoiceGrid({ kind: 'user', id: 'tpl_MISSING000' }, [], preset),
    ).toEqual(preset);
    expect(templateChoiceForId('empty')).toEqual({ kind: 'blank' });
    expect(templateChoiceForId('camp')).toEqual({
      kind: 'builtin',
      id: 'camp',
    });
    expect(templateChoiceKey({ kind: 'blank' })).toBe('blank');
    expect(templateChoiceKey({ kind: 'builtin', id: 'room' })).toBe(
      'builtin:room',
    );
    expect(templateChoiceKey({ kind: 'user', id: 'tpl_X' })).toBe('user:tpl_X');
    expect(templateFitsCanvas({ cols: 24, rows: 16 }, undefined)).toBe(true);
    expect(
      templateFitsCanvas({ cols: 24, rows: 16 }, { cols: 16, rows: 12 }),
    ).toBe(false);
    expect(
      templateFitsCanvas({ cols: 16, rows: 12 }, { cols: 16, rows: 12 }),
    ).toBe(true);
  });

  it('пикер без шаблонов показывает только встроенные пресеты', () => {
    const onChoice = vi.fn();
    const view = render(
      renderInEnglish(
        createElement(SceneTemplatePicker, {
          choice: { kind: 'blank' },
          onChoiceChange: onChoice,
          userTemplates: [],
          onRemoveUserTemplate: vi.fn(),
          preset: { cols: 16, rows: 12 },
        }),
      ),
    );
    for (const id of ['empty', 'room', 'corridor', 'arena', 'camp']) {
      expect(
        view.container.querySelector(`[data-testid="scene-template-${id}"]`),
      ).not.toBeNull();
    }
    expect(
      view.container.querySelectorAll('[data-testid="scene-template-user"]'),
    ).toHaveLength(0);
    expect(
      view.container.querySelector('[data-testid="scene-template-local-hint"]'),
    ).toBeNull();
  });
});
