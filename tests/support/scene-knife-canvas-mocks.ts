import { vi } from 'vitest';

/**
 * ─── LANDMARK: KNIFE CANVAS MOCKS ─────────────────────────────────────────
 * Общие моки для jsdom-тестов ножа: словарь отдаёт ключ как есть (`t`),
 * тост — шпион `toastMock` для проверки `knifeNothing`/`knifeGeometryFailed`.
 * Вынесены в support для canvas-тестов ножа, где харнесс (`@tests/...`)
 * вычисляется после этого модуля и получает уже замоканные хуки. В тестах,
 * импортирующих `@/`-хуки напрямую, моки остаются локальными: `@/`-группа
 * импортов вычисляется раньше `@tests`-группы.
 */

// Не vi.hoisted: его результат нельзя экспортировать из модуля (Vitest),
// а фабрика vi.mock ленивая и вызывается уже после инициализации этого файла.
export const toastMock = vi.fn();

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: toastMock, dismiss: vi.fn() }),
}));
