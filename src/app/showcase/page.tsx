'use client';

import { ShowcaseLandingView } from '@/components/showcase/showcase-landing-view';

/**
 * Явный адрес витрины при `showcase.presentation=true`; `/` показывает тот же
 * экран только анониму, а вошедший по-прежнему видит дашборд.
 */
export default function ShowcasePage() {
  return <ShowcaseLandingView />;
}
