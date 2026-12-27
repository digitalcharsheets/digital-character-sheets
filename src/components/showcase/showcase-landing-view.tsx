'use client';

import { AppFrame } from '@/components/layout/app-frame';
import { PrivateInstanceNotice } from '@/components/layout/private-instance-notice';
import { ShowcaseLanding } from '@/components/showcase/showcase-landing';

/**
 * ─── LANDMARK: SHOWCASE_LANDING_VIEW ───────────────────────────────────────
 * Публичная витрина: гостевая главная `/` и явный `/showcase`.
 */
export function ShowcaseLandingView() {
  return (
    <AppFrame
      variant="demo"
      width="standard"
      className="bg-background"
      header={{ authAction: 'login' }}
    >
      <PrivateInstanceNotice />
      <ShowcaseLanding />
    </AppFrame>
  );
}
