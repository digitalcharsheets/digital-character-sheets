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
  useSectionDraft,
  useTranslation,
} from '@/games/plugin-host';
import { cn } from '@/lib/utils';

import { FIELD_LIMITS } from '../../shared/limits';
import { SectionCard, type SandboxSectionProps } from '../kit';
import { purchaseKindKey } from '../labels';
import { buyPurchase, purchaseIssues, removePurchase } from '../progression';
import { freeExperience } from '../rules';
import { SANDBOX_PURCHASE_KINDS, type SandboxPurchaseKind } from '../types';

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
 * Черновик — только `xp` и `purchases`: покупка и удаление строки в правке
 * копятся до автосохранения, а в просмотре операции применяются сразу.
 * Открытый журнал — отдельный модальный Sheet со своими Save/Cancel.
 */
export function ProgressionSection({ character }: SandboxSectionProps) {
  const { updateCharacter, editMode, setEditMode } = useCharacterContext();
  const { t, language } = useTranslation();

  const [spendOpen, setSpendOpen] = React.useState(false);
  const [journalOpen, setJournalOpen] = React.useState(false);
  const [label, setLabel] = React.useState('');
  const [cost, setCost] = React.useState(0);
  const [kind, setKind] = React.useState<SandboxPurchaseKind>('advance');

  const source = React.useMemo(
    () => ({ xp: character.xp, purchases: character.purchases }),
    [character.xp, character.purchases],
  );
  const { draft, setPatch, setDraft } = useSectionDraft({
    source,
    syncKey: character.id,
    save: (value) => {
      if (
        value.xp.earned === character.xp.earned &&
        value.xp.spent === character.xp.spent &&
        value.purchases === character.purchases
      ) {
        return;
      }
      updateCharacter(character.id, {
        xp: value.xp,
        xpFree: freeExperience(value.xp),
        purchases: value.purchases,
      });
    },
  });

  const currentXp = editMode ? draft.xp : character.xp;
  const currentPurchases = editMode ? draft.purchases : character.purchases;
  const issues = purchaseIssues(label, cost, currentXp);
  const blocked = issues.includes('empty-label');

  const setEarned = (value: string) => {
    const parsed = clampInt(value, 0, FIELD_LIMITS.experience);
    setPatch({ xp: { ...draft.xp, earned: parsed } });
  };

  const buy = () => {
    if (blocked) return;
    // Диалог подтверждает покупку сам; в просмотре клик по Add включает
    // правку и кладёт строку в черновик, откуда её можно отменить.
    if (!editMode) setEditMode(true);
    const patch = buyPurchase(draft.purchases, draft.xp, {
      label,
      kind,
      cost,
    });
    setDraft({ xp: patch.xp, purchases: patch.purchases });
    setSpendOpen(false);
    setLabel('');
    setCost(0);
  };

  const deletePurchase = (id: string) => {
    if (editMode) {
      const patch = removePurchase(draft.purchases, draft.xp, id);
      setDraft({ xp: patch.xp, purchases: patch.purchases });
      return;
    }
    updateCharacter(
      character.id,
      removePurchase(character.purchases, character.xp, id),
    );
  };

  const rows = currentPurchases.map((purchase) => ({
    id: purchase.id,
    label: purchase.label,
    cost: purchase.cost,
    createdAt: purchase.createdAt,
    kind: t(
      purchase.kind === 'advance' ? 'sandbox.kindAdvance' : 'sandbox.kindGear',
    ),
  }));

  return (
    <SectionCard title={t('sandbox.progression')} testId="sandbox-progression">
      <div className="grid grid-cols-3 gap-3">
        <div className="space-y-1">
          <Label
            htmlFor="sandbox-xp-earned"
            className="text-muted-foreground text-sm"
          >
            {t('sandbox.xpEarned')}
          </Label>
          {editMode ? (
            <Input
              id="sandbox-xp-earned"
              type="number"
              min={0}
              max={FIELD_LIMITS.experience}
              value={draft.xp.earned}
              onChange={(event) => setEarned(event.target.value)}
            />
          ) : (
            <div className="flex min-h-10 items-center text-lg font-semibold">
              {character.xp.earned}
            </div>
          )}
        </div>
        <div className="space-y-1">
          <div className="text-muted-foreground text-sm">
            {t('sandbox.xpSpent')}
          </div>
          <div className="text-lg font-semibold" data-testid="sandbox-xp-spent">
            {currentXp.spent}
          </div>
        </div>
        <div className="space-y-1">
          <div className="text-muted-foreground text-sm">
            {t('sandbox.xpFree')}
          </div>
          <div
            className={cn(
              'text-lg font-semibold',
              freeExperience(currentXp) < 0 &&
                'text-destructive-soft-foreground',
            )}
            data-testid="sandbox-xp-free"
          >
            {editMode ? freeExperience(draft.xp) : character.xpFree}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-t pt-3">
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
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setJournalOpen(true)}
          data-testid="sandbox-journal"
          data-readonly-allow=""
        >
          <BookOpen className="mr-1 h-4 w-4" />
          {t('sandbox.journal')} ({currentPurchases.length})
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
        onDelete={deletePurchase}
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
}

function clampInt(value: string, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return min;
  return Math.min(Math.max(Math.trunc(parsed), min), max);
}
