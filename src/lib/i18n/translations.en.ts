// ─── LANDMARK: TRANSLATIONS_EN ───
// Словарь локали собирается из доменов `translations/<domain>.<locale>.ts`;
// ключи и значения перенесены из прежнего монолита без изменений.
import { enAdmin } from './translations/admin.en';
import { enAuth } from './translations/auth.en';
import { enCommon } from './translations/common.en';
import { enDashboard } from './translations/dashboard.en';
import { enDisplay } from './translations/display.en';
import { enHistory } from './translations/history.en';
import { enIo } from './translations/io.en';
import { enLegal } from './translations/legal.en';
import { enScenesG5 } from './translations/scenes-g5.en';
import { enScenes } from './translations/scenes.en';
import { enSettings } from './translations/settings.en';
import { enShell } from './translations/shell.en';
import { enShowcase } from './translations/showcase.en';
import { enTables } from './translations/tables.en';
import { enTransfer } from './translations/transfer.en';

export const enTranslations = {
  ...enCommon,
  ...enSettings,
  ...enIo,
  ...enDashboard,
  ...enHistory,
  ...enShell,
  ...enShowcase,
  ...enAuth,
  ...enTables,
  ...enScenes,
  ...enScenesG5,
  ...enDisplay,
  ...enAdmin,
  ...enTransfer,
  ...enLegal,
} satisfies Record<string, string>;
