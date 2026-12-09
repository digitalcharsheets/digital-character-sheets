'use client';

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react';
import { usePathname } from 'next/navigation';

import { useCharacterContext } from '@/context/character-context';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { useSiteTitle } from '@/hooks/use-site-title';
import {
  activeBootStepIndex,
  bootProgress,
  buildBootSteps,
  type BootStep,
  type BootStepId,
} from '@/lib/boot-phases';
import {
  BOOT_HINT_SLOW_MS,
  BOOT_REVEAL_MS,
  BOOT_STALL_NO_JS_MS,
  BOOT_SWAP_MS,
  connectionQuality,
  stallDelayMs,
  type ConnectionLike,
  type ConnectionQuality,
} from '@/lib/boot-timing';
import type { TranslationKey } from '@/lib/i18n';

/**
 * ─── LANDMARK: BOOT SCREEN ──────────────────────────────────────────────────
 * Экран запуска вместо спиннера. Причина, по которой он устроен именно так:
 * на медленном деплое браузер успевает показать HTML раньше, чем приедут
 * стили и скрипты, и разметка вида «кружок по центру» без CSS превращается в
 * белое поле с аркой в углу. Поэтому экран обязан быть осмысленным при
 * полностью отсутствующих чанках, а не только при медленной сети.
 *
 * Отсюда ограничения, которые нельзя нарушать при правке:
 *   • ни одного сетевого ресурса: знак — инлайновый SVG, шрифт — системный,
 *     вся геометрия и цвета — инлайн-стили и <style> в разметке;
 *   • появление разнесено по задержкам (знак → заголовок → шаги): на быстром
 *     канале не мелькает ничего, на медленном экран «вырастает», а не
 *     вспыхивает;
 *   • сообщение «долго не открывается» встроено под чек-лист, а не всплывает
 *     окном: шаги остаются видны, и видно, что загрузка продолжается.
 *     Без JS его показывает CSS-задержка, с JS — отсутствие прогресса, а не
 *     секундомер от старта страницы;
 *   • выход — обычная ссылка `<a href="/">`, а не кнопка с обработчиком.
 *
 * Шаги берутся из настоящих флагов приложения (`buildBootSteps`), поэтому
 * зависший шаг сам показывает причину: не доехал JS, тормозит сервер или
 * истекла сессия.
 */

export type BootVariant = 'sheets' | 'tables';

const STEP_LABEL_KEYS: Record<BootStepId, TranslationKey> = {
  interface: 'boot.stepInterface',
  session: 'boot.stepSession',
  sheets: 'boot.stepSheets',
};

const subscribe = () => () => {};
const alwaysTrue = () => true;
const alwaysFalse = () => false;

const ROOT: CSSProperties = {
  position: 'absolute',
  inset: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  overflow: 'hidden',
  padding: 24,
  fontFamily:
    'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  WebkitFontSmoothing: 'antialiased',
};

const INNER: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  width: '100%',
  maxWidth: 360,
  textAlign: 'center',
};

const TITLE: CSSProperties = {
  margin: '18px 0 0',
  fontSize: 21,
  lineHeight: 1.3,
  fontWeight: 800,
  letterSpacing: '-0.015em',
};

const SUBTITLE: CSSProperties = {
  margin: '4px 0 0',
  minHeight: 16,
  fontSize: 12.5,
  lineHeight: 1.4,
  opacity: 0.75,
};

const STEPS: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 13,
  width: '100%',
  maxWidth: 330,
  margin: '26px 0 0',
  padding: 0,
  listStyle: 'none',
  textAlign: 'left',
};

const STEP_ROW: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 11,
  fontSize: 13.5,
  lineHeight: 1.3,
};

const STEP_STATUS: CSSProperties = {
  marginLeft: 'auto',
  fontSize: 11.5,
  opacity: 0.8,
  whiteSpace: 'nowrap',
};

const BAR_START = '#7A88DE'; // ui-kit: allow — старт градиента полосы, вне токенов

const BAR: CSSProperties = {
  width: '100%',
  maxWidth: 330,
  height: 3,
  marginTop: 24,
  borderRadius: 999,
  overflow: 'hidden',
  background: 'hsl(var(--muted, 240 12% 91%))',
};

