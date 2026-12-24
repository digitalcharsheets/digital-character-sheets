import { BootScreen, type BootVariant } from '@/components/boot/boot-screen';
import { cn } from '@/lib/utils';

export function Loader({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn('text-primary-soft-foreground animate-spin', className)}
    >
      <path d="M21 12a9 9 0 1 1-6.219-8.56" />
    </svg>
  );
}

/**
 * Полноэкранный экран запуска страницы.
 *
 * Отдельным компонентом, а не `app/loading.tsx`: файл `loading.tsx` в App
 * Router создаёт Suspense-границу вокруг страницы, и на динамическом маршруте
 * сервер отдаёт оболочку с заглушкой раньше, чем страница успевает вызвать
 * `notFound()` — настоящий 404 превращался в 200 с экраном «не найдено» в
 * теле ответа. Экран нужен страницам, которые ждут данные на клиенте.
 *
 * Сам индикатор — `BootScreen`: одинокий спиннер без стилей показывал бы
 * белое поле, а при устаревшей сборке ещё и оставался бы на нём навсегда.
 */
export function PageLoader({ variant = 'sheets' }: { variant?: BootVariant }) {
  return <BootScreen variant={variant} />;
}
