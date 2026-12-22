import { expect, type Locator } from '@playwright/test';

/**
 * ─── LANDMARK: DIALOG TITLE ALIGNMENT ──────────────────────────────────────
 * Заголовок диалога на `<sm` выравнивается по центру — и с иконкой, и без
 * неё; на `sm+` остаётся прижатым влево. Меряем именно текст (и иконку), а
 * не блок `h2`: блок занимает всю ширину и о выравнивании не говорит.
 */

interface DialogTitleGeometry {
  hasIcon: boolean;
  /** Левый край группы «иконка + текст» (или просто текста). */
  left: number;
  /** Центр группы по горизонтали. */
  center: number;
  /** Центр самого окна диалога. */
  boxCenter: number;
  /** Левый край контентной области: у `DialogContent` padding 24 px. */
  contentLeft: number;
}

/** Снять геометрию заголовка; `null` — в диалоге ещё нет `h2`. */
function measureDialogTitle(
  dialog: Locator,
): Promise<DialogTitleGeometry | null> {
  return dialog.evaluate((root) => {
    const title = root.querySelector('h2');
    if (!title) return null;
    const icon = title.querySelector('svg');
    const range = document.createRange();
    const last = title.lastChild;
    if (icon && last) {
      range.setStartAfter(icon);
      range.setEndAfter(last);
    } else {
      range.selectNodeContents(title);
    }
    const text = range.getBoundingClientRect();
    const iconBox = icon ? icon.getBoundingClientRect() : null;
    const left = iconBox ? Math.min(iconBox.left, text.left) : text.left;
    const right = iconBox ? Math.max(iconBox.right, text.right) : text.right;
    const box = root.getBoundingClientRect();
    return {
      hasIcon: !!iconBox,
      left,
      center: (left + right) / 2,
      boxCenter: box.left + box.width / 2,
      contentLeft: box.left + 24,
    };
  });
}

/**
 * Проверить выравнивание заголовка открытого диалога: на телефоне группа
 * «иконка + текст» (или просто текст) стоит по центру окна, на десктопе —
 * у левого края контента. Окно открывается с анимацией zoom-in, поэтому
 * метрика опрашивается до стабилизации, а не снимается в первом кадре.
 */
export async function expectDialogTitleAlignment(
  dialog: Locator,
  options: { icon: boolean; mobile: boolean },
): Promise<void> {
  const geometry = await measureDialogTitle(dialog);
  expect(geometry, 'заголовок диалога найден').not.toBeNull();
  expect(geometry!.hasIcon, 'иконка в заголовке').toBe(options.icon);
  await expect
    .poll(
      async () => {
        const box = await measureDialogTitle(dialog);
        if (!box) return Number.POSITIVE_INFINITY;
        return options.mobile
          ? Math.abs(box.center - box.boxCenter)
          : box.left - box.contentLeft;
      },
      {
        message: options.mobile
          ? 'на телефоне заголовок выровнен по центру'
          : 'на десктопе заголовок прижат влево',
      },
    )
    .toBeLessThanOrEqual(2);
}
