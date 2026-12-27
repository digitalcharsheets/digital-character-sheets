// src/components/demo-landing.tsx
'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

import { Sparkles, Sword, UserPlus } from 'lucide-react';

import { GameThemeScope } from '@/components/layout/game-theme-scope';
import { PageHeader } from '@/components/layout/page-header';
import { CharacterSheet } from '@/components/sheets/character-sheet';
import { ShowcaseCapabilities } from '@/components/showcase/showcase-capabilities';
import { ShowcaseClosing } from '@/components/showcase/showcase-closing';
import { ShowcaseMedia } from '@/components/showcase/showcase-media';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useTranslation } from '@/context/language-context';
import { getGameDefinition } from '@/games/games';
import { listPluginManifests } from '@/games/plugin-manifests';
import type { AnyGameModule } from '@/games/registry-meta';
import { type SystemId } from '@/games/types';
import { splitPlaceholder } from '@/lib/i18n';
import { logConsole } from '@/lib/log';
import { type Character } from '@/lib/types';

/**
 * ─── LANDMARK: DEMO_LANDING ────────────────────────────────────────────────
 * Демо-страница `/demo`: интерактивный выбор редакции и предпросмотр листа,
 * затем обзор остальных возможностей. Тексты берутся из словарей (en/ru).
 */

interface DemoLandingProps {
  /** Куда ведёт «Начать создание персонажа» (по умолчанию общий маршрут /new). */
  createHref?: string;
}

