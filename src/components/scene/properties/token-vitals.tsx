'use client';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useTranslation } from '@/context/language-context';
import {
  updateTokenManualVitals,
  type SceneRecord,
  type SceneToken,
} from '@/lib/scene';

/**
 * ─── LANDMARK: TOKEN MANUAL VITALS ────────────────────────────────────────
 * Ручные HP «несвязанного» токена: текущее/максимум и полоса. Один блок на
 * редактор (вкладка «Свойства») и экран ведения: разметка и ids совпадают,
 * поэтому правка в одном месте не расходится с другим. У связанного с листом
 * токена блок не показывается — HP приходит из листа.
 */
export function TokenVitalsFields({
  scene,
  token,
  readOnly,
  idPrefix,
  testIdPrefix,
  onSceneChange,
}: {
  scene: SceneRecord;
  token: SceneToken;
  readOnly: boolean;
  /** Префикс id полей: `token-vitals` в редакторе, `run-vitals` в ведении. */
  idPrefix: string;
  /** Префикс data-testid для визуальных сценариев ведения. */
  testIdPrefix?: string;
  onSceneChange: (scene: SceneRecord) => void;
}) {
  const { t } = useTranslation();
  const current = token.manualVitals?.current ?? 0;
  const max = Math.max(1, token.manualVitals?.max ?? 1);
  const percent = Math.max(0, Math.min(100, Math.round((current / max) * 100)));
  return (
    <div className="space-y-1">
      <Label htmlFor={`${idPrefix}-current`}>{t('scenes.vitalsLabel')}</Label>
      <div className="grid grid-cols-2 gap-2">
        <Input
          id={`${idPrefix}-current`}
          type="number"
          min={0}
          max={9999}
          value={current}
          disabled={readOnly}
          aria-label={t('scenes.vitalsCurrent')}
          {...(testIdPrefix
            ? { 'data-testid': `${testIdPrefix}-current` }
            : {})}
          onChange={(event) =>
            onSceneChange(
              updateTokenManualVitals(scene, token.id, {
                current: Number(event.target.value),
              }),
            )
          }
        />
        <Input
          id={`${idPrefix}-max`}
          type="number"
          min={1}
          max={9999}
          value={token.manualVitals?.max ?? 1}
          disabled={readOnly}
          aria-label={t('scenes.vitalsMax')}
          {...(testIdPrefix ? { 'data-testid': `${testIdPrefix}-max` } : {})}
          onChange={(event) =>
            onSceneChange(
              updateTokenManualVitals(scene, token.id, {
                max: Number(event.target.value),
              }),
            )
          }
        />
      </div>
      <p className="text-muted-foreground text-xs">
        {t('scenes.manualVitalsHint')}
      </p>
      <div
        className="bg-muted h-2 overflow-hidden rounded-full"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={current}
        aria-label={t('scenes.vitalsLabel')}
      >
        <span
          className="bg-primary block h-full rounded-full transition-[width]"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}
