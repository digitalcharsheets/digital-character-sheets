'use client';

import { useTranslation } from '@/context/language-context';

/** Локальная структурная форма факта: ui-kit не зависит от parties/games. */
export interface SummaryFactInput {
  labelKey?: string;
  valueKey?: string;
  value?: string;
}

/**
 * Подзаголовок визитки из переводимых фактов плагина (бэкграунд, роль,
 * ранг). Ядро только складывает значения через « · » и переводит ключи;
 * сами подписи остаются в `title`, чтобы не растягивать карточку.
 *
 * Общий компонент для карточки состава и публичного экрана: ui-kit не знает
 * про столы, поэтому факты приходят структурной формой.
 */
export function SummarySubtitle({
  facts,
  subtitleKey,
  subtitleValues,
  className,
}: {
  facts?: readonly SummaryFactInput[];
  /** Старый шаблон на случай, если плагин ещё не перешёл на факты. */
  subtitleKey?: string;
  subtitleValues?: Record<string, string | number>;
  className?: string;
}) {
  const { tUnsafe } = useTranslation();

  const translated = (facts ?? [])
    .map((fact) => ({
      label: fact.labelKey ? tUnsafe(fact.labelKey) : undefined,
      text: fact.valueKey ? tUnsafe(fact.valueKey) : (fact.value ?? ''),
    }))
    .filter((fact) => fact.text !== '');

  if (translated.length === 0) {
    if (!subtitleKey) return null;
    return (
      <p className={className} title={undefined}>
        {tUnsafe(subtitleKey, subtitleValues)}
      </p>
    );
  }

  const title = translated.some((fact) => fact.label)
    ? translated
        .map((fact) => (fact.label ? `${fact.label}: ${fact.text}` : fact.text))
        .join(' · ')
    : undefined;

  return (
    <p className={className} title={title}>
      {translated.map((fact) => fact.text).join(' · ')}
    </p>
  );
}
