'use client';

import * as React from 'react';

import { BookOpen, Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  ExperienceLogSheet,
  useCharacterContext,
  useTranslation,
} from '@/games/plugin-host';
import { cn } from '@/lib/utils';

import { FIELD_LIMITS } from '../../shared/limits';
import { purchaseKindKey } from '../labels';
import { buyPurchase, purchaseIssues, removePurchase } from '../progression';
import { freeExperience } from '../rules';
import { SANDBOX_PURCHASE_KINDS, type SandboxPurchaseKind } from '../types';
import {
  SectionCard,
  type SandboxSectionProps,
  type SectionHandle,
} from '../ui-helpers';

/**
 * ─── PATTERN: PROGRESSION JOURNAL (P05) ───────────────────────────────────
 * Опыт и покупки. Покупка — не отдельное поле, а строка журнала и списание
 * одной операцией; удаление строки возвращает ровно её стоимость. Поэтому
 * `spent` всегда равен сумме журнала, а расхождение видно сразу.
 *
 * Проверки мягкие: не хватает опыта — показываем причину, но купить можно
 * («ГМ разрешил»). Запрещена только пустая подпись: такую строку потом не
 * опознать.
 *
 * Правки здесь немедленные, в отличие от секций с текстом: счётчики и
 * журнал — операции, а не черновик. Поэтому `saveAll` секции ничего не
 * делает, но контракт листа соблюдает.
 */
export const ProgressionSection = React.forwardRef<
  SectionHandle,
  SandboxSectionProps
>(function ProgressionSection({ character, showEditButtons }, ref) {
  const { updateCharacter } = useCharacterContext();
  const { t, language } = useTranslation();

  const [spendOpen, setSpendOpen] = React.useState(false);
  const [journalOpen, setJournalOpen] = React.useState(false);
  const [label, setLabel] = React.useState('');
  const [cost, setCost] = React.useState(0);
  const [kind, setKind] = React.useState<SandboxPurchaseKind>('advance');

  React.useImperativeHandle(ref, () => ({ saveAll: () => {} }));

  const issues = purchaseIssues(label, cost, character.xp);
  const blocked = issues.includes('empty-label');

  const setEarned = (value: string) => {
    const parsed = clampInt(value, 0, FIELD_LIMITS.experience);
    updateCharacter(character.id, {
      xp: { ...character.xp, earned: parsed },
      xpFree: freeExperience({ ...character.xp, earned: parsed }),
    });
  };

  const buy = () => {
    if (blocked) return;
    updateCharacter(
      character.id,
      buyPurchase(character.purchases, character.xp, {
        label,
        kind,
        cost,
      }),
    );
    setSpendOpen(false);
    setLabel('');
    setCost(0);
  };

  const rows = character.purchases.map((purchase) => ({
    id: purchase.id,
    label: purchase.label,
    cost: purchase.cost,
    createdAt: purchase.createdAt,
    kind: t(
      purchase.kind === 'advance' ? 'sandbox.kindAdvance' : 'sandbox.kindGear',
    ),
  }));

  return (
    <SectionCard
      title={t('sandbox.progression')}
      editing={false}
      onEdit={() => {}}
      onSave={() => {}}
      showEditButtons={false}
      testId="sandbox-progression"
    >
      <div className="grid grid-cols-3 gap-3">
        <div className="space-y-1">
          <Label
            htmlFor="sandbox-xp-earned"
            className="text-muted-foreground text-sm"
          >
            {t('sandbox.xpEarned')}
          </Label>
          {showEditButtons ? (
            <Input
              id="sandbox-xp-earned"
              type="number"
              min={0}
              max={FIELD_LIMITS.experience}
              value={character.xp.earned}
              onChange={(event) => setEarned(event.target.value)}
              className="h-9"
            />
          ) : (
            <div className="flex min-h-9 items-center text-lg font-semibold">
              {character.xp.earned}
            </div>
          )}
        </div>
        <div className="space-y-1">
          <div className="text-muted-foreground text-sm">
            {t('sandbox.xpSpent')}
          </div>
          <div className="text-lg font-semibold" data-testid="sandbox-xp-spent">
            {character.xp.spent}
          </div>
        </div>
        <div className="space-y-1">
          <div className="text-muted-foreground text-sm">
            {t('sandbox.xpFree')}
          </div>
          <div
            className={cn(
              'text-lg font-semibold',
              character.xpFree < 0 && 'text-destructive-soft-foreground',
            )}
            data-testid="sandbox-xp-free"
          >
            {character.xpFree}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-t pt-3">
        {showEditButtons && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setSpendOpen(true)}
            data-testid="sandbox-spend"
          >
            <Plus className="mr-1 h-4 w-4" />
            {t('sandbox.spendXp')}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setJournalOpen(true)}
        >
          <BookOpen className="mr-1 h-4 w-4" />
          {t('sandbox.journal')} ({character.purchases.length})
        </Button>
      </div>

      <ExperienceLogSheet
        open={journalOpen}
        onOpenChange={setJournalOpen}
        title={t('sandbox.journal')}
        description={t('sandbox.journalDescription')}
        empty={t('sandbox.journalEmpty')}
        deleteLabel={t('sandbox.removePurchase')}
        editLabel={t('common.edit')}
        saveLabel={t('common.save')}
        cancelLabel={t('common.cancel')}
        sortNewestLabel={t('common.sortNewestFirst')}
        sortOldestLabel={t('common.sortOldestFirst')}
        language={language}
        rows={rows}
        onDelete={(id) =>
          updateCharacter(
            character.id,
            removePurchase(character.purchases, character.xp, id),
          )
        }
      />

      <Dialog open={spendOpen} onOpenChange={setSpendOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('sandbox.spendXp')}</DialogTitle>
            <DialogDescription>
              {t('sandbox.spendXpDescription')}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="sandbox-purchase-label">
                {t('sandbox.purchaseLabel')}
              </Label>
              <Input
                id="sandbox-purchase-label"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="sandbox-purchase-cost">
                  {t('sandbox.cost')}
                </Label>
                <Input
                  id="sandbox-purchase-cost"
                  type="number"
                  min={0}
                  max={FIELD_LIMITS.money}
                  value={cost}
                  onChange={(event) =>
                    setCost(clampInt(event.target.value, 0, FIELD_LIMITS.money))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sandbox-purchase-kind">
                  {t('sandbox.purchaseKind')}
                </Label>
                <Select
                  value={kind}
                  onValueChange={(value) =>
                    setKind(value as SandboxPurchaseKind)
                  }
                >
                  <SelectTrigger id="sandbox-purchase-kind">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SANDBOX_PURCHASE_KINDS.map((value) => (
                      <SelectItem key={value} value={value}>
                        {t(purchaseKindKey(value))}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {issues.length > 0 && (
              <ul
                className="text-destructive-soft-foreground space-y-1 text-xs"
                data-testid="purchase-issues"
              >
                {issues.map((issue) => (
                  <li key={issue}>
                    {t(
                      issue === 'empty-label'
                        ? 'sandbox.issueEmptyLabel'
                        : 'sandbox.issueNoXp',
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setSpendOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button type="button" onClick={buy} disabled={blocked}>
              {issues.includes('no-xp')
                ? t('sandbox.buyAnyway')
                : t('sandbox.buy')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SectionCard>
  );
});

function clampInt(value: string, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return min;
  return Math.min(Math.max(Math.trunc(parsed), min), max);
}
