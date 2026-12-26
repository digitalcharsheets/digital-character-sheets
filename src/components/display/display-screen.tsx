'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';

import { MonitorOff } from 'lucide-react';

import { BrandMark } from '@/components/brand-mark';
import {
  DisplayControls,
  SceneLegend,
} from '@/components/display/display-controls';
import {
  DisplayInitiativeStrip,
  DisplayPartyPanel,
  DisplayStagePanel,
} from '@/components/display/display-panels';
import { DisplayUnavailable } from '@/components/display/display-unavailable';
import { useDisplayViewMode } from '@/components/display/display-view';
import { useDisplaySceneMotion } from '@/components/display/use-display-motion';
import { DioramaSvg } from '@/components/scene/diorama-svg';
import { SceneSvg } from '@/components/scene/scene-svg';
import { useOcclusionMode } from '@/components/scene/use-occlusion-mode';
import { useTranslation } from '@/context/language-context';
import { getGameMark } from '@/games/favicons';
import { pluginEditionLabel } from '@/games/plugin-api';
import { getPluginManifest } from '@/games/plugin-manifests';
import { retryAfterMs } from '@/lib/display/view';
import type { DisplayPayload } from '@/lib/parties/shared';
import { SCENE_PALETTE, toRenderModelFromDisplayScene } from '@/lib/scene';
import { wakeLockController } from '@/lib/screen-wake-lock';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: DISPLAY SCREEN (/display/<token>) ──────────────────────────
 * Read-only ТВ-экран: карта, партия, видимые NPC/враги и инициатива. Экран
 * не мутирует данные — только опрашивает публичный payload раз в 2,5 с с
 * `If-None-Match` (ответ `304` без тела) и заново запрашивает Wake Lock,
 * чтобы телевизор не засыпал.
 *
 * 404 на опрос означает, что ссылку отозвали или стол архивировали: экран
 * переходит на «недоступно» без перезагрузки. Ошибки сети — «переподключение»,
 * экран не теряет последний кадр.
 *
 * Первый кадр рендерится из серверного payload, поэтому нет вспышки пустого
 * экрана; клиент обновляет его на монтировании.
 */

const POLL_INTERVAL_MS = 2500;
const POLL_SECONDS = POLL_INTERVAL_MS / 1000;
/**
 * ТВ-контейнер карты — 4:3 (`aspect-[4/3]`): авто-кадр вписывается в этот
 * аспект, чтобы контент занимал максимум площади без полей по бокам.
 */
const TV_FIT_ASPECT = 4 / 3;

type Connection = 'live' | 'reconnecting' | 'gone' | 'rate_limited';

/**
 * Сигнал для индикатора «В эфире»: каждый успешный опрос даёт мягкий пульс,
 * а новый payload — усиленный. Счётчик нужен, чтобы повторный синк с теми же
 * данными всё равно перезапускал анимацию (remount по key), а не оставался
 * незамеченным.
 */
interface SyncSignal {
  count: number;
  strong: boolean;
}

