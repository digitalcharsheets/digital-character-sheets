'use client';

import { DemoLanding } from '@/components/demo-landing';
import { AppFrame } from '@/components/layout/app-frame';
import { PrivateInstanceNotice } from '@/components/layout/private-instance-notice';

/**
 * ─── LANDMARK: DEMO_LANDING_VIEW ───────────────────────────────────────────
 * Маршрут «/demo»: общая шапка + демо-лендинг. Ссылка «создать персонажа»
 * ведёт на `/new`.
 *
 * Высота и скролл устроены как на остальных страницах приложения: корневой
 * layout держит html/body в 100dvh с overflow: hidden, поэтому документ сам
 * не прокручивается. Контент лендинга скроллится внутри <main>, иначе на
 * телефоне нижняя часть страницы оказывалась недоступной.
 */
export function DemoLandingView() {
  return (
    <AppFrame
      variant="demo"
      width="standard"
      className="bg-background"
      header={{ authAction: 'login' }}
    >
      {/* Уведомление приватного пресета — над лендингом, до заголовка:
          в публичном режиме компонент не рендерит ничего. */}
      <PrivateInstanceNotice />
      <DemoLanding createHref="/new" />
    </AppFrame>
  );
}
