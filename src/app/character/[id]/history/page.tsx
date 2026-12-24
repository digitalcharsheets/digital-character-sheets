'use client';

import { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';

import { HistoryView } from '@/components/history/history-view';
import { PageLoader } from '@/components/loader';
import { UnavailableState } from '@/components/unavailable-state';
import { useCharacterContext } from '@/context/character-context';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { currentPathname, loginPath } from '@/lib/routes';

/**
 * Страница истории листа. Лист берётся из общего `CharacterProvider`; сама
 * история загружается отдельным owner-only API-запросом. Гость уходит на вход
 * с `?next=` на этот адрес: после входа он возвращается в историю, а не
 * видит «лист не найден».
 */
export default function CharacterHistoryPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user, isUserLoading } = useLocalAuth();
  const { getCharacter, isLoaded, loadError, retryCharacters } =
    useCharacterContext();
  const { t } = useTranslation();
  const character = getCharacter(params.id);

  useEffect(() => {
    if (!isUserLoading && !user) {
      router.replace(loginPath(currentPathname()));
    }
  }, [isUserLoading, user, router]);

  if (isUserLoading || !user || !isLoaded) return <PageLoader />;

  if (loadError) {
    return (
      <UnavailableState
        testId="history-load-error"
        title={t('common.error')}
        description={t('history.loadError')}
        actionLabel={t('common.retry')}
        onAction={() => void retryCharacters()}
      />
    );
  }

  if (!character) {
    return (
      <UnavailableState
        testId="history-character-not-found"
        title={t('common.characterNotFound')}
        description={t('common.characterNotFoundDesc')}
      />
    );
  }

  return <HistoryView character={character} />;
}