const BAR_FILL: CSSProperties = {
  display: 'block',
  height: '100%',
  borderRadius: 999,
  background: `linear-gradient(90deg, ${BAR_START}, hsl(var(--primary, 232 53% 50%)))`,
};

/* Подвал колонки: подпись о времени и сообщение поверх неё. */
const FOOT: CSSProperties = {
  position: 'relative',
  width: '100%',
};

/* Контейнер инлайн-скрипта: он не должен занимать место в раскладке. */
const HIDDEN: CSSProperties = { display: 'none' };

/* Строка со счётчиками: моноширинные цифры, чтобы текст не дёргался. */
const ACTIVITY: CSSProperties = {
  display: 'block',
  margin: '10px 0 0',
  minHeight: 14,
  fontSize: 11.5,
  lineHeight: 1.4,
  opacity: 0.7,
  fontVariantNumeric: 'tabular-nums',
};

const HINT: CSSProperties = {
  margin: '14px 0 0',
  fontSize: 11.5,
  lineHeight: 1.4,
  opacity: 0.8,
};

/*
  Сообщение «долго не открывается» — не всплывающее окно, а строка под
  чек-листом. Модалка закрывала шаги, и человек терял главное: загрузка ещё
  идёт. Здесь шаги остаются на виду, а текст меняется с «обычно меньше
  секунды» на объяснение и кнопку.
*/
const NOTICE: CSSProperties = {
  position: 'absolute',
  left: '50%',
  top: 'calc(100% + 14px)',
  transform: 'translateX(-50%)',
  width: 420,
  maxWidth: 'calc(100vw - 40px)',
  textAlign: 'center',
};

const NOTICE_TITLE: CSSProperties = {
  margin: 0,
  fontSize: 13.5,
  lineHeight: 1.35,
  fontWeight: 700,
};

const NOTICE_BODY: CSSProperties = {
  margin: '6px 0 0',
  fontSize: 12.5,
  lineHeight: 1.5,
  opacity: 0.82,
};

const ACTIONS: CSSProperties = {
  display: 'flex',
  justifyContent: 'center',
  gap: 8,
  marginTop: 12,
};

const ACTION_BASE: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 8,
  height: 34,
  padding: '0 13px',
  borderRadius: 8,
  fontSize: 12.5,
  fontWeight: 600,
  textDecoration: 'none',
  cursor: 'pointer',
};

const ACTION_PRIMARY: CSSProperties = {
  ...ACTION_BASE,
  border: '1px solid transparent',
  background: 'hsl(var(--primary, 232 53% 50%))',
  color: 'hsl(var(--primary-foreground, 0 0% 100%))',
};

const ACTION_GHOST: CSSProperties = {
  ...ACTION_BASE,
  border: '1px solid hsl(var(--border, 235 12% 78%))',
  background: 'transparent',
  color: 'inherit',
};

const SR_ONLY: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

/**
 * Стили, которые обязаны приехать вместе с разметкой. Кейфреймы нельзя
 * объявить инлайн-атрибутом, а именно задержка анимации показывает сообщение
 * «долго не открывается» без JavaScript. Тёмные варианты фона перебивают
 * базовый по специфичности и используют `--background`, если чанки с темой
 * всё-таки доехали.
 */
