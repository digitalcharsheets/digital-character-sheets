import { NextResponse } from 'next/server';

import { listCatalog } from '@/games/character-system';
import { listGameModules } from '@/games/registry';
import { getInstanceConfig } from '@/lib/config';
import {
  canCreateWithModule,
  DEMO_MAX,
  getModuleStatus,
  isModuleDemo,
  isModuleEnabled,
  isModuleHostTheme,
  readGameCatalog,
} from '@/lib/game-catalog';
import { getRequestActor } from '@/lib/module-access';
import { pickSiteName } from '@/lib/site-name';

/**
 * ─── LANDMARK: GET /api/games ──────────────────────────────────────────────
 * Публичный каталог игр/редакций, отфильтрованный по видимости роли:
 *   • гость и user — только published;
 *   • tester      — published + test;
 *   • admin       — все, включая hidden.
 *
 * Отдельно отдаётся `demo` — список для демо-лендинга: только опубликованные и
 * включённые редакции с флагом «на демо», не больше `DEMO_MAX`, в порядке
 * реестра. Он не зависит от роли: гость и админ видят одинаковое демо.
 *
 * Используется мастером создания (/new) и шапкой сайта (переопределённый
 * заголовок из game-catalog.json). Секретов здесь нет: только ключи i18n.
 */
export async function GET(request: Request) {
  const actor = await getRequestActor(request);
  const catalog = await readGameCatalog();

  const games = [];
  for (const { game, editions } of listCatalog()) {
    const visibleEditions = [];
    for (const gameModule of editions) {
      if (!(await canCreateWithModule(actor.role, gameModule.id, catalog))) {
        continue;
      }
      visibleEditions.push({
        id: gameModule.id,
        nameKey: gameModule.nameKey,
        descriptionKey: gameModule.descriptionKey,
        status: await getModuleStatus(gameModule.id, catalog),
        enabled: await isModuleEnabled(gameModule.id, catalog),
        useHostTheme: await isModuleHostTheme(gameModule.id, catalog),
      });
    }
    if (visibleEditions.length > 0) {
      games.push({
        id: game.id,
        nameKey: game.nameKey,
        descriptionKey: game.descriptionKey,
        editions: visibleEditions,
      });
    }
  }

  // Демо-лендинг: роль не участвует, иначе админ видел бы на демо больше.
  const demoEditions = [];
  for (const gameModule of listGameModules()) {
    if (!(await isModuleEnabled(gameModule.id, catalog))) continue;
    if ((await getModuleStatus(gameModule.id, catalog)) !== 'published') {
      continue;
    }
    if (!(await isModuleDemo(gameModule.id, catalog))) continue;
    demoEditions.push({
      id: gameModule.id,
      nameKey: gameModule.nameKey,
      descriptionKey: gameModule.descriptionKey,
      useHostTheme: await isModuleHostTheme(gameModule.id, catalog),
    });
    if (demoEditions.length >= DEMO_MAX) break;
  }

  // Отключённые плагины нужны странице листа для read-only режима.
  const disabled = [];
  for (const gameModule of listGameModules()) {
    if (!(await isModuleEnabled(gameModule.id, catalog))) {
      disabled.push(gameModule.id);
    }
  }

  return NextResponse.json({
    success: true,
    role: actor.role,
    // siteTitle — сырое переопределение для админки, siteName — готовое имя
    // для шапки: админка, затем instance.publicName, затем продукт.
    siteTitle: catalog.siteTitle ?? null,
    siteName: pickSiteName(
      catalog.siteTitle,
      getInstanceConfig().instance.publicName,
    ),
    games,
    demo: demoEditions,
    disabled,
  });
}
