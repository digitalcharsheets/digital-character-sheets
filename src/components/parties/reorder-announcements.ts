import type { Announcements } from '@dnd-kit/core';

import type { TranslationKey } from '@/lib/i18n';
import type { TranslationVars } from '@/lib/i18n/interpolate';

/**
 * Одинаковые screen-reader-анонсы для drag-and-drop списков: главная
 * страница, карточки сцен и другие сортируемые наборы говорят с
 * пользователем одними фразами и не дублируют `Announcements` в каждом
 * компоненте.
 */
export function buildReorderAnnouncements(
  t: (key: TranslationKey, vars?: TranslationVars) => string,
  nameById: ReadonlyMap<string, string>,
): Announcements {
  return {
    onDragStart: ({ active }) =>
      t('common.reorderPicked', {
        name: nameById.get(String(active.id)) ?? '',
      }),
    onDragOver: ({ over }) =>
      t('common.reorderOver', {
        name: nameById.get(String(over?.id)) ?? '',
      }),
    onDragEnd: () => t('common.reorderDropped'),
    onDragCancel: () => t('common.reorderCancelled'),
  };
}
