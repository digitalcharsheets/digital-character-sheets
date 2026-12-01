'use client';

import * as React from 'react';

import { ChevronDown, ChevronRight } from 'lucide-react';

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useTranslation } from '@/games/plugin-host';

import {
  acquisitionTime,
  POPULATION_BANDS,
  type PopulationBand,
} from '../acquisition-time';
import { DH2E_AVAILABILITY, DH2E_CRAFTSMANSHIP } from '../dh2e-rules';
import { creationAcquisitionLimit, requisitionTarget } from '../influence';
import type { DH2Character } from '../types';

/**
 * ─── LANDMARK: DH2 REQUISITION ─────────────────────────────────────────────
 * Реквизиция 2e (с. 141): цель = Influence + модификатор доступности +
 * модификатор качества. Приложение только считает цель; бросок и разрешение
 * ГМ — за столом. Автоматическая доступность теста не требует.
 *
 * Время поиска — Таблица 5-5 книги DH1 (с. 225) по населению: в 2e своей
 * таблицы нет, а книга 1e даёт готовые броски. Блок свёрнут, чтобы длинные
 * подсказки не занимали снаряжение.
 */
export function RequisitionBlock({ character }: { character: DH2Character }) {
  const { t } = useTranslation();
  const [open, setOpen] = React.useState(true);
  const [availability, setAvailability] = React.useState('average');
  const [craftsmanship, setCraftsmanship] = React.useState('common');
  const [population, setPopulation] =
    React.useState<PopulationBand>('100k-plus');
  const availabilityId = React.useId();
  const craftsmanshipId = React.useId();
  const populationId = React.useId();

  const target = requisitionTarget(character, availability, craftsmanship);
  const limit = creationAcquisitionLimit(character);
  const search = acquisitionTime(availability, population);
  const signed = (value: number): string =>
    value > 0 ? `+${value}` : value < 0 ? `−${Math.abs(value)}` : '+0';
  const timeText = search
    ? `${search.spec.dice ?? search.spec.fixed} ${t(
        `dh2.timeUnit.${search.spec.unit}`,
      )}`
    : null;

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="bg-background/50 rounded-lg border"
    >
      <CollapsibleTrigger className="hover:bg-accent/40 flex w-full items-center justify-between gap-2 rounded-lg p-3 text-left transition-colors">
        <div className="min-w-0">
          <h4 className="text-lg font-semibold">{t('dh2.requisition')}</h4>
          <p className="text-muted-foreground text-xs">
            {t('dh2.requisitionHint')}
          </p>
        </div>
        {open ? (
          <ChevronDown className="h-5 w-5 shrink-0" />
        ) : (
          <ChevronRight className="h-5 w-5 shrink-0" />
        )}
      </CollapsibleTrigger>

      <CollapsibleContent className="space-y-3 px-3 pb-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label
              htmlFor={availabilityId}
              className="text-muted-foreground text-xs"
            >
              {t('dh2.availability')}
            </Label>
            <Select value={availability} onValueChange={setAvailability}>
              <SelectTrigger id={availabilityId} className="h-8">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DH2E_AVAILABILITY.map((entry) => (
                  <SelectItem key={entry.id} value={entry.id}>
                    {t(entry.labelKey)} (
                    {entry.automatic
                      ? t('dh2.automatic')
                      : signed(entry.modifier ?? 0)}
                    )
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label
              htmlFor={craftsmanshipId}
              className="text-muted-foreground text-xs"
            >
              {t('dh2.craftsmanship')}
            </Label>
            <Select value={craftsmanship} onValueChange={setCraftsmanship}>
              <SelectTrigger id={craftsmanshipId} className="h-8">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DH2E_CRAFTSMANSHIP.map((entry) => (
                  <SelectItem key={entry.id} value={entry.id}>
                    {t(entry.labelKey)} ({signed(entry.modifier)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label
              htmlFor={populationId}
              className="text-muted-foreground text-xs"
            >
              {t('dh2.population')}
            </Label>
            <Select
              value={population}
              onValueChange={(value) => setPopulation(value as PopulationBand)}
            >
              <SelectTrigger id={populationId} className="h-8">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {POPULATION_BANDS.map((band) => (
                  <SelectItem key={band} value={band}>
                    {t(`dh2.population.${band}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1 rounded-md border p-2 text-sm">
            <p className="font-medium">
              {t('dh2.searchTime')}: {timeText}
              {search && search.multiplier > 1
                ? ` ${t('dh2.searchTimeMultiplier', {
                    value: search.multiplier,
                  })}`
                : ''}
            </p>
            <p className="text-muted-foreground text-xs">
              {t('dh2.searchTimeHint')}
            </p>
            {search && search.multiplier > 1 && (
              <p className="text-muted-foreground text-xs">
                {t('dh2.searchTimeRarePlus')}
              </p>
            )}
          </div>
        </div>

        <div className="space-y-1 rounded-md border p-2 text-sm">
          <p className="font-medium">
            {t('dh2.requisitionTarget')}:{' '}
            {target.automatic ? t('dh2.automatic') : target.total}
          </p>
          {!target.automatic && (
            <p className="text-muted-foreground text-xs">
              {t('dh2.influence')} {target.base} · {t('dh2.availability')}{' '}
              {signed(target.availability)} · {t('dh2.craftsmanship')}{' '}
              {signed(target.craftsmanship)}
            </p>
          )}
          <p className="text-muted-foreground text-xs">
            {t('dh2.influenceBonus')}: {limit} ·{' '}
            {t('dh2.creationAcquisitionHint')}: {limit}
          </p>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
