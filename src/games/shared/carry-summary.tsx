'use client';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: CARRY SUMMARY ───────────────────────────────────────────────
 * Презентационная сводка груза: факт из инвентаря, лимиты по книжной таблице,
 * флаг перегруза и заметка к модификаторам. Значения считает редакция, здесь
 * только раскладка и подписи; игры в компоненте нет.
 */
interface CarrySummaryProps {
  title: string;
  values: {
    total: string;
    carry: string;
    lift: string;
    push: string;
  };
  labels: {
    total: string;
    carry: string;
    lift: string;
    push: string;
    encumbered: string;
    capped: string;
    notes: string;
    hint: string;
    unit: string;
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

export function CarrySummary({
  title,
  values,
  labels,
  encumbered,
  capped,
  notes,
  notesEditing,
  onNotesBlur,
  className,
}: CarrySummaryProps) {
  return (
    <div className={cn('rounded-lg border p-3', className)}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
          {title}
        </h4>
        {encumbered && (
          <span className="bg-destructive/10 text-destructive-soft-foreground text-10px rounded px-2 py-0.5 font-bold uppercase">
            {labels.encumbered}
          </span>
        )}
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
      </div>
      <p className="text-muted-foreground text-10px mt-1">{labels.hint}</p>
    </div>
  );
}