function useDisplayPolling(token: string, initialPayload: DisplayPayload) {
  const [payload, setPayload] = useState(initialPayload);
  // Признак «текущий payload пришёл как снапшот»: первый опрос, возврат
  // видимости, online/pageshow и выход из ошибки не должны анимироваться.
  const [payloadSnapshot, setPayloadSnapshot] = useState(true);
  const [connection, setConnection] = useState<Connection>('live');
  const [sync, setSync] = useState<SyncSignal>({ count: 0, strong: false });
  const etagRef = useRef<string | null>(null);
  // 404 истребляет ссылку навсегда: опрос останавливается, а не долбит мёртвый
  // адрес каждые 2,5 с. 429 — временная пауза из `Retry-After`.
  const stoppedRef = useRef(false);
  const blockedUntilRef = useRef(0);
  const snapshotNextRef = useRef(true);

  const poll = useCallback(async () => {
    if (stoppedRef.current || Date.now() < blockedUntilRef.current) return;
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'hidden'
    ) {
      return;
    }
    try {
      const response = await fetch(
        `/api/display/${encodeURIComponent(token)}`,
        {
          cache: 'no-store',
          headers: etagRef.current
            ? { 'if-none-match': etagRef.current }
            : undefined,
        },
      );
      if (response.status === 404) {
        stoppedRef.current = true;
        setConnection('gone');
        return;
      }
      if (response.status === 429) {
        // Слишком частый опрос: ждём столько, сколько просит сервер, и не
        // теряем последний кадр. Следующий тик после паузы проверит снова;
        // возможный сдвиг за паузу — ресинк, а не плавный переезд.
        snapshotNextRef.current = true;
        blockedUntilRef.current =
          Date.now() +
          retryAfterMs(response.headers.get('retry-after'), POLL_INTERVAL_MS);
        setConnection('rate_limited');
        return;
      }
      if (response.status === 304) {
        blockedUntilRef.current = 0;
        snapshotNextRef.current = false;
        setConnection('live');
        setSync((current) => ({ count: current.count + 1, strong: false }));
        return;
      }
      if (!response.ok) throw new Error(`display poll ${response.status}`);
      const body = (await response.json()) as { display?: DisplayPayload };
      if (!body.display) throw new Error('display payload is empty');
      etagRef.current = response.headers.get('etag');
      setPayload(body.display);
      setPayloadSnapshot(snapshotNextRef.current);
      snapshotNextRef.current = false;
      blockedUntilRef.current = 0;
      setConnection('live');
      setSync((current) => ({ count: current.count + 1, strong: true }));
    } catch {
      // После обрыва связи первый успешный ответ — ресинк.
      snapshotNextRef.current = true;
      setConnection((current) =>
        current === 'gone' ? current : 'reconnecting',
      );
    }
  }, [token]);

  useEffect(() => {
    // Первый опрос — таймером, а не в теле эффекта: состояние ставит callback,
    // и запуск не превращается в каскадный рендер синхронно с монтированием.
    // Первый опрос после монтирования — тоже снапшот: если мастер успел
    // что-то сдвинуть между SSR и опросом, токен не должен доезжать.
    snapshotNextRef.current = true;
    const kickoff = window.setTimeout(() => void poll(), 0);
    const interval = window.setInterval(() => void poll(), POLL_INTERVAL_MS);
    const resync = () => {
      snapshotNextRef.current = true;
      void poll();
    };
    const markSnapshot = () => {
      // online/pageshow не запускают новый запрос: следующий обычный опрос
      // сам поймёт, что позиции могли разойтись, пока вкладка спала.
      snapshotNextRef.current = true;
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') resync();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', markSnapshot);
    window.addEventListener('pageshow', markSnapshot);
    return () => {
      window.clearTimeout(kickoff);
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', markSnapshot);
      window.removeEventListener('pageshow', markSnapshot);
    };
  }, [poll]);

  return { payload, connection, sync, payloadSnapshot };
}

/**
 * Индикатор «В эфире»: пульс точки на каждом синке, усиленный — когда
 * пришли новые данные. Анимация одноразовая, уважает `prefers-reduced-motion`
 * (см. `.display-live-sync` в globals.css); текст и `role="status"` меняются
 * только при смене состояния соединения, поэтому скринридер не спамится.
 */
function LiveBadge({
  connection,
  sync,
}: {
  connection: Connection;
  sync: SyncSignal;
}) {
  const { t } = useTranslation();
  const [pulseKey, setPulseKey] = useState(0);
  const [strong, setStrong] = useState(false);

  useEffect(() => {
    if (sync.count === 0) return;
    let resetTimer: number | undefined;
    const startTimer = window.setTimeout(() => {
      setPulseKey(sync.count);
      setStrong(sync.strong);
      resetTimer = window.setTimeout(
        () => setPulseKey(0),
        sync.strong ? 1000 : 750,
      );
    }, 0);
    return () => {
      window.clearTimeout(startTimer);
      if (resetTimer !== undefined) window.clearTimeout(resetTimer);
    };
  }, [sync]);

  return (
    <span
      role="status"
      className="border-border bg-card text-muted-foreground flex h-8 items-center gap-1.5 rounded-md border px-2 text-xs font-semibold"
    >
      <span
        aria-hidden
        key={pulseKey}
        className={cn(
          'h-2 w-2 rounded-full',
          connection === 'live' ? 'bg-success' : 'bg-warning',
          pulseKey > 0 &&
            (strong ? 'display-live-sync-strong' : 'display-live-sync'),
        )}
      />
      {connection === 'live'
        ? t('display.live')
        : connection === 'rate_limited'
          ? t('display.rateLimited')
          : t('display.reconnecting')}
    </span>
  );
}

