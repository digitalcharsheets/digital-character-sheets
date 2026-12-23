// @vitest-environment jsdom
import { createElement, type ComponentProps, type ReactElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SceneInspector } from '@/components/parties/scene-inspector';
import { SceneSettingsPanel } from '@/components/scene/properties/scene-panel';
import { LanguageProvider } from '@/context/language-context';
import { enTranslations } from '@/lib/i18n/translations.en';

import { G5_IDS, g5LayersScene } from '@tests/support/scene-g5-fixtures';
import { withChildren } from '@tests/support/sdk-dom';

/**
 * Вкладка «Слои» и действия сцены в инспекторе (G5.1/G5.2/G5.3): «Сцена»
 * показывает «Экспорт сцены», «Дублировать сцену» и «Сохранить как шаблон»;
 * экспорт доступен в readOnly, изменяющие действия — нет; вкладка «Слои»
 * рисует панель слоёв и получает те же выбор/копирование/вставку.
 */

afterEach(cleanup);

function wrap(child: ReactElement) {
  return createElement(
    LanguageProvider,
    withChildren(
      { initialLanguage: 'en' as const, initialMessages: enTranslations },
      child,
    ),
  );
}

type InspectorProps = ComponentProps<typeof SceneInspector>;

function inspectorProps(
  overrides: Partial<InspectorProps> = {},
): InspectorProps {
  return {
    scene: g5LayersScene(),
    partyId: G5_IDS.party,
    selection: null,
    readOnly: false,
    active: false,
    roster: [],
    onSceneChange: vi.fn(),
    onDeleteSelection: vi.fn(),
    onToggleActive: vi.fn(),
    onDeleteScene: vi.fn(),
    onBoolean: vi.fn(),
    canBoolean: false,
    onDuplicate: vi.fn(),
    onApplyRole: vi.fn(),
    onMoveLayer: vi.fn(),
    onSelectionChange: vi.fn(),
    onCopySelection: vi.fn(),
    onPasteSelection: vi.fn(),
    onExport: vi.fn(),
    onDuplicateScene: vi.fn(),
    onSaveTemplate: vi.fn(),
    ...overrides,
  };
}

describe('панель сцены: экспорт, дубликат, шаблон', () => {
  it('«Сцена» показывает три действия и вызывает обработчики', () => {
    const props = inspectorProps({ tab: 'scene' });
    render(wrap(createElement(SceneInspector, props)));
    expect(screen.getByTestId('scene-export-open')).toHaveTextContent(
      'Export scene',
    );
    expect(screen.getByTestId('scene-duplicate-scene')).toHaveTextContent(
      'Duplicate scene',
    );
    expect(screen.getByTestId('scene-save-template')).toHaveTextContent(
      'Save as template',
    );
    fireEvent.click(screen.getByTestId('scene-export-open'));
    fireEvent.click(screen.getByTestId('scene-duplicate-scene'));
    fireEvent.click(screen.getByTestId('scene-save-template'));
    expect(props.onExport).toHaveBeenCalledTimes(1);
    expect(props.onDuplicateScene).toHaveBeenCalledTimes(1);
    expect(props.onSaveTemplate).toHaveBeenCalledTimes(1);
  });

  it('readOnly: экспорт доступен, дубликат и шаблон выключены', () => {
    render(
      wrap(
        createElement(SceneSettingsPanel, {
          scene: g5LayersScene(),
          readOnly: true,
          active: false,
          onSceneChange: vi.fn(),
          onToggleActive: vi.fn(),
          onDeleteScene: vi.fn(),
          onExport: vi.fn(),
          onDuplicateScene: vi.fn(),
          onSaveTemplate: vi.fn(),
        }),
      ),
    );
    expect(screen.getByTestId('scene-export-open')).toBeEnabled();
    expect(screen.getByTestId('scene-duplicate-scene')).toBeDisabled();
    expect(screen.getByTestId('scene-save-template')).toBeDisabled();
  });

  it('без обработчиков (старые вызовы панели) кнопки не появляются', () => {
    render(
      wrap(
        createElement(SceneSettingsPanel, {
          scene: g5LayersScene(),
          readOnly: false,
          active: false,
          onSceneChange: vi.fn(),
          onToggleActive: vi.fn(),
          onDeleteScene: vi.fn(),
        }),
      ),
    );
    expect(screen.queryByTestId('scene-export-open')).toBeNull();
    expect(screen.queryByTestId('scene-duplicate-scene')).toBeNull();
    expect(screen.queryByTestId('scene-save-template')).toBeNull();
  });
});

describe('вкладка «Слои» в инспекторе', () => {
  it('рисует панель слоёв, а не свойства; выбор и буфер идут в контроллер', () => {
    const props = inspectorProps({ tab: 'layers' });
    render(wrap(createElement(SceneInspector, props)));
    expect(screen.getByTestId('scene-layers-panel')).toBeTruthy();
    expect(screen.queryByTestId('scene-export-open')).toBeNull();
    fireEvent.click(screen.getByText('Altar'));
    expect(props.onSelectionChange).toHaveBeenCalledWith({
      kind: 'primitive',
      ids: [G5_IDS.label],
    });
    const copy = screen.getByTestId('scene-copy-selection');
    expect(copy).toBeDisabled();
    fireEvent.click(screen.getByTestId('scene-paste-selection'));
    expect(props.onPasteSelection).toHaveBeenCalledTimes(1);
    // Выделение с канваса доезжает до панели.
    const withSelection = inspectorProps({
      tab: 'layers',
      selection: { kind: 'primitive', ids: [G5_IDS.floor] },
    });
    cleanup();
    render(wrap(createElement(SceneInspector, withSelection)));
    expect(
      document.querySelector(`[data-layer-key="sp:${G5_IDS.floor}"]`),
    ).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('scene-copy-selection')).toBeEnabled();
  });
});