const BOOT_CSS = `
[data-boot-root]{background:hsl(var(--background, 240 18% 94%));color:hsl(var(--foreground, 228 12% 13%))}
.dark [data-boot-root]{background:hsl(var(--background, 228 10% 11%));color:hsl(var(--foreground, 40 8% 96%))}
.warm [data-boot-root]{background:hsl(var(--background, 38 38% 92%));color:hsl(var(--foreground, 28 18% 16%))}
[data-boot-reveal]{opacity:0;animation:boot-in .18s both}
[data-boot-spinner]{width:16px;height:16px;border-radius:50%;border:2px solid hsl(var(--primary, 232 53% 50%) / .25);border-top-color:hsl(var(--primary, 232 53% 50%));animation:boot-spin .9s linear infinite}
[data-boot-hint]{opacity:0;animation:boot-in .18s ${BOOT_REVEAL_MS.hint}ms both;transition:opacity ${BOOT_SWAP_MS}ms ease}
[data-boot-hint][data-boot-armed="css"]{animation:boot-in .18s ${BOOT_REVEAL_MS.hint}ms both,boot-gone ${BOOT_SWAP_MS}ms ${BOOT_STALL_NO_JS_MS}ms forwards}
[data-boot-notice]{position:absolute;left:50%;top:calc(100% + 14px);transform:translateX(-50%);width:420px;max-width:calc(100vw - 40px);text-align:center;opacity:0;visibility:hidden;transition:opacity ${BOOT_SWAP_MS}ms ease,visibility 0s ${BOOT_SWAP_MS}ms}
[data-boot-notice][data-boot-armed="css"]{animation:boot-stall ${BOOT_SWAP_MS + 60}ms ${BOOT_STALL_NO_JS_MS + 60}ms forwards}
[data-boot-root][data-boot-stalled="true"] [data-boot-notice][data-boot-armed="js"]{opacity:1;visibility:visible;transition:opacity ${BOOT_SWAP_MS}ms ease,visibility 0s}
[data-boot-root][data-boot-stalled="true"] [data-boot-hint]{animation:boot-gone ${BOOT_SWAP_MS}ms both;visibility:hidden}
[data-boot-bar]{position:relative}
[data-boot-bar-sweep]{position:absolute;top:0;bottom:0;width:36%;border-radius:999px;background:linear-gradient(90deg,transparent,hsl(var(--primary, 232 53% 50%) / .55),transparent);display:none;animation:boot-sweep 1.6s ease-in-out infinite}
[data-boot-root][data-boot-armed="css"] [data-boot-bar-sweep]{display:block}
[data-boot-activity]{min-height:14px;font-variant-numeric:tabular-nums;opacity:0;animation:boot-in .18s ${BOOT_REVEAL_MS.hint}ms both}
[data-boot-activity][data-boot-armed="js"]{display:none}
[data-boot-bar-fill]{transition:width .4s ease}
@keyframes boot-in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
@keyframes boot-gone{from{opacity:1}to{opacity:0;visibility:hidden}}
@keyframes boot-spin{to{transform:rotate(1turn)}}
@keyframes boot-sweep{from{left:-40%}to{left:100%}}
@keyframes boot-stall{to{opacity:1;visibility:visible}}
@media (prefers-reduced-motion: reduce){
[data-boot-reveal]{animation:none;opacity:1}
[data-boot-spinner]{animation-duration:3s}
[data-boot-bar-fill]{transition:none}
[data-boot-bar-sweep]{animation:none;display:none}
[data-boot-activity]{display:none;animation:none}
[data-boot-hint]{animation:none;opacity:1;transition:none}
[data-boot-hint][data-boot-armed="css"]{animation:boot-gone .01s ${BOOT_STALL_NO_JS_MS}ms forwards}
[data-boot-notice]{transition:none}
[data-boot-notice][data-boot-armed="css"]{animation:boot-stall .01s ${BOOT_STALL_NO_JS_MS}ms forwards}
[data-boot-root][data-boot-stalled="true"] [data-boot-hint]{animation:boot-gone .01s both}
[data-boot-root][data-boot-stalled="true"] [data-boot-notice][data-boot-armed="js"]{transition:none}
}
`;

/*
  Цвета знака берутся из макета бренда, а не из темы: на экране запуска
  должен быть тот же знак, что в иконке вкладки, и в тёмной теме тоже.
  Поэтому это единственные литеральные цвета на экране.
*/
const MARK_TILE = '#4F60C9'; // ui-kit: allow — плитка знака бренда
const MARK_EDGE = '#E6DEC6'; // ui-kit: allow — второй лист знака
const MARK_PAGE = '#F8F3E6'; // ui-kit: allow — бумага знака

function BootMark() {
  return (
    <svg
      width="64"
      height="64"
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
      style={{ display: 'block', borderRadius: 15 }}
    >
      <rect width="32" height="32" rx="7" fill={MARK_TILE} />
      <path
        d="M10.4 4.8h8.4l4.4 4.4v15.5c0 1.1-.9 2-2 2H10.4c-1.1 0-2-.9-2-2V6.8c0-1.1.9-2 2-2Z"
        fill={MARK_EDGE}
        transform="translate(0.55 -0.55)"
      />
      <path
        d="M10.4 4.8h8.4l4.4 4.4v15.5c0 1.1-.9 2-2 2H10.4c-1.1 0-2-.9-2-2V6.8c0-1.1.9-2 2-2Z"
        fill={MARK_PAGE}
      />
      <g fill={MARK_TILE}>
        <circle cx="15.8" cy="12.4" r="3.2" />
        <path d="M15.8 17.2c3.4 0 6.2 2.8 6.2 6.2v.7a1.4 1.4 0 0 1-1.4 1.4H11a1.4 1.4 0 0 1-1.4-1.4v-.7c0-3.4 2.8-6.2 6.2-6.2Z" />
      </g>
    </svg>
  );
}

