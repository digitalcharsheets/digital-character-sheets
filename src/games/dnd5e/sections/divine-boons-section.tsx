'use client';

import * as React from 'react';

import { Plus, Trash2 } from 'lucide-react';

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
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
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import {
  useCharacterContext,
  useSectionDraft,
  useTranslation,
} from '@/games/plugin-host';
import { cn } from '@/lib/utils';

import { DivineBoonsDialog } from './divine-boons-dialog';

interface DivineBoonsSectionProps {
  /**
   * Префикс для `id`: нужен, когда секция рендерится ещё и в листе
   * компаньона — иначе на странице появляются дубли `id`, а на них
   * держатся `htmlFor`, `aria-*`, якоря и селекторы `#...` в тестах.
   */
  idPrefix?: string;
  characterId: string;
  initialBoons?: string[];
  isCompactView: boolean;
  activeCompactSection: string;
  /**
   * Маршрут патча для листа компаньона: массив `companions` пишет общий
   * черновик списка, а вложенная секция отдаёт ему свои поля.
   */
  onPersist?: (patch: { divineBoons: string[] }) => void;
}

const EMPTY_BOONS: string[] = [];

function sameBoons(next: readonly string[], current: readonly string[]) {
  return (
    next.length === current.length &&
    next.every((boon, index) => boon === current[index])
  );
}

export function DndDivineBoonsSection({
  characterId,
  initialBoons,
  isCompactView,
  activeCompactSection,
  onPersist,
  idPrefix,
}: DivineBoonsSectionProps) {
  const idp = idPrefix ? `${idPrefix}-` : '';
  const { updateCharacter, editMode, setEditMode, readOnly } =
    useCharacterContext();
  const { t } = useTranslation();

  const [isOpen, setIsOpen] = React.useState(true);
  const [isBoonsDialogOpen, setIsBoonsDialogOpen] = React.useState(false);
  const [boonToDelete, setBoonToDelete] = React.useState<number | null>(null);
  const source = initialBoons ?? EMPTY_BOONS;
  const { draft: divineBoons, setDraft: setDivineBoons } = useSectionDraft<
    string[]
  >({
    source,
    syncKey: characterId,
    save: (value) => {
      // Пустые строки не уходят в лист; если только они и были добавлены,
      // запись не делается, а при выходе из правки их убирает `discardAll`.
      const meaningful = value.filter((boon) => boon.trim() !== '');
      if (sameBoons(meaningful, source)) return;
      if (onPersist) {
        onPersist({ divineBoons: meaningful });
        return;
      }
      updateCharacter(characterId, { divineBoons: meaningful });
    },
  });

  const handleAddBoon = (boon: { name: string; description: string }) => {
    const boonString = boon.description
      ? `${boon.name}: ${boon.description}`
      : boon.name;
    // Подтверждение диалога пишется в черновик: «Не сохранять» отменит дар.
    if (!editMode) setEditMode(true);
    setDivineBoons((prev) => [...prev, boonString]);
  };

  const handleDeleteBoon = (index: number) => {
    setBoonToDelete(index);
  };

  const confirmDeleteBoon = () => {
    if (boonToDelete !== null) {
      setDivineBoons((prev) => prev.filter((_, idx) => idx !== boonToDelete));
      setBoonToDelete(null);
    }
  };

  return (
    <>
      <Accordion
        id={`${idp}divine-boons-section`}
        type="single"
        collapsible
        defaultValue="expanded"
        onValueChange={(val) => setIsOpen(val === 'expanded')}
        className={cn('flex-1', !isOpen && 'md:self-start')}
      >
        <AccordionItem value="expanded" className="border-0">
          <Card className="flex h-full flex-col overflow-hidden border-2">
            <CardHeader className="bg-muted/5 flex flex-row items-center justify-between px-4 pt-2 pb-2">
              <AccordionTrigger className="flex flex-1 items-center justify-between py-0 hover:no-underline">
                <Label className="text-muted-foreground text-10px font-bold tracking-tight uppercase">
                  {t('dnd.divineBoons')}
                </Label>
              </AccordionTrigger>
              {!readOnly && (
                <Button
                  data-testid="add-boon-button"
                  size="sm"
                  variant="outline"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsBoonsDialogOpen(true);
                  }}
                >
                  <Plus className="mr-1 h-3 w-3" />
                  {t('common.add')}
                </Button>
              )}
            </CardHeader>
            <AccordionContent>
              <CardContent className="p-4 pt-0">
                {divineBoons.length === 0 ? (
                  <p className="text-muted-foreground py-4 text-center text-xs italic">
                    {t('dnd.noDivineBoons')}
                  </p>
                ) : (
                  <div
                    className={cn(
                      'grid gap-2',
                      divineBoons.length > 4
                        ? 'grid-cols-1 md:grid-cols-2'
                        : 'grid-cols-1',
                    )}
                  >
                    {divineBoons.map((boon, i) => {
                      const [boonName, ...boonDescParts] = boon.split(': ');
                      const boonDesc = boonDescParts.join(': ');

                      return (
                        <Accordion
                          key={i}
                          type="single"
                          collapsible
                          className="w-full rounded-lg border"
                        >
                          <AccordionItem value={`boon-${i}`} className="px-3">
                            <div className="flex items-center justify-between">
                              <AccordionTrigger className="flex-1 py-2 text-left hover:no-underline">
                                <span className="text-sm font-semibold">
                                  {boonName}
                                </span>
                              </AccordionTrigger>
                              {editMode && !readOnly && (
                                <Button
                                  variant="ghost"
                                  size="icon-xs"
                                  className="text-destructive-soft-foreground hover:text-destructive-soft-foreground ml-2 shrink-0"
                                  aria-label={t('common.delete')}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteBoon(i);
                                  }}
                                >
                                  <Trash2 className="h-3 w-3" />
                                </Button>
                              )}
                            </div>
                            {boonDesc && (
                              <AccordionContent className="pt-1 pb-3">
                                <p className="text-muted-foreground text-xs leading-relaxed">
                                  {boonDesc}
                                </p>
                              </AccordionContent>
                            )}
                          </AccordionItem>
                        </Accordion>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </AccordionContent>
          </Card>
        </AccordionItem>
      </Accordion>

      <DivineBoonsDialog
        open={isBoonsDialogOpen}
        onOpenChange={setIsBoonsDialogOpen}
        onAddBoon={handleAddBoon}
      />

      <AlertDialog
        open={boonToDelete !== null}
        onOpenChange={() => setBoonToDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('dnd.deleteDivineBoon')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('dnd.deleteBoonWarning')}
              {boonToDelete !== null && divineBoons[boonToDelete] && (
                <div className="bg-muted mt-2 rounded p-2">
                  <p className="text-sm font-semibold">
                    {divineBoons[boonToDelete].split(':')[0]}
                  </p>
                </div>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDeleteBoon}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
