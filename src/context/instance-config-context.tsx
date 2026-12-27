'use client';

import { createContext, useContext, type ReactNode } from 'react';

/**
 * ─── LANDMARK: INSTANCE CONFIG (CLIENT) ────────────────────────────────────
 * Публичная часть настроек инстанса, которую серверный layout кладёт в
 * провайдер: клиенту нужно знать, включена ли политика и условия, открыта ли
 * регистрация и какой возраст указан в политике.
 *
 * Здесь только то, что не является секретом и не меняется между запросами
 * одного рендера. Реквизиты оператора и текст политики остаются на сервере:
 * страница `/privacy` собирает их и отдаёт уже готовым.
 */
export interface PublicInstanceConfig {
  privacy: { enabled: boolean; version: string };
  terms: { enabled: boolean; version: string };
  registration: { open: boolean };
  access: { loginRestrictedToStaff: boolean };
  ageMinimum: number;
  /**
   * Показывать ли «локальный» доступ (карточка в `/admin` со ссылкой на
   * `/connect`): LAN-режим (`DCS_LAN=1`) или приватный пресет. В публичном
   * HTTPS — `false`; значение считает root layout, клиент env не читает.
   */
  connect: { enabled: boolean };
  /**
   * Публичные переключатели витрины и демо из `dcs.config.json`. Нужны
   * клиентским CTA и ссылкам; серверный доступ к маршрутам всё равно
   * проверяет `proxy.ts`.
   */
  showcase: { presentation: boolean; demo: boolean };
  /**
   * Origin для ссылок приглашений, экрана и шаринга. Сервер считает его из
   * LAN-адреса/`DCS_CONNECT_URL`/`DCS_PUBLIC_URL`/заголовков запроса, чтобы
   * в LAN-режиме ссылка не уходила на `localhost`. Пустая строка — запасной
   * вариант на `window.location.origin` (изолированный рендер/тесты).
   */
  links: { origin: string };
}

const FALLBACK: PublicInstanceConfig = {
  privacy: { enabled: true, version: '' },
  terms: { enabled: false, version: '' },
  registration: { open: true },
  access: { loginRestrictedToStaff: false },
  ageMinimum: 16,
  connect: { enabled: false },
  showcase: { presentation: false, demo: false },
  links: { origin: '' },
};

const InstanceConfigContext = createContext<PublicInstanceConfig>(FALLBACK);

export function InstanceConfigProvider({
  config,
  children,
}: {
  config: PublicInstanceConfig;
  children: ReactNode;
}) {
  return (
    <InstanceConfigContext.Provider value={config}>
      {children}
    </InstanceConfigContext.Provider>
  );
}

export function useInstanceConfig(): PublicInstanceConfig {
  return useContext(InstanceConfigContext);
}