function StepIcon({ state }: { state: BootStep['state'] }) {
  const base: CSSProperties = {
    display: 'grid',
    placeItems: 'center',
    width: 20,
    height: 20,
    flex: '0 0 20px',
    borderRadius: 999,
    border: '1.5px solid hsl(var(--border, 235 12% 78%))',
  };

  if (state === 'done') {
    return (
      <span
        aria-hidden="true"
        style={{
          ...base,
          borderColor: 'hsl(var(--primary, 232 53% 50%))',
          background: 'hsl(var(--primary, 232 53% 50%))',
          color: 'hsl(var(--primary-foreground, 0 0% 100%))',
        }}
      >
        <svg
          width="11"
          height="11"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M20 6 9 17l-5-5" />
        </svg>
      </span>
    );
  }

  if (state === 'active') {
    return (
      <span
        aria-hidden="true"
        data-boot-spinner=""
        style={{ flex: '0 0 16px', margin: 2 }}
      />
    );
  }

  return <span aria-hidden="true" style={base} />;
}

/** Задержка появления блока: кейфрейм в `BOOT_CSS`, сама задержка — здесь. */
function reveal(delayMs: number): CSSProperties {
  return { animationDelay: `${delayMs}ms` };
}

/** Канал читается только после гидратации: на сервере `navigator` нет. */
function readConnectionQuality(): ConnectionQuality {
  if (typeof navigator === 'undefined') return 'fast';
  const info = (navigator as Navigator & { connection?: ConnectionLike })
    .connection;
  return connectionQuality(info);
}

/**
 * Отладочный `?boot=<мс>`: показать сообщение, не выключая JS в DevTools.
 * Только dev — на стенде и в проде параметр не должен менять поведение.
 */
function debugStallOverride(): number | null {
  if (process.env.NODE_ENV === 'production') return null;
  try {
    const raw = new URLSearchParams(window.location.search).get('boot');
    if (!raw) return null;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : null;
  } catch {
    return null;
  }
}

/**
 * Крошечный инлайн-скрипт, который стартует раньше React и считает, что уже
 * доехало. Это единственный способ показать движение в тот момент, когда
 * движок приложения ещё качается: React-счётчик появился бы ровно тогда,
 * когда считать уже нечего. Считаем то, что браузер реально отдал
 * (`resource`-записи): КБ и число файлов — без знаменателя, потому что
 * знаменатель у Next меняется на ходу.
 *
 * Шаблоны подставляются из словаря и экранируются `JSON.stringify`; текст
 * скрипта — модульная константа, пользовательских данных в нём нет.
 */
function buildBootProbe(templates: {
  files: string;
  kb: string;
  mb: string;
  ready: string;
}): string {
  const tpl = JSON.stringify(templates);
  return `(function(){try{
if(window.__dcsBootProbe)return;window.__dcsBootProbe=1;
var T=${tpl},nodes=document.querySelectorAll('[data-boot-activity]');
if(!nodes.length)return;
var seen={},files=0,bytes=0;
function fill(s,v){return s.replace(/\\{(\\w+)\\}/g,function(m,k){return v[k]==null?m:v[k]})}
function size(n){return n>=1048576?fill(T.mb,{mb:Math.round(n/1048576)}):fill(T.kb,{kb:Math.round(n/1024)})}
function render(){var text=files?fill(T.files,{size:size(bytes),count:files}):'';
for(var i=0;i<nodes.length;i++){var h=nodes[i],s=h.shadowRoot||h.attachShadow({mode:'open'});
s.textContent=text}}
function add(e){var n=e.name.split('?')[0];if(!/\\.(js|css|woff2)$/.test(n)||seen[n])return;
seen[n]=1;files+=1;bytes+=e.transferSize||e.encodedBodySize||0;render()}
performance.getEntriesByType('resource').forEach(add);
if(window.PerformanceObserver){new PerformanceObserver(function(l){l.getEntries().forEach(add)}).observe({type:'resource',buffered:true})}
addEventListener('load',function(){if(files){for(var i=0;i<nodes.length;i++){var h=nodes[i],s=h.shadowRoot||h.attachShadow({mode:'open'});s.textContent=T.ready}}});
}catch(e){}})();`;
}

