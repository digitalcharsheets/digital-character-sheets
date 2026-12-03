import type { CSSProperties } from 'react';

/**
 * ─── LANDMARK: OVERLAY_SCALE ────────────────────────────────────────────────
 * UI scale — это `transform: scale()` на оболочке приложения, а Radix рендерит
 * меню и диалоги в portal вне неё. Поэтому оверлеи получают тот же
 * `--ui-scale` отдельно: иначе при 150% они оставались бы 1:1.
 *
 * `scale` — индивидуальное CSS-свойство, оно складывается с `translate`,
 * которым Radix/диалог позиционирует элемент, и не ломает `top/left`.
 */
export const OVERLAY_SCALE_STYLE: CSSProperties = {
  scale: 'var(--ui-scale, 1)',
};

/**
 * Диалог центрируется через `left/top: 50%` и `translate(-50%, -50%)`.
 * Без поправки ширины при 150% он становится в 1.5 раза шире вьюпорта и
 * уезжает за края. Ширину/высоту задаём в единицах до масштаба: после
 * `scale` они снова укладываются в `100vw - 2rem`.
 */
export const OVERLAY_FIT_STYLE: CSSProperties = {
  width: 'calc((100vw - 2rem) * var(--ui-scale-inverse, 1))',
};

/**
 * Высоту ограничиваем только там, где диалог не задаёт свой `max-h-*`:
 * иначе inline-стиль перебил бы, например, `max-h-[80vh]` у игровых правил.
 */
export const OVERLAY_MAX_HEIGHT_STYLE: CSSProperties = {
  maxHeight: 'calc((100dvh - 2rem) * var(--ui-scale-inverse, 1))',
};

/**
 * Для popper-меню важна точка привязки: Radix уже посчитал сторону и точку привязки.
 * Масштабируем вокруг этой точки, чтобы меню росло от триггера внутрь
 * доступного места, а не уезжало за край.
 */
export const POPPER_SCALE_STYLE: CSSProperties = {
  ...OVERLAY_SCALE_STYLE,
  transformOrigin: 'var(--radix-popper-transform-origin, center)',
};
