// ─── LANDMARK: TRANSLATIONS_RU ───
// Словарь локали собирается из доменов `translations/<domain>.<locale>.ts`;
// ключи и значения перенесены из прежнего монолита без изменений.
import { ruAdmin } from './translations/admin.ru';
import { ruAuth } from './translations/auth.ru';
import { ruCommon } from './translations/common.ru';
import { ruDashboard } from './translations/dashboard.ru';
import { ruDisplay } from './translations/display.ru';
import { ruHistory } from './translations/history.ru';
import { ruIo } from './translations/io.ru';
import { ruLegal } from './translations/legal.ru';
import { ruScenesG5 } from './translations/scenes-g5.ru';
import { ruScenes } from './translations/scenes.ru';
import { ruSettings } from './translations/settings.ru';
import { ruShell } from './translations/shell.ru';
import { ruShowcase } from './translations/showcase.ru';
import { ruTables } from './translations/tables.ru';
import { ruTransfer } from './translations/transfer.ru';

export const ruTranslations = {
  ...ruCommon,
  ...ruSettings,
  ...ruIo,
  ...ruDashboard,
  ...ruHistory,
  ...ruShell,
  ...ruShowcase,
  ...ruAuth,
  ...ruTables,
  ...ruScenes,
  ...ruScenesG5,
  ...ruDisplay,
  ...ruAdmin,
  ...ruTransfer,
  ...ruLegal,
} satisfies Record<string, string>;
