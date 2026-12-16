'use client';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import type { TranslationKey } from '@/lib/i18n';
import {
  GRANT_PRESET_IDS,
  GRANT_PRESETS,
  matchGrantPreset,
  type GrantPresetId,
} from '@/lib/parties/shared';

import type { GrantAccessValue } from './grant-access-fields';

/**
 * ─── LANDMARK: GRANT PRESET PICKER ────────────────────────────────────────
 * Быстрые пресеты доступа по умолчанию («Полный лист», «Без личного»,
 * «Только визитка») и явная отметка ручного состояния. Один компонент на
 * мастер создания стола и диалог доступа: набор пресетов и подписи не должны
 * разъезжаться. Пресет меняет только будущие гранты, а не уже выданные.
 */
const PRESET_LABELS: Record<GrantPresetId, TranslationKey> = {
  full: 'parties.presetFull',
  noPersonal: 'parties.presetNoPersonal',
  visitingCard: 'parties.presetVisiting',
};

export function GrantPresetPicker({
  value,
  onChange,
  testIdPrefix,
  suffix = '',
  disabled = false,
}: {
  value: GrantAccessValue;
  onChange: (next: GrantAccessValue) => void;
  testIdPrefix: string;
  /** Суффикс для строки конкретного персонажа (диалог доступа). */
  suffix?: string;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const preset = matchGrantPreset(value);
  const idSuffix = suffix ? `-${suffix}` : '';
  return (
    <div className="flex flex-wrap items-center gap-1">
      {GRANT_PRESET_IDS.map((id) => (
        <Button
          key={id}
          type="button"
          size="dense"
          variant={preset === id ? 'secondary' : 'ghost'}
          disabled={disabled}
          onClick={() =>
            onChange({
              mode: GRANT_PRESETS[id].mode,
              permissions: { ...GRANT_PRESETS[id].permissions },
            })
          }
          data-testid={`${testIdPrefix}-preset-${id}${idSuffix}`}
        >
          {t(PRESET_LABELS[id])}
        </Button>
      ))}
      {preset === null && (
        <Badge
          variant="outline"
          data-testid={`${testIdPrefix}-preset-manual${idSuffix}`}
        >
          {t('parties.presetManual')}
        </Badge>
      )}
    </div>
  );
}