export function BootScreen({ variant = 'sheets' }: { variant?: BootVariant }) {
  const { t } = useTranslation();
  const siteName = useSiteTitle();
  const { isUserLoading } = useLocalAuth();
  const { isLoaded } = useCharacterContext();

  /*
    Гидратация — единственный шаг, который экран не может узнать из
    контекстов: до неё он и есть статичная разметка. `useSyncExternalStore`
    отдаёт серверу `false`, а клиенту `true`, поэтому первый клиентский
    рендер совпадает с HTML и гидратация не находит расхождения.
  */
  const hydrated = useSyncExternalStore(subscribe, alwaysTrue, alwaysFalse);
  const [slowHint, setSlowHint] = useState(false);
  const [stalled, setStalled] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  /** Куда ведёт аварийная ссылка: текущий маршрут, а не корень. */
  const pathname = usePathname() ?? '/';

  const steps = buildBootSteps({
    hydrated,
    sessionLoading: isUserLoading,
    // На столах `PageLoader` живёт до прихода данных партии, а `isLoaded`
    // относится к листам: иначе чек-лист показывал бы «готово» раньше времени.
    dataLoaded: variant === 'tables' ? false : isLoaded,
  });

  /*
    Сторож смотрит на прогресс, а не на часы от начала загрузки: на медленном
    канале шаги идут своим ходом, и обвинять страницу в устаревании не за что.
    Ключ меняется только когда состояние какого-то шага реально изменилось.
  */
  const progressKey = steps.map((step) => step.state).join('|');
  // Ноль до первого эффекта: `Date.now()` в рендере — нечистая функция.
  const lastProgressRef = useRef(0);

  useEffect(() => {
    lastProgressRef.current = Date.now();
  }, [progressKey]);

  useEffect(() => {
    if (!hydrated) return;
    const delay = debugStallOverride() ?? stallDelayMs(readConnectionQuality());
    const timer = setInterval(() => {
      const idle = Date.now() - lastProgressRef.current;
      const next = idle >= delay;
      setStalled((previous) => (previous === next ? previous : next));
    }, 500);
    return () => clearInterval(timer);
  }, [hydrated]);

  useEffect(() => {
    const timer = setTimeout(() => setSlowHint(true), BOOT_HINT_SLOW_MS);
    return () => clearTimeout(timer);
  }, []);

  const doneCount = steps.filter((step) => step.state === 'done').length;
  const activeIndex = activeBootStepIndex(steps);
  const activeStep = activeIndex === -1 ? null : steps[activeIndex];
  // Шесть процентов вместо нуля: пустая дорожка читается как «ничего не
  // происходит», хотя первый шаг уже идёт.
  const progress = Math.max(0.06, bootProgress(steps));

  const quality: ConnectionQuality = hydrated
    ? readConnectionQuality()
    : 'fast';
  const stalledCopy = !hydrated
    ? { title: t('boot.stallClosedTitle'), body: t('boot.stallClosedBody') }
    : quality === 'slow'
      ? { title: t('boot.stallNetworkTitle'), body: t('boot.stallNetworkBody') }
      : { title: t('boot.stallServerTitle'), body: t('boot.stallServerBody') };

  return (
    <div
      data-boot-root=""
      data-boot-stalled={stalled && !dismissed ? 'true' : 'false'}
      data-boot-armed={hydrated ? 'js' : 'css'}
      data-testid="boot-screen"
      style={ROOT}
    >
      <style>{BOOT_CSS}</style>

      <div data-boot-inner="" style={INNER}>
        <span
          data-boot-reveal=""
          style={{ display: 'block', ...reveal(BOOT_REVEAL_MS.mark) }}
        >
          <BootMark />
        </span>

        <h1
          data-boot-reveal=""
          style={{ ...TITLE, ...reveal(BOOT_REVEAL_MS.title) }}
        >
          {t(variant === 'tables' ? 'boot.titleTables' : 'boot.title')}
        </h1>
        <p
          data-boot-reveal=""
          style={{ ...SUBTITLE, ...reveal(BOOT_REVEAL_MS.title) }}
        >
          {siteName ?? ''}
        </p>

        <ol
          data-boot-reveal=""
          style={{ ...STEPS, ...reveal(BOOT_REVEAL_MS.steps) }}
        >
          {steps.map((step) => (
            <li key={step.id} style={STEP_ROW}>
              <StepIcon state={step.state} />
              <span
                style={{
                  fontWeight: step.state === 'active' ? 600 : 400,
                  opacity: step.state === 'waiting' ? 0.55 : 1,
                }}
              >
                {t(
                  variant === 'tables' && step.id === 'sheets'
                    ? 'boot.stepTables'
                    : STEP_LABEL_KEYS[step.id],
                )}
              </span>
              {step.state === 'done' ? (
                <span style={STEP_STATUS}>{t('boot.statusDone')}</span>
              ) : null}
            </li>
          ))}
        </ol>

        <div
          data-boot-bar=""
          data-boot-reveal=""
          role="progressbar"
          aria-label={t('boot.progressLabel')}
          aria-valuemin={0}
          aria-valuemax={steps.length}
          aria-valuenow={doneCount}
          style={{ ...BAR, ...reveal(BOOT_REVEAL_MS.bar) }}
        >
          <span
            data-boot-bar-fill=""
            style={{ ...BAR_FILL, width: `${progress * 100}%` }}
          />
          {/* До гидратации длительность неизвестна — полоса «дышит» бликом. */}
          <span data-boot-bar-sweep="" />
        </div>

        {/*
          Счётчик пишется в shadow root: React не заглядывает внутрь и
          гидратация не находит расхождения — в светлом DOM элемент пуст и
          таким остаётся.
        */}
        <span
          data-boot-activity=""
          data-boot-armed={hydrated ? 'js' : 'css'}
          style={ACTIVITY}
        />

        {/*
          Подвал держит две вещи на одном месте: короткую подпись о времени и
          сообщение «долго не открывается» вместо неё. Сообщение лежит здесь
          же, а не всплывающим окном: шаги и полоса продолжают быть видны, и
          человек понимает, что загрузка не превратилась в ошибку.
        */}
        {/*
          Скрипт счётчика вставляется как HTML внутри `div`, а не элементом
          `<script>`: React ругается, когда сам создаёт такой тег на клиенте
          (переход в лист монтирует экран заново), а HTML внутри
          `dangerouslySetInnerHTML` браузер выполняет только при разборе
          серверного документа — повторно, при клиентском монтировании, он не
          запускается, и это ровно то, что нужно.
        */}
        <div
          style={HIDDEN}
          dangerouslySetInnerHTML={{
            __html: `<script>${buildBootProbe({
              files: t('boot.activityFiles'),
              kb: t('boot.activityKb'),
              mb: t('boot.activityMb'),
              ready: t('boot.activityReady'),
            })}</script>`,
          }}
        />

        <div data-boot-foot="" style={FOOT}>
          <p
            data-boot-hint=""
            data-boot-armed={hydrated ? 'js' : 'css'}
            style={HINT}
          >
            {slowHint ? t('boot.hintSlow') : t('boot.hint')}
          </p>

          <div
            data-boot-notice=""
            data-boot-armed={hydrated ? 'js' : 'css'}
            data-testid="boot-stalled"
            role="status"
            aria-live="polite"
            style={NOTICE}
          >
            <p style={NOTICE_TITLE}>{stalledCopy.title}</p>
            <p style={NOTICE_BODY}>{stalledCopy.body}</p>
            <div style={ACTIONS}>
              <a
                href={pathname}
                data-testid="boot-reload"
                style={ACTION_PRIMARY}
              >
                {t('boot.reload')}
              </a>
              {hydrated ? (
                <button
                  type="button"
                  onClick={() => setDismissed(true)}
                  style={ACTION_GHOST}
                >
                  {t('boot.wait')}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/*
        Живой статус отдельно от списка: иначе скринридер перечитывает все
        три шага на каждой смене состояния.
      */}
      <div role="status" aria-live="polite" style={SR_ONLY}>
        {activeStep
          ? t(
              variant === 'tables' && activeStep.id === 'sheets'
                ? 'boot.stepTables'
                : STEP_LABEL_KEYS[activeStep.id],
            )
          : ''}
      </div>
    </div>
  );
}
