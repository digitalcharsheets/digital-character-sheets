import { describe, expect, it } from 'vitest';

import {
  sceneRunPath,
  tableRunPath,
  tableSceneEditorPath,
  tableScenesPath,
} from '@/components/parties/gm-run-routes';

/**
 * ─── LANDMARK: GM RUN ROUTES ──────────────────────────────────────────────
 * Адреса ведения: вход на конкретную сцену (`?scene=`), вкладка «Сцены» для
 * явного перехода и переход в редактор. Один источник для шапки, просмотра,
 * редактора и deep-link сценариев. Возврат из ведения идёт по истории
 * (`navigateBackTo(tablePath)`), поэтому `tableScenesPath` — не цель кнопки
 * «Назад», а адрес явного перехода (например, «Перейти к сценам»).
 */
describe('маршруты ведения', () => {
  it('sceneRunPath ведёт в ведение с экранированным id сцены', () => {
    expect(sceneRunPath('party-1', 'sc_AAAAAAAAAA')).toBe(
      '/tables/party-1/run?scene=sc_AAAAAAAAAA',
    );
    expect(sceneRunPath('party 1', 'sc/a&b')).toBe(
      '/tables/party%201/run?scene=sc%2Fa%26b',
    );
  });

  it('базовые адреса ведения и сцен не изменились', () => {
    expect(tableRunPath('party-1')).toBe('/tables/party-1/run');
    expect(tableScenesPath('party-1')).toBe('/tables/party-1?tab=scenes');
    expect(tableSceneEditorPath('party-1', 'sc_1')).toBe(
      '/tables/party-1?tab=scenes&scene=sc_1',
    );
  });
});
