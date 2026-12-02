// src/components/layout/user-nav.tsx

'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { CircleUserRound, Settings, Shield, Type } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { userInitials } from '@/lib/user-initials';

import { Skeleton } from '../ui/skeleton';
import { DisplaySettingsModal } from './display-settings-modal';

export function UserNav() {
  const { user, isUserLoading, logout } = useLocalAuth();
  const { t } = useTranslation();
  const pathname = usePathname();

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
  // С дашборда возврат и так ведёт на «/», поэтому `from` не нужен: URL
  // остаётся чистым (/settings). С листа персонажа параметр сохраняем, чтобы
  // стрелка «назад» вернула именно туда. Слэш в query не кодируем — строка
  // читается как /settings?from=/character/<id>, без %2F. На самой /settings повторный
  // переход из меню не должен делать `from=/settings`.
  const settingsHref =
    pathname && pathname !== '/' && pathname !== '/settings'
      ? `/settings?from=${pathname}`
      : '/settings';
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
            className="bg-primary/10 hover:bg-primary/15 text-foreground h-9 w-9 rounded-full"
            aria-label={profileLabel}
            title={displayName || undefined}
          >
            {initials ? (
              <span aria-hidden className="text-xs font-semibold">
                {initials}
              </span>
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

          {/* LANDMARK: SETTINGS_MENU_ITEM */}
          <DropdownMenuItem asChild>
            <Link
              href={settingsHref}
              className="flex w-full cursor-pointer items-center"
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
                className="flex w-full cursor-pointer items-center"
              >
                <Shield className="mr-2 h-4 w-4" />
                <span>{t('admin.panel')}</span>
              </Link>
            </DropdownMenuItem>
          )}

          <DropdownMenuSeparator />

          <DropdownMenuItem onClick={logout}>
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
