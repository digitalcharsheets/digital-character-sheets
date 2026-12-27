// src/components/layout/user-nav.tsx

'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import {
  CircleUserRound,
  Presentation,
  RefreshCw,
  Settings,
  Shield,
  Type,
} from 'lucide-react';

import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useCharacterContext } from '@/context/character-context';
import { useInstanceConfig } from '@/context/instance-config-context';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { userInitials } from '@/lib/user-initials';
import { cn } from '@/lib/utils';

import { Skeleton } from '../ui/skeleton';
import { DisplaySettingsModal } from './display-settings-modal';

export function UserNav() {
  const { user, isUserLoading, logout } = useLocalAuth();
  const { flushSaves, hasPendingSaves, toast } = useCharacterContext();
  const { t } = useTranslation();
  const instance = useInstanceConfig();
  const pathname = usePathname();
  const [isReloading, setIsReloading] = useState(false);

  // LANDMARK: DISPLAY_SETTINGS_MODAL_STATE
  const [isDisplaySettingsOpen, setIsDisplaySettingsOpen] = useState(false);
  // LANDMARK: DISPLAY_SETTINGS_RETURN_FOCUS
  // Пункт меню «Display Settings» исчезает вместе с меню, поэтому Radix
  // не может вернуть на него фокус и «уронит» его на body. Возвращаем
  // фокус на кнопку профиля — она никуда не девается.
  const menuTriggerRef = useRef<HTMLButtonElement>(null);

  if (isUserLoading) return <Skeleton className="h-9 w-9 rounded-full" />;
  if (!user)
    return (
      <Button asChild>
        <Link href="/login">{t('common.signIn')}</Link>
      </Button>
    );

  // ─── LANDMARK: SETTINGS_BACK_TARGET ───
  // Ссылка на настройки чистая: в тёплом переходе цель стрелки — предыдущее
  // место истории браузера, поэтому `?from=` не нужен и не должен терять
  // вкладки/шаги/слои. Параметр остаётся только явным холодным fallback'ом
  // для внешних deep links (`/settings?from=<внутренний путь>`).
  const settingsHref = '/settings';
  // Пункты меню ведут в разделы, а не в текущий URL вкладки: активный пункт
  // помечаем и на вложенных страницах раздела (`/admin/users` и т. п.).
  const onSettings =
    pathname === '/settings' || (pathname?.startsWith('/settings/') ?? false);
  const onAdmin =
    pathname === '/admin' || (pathname?.startsWith('/admin/') ?? false);
  const onPresentation = pathname === '/showcase';
  const displayName = user.displayName?.trim();
  const initials = userInitials(displayName);
  const profileLabel = displayName
    ? `${t('common.openUserMenu')}: ${displayName}`
    : t('common.openUserMenu');

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {/* LANDMARK: USER_NAV_TRIGGER_BUTTON */}
          <Button
            ref={menuTriggerRef}
            variant="ghost"
            size="icon"
            className="rounded-full p-0"
            aria-label={profileLabel}
            title={displayName || undefined}
          >
            {initials ? (
              <Avatar seed={user.username} name={displayName} size="lg" />
            ) : (
              <CircleUserRound className="h-6 w-6" />
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-56" align="end" forceMount>
          <DropdownMenuLabel className="font-normal">
            <div className="flex flex-col space-y-1">
              <p className="text-sm leading-none font-medium">
                {user.displayName || t('admin.user')}
              </p>
              <p className="text-muted-foreground text-xs">{user.username}</p>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />

          {/*
            Ручной путь обновления: в standalone нет адресной строки, и без
            пункта меню вкладку можно обновить только перезапуском приложения.
            Сначала досылаем очередь: перезагрузка с несохранённым потеряла бы
            правки, поэтому при неудаче показываем тост и не трогаем страницу.
          */}
          <DropdownMenuItem
            disabled={isReloading}
            onClick={async () => {
              if (isReloading) return;
              setIsReloading(true);
              try {
                await flushSaves();
                if (hasPendingSaves()) {
                  toast({
                    variant: 'destructive',
                    title: t('common.saveFailed'),
                    description: t('common.reloadBlocked'),
                  });
                  return;
                }
                window.location.reload();
              } finally {
                setIsReloading(false);
              }
            }}
            className="flex w-full cursor-pointer items-center"
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            <span>{t('common.reload')}</span>
          </DropdownMenuItem>

          {/* LANDMARK: DISPLAY_SETTINGS_MENU_ITEM */}
          <DropdownMenuItem
            onClick={() => {
              // Radix закрывает меню и снимает focus-trap асинхронно; если
              // открыть Dialog сразу, два focus-trap конфликтуют и страница
              // замирает с aria-hidden на всём остальном дереве. Даём меню
              // 50 мс, чтобы оно отпустило фокус.
              setTimeout(() => {
                setIsDisplaySettingsOpen(true);
              }, 50);
            }}
            className="flex w-full cursor-pointer items-center"
          >
            <Type className="mr-2 h-4 w-4" />
            <span>{t('settings.displaySettings')}</span>
          </DropdownMenuItem>

          {/* LANDMARK: PRESENTATION_MENU_ITEM */}
          {instance.showcase.presentation && (
            <DropdownMenuItem asChild>
              <Link
                href="/showcase"
                aria-current={onPresentation ? 'page' : undefined}
                className={cn(
                  'flex w-full cursor-pointer items-center',
                  onPresentation && 'bg-accent text-accent-foreground',
                )}
              >
                <Presentation className="mr-2 h-4 w-4" />
                <span>{t('showcase.menuPresentation')}</span>
              </Link>
            </DropdownMenuItem>
          )}

          {/* LANDMARK: SETTINGS_MENU_ITEM */}
          <DropdownMenuItem asChild>
            <Link
              href={settingsHref}
              aria-current={onSettings ? 'page' : undefined}
              className={cn(
                'flex w-full cursor-pointer items-center',
                onSettings && 'bg-accent text-accent-foreground',
              )}
            >
              <Settings className="mr-2 h-4 w-4" />
              <span>{t('settings.title')}</span>
            </Link>
          </DropdownMenuItem>

          {/*
            ─── LANDMARK: ADMIN_MENU_ITEM ───
            Ссылка видна только по снимку роли из localStorage. Это лишь UX:
            саму /admin и её API сервер проверяет по user.json, поэтому
            подделанный localStorage откроет страницу, но не данные.
          */}
          {user.role === 'admin' && (
            <DropdownMenuItem asChild>
              <Link
                href="/admin"
                aria-current={onAdmin ? 'page' : undefined}
                className={cn(
                  'flex w-full cursor-pointer items-center',
                  onAdmin && 'bg-accent text-accent-foreground',
                )}
              >
                <Shield className="mr-2 h-4 w-4" />
                <span>{t('admin.panel')}</span>
              </Link>
            </DropdownMenuItem>
          )}

          <DropdownMenuSeparator />

          <DropdownMenuItem
            onClick={async () => {
              // Сначала досылаем очередь: выход не должен молча терять правки.
              // Если отправка не удалась, остаёмся в аккаунте — иначе очередь
              // будет ретраить уже без uid и спамить ошибками.
              await flushSaves();
              if (hasPendingSaves()) {
                toast({
                  variant: 'destructive',
                  title: t('common.saveFailed'),
                  description: t('common.logoutBlocked'),
                });
                return;
              }
              logout();
            }}
          >
            {t('common.logout')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* LANDMARK: DISPLAY_SETTINGS_MODAL_RENDER */}
      <DisplaySettingsModal
        open={isDisplaySettingsOpen}
        onOpenChange={setIsDisplaySettingsOpen}
        returnFocusRef={menuTriggerRef}
      />
    </>
  );
}
