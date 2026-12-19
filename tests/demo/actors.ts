import fs from 'node:fs';
import path from 'node:path';

import type { Browser, BrowserContext, Page } from '@playwright/test';

import { LANGUAGE_COOKIE } from '@/lib/language';

import {
  demoArtifactsDir,
  readDemoState,
  updateDemoState,
  type DemoAccount,
  type DemoClip,
  type DemoMark,
  type DemoRole,
  type DemoVideo,
} from './state';

/**
 * ─── LANDMARK: DEMO ROLES ─────────────────────────────────────────────────
 * Контекст одной роли демо-ролика. Сессия кладётся в cookie через обычный
 * `/api/auth`, тема и язык — до первой отрисовки, поэтому в кадре не бывает
 * мигания чужой темы. Запись видео включается только здесь: визуальный конфиг
 * остаётся без видеозаписи.
 *
 * Время создания контекста и страницы пишется в состояние: по нему сборка
 * находит начало записи и не тащит в ролик пустой старт Chromium.
 */

const DEFAULT_VIEWPORT = { width: 1920, height: 1080 } as const;

export interface OpenRoleOptions {
  clipId: string;
  role: DemoRole;
  account?: DemoAccount;
  theme: 'light' | 'dark';
  cursor?: boolean;
  viewport?: { width: number; height: number };
}

export interface RoleClip {
  role: DemoRole;
  context: BrowserContext;
  page: Page;
  contextStartedAt: number;
  pageStartedAt: number;
  marks: DemoMark[];
  mark(label: string): void;
  finish(): Promise<DemoVideo>;
}

export async function openRoleContext(
  browser: Browser,
  options: OpenRoleOptions,
): Promise<RoleClip> {
  const state = readDemoState();
  const dir = path.join(
    demoArtifactsDir(),
    'raw',
    options.clipId,
    options.role,
  );
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  const contextStartedAt = Date.now();
  const context = await browser.newContext({
    baseURL: state.baseURL,
    viewport: options.viewport ?? DEFAULT_VIEWPORT,
    deviceScaleFactor: 1,
    locale: 'en-US',
    timezoneId: 'UTC',
    colorScheme: options.theme,
    recordVideo: {
      dir,
      size: options.viewport ?? DEFAULT_VIEWPORT,
    },
  });

  await context.addInitScript(
    ({ theme, user }) => {
      try {
        localStorage.setItem('theme', theme);
        localStorage.setItem('language', 'en');
        // Сессия проверяется сервером по cookie, но UI держит снимок профиля
        // в localStorage: без него первый рендер считает пользователя гостем.
        if (user) {
          localStorage.setItem('digital_charsheets_user', JSON.stringify(user));
        }
      } catch {
        /* localStorage может быть недоступен до навигации — не критично */
      }
    },
    { theme: options.theme, user: options.account?.user ?? null },
  );

  if (options.cursor) {
    await context.addInitScript(installDemoCursor);
  }

  if (options.account) {
    const login = await context.request.post(`${state.baseURL}/api/auth`, {
      data: {
        username: options.account.username,
        password: options.account.password,
      },
    });
    if (!login.ok()) {
      await context.close();
      throw new Error(
        `Не удалось войти демо-аккаунтом ${options.account.username}: HTTP ${login.status()}`,
      );
    }
  }

  // Вход мог выставить язык профиля; сценарий всегда английский.
  await context.addCookies([
    { name: LANGUAGE_COOKIE, value: 'en', url: state.baseURL },
  ]);

  const pageStartedAt = Date.now();
  const page = await context.newPage();
  const marks: DemoMark[] = [];

  return {
    role: options.role,
    context,
    page,
    contextStartedAt,
    pageStartedAt,
    marks,
    mark(label) {
      marks.push({ label, at: Date.now() });
    },
    async finish() {
      const closedAt = Date.now();
      const video = page.video();
      await context.close();
      const videoPath = video ? await video.path() : '';
      if (!videoPath) {
        throw new Error(
          `Не записано видео для ${options.clipId}/${options.role}`,
        );
      }
      return {
        role: options.role,
        path: videoPath,
        contextStartedAt,
        pageStartedAt,
        closedAt,
        marks: [...marks],
      };
    },
  };
}

export function saveClipVideo(
  clipId: string,
  title: string,
  video: DemoVideo,
): void {
  updateDemoState((state) => {
    const existing = state.clips?.[clipId];
    const clip: DemoClip = existing ?? { id: clipId, title, videos: [] };
    clip.title = title;
    clip.videos = clip.videos.filter((item) => item.role !== video.role);
    clip.videos.push(video);
    state.clips = { ...(state.clips ?? {}), [clipId]: clip };
  });
}

