// src/app/tables/[id]/run/page.tsx
'use client';

import { useParams } from 'next/navigation';

import { GmRunScreen } from '@/components/parties/gm-run-screen';

/**
 * ─── LANDMARK: TABLE RUN PAGE (/tables/[id]/run) ──────────────────────────
 * Маршрут экрана ведения. Только ГМ: сессию и членство проверяет API, а
 * `GmRunScreen` показывает игроку и постороннему понятный отказ. Вкладки
 * стола и их адреса не меняются — ведение живёт отдельным полноэкранным
 * маршрутом и возвращает в стол явной кнопкой.
 */
export default function TableRunPage() {
  const params = useParams<{ id: string }>();
  return <GmRunScreen tableId={params?.id ?? ''} />;
}
