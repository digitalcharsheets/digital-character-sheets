'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';

import {
  ArrowLeft,
  BookText,
  Check,
  Eye,
  EyeOff,
  History as HistoryIcon,
  LogIn,
  Menu,
  Monitor,
  Pencil,
  Scroll,
  Share2,
  Smartphone,
} from 'lucide-react';

import { BrandMark } from '@/components/brand-mark';
import {
  SheetUnsavedDialog,
  useEditModeControl,
} from '@/components/sheets/sheet-edit-mode';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useCharacterContext } from '@/context/character-context';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { resolveCharacterSystemId } from '@/games/character-system-meta';
import { DEFAULT_MARK, getGameMark } from '@/games/favicons';
import { pluginEditionLabel } from '@/games/plugin-api';
import { getPluginManifest } from '@/games/plugin-manifests';
import type { GameUiSlots } from '@/games/types';
import { useSiteTitle } from '@/hooks/use-site-title';
import { useBackNavigation, useSmartBack } from '@/hooks/use-smart-back';
import { isPlainLeftClick } from '@/lib/navigation-click';
import { type Character } from '@/lib/types';
import { cn } from '@/lib/utils';

import { LanguageToggle } from './layout/language-toggle';
import { ThemeToggle } from './layout/theme-toggle';
import { ToolsMenu } from './layout/tools-menu';
import { UserNav } from './layout/user-nav';
import { Button } from './ui/button';
import { Separator } from './ui/separator';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from './ui/tooltip';

/**
 * ─── LANDMARK: UNIFIED_HEADER ───────────────────────────────────────────────
 * Одна шапка на всё приложение: набор кнопок, иконок и отступов задаётся
 * пропсами, а не отдельными компонентами на каждый экран.
 *
 * Шапка адаптируется по контексту:
 *   • бренд-ссылка «Digital Character Sheets» есть всегда;
 *   • на листе персонажа рядом с брендом — имя и система;
 *   • на служебных страницах — заголовок через `title`/`subtitle`;
 *   • гость видит «Вход / Регистрация» (`authAction="login"`), на самой
 *     /login кнопка скрыта (`authAction="none"`), в остальных случаях —
 *     `UserNav` с меню профиля;
 *   • `back` добавляет стрелку «назад» слева от бренда; в тёплом сценарии
 *     цель — предыдущее место истории браузера (`useSmartBack`), поэтому
 *     страницы её не расставляют. Строка — холодный fallback (например,
 *     `?from=`), `false` — запрет.
 */
interface HeaderProps {
  onNotesClick?: () => void;
  onJournalClick?: () => void;
  /** Открыть диалог гостевой ссылки (только владелец, не read-only). */
  onShareClick?: () => void;
  /** Открыть историю изменений листа. */
  onHistoryClick?: () => void;
  /**
   * Готовый контрол «Столы (N)» для листа: попап владеет данными и разметкой,
   * шапка только ставит его в группу действий. Так шапка не знает про партии.
   */
  tablesAction?: React.ReactNode;
  mobileActions?: React.ReactNode;
  /**
   * Гостевая страница живёт по токену: `useParams().id` там не id листа.
   * Готовый персонаж передаётся явно, чтобы шапка показала имя и систему.
   */
  characterOverride?: Character;
  /** Слоты редакции приходят со страницы: layout-граф не должен их тянуть. */
  uiSlots?: GameUiSlots<any>;
  /** В гостевом режиме компактный вид не переключается — кнопку скрываем. */
  hideCompactToggle?: boolean;
  /**
   * Действие авторизации справа:
   *   auto  — `UserNav` (для гостя сам покажет «Войти»);
   *   login — для гостя «Вход / Регистрация» (широкая кнопка входа);
   *   none  — для гостя ничего (страница /login, где кнопка лишняя).
   */
  authAction?: 'auto' | 'login' | 'none';
  /** Заголовок страницы в шапке (настройки, массовый редактор). */
  title?: string;
  /** Подзаголовок страницы в шапке. */
  subtitle?: string;
  /**
   * Явная цель стрелки «назад»: `false` — не показывать, строка — холодный
   * fallback (например, `?from=` на `/settings`). В тёплом сценарии цель —
   * предыдущее место истории; страница про неё не знает.
   */
  back?: string | false;
  /**
   * Ширина внутреннего контейнера: `shell` — `--shell-max` для ядра,
   * `full` — `--content-max` для листов и `/share` (текущий контракт).
   */
  width?: 'shell' | 'full';
  /**
   * Лист в режиме только чтения (игра отключена или плагин не установлен):
   * скрываем действия, которые меняют данные.
   */
  readOnly?: boolean;
}