/**
 * Экран держит бодрствование устройства: это общий экран, а не вкладка.
 * Держим его именно удержанием страницы, а не глобальной настройкой: оболочка
 * приложения применяет настройку (по умолчанию выключена) своим эффектом и
 * иначе погасила бы блокировку сразу после запроса.
 */
function useKeepAwake() {
  useEffect(() => wakeLockController.hold(), []);
}

export function DisplayScreen({
  token,
  initialPayload,
}: {
  token: string;
  initialPayload: DisplayPayload;
}) {
  const { t, tUnsafe, language } = useTranslation();
  const { payload, connection, sync, payloadSnapshot } = useDisplayPolling(
    token,
    initialPayload,
  );
  const { viewMode, canChooseView, overridden, selectView } =
    useDisplayViewMode(payload.view ?? null);
  const { mode: occlusionMode, toggle: toggleOcclusion } = useOcclusionMode();
  const scene = payload.scene;
  const tokenMotion = useDisplaySceneMotion(scene, viewMode, payloadSnapshot);
  // Модель рендера мемоизируется по ссылке сцены: ответ 304 не меняет payload,
  // поэтому DioramaSvg (React.memo) не пересобирает проекцию на каждом пульсе.
  const renderScene = useMemo(
    () => (scene ? toRenderModelFromDisplayScene(scene) : null),
    [scene],
  );
  const turnTokenId = payload.initiative?.turnTokenId ?? null;
  // На ТВ нет hover/выделения, поэтому в tactical фокус — текущий ход: его
  // стены получают ауру, а не авто-срез. В cinematic фокус не передаётся —
  // без фокуса стены остаются целыми. Массив мемоизирован, иначе React.memo
  // диорамы ломался бы на каждом опросе.
  const focusTokenIds = useMemo(
    () => (occlusionMode === 'tactical' && turnTokenId ? [turnTokenId] : []),
    [occlusionMode, turnTokenId],
  );
  useKeepAwake();
  // Некоторые ТВ-браузеры отклоняют Wake Lock без жеста и не повторяют
  // запрос сами: после первого касания/клавиши пробуем снова.
  useEffect(() => {
    const arm = () => wakeLockController.sync();
    window.addEventListener('pointerdown', arm);
    window.addEventListener('keydown', arm);
    return () => {
      window.removeEventListener('pointerdown', arm);
      window.removeEventListener('keydown', arm);
    };
  }, []);

  if (connection === 'gone') return <DisplayUnavailable />;

  const tokens = scene?.tokens ?? [];
  const initiative = payload.initiative;
  const turnToken = tokens.find((item) => item.id === turnTokenId) ?? null;
  const turnMemberId = turnToken?.memberId ?? null;

  const manifest = getPluginManifest(payload.party.systemId);
  const editionLabel = manifest
    ? pluginEditionLabel(manifest, language, tUnsafe)
    : payload.party.systemId;

  const meta = [
    editionLabel,
    payload.party.lastSessionAt
      ? `${t('display.lastSession')} · ${payload.party.lastSessionAt}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');

  // Подпись сетки живёт в одном ряду с легендой: на md+ — оверлеем поверх
  // карты, на телефоне — под картой в потоке.
  const gridLabel = scene
    ? t('display.grid', {
        size: scene.grid.size,
        unit:
          scene.grid.unit === 'ft' ? t('display.unitFt') : t('display.unitM'),
        cols: scene.grid.cols,
        rows: scene.grid.rows,
      })
    : null;

  return (
    <div
      data-testid="display-screen"
      data-map-view={viewMode}
      data-map-overridden={overridden ? 'true' : 'false'}
      data-occlusion-mode={occlusionMode}
      className="bg-background text-foreground flex h-dvh flex-col overflow-y-auto lg:overflow-hidden"
    >
      <header className="border-border flex flex-wrap items-center gap-4 border-b px-6 py-3">
        <div
          data-testid="display-brand"
          className="flex min-w-0 items-center gap-3"
        >
          <Link
            href="/"
            aria-label={t('display.home')}
            title={t('display.home')}
            className="focus-visible:ring-ring shrink-0 rounded-md focus-visible:ring-2 focus-visible:outline-none"
          >
            <BrandMark
              src={getGameMark(payload.party.systemId)}
              className="h-10 w-10 max-w-none"
            />
          </Link>
          <div className="min-w-0">
            {manifest ? (
              <p className="text-muted-foreground text-10px max-w-80 truncate font-semibold tracking-widest uppercase">
                {(language === 'ru'
                  ? manifest.game.name.ru
                  : manifest.game.name.en) ?? manifest.game.name.en}
              </p>
            ) : null}
            <p className="max-w-80 truncate text-xl font-semibold">
              {payload.party.name}
            </p>
            {meta ? (
              <p className="text-muted-foreground truncate text-xs">{meta}</p>
            ) : null}
          </div>
        </div>

        {/* На <lg блок сцены уходит на свою строку: в общей строке с брендом
            и статусом на 810 ему оставалось 57 px, на 412 — ещё меньше.
            На планшете (768–1023) бренд, статус и контролы остаются в первой
            строке, сцена — во второй; на телефоне сцена идёт перед
            контролами. На lg+ — прежний центрированный блок в одну строку
            (порядок brand → scene → status → controls даёт `order-none`). */}
        <div className="order-1 min-w-0 basis-full text-left md:order-4 lg:order-none lg:flex-1 lg:basis-auto lg:text-center">
          <p className="text-muted-foreground text-10px font-semibold tracking-widest uppercase">
            {t('display.scene')}
          </p>
          <p
            data-testid="display-scene-title"
            className="text-lg font-semibold break-words max-lg:line-clamp-2 lg:truncate"
          >
            {scene?.name ?? t('display.emptyScene')}
          </p>
        </div>

        <div data-testid="display-status" className="flex items-center gap-3">
          <LiveBadge connection={connection} sync={sync} />
          {initiative ? (
            <span className="text-muted-foreground text-sm tabular-nums">
              {t('display.round', { round: initiative.round })}
            </span>
          ) : null}
          {turnToken ? (
            <span className="text-sm font-semibold">
              {t('display.turnOf', { name: turnToken.label })}
            </span>
          ) : null}
        </div>

        <div className="order-2 md:order-none">
          <DisplayControls
            viewMode={viewMode}
            canChooseView={canChooseView}
            overridden={overridden}
            onSelectView={selectView}
            occlusionMode={occlusionMode}
            onToggleOcclusion={toggleOcclusion}
          />
        </div>
      </header>

      <main className="grid grid-cols-1 gap-4 p-4 md:grid-cols-2 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(220px,20%)_minmax(0,1fr)_minmax(220px,20%)]">
        <div className="order-2 lg:order-1 lg:h-full lg:min-h-0">
          <DisplayPartyPanel
            cards={payload.partyCards}
            turnMemberId={turnMemberId}
          />
        </div>

        <section className="border-border bg-card order-1 flex min-h-0 flex-col overflow-hidden rounded-lg border md:col-span-2 md:aspect-[4/3] lg:order-2 lg:col-span-1 lg:aspect-auto lg:h-full">
          <div
            className="relative aspect-[4/3] w-full md:aspect-auto md:min-h-0 md:flex-1"
            style={{
              backgroundColor: scene
                ? scene.background === 'paper'
                  ? SCENE_PALETTE.paperBase
                  : scene.background === 'stone-dark'
                    ? SCENE_PALETTE.mapBase
                    : undefined
                : undefined,
            }}
          >
            {scene && renderScene ? (
              viewMode === 'diorama' ? (
                <DioramaSvg
                  scene={renderScene}
                  turnTokenId={turnTokenId}
                  focusTokenIds={focusTokenIds}
                  occlusionMode={occlusionMode}
                  fit="content"
                  fitAspect={TV_FIT_ASPECT}
                  tokenMotion={tokenMotion}
                  className="absolute inset-0"
                />
              ) : (
                <SceneSvg
                  scene={renderScene}
                  turnTokenId={turnTokenId}
                  view={viewMode === 'skew' ? 'skew' : 'flat'}
                  occlusionMode={occlusionMode}
                  fit="content"
                  fitAspect={TV_FIT_ASPECT}
                  tvTokenLabels
                  tokenMotion={tokenMotion}
                  className="absolute inset-0"
                />
              )
            ) : (
              <div
                data-testid="display-empty"
                className="flex h-full min-h-60 flex-col items-center justify-center gap-3 px-6 text-center"
              >
                <span
                  aria-hidden
                  className="border-border bg-muted/40 text-muted-foreground flex h-16 w-16 shrink-0 items-center justify-center rounded-full border"
                >
                  <MonitorOff className="h-8 w-8" />
                </span>
                <div className="space-y-1.5">
                  <p className="text-2xl font-semibold tracking-tight">
                    {t('display.emptyScene')}
                  </p>
                  <p className="text-muted-foreground mx-auto max-w-md text-sm leading-relaxed">
                    {t('display.emptySceneHint')}
                  </p>
                </div>
              </div>
            )}
            {scene ? (
              // На md+ легенда и подпись сетки — один нижний ряд поверх карты
              // (на ТВ и планшете он помещается в свободной полосе фона). На
              // телефоне оверлей закрывал низ карты и подписи, поэтому там
              // он скрыт, а тот же ряд вынесен под карту в поток.
              <div
                data-testid="display-legend-overlay"
                className="pointer-events-none absolute inset-x-3 bottom-3 z-10 hidden flex-wrap items-end justify-between gap-2 md:flex"
              >
                <SceneLegend />
                <span className="bg-card/85 text-muted-foreground text-11px rounded px-2 py-1 tabular-nums">
                  {gridLabel}
                </span>
              </div>
            ) : null}
          </div>
          {scene ? (
            <div
              data-testid="display-legend-inline"
              className="border-border flex flex-col gap-1.5 border-t px-3 py-2 md:hidden"
            >
              <SceneLegend className="border-0 bg-transparent px-0 py-0 backdrop-blur-none" />
              <span className="text-muted-foreground text-11px self-end tabular-nums">
                {gridLabel}
              </span>
            </div>
          ) : null}
        </section>

        <div className="order-3 md:col-span-2 lg:col-span-1 lg:h-full lg:min-h-0">
          <DisplayStagePanel tokens={tokens} turnTokenId={turnTokenId} />
        </div>
      </main>

      <footer className="border-border flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-6 py-2.5">
        <DisplayInitiativeStrip initiative={initiative} tokens={tokens} />
        {/* `shrink-0` не давал блоку сжаться: на 412 подсказка (434 px) уходила
            за правый край скроллера. На <sm блок переносится на свою строку
            и переносит текст; на планшете/ТВ остаётся справа, как раньше. */}
        <div className="ml-auto flex max-w-full min-w-0 flex-col items-end text-right max-sm:basis-full max-sm:items-start max-sm:text-left">
          <span className="text-muted-foreground text-11px">
            {t('display.autoRefresh', { seconds: POLL_SECONDS })}
          </span>
          <span className="text-muted-foreground text-11px">
            {t('display.hiddenHint')}
          </span>
        </div>
      </footer>
    </div>
  );
}
