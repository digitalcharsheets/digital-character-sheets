'use client';

import {
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';

/**
 * Сенсоры перетаскивания для сортируемых списков: тянуть можно только за
 * ручку (порог 8 px отделяет drag от клика), а клавиатура получает
 * стандартный координатор dnd-kit — пробел поднимает элемент, стрелки
 * двигают, пробел опускает.
 */
export function useReorderSensors() {
  return useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
}