export function Header({
  onNotesClick,
  onJournalClick,
  onShareClick,
  onHistoryClick,
  tablesAction,
  mobileActions,
  characterOverride,
  uiSlots,
  hideCompactToggle = false,
  authAction = 'auto',
  title,
  subtitle,
  back,
  width = 'shell',
  readOnly = false,
}: HeaderProps) {
  const {
    isCompactView,
    isPhoneView,
    isSmallScreen,
    toggleCompactView,
    getCharacter,
    isLoaded,
    hideNotes,
    setHideNotes,
  } = useCharacterContext();
  const {
    editMode,
    toggleEditMode,
    pendingExit,
    confirmSave,
    confirmDiscard,
    stay,
  } = useEditModeControl();
  const { language, t, tUnsafe } = useTranslation();
  const siteTitle = useSiteTitle();
  const { user } = useLocalAuth();
  const params = useParams<{ id: string }>();
  const pathname = usePathname();
  const [character, setCharacter] = useState<Character | undefined>(undefined);

  useEffect(() => {
    if (isLoaded && params.id) {
      setCharacter(getCharacter(params.id));
    } else {
      setCharacter(undefined);
    }
  }, [isLoaded, params.id, getCharacter]);

  // Цель стрелки — предыдущее место истории браузера; страницы передают
  // только редкий холодный fallback или запрет.
  const backTarget = useSmartBack(back);
  const { navigateBackTo } = useBackNavigation();

  // На гостевой странице id в адресе — это токен, а не лист: override важнее
  // поиска по контексту. На обычном листе override не задан.
  const displayCharacter = characterOverride ?? character;

  // Игровые подпись и действия в шапке приходят из слота плагина (этап 3):
  // в ядре не остаётся ни одной проверки на конкретную игру.
  const systemId = displayCharacter
    ? resolveCharacterSystemId(displayCharacter)
    : undefined;
  const manifest = systemId ? getPluginManifest(systemId) : undefined;
  const HeaderActions = uiSlots?.HeaderActions;
  const characterSubtitle = displayCharacter
    ? (uiSlots?.HeaderSubtitle?.(displayCharacter, tUnsafe) ??
      (manifest ? pluginEditionLabel(manifest, language, tUnsafe) : ''))
    : undefined;

  // Пока сессия не прочитана на клиенте, гостем считаем любого без user:
  // страницы приложения сами показывают Loader до окончания загрузки.
  const isGuest = !user;

  // На листе персонажа слева уже есть имя и система, поэтому бренд остаётся
  // только иконкой — иначе на планшете/десктопе он отжимает инструменты
  // листа. На служебных страницах (настройки, редактор) текст бренда прячем
  // только на телефоне: там рядом стоит заголовок страницы.
  const brandTextClass = cn(
    'truncate font-headline font-bold leading-tight',
    displayCharacter
      ? 'hidden'
      : title
        ? 'hidden text-base md:inline'
        : 'text-lg',
  );

  const compactLabel = isCompactView
    ? t('common.switchToDefaultView')
    : t('common.switchToCompactView');

  const authControls =
    authAction === 'login' ? (
      isGuest ? (
        /*
          ─── LANDMARK: GUEST_LOGIN_STABLE_WIDTH ───
          «Вход / Регистрация» и «Login / Register» разной длины. Кнопка
          прижата к правому краю шапки, поэтому без фиксированной ширины
          смена языка сдвигала все иконки слева от неё. min-w в em держит
          слот одинаковым в обеих локалях и масштабируется вместе с текстом
          (--text-scale), а justify-start закрепляет иконку у левого края.
        */
        <Button
          variant="ghost"
          asChild
          className="sm:min-w-[15em] sm:justify-start"
        >
          <Link href="/login" aria-label={t('auth.loginRegister')}>
            <LogIn className="h-4 w-4 sm:mr-2" />
            <span className="hidden sm:inline">{t('auth.loginRegister')}</span>
          </Link>
        </Button>
      ) : (
        <UserNav />
      )
    ) : authAction === 'none' ? (
      user ? (
        <UserNav />
      ) : null
    ) : (
      <UserNav />
    );

  return (
    <TooltipProvider>
      <header
        data-testid={isGuest ? 'guest-header' : 'app-header'}
        className={cn(
          'app-header bg-background/95 supports-[backdrop-filter]:bg-background/60 sticky top-0 z-50 border-b backdrop-blur',
          width === 'full'
            ? 'p-3 md:p-4 xl:p-6'
            : 'px-4 py-3 md:px-6 md:py-4 lg:px-8',
          params.id && 'is-character-sheet',
        )}
      >
        {/*
          Внутренний контейнер — общий shell ядра (`--shell-max`), поэтому
          бренд и действия стоят на одной левой границе с контентом и
          подвалом. Для листов/share (`width="full"`) остаётся текущий
          `--content-max`: их сетку не меняем.
        */}
        <div
          className={cn(
            'header-inner mx-auto flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2',
            width === 'full'
              ? 'max-w-[var(--content-max)]'
              : 'max-w-[var(--shell-max)]',
          )}
        >
          {/* ─── LANDMARK: HEADER_IDENTITY ─── */}
          <div className="header-identity flex min-w-0 flex-1 items-center gap-2 md:gap-4">
            {backTarget && (
              <Button variant="ghost" size="icon" asChild className="shrink-0">
                <Link
                  href={backTarget}
                  aria-label={t('common.back')}
                  onClick={(event) => {
                    // Обычный клик — шаг по истории или замена записи, а не
                    // новый push: иначе стрелка после возврата вела бы вперёд.
                    // Модификаторы оставляем браузеру (новая вкладка/окно).
                    if (!isPlainLeftClick(event)) return;
                    event.preventDefault();
                    navigateBackTo(backTarget);
                  }}
                >
                  <ArrowLeft className="h-5 w-5" />
                </Link>
              </Button>
            )}

            {/* `header-brand` нужен правилу телефона: когда игра отдаёт свои
                действия в шапку, ссылка-логотип не сжимается и не уезжает
                иконкой под соседний блок (см. HEADER_PHONE_ACTIONS). На
                остальных страницах текст бренда по-прежнему усекается. */}
            <Link
              href="/"
              className="header-brand flex min-w-0 items-center gap-2"
              aria-label={t('common.backToDashboard')}
              aria-current={pathname === '/' ? 'page' : undefined}
            >
              {/* На листе игры — знак этой игры: текст бренда там скрыт, и знак
                остаётся единственной опорой узнаваемости. На остальных
                страницах — знак продукта: домик «на главную» ничего не говорил
                о приложении и менял узнаваемость с каждой страницы. */}
              <BrandMark
                src={getGameMark(displayCharacter ? systemId : null)}
                className="h-10 w-10 max-w-none shrink-0"
              />
              {/*
            На широких экранах бренд виден всегда; на листе персонажа текст
            скрыт (там важнее имя), на служебных страницах — скрыт только на
            телефоне, где рядом стоит заголовок.
          */}
              <span className={brandTextClass}>
                {siteTitle || 'Digital Character Sheets'}
              </span>
            </Link>

            {/* ─── LANDMARK: HEADER_IDENTITY_CHARACTER_INFO ─── */}
            {/* Имя и система живут в одной строке и на десктопе, и в compact
              view, поэтому размеры шрифта ужаты. На телефоне, когда игра
              отдаёт в шапку свои действия, этот блок скрыт правилом
              HEADER_PHONE_ACTIONS в globals.css: шапке нужны логотип и
              действия, а идентичность листа есть в секции «Информация». */}
            {displayCharacter ? (
              <>
                <Separator
                  orientation="vertical"
                  className="header-character-separator hidden h-8 shrink-0 md:block"
                />
                <div className="header-character-info flex min-w-0 flex-col gap-0">
                  <h2
                    className={`font-headline truncate font-bold tracking-tight ${isPhoneView ? 'text-sm md:text-base lg:text-lg' : 'text-lg xl:text-xl'}`}
                    title={displayCharacter.name}
                  >
                    {displayCharacter.name}
                  </h2>
                  {/* На md–lg подзаголовок переносится (до 2 строк) вместо
                      обрезки: на 1024 длинный RU-подзаголовок D&D не влезал в
                      одну строку даже с короткой подписью вдохновения (UI-52).
                      На <md и xl+ — прежний truncate; полный текст также в
                      title. */}
                  <p
                    title={characterSubtitle || undefined}
                    className={`text-muted-foreground truncate md:overflow-visible md:whitespace-normal xl:truncate ${isPhoneView ? 'text-10px md:text-xs' : 'text-xs xl:text-sm'}`}
                  >
                    {characterSubtitle}
                  </p>
                </div>
              </>
            ) : title ? (
              <>
                <Separator
                  orientation="vertical"
                  className="hidden h-8 shrink-0 md:block"
                />
                <div className="flex min-w-0 flex-col gap-0">
                  <h1 className="font-headline truncate text-lg font-bold tracking-tight xl:text-xl">
                    {title}
                  </h1>
                  {subtitle && (
                    <p className="text-muted-foreground truncate text-xs xl:text-sm">
                      {subtitle}
                    </p>
                  )}
                </div>
              </>
            ) : null}
            {/* ─── END LANDMARK: HEADER_IDENTITY_CHARACTER_INFO ─── */}

            {/* Обёртка нужна CSS-правилу телефона: `:has(> [data-header-actions] > *)`
                срабатывает только когда слот игры реально что-то отрисовал
                (DH на телефоне возвращает null, D&D показывает пилюлю
                вдохновения). Пустой слот к тому же скрыт, чтобы не оставлять
                после себя flex-элемент с gap и не сужать имя без причины. */}
            {displayCharacter && HeaderActions && !readOnly && (
              <div
                data-header-actions
                className="flex shrink-0 items-center empty:hidden"
              >
                <HeaderActions
                  character={displayCharacter}
                  isCompactView={isCompactView}
                  isPhoneView={isPhoneView}
                />
              </div>
            )}
          </div>

          {/* ─── LANDMARK: HEADER_ACTIONS ─── */}
          <div className="header-actions flex flex-wrap items-center justify-end gap-2">
            {/* LANDMARK: MOBILE_ACTIONS_MENU */}
            {/* На sm+ те же действия уже стоят в строке шапки. */}
            {mobileActions && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    className="border-border sm:hidden"
                  >
                    <Menu className="h-4 w-4" />
                    <span className="sr-only">{t('common.openMenu')}</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  {mobileActions}
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            {/* На телефоне инструменты листа живут в рейле, но «Столы»
                остаются в шапке: попап сам рендерит компактную иконку со
                счётчиком (на планшете 768–1023 он по-прежнему скрыт). */}
            {isSmallScreen && displayCharacter && tablesAction && (
              <div data-mobile-tables className="flex items-center">
                {tablesAction}
              </div>
            )}

            {/* ─── LANDMARK: HEADER_SHEET_ACTIONS ───
            Инструменты листа: «Заметки», «Журнал заданий», видимость заметок
            и единый тумблер правки. Показываются только иконки, подпись —
            в подсказке при наведении (Tooltip) и в `aria-label` («Edit» /
            «Done», «Notes», «Hide Notes»); на них опираются визуальные тесты.
            Подписи занимали до 310 px и на планшете (768–1299 px) ломали
            шапку на две строки, поэтому здесь только иконки: группа остаётся
            слева, иконки приложения — справа. */}
            {displayCharacter &&
              !isSmallScreen &&
              (!readOnly || onNotesClick || onJournalClick || tablesAction) && (
                <div className="header-sheet-actions flex flex-wrap items-center gap-2">
                  {tablesAction}
                  {(onNotesClick || onJournalClick) && (
                    <div className="flex items-center gap-1.5 md:gap-2">
                      {onNotesClick && (
                        <Tooltip delayDuration={0}>
                          <TooltipTrigger asChild>
                            <Button
                              variant="outline"
                              size="icon-header"
                              onClick={onNotesClick}
                              aria-label={t('common.notes')}
                              className="border-border"
                            >
                              <BookText className="h-4 w-4" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="bottom">
                            <p>{t('common.notes')}</p>
                          </TooltipContent>
                        </Tooltip>
                      )}
                      {onJournalClick && (
                        <Tooltip delayDuration={0}>
                          <TooltipTrigger asChild>
                            <Button
                              variant="outline"
                              size="icon-header"
                              onClick={onJournalClick}
                              aria-label={t('common.questJournalTitle')}
                              className="border-border"
                            >
                              <Scroll className="h-4 w-4" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="bottom">
                            <p>{t('common.questJournalTitle')}</p>
                          </TooltipContent>
                        </Tooltip>
                      )}
                    </div>
                  )}
                  {!readOnly && onShareClick && (
                    <div className="flex items-center gap-1.5 md:gap-2">
                      <Tooltip delayDuration={0}>
                        <TooltipTrigger asChild>
                          <Button
                            variant="outline"
                            size="icon-header"
                            onClick={onShareClick}
                            aria-label={t('share.button')}
                            data-testid="share-button"
                            className="border-border"
                          >
                            <Share2 className="h-4 w-4" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">
                          <p>{t('share.button')}</p>
                        </TooltipContent>
                      </Tooltip>
                    </div>
                  )}
                  {!readOnly && onHistoryClick && (
                    <div className="flex items-center gap-1.5 md:gap-2">
                      <Tooltip delayDuration={0}>
                        <TooltipTrigger asChild>
                          <Button
                            variant="outline"
                            size="icon-header"
                            onClick={onHistoryClick}
                            aria-label={t('history.button')}
                            data-testid="history-button"
                            className="border-border"
                          >
                            <HistoryIcon className="h-4 w-4" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">
                          <p>{t('history.button')}</p>
                        </TooltipContent>
                      </Tooltip>
                    </div>
                  )}
                  {!readOnly && (
                    <div className="flex items-center gap-1.5 md:gap-2 md:border-r md:border-l md:px-2">
                      <Tooltip delayDuration={0}>
                        <TooltipTrigger asChild>
                          <Button
                            variant={hideNotes ? 'ghost' : 'secondary'}
                            size="icon-header"
                            onClick={() => setHideNotes(!hideNotes)}
                            aria-label={
                              hideNotes
                                ? t('common.showNotes')
                                : t('common.hideNotes')
                            }
                            aria-pressed={!hideNotes}
                            className="border-border"
                          >
                            {hideNotes ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">
                          <p>
                            {hideNotes
                              ? t('common.showNotes')
                              : t('common.hideNotes')}
                          </p>
                        </TooltipContent>
                      </Tooltip>
                      <Tooltip delayDuration={0}>
                        <TooltipTrigger asChild>
                          <Button
                            variant={editMode ? 'secondary' : 'outline'}
                            size="icon-header"
                            data-testid="edit-mode-toggle"
                            // Клик по «Готово» не должен сначала размывать
                            // поле и молча отправлять черновик: решение
                            // «Сохранить / Не сохранять / Остаться» принимает
                            // диалог, а не blur.
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={toggleEditMode}
                            aria-label={
                              editMode ? t('common.done') : t('common.edit')
                            }
                            aria-pressed={editMode}
                            className="border-border"
                          >
                            {editMode ? (
                              <Check className="h-4 w-4" />
                            ) : (
                              <Pencil className="h-4 w-4" />
                            )}
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">
                          <p>
                            {editMode ? t('common.done') : t('common.edit')}
                          </p>
                        </TooltipContent>
                      </Tooltip>
                    </div>
                  )}
                </div>
              )}

            {/* ─── LANDMARK: HEADER_VIEW_ACTIONS ───
            Иконки приложения: компактный вид, язык, тема, профиль. */}
            <div className="header-view-actions flex items-center gap-2">
              {isSmallScreen &&
                displayCharacter &&
                !readOnly &&
                onShareClick && (
                  <Tooltip delayDuration={0}>
                    <TooltipTrigger asChild>
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={onShareClick}
                        aria-label={t('share.button')}
                        data-testid="share-button"
                        className="border-border"
                      >
                        <Share2 className="h-4 w-4" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">
                      <p>{t('share.button')}</p>
                    </TooltipContent>
                  </Tooltip>
                )}
              {isSmallScreen &&
                displayCharacter &&
                !readOnly &&
                onHistoryClick && (
                  <Tooltip delayDuration={0}>
                    <TooltipTrigger asChild>
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={onHistoryClick}
                        aria-label={t('history.button')}
                        data-testid="history-button"
                        className="border-border"
                      >
                        <HistoryIcon className="h-4 w-4" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">
                      <p>{t('history.button')}</p>
                    </TooltipContent>
                  </Tooltip>
                )}
              {!isSmallScreen && !hideCompactToggle && (
                <Button
                  variant="outline"
                  size="icon"
                  onClick={toggleCompactView}
                  aria-label={compactLabel}
                  title={compactLabel}
                  data-testid={isGuest ? 'guest-compact-toggle' : undefined}
                  className="border-border"
                >
                  {isCompactView ? (
                    <Monitor className="h-4 w-4" />
                  ) : (
                    <Smartphone className="h-4 w-4" />
                  )}
                  <span className="sr-only">{compactLabel}</span>
                </Button>
              )}
              {/* На листе инструменты не дублируются: у него свои действия, а
                лишняя кнопка в шапке ломала «одну строку» на планшете.
                Гостю меню не рендерится: оба входа требуют сессии. */}
              {!displayCharacter && <ToolsMenu className="border-border" />}
              {/* LANDMARK: SMART_LANGUAGE_TOGGLE */}
              {(!displayCharacter || !isCompactView || !isSmallScreen) && (
                <LanguageToggle className="border-border" />
              )}
              <ThemeToggle className="border-border" />
              {authControls}
            </div>
          </div>
        </div>
      </header>
      <SheetUnsavedDialog
        open={pendingExit}
        onSave={confirmSave}
        onDiscard={confirmDiscard}
        onStay={stay}
      />
    </TooltipProvider>
  );
}
