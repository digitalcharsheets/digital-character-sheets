'use client';

import type { ComponentProps } from 'react';

import { RosterPanel } from '@/components/parties/roster-panel';
import { TabsContent } from '@/components/ui/tabs';

/**
 * Пропсы ростера собирает страница: один и тот же набор получают обзор и
 * вкладка «Персонажи», иначе два места разошлись бы в обработчиках мутаций.
 */
export type RosterPanelProps = ComponentProps<typeof RosterPanel>;

/**
 * ─── LANDMARK: TABLE ROSTER SECTION ─────────────────────────────────────
 * Вкладка «Персонажи»: тот же ростер, что в обзоре, но на всю ширину. Данные
 * приходят готовым ресурсом страницы — секция не делает собственный запрос.
 */
export function RosterSection({
  rosterProps,
}: {
  rosterProps: RosterPanelProps;
}) {
  return (
    <TabsContent value="characters">
      <RosterPanel {...rosterProps} />
    </TabsContent>
  );
}