export function DemoLanding({ createHref = '/new' }: DemoLandingProps) {
  const { t, tUnsafe } = useTranslation();
  const [previewId, setPreviewId] = useState<SystemId | null>(null);
  const [visibleIds, setVisibleIds] = useState<Set<string> | null>(null);
  // Движки редакций грузятся динамическим импортом: демо-страница не должна
  // тянуть их в статический граф (Next прелоадит такие чанки из entry).
  const [modules, setModules] = useState<AnyGameModule[]>([]);

  useEffect(() => {
    let active = true;
    void import('@/games/registry')
      .then((registry) => {
        if (active) setModules([...registry.listGameModules()]);
      })
      .catch((error: unknown) => {
        logConsole(
          'error',
          'client.demo.engines_load.failed',
          '[demo] не удалось загрузить движки редакций:',
          error,
        );
      });
    return () => {
      active = false;
    };
  }, []);
  // Флаг «стили ядра» из того же ответа: иначе демо-лист показывает тему
  // плагина и переключается после отдельного запроса (вспышка).
  const [hostThemeById, setHostThemeById] = useState<Record<string, boolean>>(
    {},
  );

  // Видимость редакций — из каталога (роль читается на сервере).
  useEffect(() => {
    let active = true;
    void fetch('/api/games', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json().catch(() => null)) as {
          demo?: { id: string; useHostTheme?: boolean }[];
        } | null;
      })
      .then((data) => {
        if (!active) return;
        // Список демо сервер считает сам: роль и `visibility` здесь не
        // участвуют, иначе админ видел бы на демо больше гостя (PROD-5).
        const editions = data?.demo ?? [];
        setVisibleIds(new Set(editions.map((edition) => edition.id)));
        setHostThemeById(
          Object.fromEntries(
            editions.map((edition) => [
              edition.id,
              Boolean(edition.useHostTheme),
            ]),
          ),
        );
      })
      .catch(() => {
        if (active) {
          setVisibleIds(
            new Set(
              listPluginManifests()
                .filter((manifest) => manifest.defaultStatus === 'published')
                .map((manifest) => manifest.id),
            ),
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  // Один демо-персонаж на опубликованную редакцию; данные — из модулей.
  const demos = modules
    .filter((gameModule) =>
      visibleIds
        ? visibleIds.has(gameModule.id)
        : gameModule.defaultStatus === 'published',
    )
    .map((gameModule) => {
      const gameDefinition = getGameDefinition(gameModule.gameId);
      return {
        id: gameModule.id,
        label: gameDefinition
          ? `${tUnsafe(gameDefinition.nameKey)} · ${tUnsafe(gameModule.nameKey)}`
          : tUnsafe(gameModule.nameKey),
        character: {
          ...(gameModule.createDemo() as unknown as Record<string, unknown>),
          id: `demo-${gameModule.id}`,
          userId: 'demo',
        } as unknown as Character,
      };
    });

  const activeCharacter =
    demos.find((demo) => demo.id === previewId)?.character ?? null;

  // Имя персонажа в переводе остаётся подстановкой внутри фразы.
  const [hintBeforeName, hintAfterName] = splitPlaceholder(
    t('demo.modeHint'),
    'name',
  );

  return (
    <>
      {/* LANDMARK: DEMO_HERO */}
      <PageHeader
        center
        eyebrow={t('demo.eyebrow')}
        title={t('demo.heroTitle')}
        description={t('demo.heroSubtitle')}
      />

      {/* LANDMARK: DEMO_ACTION_CARDS */}
      <section className="mb-12">
        <h2 className="text-lg font-semibold">{t('demo.liveTitle')}</h2>
        <p className="text-muted-foreground mt-1 mb-4 text-sm">
          {t('demo.liveLead')}
        </p>
        <div className="grid gap-6 md:grid-cols-2">
          <Card className="hover:border-primary/50 transition-colors">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Sparkles className="text-primary-soft-foreground h-5 w-5" />
                {t('demo.createCardTitle')}
              </CardTitle>
              <CardDescription>{t('demo.createCardDesc')}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild className="w-full">
                <Link href={createHref}>
                  <UserPlus className="mr-2 h-4 w-4" />
                  {t('demo.createCardAction')}
                </Link>
              </Button>
            </CardContent>
          </Card>

          <Card className="hover:border-primary/50 transition-colors">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Sword className="text-primary-soft-foreground h-5 w-5" />
                {t('demo.exploreCardTitle')}
              </CardTitle>
              <CardDescription>{t('demo.exploreCardDesc')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {demos.map((demo) => (
                <Button
                  key={demo.id}
                  variant={previewId === demo.id ? 'default' : 'outline'}
                  // Подпись редакции в RU длиннее карточки: с `whitespace-nowrap`
                  // из базового класса кнопка задавала min-content грида и
                  // выталкивала карточку за край main на 412 px.
                  className="h-auto w-full justify-start py-2 text-left whitespace-normal"
                  onClick={() => setPreviewId(demo.id)}
                >
                  {demo.label}
                </Button>
              ))}
            </CardContent>
          </Card>
        </div>
      </section>

      {/* LANDMARK: DEMO_SHEET_PREVIEW */}
      {activeCharacter && (
        <div className="animate-in fade-in slide-in-from-bottom-4 space-y-4 duration-500">
          <div className="border-primary/20 bg-primary/10 flex flex-col justify-between gap-4 rounded-lg border p-4 sm:flex-row sm:items-center">
            <div>
              <h3 className="text-primary-soft-foreground font-semibold">
                {t('demo.modeActive')}
              </h3>
              <p className="text-muted-foreground text-sm">
                {hintBeforeName}
                <strong>{activeCharacter.name}</strong>
                {hintAfterName}
              </p>
            </div>
            <Button asChild variant="default" className="shrink-0">
              <Link href="/login">
                <UserPlus className="mr-2 h-4 w-4" />
                {t('demo.createAccountToSave')}
              </Link>
            </Button>
          </div>

          <GameThemeScope
            systemId={activeCharacter.systemId}
            hostTheme={Boolean(hostThemeById[activeCharacter.systemId ?? ''])}
          >
            <div className="bg-card rounded-lg border p-4 md:p-6">
              <CharacterSheet
                character={activeCharacter}
                activeCompactSection="info-section"
              />
            </div>
          </GameThemeScope>
        </div>
      )}

      {/* LANDMARK: DEMO_MORE */}
      <section className="mt-12 mb-12">
        <h2 className="text-lg font-semibold">{t('demo.moreTitle')}</h2>
        <p className="text-muted-foreground mt-1 mb-4 text-sm">
          {t('demo.moreLead')}
        </p>
        <ShowcaseCapabilities />
      </section>

      {/* LANDMARK: DEMO_MEDIA */}
      <div className="mb-12">
        <ShowcaseMedia />
      </div>

      {/* LANDMARK: DEMO_CLOSING */}
      <ShowcaseClosing mode="demo" />
    </>
  );
}
