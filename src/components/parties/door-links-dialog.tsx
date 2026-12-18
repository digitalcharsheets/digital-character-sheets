'use client';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useTranslation } from '@/context/language-context';
import type {
  DoorLink,
  DoorLinkPlan,
  DoorLinkSkip,
  DoorLinkSkipReason,
} from '@/lib/parties/layout-door-links';
import { SCENE_LIMITS } from '@/lib/scene';

/**
 * ─── LANDMARK: DOOR LINKS DIALOG ──────────────────────────────────────────
 * Подтверждение авто-связи дверей: мастер видит пары «откуда → куда», которые
 * получат взаимные переходы, и пропущенные соседние пары с причиной. Пары с
 * уже сохранённым прямым порталом помечены как доделывание обратной стороны:
 * для них будет добавлен только недостающий портал. Пока применяется план,
 * кнопки и закрытие заблокированы: каждый PATCH сцены атомарен, и прерывать
 * серию на середине хуже, чем дождаться ответа.
 */
export function DoorLinksDialog({
  open,
  plan,
  names,
  applying,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  plan: DoorLinkPlan | null;
  names: ReadonlyMap<string, string>;
  applying: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  if (!plan) return null;

  const nameOf = (sceneId: string): string => names.get(sceneId) ?? sceneId;
  const reasonText = (reason: DoorLinkSkipReason): string => {
    switch (reason) {
      case 'already-linked':
        return t('scenes.doorLinkSkipAlreadyLinked');
      case 'no-door':
        return t('scenes.doorLinkSkipNoDoor');
      case 'no-match':
        return t('scenes.doorLinkSkipNoMatch');
      case 'limit':
        return t('scenes.doorLinkSkipLimit', {
          limit: SCENE_LIMITS.portalsPerScene,
        });
    }
  };
  const pairRow = (link: DoorLink) => (
    <li
      key={`${link.sourceSceneId}:${link.targetSceneId}`}
      data-testid="door-link-pair"
      data-source-scene-id={link.sourceSceneId}
      data-target-scene-id={link.targetSceneId}
      data-mode={link.mode}
      className="border-border rounded-md border px-2.5 py-1.5 text-sm"
    >
      {t('scenes.portalRoute', {
        from: nameOf(link.sourceSceneId),
        to: nameOf(link.targetSceneId),
      })}
      {link.mode === 'complete' ? (
        <>
          {' '}
          <span
            data-testid="door-link-complete"
            className="text-muted-foreground text-xs"
          >
            {t('scenes.doorLinkComplete')}
          </span>
        </>
      ) : null}
    </li>
  );
  const skipRow = (skip: DoorLinkSkip) => (
    <li
      key={`${skip.sourceSceneId}:${skip.targetSceneId}`}
      data-testid="door-link-skip"
      data-source-scene-id={skip.sourceSceneId}
      data-target-scene-id={skip.targetSceneId}
      data-reason={skip.reason}
      className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-sm"
    >
      <span>
        {nameOf(skip.sourceSceneId)} ↔ {nameOf(skip.targetSceneId)}
      </span>
      <span className="text-muted-foreground text-xs">
        {reasonText(skip.reason)}
      </span>
    </li>
  );

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent data-testid="door-links-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{t('scenes.doorLinksTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('scenes.doorLinksDesc')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-3">
          <section>
            <h3 className="text-sm font-medium">
              {t('scenes.doorLinksPairsTitle', {
                count: plan.links.length,
              })}
            </h3>
            <ul className="mt-1.5 space-y-1" data-testid="door-link-pair-list">
              {plan.links.map(pairRow)}
            </ul>
          </section>
          {plan.skipped.length > 0 ? (
            <section>
              <h3 className="text-sm font-medium">
                {t('scenes.doorLinksSkippedTitle', {
                  count: plan.skipped.length,
                })}
              </h3>
              <ul
                className="mt-1.5 space-y-1"
                data-testid="door-link-skipped-list"
              >
                {plan.skipped.map(skipRow)}
              </ul>
            </section>
          ) : null}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="door-link-cancel" disabled={applying}>
            {t('common.cancel')}
          </AlertDialogCancel>
          <AlertDialogAction
            data-testid="door-link-confirm"
            disabled={applying}
            onClick={(event) => {
              // Radix закрывает диалог по клику; при ошибке он должен
              // закрыться только после ответа, поэтому закрываем вручную.
              event.preventDefault();
              onConfirm();
            }}
          >
            {applying
              ? t('scenes.doorLinksApplying')
              : t('scenes.doorLinksConfirm', { count: plan.links.length })}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
