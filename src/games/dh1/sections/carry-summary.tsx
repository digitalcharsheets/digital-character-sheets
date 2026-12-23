'use client';

import { Info } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { cn } from '@/lib/utils';

import styles from '../sheet.module.css';

/**
 * ─── LANDMARK: CARRY SUMMARY ───────────────────────────────────────────────
 * Презентационная сводка груза: факт из инвентаря, лимиты по книжной таблице,
 * флаг перегруза и заметка к модификаторам. Значения считает редакция, здесь
 * только раскладка и подписи; игры в компоненте нет.
 *
 * Шкала нагрузки собирается из разбивки веса: броня, экипированное
 * оружие и инвентарь. Длина шкалы — Ноша; при перегрузе она растягивается до
 * общего веса, на «Ноше» стоит риска, а превышение заштриховано. Цвета сегментов
 * — диаграммные токены `--carry-*`, поэтому шкала читается в тёмной и светлой
 * темах; подписи и легенда остаются на обычных токенах текста.
 *
 * «Как считается» — единственное место с полным расчётом: состав общего веса
 * (инвентарь + броня + экипированное оружие), формула SB/TB и правило
 * округления своей редакции. «Модификаторы» — свободная заметка для ручных
 * поправок; рядом с полем так и написано, что на расчёт она не влияет.
 */
interface CarrySummaryProps {
  title: string;
  values: {
    total: string;
    carry: string;
    lift: string;
    push: string;
  };
  /** Числовая разбивка фактического веса для шкалы и легенды. */
  breakdown: {
    armor: number;
    weapons: number;
    inventory: number;
  };
  /** Числовой предел «Ноша»: от него считаются шкала, запас и перегруз. */
  carryLimit: number;
  /** Формат килограммов редакции (`formatKg`). */
  formatWeight: (value: number) => string;
  labels: {
    total: string;
    carry: string;
    lift: string;
    push: string;
    armor: string;
    weapons: string;
    inventory: string;
    free: string;
    overload: string;
    encumbered: string;
    capped: string;
    notes: string;
    notesHint: string;
    unit: string;
    how: string;
    sb: string;
    tb: string;
    bar: string;
    howWeight: string;
    howLimits: string;
    howSb: string;
    howTb: string;
    howSbExample: string;
    howTbExample: string;
    howFormula: string;
    howOverload: string;
    howRounding: string;
  };
  encumbered: boolean;
  capped: boolean;
  notes: string;
  notesEditing: boolean;
  onNotesBlur: (value: string) => void;
  className?: string;
}

function SummaryValue({
  label,
  value,
  unit,
}: {
  label: string;
  value: string;
  unit: string;
}) {
  return (
    <div className="bg-background/50 rounded border p-2 text-center">
      <div className="text-muted-foreground text-10px uppercase">{label}</div>
      <div className="text-sm font-bold">
        {value}{' '}
        <span className="text-muted-foreground text-10px font-normal">
          {unit}
        </span>
      </div>
    </div>
  );
}

function percentOf(value: number, scale: number): string {
  if (!(scale > 0)) return '0%';
  const pct = Math.min((value / scale) * 100, 100);
  return `${pct}%`;
}

