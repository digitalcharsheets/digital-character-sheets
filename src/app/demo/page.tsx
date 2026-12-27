// src/app/demo/page.tsx
'use client';

import { DemoLandingView } from '@/components/demo-landing-view';

/**
 * Явный демо-маршрут `/demo`. Публичная витрина живёт на `/` (для гостя) и
 * `/showcase`; этот экран — интерактивное демо с выбором редакции и листом.
 */
export default function DemoPage() {
  return <DemoLandingView />;
}
