'use client';

import Link from 'next/link';

import { ListChecks, QrCode, ShieldAlert, WifiOff } from 'lucide-react';

import { AppFrame } from '@/components/layout/app-frame';
import { PageHeader } from '@/components/layout/page-header';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useTranslation } from '@/context/language-context';
import type { ConnectUrl } from '@/lib/connect/types';
import { qrSvgDataUrl } from '@/lib/qr-svg';

interface ConnectViewProps {
  /** Имя инстанса из конфига/админки — подставляется в подзаголовок. */
  siteName: string;
  /** LAN-адреса (или override из `DCS_CONNECT_URL`); первый — основной. */
  urls: ConnectUrl[];
  /** `http://localhost:<port>` — подсказка, когда LAN-адресов нет. */
  loopbackUrl: string;
}

/**
 * ─── LANDMARK: CONNECT VIEW (/connect) ──────────────────────────────────────
 * Публичная страница подключения для игроков: QR на LAN-адрес (не на
 * `localhost`), рядом текстовая ссылка (QR — не единственный носитель
 * адреса), три шага и предупреждение о доверенной сети.
 *
 * Адреса считает сервер (`src/lib/connect/connect-urls.ts`): клиент не знает
 * `window.location.origin`, иначе при открытии по `localhost` телефон получил
 * бы недоступный адрес. Если LAN-адресов нет, QR не рисуется вообще: вести
 * его на loopback бессмысленно, вместо этого показывается понятное сообщение
 * с loopback-подсказкой.
 */
export function ConnectView({ siteName, urls, loopbackUrl }: ConnectViewProps) {
  const { t } = useTranslation();
  const primary = urls[0];
  const extras = urls.slice(1);
  // QR считается из того же URL, что и текстовая ссылка; data-URL уже
  // разрешён CSP (`img-src data:`), внешних сервисов нет.
  const qr = primary ? qrSvgDataUrl(primary.url) : '';
  const hasLinkLocal = urls.some((item) => item.kind === 'link-local');

  const steps = [
    { title: t('connect.step1Title'), body: t('connect.step1Body') },
    { title: t('connect.step2Title'), body: t('connect.step2Body') },
    { title: t('connect.step3Title'), body: t('connect.step3Body') },
  ];

  const stepsCard = (
    <Card data-testid="connect-steps">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ListChecks className="h-5 w-5" aria-hidden="true" />
          {t('connect.stepsTitle')}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="space-y-4">
          {steps.map((step, index) => (
            <li
              key={step.title}
              data-testid={`connect-step-${index + 1}`}
              className="flex gap-3"
            >
              {/*
                Номер видимый и озвучиваемый: `<ol>` без маркеров (preflight
                снимает list-style), поэтому смысл шага несёт не только цвет.
              */}
              <span className="bg-primary-soft text-primary-soft-foreground flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold">
                {index + 1}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium">{step.title}</p>
                <p className="text-muted-foreground mt-0.5 text-sm leading-relaxed">
                  {step.body}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );

  const accessCard = primary ? (
    <Card data-testid="connect-access">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <QrCode className="h-5 w-5" aria-hidden="true" />
          {t('connect.addressLabel')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* QR обязан оставаться тёмным на белом в любой теме: сканер не читает
            инвертированный код на тонированной карточке. */}
        <div className="mx-auto w-fit rounded-lg bg-white p-3 shadow-sm">
          {/* eslint-disable-next-line @next/next/no-img-element -- QR is a local data URL, next/image optimizer is disabled */}
          <img
            src={qr}
            alt={t('connect.qrAlt', { url: primary.url })}
            data-testid="connect-qr"
            width={240}
            height={240}
            className="h-auto w-[220px] max-w-full sm:w-[240px]"
          />
        </div>

        {/* Ссылка остаётся акцентной, но `text-primary` на `--card` в тёмной
            теме даёт 2.78:1; мягкий primary-foreground читается во всех трёх
            темах. */}
        <div className="text-center">
          <a
            data-testid="connect-url"
            href={primary.url}
            className="text-primary-soft-foreground inline-block min-h-8 max-w-full text-sm font-medium break-all underline underline-offset-2"
          >
            {primary.url}
          </a>
        </div>

        {extras.length > 0 && (
          <div className="space-y-1">
            <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
              {t('connect.otherAddresses')}
            </p>
            <ul className="space-y-1">
              {extras.map((item) => (
                <li key={item.url}>
                  <a
                    data-testid="connect-url-extra"
                    href={item.url}
                    className="text-primary-soft-foreground inline-block min-h-8 max-w-full text-sm break-all underline underline-offset-2"
                  >
                    {item.url}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}

        {hasLinkLocal && (
          <p
            data-testid="connect-link-local-hint"
            className="text-muted-foreground text-xs leading-relaxed"
          >
            {t('connect.linkLocalHint')}
          </p>
        )}

        {/* Node не помечает виртуальные интерфейсы, поэтому адрес может
            оказаться не тем, который видит телефон. */}
        <p className="text-muted-foreground text-xs leading-relaxed">
          {t('connect.addressHint')}
        </p>
      </CardContent>
    </Card>
  ) : (
    <Card data-testid="connect-empty">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <WifiOff className="h-5 w-5" aria-hidden="true" />
          {t('connect.emptyTitle')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-muted-foreground text-sm leading-relaxed">
          {t('connect.emptyBody')}
        </p>
        <a
          data-testid="connect-loopback"
          href={loopbackUrl}
          className="text-primary-soft-foreground inline-block min-h-8 max-w-full text-sm font-medium break-all underline underline-offset-2"
        >
          {loopbackUrl}
        </a>
        <p className="text-muted-foreground text-xs leading-relaxed">
          {t('connect.emptyHint')}
        </p>
      </CardContent>
    </Card>
  );

  return (
    <AppFrame
      variant="document"
      width="reading"
      header={{ authAction: 'auto' }}
    >
      <div
        data-testid="connect-page"
        className="mx-auto w-full max-w-3xl space-y-6"
      >
        <PageHeader
          eyebrow={t('connect.eyebrow')}
          title={t('connect.title')}
          description={t('connect.subtitle', { name: siteName })}
        />

        <Alert variant="warning" data-testid="connect-warning">
          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          <AlertDescription>
            <p className="text-foreground font-medium">
              {t('connect.warningTitle')}
            </p>
            <p className="mt-0.5">{t('connect.warningBody')}</p>
          </AlertDescription>
        </Alert>

        {primary ? (
          <div className="grid gap-4 md:grid-cols-[minmax(0,260px)_minmax(0,1fr)] md:items-start">
            {accessCard}
            {stepsCard}
          </div>
        ) : (
          <div className="space-y-4">
            {accessCard}
            {stepsCard}
          </div>
        )}

        <div className="flex justify-center pt-2">
          <Button asChild variant="outline" size="touch">
            <Link href="/" data-testid="connect-home-link">
              {t('connect.openApp')}
            </Link>
          </Button>
        </div>
      </div>
    </AppFrame>
  );
}