export function CarrySummary({
  title,
  values,
  breakdown,
  carryLimit,
  formatWeight,
  labels,
  encumbered,
  capped,
  notes,
  notesEditing,
  onNotesBlur,
  className,
}: CarrySummaryProps) {
  const total = breakdown.armor + breakdown.weapons + breakdown.inventory;
  const overLimit = encumbered || total > carryLimit;
  const scale = Math.max(carryLimit, total);
  const armorPct = percentOf(breakdown.armor, scale);
  const weaponsPct = percentOf(breakdown.weapons, scale);
  const inventoryPct = percentOf(breakdown.inventory, scale);
  const markerPct = overLimit && scale > 0 ? (carryLimit / scale) * 100 : null;
  const free = Math.max(carryLimit - total, 0);
  const overBy = Math.max(total - carryLimit, 0);
  const armorLeft = 0;
  const weaponsLeft = (breakdown.armor / Math.max(scale, 1)) * 100;
  const inventoryLeft =
    ((breakdown.armor + breakdown.weapons) / Math.max(scale, 1)) * 100;

  return (
    <div
      className={cn('rounded-lg border p-3', className)}
      data-testid="carry-summary"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
          {title}
        </h4>
        <div className="flex flex-wrap items-center gap-2">
          <Popover>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="dense"
                aria-label={labels.how}
                data-testid="carry-info"
                className="text-muted-foreground gap-1"
              >
                <Info className="h-3.5 w-3.5" aria-hidden />
                {labels.how}
              </Button>
            </PopoverTrigger>
            <PopoverContent
              side="bottom"
              align="end"
              sideOffset={6}
              collisionPadding={8}
              aria-label={labels.how}
              data-testid="carry-info-content"
              className="w-[22.5rem] max-w-[calc(100vw-1.5rem)] p-3 text-xs leading-relaxed"
            >
              <p className="text-sm font-semibold">{labels.how}</p>
              <p className="text-muted-foreground mt-1">{labels.howWeight}</p>
              <div className="bg-border my-2 h-px" />
              <p className="text-muted-foreground">{labels.howLimits}</p>
              <div className="mt-2 space-y-1">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="flex items-baseline gap-1.5">
                    <span className="bg-muted text-10px inline-flex min-w-6 justify-center rounded px-1 py-0.5 font-semibold">
                      {labels.sb}
                    </span>
                    {labels.howSb}
                  </span>
                  <span className="text-muted-foreground text-10px tabular-nums">
                    {labels.howSbExample}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="flex items-baseline gap-1.5">
                    <span className="bg-muted text-10px inline-flex min-w-6 justify-center rounded px-1 py-0.5 font-semibold">
                      {labels.tb}
                    </span>
                    {labels.howTb}
                  </span>
                  <span className="text-muted-foreground text-10px tabular-nums">
                    {labels.howTbExample}
                  </span>
                </div>
                <div className="bg-primary/10 mt-2 rounded px-2 py-1.5 tabular-nums">
                  {labels.howFormula}
                </div>
              </div>
              <p className="text-muted-foreground text-10px mt-2">
                {labels.howOverload} {labels.howRounding}
              </p>
            </PopoverContent>
          </Popover>
          {encumbered && (
            <span className="bg-destructive/10 text-destructive-soft-foreground text-10px rounded px-2 py-0.5 font-bold uppercase">
              {labels.encumbered}
            </span>
          )}
        </div>
      </div>

      <div className="mb-2.5">
        <div
          role="img"
          aria-label={labels.bar}
          data-testid="carry-bar"
          className="bg-muted relative h-2.5 overflow-hidden rounded-full"
        >
          <span
            data-carry-segment="armor"
            className={cn(styles.carrySegArmor, 'absolute inset-y-0')}
            style={{ left: `${armorLeft}%`, width: armorPct }}
          />
          <span
            data-carry-segment="weapons"
            className={cn(styles.carrySegWeapons, 'absolute inset-y-0')}
            style={{ left: `${weaponsLeft}%`, width: weaponsPct }}
          />
          <span
            data-carry-segment="inventory"
            className={cn(styles.carrySegInventory, 'absolute inset-y-0')}
            style={{ left: `${inventoryLeft}%`, width: inventoryPct }}
          />
          {markerPct !== null && (
            <>
              <span
                data-testid="carry-over-zone"
                className={cn(
                  styles.carryOverZone,
                  'pointer-events-none absolute inset-y-0',
                )}
                style={{ left: `${markerPct}%`, right: 0 }}
              />
              <span
                data-testid="carry-marker"
                className="bg-foreground pointer-events-none absolute inset-y-0 z-10 w-0.5 -translate-x-1/2"
                style={{ left: `${markerPct}%` }}
              />
            </>
          )}
        </div>
        <div className="text-muted-foreground text-11px mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-1">
          <span
            data-testid="carry-legend-armor"
            className="inline-flex items-center gap-1.5"
          >
            <span
              className={cn(
                styles.carryDotArmor,
                'h-2 w-2 shrink-0 rounded-sm',
              )}
            />
            {labels.armor}{' '}
            <span className="text-foreground font-semibold tabular-nums">
              {formatWeight(breakdown.armor)} {labels.unit}
            </span>
          </span>
          <span
            data-testid="carry-legend-weapons"
            className="inline-flex items-center gap-1.5"
          >
            <span
              className={cn(
                styles.carryDotWeapons,
                'h-2 w-2 shrink-0 rounded-sm',
              )}
            />
            {labels.weapons}{' '}
            <span className="text-foreground font-semibold tabular-nums">
              {formatWeight(breakdown.weapons)} {labels.unit}
            </span>
          </span>
          <span
            data-testid="carry-legend-inventory"
            className="inline-flex items-center gap-1.5"
          >
            <span
              className={cn(
                styles.carryDotInventory,
                'h-2 w-2 shrink-0 rounded-sm',
              )}
            />
            {labels.inventory}{' '}
            <span className="text-foreground font-semibold tabular-nums">
              {formatWeight(breakdown.inventory)} {labels.unit}
            </span>
          </span>
          <span
            data-testid="carry-legend-free"
            className={cn(
              'ml-auto whitespace-nowrap',
              overLimit && 'text-destructive-soft-foreground',
            )}
          >
            {overLimit
              ? `${labels.overload} +${formatWeight(overBy)} ${labels.unit}`
              : `${labels.free} ${formatWeight(free)} ${labels.unit}`}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <SummaryValue
          label={labels.total}
          value={values.total}
          unit={labels.unit}
        />
        <SummaryValue
          label={labels.carry}
          value={values.carry}
          unit={labels.unit}
        />
        <SummaryValue
          label={labels.lift}
          value={values.lift}
          unit={labels.unit}
        />
        <SummaryValue
          label={labels.push}
          value={values.push}
          unit={labels.unit}
        />
      </div>
      {capped && (
        <p className="text-muted-foreground text-10px mt-2">{labels.capped}</p>
      )}
      <div className="mt-2 space-y-1">
        <Label className="text-muted-foreground text-10px">
          {labels.notes}
        </Label>
        {notesEditing ? (
          <Input
            defaultValue={notes}
            aria-label={labels.notes}
            className="h-8"
            onBlur={(event) => onNotesBlur(event.target.value)}
          />
        ) : (
          <p className="text-sm break-words">{notes || '-'}</p>
        )}
        <p className="text-muted-foreground text-10px mt-1">
          {labels.notesHint}
        </p>
      </div>
    </div>
  );
}
