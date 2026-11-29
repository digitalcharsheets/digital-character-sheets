import {
  Gauge,
  Info,
  Package,
  ScrollText,
  Sparkles,
  TrendingUp,
  TriangleAlert,
} from 'lucide-react';

import type { CardSummary, PluginNavItem } from '@/games/types';

import { SANDBOX_SECTION_IDS } from '../sections/ids';
import type { SandboxCharacter } from '../types';

/**
 * Слоты эталонного плагина: подпись шапки, мобильная навигация и карточка.
 * `CompactNav` отдаёт иконку: без неё мобильная навигация рисует пустое
 * место, а контракт слота (`plugin-slots.test.ts`) требует `icon`.
 */
export function sandboxHeaderSubtitle(
  character: SandboxCharacter,
  t: (key: string) => string,
): string {
  return `${t('sandbox.rank')}: ${character.rank} | ${t('sandbox.systemName')}`;
}

export function sandboxCompactNav(
  _character: SandboxCharacter,
): readonly PluginNavItem[] {
  return [
    {
      labelKey: 'sandbox.infoSection',
      id: SANDBOX_SECTION_IDS.info,
      icon: <Info className="h-5 w-5" />,
    },
    {
      labelKey: 'sandbox.derivedSection',
      id: SANDBOX_SECTION_IDS.derived,
      icon: <Gauge className="h-5 w-5" />,
    },
    {
      labelKey: 'sandbox.items',
      id: SANDBOX_SECTION_IDS.collection,
      icon: <Package className="h-5 w-5" />,
    },
    {
      labelKey: 'sandbox.progression',
      id: SANDBOX_SECTION_IDS.progression,
      icon: <TrendingUp className="h-5 w-5" />,
    },
    {
      labelKey: 'sandbox.conditions',
      id: SANDBOX_SECTION_IDS.conditions,
      icon: <TriangleAlert className="h-5 w-5" />,
    },
    {
      labelKey: 'sandbox.companion',
      id: SANDBOX_SECTION_IDS.companion,
      icon: <Sparkles className="h-5 w-5" />,
    },
    {
      labelKey: 'sandbox.notes',
      id: SANDBOX_SECTION_IDS.notes,
      icon: <ScrollText className="h-5 w-5" />,
    },
  ];
}

export function sandboxCardSummary(
  character: SandboxCharacter,
  t: (key: string) => string,
): CardSummary {
  return {
    text: `${t('sandbox.rank')} ${character.rank}`,
    badgeVariant: 'outline',
  };
}

export { SandboxHeaderActions } from './header-actions';
