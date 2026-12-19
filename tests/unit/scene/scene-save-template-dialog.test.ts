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

import { SceneSaveTemplateDialog } from '@/components/scene/scene-save-template-dialog';
import {
  readUserTemplates,
  SCENE_USER_TEMPLATES_LIMIT,
  userTemplateFromScene,
  writeUserTemplates,
  type SceneRecord,
} from '@/lib/scene';

import {
  G5_IDS,
  G5_TOKENS,
  g5LayersScene,
} from '@tests/support/scene-g5-fixtures';
import { renderInEnglish, toastMock } from '@tests/support/scene-ui-test';

vi.mock(
  '@/hooks/use-toast',
  async () => (await import('@tests/support/scene-ui-test')).toastModuleMock,
);

/**
 * «Сохранить как шаблон» (G5.3): снимок сцены кладётся в localStorage стола
 * без порталов/инициативы/привязок к листам; имя и описание проверяются,
 * лимит 20 и отказ хранилища показываются своими тостами, а битое содержимое
 * (legacy off-grid) не сохраняется.
 */

afterEach(() => {
  cleanup();
  toastMock.mockReset();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

function renderDialog(
  scene: SceneRecord = g5LayersScene(),
  onOpenChange = vi.fn(),
) {
  render(
    renderInEnglish(
      createElement(SceneSaveTemplateDialog, {
        open: true,
        onOpenChange,
        scene,
        partyId: G5_IDS.party,
      }),
    ),
  );
  return { onOpenChange };
}

const nameInput = () =>
  screen.getByLabelText('Template name') as HTMLInputElement;
const descInput = () =>
  screen.getByLabelText('Description (optional)') as HTMLTextAreaElement;
const submit = () => screen.getByTestId('scene-save-template-submit');
const fill = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });

describe('сохранение сцены как шаблона', () => {
  it('по умолчанию берёт имя сцены, сохраняет содержимое и ссылки снимает', async () => {
    const linked: SceneRecord = {
      ...g5LayersScene({
        locationId: G5_IDS.location,
        portals: [
          { id: G5_IDS.portal, targetSceneId: 'sc_AAAA000002', x: 2, y: 2 },
        ],
        initiative: {
          enabled: true,
          round: 1,
          turnTokenId: G5_IDS.pcToken,
          entries: [{ tokenId: G5_IDS.pcToken, value: 15 }],
        },
      }),
      tokens: G5_TOKENS.map((token) =>
        token.id === G5_IDS.pcToken
          ? { ...token, memberId: 'm_AAAA000001', characterId: 'char_a' }
          : token,
      ),
    };
    const { onOpenChange } = renderDialog(linked);
    expect(nameInput().value).toBe('Layers workshop');
    expect(descInput().value).toBe('');
    expect(submit()).toBeEnabled();
    fill(nameInput(), '  Warm hall  ');
    fill(descInput(), '  For four players  ');
    fireEvent.click(submit());
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith({
        title: 'Template “Warm hall” saved on this device',
      }),
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
    const templates = readUserTemplates(window.localStorage, G5_IDS.party);
    expect(templates).toHaveLength(1);
    const [template] = templates;
    expect(template.name).toBe('Warm hall');
    expect(template.description).toBe('For four players');
    expect(template.content.primitives).toHaveLength(5);
    expect(template.content.tokens).toHaveLength(3);
    for (const token of template.content.tokens) {
      expect(token.memberId).toBeUndefined();
      expect(token.characterId).toBeUndefined();
    }
    expect(template.content.tokens[0]).toMatchObject({
      label: 'Mira',
      showHp: true,
      manualVitals: { current: 7, max: 10 },
    });
    expect(template.content.grid).toEqual({
      cols: 16,
      rows: 12,
      unit: 'ft',
      size: 5,
    });
    const raw = JSON.parse(
      window.localStorage.getItem(`dcs:scene-templates:${G5_IDS.party}`)!,
    ) as { templates: Array<Record<string, unknown>> };
    expect(raw.templates[0]).not.toHaveProperty('portals');
    expect(raw.templates[0]).not.toHaveProperty('initiative');
  });

  it('пустое имя блокирует отправку; отмена ничего не пишет', () => {
    const { onOpenChange } = renderDialog();
    fill(nameInput(), '   ');
    expect(submit()).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(readUserTemplates(window.localStorage, G5_IDS.party)).toEqual([]);
  });

  it('лимит 20 шаблонов: тост, хранилище не меняется', async () => {
    const templates = Array.from(
      { length: SCENE_USER_TEMPLATES_LIMIT },
      (_, i) =>
        userTemplateFromScene(
          g5LayersScene({ name: `T${i}`, primitives: [] }),
          {
            id: `tpl_${String(i).padStart(10, '0')}`,
            name: `T${i}`,
            now: '2026-12-19T10:00:00.000Z',
          },
        ),
    );
    expect(
      writeUserTemplates(window.localStorage, G5_IDS.party, templates),
    ).toBe(true);
    const { onOpenChange } = renderDialog();
    fill(nameInput(), 'One too many');
    fireEvent.click(submit());
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith({
        variant: 'destructive',
        title: 'Template limit reached (20). Delete an old template first.',
      }),
    );
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(readUserTemplates(window.localStorage, G5_IDS.party)).toHaveLength(
      20,
    );
    expect(
      readUserTemplates(window.localStorage, G5_IDS.party).some(
        (item) => item.name === 'One too many',
      ),
    ).toBe(false);
  });

  it('отказ хранилища (квота/приватный режим) — свой тост', async () => {
    renderDialog();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    fill(nameInput(), 'No space');
    fireEvent.click(submit());
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith({
        variant: 'destructive',
        title:
          'Could not save the template: the browser storage is unavailable or full.',
      }),
    );
    expect(submit()).toBeEnabled();
  });

  it('длинные имя и описание отклоняются с точным тостом', async () => {
    renderDialog();
    fill(nameInput(), 'x'.repeat(81));
    fireEvent.click(submit());
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith({
        variant: 'destructive',
        title: 'Enter a name up to 80 characters.',
      }),
    );
    toastMock.mockReset();
    fill(nameInput(), 'Fine name');
    fill(descInput(), 'y'.repeat(161));
    fireEvent.click(submit());
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith({
        variant: 'destructive',
        title: 'Description must be at most 160 characters.',
      }),
    );
    expect(readUserTemplates(window.localStorage, G5_IDS.party)).toEqual([]);
  });

  it('legacy off-grid сцену шаблоном не сохранить — тост и пустое хранилище', async () => {
    const broken: SceneRecord = g5LayersScene({
      primitives: [
        {
          id: G5_IDS.floor,
          kind: 'rect',
          role: 'floor',
          opacity: 1,
          x: 0.3,
          y: 0.3,
          w: 1.2,
          h: 1.2,
        },
      ],
    });
    const { onOpenChange } = renderDialog(broken);
    fireEvent.click(submit());
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith({
        variant: 'destructive',
        title:
          'This scene cannot be saved as a template: its content is not valid for a new scene.',
      }),
    );
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(readUserTemplates(window.localStorage, G5_IDS.party)).toEqual([]);
  });
});
