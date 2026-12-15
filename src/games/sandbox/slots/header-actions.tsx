'use client';

import { Sparkles } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  useCharacterContext,
  useToast,
  useTranslation,
} from '@/games/plugin-host';

import { getSandboxCapabilities } from '../capabilities';
import { totalScore } from '../rules';
import type { SandboxCharacter } from '../types';

/**
 * Слот `HeaderActions`: действие игры в шапке листа. Плагин сам решает, что
 * предложить игроку; хост только даёт место и контекст. Здесь — «усилить
 * Мощь»: кнопка показывает, что слот умеет писать в лист через host API и
 * сообщать результат тостом.
 */
export function SandboxHeaderActions({
  character,
}: {
  character: SandboxCharacter;
  isCompactView: boolean;
  isPhoneView: boolean;
}) {
  const { updateCharacter } = useCharacterContext();
  const { toast } = useToast();
  const { t } = useTranslation();
  const { maxStat } = getSandboxCapabilities();

  const boost = () => {
    const might = Math.min(maxStat, character.stats.might + 1);
    const stats = { ...character.stats, might };
    updateCharacter(character.id, {
      stats,
      total: totalScore(stats.might, stats.wits, character.manualTotal),
    });
    toast({
      title: t('sandbox.headerAction'),
      description: t('sandbox.headerActionDone'),
    });
  };

  return (
    <Button
      variant="outline"
      size="sm"
      className="ml-2 w-9 shrink-0 px-0 xl:w-auto xl:px-3"
      onClick={boost}
      aria-label={t('sandbox.headerAction')}
      data-testid="sandbox-boost"
      disabled={character.stats.might >= maxStat}
    >
      <Sparkles className="h-4 w-4" />
      <span className="hidden xl:inline">{t('sandbox.boost')}</span>
    </Button>
  );
}