/** Открыть страницу приложения и дождаться готовности отрисовки. */
export async function openApp(page: Page, pathname: string): Promise<void> {
  await page.goto(pathname, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle');
  await page
    .locator('.animate-spin')
    .first()
    .waitFor({ state: 'detached', timeout: 10_000 })
    .catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(200);
}

export async function pause(page: Page, ms = 400): Promise<void> {
  await page.waitForTimeout(ms);
}

/** Нижняя плашка с ролью и подписью сцены. Не элемент интерфейса приложения. */
export async function showCaption(
  page: Page,
  options: { role: string; text: string },
): Promise<void> {
  await page.evaluate(({ role, text }) => {
    const STYLE_ID = 'dcs-demo-caption-style';
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = `
        #dcs-demo-caption {
          position: fixed;
          left: 28px;
          bottom: 28px;
          z-index: 2147483646;
          pointer-events: none;
          font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
        }
        #dcs-demo-caption .bar {
          display: flex;
          align-items: center;
          gap: 12px;
          max-width: 1280px;
          padding: 12px 16px;
          border: 1px solid rgba(255, 255, 255, 0.16);
          border-radius: 14px;
          background: rgba(12, 14, 22, 0.84);
          color: #fff;
          box-shadow: 0 14px 38px rgba(0, 0, 0, 0.38);
        }
        #dcs-demo-caption .role {
          flex: 0 0 auto;
          color: #a9c2ff;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.14em;
          text-transform: uppercase;
        }
        #dcs-demo-caption .text {
          min-width: 0;
          font-size: 18px;
          line-height: 1.3;
        }
      `;
      document.head.appendChild(style);
    }

    let root = document.getElementById('dcs-demo-caption');
    if (!root) {
      root = document.createElement('div');
      root.id = 'dcs-demo-caption';
      root.setAttribute('aria-hidden', 'true');
      const bar = document.createElement('div');
      bar.className = 'bar';
      const roleEl = document.createElement('span');
      roleEl.className = 'role';
      const textEl = document.createElement('span');
      textEl.className = 'text';
      bar.append(roleEl, textEl);
      root.appendChild(bar);
      document.body.appendChild(root);
    }

    const roleEl = root.querySelector<HTMLElement>('.role');
    const textEl = root.querySelector<HTMLElement>('.text');
    if (roleEl) roleEl.textContent = role;
    if (textEl) textEl.textContent = text;
  }, options);
}

/**
 * Псевдокурсор и ripple. В headless-видео системный курсор не рисуется,
 * поэтому «оператор» должен быть частью страницы. Скрипт живёт через
 * `addInitScript` и переживает полные перезагрузки, в отличие от плашки
 * подписи, которую тест обновляет после навигации.
 */
export function installDemoCursor(): void {
  const install = (): void => {
    if (document.getElementById('dcs-demo-cursor')) return;

    const style = document.createElement('style');
    style.id = 'dcs-demo-cursor-style';
    style.textContent = `
      #dcs-demo-cursor {
        position: fixed;
        top: 0;
        left: 0;
        z-index: 2147483647;
        width: 26px;
        height: 26px;
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.12s ease;
        will-change: transform;
      }
      #dcs-demo-cursor.visible {
        opacity: 1;
      }
      #dcs-demo-cursor svg {
        display: block;
        filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.5));
      }
      .dcs-demo-ripple {
        position: fixed;
        z-index: 2147483646;
        width: 18px;
        height: 18px;
        border: 2px solid rgba(137, 176, 255, 0.95);
        border-radius: 999px;
        background: rgba(137, 176, 255, 0.14);
        pointer-events: none;
        transform: translate(-50%, -50%) scale(0.35);
        opacity: 0.95;
        transition: transform 0.42s ease-out, opacity 0.42s ease-out;
      }
    `;
    document.head.appendChild(style);

    const cursor = document.createElement('div');
    cursor.id = 'dcs-demo-cursor';
    cursor.innerHTML =
      '<svg width="26" height="26" viewBox="0 0 26 26" fill="none"><path d="M3 2.5L21.4 12.1L12.1 14.2L7.2 22.7L3 2.5Z" fill="#fff" stroke="#111827" stroke-width="1.5" stroke-linejoin="round"/></svg>';
    document.body.appendChild(cursor);

    document.addEventListener(
      'mousemove',
      (event: MouseEvent) => {
        cursor.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0)`;
        cursor.classList.add('visible');
      },
      true,
    );

    document.addEventListener(
      'mousedown',
      (event: MouseEvent) => {
        const ripple = document.createElement('div');
        ripple.className = 'dcs-demo-ripple';
        ripple.style.left = `${event.clientX}px`;
        ripple.style.top = `${event.clientY}px`;
        document.body.appendChild(ripple);
        requestAnimationFrame(() => {
          ripple.style.transform = 'translate(-50%, -50%) scale(2.1)';
          ripple.style.opacity = '0';
        });
        window.setTimeout(() => ripple.remove(), 500);
      },
      true,
    );
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', install, { once: true });
  } else {
    install();
  }
}
