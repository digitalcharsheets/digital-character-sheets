#!/usr/bin/env node
/**
 * ============================================================================
 *  scripts/data-upgrade.mjs — офлайн-перевод data-dir 0.48 на baseline
 * ============================================================================
 *
 *  Операторский инструмент перехода на baseline: приводит профили, листы,
 *  сцены и столы, записанные 0.48–0.54, к целевым версиям:
 *
 *    user.json      8 → 9   (email → username, удаление legacy-полей,
 *                            plaintext recovery-фраза → scrypt)
 *    листы          3/10/8/4 → 4/11/9/5 (legacy-поля, DH1 rankChoices,
 *                            .bak, rev+1, маркер migration в history)
 *    сцены          1/2/3/4/5/6/7/8/9/10/11 → 12 (v1 — замороженный
 *                            migratePrimitiveV1; v3 `folder` → глава
 *                            `chapterId`, `folder` удаляется; v4 → 11:
 *                            `rev+1`, `updatedAt`, порталы не добавляются;
 *                            v5 → 11: `rev+1`, `updatedAt`, порталы и родитель
 *                            сохраняются, `path`/`groupId` не добавляются;
 *                            v6 → 11: `path` (`points`/`closed`/`width`) →
 *                            один контур C-сегментов (Catmull-Rom 1/6),
 *                            `fillRule: 'evenodd'`, `width` открытой кривой
 *                            сохраняется, остальные примитивы как есть;
 *                            v7 → 11: strict-проверка v7 без `matrix`,
 *                            `matrix` не добавляется; v8 → 11: strict-проверка
 *                            v8 (matrix/мир), добавляется `texture: 'off'`;
 *                            v9 → 11: тождественно (`texture`, `matrix`,
 *                            группы примитивов; `token.groupId` запрещён);
 *                            v10 → 11: тождественно (`texture`, `matrix`,
 *                            группы примитивов и токенов; `width` у
 *                            rect/ellipse/polygon/замкнутой arc запрещён);
 *                            v11 — no-op с валидацией v11: `texture`
 *                            off|soft|strong, `matrix`, мировые границы
 *                            холста, однородные группы примитивов/токенов и
 *                            `width` 0.1…2 у всех фигур); v11 → 12:
 *                            замкнутым стенам явный `wallMode` по
 *                            эвристике; v12 — no-op с валидацией v12)
 *    party.json     1/2/3/4 → 5 (v1: удалить initiative и очистить
 *                            не-производные invite/display по re-деривации;
 *                            главы строятся из папок сцен, `locations: []`;
 *                            v3: локации получают холст `cols/rows` по bbox
 *                            размещённых сцен (`max(48,bbox)`×`max(32,bbox)`,
 *                            пустая — 48×32); rev+1; v4 — no-op)
 *    docs/invites/shares v1 — только проверка, не переписываются.
 *
 *  Стол и его сцены планируются вместе: главы из `folder` получают
 *  детерминированные id (`ch_` + SHA-256(partyId + "\\0" + folder)), а
 *  `party.json` пишется раньше сцен. Поэтому повтор после сбоя видит party v5
 *  и добирает сцены по именам глав, не создавая дублей. Более новые версии
 *  (сцена > 12, стол > 5) не трогаются. Сцены v5/v6/v7/v8/v9/v10/v11/v12 с
 *  порталами проверяются кросс-файлово: цель существует, не сама сцена и
 *  лежит в той же локации.
 *
 *  Скрипт автономный: только `node:*`, без зависимостей проекта. По
 *  умолчанию работает как dry-run; запись — только с `--apply`, и перед
 *  ней обязателен полный tar-бэкап data-dir вне data-dir. Режим `--auto`
 *  вызывают точки запуска (predev, start.mjs, start.js архива): он сам
 *  применяет изменения, когда они есть, и молчит на актуальных данных.
 *  `DCS_AUTO_UPGRADE=0` отключает этот режим.
 *
 *  Коды возврата:
 *    0 — успех / изменений нет; `--auto` применил изменения или пропустил
 *        актуальные данные/отсутствующий data-dir;
 *    2 — dry-run нашёл изменения (запись не выполнялась);
 *    1 — ошибка или отказ (живой .instance.lock, старые/неизвестные
 *        версии, сбой бэкапа/записи, неклассифицируемые invite/display
 *        без ключа, ошибки чтения).
 *
 *  Секреты (.session-secret, .initial-admin.txt, пароли/фразы, содержимое
 *  файлов) не печатаются и не попадают в отчёт. `.session-secret` читается
 *  только для re-деривации invite/display и никогда не изменяется.
 *
 *  Связано: docs/data-storage.md, docs/decisions.md, scripts/dcs-backup.sh.
 * ============================================================================
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

// ── контракт версий ─────────────────────────────────────────────────────────

const PROFILE_INPUT_VERSION = 8;
const PROFILE_TARGET_VERSION = 9;

/**
 * Сцена v3 — вход 0.51; v4 — вход 0.52 (главы/локации вместо `folder`);
 * v5 — вход с порталами (`portals?`, только у сцены в локации); v6 — вход с
 * `path` (`points`/`closed`/`width`) и `groupId`; v7 — вход с `arc` и
 * `path`-контурами L/C/A и `fillRule: 'evenodd'`; v8 — аффинная `matrix?` на
 * фигурах и метках; v9 — фактура сцены `texture` (`off`/`soft`/`strong`);
 * v10 — плоские однородные группы `groupId` у примитивов и токенов (без
 * смешения); v11 — `width` 0.1…2 у rect/ellipse/polygon/замкнутой arc
 * (раньше он был только у polyline, открытой arc и path); v12 — режим
 * замкнутой стены `wallMode: 'line' | 'area'` (цель). Шаг 6→7
 * конвертирует только `path`; шаг 5→6 новых полей не добавляет и лишь
 * поднимает версию; шаг 7→8 добавляет только версию (`matrix` не
 * появляется); шаг 8→9 добавляет `texture: 'off'` (старые данные фактуры не
 * знали); шаг 9→10 тождественный (`v: 10`, поля как есть; у v9
 * `token.groupId` не существовало); шаг 10→11 тождественный (`v: 11`;
 * `width` у новых фигур в v10 не существовал); шаг 11→12 добавляет `wallMode`
 * замкнутым стенам по эвристике v11-формы. У v8–v11 с `matrix`
 * проверяется ещё и мировой AABB образа в холсте (у метки — якорь), допуск
 * 1e-4. У v9–v11 `texture` обязательна и проверяется по enum; у v8 поля
 * `texture` нет — запись с ним отвергается, а не теряет выбор молча. У v10
 * один `groupId` не может быть одновременно у примитивов и у токенов; у v11
 * то же плюс `width` 0.1…2 у всех фигур.
 */
const SCENE_V3_VERSION = 3;
const SCENE_V4_VERSION = 4;
const SCENE_V5_VERSION = 5;
const SCENE_V6_VERSION = 6;
const SCENE_V7_VERSION = 7;
const SCENE_V8_VERSION = 8;
const SCENE_V9_VERSION = 9;
const SCENE_V10_VERSION = 10;
const SCENE_V11_VERSION = 11;
const SCENE_V12_VERSION = 12;
const SCENE_TARGET_VERSION = SCENE_V12_VERSION;
/** Фактура, которую получают сцены при миграции: старые данные её не знали. */
const SCENE_MIGRATED_TEXTURE = 'off';
const SCENE_TEXTURES = new Set(['off', 'soft', 'strong']);

/** Вход стола: v1 — 0.48, v2 — 0.51, v3 — 0.52, v4 — 0.57; v5 — цель с видимостью локаций. */
const PARTY_INPUT_VERSIONS = [1, 2, 3, 4];
const PARTY_V3_VERSION = 3;
const PARTY_V4_VERSION = 4;
const PARTY_V5_VERSION = 5;
const PARTY_TARGET_VERSION = PARTY_V5_VERSION;

/** Холст локации: пределы 8…480 и легаси-дефолт 48×32 (как в рантайме). */
const LOCATION_CANVAS_MIN = 8;
const LOCATION_CANVAS_MAX = 480;
const LOCATION_CANVAS_DEFAULT = { cols: 48, rows: 32 };

const DOCS_FILE_VERSION = 1;
const INVITES_FILE_VERSION = 1;
const SHARES_FILE_VERSION = 1;
const HISTORY_FORMAT_VERSION = 1;

/** Целевые версии листов baseline и входные версии 0.48 (целевая − 1). */
const SHEET_VERSIONS = {
  dnd5e: { input: 3, target: 4 },
  dh1: { input: 10, target: 11 },
  dh2: { input: 8, target: 9 },
  sandbox: { input: 4, target: 5 },
};

/** Legacy-поля листа верхнего уровня, удаляемые при переводе на baseline. */
const SHEET_LEGACY_FIELDS = [
  'gameSystem',
  'edition',
  'migratedFrom',
  'migratedAt',
  'migratedFromUid',
  'originalFirebaseId',
  'Document ID',
  '_key',
];

/** DH1-поля путей: переносятся в rankChoices и удаляются. */
const DH1_LEGACY_PATH_FIELDS = ['advancedPath', 'alternatePath'];

/** Legacy-поля профиля: провенанс и старый email-логин. */
const PROFILE_LEGACY_FIELDS = [
  'email',
  'originalFirebaseId',
  'migratedFromUid',
  'migratedFromAt',
  'migratedFromEmail',
];

const INSTANCE_LOCK_FILE = '.instance.lock';
const SESSION_SECRET_FILE = '.session-secret';

/** Служебные имена, которые не читаются и не изменяются нигде в дереве. */
const SKIP_FILE_NAMES = new Set([
  'sessions.json',
  'email-tokens.json',
  'tokens.json',
  'consents.jsonl',
  '.initial-admin.txt',
  '.session-secret',
  '.totp-key',
  '.instance.lock',
  'meta.json',
]);
const SKIP_DIR_NAMES = new Set([
  '.quarantine',
  'mail',
  'security',
  'index',
  'settings',
  '.state',
  '.lock',
]);

const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;
const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const NO_KEY_MESSAGE =
  'неклассифицируемые invite/display: нет ключа — укажите --invite-key <base64 32 байта> ' +
  'или DCS_INVITE_KEY, либо положите .session-secret в data-dir (read-only)';

// ── замороженная таблица DH1: legacy-путь → выбор развилки ──────────────────
//
// Снята с графа рангов 0.48 (rank-graph.generated.ts) по правилам
// rankChoicesFromLegacy: entry — самый ранний узел ветки данного вида с таким
// pathName; fork — первый узел графа, у которого entry в `next`. В скрипте
// таблица заморожена: после baseline граф в рантайме живёт без legacy-полей.
// Формат: career → { advanced: { name: [forkId, nodeId] }, alternate: {...} }.

const DH1_LEGACY_RANK_CHOICES = {
  Adept: {
    advanced: {
      Comptroller: [
        'dh1/core/rank/adept-scholar',
        'dh1/core/rank/adept-comptroller',
      ],
      Lexographer: [
        'dh1/core/rank/adept-scholar',
        'dh1/core/rank/adept-lexographer',
      ],
    },
    alternate: {
      Chirurgeon: [
        'dh1/core/rank/adept-scribe',
        'dh1/core/rank/adept-chirurgeon',
      ],
      'Bonded Emissary': [
        'dh1/core/rank/adept-scribe',
        'dh1/ih/rank/alt-bonded-emissary/adept-scribe',
      ],
      'Calixian Xeno-Arcanist': [
        'dh1/core/rank/adept-scribe',
        'dh1/ih/rank/alt-calixian-xeno-arcanist/adept-scribe',
      ],
      'Legate Investigator': [
        'dh1/core/rank/adept-scribe',
        'dh1/ih/rank/alt-legate-investigator/adept-scribe',
      ],
      'Tyrantine Shadow Agent': [
        'dh1/core/rank/adept-inditor',
        'dh1/ih/rank/alt-tyrantine-shadow-agent/adept-inditor',
      ],
    },
  },
  'Adepta Sororitas': {
    advanced: {
      Diologous: [
        'dh1/core/rank/sororitas-constantia',
        'dh1/core/rank/sororitas-diologous',
      ],
      Hospitaller: [
        'dh1/core/rank/sororitas-constantia',
        'dh1/core/rank/sororitas-hospitaller',
      ],
      Militant: [
        'dh1/core/rank/sororitas-constantia',
        'dh1/core/rank/sororitas-militant',
      ],
    },
    alternate: {
      'Sister Oblatia': [
        'dh1/core/rank/sororitas-diologous',
        'dh1/ih/rank/alt-sister-oblatia/sororitas-diologous',
      ],
    },
  },
  Arbitrator: {
    advanced: {
      Intelligencer: [
        'dh1/core/rank/arbitrator-arbitrator',
        'dh1/core/rank/arbitrator-intelligencer',
      ],
      Proctor: [
        'dh1/core/rank/arbitrator-arbitrator',
        'dh1/core/rank/arbitrator-proctor',
      ],
    },
    alternate: {
      'Warden/Divisio Immoralis': [
        'dh1/core/rank/arbitrator-trooper',
        'dh1/ih/rank/alt-warden-divisio-immoralis/arbitrator-trooper',
      ],
      'Legate Investigator': [
        'dh1/core/rank/arbitrator-regulator',
        'dh1/ih/rank/alt-legate-investigator/arbitrator-regulator',
      ],
      'Malfian Bloodsworn': [
        'dh1/core/rank/arbitrator-investigator',
        'dh1/ih/rank/alt-malfian-bloodsworn/arbitrator-investigator',
      ],
      'Tyrantine Shadow Agent': [
        'dh1/core/rank/arbitrator-investigator',
        'dh1/ih/rank/alt-tyrantine-shadow-agent/arbitrator-investigator',
      ],
    },
  },
  Assassin: {
    advanced: {
      'Death Adept': [
        'dh1/core/rank/assassin-assassin',
        'dh1/core/rank/assassin-death-adept',
      ],
      Freeblade: [
        'dh1/core/rank/assassin-assassin',
        'dh1/core/rank/assassin-freeblade',
      ],
    },
    alternate: {
      'Metallican Gunslinger': [
        'dh1/core/rank/assassin-sell-steel',
        'dh1/ih/rank/alt-metallican-gunslinger/assassin-sell-steel',
      ],
      'Malfian Bloodsworn': [
        'dh1/core/rank/assassin-secluse',
        'dh1/ih/rank/alt-malfian-bloodsworn/assassin-secluse',
      ],
      'Tyrantine Shadow Agent': [
        'dh1/core/rank/assassin-secluse',
        'dh1/ih/rank/alt-tyrantine-shadow-agent/assassin-secluse',
      ],
      'Moritat Reaper': [
        'dh1/core/rank/assassin-assassin',
        'dh1/ih/rank/alt-moritat-reaper/assassin-assassin',
      ],
    },
  },
  Cleric: {
    advanced: {
      Confessor: [
        'dh1/core/rank/cleric-cleric',
        'dh1/core/rank/cleric-confessor',
      ],
      Exorcist: [
        'dh1/core/rank/cleric-cleric',
        'dh1/core/rank/cleric-exorcist',
      ],
    },
    alternate: {
      'Black Priest of Maccabeus': [
        'dh1/core/rank/cleric-priest',
        'dh1/ih/rank/alt-black-priest-of-maccabeus/cleric-priest',
      ],
      'Legate Investigator': [
        'dh1/core/rank/cleric-priest',
        'dh1/ih/rank/alt-legate-investigator/cleric-priest',
      ],
      'Tyrantine Shadow Agent': [
        'dh1/core/rank/cleric-preacher',
        'dh1/ih/rank/alt-tyrantine-shadow-agent/cleric-preacher',
      ],
    },
  },
  Guardsman: {
    advanced: {
      'Assault Veteran': [
        'dh1/core/rank/guardsman-veteran',
        'dh1/core/rank/guardsman-assault-veteran',
      ],
      Lieutenant: [
        'dh1/core/rank/guardsman-veteran',
        'dh1/core/rank/guardsman-lieutenant',
      ],
      Scout: [
        'dh1/core/rank/guardsman-veteran',
        'dh1/core/rank/guardsman-scout',
      ],
    },
    alternate: {
      'Chaliced Commissariat': [
        'dh1/core/rank/guardsman-guard',
        'dh1/ih/rank/alt-chaliced-commissariat/guardsman-guard',
      ],
      'Feral Warrior': [
        'dh1/core/rank/guardsman-guard',
        'dh1/ih/rank/alt-feral-warrior/guardsman-guard',
      ],
      'Legate Investigator': [
        'dh1/core/rank/guardsman-armsman',
        'dh1/ih/rank/alt-legate-investigator/guardsman-armsman',
      ],
      'Malfian Bloodsworn': [
        'dh1/core/rank/guardsman-sergeant',
        'dh1/ih/rank/alt-malfian-bloodsworn/guardsman-sergeant',
      ],
      'Tyrantine Shadow Agent': [
        'dh1/core/rank/guardsman-sergeant',
        'dh1/ih/rank/alt-tyrantine-shadow-agent/guardsman-sergeant',
      ],
    },
  },
  'Imperial Psyker': {
    advanced: {
      'Savant Militant': [
        'dh1/core/rank/imperial-psyker-aspirant',
        'dh1/core/rank/imperial-psyker-savant-militant',
      ],
      'Scholar Materium': [
        'dh1/core/rank/imperial-psyker-aspirant',
        'dh1/core/rank/imperial-psyker-scholar-materium',
      ],
    },
    alternate: {
      'Legate Investigator': [
        'dh1/core/rank/imperial-psyker-aspirant',
        'dh1/ih/rank/alt-legate-investigator/imperial-psyker-aspirant',
      ],
      'Templar Calix': [
        'dh1/core/rank/imperial-psyker-aspirant',
        'dh1/ih/rank/alt-templar-calix/imperial-psyker-aspirant',
      ],
      'Tyrantine Shadow Agent': [
        'dh1/core/rank/imperial-psyker-savant-militant',
        'dh1/ih/rank/alt-tyrantine-shadow-agent/imperial-psyker-savant-militant',
      ],
    },
  },
  Scum: {
    advanced: {
      Cutter: ['dh1/core/rank/scum-rogue', 'dh1/core/rank/scum-cutter'],
      Fixer: ['dh1/core/rank/scum-rogue', 'dh1/core/rank/scum-fixer'],
    },
    alternate: {
      'Metallican Gunslinger': [
        'dh1/core/rank/scum-dreg',
        'dh1/ih/rank/alt-metallican-gunslinger/scum-dreg',
      ],
      Reclaimator: [
        'dh1/core/rank/scum-dreg',
        'dh1/ih/rank/alt-reclaimator/scum-dreg',
      ],
      'Malfian Bloodsworn': [
        'dh1/core/rank/scum-renegade',
        'dh1/ih/rank/alt-malfian-bloodsworn/scum-renegade',
      ],
      'Tyrantine Shadow Agent': [
        'dh1/core/rank/scum-renegade',
        'dh1/ih/rank/alt-tyrantine-shadow-agent/scum-renegade',
      ],
    },
  },
  'Tech-Priest': {
    advanced: {
      Heretek: [
        'dh1/core/rank/tech-priest-tech-priest',
        'dh1/core/rank/tech-priest-mech-deacon',
      ],
      'Tech-Priest': [
        'dh1/core/rank/tech-priest-tech-priest',
        'dh1/core/rank/tech-priest-technomancer',
      ],
    },
    alternate: {
      'Bonded Emissary': [
        'dh1/core/rank/tech-priest-electro-priest',
        'dh1/ih/rank/alt-bonded-emissary/tech-priest-electro-priest',
      ],
      'Mechanicus Sectutor': [
        'dh1/core/rank/tech-priest-electro-priest',
        'dh1/ih/rank/alt-mechanicus-sectutor/tech-priest-electro-priest',
      ],
    },
  },
};

// ── ошибки и CLI ────────────────────────────────────────────────────────────

class CliError extends Error {}
class UpgradeError extends Error {}

function usage() {
  return `data:upgrade — офлайн-перевод данных Digital Character Sheets (0.48–0.54 → baseline: сцены v12, столы v5)

Использование:
  node ops/data-upgrade.mjs [флаги]      # в распакованном архиве
  node scripts/data-upgrade.mjs [флаги]  # в репозитории (npm run data:upgrade)
  npm run data:upgrade -- [флаги]        # в репозитории

По умолчанию — DRY-RUN: только чтение, проверка и отчёт. Запись выполняется
только с --apply; перед ней создаётся полный tar-бэкап data-dir вне data-dir.
Режим --auto вызывают точки запуска: он применяет изменения, если они есть,
и ничего не пишет на актуальных данных. DCS_AUTO_UPGRADE=0 отключает его.

Флаги:
  --dry-run            только проверить и показать отчёт (по умолчанию)
  --apply              выполнить преобразования (бэкап → атомарная запись)
  --auto               проверить и при необходимости применить --apply
                       (точки запуска; DCS_AUTO_UPGRADE=0 отключает)
  --data-dir DIR       каталог данных (по умолчанию DCS_DATA_DIR или ./data)
  --invite-key VALUE   ключ invite/display: base64 32 байта (иначе
                       DCS_INVITE_KEY, DCS_SESSION_SECRET или <data-dir>/.session-secret)
  --backup-dir DIR     каталог для tar-бэкапа (по умолчанию DCS_BACKUP_DIR
                       или каталог рядом с data-dir)
  --json               машинный отчёт в JSON (stdout)
  -h, --help           эта справка

Переменные окружения: DCS_DATA_DIR, DCS_INVITE_KEY, DCS_SESSION_SECRET,
DCS_BACKUP_DIR, DCS_AUTO_UPGRADE=0.

Что делается:
  • профиль 8 → 9: email → username (если логина нет), удаление email/
    originalFirebaseId/migratedFrom*, plaintext recovery-фраза → scrypt;
    passwordHash и scrypt-фразы не трогаются; updatedAt;
  • листы 3/10/8/4 → 4/11/9/5: удаление legacy-полей, DH1 advancedPath/
    alternatePath → rankChoices, rev+1, .bak, маркер migration в history;
  • сцены 1/2/3/4/5/6/7/8/9/10/11 → 12: v1 — замороженный migratePrimitiveV1; v3
    folder → глава chapterId (folder удаляется); v4 → 11: rev+1, updatedAt,
    родитель сохраняется, порталы не появляются; v5 → 11: rev+1, updatedAt,
    родитель и порталы сохраняются, path/groupId не добавляются; v6 → 11:
    path (points/closed/width) → один контур C-сегментов (Catmull-Rom 1/6),
    fillRule evenodd, width открытой кривой сохраняется, остальные примитивы
    без изменений; v7 → 11: strict-проверка v7 (arc, path-контуры, groupId;
    matrix и texture запрещены), rev+1, updatedAt, matrix не добавляется;
    v8 → 11: strict-проверка v8 (arc, path-контуры, groupId, matrix и мировые
    границы холста; texture запрещена), rev+1, updatedAt, texture: 'off',
    matrix сохраняется как есть; v9 → 11: тождественно (texture
    off|soft|strong, matrix, группы примитивов; token.groupId запрещён),
    rev+1, updatedAt; v10 → 11: тождественно (texture, matrix, группы
    примитивов и токенов; width у rect/ellipse/polygon/замкнутой arc
    запрещён), rev+1, updatedAt; v11 → 12: замкнутым стенам wallMode по
    эвристике v11-формы; v12 — no-op (texture, arc, path-контуры, width
    0.1…2 у всех фигур, groupId примитивов и токенов, однородность групп,
    matrix, мировые границы холста и wallMode проверяются);
  • столы 1/2/3/4 → 5: v1 — удаление initiative и очистка не-производных
    invite/display; v1/v2 — главы из папок сцен (порядок сцен — sceneOrder,
    затем createdAt/id), locations: []; v3 — локации получают холст
    cols/rows по bbox размещённых сцен (max(48,bbox)×max(32,bbox), пустая —
    48×32; bbox > 480 — fail-closed); rev+1, updatedAt; v4 — no-op; v5 —
    no-op;
  • .trash-тени — те же правила; meta.json не трогается;
  • docs/named invites/shares.json v1 — только проверка, файлы не меняются.
  • порядок записи: party.json раньше сцен; повторный запуск идемпотентен и
    после сбоя добирает сцены по именам уже созданных глав; сцены
    v5/v6/v7/v8/v9/v10/v11/v12 с порталами проверяются кросс-файлово (цель
    существует и в той же локации).

Не трогаются (строки отчёта): *.bak, history/ (кроме маркера), .quarantine/,
mail/, sessions.json, email-tokens.json, tokens.json, security/, index/,
consents.jsonl, settings/, .state/, .initial-admin.txt, .session-secret,
.instance.lock, .lock/, *.meta.json, *.tmp.

Коды возврата:
  0 — успех или изменений нет;
  2 — dry-run нашёл изменения;
  1 — ошибка/отказ (живой .instance.lock, старые/неизвестные версии, сбой
      бэкапа/записи, invite/display без ключа, ошибки чтения).

Порядок: точки запуска сами вызывают --auto (predev, start.mjs, start.js
архива). Вручную: остановите сервер на data-dir → node ops/data-upgrade.mjs
--dry-run (в архиве) или npm run data:upgrade -- --dry-run (в репозитории) →
проверьте отчёт → --apply → перезапустите сервер. DCS_AUTO_UPGRADE=0
отключает автоматический режим.
`;
}

function requireArgValue(argv, index, flag) {
  const value = argv[index + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new CliError(`Флаг ${flag} требует значение (см. --help).`);
  }
  return value;
}

function parseArgs(argv) {
  const options = {
    mode: 'dry-run',
    dataDir: null,
    inviteKey: null,
    backupDir: null,
    json: false,
    help: false,
  };
  let dryRun = false;
  let apply = false;
  let auto = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--apply') {
      apply = true;
    } else if (arg === '--auto') {
      auto = true;
    } else if (arg === '--json') {
      options.json = true;
    } else if (arg === '--data-dir' || arg.startsWith('--data-dir=')) {
      options.dataDir =
        arg === '--data-dir'
          ? requireArgValue(argv, index++, arg)
          : arg.slice('--data-dir='.length);
      if (options.dataDir.trim() === '') {
        throw new CliError('--data-dir не может быть пустым.');
      }
    } else if (arg === '--invite-key' || arg.startsWith('--invite-key=')) {
      options.inviteKey =
        arg === '--invite-key'
          ? requireArgValue(argv, index++, arg)
          : arg.slice('--invite-key='.length);
    } else if (arg === '--backup-dir' || arg.startsWith('--backup-dir=')) {
      options.backupDir =
        arg === '--backup-dir'
          ? requireArgValue(argv, index++, arg)
          : arg.slice('--backup-dir='.length);
      if (options.backupDir.trim() === '') {
        throw new CliError('--backup-dir не может быть пустым.');
      }
    } else {
      throw new CliError(`Неизвестный аргумент: ${arg} (см. --help).`);
    }
  }

  if (apply && dryRun) {
    throw new CliError('Флаги --apply и --dry-run взаимоисключающие.');
  }
  if (auto && (apply || dryRun)) {
    throw new CliError('Флаг --auto нельзя сочетать с --apply или --dry-run.');
  }
  options.mode = auto ? 'auto' : apply ? 'apply' : 'dry-run';
  return options;
}

function defaultDataDir() {
  const fromEnv = process.env.DCS_DATA_DIR;
  if (fromEnv && fromEnv.trim() !== '') return path.resolve(fromEnv.trim());
  return path.join(process.cwd(), 'data');
}

function envBackupDir() {
  const fromEnv = process.env.DCS_BACKUP_DIR;
  return fromEnv && fromEnv.trim() !== '' ? fromEnv.trim() : null;
}

function autoUpgradeDisabled() {
  const raw = process.env.DCS_AUTO_UPGRADE;
  return (
    typeof raw === 'string' &&
    ['0', 'false', 'off', 'no'].includes(raw.trim().toLowerCase())
  );
}

// ── базовые проверки значений ───────────────────────────────────────────────

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonNegativeInt(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isValidDate(value) {
  return (
    typeof value === 'string' &&
    value.trim() !== '' &&
    Number.isFinite(Date.parse(value))
  );
}

function isUid(value) {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)
  );
}

function isSafeId(value) {
  return (
    typeof value === 'string' &&
    /^[A-Za-z0-9_-]{1,64}$/.test(value) &&
    !value.includes('/') &&
    !value.includes('\\')
  );
}

const CROCKFORD_BODY = '[0-9A-HJKMNP-TV-Z]{10}';
const PARTY_ID_RE = new RegExp(`^p_${CROCKFORD_BODY}$`);
const MEMBER_ID_RE = new RegExp(`^m_${CROCKFORD_BODY}$`);
const GRANT_ID_RE = new RegExp(`^g_${CROCKFORD_BODY}$`);
const SCENE_ID_RE = new RegExp(`^sc_${CROCKFORD_BODY}$`);
const SCENE_PRIMITIVE_ID_RE = new RegExp(`^sp_${CROCKFORD_BODY}$`);
const SCENE_TOKEN_ID_RE = new RegExp(`^tk_${CROCKFORD_BODY}$`);
const PORTAL_ID_RE = new RegExp(`^po_${CROCKFORD_BODY}$`);
const GROUP_ID_RE = new RegExp(`^grp_${CROCKFORD_BODY}$`);
const CHAPTER_ID_RE = new RegExp(`^ch_${CROCKFORD_BODY}$`);
const LOCATION_ID_RE = new RegExp(`^loc_${CROCKFORD_BODY}$`);
const HEX64_RE = /^[0-9a-f]{64}$/;

function isPartyId(value) {
  return typeof value === 'string' && PARTY_ID_RE.test(value);
}
function isMemberId(value) {
  return typeof value === 'string' && MEMBER_ID_RE.test(value);
}
function isGrantId(value) {
  return typeof value === 'string' && GRANT_ID_RE.test(value);
}
function isSceneId(value) {
  return typeof value === 'string' && SCENE_ID_RE.test(value);
}
function isScenePrimitiveId(value) {
  return typeof value === 'string' && SCENE_PRIMITIVE_ID_RE.test(value);
}
function isSceneTokenId(value) {
  return typeof value === 'string' && SCENE_TOKEN_ID_RE.test(value);
}
function isPortalId(value) {
  return typeof value === 'string' && PORTAL_ID_RE.test(value);
}
function isGroupId(value) {
  return typeof value === 'string' && GROUP_ID_RE.test(value);
}
function isChapterId(value) {
  return typeof value === 'string' && CHAPTER_ID_RE.test(value);
}
function isLocationId(value) {
  return typeof value === 'string' && LOCATION_ID_RE.test(value);
}
function isLocationCanvasSize(value) {
  return (
    Number.isInteger(value) &&
    value >= LOCATION_CANVAS_MIN &&
    value <= LOCATION_CANVAS_MAX
  );
}
function readRevisionField(record) {
  if (!isRecord(record)) return 0;
  const value = record.rev;
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  const integer = Math.trunc(value);
  return integer > 0 ? integer : 0;
}

function normalizeLogin(value) {
  return String(value ?? '')
    .toLowerCase()
    .trim();
}

function defaultDisplayName(login) {
  return normalizeLogin(login).split('@')[0];
}

function safeText(value, max = 40) {
  if (typeof value !== 'string') return '';
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return cleaned.length > max ? `${cleaned.slice(0, max)}…` : cleaned;
}

// ── ключ invite/display и производные (сверено с invite-crypto/display) ──────

function parseInviteKey(raw, label) {
  const value = String(raw).trim();
  if (value === '') {
    throw new CliError(`${label} пуст: нужен base64 от 32 байт.`);
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw new CliError(
      `${label} должен быть base64 (32 байта); значение не печатается.`,
    );
  }
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32) {
    throw new CliError(`${label} должен быть base64 ровно от 32 байт.`);
  }
  return key;
}

function hmacSha256(key, text) {
  return crypto.createHmac('sha256', key).update(text).digest();
}

function sha256Hex(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

/** `crockfordFromDigest` из storage/entity-ids.ts: байт digest → символ. */
function crockfordFromDigest(digest, length) {
  let body = '';
  for (let index = 0; index < length; index += 1) {
    body += CROCKFORD_ALPHABET[digest[index] % CROCKFORD_ALPHABET.length];
  }
  return body;
}

/**
 * Детерминированный id главы из папки сцены: `ch_` + 10 Crockford-символов
 * SHA-256(`partyId + "\0" + folder`). Хэш, а не случайность, чтобы dry-run,
 * apply и повтор после сбоя давали один и тот же id и не плодили дублей глав.
 */
function chapterIdForFolder(partyId, folder) {
  const digest = crypto
    .createHash('sha256')
    .update(`${partyId}\u0000${folder}`, 'utf8')
    .digest();
  return `ch_${crockfordFromDigest(digest, 10)}`;
}

/** `crockfordFromDigest(...).match(/.{4}/g).join('-')` из display/link.ts. */
function groupDisplayToken(body) {
  return body.match(/.{4}/g).join('-');
}

/** Хэш производного common-кода приглашения (invite-crypto.ts). */
function derivedInviteHash(inviteKey, partyId, createdAt) {
  const digest = hmacSha256(
    inviteKey,
    `party-invite:code:${partyId}:${createdAt}`,
  );
  const code = crockfordFromDigest(digest, 8);
  return hmacSha256(inviteKey, `party-invite:${code}`).toString('hex');
}

/** Хэш производного display-токена (display/link.ts). */
function derivedDisplayHash(displayKey, partyId, createdAt) {
  const digest = hmacSha256(
    displayKey,
    `display:token:${partyId}:${createdAt}`,
  );
  const token = groupDisplayToken(crockfordFromDigest(digest, 16));
  return sha256Hex(token);
}

async function resolveInviteKeys(options) {
  const result = {
    source: 'none',
    inviteKey: null,
    displayKey: null,
  };

  let base = null;
  if (options.inviteKey !== null) {
    base = parseInviteKey(options.inviteKey, '--invite-key');
    result.source = 'cli';
  } else if (process.env.DCS_INVITE_KEY?.trim()) {
    base = parseInviteKey(process.env.DCS_INVITE_KEY, 'DCS_INVITE_KEY');
    result.source = 'env';
  }

  if (base) {
    result.inviteKey = base;
    result.displayKey = hmacSha256(base, 'display:key');
    return result;
  }

  // Секрет сессии: как runtime (DCS_SESSION_SECRET важнее файла), но только
  // чтение — файл не создаётся и не изменяется.
  let sessionSecret = process.env.DCS_SESSION_SECRET?.trim() || '';
  if (sessionSecret) {
    result.source = 'env-session-secret';
  } else {
    try {
      sessionSecret = (
        await fs.readFile(options.sessionSecretPath, 'utf8')
      ).trim();
      if (sessionSecret) result.source = 'session-secret-file';
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        // Недоступный секрет не роняем сразу: ошибка понадобится только если
        // в данных есть invite/display, требующие классификации.
        result.readError = error?.code ?? 'read-error';
      }
    }
  }

  if (!sessionSecret) return result;

  result.inviteKey = hmacSha256(
    Buffer.from(sessionSecret, 'utf8'),
    'party-invite:key',
  );
  result.displayKey = hmacSha256(
    Buffer.from(sessionSecret, 'utf8'),
    'display:key',
  );
  return result;
}

// ── scrypt для plaintext recovery-фразы (формат security/scrypt.ts) ──────────

function normalizePhrase(value) {
  if (typeof value !== 'string') return '';
  return value
    .toLowerCase()
    .normalize('NFC')
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0)
    .join(' ');
}

/**
 * Тот же формат, что `hashSecret(normalizePhrase(phrase))`:
 * `scrypt$32768$8$1$<salt16 base64url>$<key32 base64url>`.
 */
function hashRecoveryPhrase(phrase) {
  const normalized = normalizePhrase(phrase);
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(normalized, salt, 32, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM,
  });
  return [
    'scrypt',
    SCRYPT_N,
    SCRYPT_R,
    SCRYPT_P,
    salt.toString('base64url'),
    derived.toString('base64url'),
  ].join('$');
}

// ── замороженный конвертер сцены v1, проверки v3/v4/v5/v6/v7/v8/v9/v10/v11 ───
//
// Взято из 0.48 (src/lib/scene/validation/index.ts) и заморожено: после
// baseline рантайм читает только v3, а v1 умеет переводить только скрипт.

const SCENE_LIMITS = {
  scenesPerParty: 200,
  chaptersPerParty: 50,
  locationsPerParty: 30,
  scenesPerLocation: 20,
  chapterNameChars: 80,
  locationNameChars: 80,
  primitivesPerScene: 300,
  tokensPerScene: 64,
  pointsPerPrimitive: 64,
  pathSegmentsPerPrimitive: 256,
  pathContoursPerPrimitive: 32,
  minPointsPerPrimitive: 2,
  totalPointsPerScene: 600,
  nameChars: 80,
  labelChars: 80,
  gridMinCols: 4,
  gridMaxCols: 24,
  gridMinRows: 4,
  gridMaxRows: 24,
  cellSizeMin: 1,
  cellSizeMax: 100,
  opacityMin: 0.05,
  opacityMax: 1,
  labelSizeMin: 0.5,
  labelSizeMax: 3,
  dashSpacingMin: 1,
  dashSpacingMax: 10,
  strokeWidthMin: 0.1,
  strokeWidthMax: 2,
  manualVitalsMax: 9999,
  portalsPerScene: 20,
};

const SCENE_SHAPE_ROLES = new Set([
  'floor',
  'wall',
  'door',
  'water',
  'hazard',
  'decor',
]);
const SCENE_GEOMETRY_KINDS = new Set([
  'rect',
  'ellipse',
  'polygon',
  'polyline',
]);
const SCENE_TOKEN_KINDS = new Set(['pc', 'npc', 'enemy']);
const SCENE_UNITS = new Set(['ft', 'm']);
const SCENE_BACKGROUNDS = new Set(['stone-dark', 'paper', 'none']);

function isSnappedCoordinate(value, max) {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= max &&
    Number.isInteger(Math.round(value * 2))
  );
}

function isExtent(value, max) {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0.5 &&
    value <= max &&
    Number.isInteger(Math.round(value * 2))
  );
}

/**
 * Замороженная `migratePrimitiveV1`: floor/water/hazard (и decor) → polygon,
 * wall/door → polyline, label → label. Неизвестный тип v1 не угадывается —
 * ошибка, чтобы не потерять примитив молча.
 */
function migratePrimitiveV1(value) {
  if (!isRecord(value)) {
    throw new UpgradeError('примитив v1 не объект');
  }
  if (value.type === 'label') {
    return {
      id: value.id,
      kind: 'label',
      x: value.x,
      y: value.y,
      text: value.text,
      opacity: 1,
    };
  }
  const role = value.type;
  if (typeof role !== 'string') {
    throw new UpgradeError('примитив v1 без типа');
  }
  if (role === 'wall' || role === 'door') {
    return {
      id: value.id,
      role,
      kind: 'polyline',
      points: value.points,
      opacity: 1,
      ...(value.label === undefined ? {} : { label: value.label }),
    };
  }
  if (
    role === 'floor' ||
    role === 'water' ||
    role === 'hazard' ||
    role === 'decor'
  ) {
    return {
      id: value.id,
      role,
      kind: 'polygon',
      points: value.points,
      opacity: 1,
      ...(value.label === undefined ? {} : { label: value.label }),
    };
  }
  throw new UpgradeError('неизвестный тип примитива v1');
}

// ── матрица v8 ───────────────────────────────────────────────────────────────
//
// Правила §5.8: ровно 6 конечных чисел; после округления до 1e-6 (`-0` → 0)
// |det| >= 1e-6, сингулярные числа 0.01 <= σ2 <= σ1 <= 100, |e|,|f| <= 10000;
// det < 0 (отражение) допустим; identity принимается и при нормализации
// опускается. Мировые границы холста проверяются ниже (`validateSceneWorldBounds`):
// миграция не пересчитывает матрицы и не двигает геометрию, только отказывает
// v8-сцене, чей мировой образ выходит за холст.

const SCENE_MATRIX_LENGTH = 6;
const SCENE_MATRIX_ROUND = 1e6;
const SCENE_MATRIX_DET_MIN = 1e-6;
const SCENE_MATRIX_SIGMA_MIN = 0.01;
const SCENE_MATRIX_SIGMA_MAX = 100;
const SCENE_MATRIX_TRANSLATE_MAX = 10000;
const SCENE_MATRIX_IDENTITY = [1, 0, 0, 1, 0, 0];

function roundSceneMatrixValue(value) {
  const rounded = Math.round(value * SCENE_MATRIX_ROUND) / SCENE_MATRIX_ROUND;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function isIdentitySceneMatrix(matrix) {
  return matrix.every((value, index) => value === SCENE_MATRIX_IDENTITY[index]);
}

function validateSceneMatrix(raw, where) {
  if (!Array.isArray(raw) || raw.length !== SCENE_MATRIX_LENGTH) {
    return `${where}: matrix должен быть массивом из 6 чисел`;
  }
  if (
    !raw.every((value) => typeof value === 'number' && Number.isFinite(value))
  ) {
    return `${where}: matrix должен содержать только конечные числа`;
  }
  const matrix = raw.map(roundSceneMatrixValue);
  if (isIdentitySceneMatrix(matrix)) return null;
  const [a, b, c, d, e, f] = matrix;
  const det = a * d - b * c;
  if (Math.abs(det) < SCENE_MATRIX_DET_MIN) {
    return `${where}: matrix вырождена (|det| < 1e-6)`;
  }
  // σ1² + σ2² = сумма квадратов элементов, σ1·σ2 = |det|: замкнутая формула
  // 2×2 без SVD; σ2 = |det|/σ1 устойчивее вычитания близких величин.
  const sum = a * a + b * b + c * c + d * d;
  const disc = Math.sqrt(Math.max(0, sum * sum - 4 * det * det));
  const sigma1 = Math.sqrt((sum + disc) / 2);
  const sigma2 = Math.abs(det) / sigma1;
  // Проверки — по уже округлённой матрице, ровно как strict-парсер v8:
  // записанное значение обязано перечитываться без расхождений.
  if (sigma2 < SCENE_MATRIX_SIGMA_MIN || sigma1 > SCENE_MATRIX_SIGMA_MAX) {
    return `${where}: matrix вне диапазона масштаба (σ 0.01…100)`;
  }
  if (
    Math.abs(e) > SCENE_MATRIX_TRANSLATE_MAX ||
    Math.abs(f) > SCENE_MATRIX_TRANSLATE_MAX
  ) {
    return `${where}: matrix переносит за предел |e|,|f| <= 10000`;
  }
  return null;
}

// ── мировые границы v8 ───────────────────────────────────────────────────────
//
// Автономная копия формул `world-geometry.ts`/`transform.ts`: скрипт не
// импортирует `src/`, поэтому SVD, образ дуг и AABB повторены здесь. Как и
// strict-парсер, проверяем только примитивы с не-identity `matrix`: мировой
// AABB фигур (у метки — точка якоря) обязан лежать в холсте с допуском 1e-4;
// без `matrix` и у v7 остаются прежние локальные правила. `matrix` уже
// проверена `validateSceneMatrix` (структура, det, σ, перенос).

const SCENE_WORLD_TOLERANCE = 1e-4;
const SCENE_WORLD_FULL_TURN = Math.PI * 2;

function worldApply(matrix, point) {
  const [a, b, c, d, e, f] = matrix;
  return { x: a * point.x + c * point.y + e, y: b * point.x + d * point.y + f };
}

function worldExtendBox(box, x, y) {
  if (!box) return { minX: x, minY: y, maxX: x, maxY: y };
  return {
    minX: Math.min(box.minX, x),
    minY: Math.min(box.minY, y),
    maxX: Math.max(box.maxX, x),
    maxY: Math.max(box.maxY, y),
  };
}

function worldUnionBoxes(left, right) {
  if (!left) return right;
  if (!right) return left;
  return {
    minX: Math.min(left.minX, right.minX),
    minY: Math.min(left.minY, right.minY),
    maxX: Math.max(left.maxX, right.maxX),
    maxY: Math.max(left.maxY, right.maxY),
  };
}

function worldModAngle(angle) {
  const wrapped = angle % SCENE_WORLD_FULL_TURN;
  return wrapped < 0 ? wrapped + SCENE_WORLD_FULL_TURN : wrapped;
}

/** SVD 2×2: `M = U·Σ·Vᵀ`, `U` — поворот, `det V = sign(det M)`. Углы — радианы. */
function worldLinearSvd(m00, m01, m10, m11) {
  const p = m00 * m00 + m10 * m10;
  const q = m01 * m01 + m11 * m11;
  const r = m00 * m01 + m10 * m11;
  const det = m00 * m11 - m01 * m10;
  const disc = Math.sqrt(Math.max(0, (p - q) * (p - q) + 4 * r * r));
  const lambda1 = (p + q + disc) / 2;
  const sigma1 = Math.sqrt(Math.max(0, lambda1));
  if (!(sigma1 > 0) || !Number.isFinite(sigma1)) {
    return { sigma1: 0, sigma2: 0, phi: 0, beta: 0, reflected: false };
  }
  const sigma2 = Math.abs(det) / sigma1;
  let v1x;
  let v1y;
  if (Math.abs(r) <= 1e-12 * (p + q)) {
    if (p >= q) {
      v1x = 1;
      v1y = 0;
    } else {
      v1x = 0;
      v1y = 1;
    }
  } else if (p >= q) {
    const x = lambda1 - q;
    const norm = Math.hypot(x, r);
    v1x = x / norm;
    v1y = r / norm;
  } else {
    const y = lambda1 - p;
    const norm = Math.hypot(r, y);
    v1x = r / norm;
    v1y = y / norm;
  }
  const u1x = (m00 * v1x + m01 * v1y) / sigma1;
  const u1y = (m10 * v1x + m11 * v1y) / sigma1;
  return {
    sigma1,
    sigma2,
    phi: Math.atan2(u1y, u1x),
    beta: Math.atan2(v1y, v1x),
    reflected: det < 0,
  };
}

function worldArcPointAt(arc, angle) {
  const cosR = Math.cos(arc.rotation);
  const sinR = Math.sin(arc.rotation);
  const localX = arc.rx * Math.cos(angle);
  const localY = arc.ry * Math.sin(angle);
  return {
    x: arc.cx + localX * cosR - localY * sinR,
    y: arc.cy + localX * sinR + localY * cosR,
  };
}

function worldArcContainsAngle(arc, angle) {
  const sweep = arc.end - arc.start;
  const magnitude = Math.abs(sweep);
  if (!(magnitude > SCENE_V7_SWEEP_EPS)) return false;
  let delta =
    sweep > 0
      ? worldModAngle(angle - arc.start)
      : worldModAngle(arc.start - angle);
  if (delta > SCENE_WORLD_FULL_TURN - 1e-9) delta -= SCENE_WORLD_FULL_TURN;
  return delta >= -1e-9 && delta <= magnitude + 1e-9;
}

/** Точный AABB дуги: концы и экстремумы осей внутри sweep (как `segmentBounds`). */
function worldArcBounds(arc) {
  const start = worldArcPointAt(arc, arc.start);
  const end = worldArcPointAt(arc, arc.end);
  let box = {
    minX: Math.min(start.x, end.x),
    minY: Math.min(start.y, end.y),
    maxX: Math.max(start.x, end.x),
    maxY: Math.max(start.y, end.y),
  };
  const cosR = Math.cos(arc.rotation);
  const sinR = Math.sin(arc.rotation);
  const xAxis = Math.atan2(arc.ry * sinR, -arc.rx * cosR);
  const yAxis = Math.atan2(-arc.ry * cosR, -arc.rx * sinR);
  for (const theta of [xAxis, xAxis + Math.PI, yAxis, yAxis + Math.PI]) {
    if (!worldArcContainsAngle(arc, theta)) continue;
    const p = worldArcPointAt(arc, theta);
    if (
      Math.hypot(p.x - start.x, p.y - start.y) <= SCENE_V7_POINT_EPS ||
      Math.hypot(p.x - end.x, p.y - end.y) <= SCENE_V7_POINT_EPS
    ) {
      continue;
    }
    box = worldExtendBox(box, p.x, p.y);
  }
  return box;
}

/** Точный AABB кубики по корням производной (как `segmentBounds` ядра). */
function worldCubicBounds(cubic) {
  let box = worldExtendBox(null, cubic.p0.x, cubic.p0.y);
  box = worldExtendBox(box, cubic.p3.x, cubic.p3.y);
  for (const axis of ['x', 'y']) {
    const p0 = cubic.p0[axis];
    const p1 = cubic.c1[axis];
    const p2 = cubic.c2[axis];
    const p3 = cubic.p3[axis];
    const a = -p0 + 3 * p1 - 3 * p2 + p3;
    const b = 2 * (p0 - 2 * p1 + p2);
    const c = p1 - p0;
    const roots = [];
    if (Math.abs(a) <= 1e-12) {
      if (Math.abs(b) > 1e-12) roots.push(-c / b);
    } else {
      const disc = b * b - 4 * a * c;
      if (disc >= 0) {
        const root = Math.sqrt(disc);
        roots.push((-b - root) / (2 * a), (-b + root) / (2 * a));
      }
    }
    for (const t of roots) {
      if (t <= 0 || t >= 1) continue;
      const v = 1 - t;
      const x =
        v * v * v * cubic.p0.x +
        3 * v * v * t * cubic.c1.x +
        3 * v * t * t * cubic.c2.x +
        t * t * t * cubic.p3.x;
      const y =
        v * v * v * cubic.p0.y +
        3 * v * v * t * cubic.c1.y +
        3 * v * t * t * cubic.c2.y +
        t * t * t * cubic.p3.y;
      box = worldExtendBox(box, x, y);
    }
  }
  return box;
}

/** Образ локальной дуги: SVD эллипса, `ψ(t)`, нормализация к `start < end`. */
function worldArcFromLocal(arc, matrix, detSign) {
  const [a, b, c, d] = matrix;
  const cosR = Math.cos(arc.rotation);
  const sinR = Math.sin(arc.rotation);
  const svd = worldLinearSvd(
    (a * cosR + c * sinR) * arc.rx,
    (-a * sinR + c * cosR) * arc.ry,
    (b * cosR + d * sinR) * arc.rx,
    (-b * sinR + d * cosR) * arc.ry,
  );
  const center = worldApply(matrix, { x: arc.cx, y: arc.cy });
  const psi = (angle) => (detSign > 0 ? angle - svd.beta : svd.beta - angle);
  const psiStart = psi(arc.start);
  const psiEnd = psi(arc.end);
  const sweep = Math.abs(psiEnd - psiStart);
  const span =
    sweep > 0 ? Math.min(sweep, SCENE_WORLD_FULL_TURN) : SCENE_WORLD_FULL_TURN;
  const start = worldModAngle(psiEnd >= psiStart ? psiStart : psiEnd);
  return {
    cx: center.x,
    cy: center.y,
    rx: svd.sigma1,
    ry: svd.sigma2,
    rotation: svd.phi,
    start,
    end: start + span,
  };
}

function worldEllipseBounds(raw, matrix) {
  const [a, b, c, d] = matrix;
  // B = A·diag(rx, ry): полуоси образа и поворот — из SVD.
  const svd = worldLinearSvd(a * raw.rx, c * raw.ry, b * raw.rx, d * raw.ry);
  const center = worldApply(matrix, { x: raw.cx, y: raw.cy });
  const cosR = Math.cos(svd.phi);
  const sinR = Math.sin(svd.phi);
  const halfW = Math.hypot(svd.sigma1 * cosR, svd.sigma2 * sinR);
  const halfH = Math.hypot(svd.sigma1 * sinR, svd.sigma2 * cosR);
  return {
    minX: center.x - halfW,
    minY: center.y - halfH,
    maxX: center.x + halfW,
    maxY: center.y + halfH,
  };
}

/** Видимый AABB `path` в мире: L, точные C и образы A-сегментов. */
function worldPathBounds(raw, matrix) {
  const detSign = matrix[0] * matrix[3] - matrix[1] * matrix[2] < 0 ? -1 : 1;
  let box = null;
  for (const contour of raw.contours) {
    let current = contour.start;
    let worldStart = worldApply(matrix, current);
    box = worldExtendBox(box, worldStart.x, worldStart.y);
    for (const segment of contour.segments) {
      const end = { x: segment.x, y: segment.y };
      if (segment.type === 'L') {
        const worldEnd = worldApply(matrix, end);
        box = worldExtendBox(box, worldEnd.x, worldEnd.y);
        current = end;
        continue;
      }
      if (segment.type === 'C') {
        box = worldUnionBoxes(
          box,
          worldCubicBounds({
            p0: worldApply(matrix, current),
            c1: worldApply(matrix, { x: segment.c1x, y: segment.c1y }),
            c2: worldApply(matrix, { x: segment.c2x, y: segment.c2y }),
            p3: worldApply(matrix, end),
          }),
        );
        current = end;
        continue;
      }
      // A: локальный эллипс через F.6.5/F.6.6, затем SVD-образ.
      const ellipse = svgArcEllipse(current, segment);
      if (!ellipse) {
        if (
          Math.hypot(end.x - current.x, end.y - current.y) > SCENE_V7_POINT_EPS
        ) {
          const worldEnd = worldApply(matrix, end);
          box = worldExtendBox(box, worldEnd.x, worldEnd.y);
        }
        current = end;
        continue;
      }
      const localArc = {
        cx: ellipse.cx,
        cy: ellipse.cy,
        rx: ellipse.rx,
        ry: ellipse.ry,
        rotation: Math.atan2(ellipse.sinPhi, ellipse.cosPhi),
        start: ellipse.startAngle,
        end: ellipse.endAngle,
      };
      box = worldUnionBoxes(
        box,
        worldArcBounds(worldArcFromLocal(localArc, matrix, detSign)),
      );
      current = worldArcPointAt(localArc, localArc.end);
    }
  }
  return box;
}

function worldPrimitiveBounds(raw, matrix) {
  if (raw.kind === 'label') {
    const anchor = worldApply(matrix, { x: raw.x, y: raw.y });
    return { minX: anchor.x, minY: anchor.y, maxX: anchor.x, maxY: anchor.y };
  }
  if (raw.kind === 'rect') {
    let box = null;
    for (const [x, y] of [
      [raw.x, raw.y],
      [raw.x + raw.w, raw.y],
      [raw.x + raw.w, raw.y + raw.h],
      [raw.x, raw.y + raw.h],
    ]) {
      const world = worldApply(matrix, { x, y });
      box = worldExtendBox(box, world.x, world.y);
    }
    return box;
  }
  if (raw.kind === 'ellipse') return worldEllipseBounds(raw, matrix);
  if (raw.kind === 'arc') {
    const detSign = matrix[0] * matrix[3] - matrix[1] * matrix[2] < 0 ? -1 : 1;
    const localArc = {
      cx: raw.cx,
      cy: raw.cy,
      rx: raw.rx,
      ry: raw.ry,
      rotation: 0,
      start: (raw.start * Math.PI) / 180,
      end: (raw.end * Math.PI) / 180,
    };
    return worldArcBounds(worldArcFromLocal(localArc, matrix, detSign));
  }
  if (raw.kind === 'path') return worldPathBounds(raw, matrix);
  // polygon / polyline: точки и дырки.
  let box = null;
  for (const point of raw.points) {
    const world = worldApply(matrix, point);
    box = worldExtendBox(box, world.x, world.y);
  }
  for (const ring of raw.holes ?? []) {
    for (const point of ring) {
      const world = worldApply(matrix, point);
      box = worldExtendBox(box, world.x, world.y);
    }
  }
  return box;
}

function validateSceneWorldBounds(raw, grid, where) {
  if (raw.matrix === undefined) return null;
  const matrix = raw.matrix.map(roundSceneMatrixValue);
  if (isIdentitySceneMatrix(matrix)) return null;
  const bounds = worldPrimitiveBounds(raw, matrix);
  if (!bounds) return null;
  if (
    bounds.minX < -SCENE_WORLD_TOLERANCE ||
    bounds.minY < -SCENE_WORLD_TOLERANCE ||
    bounds.maxX > grid.cols + SCENE_WORLD_TOLERANCE ||
    bounds.maxY > grid.rows + SCENE_WORLD_TOLERANCE
  ) {
    return `${where}: мировой образ выходит за холст`;
  }
  return null;
}

/**
 * `texture` у примитивов/токенов/порталов: с v9 поле живёт только у сцены, а
 * в v3–v8 его не было вовсе (тихая потеря выбора фактуры недопустима).
 */
function textureInChildren(value) {
  for (const field of ['primitives', 'tokens', 'portals']) {
    const list = value[field];
    if (!Array.isArray(list)) continue;
    if (list.some((item) => isRecord(item) && item.texture !== undefined)) {
      return true;
    }
  }
  return false;
}

/** Любое `texture` в записи (сама сцена или её дочерние массивы). */
function sceneHasTextureField(value) {
  return value.texture !== undefined || textureInChildren(value);
}

/**
 * Проверить, что объект проходит замороженную проверку сцены v3.
 * `options.allowV6` включает поля schema v6 (`path` с `points`/`closed`,
 * `groupId`); `options.allowV7` — schema v7 (`arc`, `path` с `contours`,
 * `groupId`); `options.allowV8` — schema v8 (`matrix` на фигурах и метках);
 * `options.allowV9` — schema v9 (`texture` у сцены; у примитивов, токенов и
 * порталов поле по-прежнему запрещено); `options.allowV10` — schema v10
 * (`groupId` у токенов и однородность групп примитивов/токенов);
 * `options.allowV11` — целевую schema v11 (`width` у rect/ellipse/polygon и
 * замкнутой arc). Для v3–v10 поля новее их версии остаются ошибкой.
 */
function validateSceneV3(value, options = {}) {
  const allowV6 = options.allowV6 === true;
  const allowV7 = options.allowV7 === true;
  const allowV8 = options.allowV8 === true;
  const allowV9 = options.allowV9 === true;
  const allowV10 = options.allowV10 === true;
  const allowV11 = options.allowV11 === true;
  const allowGroups = allowV6 || allowV7;
  try {
    if (!isRecord(value)) return 'сцена не объект';
    if (value.v !== SCENE_V3_VERSION) return 'v != 3';
    if (value.texture !== undefined && !allowV9) {
      return 'texture не поддерживается';
    }
    if (textureInChildren(value)) {
      return allowV9
        ? 'texture допустима только у сцены'
        : 'texture не поддерживается';
    }
    if (!isSceneId(value.id)) return 'id сцены невалиден';
    if (typeof value.name !== 'string' || value.name.trim() === '') {
      return 'name обязателен';
    }
    if (value.name.trim().length > SCENE_LIMITS.nameChars) {
      return 'name длиннее лимита';
    }
    const grid = value.grid;
    if (!isRecord(grid)) return 'grid не объект';
    if (
      !Number.isInteger(grid.cols) ||
      grid.cols < SCENE_LIMITS.gridMinCols ||
      grid.cols > SCENE_LIMITS.gridMaxCols ||
      !Number.isInteger(grid.rows) ||
      grid.rows < SCENE_LIMITS.gridMinRows ||
      grid.rows > SCENE_LIMITS.gridMaxRows
    ) {
      return 'grid.cols/rows вне диапазона';
    }
    if (!SCENE_UNITS.has(grid.unit)) return 'grid.unit не поддерживается';
    if (
      !Number.isInteger(grid.size) ||
      grid.size < SCENE_LIMITS.cellSizeMin ||
      grid.size > SCENE_LIMITS.cellSizeMax
    ) {
      return 'grid.size вне диапазона';
    }
    if (!SCENE_BACKGROUNDS.has(value.background)) {
      return 'background не поддерживается';
    }
    if (value.matrix !== undefined) {
      return allowV8
        ? 'matrix допустима только у примитивов'
        : 'matrix не поддерживается';
    }
    if (!Array.isArray(value.primitives)) return 'primitives не массив';
    if (value.primitives.length > SCENE_LIMITS.primitivesPerScene) {
      return 'primitives длиннее лимита';
    }

    const primitiveIds = new Set();
    const primitiveGroups = new Set();
    let totalPoints = 0;
    for (const [index, raw] of value.primitives.entries()) {
      const where = `primitive #${index + 1}`;
      if (!isRecord(raw)) return `${where}: не объект`;
      if (!isScenePrimitiveId(raw.id)) return `${where}: id невалиден`;
      if (primitiveIds.has(raw.id)) return `${where}: дублирующийся id`;
      primitiveIds.add(raw.id);

      const opacity = raw.opacity === undefined ? 1 : raw.opacity;
      if (
        typeof opacity !== 'number' ||
        !Number.isFinite(opacity) ||
        opacity < SCENE_LIMITS.opacityMin ||
        opacity > SCENE_LIMITS.opacityMax
      ) {
        return `${where}: opacity вне диапазона`;
      }

      if (raw.kind === 'label') {
        if (raw.groupId !== undefined) {
          if (!allowGroups) return `${where}: groupId не поддерживается`;
          if (!isGroupId(raw.groupId)) return `${where}: groupId невалиден`;
          primitiveGroups.add(raw.groupId);
        }
        if (raw.matrix !== undefined) {
          if (!allowV8) return `${where}: matrix не поддерживается`;
          const matrixProblem = validateSceneMatrix(raw.matrix, where);
          if (matrixProblem) return matrixProblem;
        }
        if (!isSnappedCoordinate(raw.x, grid.cols)) {
          return `${where}: label.x вне сетки`;
        }
        if (!isSnappedCoordinate(raw.y, grid.rows)) {
          return `${where}: label.y вне сетки`;
        }
        if (typeof raw.text !== 'string' || raw.text.trim() === '') {
          return `${where}: label.text обязателен`;
        }
        if (raw.text.trim().length > SCENE_LIMITS.labelChars) {
          return `${where}: label.text длиннее лимита`;
        }
        if (raw.size !== undefined) {
          if (
            typeof raw.size !== 'number' ||
            !Number.isFinite(raw.size) ||
            raw.size < SCENE_LIMITS.labelSizeMin ||
            raw.size > SCENE_LIMITS.labelSizeMax
          ) {
            return `${where}: label.size вне диапазона`;
          }
        }
        continue;
      }

      const knownKind =
        SCENE_GEOMETRY_KINDS.has(raw.kind) ||
        (allowV6 && raw.kind === 'path') ||
        (allowV7 && (raw.kind === 'path' || raw.kind === 'arc'));
      if (!knownKind) {
        return `${where}: kind геометрии не поддерживается`;
      }
      if (raw.groupId !== undefined) {
        if (!allowGroups) return `${where}: groupId не поддерживается`;
        if (!isGroupId(raw.groupId)) return `${where}: groupId невалиден`;
        primitiveGroups.add(raw.groupId);
      }
      if (!SCENE_SHAPE_ROLES.has(raw.role)) {
        return `${where}: role не поддерживается`;
      }
      if (raw.dash !== undefined && typeof raw.dash !== 'boolean') {
        return `${where}: dash не булев`;
      }
      if (raw.dashSpacing !== undefined) {
        if (
          typeof raw.dashSpacing !== 'number' ||
          !Number.isFinite(raw.dashSpacing) ||
          raw.dashSpacing < SCENE_LIMITS.dashSpacingMin ||
          raw.dashSpacing > SCENE_LIMITS.dashSpacingMax
        ) {
          return `${where}: dashSpacing вне диапазона`;
        }
      }
      if (raw.label !== undefined) {
        if (
          typeof raw.label !== 'string' ||
          raw.label.trim().length > SCENE_LIMITS.labelChars
        ) {
          return `${where}: label невалиден`;
        }
      }
      if (raw.matrix !== undefined) {
        if (!allowV8) return `${where}: matrix не поддерживается`;
        const matrixProblem = validateSceneMatrix(raw.matrix, where);
        if (matrixProblem) return matrixProblem;
      }

      if (raw.kind === 'rect') {
        if (
          !isSnappedCoordinate(raw.x, grid.cols - 0.5) ||
          !isSnappedCoordinate(raw.y, grid.rows - 0.5)
        ) {
          return `${where}: rect.x/y вне сетки`;
        }
        if (
          !isExtent(raw.w, grid.cols - raw.x) ||
          !isExtent(raw.h, grid.rows - raw.y)
        ) {
          return `${where}: rect.w/h вне допустимого диапазона`;
        }
        if (raw.width !== undefined) {
          if (!allowV11) {
            return `${where}: width у rect допустим только с v11`;
          }
          if (
            typeof raw.width !== 'number' ||
            !Number.isFinite(raw.width) ||
            raw.width < SCENE_LIMITS.strokeWidthMin ||
            raw.width > SCENE_LIMITS.strokeWidthMax
          ) {
            return `${where}: rect.width вне диапазона`;
          }
        }
        totalPoints += 4;
        continue;
      }
      if (raw.kind === 'ellipse') {
        if (
          !isSnappedCoordinate(raw.cx, grid.cols) ||
          !isSnappedCoordinate(raw.cy, grid.rows)
        ) {
          return `${where}: ellipse.cx/cy вне сетки`;
        }
        const maxRx = Math.min(raw.cx, grid.cols - raw.cx) || grid.cols;
        const maxRy = Math.min(raw.cy, grid.rows - raw.cy) || grid.rows;
        if (!isExtent(raw.rx, maxRx) || !isExtent(raw.ry, maxRy)) {
          return `${where}: ellipse.rx/ry вне допустимого диапазона`;
        }
        if (
          raw.cx - raw.rx < 0 ||
          raw.cx + raw.rx > grid.cols ||
          raw.cy - raw.ry < 0 ||
          raw.cy + raw.ry > grid.rows
        ) {
          return `${where}: ellipse выходит за сетку`;
        }
        if (raw.width !== undefined) {
          if (!allowV11) {
            return `${where}: width у ellipse допустим только с v11`;
          }
          if (
            typeof raw.width !== 'number' ||
            !Number.isFinite(raw.width) ||
            raw.width < SCENE_LIMITS.strokeWidthMin ||
            raw.width > SCENE_LIMITS.strokeWidthMax
          ) {
            return `${where}: ellipse.width вне диапазона`;
          }
        }
        totalPoints += 4;
        continue;
      }

      if (raw.kind === 'path') {
        if (allowV7) {
          const v7Path = validateV7PathPrimitive(raw, grid, where);
          if (v7Path.problem) return v7Path.problem;
          totalPoints += v7Path.points;
          continue;
        }
        if (raw.contours !== undefined) {
          return `${where}: contours не поддерживаются у path v6 — нужны points/closed`;
        }
        if (raw.fillRule !== undefined) {
          return `${where}: fillRule не поддерживается у path v6 — нужны points/closed`;
        }
        if (raw.holes !== undefined) {
          return `${where}: holes не поддерживаются у path`;
        }
        if (typeof raw.closed !== 'boolean') {
          return `${where}: path.closed должен быть булевым`;
        }
        if (!Array.isArray(raw.points)) return `${where}: points не массив`;
        const minPoints = raw.closed ? 3 : SCENE_LIMITS.minPointsPerPrimitive;
        if (
          raw.points.length < minPoints ||
          raw.points.length > SCENE_LIMITS.pointsPerPrimitive
        ) {
          return `${where}: points вне диапазона`;
        }
        for (const point of raw.points) {
          if (
            !isRecord(point) ||
            !isSnappedCoordinate(point.x, grid.cols) ||
            !isSnappedCoordinate(point.y, grid.rows)
          ) {
            return `${where}: точка вне сетки`;
          }
        }
        if (raw.width !== undefined) {
          if (raw.closed) {
            return `${where}: width недопустим у closed path`;
          }
          if (
            typeof raw.width !== 'number' ||
            !Number.isFinite(raw.width) ||
            raw.width < SCENE_LIMITS.strokeWidthMin ||
            raw.width > SCENE_LIMITS.strokeWidthMax
          ) {
            return `${where}: path.width вне диапазона`;
          }
        }
        totalPoints += raw.points.length;
        continue;
      }

      if (raw.kind === 'arc') {
        const arcProblem = validateV7ArcPrimitive(raw, grid, where, allowV11);
        if (arcProblem) return arcProblem;
        totalPoints += 1;
        continue;
      }

      // polygon / polyline
      if (!Array.isArray(raw.points)) return `${where}: points не массив`;
      const minPoints =
        raw.kind === 'polygon' ? 3 : SCENE_LIMITS.minPointsPerPrimitive;
      if (
        raw.points.length < minPoints ||
        raw.points.length > SCENE_LIMITS.pointsPerPrimitive
      ) {
        return `${where}: points вне диапазона`;
      }
      for (const point of raw.points) {
        if (
          !isRecord(point) ||
          !isSnappedCoordinate(point.x, grid.cols) ||
          !isSnappedCoordinate(point.y, grid.rows)
        ) {
          return `${where}: точка вне сетки`;
        }
      }
      totalPoints += raw.points.length;
      if (raw.kind === 'polygon' && raw.holes !== undefined) {
        if (!Array.isArray(raw.holes)) return `${where}: holes не массив`;
        if (raw.holes.length > SCENE_LIMITS.pointsPerPrimitive) {
          return `${where}: holes длиннее лимита`;
        }
        for (const ring of raw.holes) {
          if (!Array.isArray(ring)) return `${where}: holes кольцо не массив`;
          if (
            ring.length < 3 ||
            ring.length > SCENE_LIMITS.pointsPerPrimitive
          ) {
            return `${where}: holes кольцо вне диапазона`;
          }
          for (const point of ring) {
            if (
              !isRecord(point) ||
              !isSnappedCoordinate(point.x, grid.cols) ||
              !isSnappedCoordinate(point.y, grid.rows)
            ) {
              return `${where}: точка holes вне сетки`;
            }
          }
          totalPoints += ring.length;
        }
      } else if (raw.kind !== 'polygon' && raw.holes !== undefined) {
        return `${where}: holes допустимы только у polygon`;
      }
      if (raw.width !== undefined) {
        if (raw.kind === 'polygon' && !allowV11) {
          return `${where}: width у polygon допустим только с v11`;
        }
        if (
          typeof raw.width !== 'number' ||
          !Number.isFinite(raw.width) ||
          raw.width < SCENE_LIMITS.strokeWidthMin ||
          raw.width > SCENE_LIMITS.strokeWidthMax
        ) {
          return `${where}: ${raw.kind}.width вне диапазона`;
        }
      }
    }
    if (totalPoints > SCENE_LIMITS.totalPointsPerScene) {
      return 'суммарное число точек сцены больше лимита';
    }
    // Мировые границы — только у v8 с `matrix`: локальные проверки выше уже
    // прошли, а identity-матрица (и v7/v6 без поля) сюда не попадает.
    if (allowV8) {
      for (const [index, raw] of value.primitives.entries()) {
        if (!isRecord(raw) || raw.matrix === undefined) continue;
        const worldProblem = validateSceneWorldBounds(
          raw,
          grid,
          `primitive #${index + 1}`,
        );
        if (worldProblem) return worldProblem;
      }
    }

    if (!Array.isArray(value.tokens)) return 'tokens не массив';
    if (value.tokens.length > SCENE_LIMITS.tokensPerScene) {
      return 'tokens длиннее лимита';
    }
    const tokenIds = new Set();
    for (const [index, raw] of value.tokens.entries()) {
      const where = `token #${index + 1}`;
      if (!isRecord(raw)) return `${where}: не объект`;
      if (!isSceneTokenId(raw.id)) return `${where}: id невалиден`;
      if (tokenIds.has(raw.id)) return `${where}: дублирующийся id`;
      tokenIds.add(raw.id);
      if (raw.groupId !== undefined) {
        if (!allowV10) return `${where}: groupId допустим только у примитивов`;
        if (!isGroupId(raw.groupId)) return `${where}: groupId невалиден`;
        if (primitiveGroups.has(raw.groupId)) {
          return `${where}: groupId не может быть общим у примитивов и токенов`;
        }
      }
      if (raw.matrix !== undefined) {
        return allowV8
          ? `${where}: matrix допустима только у примитивов`
          : `${where}: matrix не поддерживается`;
      }
      if (!SCENE_TOKEN_KINDS.has(raw.kind)) {
        return `${where}: kind не поддерживается`;
      }
      if (raw.size !== 1 && raw.size !== 2 && raw.size !== 3) {
        return `${where}: size должен быть 1, 2 или 3`;
      }
      if (
        !isSnappedCoordinate(raw.x, grid.cols - raw.size) ||
        !isSnappedCoordinate(raw.y, grid.rows - raw.size)
      ) {
        return `${where}: x/y вне сетки`;
      }
      if (raw.memberId !== undefined) {
        if (raw.kind !== 'pc') return `${where}: memberId только у pc`;
        if (!isMemberId(raw.memberId)) return `${where}: memberId невалиден`;
      }
      if (raw.characterId !== undefined && !isSafeId(raw.characterId)) {
        return `${where}: characterId невалиден`;
      }
      if (raw.visible !== undefined && typeof raw.visible !== 'boolean') {
        return `${where}: visible не булев`;
      }
      if (raw.showHp !== undefined && typeof raw.showHp !== 'boolean') {
        return `${where}: showHp не булев`;
      }
      if (raw.opacity !== undefined) {
        if (
          typeof raw.opacity !== 'number' ||
          !Number.isFinite(raw.opacity) ||
          raw.opacity < SCENE_LIMITS.opacityMin ||
          raw.opacity > SCENE_LIMITS.opacityMax
        ) {
          return `${where}: opacity вне диапазона`;
        }
      }
      if (raw.manualVitals !== undefined) {
        const vitals = raw.manualVitals;
        if (!isRecord(vitals)) return `${where}: manualVitals не объект`;
        if (
          !Number.isInteger(vitals.current) ||
          vitals.current < 0 ||
          vitals.current > SCENE_LIMITS.manualVitalsMax ||
          !Number.isInteger(vitals.max) ||
          vitals.max < 1 ||
          vitals.max > SCENE_LIMITS.manualVitalsMax ||
          vitals.current > vitals.max
        ) {
          return `${where}: manualVitals вне диапазона`;
        }
      }
      if (typeof raw.label !== 'string' || raw.label.trim() === '') {
        return `${where}: label обязателен`;
      }
      if (raw.label.trim().length > SCENE_LIMITS.labelChars) {
        return `${where}: label длиннее лимита`;
      }
    }

    if (!Number.isInteger(value.rev) || value.rev < 1) {
      return 'rev сцены невалиден';
    }
    if (!isValidDate(value.createdAt) || !isValidDate(value.updatedAt)) {
      return 'даты сцены невалидны';
    }
    if (
      value.visibleToPlayers !== undefined &&
      typeof value.visibleToPlayers !== 'boolean'
    ) {
      return 'visibleToPlayers не булев';
    }
    if (value.folder !== undefined && value.folder !== null) {
      if (typeof value.folder !== 'string') return 'folder не строка';
      if ([...value.folder.trim()].length > 40) {
        return 'folder длиннее лимита';
      }
    }
    if (value.initiative !== undefined) {
      const initiative = value.initiative;
      if (!isRecord(initiative)) return 'initiative не объект';
      if (typeof initiative.enabled !== 'boolean') {
        return 'initiative.enabled не булев';
      }
      if (
        !Number.isInteger(initiative.round) ||
        initiative.round < 1 ||
        initiative.round > 999
      ) {
        return 'initiative.round вне диапазона';
      }
      if (!Array.isArray(initiative.entries)) {
        return 'initiative.entries не массив';
      }
      if (initiative.entries.length > SCENE_LIMITS.tokensPerScene) {
        return 'initiative.entries длиннее лимита';
      }
      const seen = new Set();
      for (const entry of initiative.entries) {
        if (!isRecord(entry)) return 'элемент initiative не объект';
        if (!isSceneTokenId(entry.tokenId))
          return 'initiative tokenId невалиден';
        if (!tokenIds.has(entry.tokenId)) {
          return 'initiative ссылается на неизвестный токен';
        }
        if (seen.has(entry.tokenId)) return 'дублирующийся токен в initiative';
        seen.add(entry.tokenId);
        if (
          !Number.isInteger(entry.value) ||
          entry.value < -999 ||
          entry.value > 999
        ) {
          return 'initiative.value вне диапазона';
        }
      }
      const turn = initiative.turnTokenId ?? null;
      if (turn !== null) {
        if (!isSceneTokenId(turn)) return 'initiative.turnTokenId невалиден';
        if (!seen.has(turn)) return 'initiative.turnTokenId не в entries';
      }
    }
    return null;
  } catch (error) {
    return `внутренняя ошибка проверки сцены (${error?.name ?? 'Error'})`;
  }
}

/**
 * Общие поля сцен с родителем: версия, запрет `folder`, XOR
 * `chapterId`/`locationId` и формат id. Остальные поля заморожены в
 * `validateSceneV3` и проверяются на v3-копии без родителей.
 */
function validateSceneParentFields(value, version) {
  if (!isRecord(value)) return 'сцена не объект';
  if (value.v !== version) return `v != ${version}`;
  if (value.folder !== undefined) {
    return `folder не поддерживается в v${version}`;
  }
  if (version === SCENE_V4_VERSION && value.portals !== undefined) {
    return 'portals не поддерживаются в v4';
  }
  const hasChapter = value.chapterId !== undefined;
  const hasLocation = value.locationId !== undefined;
  if (hasChapter && hasLocation) {
    return 'chapterId и locationId взаимоисключающие';
  }
  if (hasChapter && !isChapterId(value.chapterId)) {
    return 'chapterId невалиден';
  }
  if (hasLocation && !isLocationId(value.locationId)) {
    return 'locationId невалиден';
  }
  return null;
}

/** Сцена v4 (вход 0.52): родитель — глава или локация, `folder` удалён. */
function validateSceneV4(value) {
  try {
    const parentProblem = validateSceneParentFields(value, SCENE_V4_VERSION);
    if (parentProblem) return parentProblem;
    if (sceneHasTextureField(value)) return 'texture не поддерживается';
    const v3Copy = { ...value, v: SCENE_V3_VERSION };
    delete v3Copy.chapterId;
    delete v3Copy.locationId;
    delete v3Copy.portals;
    return validateSceneV3(v3Copy);
  } catch (error) {
    return `внутренняя ошибка проверки сцены v4 (${error?.name ?? 'Error'})`;
  }
}

/**
 * Порталы сцены v5–v11 (локальные инварианты): массив до 20, id `po_…`
 * уникальны, цель `sc_…` не сама сцена, точка с шагом 0.5 в пределах сетки,
 * подпись 1…80 после trim; порталы допустимы только у сцены с `locationId`.
 * Существование цели и совпадение локации проверяет `scanPartyDir` — сцена
 * не знает соседей.
 */
function validateMigrationPortals(value, options = {}) {
  const allowV8 = options.allowV8 === true;
  if (value.portals === undefined) return null;
  if (!Array.isArray(value.portals)) return 'portals не массив';
  if (value.portals.length > SCENE_LIMITS.portalsPerScene) {
    return `portals больше лимита ${SCENE_LIMITS.portalsPerScene}`;
  }
  if (value.portals.length > 0 && value.locationId === undefined) {
    return 'portals допустимы только у сцены с locationId';
  }
  const grid = value.grid;
  if (!isRecord(grid)) return 'grid не объект';
  const ids = new Set();
  for (const [index, portal] of value.portals.entries()) {
    const where = `portals[${index}]`;
    if (!isRecord(portal)) return `${where} не объект`;
    if (!isPortalId(portal.id)) return `${where}.id невалиден`;
    if (ids.has(portal.id)) return `${where}: дублирующийся id портала`;
    ids.add(portal.id);
    if (portal.matrix !== undefined) {
      return allowV8
        ? `${where}: matrix допустима только у примитивов`
        : `${where}: matrix не поддерживается`;
    }
    if (!isSceneId(portal.targetSceneId)) {
      return `${where}.targetSceneId невалиден`;
    }
    if (portal.targetSceneId === value.id) {
      return `${where}: портал ведёт в саму сцену`;
    }
    // Шаг 0.5 проверяем точно: `isSnappedCoordinate` заморожен под ядро и
    // округляет, а портал не должен принимать 1.3 за 1.5.
    if (
      typeof portal.x !== 'number' ||
      !Number.isFinite(portal.x) ||
      portal.x < 0 ||
      portal.x > grid.cols ||
      !Number.isInteger(portal.x * 2)
    ) {
      return `${where}.x вне сетки или не по шагу 0.5`;
    }
    if (
      typeof portal.y !== 'number' ||
      !Number.isFinite(portal.y) ||
      portal.y < 0 ||
      portal.y > grid.rows ||
      !Number.isInteger(portal.y * 2)
    ) {
      return `${where}.y вне сетки или не по шагу 0.5`;
    }
    if (portal.label !== undefined) {
      if (typeof portal.label !== 'string') return `${where}.label не строка`;
      const trimmed = portal.label.trim();
      if (trimmed === '' || [...trimmed].length > SCENE_LIMITS.labelChars) {
        return `${where}.label пуст или длиннее лимита`;
      }
    }
  }
  return null;
}

/** Сцена v5 (вход): поля v4 плюс валидные порталы; `folder` и поля новее v5 запрещены. */
function validateSceneV5(value) {
  try {
    const parentProblem = validateSceneParentFields(value, SCENE_V5_VERSION);
    if (parentProblem) return parentProblem;
    if (sceneHasTextureField(value)) return 'texture не поддерживается';
    const v3Copy = { ...value, v: SCENE_V3_VERSION };
    delete v3Copy.chapterId;
    delete v3Copy.locationId;
    delete v3Copy.portals;
    const baseProblem = validateSceneV3(v3Copy);
    if (baseProblem) return baseProblem;
    return validateMigrationPortals(value);
  } catch (error) {
    return `внутренняя ошибка проверки сцены v5 (${error?.name ?? 'Error'})`;
  }
}

/**
 * Сцена v6 (вход): поля v5 плюс `path`-примитивы (`points`/`closed`) и
 * `groupId`; `folder`, `arc` и v7-форма `path` запрещены. Шаг 5→6 новых полей
 * не добавляет, поэтому v5-запись проходит здесь как v6-копия без изменений;
 * дальше 6→7 конвертирует `path` в C-контур.
 */
function validateSceneV6(value) {
  try {
    const parentProblem = validateSceneParentFields(value, SCENE_V6_VERSION);
    if (parentProblem) return parentProblem;
    if (sceneHasTextureField(value)) return 'texture не поддерживается';
    const v3Copy = { ...value, v: SCENE_V3_VERSION };
    delete v3Copy.chapterId;
    delete v3Copy.locationId;
    delete v3Copy.portals;
    const baseProblem = validateSceneV3(v3Copy, { allowV6: true });
    if (baseProblem) return baseProblem;
    return validateMigrationPortals(value);
  } catch (error) {
    return `внутренняя ошибка проверки сцены v6 (${error?.name ?? 'Error'})`;
  }
}

// ── сцена v7: валидатор и конвертер 6→7 ─────────────────────────────────────
//
// Свой валидатор, без импорта `src/`: скрипт автономный (только `node:*`).
// Правила повторяют strict-валидацию v7: конечность, сетка и запас `C`,
// лимиты контуров/сегментов, `fillRule`, углы `arc`, полный эллипс `A`,
// бюджет точек. Ошибка формулируется коротко: она попадает в отчёт как
// причина, по которой сцена не мигрирована.

// Допуски согласованы с strict-валидацией v7 и `limits.ts`: совпадение
// концов L/A и замыкание closed — 1e-6; допуск повёрнутого bbox `A` — 1e-9;
// полный эллипс `arc` проверяется без допуска.
const SCENE_V7_POINT_EPS = 1e-6;
const SCENE_V7_BUDGET_EPS = 1e-6;
const SCENE_V7_FIT_EPS = 1e-9;
const SCENE_V7_SWEEP_EPS = 1e-9;
const SCENE_PATH_TENSION = 1 / 6;

function isInsideSceneGrid(x, y, grid) {
  return (
    typeof x === 'number' &&
    Number.isFinite(x) &&
    x >= 0 &&
    x <= grid.cols &&
    typeof y === 'number' &&
    Number.isFinite(y) &&
    y >= 0 &&
    y <= grid.rows
  );
}

function isSameScenePoint(previous, next) {
  return (
    Math.hypot(next.x - previous.x, next.y - previous.y) <= SCENE_V7_POINT_EPS
  );
}

/**
 * SVG `A` → центр и масштабированные радиусы (F.6.5/F.6.6), только для
 * проверки «полный эллипс дуги в сетке». `null` — вырожденная дуга. Формула
 * та же, что у `svgArcCenter` ядра кривых.
 */
function svgArcEllipse(start, segment) {
  const end = { x: segment.x, y: segment.y };
  if (
    ![
      start.x,
      start.y,
      end.x,
      end.y,
      segment.rx,
      segment.ry,
      segment.rotation,
    ].every((value) => Number.isFinite(value)) ||
    Math.hypot(end.x - start.x, end.y - start.y) <= SCENE_V7_POINT_EPS
  ) {
    return null;
  }
  let rx = Math.abs(segment.rx);
  let ry = Math.abs(segment.ry);
  if (rx <= SCENE_V7_POINT_EPS || ry <= SCENE_V7_POINT_EPS) return null;
  const phi = (segment.rotation * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const dx = (start.x - end.x) / 2;
  const dy = (start.y - end.y) / 2;
  const x1p = cosPhi * dx + sinPhi * dy;
  const y1p = -sinPhi * dx + cosPhi * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    const scale = Math.sqrt(lambda);
    rx *= scale;
    ry *= scale;
  }
  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const num = rx2 * ry2 - rx2 * y1p * y1p - ry2 * x1p * x1p;
  const den = rx2 * y1p * y1p + ry2 * x1p * x1p;
  const coef =
    den <= 0
      ? 0
      : (segment.largeArc === segment.sweep ? -1 : 1) *
        Math.sqrt(Math.max(0, num / den));
  const cxp = (coef * rx * y1p) / ry;
  const cyp = (-coef * ry * x1p) / rx;
  // Угол разворота дуги: как в `svgArcCenter`, почти нулевой sweep — вырождение.
  const ux = (x1p - cxp) / rx;
  const uy = (y1p - cyp) / ry;
  const vx = (-x1p - cxp) / rx;
  const vy = (-y1p - cyp) / ry;
  const theta1 = Math.atan2(uy, ux);
  let delta = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  if (!segment.sweep && delta > 0) delta -= Math.PI * 2;
  else if (segment.sweep && delta < 0) delta += Math.PI * 2;
  if (Math.abs(delta) <= SCENE_V7_SWEEP_EPS) return null;
  return {
    cx: cosPhi * cxp - sinPhi * cyp + (start.x + end.x) / 2,
    cy: sinPhi * cxp + cosPhi * cyp + (start.y + end.y) / 2,
    rx,
    ry,
    cosPhi,
    sinPhi,
    // Параметрические углы дуги нужны мировому образу (`A` под `matrix`):
    // startAngle — начало обхода, endAngle — конец; знак delta — sweep.
    startAngle: theta1,
    endAngle: theta1 + delta,
  };
}

function isV7ArcEllipseInsideGrid(ellipse, grid) {
  const halfW = Math.hypot(
    ellipse.rx * ellipse.cosPhi,
    ellipse.ry * ellipse.sinPhi,
  );
  const halfH = Math.hypot(
    ellipse.rx * ellipse.sinPhi,
    ellipse.ry * ellipse.cosPhi,
  );
  return (
    ellipse.cx - halfW >= -SCENE_V7_FIT_EPS &&
    ellipse.cx + halfW <= grid.cols + SCENE_V7_FIT_EPS &&
    ellipse.cy - halfH >= -SCENE_V7_FIT_EPS &&
    ellipse.cy + halfH <= grid.rows + SCENE_V7_FIT_EPS
  );
}

function validateV7PathSegment(segment, previous, grid, where) {
  if (!isRecord(segment)) return `${where}: не объект`;
  if (segment.type === 'L') {
    if (!isInsideSceneGrid(segment.x, segment.y, grid)) {
      return `${where}: L.x/y вне сетки или нечисловые`;
    }
    if (isSameScenePoint(previous, segment)) {
      return `${where}: нулевой L (конец совпадает с предыдущей точкой)`;
    }
    return null;
  }
  if (segment.type === 'C') {
    const margin = 2 * Math.max(grid.cols, grid.rows);
    const inMargin = (value, max) =>
      typeof value === 'number' &&
      Number.isFinite(value) &&
      value >= -margin &&
      value <= max + margin;
    if (
      !inMargin(segment.c1x, grid.cols) ||
      !inMargin(segment.c1y, grid.rows) ||
      !inMargin(segment.c2x, grid.cols) ||
      !inMargin(segment.c2y, grid.rows)
    ) {
      return `${where}: C контрольные точки вне запаса сетки или нечисловые`;
    }
    if (!isInsideSceneGrid(segment.x, segment.y, grid)) {
      return `${where}: C.x/y вне сетки или нечисловые`;
    }
    return null;
  }
  if (segment.type === 'A') {
    if (
      typeof segment.rx !== 'number' ||
      !Number.isFinite(segment.rx) ||
      segment.rx <= 0 ||
      typeof segment.ry !== 'number' ||
      !Number.isFinite(segment.ry) ||
      segment.ry <= 0
    ) {
      return `${where}: A.rx/ry должны быть числами > 0`;
    }
    if (
      typeof segment.rotation !== 'number' ||
      !Number.isFinite(segment.rotation)
    ) {
      return `${where}: A.rotation должна быть числом`;
    }
    if (
      typeof segment.largeArc !== 'boolean' ||
      typeof segment.sweep !== 'boolean'
    ) {
      return `${where}: A.largeArc/sweep должны быть булевыми`;
    }
    if (!isInsideSceneGrid(segment.x, segment.y, grid)) {
      return `${where}: A.x/y вне сетки или нечисловые`;
    }
    if (isSameScenePoint(previous, segment)) {
      return `${where}: нулевой A (конец совпадает с предыдущей точкой)`;
    }
    const ellipse = svgArcEllipse(previous, segment);
    if (!ellipse) {
      return `${where}: A не задаёт дугу (вырожденные параметры)`;
    }
    if (!isV7ArcEllipseInsideGrid(ellipse, grid)) {
      return `${where}: полный эллипс A выходит за сетку`;
    }
    return null;
  }
  return `${where}: type не поддерживается`;
}

/**
 * Валидировать v7 `path` и вернуть его вклад в бюджет точек: старт контура и
 * концы сегментов, замыкающий конец, совпавший со стартом, не считается
 * дважды, плюс 2×A; контрольные точки C не считаются.
 */
function validateV7PathPrimitive(raw, grid, where) {
  // Сначала форма: v6-`path` в v7 должен получить ошибку про v7-форму, а не
  // про отсутствующий fillRule.
  if (raw.points !== undefined || raw.closed !== undefined) {
    return {
      problem: `${where}: v7 path не поддерживает points/closed — нужны contours`,
    };
  }
  if (raw.holes !== undefined) {
    return { problem: `${where}: holes не поддерживаются у path` };
  }
  if (raw.fillRule !== 'evenodd') {
    return { problem: `${where}: path.fillRule должен быть 'evenodd'` };
  }
  if (!Array.isArray(raw.contours)) {
    return { problem: `${where}: path.contours не массив` };
  }
  if (
    raw.contours.length < 1 ||
    raw.contours.length > SCENE_LIMITS.pathContoursPerPrimitive
  ) {
    return {
      problem: `${where}: path.contours вне диапазона 1…${SCENE_LIMITS.pathContoursPerPrimitive}`,
    };
  }
  let totalSegments = 0;
  let totalPoints = 0;
  for (const [contourIndex, contour] of raw.contours.entries()) {
    const cwhere = `${where}: контур #${contourIndex + 1}`;
    if (!isRecord(contour)) return { problem: `${cwhere} не объект` };
    if (typeof contour.closed !== 'boolean') {
      return { problem: `${cwhere}: closed должен быть булевым` };
    }
    if (
      !isRecord(contour.start) ||
      !isInsideSceneGrid(contour.start.x, contour.start.y, grid)
    ) {
      return { problem: `${cwhere}: start вне сетки или нечисловой` };
    }
    if (!Array.isArray(contour.segments)) {
      return { problem: `${cwhere}: segments не массив` };
    }
    const minimum = contour.closed ? 2 : 1;
    if (contour.segments.length < minimum) {
      return {
        problem: `${cwhere}: сегментов ${contour.segments.length}, нужно не меньше ${minimum}`,
      };
    }
    totalSegments += contour.segments.length;
    if (totalSegments > SCENE_LIMITS.pathSegmentsPerPrimitive) {
      return {
        problem: `${where}: сегментов в path больше лимита ${SCENE_LIMITS.pathSegmentsPerPrimitive}`,
      };
    }
    let previous = contour.start;
    for (const [segmentIndex, segment] of contour.segments.entries()) {
      const swhere = `${cwhere}, сегмент #${segmentIndex + 1}`;
      const problem = validateV7PathSegment(segment, previous, grid, swhere);
      if (problem) return { problem };
      previous = { x: segment.x, y: segment.y };
    }
    let anchors = 1 + contour.segments.length;
    if (contour.closed) {
      const last = contour.segments[contour.segments.length - 1];
      if (
        Math.hypot(last.x - contour.start.x, last.y - contour.start.y) <=
        SCENE_V7_BUDGET_EPS
      ) {
        anchors -= 1;
      }
    }
    const arcs = contour.segments.reduce(
      (sum, segment) => sum + (segment.type === 'A' ? 1 : 0),
      0,
    );
    totalPoints += anchors + 2 * arcs;
  }
  if (raw.width !== undefined) {
    if (
      typeof raw.width !== 'number' ||
      !Number.isFinite(raw.width) ||
      raw.width < SCENE_LIMITS.strokeWidthMin ||
      raw.width > SCENE_LIMITS.strokeWidthMax
    ) {
      return { problem: `${where}: path.width вне диапазона` };
    }
  }
  return { problem: null, points: totalPoints };
}

function validateV7ArcPrimitive(raw, grid, where, allowV11 = false) {
  if (raw.points !== undefined || raw.holes !== undefined) {
    return `${where}: points/holes не поддерживаются у arc`;
  }
  for (const field of ['cx', 'cy', 'rx', 'ry', 'start', 'end']) {
    if (typeof raw[field] !== 'number' || !Number.isFinite(raw[field])) {
      return `${where}: arc.${field} должен быть числом`;
    }
  }
  if (raw.rx <= 0 || raw.ry <= 0) {
    return `${where}: arc.rx/ry должны быть > 0`;
  }
  if (raw.start < 0 || raw.start >= 360) {
    return `${where}: arc.start вне диапазона [0, 360)`;
  }
  if (raw.end <= raw.start || raw.end >= raw.start + 360) {
    return `${where}: arc.end должен быть больше start и меньше start + 360`;
  }
  if (typeof raw.closed !== 'boolean') {
    return `${where}: arc.closed должен быть булевым`;
  }
  if (
    raw.cx - raw.rx < 0 ||
    raw.cx + raw.rx > grid.cols ||
    raw.cy - raw.ry < 0 ||
    raw.cy + raw.ry > grid.rows
  ) {
    return `${where}: arc выходит за сетку`;
  }
  if (raw.closed && raw.width !== undefined && !allowV11) {
    return `${where}: width недопустим у closed arc`;
  }
  if (raw.width !== undefined) {
    if (
      typeof raw.width !== 'number' ||
      !Number.isFinite(raw.width) ||
      raw.width < SCENE_LIMITS.strokeWidthMin ||
      raw.width > SCENE_LIMITS.strokeWidthMax
    ) {
      return `${where}: arc.width вне диапазона`;
    }
  }
  return null;
}

/** Сцена v7 (вход): strict-проверка `arc`/v7-`path`/`groupId` и порталов; `matrix` запрещена. */
function validateSceneV7(value) {
  try {
    const parentProblem = validateSceneParentFields(value, SCENE_V7_VERSION);
    if (parentProblem) return parentProblem;
    if (sceneHasTextureField(value)) return 'texture не поддерживается';
    const v3Copy = { ...value, v: SCENE_V3_VERSION };
    delete v3Copy.chapterId;
    delete v3Copy.locationId;
    delete v3Copy.portals;
    const baseProblem = validateSceneV3(v3Copy, { allowV7: true });
    if (baseProblem) return baseProblem;
    return validateMigrationPortals(value);
  } catch (error) {
    return `внутренняя ошибка проверки сцены v7 (${error?.name ?? 'Error'})`;
  }
}

/**
 * Сцена v8 (вход шага 8→9): strict-проверка v7-геометрии, `matrix` на
 * фигурах/метках и порталов. Поля `texture` у v8 не было: запись с ним
 * отвергается (включая дочерние массивы), чтобы шаг 8→9 не терял выбор.
 */
function validateSceneV8(value) {
  try {
    const parentProblem = validateSceneParentFields(value, SCENE_V8_VERSION);
    if (parentProblem) return parentProblem;
    if (sceneHasTextureField(value)) return 'texture не поддерживается в v8';
    const v3Copy = { ...value, v: SCENE_V3_VERSION };
    delete v3Copy.chapterId;
    delete v3Copy.locationId;
    delete v3Copy.portals;
    const baseProblem = validateSceneV3(v3Copy, {
      allowV7: true,
      allowV8: true,
    });
    if (baseProblem) return baseProblem;
    return validateMigrationPortals(value, { allowV8: true });
  } catch (error) {
    return `внутренняя ошибка проверки сцены v8 (${error?.name ?? 'Error'})`;
  }
}

/**
 * Сцена v9 (вход шага 9→10): strict-проверка v8-геометрии и мира
 * (`matrix`/границы холста — по правилам v8), порталов и обязательной
 * `texture` (`off`/`soft`/`strong`). `texture` у примитивов/токенов/порталов
 * запрещена; `token.groupId` в v9 не существовал и отвергается.
 */
function validateSceneV9(value) {
  try {
    const parentProblem = validateSceneParentFields(value, SCENE_V9_VERSION);
    if (parentProblem) return parentProblem;
    if (
      typeof value.texture !== 'string' ||
      !SCENE_TEXTURES.has(value.texture)
    ) {
      return 'texture должен быть off | soft | strong';
    }
    if (textureInChildren(value)) {
      return 'texture допустима только у сцены';
    }
    const v3Copy = { ...value, v: SCENE_V3_VERSION };
    delete v3Copy.chapterId;
    delete v3Copy.locationId;
    delete v3Copy.portals;
    const baseProblem = validateSceneV3(v3Copy, {
      allowV7: true,
      allowV8: true,
      allowV9: true,
    });
    if (baseProblem) return baseProblem;
    return validateMigrationPortals(value, { allowV8: true });
  } catch (error) {
    return `внутренняя ошибка проверки сцены v9 (${error?.name ?? 'Error'})`;
  }
}

/**
 * Сцена v10 (вход шага 10→11): strict-проверка v9-полей (`texture`,
 * `matrix`/мир, порталы) плюс плоские однородные группы: `groupId` допустим
 * у примитивов и у токенов, но один id не может быть одновременно у обоих
 * видов; формат `grp_…` у токенов проверяется. `width` у rect/ellipse/
 * polygon/замкнутой arc в v10 не существовал и отвергается. `texture` у
 * примитивов/токенов/порталов запрещена.
 */
function validateSceneV10(value) {
  try {
    const parentProblem = validateSceneParentFields(value, SCENE_V10_VERSION);
    if (parentProblem) return parentProblem;
    if (
      typeof value.texture !== 'string' ||
      !SCENE_TEXTURES.has(value.texture)
    ) {
      return 'texture должен быть off | soft | strong';
    }
    if (textureInChildren(value)) {
      return 'texture допустима только у сцены';
    }
    const v3Copy = { ...value, v: SCENE_V3_VERSION };
    delete v3Copy.chapterId;
    delete v3Copy.locationId;
    delete v3Copy.portals;
    const baseProblem = validateSceneV3(v3Copy, {
      allowV7: true,
      allowV8: true,
      allowV9: true,
      allowV10: true,
    });
    if (baseProblem) return baseProblem;
    return validateMigrationPortals(value, { allowV8: true });
  } catch (error) {
    return `внутренняя ошибка проверки сцены v10 (${error?.name ?? 'Error'})`;
  }
}

/** Режимы замкнутой стены v12. */
const SCENE_WALL_MODES = new Set(['line', 'area']);

function scenePrimitiveClosed(raw) {
  if (!isRecord(raw) || raw.role !== 'wall') return false;
  if (raw.kind === 'rect' || raw.kind === 'ellipse' || raw.kind === 'polygon') {
    return true;
  }
  if (raw.kind === 'arc') return raw.closed === true;
  if (raw.kind === 'path') {
    return (
      Array.isArray(raw.contours) &&
      raw.contours.some(
        (contour) =>
          isRecord(contour) &&
          contour.closed === true &&
          Array.isArray(contour.segments) &&
          contour.segments.length > 0,
      )
    );
  }
  return false;
}

function sceneLegacyWallMode(raw) {
  if (!scenePrimitiveClosed(raw)) return undefined;
  if (raw.kind === 'rect') {
    return typeof raw.w === 'number' &&
      Number.isFinite(raw.w) &&
      typeof raw.h === 'number' &&
      Number.isFinite(raw.h) &&
      Math.min(raw.w, raw.h) <= 1.5
      ? 'area'
      : 'line';
  }
  if (raw.kind === 'ellipse') {
    return typeof raw.rx === 'number' &&
      Number.isFinite(raw.rx) &&
      typeof raw.ry === 'number' &&
      Number.isFinite(raw.ry) &&
      raw.rx <= 1.5 &&
      raw.ry <= 1.5
      ? 'area'
      : 'line';
  }
  return 'line';
}

function sceneHasWallMode(value) {
  return (
    Array.isArray(value?.primitives) &&
    value.primitives.some(
      (primitive) => isRecord(primitive) && primitive.wallMode !== undefined,
    )
  );
}

/** v11 → v12: каждой замкнутой стене явный режим по старой эвристике. */
function upgradeSceneV11ToV12(value) {
  const primitives = Array.isArray(value?.primitives)
    ? value.primitives.map((primitive) => {
        if (!isRecord(primitive)) return primitive;
        const mode = sceneLegacyWallMode(primitive);
        return mode === undefined
          ? primitive
          : { ...primitive, wallMode: mode };
      })
    : value?.primitives;
  return { ...value, v: SCENE_V12_VERSION, primitives };
}

/** Строгая проверка v12: поля v11 плюс wallMode только у замкнутой стены. */
function validateSceneV12(value) {
  const base = validateSceneV11({ ...value, v: SCENE_V11_VERSION });
  if (base) return base;
  if (!Array.isArray(value.primitives)) return 'primitives не массив';
  for (const [index, primitive] of value.primitives.entries()) {
    if (!isRecord(primitive)) continue;
    if (primitive.wallMode === undefined) continue;
    if (
      typeof primitive.wallMode !== 'string' ||
      !SCENE_WALL_MODES.has(primitive.wallMode)
    ) {
      return `primitives[${index}].wallMode должен быть line | area`;
    }
    if (!scenePrimitiveClosed(primitive)) {
      return `primitives[${index}].wallMode допустим только у замкнутой стены`;
    }
  }
  return null;
}

/**
 * Сцена v11 (цель): strict-проверка v10-полей (`texture`, `matrix`/мир,
 * порталы, однородные группы) плюс `width` 0.1…2 у всех фигур — в том числе
 * у rect/ellipse/polygon и замкнутой arc. `texture` у
 * примитивов/токенов/порталов запрещена.
 */
function validateSceneV11(value) {
  try {
    const parentProblem = validateSceneParentFields(value, SCENE_V11_VERSION);
    if (parentProblem) return parentProblem;
    if (
      typeof value.texture !== 'string' ||
      !SCENE_TEXTURES.has(value.texture)
    ) {
      return 'texture должен быть off | soft | strong';
    }
    if (textureInChildren(value)) {
      return 'texture допустима только у сцены';
    }
    const v3Copy = { ...value, v: SCENE_V3_VERSION };
    delete v3Copy.chapterId;
    delete v3Copy.locationId;
    delete v3Copy.portals;
    const baseProblem = validateSceneV3(v3Copy, {
      allowV7: true,
      allowV8: true,
      allowV9: true,
      allowV10: true,
      allowV11: true,
    });
    if (baseProblem) return baseProblem;
    return validateMigrationPortals(value, { allowV8: true });
  } catch (error) {
    return `внутренняя ошибка проверки сцены v11 (${error?.name ?? 'Error'})`;
  }
}

/**
 * `path` v6 (`points`/`closed`/`width`) → v7-контур с C-сегментами: та же
 * Catmull-Rom 1/6, что в `path-geometry.ts`. Открытая кривая — n−1 сегментов,
 * замкнутая — n с последним концом, равным старту. Остальные поля примитива
 * (роль, стиль, подпись, группа) сохраняются, `width` — только у открытой.
 */
function convertScenePathV6ToV7(raw) {
  const points = raw.points;
  const count = points.length;
  const closed = raw.closed === true;
  const segmentCount = closed ? count : count - 1;
  const segments = [];
  for (let index = 0; index < segmentCount; index += 1) {
    const p1 = points[index];
    const p2 = points[(index + 1) % count];
    const p0 = closed
      ? points[(index - 1 + count) % count]
      : points[Math.max(0, index - 1)];
    const p3 = closed
      ? points[(index + 2) % count]
      : points[Math.min(count - 1, index + 2)];
    segments.push({
      type: 'C',
      c1x: p1.x + (p2.x - p0.x) * SCENE_PATH_TENSION,
      c1y: p1.y + (p2.y - p0.y) * SCENE_PATH_TENSION,
      c2x: p2.x - (p3.x - p1.x) * SCENE_PATH_TENSION,
      c2y: p2.y - (p3.y - p1.y) * SCENE_PATH_TENSION,
      x: p2.x,
      y: p2.y,
    });
  }
  const { points: _points, closed: _closed, width, ...rest } = raw;
  return {
    ...rest,
    kind: 'path',
    fillRule: 'evenodd',
    contours: [
      {
        closed,
        start: { x: points[0].x, y: points[0].y },
        segments,
      },
    ],
    ...(!closed && width !== undefined ? { width } : {}),
  };
}

/**
 * Чистая форма v6 → v7 без ревизии и дат: конвертируются только `path`,
 * остальные примитивы копируются как есть. Вход обязан пройти
 * `validateSceneV6`/`validateSceneV5`; результат проверяет `validateSceneV7`.
 */
function upgradeSceneV6ToV7(value) {
  let pathsConverted = 0;
  let segmentsConverted = 0;
  const primitives = value.primitives.map((raw) => {
    if (!isRecord(raw) || raw.kind !== 'path') return raw;
    const converted = convertScenePathV6ToV7(raw);
    pathsConverted += 1;
    segmentsConverted += converted.contours[0].segments.length;
    return converted;
  });
  return {
    data: { ...value, v: SCENE_V7_VERSION, primitives },
    pathsConverted,
    segmentsConverted,
  };
}

/**
 * Чистая форма v7 → v8: меняется только версия, поля (включая `matrix`)
 * не добавляются и не переписываются. Вход обязан пройти `validateSceneV7`
 * (v7 без `matrix`/`texture`); результат проверяет `validateSceneV8`.
 */
function upgradeSceneV7ToV8(value) {
  return { ...value, v: SCENE_V8_VERSION };
}

/**
 * Чистая форма v8 → v9: добавляется только `texture: 'off'`; геометрия,
 * `matrix`, порталы, токены и родитель сохраняются. Вход обязан пройти
 * `validateSceneV8` (без `texture`); результат проверяет `validateSceneV9`.
 */
function upgradeSceneV8ToV9(value) {
  return { ...value, v: SCENE_V9_VERSION, texture: SCENE_MIGRATED_TEXTURE };
}

/**
 * Чистая форма v9 → v10: преобразование тождественное — меняется только
 * версия. `texture`, `matrix`, группы примитивов, порталы, токены, инициатива
 * и родитель переносятся как есть; вход обязан пройти `validateSceneV9`
 * (без `token.groupId`), результат проверяет `validateSceneV10`.
 */
function upgradeSceneV9ToV10(value) {
  return { ...value, v: SCENE_V10_VERSION };
}

/**
 * Чистая форма v10 → v11: преобразование тождественное — меняется только
 * версия. `texture`, `matrix`, группы примитивов и токенов, порталы, токены,
 * инициатива и родитель переносятся как есть; вход обязан пройти
 * `validateSceneV10` (без `width` у новых фигур), результат проверяет
 * `validateSceneV11`.
 */
function upgradeSceneV10ToV11(value) {
  return { ...value, v: SCENE_V11_VERSION };
}

/** Цепочка v9 → v10 → v11 без потери полей v9. */
function upgradeSceneV9ToV11(value) {
  return upgradeSceneV10ToV11(upgradeSceneV9ToV10(value));
}

/** Цепочка v8 → v9 → v10 → v11 без потери полей v8. */
function upgradeSceneV8ToV11(value) {
  return upgradeSceneV9ToV11(upgradeSceneV8ToV9(value));
}

/** Цепочка v7 → v8 → v9 → v10 → v11: `matrix` не появляется. */
function upgradeSceneV7ToV11(value) {
  return upgradeSceneV8ToV11(upgradeSceneV7ToV8(value));
}

/**
 * Кросс-файловая проверка порталов сцены-цели (v5–v11) в столе:
 * локация источника существует в `party.json`, цель есть среди сцен стола и
 * лежит в той же локации, не совпадает с источником. Возвращает первое
 * нарушение или `null`.
 */
function validateTargetPortalsInParty(value, sceneLocations, partyLocations) {
  if (
    (value.v !== SCENE_V5_VERSION &&
      value.v !== SCENE_V6_VERSION &&
      value.v !== SCENE_V7_VERSION &&
      value.v !== SCENE_V8_VERSION &&
      value.v !== SCENE_V9_VERSION &&
      value.v !== SCENE_V10_VERSION &&
      value.v !== SCENE_V11_VERSION &&
      value.v !== SCENE_V12_VERSION) ||
    !Array.isArray(value.portals) ||
    value.portals.length === 0
  ) {
    return null;
  }
  if (
    typeof value.locationId !== 'string' ||
    !partyLocations.has(value.locationId)
  ) {
    return 'локация сцены с порталами не найдена в party.json стола';
  }
  for (const [index, portal] of value.portals.entries()) {
    if (portal.targetSceneId === value.id) {
      return `portals[${index}]: портал ведёт в саму сцену`;
    }
    if (!sceneLocations.has(portal.targetSceneId)) {
      return `portals[${index}]: цель ${portal.targetSceneId} не найдена среди сцен стола`;
    }
    if (sceneLocations.get(portal.targetSceneId) !== value.locationId) {
      return `portals[${index}]: цель ${portal.targetSceneId} не в той же локации`;
    }
  }
  return null;
}

/**
 * Папка сцены v3 после trim: пустая или пробельная — сцены без главы.
 * Вызывается после `validateSceneV3`, поэтому тип и длина уже проверены.
 */
function sceneFolderOf(value) {
  if (!isRecord(value)) return undefined;
  const raw = value.folder;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed === '' ? undefined : trimmed;
}

// ── профиль: 8 → 9 ──────────────────────────────────────────────────────────

function convertProfile(raw, context) {
  if (!isRecord(raw)) throw new UpgradeError('профиль не объект');
  const version = raw.schemaVersion;
  if (version === PROFILE_TARGET_VERSION) {
    return { type: 'noop', version };
  }
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    throw new UpgradeError('schemaVersion профиля отсутствует или нечисловая');
  }
  if (version < PROFILE_INPUT_VERSION) {
    throw new UpgradeError(
      `версия профиля ${version} ниже входной 0.48 (${PROFILE_INPUT_VERSION}); сначала обновите до 0.48`,
    );
  }
  if (version > PROFILE_TARGET_VERSION) {
    throw new UpgradeError(
      `версия профиля ${version} новее поддерживаемой ${PROFILE_TARGET_VERSION}`,
    );
  }
  if (version !== PROFILE_INPUT_VERSION) {
    throw new UpgradeError(
      `версия профиля ${version} не является входной 0.48 (${PROFILE_INPUT_VERSION})`,
    );
  }

  if (typeof raw.uid !== 'string' || !isUid(raw.uid)) {
    throw new UpgradeError('uid профиля отсутствует или не UUID');
  }
  if (!context.shadow && raw.uid !== context.dirUid) {
    throw new UpgradeError('uid в user.json не совпадает с именем каталога');
  }

  const next = { ...raw };
  const removedFields = [];

  // 1. Логин: username, а при его отсутствии — email (нормализация normalizeLogin).
  const rawUsername = typeof next.username === 'string' ? next.username : '';
  let login = normalizeLogin(rawUsername);
  let emailToUsername = false;
  let usernameNormalized = false;
  if (!login && typeof next.email === 'string' && next.email.trim() !== '') {
    const fromEmail = normalizeLogin(next.email);
    if (fromEmail) {
      login = fromEmail;
      next.username = fromEmail;
      emailToUsername = true;
    }
  }
  if (!login) {
    throw new UpgradeError('нет логина: ни username, ни email');
  }
  if (!emailToUsername) {
    if (next.username !== login) {
      usernameNormalized = true;
      next.username = login;
    }
  }

  // 2. Legacy-поля провенанса и старый email.
  for (const field of PROFILE_LEGACY_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(next, field)) {
      delete next[field];
      removedFields.push(field);
    }
  }

  // 3. Креды: passwordHash не трогаем (sha256/scrypt как есть).
  if (typeof next.passwordHash !== 'string' || next.passwordHash === '') {
    context.addWarning(
      context.relPath,
      'нет passwordHash — вход по паролю не настроен',
    );
  }

  // 4. recoveryPhrase: plaintext → scrypt; scrypt не трогаем.
  let hashedRecoveryPhrase = false;
  let recoverySkipped = false;
  if (next.recoveryPhrase !== undefined && next.recoveryPhrase !== null) {
    if (typeof next.recoveryPhrase !== 'string') {
      throw new UpgradeError('recoveryPhrase не строка');
    }
    if (next.recoveryPhrase !== '') {
      if (next.recoveryPhrase.startsWith('scrypt$')) {
        recoverySkipped = true;
      } else {
        next.recoveryPhrase = hashRecoveryPhrase(next.recoveryPhrase);
        hashedRecoveryPhrase = true;
      }
    }
  }

  // 5. Дозаполнить обязательные поля шаблона v9 (как normalizeStoredUser) и
  //    обновить служебные даты. Значения существующих полей не перетираем.
  const defaultsFilled = [];
  if (typeof next.displayName !== 'string' || !next.displayName.trim()) {
    next.displayName = defaultDisplayName(login || raw.uid);
    defaultsFilled.push('displayName');
  }
  if (next.role !== 'admin' && next.role !== 'user') {
    next.role = 'user';
    defaultsFilled.push('role');
  }
  if (typeof next.isBlocked !== 'boolean') {
    next.isBlocked = false;
    defaultsFilled.push('isBlocked');
  }
  if (!next.createdAt) {
    next.createdAt = context.mtimeIso;
    defaultsFilled.push('createdAt');
  }
  if (typeof next.emailOtpEnabled !== 'boolean') {
    next.emailOtpEnabled = false;
    defaultsFilled.push('emailOtpEnabled');
  }
  next.schemaVersion = PROFILE_TARGET_VERSION;
  next.updatedAt = context.nowIso;

  return {
    type: 'change',
    data: next,
    fromVersion: PROFILE_INPUT_VERSION,
    toVersion: PROFILE_TARGET_VERSION,
    details: {
      removedFields,
      emailToUsername,
      usernameNormalized,
      hashedRecoveryPhrase,
      recoveryPreserved: recoverySkipped,
      defaultsFilled,
      backup: `${context.relPath}.bak`,
    },
  };
}

// ── листы: 3/10/8/4 → 4/11/9/5 ──────────────────────────────────────────────

/** Legacy-выборы DH1: advancedPath/alternatePath → { forkId: nodeId }. */
function legacyRankChoices(careerPath, advancedPath, alternatePath) {
  const table =
    typeof careerPath === 'string'
      ? DH1_LEGACY_RANK_CHOICES[careerPath]
      : undefined;
  const choices = {};
  if (!table) return choices;
  if (typeof advancedPath === 'string' && table.advanced[advancedPath]) {
    const [forkId, nodeId] = table.advanced[advancedPath];
    choices[forkId] = nodeId;
  }
  if (typeof alternatePath === 'string' && table.alternate[alternatePath]) {
    const [forkId, nodeId] = table.alternate[alternatePath];
    choices[forkId] = nodeId;
  }
  return choices;
}

function convertSheet(raw, context) {
  if (!isRecord(raw)) throw new UpgradeError('лист не объект');

  const declared = raw.systemId;
  if (typeof declared !== 'string' || declared.trim() === '') {
    throw new UpgradeError('нет systemId — лист не классифицируется');
  }
  const systemId = declared;
  const spec = SHEET_VERSIONS[systemId];
  if (!spec) {
    throw new UpgradeError(
      `неизвестный systemId «${safeText(systemId)}» — вход только 0.48`,
    );
  }

  const version = raw.schemaVersion;
  if (version === spec.target) {
    return { type: 'noop', version, systemId };
  }
  if (version === spec.input) {
    // ниже — преобразование
  } else if (typeof version !== 'number' || !Number.isInteger(version)) {
    throw new UpgradeError('schemaVersion листа отсутствует или нечисловая');
  } else if (version < spec.input) {
    throw new UpgradeError(
      `schemaVersion ${version} ниже входной 0.48 (${spec.input}); сначала обновите до 0.48`,
    );
  } else if (version > spec.target) {
    throw new UpgradeError(
      `schemaVersion ${version} новее поддерживаемой ${spec.target}`,
    );
  } else {
    throw new UpgradeError(
      `schemaVersion ${version} не является входной 0.48 (${spec.input})`,
    );
  }

  const next = { ...raw };
  const removedFields = [];
  for (const field of SHEET_LEGACY_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(next, field)) {
      delete next[field];
      removedFields.push(field);
    }
  }

  let rankChoicesDetails = null;
  if (systemId === 'dh1') {
    const careerPath = next.careerPath;
    const advancedPath = next.advancedPath;
    const alternatePath = next.alternatePath;
    const legacy = legacyRankChoices(careerPath, advancedPath, alternatePath);
    let droppedNonString = 0;
    const existing = {};
    if (isRecord(next.rankChoices)) {
      for (const [forkId, nodeId] of Object.entries(next.rankChoices)) {
        if (typeof nodeId === 'string') existing[forkId] = nodeId;
        else droppedNonString += 1;
      }
    } else if (next.rankChoices !== undefined) {
      context.addWarning(
        context.relPath,
        'rankChoices не объект — заменён картой из legacy-путей',
      );
    }
    // Как migrateDh1V8toV9: сначала legacy, затем существующая карта
    // перекрывает (осознанный выбор не перетирается).
    const merged = { ...legacy };
    for (const [forkId, nodeId] of Object.entries(existing)) {
      merged[forkId] = nodeId;
    }
    const transferred = Object.keys(legacy).filter(
      (forkId) => merged[forkId] === legacy[forkId],
    ).length;
    if (droppedNonString > 0) {
      context.addWarning(
        context.relPath,
        `rankChoices: отброшено нестроковых значений — ${droppedNonString}`,
      );
    }
    next.rankChoices = merged;
    rankChoicesDetails = {
      transferred,
      keptExisting: Object.keys(existing).length,
      total: Object.keys(merged).length,
    };
    for (const field of DH1_LEGACY_PATH_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(next, field)) {
        delete next[field];
        removedFields.push(field);
      }
    }
  }

  const revFrom = readRevisionField(raw);
  const revTo = revFrom + 1;
  next.schemaVersion = spec.target;
  next.rev = revTo;

  // Контроль результата: legacy-полей нет, версия/редакция на месте.
  for (const field of SHEET_LEGACY_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(next, field)) {
      throw new UpgradeError(`результат всё ещё содержит legacy-поле ${field}`);
    }
  }
  if (systemId === 'dh1') {
    if (!isRecord(next.rankChoices)) {
      throw new UpgradeError('результат DH1 без карты rankChoices');
    }
    for (const [forkId, nodeId] of Object.entries(next.rankChoices)) {
      if (typeof nodeId !== 'string') {
        throw new UpgradeError(`rankChoices[${safeText(forkId)}] не строка`);
      }
    }
  }
  if (next.schemaVersion !== spec.target || next.systemId !== systemId) {
    throw new UpgradeError('результат не прошёл проверку версии/редакции');
  }

  return {
    type: 'change',
    data: next,
    fromVersion: spec.input,
    toVersion: spec.target,
    details: {
      removedFields,
      rankChoices: rankChoicesDetails,
      revFrom,
      revTo,
      backup: `${context.relPath}.bak`,
    },
  };
}

// ── столы: 1/2 → 3, главы и очистка invite/display ──────────────────────────

function isValidInviteRecord(value) {
  return (
    isRecord(value) &&
    typeof value.hash === 'string' &&
    HEX64_RE.test(value.hash) &&
    isValidDate(value.createdAt) &&
    isValidDate(value.expiresAt) &&
    isNonNegativeInt(value.uses) &&
    Number.isInteger(value.maxUses) &&
    value.maxUses >= 1 &&
    value.maxUses <= 50
  );
}

function isValidDisplayRecord(value) {
  if (!isRecord(value)) return false;
  if (typeof value.hash !== 'string' || !HEX64_RE.test(value.hash))
    return false;
  if (!isValidDate(value.createdAt)) return false;
  if (
    value.expiresAt !== null &&
    value.expiresAt !== undefined &&
    !isValidDate(value.expiresAt)
  ) {
    return false;
  }
  return true;
}

/** Общие проверки полей party.json (v1 и v2), без invite/display/initiative. */
function validatePartyBase(raw) {
  if (!isRecord(raw)) return 'не объект';
  if (!isPartyId(raw.id)) return 'id не p_…';
  if (!isUid(raw.ownerUid)) return 'ownerUid не uid';
  if (typeof raw.name !== 'string' || !raw.name.trim())
    return 'name обязателен';
  if (raw.name.trim().length > 80) return 'name длиннее лимита';
  if (raw.description !== undefined) {
    if (typeof raw.description !== 'string') return 'description не строка';
    if (raw.description.length > 500) return 'description длиннее лимита';
  }
  if (typeof raw.systemId !== 'string' || !raw.systemId.trim()) {
    return 'systemId обязателен';
  }
  if (raw.systemId.trim().length > 64) return 'systemId длиннее лимита';
  if (!isValidDate(raw.createdAt) || !isValidDate(raw.updatedAt)) {
    return 'даты стола невалидны';
  }
  if (!isNonNegativeInt(raw.rev)) return 'rev невалиден';
  if (!isNonNegativeInt(raw.grantsRev)) return 'grantsRev невалиден';
  if (raw.scenesRev !== undefined && !isNonNegativeInt(raw.scenesRev)) {
    return 'scenesRev невалиден';
  }
  if (raw.activeSceneId !== undefined && !isSceneId(raw.activeSceneId)) {
    return 'activeSceneId невалиден';
  }
  if (raw.sceneOrder !== undefined) {
    if (!Array.isArray(raw.sceneOrder)) return 'sceneOrder не массив';
    for (const id of raw.sceneOrder) {
      if (!isSceneId(id)) return 'sceneOrder содержит невалидный id';
    }
  }
  if (!Array.isArray(raw.members) || raw.members.length === 0) {
    return 'members пуст или не массив';
  }
  const memberIds = new Set();
  const memberUids = new Set();
  let ownerIsGm = false;
  for (const [index, member] of raw.members.entries()) {
    const where = `участник #${index + 1}`;
    if (!isRecord(member)) return `${where}: не объект`;
    if (!isMemberId(member.id)) return `${where}: id невалиден`;
    if (!isUid(member.uid)) return `${where}: uid невалиден`;
    if (member.role !== 'gm' && member.role !== 'player') {
      return `${where}: role невалиден`;
    }
    if (typeof member.displayName !== 'string' || !member.displayName.trim()) {
      return `${where}: displayName обязателен`;
    }
    if (member.displayName.trim().length > 80) {
      return `${where}: displayName длиннее лимита`;
    }
    if (!isValidDate(member.joinedAt)) return `${where}: joinedAt невалиден`;
    if (memberIds.has(member.id) || memberUids.has(member.uid)) {
      return `${where}: дубль id/uid`;
    }
    memberIds.add(member.id);
    memberUids.add(member.uid);
    if (member.uid === raw.ownerUid && member.role === 'gm') ownerIsGm = true;
  }
  if (!ownerIsGm) return 'владелец не является gm';
  if (raw.grants !== undefined && !Array.isArray(raw.grants)) {
    return 'grants не массив';
  }
  if (Array.isArray(raw.grants)) {
    for (const [index, grant] of raw.grants.entries()) {
      const where = `грант #${index + 1}`;
      if (!isRecord(grant)) return `${where}: не объект`;
      if (!isGrantId(grant.id)) return `${where}: id невалиден`;
      if (!memberIds.has(grant.memberId)) {
        return `${where}: memberId не из состава`;
      }
      if (!isSafeId(grant.characterId)) {
        return `${where}: characterId невалиден`;
      }
      if (grant.mode !== 'sheet' && grant.mode !== 'summary') {
        return `${where}: mode невалиден`;
      }
      if (grant.kind !== 'pc' && grant.kind !== 'npc') {
        return `${where}: kind невалиден`;
      }
      if (!isValidDate(grant.updatedAt)) return `${where}: updatedAt невалиден`;
    }
  }
  return null;
}

/** Вход v2/v3: invite/display уже baseline-формата, битые записи — ошибка. */
function validatePartyInviteDisplay(raw) {
  if (
    raw.invite !== undefined &&
    raw.invite !== null &&
    !isValidInviteRecord(raw.invite)
  ) {
    return 'invite невалиден';
  }
  if (
    raw.display !== undefined &&
    raw.display !== null &&
    !isValidDisplayRecord(raw.display)
  ) {
    return 'display невалиден';
  }
  return null;
}

/**
 * Стол v3: базовые поля, главы и локации. Локации проверяются структурно:
 * пустой список — штатный результат миграции, но и непустой валидный layout
 * (глава существует, сетка/фон/позиции корректны) не должен отвергаться,
 * иначе `data:upgrade` перестанет быть no-op для данных следующих этапов.
 */
function validatePartyV3(raw) {
  if (!isRecord(raw)) return 'не объект';
  if (raw.v !== PARTY_V3_VERSION) return 'v != 3';
  const baseProblem = validatePartyBase(raw);
  if (baseProblem) return baseProblem;
  const extrasProblem = validatePartyInviteDisplay(raw);
  if (extrasProblem) return extrasProblem;

  if (!Array.isArray(raw.chapters)) return 'chapters не массив';
  if (raw.chapters.length > SCENE_LIMITS.chaptersPerParty) {
    return `глав больше лимита ${SCENE_LIMITS.chaptersPerParty}`;
  }
  const chapterIds = new Set();
  for (const [index, chapter] of raw.chapters.entries()) {
    const where = `глава #${index + 1}`;
    if (!isRecord(chapter)) return `${where}: не объект`;
    if (!isChapterId(chapter.id)) return `${where}: id невалиден`;
    if (chapterIds.has(chapter.id)) return `${where}: дублирующийся id`;
    chapterIds.add(chapter.id);
    if (typeof chapter.name !== 'string' || !chapter.name.trim()) {
      return `${where}: name обязателен`;
    }
    if (chapter.name.trim().length > SCENE_LIMITS.chapterNameChars) {
      return `${where}: name длиннее лимита`;
    }
    if (!isNonNegativeInt(chapter.order)) return `${where}: order невалиден`;
    if (!isValidDate(chapter.createdAt) || !isValidDate(chapter.updatedAt)) {
      return `${where}: даты невалидны`;
    }
  }

  if (!Array.isArray(raw.locations)) return 'locations не массив';
  if (raw.locations.length > SCENE_LIMITS.locationsPerParty) {
    return `локаций больше лимита ${SCENE_LIMITS.locationsPerParty}`;
  }
  const locationIds = new Set();
  for (const [index, location] of raw.locations.entries()) {
    const where = `локация #${index + 1}`;
    if (!isRecord(location)) return `${where}: не объект`;
    if (!isLocationId(location.id)) return `${where}: id невалиден`;
    if (locationIds.has(location.id)) return `${where}: дублирующийся id`;
    locationIds.add(location.id);
    if (!isChapterId(location.chapterId)) {
      return `${where}: chapterId невалиден`;
    }
    if (!chapterIds.has(location.chapterId)) {
      return `${where}: chapterId не найден среди глав`;
    }
    if (typeof location.name !== 'string' || !location.name.trim()) {
      return `${where}: name обязателен`;
    }
    if (location.name.trim().length > SCENE_LIMITS.locationNameChars) {
      return `${where}: name длиннее лимита`;
    }
    if (!isNonNegativeInt(location.order)) return `${where}: order невалиден`;
    const grid = location.grid;
    if (!isRecord(grid)) return `${where}: grid не объект`;
    if (!SCENE_UNITS.has(grid.unit)) {
      return `${where}: grid.unit не поддерживается`;
    }
    if (
      !Number.isInteger(grid.size) ||
      grid.size < SCENE_LIMITS.cellSizeMin ||
      grid.size > SCENE_LIMITS.cellSizeMax
    ) {
      return `${where}: grid.size вне диапазона`;
    }
    if (!SCENE_BACKGROUNDS.has(location.background)) {
      return `${where}: background не поддерживается`;
    }
    if (!Array.isArray(location.scenes)) return `${where}: scenes не массив`;
    if (location.scenes.length > SCENE_LIMITS.scenesPerLocation) {
      return `${where}: сцен больше лимита ${SCENE_LIMITS.scenesPerLocation}`;
    }
    const placedSceneIds = new Set();
    for (const [placementIndex, placement] of location.scenes.entries()) {
      const pwhere = `${where}, расстановка #${placementIndex + 1}`;
      if (!isRecord(placement)) return `${pwhere}: не объект`;
      if (!isSceneId(placement.sceneId)) return `${pwhere}: sceneId невалиден`;
      if (placedSceneIds.has(placement.sceneId)) {
        return `${pwhere}: дублирующийся sceneId`;
      }
      placedSceneIds.add(placement.sceneId);
      if (!isNonNegativeInt(placement.x) || !isNonNegativeInt(placement.y)) {
        return `${pwhere}: x/y невалидны`;
      }
    }
    if (!isValidDate(location.createdAt) || !isValidDate(location.updatedAt)) {
      return `${where}: даты невалидны`;
    }
  }
  return null;
}

/**
 * Стол v4 (цель): структура v3 плюс обязательный холст `cols`/`rows` у каждой
 * локации. Замороженный v3-валидатор проверяет форму глав/локаций без холста,
 * поэтому v4 = v3-копия без `cols`/`rows` + диапазон холста. Размещение сцен
 * в холсте проверяет сканер по сценам стола (валидатор не видит их размеров).
 */
function validatePartyV4(raw) {
  if (!isRecord(raw)) return 'не объект';
  if (raw.v !== PARTY_V4_VERSION) return 'v != 4';
  if (!Array.isArray(raw.chapters)) return 'chapters не массив';
  if (!Array.isArray(raw.locations)) return 'locations не массив';
  const v3Shape = {
    ...raw,
    v: PARTY_V3_VERSION,
    locations: raw.locations.map((location) => {
      if (!isRecord(location)) return location;
      const { cols: _cols, rows: _rows, ...rest } = location;
      return rest;
    }),
  };
  const v3Problem = validatePartyV3(v3Shape);
  if (v3Problem) return v3Problem;
  for (const [index, location] of raw.locations.entries()) {
    const where = `локация #${index + 1}`;
    if (
      !isLocationCanvasSize(location.cols) ||
      !isLocationCanvasSize(location.rows)
    ) {
      return `${where}: cols/rows холста вне диапазона ${LOCATION_CANVAS_MIN}…${LOCATION_CANVAS_MAX}`;
    }
  }
  return null;
}

/**
 * Стол v5 (цель): v4 плюс обязательный флаг `visibleToPlayers` у каждой
 * локации. Замороженный v4-валидатор проверяет форму без флага, поэтому v5 =
 * v4-проверка (без `cols`/`rows`/`visibleToPlayers`) + булев флаг.
 */
function validatePartyV5(raw) {
  if (!isRecord(raw)) return 'не объект';
  if (raw.v !== PARTY_V5_VERSION) return 'v != 5';
  if (!Array.isArray(raw.chapters)) return 'chapters не массив';
  if (!Array.isArray(raw.locations)) return 'locations не массив';
  const v4Shape = {
    ...raw,
    v: PARTY_V4_VERSION,
    locations: raw.locations.map((location) => {
      if (!isRecord(location)) return location;
      const { visibleToPlayers: _visible, ...rest } = location;
      return rest;
    }),
  };
  const v4Problem = validatePartyV4(v4Shape);
  if (v4Problem) return v4Problem;
  for (const [index, location] of raw.locations.entries()) {
    if (!isRecord(location)) continue;
    if (typeof location.visibleToPlayers !== 'boolean') {
      return `локация #${index + 1}: visibleToPlayers должен быть boolean`;
    }
  }
  return null;
}

/** Проверка версии стола до разбора: 1–4 — вход, 5 — цель, прочее — ошибка. */
function partyVersionProblem(version) {
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    return 'версия стола отсутствует или нечисловая';
  }
  if (version < PARTY_INPUT_VERSIONS[0]) {
    return `версия стола ${version} ниже входной 0.48 (${PARTY_INPUT_VERSIONS[0]})`;
  }
  if (version > PARTY_TARGET_VERSION) {
    return `версия стола ${version} новее поддерживаемой ${PARTY_TARGET_VERSION}`;
  }
  if (
    version !== PARTY_TARGET_VERSION &&
    !PARTY_INPUT_VERSIONS.includes(version)
  ) {
    return `версия стола ${version} не поддерживается`;
  }
  return null;
}

function convertParty(raw, context) {
  if (!isRecord(raw)) throw new UpgradeError('party.json не объект');
  const version = raw.v;
  if (version === PARTY_TARGET_VERSION) return { type: 'noop', version };
  const versionProblem = partyVersionProblem(version);
  if (versionProblem) throw new UpgradeError(versionProblem);

  const baseProblem = validatePartyBase(raw);
  if (baseProblem) {
    throw new UpgradeError(`party.json v${version} невалиден: ${baseProblem}`);
  }

  // Главы строятся из папок сцен до конвертации: для v1/v2 это новые главы
  // в порядке сцен; для v3 (частичный повтор) — уже существующие.
  let chapters = Array.isArray(context.chapters) ? context.chapters : [];
  const next = { ...raw };
  const removedFields = [];
  let inviteStatus = 'untouched';
  let displayStatus = 'untouched';
  let locations = [];
  let chaptersCreated = 0;

  if (version === PARTY_V3_VERSION) {
    // v3 — вход 0.52: локации уже есть, им нужен только холст. Его считает
    // сканер по сценам стола (`context.locations`): сам валидатор v3 размеров
    // сцен не знает.
    const v3Problem = validatePartyV3(raw);
    if (v3Problem) {
      throw new UpgradeError(`party.json v3 невалиден: ${v3Problem}`);
    }
    locations = (Array.isArray(context.locations) ? context.locations : []).map(
      (location) =>
        isRecord(location)
          ? { ...location, visibleToPlayers: false }
          : location,
    );
  } else if (version === PARTY_V4_VERSION) {
    // v4 — вход 0.57: локации уже с холстом, добавляем только флаг видимости
    // (по умолчанию скрыт, как у сцен) и поднимаем версию.
    const v4Problem = validatePartyV4(raw);
    if (v4Problem) {
      throw new UpgradeError(`party.json v4 невалиден: ${v4Problem}`);
    }
    chapters = Array.isArray(raw.chapters) ? raw.chapters : [];
    locations = raw.locations.map((location) => ({
      ...location,
      visibleToPlayers: false,
    }));
  } else if (version === 1) {
    // Классификация invite/display: производные от ключа инстанса сохраняются,
    // остальные (старые случайные/битые) очищаются. Без ключа не угадываем.
    const needsKey = [];
    const rawInvite = raw.invite;
    if (isValidInviteRecord(rawInvite)) needsKey.push('invite');
    const rawDisplay = raw.display;
    if (isValidDisplayRecord(rawDisplay)) needsKey.push('display');
    if (
      needsKey.length > 0 &&
      (!context.keys.inviteKey || !context.keys.displayKey)
    ) {
      throw new UpgradeError(
        `${NO_KEY_MESSAGE}${context.keys.readError ? ` (чтение .session-secret: ${context.keys.readError})` : ''}`,
      );
    }

    inviteStatus = 'none';
    if (rawInvite !== undefined && rawInvite !== null) {
      if (isValidInviteRecord(rawInvite)) {
        const expected = derivedInviteHash(
          context.keys.inviteKey,
          raw.id,
          rawInvite.createdAt,
        );
        inviteStatus = expected === rawInvite.hash ? 'kept' : 'cleared';
      } else {
        inviteStatus = 'cleared';
      }
    }

    displayStatus = 'none';
    if (rawDisplay !== undefined && rawDisplay !== null) {
      if (isValidDisplayRecord(rawDisplay)) {
        const expected = derivedDisplayHash(
          context.keys.displayKey,
          raw.id,
          rawDisplay.createdAt,
        );
        displayStatus = expected === rawDisplay.hash ? 'kept' : 'cleared';
      } else {
        displayStatus = 'cleared';
      }
    }

    if (
      needsKey.length > 0 &&
      inviteStatus !== 'kept' &&
      displayStatus !== 'kept'
    ) {
      // Ключ мог не совпасть (смена секрета) или все записи старые: отличить
      // одно от другого по хэшу нельзя, поэтому честно предупреждаем оператора.
      context.addWarning(
        context.relPath,
        'ключ не подтверждён: ни одна invite/display-запись не совпала с производной; ' +
          'не-производные записи очищены — проверьте --invite-key/DCS_INVITE_KEY/.session-secret',
      );
    }

    if (Object.prototype.hasOwnProperty.call(next, 'initiative')) {
      delete next.initiative;
      removedFields.push('initiative');
    }
    next.invite = inviteStatus === 'kept' ? rawInvite : null;
    if (displayStatus === 'kept') {
      next.display = rawDisplay;
    } else {
      delete next.display;
    }
    chaptersCreated = chapters.length;
  } else {
    // v2: записи invite/display уже baseline-формата и не пересчитываются.
    const extrasProblem = validatePartyInviteDisplay(raw);
    if (extrasProblem) {
      throw new UpgradeError(`party.json v2 невалиден: ${extrasProblem}`);
    }
    if (next.invite === undefined) next.invite = null;
    chaptersCreated = chapters.length;
  }

  next.v = PARTY_TARGET_VERSION;
  next.chapters = chapters;
  next.locations = locations;
  const revFrom = readRevisionField(raw);
  const revTo = revFrom + 1;
  next.rev = revTo;
  next.updatedAt = context.nowIso;

  const resultProblem = validatePartyV5(next);
  if (resultProblem) {
    throw new UpgradeError(`результат party v5 невалиден: ${resultProblem}`);
  }
  if (next.invite !== null && !isValidInviteRecord(next.invite)) {
    throw new UpgradeError('результат party v5: invite невалиден');
  }
  if (
    next.display !== undefined &&
    next.display !== null &&
    !isValidDisplayRecord(next.display)
  ) {
    throw new UpgradeError('результат party v5: display невалиден');
  }

  return {
    type: 'change',
    data: next,
    fromVersion: version,
    toVersion: PARTY_TARGET_VERSION,
    details: {
      removedFields,
      invite: inviteStatus,
      display: displayStatus,
      revFrom,
      revTo,
      chaptersCreated,
      chaptersTotal: chapters.length,
      locationsTotal: locations.length,
      locationsResized: version === PARTY_V3_VERSION ? locations.length : 0,
      locationsVisibilitySet: locations.length,
      backup: `${context.relPath}.bak`,
    },
  };
}

// ── контекст отчёта ─────────────────────────────────────────────────────────

function createContext(options) {
  return {
    mode: options.mode,
    auto: options.mode === 'auto',
    dataDir: options.dataDir,
    nowIso: new Date().toISOString(),
    keys: null,
    lock: { state: 'absent' },
    counts: {
      profiles: { scanned: 0, changed: 0, unchanged: 0 },
      characters: { scanned: 0, changed: 0, unchanged: 0 },
      scenes: { scanned: 0, changed: 0, unchanged: 0 },
      parties: { scanned: 0, changed: 0, unchanged: 0 },
      docs: { checked: 0, unchanged: 0 },
      invites: { checked: 0, unchanged: 0 },
      shares: { checked: 0, unchanged: 0 },
      historyMarkers: 0,
      bakFiles: 0,
      changes: 0,
      applied: 0,
      skipped: 0,
      warnings: 0,
      errors: 0,
    },
    changes: [],
    noops: [],
    skipped: [],
    warnings: [],
    errors: [],
    backup: null,
  };
}

function addError(context, relPath, message) {
  context.errors.push({ path: relPath, message });
}

function addWarning(context, relPath, message) {
  context.warnings.push({ path: relPath, message });
}

function addSkip(context, relPath, reason) {
  context.skipped.push({ path: relPath, reason });
}

function addNoop(context, kind, relPath, version) {
  context.noops.push({ kind, path: relPath, version });
  if (kind === 'profile') context.counts.profiles.unchanged += 1;
  else if (kind === 'character') context.counts.characters.unchanged += 1;
  else if (kind === 'scene') context.counts.scenes.unchanged += 1;
  else if (kind === 'party') context.counts.parties.unchanged += 1;
}

function addChange(context, entry) {
  context.changes.push(entry);
  if (entry.kind === 'profile') context.counts.profiles.changed += 1;
  else if (entry.kind === 'character') context.counts.characters.changed += 1;
  else if (entry.kind === 'scene') context.counts.scenes.changed += 1;
  else if (entry.kind === 'party') context.counts.parties.changed += 1;
}

function countScanned(context, kind) {
  context.counts[kind].scanned += 1;
}

// ── обход data-dir (только чтение) ──────────────────────────────────────────

function relPathOf(context, absPath) {
  return path.relative(context.dataDir, absPath).split(path.sep).join('/');
}

function skipReasonFor(name, isDirectory) {
  if (name.endsWith('.bak')) return '*.bak — резервная копия';
  if (name.endsWith('.tmp')) return '*.tmp — временный файл';
  if (name === 'meta.json' || name.endsWith('.meta.json')) {
    return 'метаданные корзины — не изменяются';
  }
  if (SKIP_DIR_NAMES.has(name) && isDirectory) {
    return 'служебный каталог — не изменяется';
  }
  if (SKIP_FILE_NAMES.has(name)) {
    return 'секрет/служебный файл — не изменяется';
  }
  return 'вне схемы данных — пропущено';
}

function isSkippedName(name) {
  return (
    name.endsWith('.bak') ||
    name.endsWith('.tmp') ||
    name === 'meta.json' ||
    name.endsWith('.meta.json') ||
    SKIP_FILE_NAMES.has(name) ||
    SKIP_DIR_NAMES.has(name)
  );
}

async function readdirSorted(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  return [...entries].sort((left, right) =>
    left.name.localeCompare(right.name),
  );
}

/** Прочитать JSON; ошибки чтения/разбора — в отчёт, без содержимого файла. */
async function loadJson(context, absPath) {
  const relPath = relPathOf(context, absPath);
  let raw;
  let stat;
  try {
    raw = await fs.readFile(absPath, 'utf8');
    stat = await fs.stat(absPath);
  } catch (error) {
    addError(
      context,
      relPath,
      `не удалось прочитать файл${error?.code ? ` (${error.code})` : ''}`,
    );
    return null;
  }
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    addError(context, relPath, 'файл не является валидным JSON');
    return null;
  }
  return { value, stat, relPath };
}

function historyMarkerLine(nowIso) {
  const nowMs = Date.parse(nowIso);
  return JSON.stringify({
    v: HISTORY_FORMAT_VERSION,
    id: `${nowMs.toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
    at: nowIso,
    source: 'migration',
    changes: [],
    summary: { changed: 0, added: 0, removed: 0, bulk: 0 },
  });
}

async function planProfile(context, absPath, meta) {
  countScanned(context, 'profiles');
  const loaded = await loadJson(context, absPath);
  if (!loaded) return;
  const { value, stat, relPath } = loaded;
  if (!isRecord(value)) {
    addError(context, relPath, 'user.json не объект');
    return;
  }
  try {
    const result = convertProfile(value, {
      relPath,
      dirUid: meta.dirUid,
      shadow: meta.shadow,
      mtimeIso: stat.mtime.toISOString(),
      nowIso: context.nowIso,
      addWarning: (rel, message) => addWarning(context, rel, message),
    });
    if (result.type === 'noop') {
      addNoop(context, 'profile', relPath, result.version);
      return;
    }
    addChange(context, {
      kind: 'profile',
      path: relPath,
      absPath,
      data: result.data,
      fromVersion: result.fromVersion,
      toVersion: result.toVersion,
      details: result.details,
      applied: false,
    });
  } catch (error) {
    addError(context, relPath, error?.message ?? 'профиль не преобразован');
  }
}

async function planCharacter(context, absPath, meta) {
  countScanned(context, 'characters');
  const loaded = await loadJson(context, absPath);
  if (!loaded) return;
  const { value, relPath } = loaded;
  if (!isRecord(value)) {
    addError(context, relPath, 'лист не объект');
    return;
  }
  try {
    const result = convertSheet(value, {
      relPath,
      addWarning: (rel, message) => addWarning(context, rel, message),
    });
    if (result.type === 'noop') {
      addNoop(context, 'character', relPath, result.version);
      return;
    }

    // Маркер migration: в активном аккаунте дописывается всегда (каталог
    // history создаётся при необходимости), в тени `.trash/users` — только
    // если каталог history/ тени уже существует; иначе строка отчёта.
    let historyPlan = null;
    let historySkippedReason = null;
    if (!isSafeId(meta.characterId)) {
      historySkippedReason = 'id листа вне безопасного алфавита';
    } else if (meta.shadow && !meta.hasHistoryDir) {
      historySkippedReason = 'каталог history/ тени отсутствует';
    } else {
      historyPlan = {
        absPath: path.join(
          meta.userDir,
          'history',
          `${meta.characterId}.jsonl`,
        ),
        createDir: !meta.shadow,
        markerLine: historyMarkerLine(context.nowIso),
      };
    }
    if (historySkippedReason) {
      result.details.historyMarker = 'skipped';
      addWarning(
        context,
        relPath,
        `маркер migration в history не добавлен: ${historySkippedReason}`,
      );
    } else {
      result.details.historyMarker = meta.shadow ? 'shadow' : 'active';
    }

    addChange(context, {
      kind: 'character',
      path: relPath,
      absPath,
      data: result.data,
      fromVersion: result.fromVersion,
      toVersion: result.toVersion,
      details: result.details,
      history: historyPlan,
      applied: false,
    });
  } catch (error) {
    addError(context, relPath, error?.message ?? 'лист не преобразован');
  }
}

// ── планирование сцены и глав (чистые шаги, без записи) ─────────────────────

function scenePreplanError(message) {
  return { kind: 'error', message };
}

/**
 * Проверить вход сцены и собрать будущую v11-запись без `chapterId`: глава
 * назначается отдельно, после планирования глав по всем сценам стола.
 * v10 поднимается тождественным шагом 10→11 (`v: 11`, поля как есть, группы
 * токенов сохраняются), v9 — цепочкой 9→10→11, v8 — цепочкой 8→9→10→11
 * (добавляется `texture: 'off'`), v7 — цепочкой 7→8→9→10→11 без новых
 * полей, v6 конвертирует `path` в C-контур и идёт цепочкой 6→7→8→9→10→11;
 * v5/v4/v1–v3 — той же цепочкой (там `path` нет, поэтому меняются только
 * версия, `texture`, `rev` и `updatedAt`). `rev+1` и `updatedAt` ставятся
 * один раз, шаги цепочки их не трогают.
 */
function preplanScene(value, nowIso) {
  const version = value.v;
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    return scenePreplanError('версия сцены отсутствует или нечисловая');
  }
  if (version > SCENE_TARGET_VERSION) {
    return scenePreplanError(
      `версия сцены ${version} новее поддерживаемой ${SCENE_TARGET_VERSION}`,
    );
  }
  if (version < 1) {
    return scenePreplanError(
      `версия сцены ${version} ниже входной (поддерживаются v1/v2/v3/v4/v5/v6/v7/v8/v9/v10/v11 как вход и v12)`,
    );
  }
  if (version === SCENE_TARGET_VERSION) {
    const problem = validateSceneV12(value);
    if (problem) return scenePreplanError(`сцена v12 невалидна: ${problem}`);
    return { kind: 'noop', version };
  }
  if (sceneHasWallMode(value)) {
    return scenePreplanError(
      `wallMode не поддерживается в сцене v${version} (появился в v12)`,
    );
  }
  if (version === SCENE_V11_VERSION) {
    const problem = validateSceneV11(value);
    if (problem) return scenePreplanError(`сцена v11 невалидна: ${problem}`);
    const revFrom = value.rev;
    const revTo = revFrom + 1;
    return {
      kind: 'change',
      fromVersion: version,
      revFrom,
      revTo,
      primitivesConverted: 0,
      pathsConverted: 0,
      segmentsConverted: 0,
      base: {
        ...upgradeSceneV11ToV12(value),
        rev: revTo,
        updatedAt: nowIso,
      },
    };
  }
  if (version === SCENE_V10_VERSION) {
    const problem = validateSceneV10(value);
    if (problem) return scenePreplanError(`сцена v10 невалидна: ${problem}`);
    const revFrom = value.rev;
    const revTo = revFrom + 1;
    return {
      kind: 'change',
      fromVersion: version,
      revFrom,
      revTo,
      primitivesConverted: 0,
      pathsConverted: 0,
      segmentsConverted: 0,
      base: {
        ...upgradeSceneV11ToV12(upgradeSceneV10ToV11(value)),
        rev: revTo,
        updatedAt: nowIso,
      },
    };
  }
  if (version === SCENE_V9_VERSION) {
    const problem = validateSceneV9(value);
    if (problem) return scenePreplanError(`сцена v9 невалидна: ${problem}`);
    const revFrom = value.rev;
    const revTo = revFrom + 1;
    return {
      kind: 'change',
      fromVersion: version,
      revFrom,
      revTo,
      primitivesConverted: 0,
      pathsConverted: 0,
      segmentsConverted: 0,
      base: {
        ...upgradeSceneV11ToV12(upgradeSceneV9ToV11(value)),
        rev: revTo,
        updatedAt: nowIso,
      },
    };
  }
  if (version === SCENE_V8_VERSION) {
    const problem = validateSceneV8(value);
    if (problem) return scenePreplanError(`сцена v8 невалидна: ${problem}`);
    const revFrom = value.rev;
    const revTo = revFrom + 1;
    return {
      kind: 'change',
      fromVersion: version,
      revFrom,
      revTo,
      primitivesConverted: 0,
      pathsConverted: 0,
      segmentsConverted: 0,
      base: {
        ...upgradeSceneV11ToV12(upgradeSceneV8ToV11(value)),
        rev: revTo,
        updatedAt: nowIso,
      },
    };
  }
  if (version === SCENE_V7_VERSION) {
    const problem = validateSceneV7(value);
    if (problem) return scenePreplanError(`сцена v7 невалидна: ${problem}`);
    const revFrom = value.rev;
    const revTo = revFrom + 1;
    return {
      kind: 'change',
      fromVersion: version,
      revFrom,
      revTo,
      primitivesConverted: 0,
      pathsConverted: 0,
      segmentsConverted: 0,
      base: {
        ...upgradeSceneV11ToV12(upgradeSceneV7ToV11(value)),
        rev: revTo,
        updatedAt: nowIso,
      },
    };
  }
  if (version === SCENE_V6_VERSION) {
    const problem = validateSceneV6(value);
    if (problem) return scenePreplanError(`сцена v6 невалидна: ${problem}`);
    const revFrom = value.rev;
    const revTo = revFrom + 1;
    const upgraded = upgradeSceneV6ToV7(value);
    return {
      kind: 'change',
      fromVersion: version,
      revFrom,
      revTo,
      primitivesConverted: 0,
      pathsConverted: upgraded.pathsConverted,
      segmentsConverted: upgraded.segmentsConverted,
      base: {
        ...upgradeSceneV11ToV12(upgradeSceneV7ToV11(upgraded.data)),
        rev: revTo,
        updatedAt: nowIso,
      },
    };
  }
  if (version === SCENE_V5_VERSION) {
    const problem = validateSceneV5(value);
    if (problem) return scenePreplanError(`сцена v5 невалидна: ${problem}`);
    const revFrom = value.rev;
    const revTo = revFrom + 1;
    const upgraded = upgradeSceneV6ToV7({
      ...value,
      v: SCENE_V6_VERSION,
      rev: revTo,
      updatedAt: nowIso,
    });
    return {
      kind: 'change',
      fromVersion: version,
      revFrom,
      revTo,
      primitivesConverted: 0,
      pathsConverted: upgraded.pathsConverted,
      segmentsConverted: upgraded.segmentsConverted,
      base: upgradeSceneV11ToV12(upgradeSceneV7ToV11(upgraded.data)),
    };
  }
  if (version === SCENE_V4_VERSION) {
    const problem = validateSceneV4(value);
    if (problem) return scenePreplanError(`сцена v4 невалидна: ${problem}`);
    const revFrom = value.rev;
    const revTo = revFrom + 1;
    const upgraded = upgradeSceneV6ToV7({
      ...value,
      v: SCENE_V6_VERSION,
      rev: revTo,
      updatedAt: nowIso,
    });
    return {
      kind: 'change',
      fromVersion: version,
      revFrom,
      revTo,
      primitivesConverted: 0,
      pathsConverted: upgraded.pathsConverted,
      segmentsConverted: upgraded.segmentsConverted,
      base: upgradeSceneV11ToV12(upgradeSceneV7ToV11(upgraded.data)),
    };
  }
  if (version !== 1 && version !== 2 && version !== 3) {
    return scenePreplanError(`версия сцены ${version} не поддерживается`);
  }
  if (value.portals !== undefined) {
    return scenePreplanError(
      `сцена v${version} содержит portals — несогласованное состояние`,
    );
  }
  if (value.chapterId !== undefined || value.locationId !== undefined) {
    return scenePreplanError(
      `сцена v${version} уже содержит chapterId/locationId — несогласованное состояние`,
    );
  }
  if (version === 3) {
    const problem = validateSceneV3(value);
    if (problem) return scenePreplanError(`сцена v3 невалидна: ${problem}`);
  } else {
    if (!isValidDate(value.createdAt) || !isValidDate(value.updatedAt)) {
      return scenePreplanError('даты сцены отсутствуют или невалидны');
    }
    if (!Number.isInteger(value.rev) || value.rev < 1) {
      return scenePreplanError('rev сцены отсутствует или невалиден');
    }
  }

  const revFrom = value.rev;
  const revTo = revFrom + 1;
  let v3copy;
  let primitivesConverted = 0;
  if (version === 1) {
    if (!Array.isArray(value.primitives)) {
      return scenePreplanError('primitives не массив');
    }
    let primitives;
    try {
      primitives = value.primitives.map((primitive, index) => {
        try {
          return migratePrimitiveV1(primitive);
        } catch (error) {
          throw new UpgradeError(
            `примитив #${index + 1}: ${error?.message ?? 'неизвестный тип v1'}`,
          );
        }
      });
    } catch (error) {
      return scenePreplanError(error?.message ?? 'примитив v1 не преобразован');
    }
    primitivesConverted = primitives.length;
    v3copy = {
      ...value,
      primitives,
      v: SCENE_V3_VERSION,
      rev: revTo,
      updatedAt: nowIso,
    };
  } else if (version === 2) {
    v3copy = {
      ...value,
      v: SCENE_V3_VERSION,
      rev: revTo,
      updatedAt: nowIso,
    };
  } else {
    v3copy = { ...value, rev: revTo, updatedAt: nowIso };
  }
  const v3Problem = validateSceneV3(v3copy);
  if (v3Problem) {
    return scenePreplanError(`сцена не проходит проверку v3: ${v3Problem}`);
  }
  const folder = sceneFolderOf(v3copy);
  const { folder: _folder, ...withoutFolder } = v3copy;
  const upgraded = upgradeSceneV6ToV7({
    ...withoutFolder,
    v: SCENE_V6_VERSION,
  });
  return {
    kind: 'change',
    fromVersion: version,
    folder,
    revFrom,
    revTo,
    primitivesConverted,
    pathsConverted: upgraded.pathsConverted,
    segmentsConverted: upgraded.segmentsConverted,
    base: upgradeSceneV11ToV12(upgradeSceneV7ToV11(upgraded.data)),
  };
}

/** Порядок сцен для глав: `sceneOrder`, затем `createdAt`, затем id. */
function sceneOrderIds(partyRaw) {
  if (!isRecord(partyRaw) || !Array.isArray(partyRaw.sceneOrder)) return [];
  return partyRaw.sceneOrder.filter((id) => isSceneId(id));
}

function compareSceneFallback(left, right) {
  const leftId = isSceneId(left.value.id) ? left.value.id : '';
  const rightId = isSceneId(right.value.id) ? right.value.id : '';
  const leftAt =
    typeof left.value.createdAt === 'string'
      ? Date.parse(left.value.createdAt)
      : NaN;
  const rightAt =
    typeof right.value.createdAt === 'string'
      ? Date.parse(right.value.createdAt)
      : NaN;
  const leftValid = Number.isFinite(leftAt);
  const rightValid = Number.isFinite(rightAt);
  if (leftValid && rightValid && leftAt !== rightAt) return leftAt - rightAt;
  if (leftValid !== rightValid) return leftValid ? -1 : 1;
  if (leftId !== rightId) return leftId < rightId ? -1 : 1;
  return left.relPath < right.relPath
    ? -1
    : left.relPath > right.relPath
      ? 1
      : 0;
}

/**
 * Уникальные папки сцен в порядке появления: сначала `sceneOrder` стола,
 * остальные сцены — по `createdAt`/id. Пустые и пробельные папки пропущены.
 */
function orderedSceneFolders(partyRaw, sceneItems, preplans) {
  const orderIndex = new Map();
  for (const [index, id] of sceneOrderIds(partyRaw).entries()) {
    if (!orderIndex.has(id)) orderIndex.set(id, index);
  }
  const entries = [];
  for (const [index, item] of sceneItems.entries()) {
    const preplan = preplans[index];
    if (preplan.kind !== 'change' || preplan.folder === undefined) continue;
    const id = isSceneId(item.value.id) ? item.value.id : null;
    entries.push({ item, preplan, id });
  }
  entries.sort((left, right) => {
    const leftIndex =
      left.id !== null && orderIndex.has(left.id)
        ? orderIndex.get(left.id)
        : null;
    const rightIndex =
      right.id !== null && orderIndex.has(right.id)
        ? orderIndex.get(right.id)
        : null;
    if (leftIndex !== null && rightIndex !== null && leftIndex !== rightIndex) {
      return leftIndex - rightIndex;
    }
    if (leftIndex !== null && rightIndex === null) return -1;
    if (leftIndex === null && rightIndex !== null) return 1;
    return compareSceneFallback(left.item, right.item);
  });
  const folders = [];
  const seen = new Set();
  for (const entry of entries) {
    if (!seen.has(entry.preplan.folder)) {
      seen.add(entry.preplan.folder);
      folders.push(entry.preplan.folder);
    }
  }
  return folders;
}

/** Новые главы из папок: порядок — по первому появлению, id детерминированы. */
function planChaptersFromFolders(partyId, folders, nowIso) {
  if (folders.length > SCENE_LIMITS.chaptersPerParty) {
    return {
      error: `глав больше лимита ${SCENE_LIMITS.chaptersPerParty} (уникальных папок сцен: ${folders.length})`,
    };
  }
  const chapters = [];
  const byFolder = new Map();
  const folderById = new Map();
  for (const [index, folder] of folders.entries()) {
    const id = chapterIdForFolder(partyId, folder);
    if (!isChapterId(id)) return { error: 'не удалось построить id главы' };
    const existingFolder = folderById.get(id);
    if (existingFolder !== undefined && existingFolder !== folder) {
      return {
        error: `коллизия id глав для разных папок (папка #${index + 1})`,
      };
    }
    folderById.set(id, folder);
    chapters.push({
      id,
      name: folder,
      order: index,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    byFolder.set(folder, { id, matched: false });
  }
  return { chapters, byFolder, created: chapters.length };
}

/**
 * Сопоставить папки с уже существующими главами party v3 по имени (trim,
 * точное сравнение). Новые главы не создаются: их отсутствие — признак
 * несогласованного состояния, и угадывать здесь опаснее, чем остановиться.
 */
function planChaptersFromExisting(existingChapters, folders) {
  const byName = new Map();
  const ambiguousNames = new Set();
  for (const chapter of existingChapters) {
    const name = chapter.name.trim();
    if (byName.has(name)) ambiguousNames.add(name);
    else byName.set(name, chapter);
  }
  const byFolder = new Map();
  let matched = 0;
  for (const folder of folders) {
    if (ambiguousNames.has(folder)) {
      byFolder.set(folder, { error: 'ambiguous' });
      continue;
    }
    const chapter = byName.get(folder);
    if (!chapter) {
      byFolder.set(folder, { error: 'missing' });
      continue;
    }
    byFolder.set(folder, { id: chapter.id, matched: true });
    matched += 1;
  }
  return { chapters: [], byFolder, created: 0, matched };
}

/** Собрать финальную v11-запись сцены с главой (если папка была) и отчёт. */
function addSceneChange(context, item, preplan, chapterId) {
  const data =
    chapterId === undefined
      ? { ...preplan.base }
      : { ...preplan.base, chapterId };
  const problem = validateSceneV12(data);
  if (problem) {
    addError(
      context,
      item.relPath,
      `сцена не проходит проверку v12: ${problem}`,
    );
    return;
  }
  const tokenGroups = new Set(
    data.tokens
      .filter((token) => isRecord(token) && token.groupId !== undefined)
      .map((token) => token.groupId),
  ).size;
  // Сколько фигур несут явную толщину: полезная сводка для v11-миграции.
  const strokeWidths = data.primitives.filter(
    (primitive) => isRecord(primitive) && primitive.width !== undefined,
  ).length;
  const wallAreas = data.primitives.filter(
    (primitive) => isRecord(primitive) && primitive.wallMode === 'area',
  ).length;
  const wallLines = data.primitives.filter(
    (primitive) => isRecord(primitive) && primitive.wallMode === 'line',
  ).length;
  addChange(context, {
    kind: 'scene',
    path: item.relPath,
    absPath: item.absPath,
    data,
    fromVersion: preplan.fromVersion,
    toVersion: SCENE_TARGET_VERSION,
    details: {
      fromVersion: preplan.fromVersion,
      primitivesConverted: preplan.primitivesConverted,
      pathsConverted: preplan.pathsConverted ?? 0,
      segmentsConverted: preplan.segmentsConverted ?? 0,
      texture: data.texture,
      tokenGroups,
      strokeWidths,
      wallAreas,
      wallLines,
      folderConverted: preplan.folder !== undefined,
      ...(chapterId === undefined ? {} : { chapterId }),
      revFrom: preplan.revFrom,
      revTo: preplan.revTo,
      backup: `${item.relPath}.bak`,
    },
    applied: false,
  });
}

async function checkDocsFile(context, absPath, fileName) {
  const loaded = await loadJson(context, absPath);
  if (!loaded) return;
  const { value, relPath } = loaded;
  context.counts.docs.checked += 1;
  if (!isRecord(value)) {
    addError(context, relPath, `${fileName} не объект`);
    return;
  }
  const version = value.v;
  if (version !== DOCS_FILE_VERSION) {
    if (typeof version === 'number' && version > DOCS_FILE_VERSION) {
      addError(
        context,
        relPath,
        `версия ${fileName} ${version} новее поддерживаемой ${DOCS_FILE_VERSION}; файл не изменяется`,
      );
    } else {
      addError(
        context,
        relPath,
        `${fileName}: версия ${String(version)} не поддерживается (ожидается ${DOCS_FILE_VERSION})`,
      );
    }
    return;
  }
  if (
    !isNonNegativeInt(value.rev) ||
    !isValidDate(value.updatedAt) ||
    !Array.isArray(value.docs)
  ) {
    addError(context, relPath, `${fileName} v1 имеет невалидную структуру`);
    return;
  }
  context.counts.docs.unchanged += 1;
}

async function checkInvitesFile(context, absPath) {
  const loaded = await loadJson(context, absPath);
  if (!loaded) return;
  const { value, relPath } = loaded;
  context.counts.invites.checked += 1;
  if (!isRecord(value)) {
    addError(context, relPath, 'invites.json не объект');
    return;
  }
  const version = value.v;
  if (version !== INVITES_FILE_VERSION) {
    if (typeof version === 'number' && version > INVITES_FILE_VERSION) {
      addError(
        context,
        relPath,
        `версия invites.json ${version} новее поддерживаемой ${INVITES_FILE_VERSION}; файл не изменяется`,
      );
    } else {
      addError(
        context,
        relPath,
        `invites.json: версия ${String(version)} не поддерживается (ожидается ${INVITES_FILE_VERSION})`,
      );
    }
    return;
  }
  if (!Array.isArray(value.invites)) {
    addError(context, relPath, 'invites.json v1: invites не массив');
    return;
  }
  context.counts.invites.unchanged += 1;
}

async function checkSharesFile(context, absPath) {
  const loaded = await loadJson(context, absPath);
  if (!loaded) return;
  const { value, relPath } = loaded;
  context.counts.shares.checked += 1;
  if (!isRecord(value)) {
    addError(context, relPath, 'shares.json не объект');
    return;
  }
  const version = value.version;
  if (version !== SHARES_FILE_VERSION) {
    if (typeof version === 'number' && version > SHARES_FILE_VERSION) {
      addError(
        context,
        relPath,
        `версия shares.json ${version} новее поддерживаемой ${SHARES_FILE_VERSION}; файл не изменяется`,
      );
    } else {
      addError(
        context,
        relPath,
        `shares.json: версия ${String(version)} не поддерживается (ожидается ${SHARES_FILE_VERSION})`,
      );
    }
    return;
  }
  if (!isRecord(value.shares)) {
    addError(context, relPath, 'shares.json v1: shares не объект');
    return;
  }
  let invalid = 0;
  for (const [hash, record] of Object.entries(value.shares)) {
    if (
      !HEX64_RE.test(hash) ||
      !isRecord(record) ||
      !isUid(record.uid) ||
      !isSafeId(record.characterId) ||
      !isValidDate(record.createdAt) ||
      !(record.expiresAt === null || isValidDate(record.expiresAt))
    ) {
      invalid += 1;
    }
  }
  if (invalid > 0) {
    addError(
      context,
      relPath,
      `shares.json v1: невалидных записей — ${invalid}; файл не изменяется`,
    );
    return;
  }
  context.counts.shares.unchanged += 1;
}

async function scanCharactersDir(context, dir, meta) {
  let entries;
  try {
    entries = await readdirSorted(dir);
  } catch (error) {
    addError(
      context,
      relPathOf(context, dir),
      `не удалось прочитать каталог${error?.code ? ` (${error.code})` : ''}`,
    );
    return;
  }
  for (const entry of entries) {
    const absPath = path.join(dir, entry.name);
    const relPath = relPathOf(context, absPath);
    if (isSkippedName(entry.name)) {
      addSkip(context, relPath, skipReasonFor(entry.name, entry.isDirectory()));
      continue;
    }
    if (!entry.isFile()) {
      addSkip(context, relPath, 'элемент вне схемы листов — пропущено');
      continue;
    }
    if (!entry.name.endsWith('.json')) {
      addSkip(context, relPath, 'не JSON — пропущено');
      continue;
    }
    const characterId = entry.name.slice(0, -'.json'.length);
    await planCharacter(context, absPath, {
      ...meta,
      characterId,
    });
  }
}

async function scanUserDir(context, userDir, meta) {
  let entries;
  try {
    entries = await readdirSorted(userDir);
  } catch (error) {
    addError(
      context,
      relPathOf(context, userDir),
      `не удалось прочитать каталог${error?.code ? ` (${error.code})` : ''}`,
    );
    return;
  }
  const hasHistoryDir = entries.some(
    (entry) => entry.name === 'history' && entry.isDirectory(),
  );
  let sawProfile = false;
  for (const entry of entries) {
    const absPath = path.join(userDir, entry.name);
    const relPath = relPathOf(context, absPath);
    if (isSkippedName(entry.name)) {
      addSkip(context, relPath, skipReasonFor(entry.name, entry.isDirectory()));
      continue;
    }
    if (entry.name === 'user.json') {
      if (!entry.isFile()) {
        addError(context, relPath, 'user.json не файл');
        continue;
      }
      sawProfile = true;
      await planProfile(context, absPath, {
        dirUid: meta.dirUid,
        shadow: meta.shadow,
      });
      continue;
    }
    if (
      entry.isDirectory() &&
      (entry.name === 'characters' ||
        entry.name === 'archive' ||
        entry.name === 'trash')
    ) {
      await scanCharactersDir(context, absPath, {
        userDir,
        shadow: meta.shadow,
        hasHistoryDir,
      });
      continue;
    }
    if (entry.name === 'history') {
      if (!entry.isDirectory()) {
        addError(context, relPath, 'history не каталог');
      } else {
        addSkip(
          context,
          `${relPath}/`,
          'history/ — не изменяется (кроме маркера migration)',
        );
      }
      continue;
    }
    addSkip(
      context,
      relPath,
      entry.isDirectory()
        ? 'каталог вне схемы аккаунта — пропущено'
        : 'файл вне схемы аккаунта — пропущено',
    );
  }
  if (!sawProfile) {
    addWarning(
      context,
      relPathOf(context, userDir),
      'нет user.json — профиль не проверен',
    );
  }
}

async function scanUsersRoot(context, usersDir, meta) {
  let entries;
  try {
    entries = await readdirSorted(usersDir);
  } catch (error) {
    addError(
      context,
      relPathOf(context, usersDir),
      `не удалось прочитать каталог${error?.code ? ` (${error.code})` : ''}`,
    );
    return;
  }
  for (const entry of entries) {
    const absPath = path.join(usersDir, entry.name);
    const relPath = relPathOf(context, absPath);
    if (isSkippedName(entry.name)) {
      addSkip(context, relPath, skipReasonFor(entry.name, entry.isDirectory()));
      continue;
    }
    if (!entry.isDirectory()) {
      addSkip(context, relPath, 'файл вне схемы users/ — пропущено');
      continue;
    }
    if (!meta.shadow && !isUid(entry.name)) {
      addSkip(context, relPath, 'каталог не является uid — пропущено');
      continue;
    }
    await scanUserDir(context, absPath, {
      dirUid: meta.shadow ? null : entry.name,
      shadow: meta.shadow,
    });
  }
}

/** Прочитать сцены каталога стола; ошибки и пропуски — в отчёт, без записи. */
async function loadPartyScenes(context, scenesDir) {
  const items = [];
  let entries;
  try {
    entries = await readdirSorted(scenesDir);
  } catch (error) {
    addError(
      context,
      relPathOf(context, scenesDir),
      `не удалось прочитать каталог${error?.code ? ` (${error.code})` : ''}`,
    );
    return items;
  }
  for (const entry of entries) {
    const absPath = path.join(scenesDir, entry.name);
    const relPath = relPathOf(context, absPath);
    if (isSkippedName(entry.name)) {
      addSkip(context, relPath, skipReasonFor(entry.name, entry.isDirectory()));
      continue;
    }
    if (!entry.isFile()) {
      addSkip(context, relPath, 'элемент вне схемы сцен — пропущено');
      continue;
    }
    if (!entry.name.endsWith('.json')) {
      addSkip(context, relPath, 'не JSON — пропущено');
      continue;
    }
    countScanned(context, 'scenes');
    const loaded = await loadJson(context, absPath);
    if (!loaded) continue;
    if (!isRecord(loaded.value)) {
      addError(context, relPath, 'сцена не объект');
      continue;
    }
    items.push({ absPath, relPath, value: loaded.value });
  }
  return items;
}

/**
 * Холст v4 для локаций v3: bbox размещённых сцен, но не меньше 48×32;
 * пустая локация — 48×32. Сцена в расстановке обязана существовать среди сцен
 * стола и быть v4–v11 с валидной сеткой, иначе bbox не посчитать — fail-closed.
 * Bbox больше 480 — тоже ошибка, а не кламп: позиции сцен миграция не двигает.
 */
function planLegacyLocationCanvases(partyRaw, sceneItems) {
  const sceneById = new Map();
  for (const item of sceneItems) {
    const value = item.value;
    if (isRecord(value) && isSceneId(value.id)) sceneById.set(value.id, value);
  }
  const locations = [];
  for (const [index, location] of partyRaw.locations.entries()) {
    const where = `локация #${index + 1}`;
    let cols = LOCATION_CANVAS_DEFAULT.cols;
    let rows = LOCATION_CANVAS_DEFAULT.rows;
    for (const [placementIndex, placement] of location.scenes.entries()) {
      const pwhere = `${where}, расстановка #${placementIndex + 1}`;
      if (!isRecord(placement) || !isSceneId(placement.sceneId)) {
        return { error: `${pwhere}: sceneId невалиден` };
      }
      const scene = sceneById.get(placement.sceneId);
      if (!scene) {
        return {
          error: `${pwhere}: сцена ${placement.sceneId} не найдена среди сцен стола — холст локации не построить (fail-closed)`,
        };
      }
      if (
        scene.v !== SCENE_V4_VERSION &&
        scene.v !== SCENE_V5_VERSION &&
        scene.v !== SCENE_V6_VERSION &&
        scene.v !== SCENE_V7_VERSION &&
        scene.v !== SCENE_V8_VERSION &&
        scene.v !== SCENE_V9_VERSION &&
        scene.v !== SCENE_V10_VERSION &&
        scene.v !== SCENE_V11_VERSION &&
        scene.v !== SCENE_V12_VERSION
      ) {
        return {
          error: `${pwhere}: сцена ${placement.sceneId} версии v${scene.v} не может стоять в локации — холст не построить (fail-closed)`,
        };
      }
      const grid = scene.grid;
      if (
        !isRecord(grid) ||
        !Number.isInteger(grid.cols) ||
        grid.cols < SCENE_LIMITS.gridMinCols ||
        grid.cols > SCENE_LIMITS.gridMaxCols ||
        !Number.isInteger(grid.rows) ||
        grid.rows < SCENE_LIMITS.gridMinRows ||
        grid.rows > SCENE_LIMITS.gridMaxRows
      ) {
        return {
          error: `${pwhere}: у сцены ${placement.sceneId} невалидная сетка — холст не построить (fail-closed)`,
        };
      }
      cols = Math.max(cols, placement.x + grid.cols);
      rows = Math.max(rows, placement.y + grid.rows);
    }
    if (cols > LOCATION_CANVAS_MAX || rows > LOCATION_CANVAS_MAX) {
      return {
        error: `${where}: bbox размещённых сцен ${cols}×${rows} больше предела холста ${LOCATION_CANVAS_MAX} — fail-closed`,
      };
    }
    locations.push({ ...location, cols, rows });
  }
  return { locations };
}

/**
 * Проверка уже целевого стола v4: каждая размещённая сцена существует среди
 * сцен стола и целиком лежит в холсте своей локации. Без этого битая v4-запись
 * молча считалась бы no-op.
 */
function validateV4CanvasFit(partyRaw, sceneItems) {
  const sceneById = new Map();
  for (const item of sceneItems) {
    const value = item.value;
    if (isRecord(value) && isSceneId(value.id)) sceneById.set(value.id, value);
  }
  for (const [index, location] of partyRaw.locations.entries()) {
    const where = `локация #${index + 1}`;
    for (const [placementIndex, placement] of location.scenes.entries()) {
      const pwhere = `${where}, расстановка #${placementIndex + 1}`;
      const scene = sceneById.get(placement.sceneId);
      if (!scene) {
        return `${pwhere}: сцена ${placement.sceneId} не найдена среди сцен стола`;
      }
      const grid = isRecord(scene) ? scene.grid : null;
      if (
        !isRecord(grid) ||
        !Number.isInteger(grid.cols) ||
        !Number.isInteger(grid.rows)
      ) {
        return `${pwhere}: у сцены ${placement.sceneId} невалидная сетка`;
      }
      if (
        placement.x + grid.cols > location.cols ||
        placement.y + grid.rows > location.rows
      ) {
        return `${pwhere}: сцена ${placement.sceneId} (${grid.cols}×${grid.rows} в ${placement.x},${placement.y}) не влезает в холст ${location.cols}×${location.rows}`;
      }
    }
  }
  return null;
}

/**
 * Стол и его сцены планируются вместе: главы из `folder` нужны и party.json,
 * и сценам, а `sceneOrder` стола задаёт порядок глав. В `changes` стол идёт
 * раньше сцен — при сбое записи повтор увидит party v4 и доберёт сцены по
 * именам существующих глав.
 */
async function scanPartyDir(context, partyDir) {
  let entries;
  try {
    entries = await readdirSorted(partyDir);
  } catch (error) {
    addError(
      context,
      relPathOf(context, partyDir),
      `не удалось прочитать каталог${error?.code ? ` (${error.code})` : ''}`,
    );
    return;
  }
  let partyEntry = null;
  let scenesDir = null;
  for (const entry of entries) {
    const absPath = path.join(partyDir, entry.name);
    const relPath = relPathOf(context, absPath);
    if (isSkippedName(entry.name)) {
      addSkip(context, relPath, skipReasonFor(entry.name, entry.isDirectory()));
      continue;
    }
    if (entry.name === 'party.json') {
      if (!entry.isFile()) {
        addError(context, relPath, 'party.json не файл');
        continue;
      }
      partyEntry = { absPath, relPath };
      continue;
    }
    if (entry.isDirectory() && entry.name === 'scenes') {
      scenesDir = absPath;
      continue;
    }
    if (
      entry.isFile() &&
      (entry.name === 'notes.json' ||
        entry.name === 'shared.json' ||
        entry.name === 'journal.json')
    ) {
      await checkDocsFile(context, absPath, entry.name);
      continue;
    }
    if (entry.isFile() && entry.name === 'invites.json') {
      await checkInvitesFile(context, absPath);
      continue;
    }
    addSkip(
      context,
      relPath,
      entry.isDirectory()
        ? 'каталог вне схемы стола — пропущено'
        : 'файл вне схемы стола — пропущено',
    );
  }

  // party.json читается раньше сцен: ошибки стола попадают в отчёт первыми.
  let partyLoaded = null;
  if (partyEntry) {
    countScanned(context, 'parties');
    partyLoaded = await loadJson(context, partyEntry.absPath);
    if (partyLoaded && !isRecord(partyLoaded.value)) {
      addError(context, partyEntry.relPath, 'party.json не объект');
      partyLoaded = null;
    }
  }
  const sceneItems = scenesDir ? await loadPartyScenes(context, scenesDir) : [];
  if (!partyEntry) {
    addWarning(
      context,
      relPathOf(context, partyDir),
      'нет party.json — стол не проверен',
    );
  }

  const partyRaw = partyLoaded?.value ?? null;
  const partyRel =
    partyLoaded?.relPath ??
    relPathOf(context, path.join(partyDir, 'party.json'));
  let partyInfo = { kind: 'missing' };
  if (partyLoaded) {
    const version = partyRaw.v;
    const versionProblem = partyVersionProblem(version);
    if (versionProblem) {
      addError(context, partyRel, versionProblem);
      partyInfo = { kind: 'error' };
    } else if (version === PARTY_V5_VERSION) {
      const problem = validatePartyV5(partyRaw);
      if (problem) {
        addError(context, partyRel, `party.json v5 невалиден: ${problem}`);
        partyInfo = { kind: 'error' };
      } else {
        partyInfo = { kind: 'valid', version };
      }
    } else if (version === PARTY_V4_VERSION) {
      const problem = validatePartyV4(partyRaw);
      if (problem) {
        addError(context, partyRel, `party.json v4 невалиден: ${problem}`);
        partyInfo = { kind: 'error' };
      } else {
        partyInfo = { kind: 'valid', version };
      }
    } else if (version === PARTY_V3_VERSION) {
      const problem = validatePartyV3(partyRaw);
      if (problem) {
        addError(context, partyRel, `party.json v3 невалиден: ${problem}`);
        partyInfo = { kind: 'error' };
      } else {
        partyInfo = { kind: 'valid', version };
      }
    } else {
      const baseProblem = validatePartyBase(partyRaw);
      if (baseProblem) {
        addError(
          context,
          partyRel,
          `party.json v${version} невалиден: ${baseProblem}`,
        );
        partyInfo = { kind: 'error' };
      } else if (version === 2) {
        const extrasProblem = validatePartyInviteDisplay(partyRaw);
        if (extrasProblem) {
          addError(
            context,
            partyRel,
            `party.json v2 невалиден: ${extrasProblem}`,
          );
          partyInfo = { kind: 'error' };
        } else {
          partyInfo = { kind: 'valid', version };
        }
      } else {
        partyInfo = { kind: 'valid', version };
      }
    }
  }

  // Сцена v4/v5/v6/v7/v8/v9/v10/v11 при столе v1/v2 — след ручной правки или обрыва
  // в обратном порядке: глав/локаций в таком столе ещё нет, поэтому продолжать
  // нельзя. v3 с такими сценами — нормальный вход 0.52; v4 — целевой стол.
  if (
    partyInfo.kind === 'valid' &&
    partyInfo.version < PARTY_V3_VERSION &&
    sceneItems.some(
      (item) =>
        item.value.v === SCENE_V4_VERSION ||
        item.value.v === SCENE_V5_VERSION ||
        item.value.v === SCENE_V6_VERSION ||
        item.value.v === SCENE_V7_VERSION ||
        item.value.v === SCENE_V8_VERSION ||
        item.value.v === SCENE_V9_VERSION ||
        item.value.v === SCENE_V10_VERSION ||
        item.value.v === SCENE_V11_VERSION ||
        item.value.v === SCENE_V12_VERSION,
    )
  ) {
    addError(
      context,
      partyRel,
      `несогласованное состояние: party.json v${partyInfo.version}, но есть сцены v4/v5/v6/v7/v8/v9/v10/v11/v12 — сначала должен быть записан party.json v4`,
    );
    return;
  }

  // Локации у стола v3/v4 и сцены старых версий (v1–v3): миграция умеет только
  // главы и не встраивает сцены в `location.scenes`, поэтому продолжать
  // нельзя — иначе `locationId`/`chapterId` разойдутся с расстановкой. Сцены
  // v4–v11 уже знают родителя и локации, их шаги расстановку не меняют.
  if (
    partyInfo.kind === 'valid' &&
    partyInfo.version >= PARTY_V3_VERSION &&
    partyRaw.locations.length > 0 &&
    sceneItems.some(
      (item) =>
        typeof item.value.v === 'number' &&
        Number.isInteger(item.value.v) &&
        item.value.v >= 1 &&
        item.value.v <= SCENE_V3_VERSION,
    )
  ) {
    addError(
      context,
      partyRel,
      `несогласованное состояние: party.json v${partyInfo.version} содержит локации, но есть сцены старых версий — миграция не встраивает сцены в локации (fail-closed)`,
    );
    return;
  }

  const preplans = sceneItems.map((item) =>
    preplanScene(item.value, context.nowIso),
  );

  // Порталы сцены-цели v5–v11: цель должна существовать среди сцен стола и
  // лежать в той же локации. Сцена сама этого не знает, а миграция не должна
  // оставлять «валидные по форме» переходы в никуда. Проверяется и для
  // входных v5–v10, и для целевых v11.
  if (partyInfo.kind === 'valid' && partyInfo.version >= PARTY_V3_VERSION) {
    const sceneLocations = new Map();
    for (const item of sceneItems) {
      const value = item.value;
      if (
        (value.v === SCENE_V4_VERSION ||
          value.v === SCENE_V5_VERSION ||
          value.v === SCENE_V6_VERSION ||
          value.v === SCENE_V7_VERSION ||
          value.v === SCENE_V8_VERSION ||
          value.v === SCENE_V9_VERSION ||
          value.v === SCENE_V10_VERSION ||
          value.v === SCENE_V11_VERSION ||
          value.v === SCENE_V12_VERSION) &&
        isSceneId(value.id)
      ) {
        sceneLocations.set(
          value.id,
          typeof value.locationId === 'string' ? value.locationId : undefined,
        );
      }
    }
    const partyLocations = new Set(
      partyRaw.locations
        .filter((location) => isRecord(location) && isLocationId(location.id))
        .map((location) => location.id),
    );
    for (const [index, item] of sceneItems.entries()) {
      if (preplans[index].kind === 'error') continue;
      const problem = validateTargetPortalsInParty(
        item.value,
        sceneLocations,
        partyLocations,
      );
      if (problem) {
        preplans[index] = scenePreplanError(
          `сцена v${item.value.v} невалидна: ${problem}`,
        );
      }
    }
  }

  // Холст локаций: у входа v3 его строим по bbox сцен, у целевого v5 и
  // входа v4 — проверяем, что размещённые сцены не вышли за холст (битая
  // запись не no-op).
  let legacyLocationsPlan = null;
  if (
    partyInfo.kind === 'valid' &&
    (partyInfo.version === PARTY_V4_VERSION ||
      partyInfo.version === PARTY_V5_VERSION)
  ) {
    const fitProblem = validateV4CanvasFit(partyRaw, sceneItems);
    if (fitProblem) {
      addError(
        context,
        partyRel,
        `party.json v${partyInfo.version}: ${fitProblem}`,
      );
      return;
    }
  } else if (
    partyInfo.kind === 'valid' &&
    partyInfo.version === PARTY_V3_VERSION
  ) {
    legacyLocationsPlan = planLegacyLocationCanvases(partyRaw, sceneItems);
    if (legacyLocationsPlan.error) {
      addError(
        context,
        partyRel,
        `party.json v3: ${legacyLocationsPlan.error}`,
      );
      return;
    }
  }

  const folders = orderedSceneFolders(partyRaw, sceneItems, preplans);

  let chapterPlan = null;
  if (partyInfo.kind === 'valid') {
    if (partyInfo.version >= PARTY_V3_VERSION) {
      chapterPlan = planChaptersFromExisting(partyRaw.chapters, folders);
    } else {
      const draft = planChaptersFromFolders(
        partyRaw.id,
        folders,
        context.nowIso,
      );
      if (draft.error) addError(context, partyRel, draft.error);
      else chapterPlan = draft;
    }
  }

  // Сначала стол: в changes он должен идти раньше своих сцен. Ошибки сцен
  // (папка без главы, битый preplan) откатывают и план стола ниже: fail-closed
  // отчёт не должен обещать изменений, которые не будут применены.
  const errorsBeforePartyPlan = context.errors.length;
  const changesBeforePartyPlan = context.changes.length;
  const noopsBeforePartyPlan = context.noops.length;
  if (partyInfo.kind === 'valid') {
    if (partyInfo.version === PARTY_TARGET_VERSION) {
      addNoop(context, 'party', partyRel, PARTY_TARGET_VERSION);
    } else if (chapterPlan) {
      try {
        const result = convertParty(partyRaw, {
          relPath: partyRel,
          keys: context.keys,
          nowIso: context.nowIso,
          chapters:
            partyInfo.version === PARTY_V3_VERSION ||
            partyInfo.version === PARTY_V4_VERSION
              ? partyRaw.chapters
              : chapterPlan.chapters,
          locations:
            legacyLocationsPlan === null
              ? undefined
              : legacyLocationsPlan.locations,
          addWarning: (rel, message) => addWarning(context, rel, message),
        });
        addChange(context, {
          kind: 'party',
          path: partyRel,
          absPath: partyEntry.absPath,
          data: result.data,
          fromVersion: result.fromVersion,
          toVersion: result.toVersion,
          details: result.details,
          applied: false,
        });
      } catch (error) {
        addError(context, partyRel, error?.message ?? 'стол не преобразован');
      }
    }
  }

  for (const [index, preplan] of preplans.entries()) {
    if (preplan.kind === 'error') {
      addError(context, sceneItems[index].relPath, preplan.message);
    }
  }

  for (const [index, preplan] of preplans.entries()) {
    const item = sceneItems[index];
    if (preplan.kind === 'noop') {
      addNoop(context, 'scene', item.relPath, preplan.version);
      continue;
    }
    if (preplan.kind === 'error') continue;
    let chapterId;
    if (preplan.folder !== undefined) {
      if (!chapterPlan) {
        // Для валидного стола ошибка лимита/коллизии уже записана на party;
        // для отсутствующего/битого — объясняем, почему сцена не готова.
        if (partyInfo.kind !== 'valid') {
          addError(
            context,
            item.relPath,
            'папка сцены не преобразована: party.json отсутствует или невалиден — главу некуда назначить',
          );
        }
        continue;
      }
      const resolved = chapterPlan.byFolder.get(preplan.folder);
      if (!resolved || resolved.error === 'missing') {
        addError(
          context,
          item.relPath,
          'для папки сцены не найдена глава в party.json v3 — миграция остановлена (fail-closed)',
        );
        continue;
      }
      if (resolved.error === 'ambiguous') {
        addError(
          context,
          item.relPath,
          'в party.json v3 несколько глав с одинаковым именем — сопоставление папки неоднозначно (fail-closed)',
        );
        continue;
      }
      chapterId = resolved.id;
    }
    addSceneChange(context, item, preplan, chapterId);
  }

  // Если в этом столе появились ошибки сцен/папок, снимаем его план целиком:
  // apply всё равно откажется писать при errors > 0, а dry-run не должен
  // показывать частично применимые изменения.
  if (context.errors.length > errorsBeforePartyPlan) {
    while (context.changes.length > changesBeforePartyPlan) {
      const removed = context.changes.pop();
      if (removed.kind === 'party') context.counts.parties.changed -= 1;
      else if (removed.kind === 'scene') context.counts.scenes.changed -= 1;
    }
    while (context.noops.length > noopsBeforePartyPlan) {
      const removed = context.noops.pop();
      if (removed.kind === 'party') context.counts.parties.unchanged -= 1;
      else if (removed.kind === 'scene') context.counts.scenes.unchanged -= 1;
    }
  }
}

async function scanPartiesRoot(context, partiesDir, meta) {
  let entries;
  try {
    entries = await readdirSorted(partiesDir);
  } catch (error) {
    addError(
      context,
      relPathOf(context, partiesDir),
      `не удалось прочитать каталог${error?.code ? ` (${error.code})` : ''}`,
    );
    return;
  }
  for (const entry of entries) {
    const absPath = path.join(partiesDir, entry.name);
    const relPath = relPathOf(context, absPath);
    if (isSkippedName(entry.name)) {
      addSkip(context, relPath, skipReasonFor(entry.name, entry.isDirectory()));
      continue;
    }
    if (!entry.isDirectory()) {
      addSkip(context, relPath, 'файл вне схемы parties/ — пропущено');
      continue;
    }
    if (!meta.shadow && !isPartyId(entry.name)) {
      addSkip(context, relPath, 'каталог не является id стола — пропущено');
      continue;
    }
    await scanPartyDir(context, absPath);
  }
}

async function scanTrashRoot(context, trashDir) {
  let entries;
  try {
    entries = await readdirSorted(trashDir);
  } catch (error) {
    addError(
      context,
      relPathOf(context, trashDir),
      `не удалось прочитать каталог${error?.code ? ` (${error.code})` : ''}`,
    );
    return;
  }
  for (const entry of entries) {
    const absPath = path.join(trashDir, entry.name);
    const relPath = relPathOf(context, absPath);
    if (entry.name === 'users' && entry.isDirectory()) {
      await scanUsersRoot(context, absPath, { shadow: true });
      continue;
    }
    if (entry.name === 'parties' && entry.isDirectory()) {
      await scanPartiesRoot(context, absPath, { shadow: true });
      continue;
    }
    addSkip(
      context,
      relPath,
      entry.isDirectory()
        ? 'каталог вне схемы .trash — пропущено'
        : 'файл вне схемы .trash — пропущено',
    );
  }
}

async function scanAll(context) {
  let rootEntries;
  try {
    rootEntries = await readdirSorted(context.dataDir);
  } catch (error) {
    addError(
      context,
      '.',
      `не удалось прочитать data-dir${error?.code ? ` (${error.code})` : ''}`,
    );
    return;
  }
  const byName = new Map(rootEntries.map((entry) => [entry.name, entry]));
  const handled = new Set();

  for (const name of ['users', 'parties', '.trash']) {
    const entry = byName.get(name);
    if (!entry) continue;
    handled.add(name);
    if (!entry.isDirectory()) {
      addError(context, name, `ожидается каталог ${name}/, найден файл`);
      continue;
    }
    if (name === 'users') {
      await scanUsersRoot(context, path.join(context.dataDir, 'users'), {
        shadow: false,
      });
    } else if (name === 'parties') {
      await scanPartiesRoot(context, path.join(context.dataDir, 'parties'), {
        shadow: false,
      });
    } else {
      await scanTrashRoot(context, path.join(context.dataDir, '.trash'));
    }
  }

  for (const entry of rootEntries) {
    if (handled.has(entry.name)) continue;
    const absPath = path.join(context.dataDir, entry.name);
    if (entry.name === 'shares.json') {
      if (!entry.isFile()) {
        addError(context, 'shares.json', 'shares.json не файл');
        continue;
      }
      await checkSharesFile(context, absPath);
      continue;
    }
    if (isSkippedName(entry.name)) {
      addSkip(
        context,
        entry.name,
        skipReasonFor(entry.name, entry.isDirectory()),
      );
      continue;
    }
    addSkip(
      context,
      entry.name,
      entry.isDirectory()
        ? 'каталог вне схемы данных — пропущено'
        : 'файл вне схемы данных — пропущено',
    );
  }
}

// ── запись: атомарно, с .bak и маркером истории ─────────────────────────────

async function writeJsonAtomicWithBackup(absPath, data) {
  let stat;
  try {
    stat = await fs.stat(absPath);
  } catch {
    stat = null;
  }
  const mode = stat ? stat.mode & 0o777 : 0o644;
  const dir = path.dirname(absPath);
  const tmpPath = `${absPath}.${process.pid.toString(36)}.${crypto
    .randomBytes(4)
    .toString('hex')}.tmp`;
  let handle = null;
  try {
    handle = await fs.open(tmpPath, 'w', mode);
    await handle.writeFile(JSON.stringify(data), 'utf8');
    try {
      await handle.sync();
    } catch {
      /* ФС может не поддерживать fsync файла */
    }
    await handle.close();
    handle = null;
    await fs.chmod(tmpPath, mode);
    // .bak — строго до подмены; его сбой отменяет запись (файл ещё цел).
    await fs.copyFile(absPath, `${absPath}.bak`);
    await fs.rename(tmpPath, absPath);
    try {
      const dirHandle = await fs.open(dir, 'r');
      try {
        await dirHandle.sync();
      } finally {
        await dirHandle.close();
      }
    } catch {
      /* fsync каталога best effort, как в storage/fs-atomic */
    }
  } catch (error) {
    if (handle !== null) {
      try {
        await handle.close();
      } catch {
        /* уже закрыт */
      }
    }
    try {
      await fs.unlink(tmpPath);
    } catch {
      /* temp уже убран */
    }
    throw error;
  }
}

/** Дописать маркер migration в history/<id>.jsonl (формат appendMigrationMarker). */
async function appendHistoryMarker(plan) {
  const { absPath, createDir, markerLine } = plan;
  const dir = path.dirname(absPath);
  if (createDir) {
    await fs.mkdir(dir, { recursive: true });
  } else {
    const stat = await fs.stat(dir);
    if (!stat.isDirectory()) throw new Error('history не каталог');
  }
  let currentSize = 0;
  let needsNewline = false;
  try {
    const stat = await fs.stat(absPath);
    if (!stat.isFile()) throw new Error('файл истории не файл');
    currentSize = stat.size;
    if (currentSize > 0) {
      const handle = await fs.open(absPath, 'r');
      try {
        const buffer = Buffer.alloc(1);
        await handle.read(buffer, 0, 1, currentSize - 1);
        needsNewline = buffer[0] !== 0x0a;
      } finally {
        await handle.close();
      }
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  const handle = await fs.open(absPath, 'a');
  try {
    await handle.write(`${needsNewline ? '\n' : ''}${markerLine}\n`);
    try {
      await handle.sync();
    } catch {
      /* fsync best effort */
    }
  } finally {
    await handle.close();
  }
}

function isInside(parent, child) {
  const relative = path.relative(parent, child);
  return (
    relative === '' ||
    (!relative.startsWith(`..${path.sep}`) &&
      relative !== '..' &&
      !path.isAbsolute(relative))
  );
}

function stampForFile(date) {
  return date.toISOString().replace(/[:.]/g, '-');
}

/**
 * Полный tar-бэкап data-dir (включая hidden) вне data-dir, mode 600,
 * каталог бэкапа при создании — 700. Целостность проверяется листингом
 * `tar -tzf`; при любом сбое бросает ошибку, apply не начинается.
 */
async function createBackup(context, options) {
  const dataDir = context.dataDir;
  const targetDir = options.backupDir
    ? path.resolve(options.backupDir)
    : path.dirname(dataDir);
  if (isInside(dataDir, targetDir)) {
    throw new UpgradeError(
      'каталог бэкапа не должен лежать внутри data-dir; укажите --backup-dir вне него',
    );
  }

  let createdDir = false;
  try {
    const stat = await fs.stat(targetDir);
    if (!stat.isDirectory()) {
      throw new UpgradeError(
        'каталог бэкапа (--backup-dir) указывает на файл, а не на каталог',
      );
    }
  } catch (error) {
    if (error instanceof UpgradeError) throw error;
    if (error?.code !== 'ENOENT') {
      throw new UpgradeError(
        `не удалось открыть каталог бэкапа (${error?.code ?? 'ошибка'})`,
      );
    }
    try {
      await fs.mkdir(targetDir, { recursive: true, mode: 0o700 });
      await fs.chmod(targetDir, 0o700);
      createdDir = true;
    } catch (mkdirError) {
      throw new UpgradeError(
        `не удалось создать каталог бэкапа (${mkdirError?.code ?? 'ошибка'})`,
      );
    }
  }

  const baseName = path.basename(dataDir) || 'data';
  const stamp = stampForFile(new Date());
  let archivePath = path.join(
    targetDir,
    `${baseName}.upgrade-backup-${stamp}.tar.gz`,
  );
  for (let attempt = 1; attempt < 100; attempt += 1) {
    try {
      await fs.access(archivePath);
      archivePath = path.join(
        targetDir,
        `${baseName}.upgrade-backup-${stamp}-${attempt}.tar.gz`,
      );
    } catch {
      break;
    }
  }
  const partialPath = `${archivePath}.partial`;
  try {
    // Файл создаём сразу с 0600: в каталоге с широкими правами архив с
    // секретами не должен ни секунды быть доступен другим.
    await fs.writeFile(partialPath, '', { mode: 0o600 });
  } catch (error) {
    throw new UpgradeError(
      `не удалось создать файл бэкапа (${error?.code ?? 'ошибка'})`,
    );
  }

  const run = spawnSync('tar', ['-czf', partialPath, '-C', dataDir, '.'], {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
  if (run.error || run.status !== 0) {
    try {
      await fs.unlink(partialPath);
    } catch {
      /* partial мог не появиться */
    }
    throw new UpgradeError(
      `не удалось создать tar-бэкап (${run.error?.code ?? `tar exit ${run.status}`})`,
    );
  }
  try {
    await fs.chmod(partialPath, 0o600);
  } catch {
    /* chmod мог не сработать на экзотической ФС */
  }

  const listing = spawnSync('tar', ['-tzf', partialPath], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  if (listing.error || listing.status !== 0) {
    try {
      await fs.unlink(partialPath);
    } catch {
      /* ignore */
    }
    throw new UpgradeError('бэкап не прошёл проверку целостности (tar -tzf)');
  }
  const entries = listing.stdout
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean).length;
  if (entries === 0) {
    try {
      await fs.unlink(partialPath);
    } catch {
      /* ignore */
    }
    throw new UpgradeError('бэкап пуст — проверка целостности не пройдена');
  }

  let bytes = 0;
  try {
    bytes = (await fs.stat(partialPath)).size;
    await fs.rename(partialPath, archivePath);
    await fs.chmod(archivePath, 0o600);
  } catch (error) {
    try {
      await fs.unlink(partialPath);
    } catch {
      /* ignore */
    }
    throw new UpgradeError(
      `не удалось сохранить бэкап (${error?.code ?? 'ошибка'})`,
    );
  }

  return {
    path: archivePath,
    bytes,
    entries,
    dirMode: createdDir ? 0o700 : null,
  };
}

async function applyChanges(context) {
  let aborted = false;
  for (const change of context.changes) {
    if (aborted) {
      change.status = 'pending';
      continue;
    }
    try {
      await writeJsonAtomicWithBackup(change.absPath, change.data);
      change.applied = true;
      change.status = 'applied';
      context.counts.applied += 1;
      context.counts.bakFiles += 1;
      if (change.kind === 'character' && change.history) {
        try {
          await appendHistoryMarker(change.history);
          change.historyWritten = true;
          context.counts.historyMarkers += 1;
        } catch (error) {
          change.historyWritten = false;
          addError(
            context,
            relPathOf(context, change.history.absPath),
            `не удалось дописать маркер migration в history (${error?.code ?? 'ошибка'})`,
          );
          aborted = true;
        }
      }
    } catch (error) {
      change.applied = false;
      change.status = 'failed';
      addError(
        context,
        change.path,
        `не удалось записать файл (${error?.code ?? error?.message ?? 'ошибка'})`,
      );
      aborted = true;
    }
  }
}

// ── отчёт ───────────────────────────────────────────────────────────────────

function historyStatusFor(change, mode) {
  if (!change.history) return 'skipped';
  if (mode === 'dry-run') return 'would-append';
  if (change.historyWritten === true) return 'appended';
  if (change.applied) return 'failed';
  return 'pending';
}

function presentChange(change, mode) {
  const details = { ...change.details };
  if (change.kind === 'character') {
    details.historyMarker = historyStatusFor(change, mode);
  }
  const result = {
    kind: change.kind,
    path: change.path,
    fromVersion: change.fromVersion,
    toVersion: change.toVersion,
    applied: change.applied === true,
    trash: change.path.startsWith('.trash/'),
    details,
  };
  if (mode === 'apply' && change.status) result.status = change.status;
  return result;
}

function buildReport(context, mode) {
  const backup = context.backup
    ? {
        path: context.backup.path,
        bytes: context.backup.bytes,
        entries: context.backup.entries,
        dirMode: context.backup.dirMode
          ? `0${context.backup.dirMode.toString(8)}`
          : null,
      }
    : null;
  // Сводка по преобразованиям: сколько legacy-полей удалено, выборов развилок
  // перенесено, глав создано, сцен мигрировано и записей invite/display
  // очищено (в отчёт — только числа).
  const totals = {
    legacyFieldsRemoved: 0,
    rankChoicesTransferred: 0,
    invitesCleared: 0,
    displaysCleared: 0,
    invitesKept: 0,
    displaysKept: 0,
    chaptersCreated: 0,
    locationsResized: 0,
    scenesMigrated: 0,
    wallAreas: 0,
    wallLines: 0,
  };
  for (const change of context.changes) {
    const details = change.details ?? {};
    if (Array.isArray(details.removedFields)) {
      totals.legacyFieldsRemoved += details.removedFields.length;
    }
    if (details.rankChoices) {
      totals.rankChoicesTransferred += details.rankChoices.transferred;
    }
    if (details.invite === 'cleared') totals.invitesCleared += 1;
    else if (details.invite === 'kept') totals.invitesKept += 1;
    if (details.display === 'cleared') totals.displaysCleared += 1;
    else if (details.display === 'kept') totals.displaysKept += 1;
    if (typeof details.chaptersCreated === 'number') {
      totals.chaptersCreated += details.chaptersCreated;
    }
    if (typeof details.locationsResized === 'number') {
      totals.locationsResized += details.locationsResized;
    }
    if (change.kind === 'scene') {
      totals.scenesMigrated += 1;
      totals.wallAreas += Number(details.wallAreas ?? 0);
      totals.wallLines += Number(details.wallLines ?? 0);
    }
  }
  const report = {
    tool: 'data:upgrade',
    mode,
    auto: context.auto === true,
    ok: context.errors.length === 0,
    dataDir: context.dataDir,
    inviteKey: { source: context.keys.source },
    lock: context.lock,
    backup,
    counts: {
      ...context.counts,
      ...totals,
      changes: context.changes.length,
      skipped: context.skipped.length,
      warnings: context.warnings.length,
      errors: context.errors.length,
    },
    changes: context.changes.map((change) => presentChange(change, mode)),
    noops: context.noops,
    skipped: context.skipped,
    warnings: context.warnings,
    errors: context.errors,
  };
  return report;
}

function statusSummary(report) {
  const { counts } = report;
  return (
    `профили: ${counts.profiles.scanned} (изменить ${counts.profiles.changed}, без изменений ${counts.profiles.unchanged}); ` +
    `листы: ${counts.characters.scanned} (${counts.characters.changed}/${counts.characters.unchanged}); ` +
    `сцены: ${counts.scenes.scanned} (${counts.scenes.changed}/${counts.scenes.unchanged}); ` +
    `столы: ${counts.parties.scanned} (${counts.parties.changed}/${counts.parties.unchanged}); ` +
    `docs: ${counts.docs.checked}, invites: ${counts.invites.checked}, shares: ${counts.shares.checked}`
  );
}

function describeChange(change) {
  const d = change.details;
  const parts = [`${change.fromVersion} → ${change.toVersion}`];
  if (change.kind === 'profile') {
    if (d.removedFields.length > 0) {
      parts.push(`удалить поля: ${d.removedFields.join(', ')}`);
    }
    if (d.emailToUsername) parts.push('email → username');
    if (d.hashedRecoveryPhrase) parts.push('recovery-фраза → scrypt');
    if (d.defaultsFilled.length > 0) {
      parts.push(`дозаполнить: ${d.defaultsFilled.join(', ')}`);
    }
  } else if (change.kind === 'character') {
    if (d.removedFields.length > 0) {
      parts.push(`удалить поля: ${d.removedFields.join(', ')}`);
    }
    if (d.rankChoices) {
      parts.push(
        `rankChoices: перенесено ${d.rankChoices.transferred}, сохранено ${d.rankChoices.keptExisting}, всего ${d.rankChoices.total}`,
      );
    }
    parts.push(`rev ${d.revFrom} → ${d.revTo}`);
    parts.push(`history: ${d.historyMarker}`);
  } else if (change.kind === 'scene') {
    if (d.primitivesConverted > 0) {
      parts.push(`v1: примитивов преобразовано ${d.primitivesConverted}`);
    }
    if (d.pathsConverted > 0) {
      parts.push(
        `path → контуры: ${d.pathsConverted} (сегментов ${d.segmentsConverted})`,
      );
    }
    if (d.chapterId) {
      parts.push(`папка → глава ${d.chapterId}`);
    } else if (d.folderConverted === false) {
      parts.push('без главы');
    }
    parts.push(`rev ${d.revFrom} → ${d.revTo}`);
  } else if (change.kind === 'party') {
    if (d.removedFields.length > 0) {
      parts.push(`удалить поля: ${d.removedFields.join(', ')}`);
    }
    if (d.invite !== 'untouched') {
      parts.push(`invite: ${d.invite}`, `display: ${d.display}`);
    }
    if (typeof d.chaptersCreated === 'number') {
      parts.push(`глав создано ${d.chaptersCreated}`);
    }
    if (typeof d.locationsResized === 'number' && d.locationsResized > 0) {
      parts.push(
        `локаций ${d.locationsTotal}, холст добавлен ${d.locationsResized}`,
      );
    }
    parts.push(`rev ${d.revFrom} → ${d.revTo}`);
  }
  if (d.backup) parts.push(`.bak: ${d.backup}`);
  return parts.join('; ');
}

function renderHuman(context, mode) {
  const report = buildReport(context, mode);
  const lines = [];
  const title = context.auto
    ? mode === 'apply'
      ? 'AUTO (запись выполнена)'
      : 'AUTO (запись не выполнялась)'
    : mode === 'apply'
      ? 'APPLY (запись)'
      : 'DRY-RUN (запись не выполняется)';
  lines.push(`data:upgrade — ${title}`);
  lines.push(`data-dir: ${context.dataDir}`);
  lines.push(
    `ключ invite/display: ${
      context.keys.source === 'none' ? 'нет' : context.keys.source
    }`,
  );
  const lock = context.lock;
  if (lock.state === 'live') {
    lines.push(`лок экземпляра: ЖИВ (PID ${lock.pid}) — запись запрещена`);
  } else if (lock.state === 'dead') {
    lines.push(
      `лок экземпляра: брошен (PID ${lock.pid} не жив) — не блокирует`,
    );
  } else if (lock.state === 'broken' || lock.state === 'unreadable') {
    lines.push('лок экземпляра: битый/нечитаемый — не блокирует, не удаляется');
  } else {
    lines.push('лок экземпляра: нет');
  }
  if (context.backup) {
    lines.push(
      `бэкап: ${context.backup.path} (${context.backup.bytes} байт, записей ${context.backup.entries})`,
    );
  } else if (mode === 'apply') {
    lines.push('бэкап: не требовался (изменений нет)');
  }
  lines.push(`итоги: ${statusSummary(report)}`);
  if (context.changes.length > 0) {
    const { counts } = report;
    lines.push(
      `преобразования: legacy-полей удалено ${counts.legacyFieldsRemoved}; ` +
        `rankChoices перенесено ${counts.rankChoicesTransferred}; ` +
        `глав создано ${counts.chaptersCreated}; ` +
        `сцен мигрировано ${counts.scenesMigrated}; ` +
        `стены: area ${counts.wallAreas} / line ${counts.wallLines}; ` +
        `invite очищено ${counts.invitesCleared} (сохранено ${counts.invitesKept}); ` +
        `display очищено ${counts.displaysCleared} (сохранено ${counts.displaysKept})`,
    );
  }
  lines.push('');

  if (context.changes.length === 0) {
    lines.push('Изменений нет: данные уже на целевой точке.');
  } else {
    lines.push(
      `${mode === 'apply' ? 'Изменения' : 'Планируемые изменения'}: ${context.changes.length}`,
    );
    for (const change of context.changes) {
      const applied =
        mode === 'apply'
          ? change.applied
            ? '✓'
            : change.status === 'failed'
              ? '✗'
              : '·'
          : '·';
      lines.push(
        `  ${applied} [${change.kind}] ${change.path}: ${describeChange(change)}`,
      );
    }
  }

  if (context.noops.length > 0) {
    lines.push('');
    lines.push(`Без изменений (уже целевая версия): ${context.noops.length}`);
    for (const noop of context.noops) {
      lines.push(`  = [${noop.kind}] ${noop.path} (v${noop.version})`);
    }
  }
  if (context.skipped.length > 0) {
    lines.push('');
    lines.push(`Пропущено: ${context.skipped.length}`);
    for (const skip of context.skipped) {
      lines.push(`  - ${skip.path} — ${skip.reason}`);
    }
  }
  if (context.warnings.length > 0) {
    lines.push('');
    lines.push(`Предупреждения: ${context.warnings.length}`);
    for (const warning of context.warnings) {
      lines.push(
        `  ! ${warning.path ? `${warning.path}: ` : ''}${warning.message}`,
      );
    }
  }
  if (context.errors.length > 0) {
    lines.push('');
    lines.push(`Ошибки: ${context.errors.length}`);
    for (const error of context.errors) {
      lines.push(`  ✗ ${error.path ? `${error.path}: ` : ''}${error.message}`);
    }
  } else if (context.auto && mode === 'dry-run' && context.changes.length > 0) {
    lines.push('');
    lines.push(
      'Автоматическое обновление не выполнено: есть ошибки; данные не изменялись.',
    );
  } else if (mode === 'dry-run' && context.changes.length > 0) {
    lines.push('');
    lines.push(
      'Dry-run: ничего не записано. Проверьте отчёт и запустите с --apply (создастся полный tar-бэкап).',
    );
  }
  return `${lines.join('\n')}\n`;
}

/** Короткий ответ `--auto` на актуальных данных: полный отчёт шумит в логах старта. */
function renderAutoSummary(context) {
  const counts = context.counts;
  const lines = [
    `data:upgrade: данные в ${context.dataDir} уже на целевой версии; изменений нет ` +
      `(профили ${counts.profiles.scanned}, листы ${counts.characters.scanned}, ` +
      `сцены ${counts.scenes.scanned}, столы ${counts.parties.scanned}).`,
  ];
  for (const warning of context.warnings) {
    lines.push(
      `  ! ${warning.path ? `${warning.path}: ` : ''}${warning.message}`,
    );
  }
  return `${lines.join('\n')}\n`;
}

// ── проверка лока и main ────────────────────────────────────────────────────

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

async function inspectInstanceLock(dataDir) {
  const file = path.join(dataDir, INSTANCE_LOCK_FILE);
  let raw;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return { state: 'absent' };
    return { state: 'unreadable', code: error?.code ?? 'read-error' };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { state: 'broken' };
  }
  if (!isRecord(parsed) || !Number.isInteger(parsed.pid)) {
    return { state: 'broken' };
  }
  if (isPidAlive(parsed.pid)) {
    return { state: 'live', pid: parsed.pid };
  }
  return { state: 'dead', pid: parsed.pid };
}

function outputFatal(mode, dataDir, message, json) {
  if (json) {
    process.stdout.write(
      `${JSON.stringify(
        {
          tool: 'data:upgrade',
          mode,
          ok: false,
          dataDir,
          errors: [{ path: null, message }],
        },
        null,
        2,
      )}\n`,
    );
  } else {
    process.stderr.write(`data:upgrade: ${message}\n`);
  }
}

function outputAutoSkip(dataDir, reason, message, json) {
  if (json) {
    process.stdout.write(
      `${JSON.stringify(
        {
          tool: 'data:upgrade',
          mode: 'auto',
          ok: true,
          dataDir,
          skipped: true,
          reason,
          message,
        },
        null,
        2,
      )}\n`,
    );
  } else {
    process.stdout.write(`data:upgrade: ${message}\n`);
  }
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(usage());
    return 0;
  }

  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`data:upgrade: ${error.message}\n`);
    return 1;
  }
  options.dataDir = options.dataDir
    ? path.resolve(options.dataDir)
    : defaultDataDir();
  if (!options.backupDir) options.backupDir = envBackupDir();

  if (options.mode === 'auto' && autoUpgradeDisabled()) {
    outputAutoSkip(
      options.dataDir,
      'auto-disabled',
      'автоматическое обновление отключено (DCS_AUTO_UPGRADE=0)',
      options.json,
    );
    return 0;
  }

  let dataStat;
  try {
    dataStat = await fs.stat(options.dataDir);
  } catch (error) {
    // Первый запуск свежего чекаута/архива: приложение само создаст каталог.
    if (options.mode === 'auto' && error?.code === 'ENOENT') {
      outputAutoSkip(
        options.dataDir,
        'data-dir-missing',
        `каталог данных ${options.dataDir} ещё не создан — пропуск`,
        options.json,
      );
      return 0;
    }
    outputFatal(
      options.mode,
      options.dataDir,
      `нет каталога данных: ${options.dataDir}`,
      options.json,
    );
    return 1;
  }
  if (!dataStat.isDirectory()) {
    outputFatal(
      options.mode,
      options.dataDir,
      `data-dir не является каталогом: ${options.dataDir}`,
      options.json,
    );
    return 1;
  }

  const context = createContext(options);
  context.lock = await inspectInstanceLock(options.dataDir);

  if (context.lock.state === 'live' && options.mode === 'apply') {
    outputFatal(
      options.mode,
      options.dataDir,
      `data-dir занят живым процессом (PID ${context.lock.pid}, .instance.lock); --apply отменён, лок не изменён`,
      options.json,
    );
    return 1;
  }
  if (context.lock.state === 'live') {
    addWarning(
      context,
      INSTANCE_LOCK_FILE,
      `data-dir занят живым процессом (PID ${context.lock.pid}); чтение продолжается, запись запрещена`,
    );
  }

  try {
    context.keys = await resolveInviteKeys({
      inviteKey: options.inviteKey,
      sessionSecretPath: path.join(options.dataDir, SESSION_SECRET_FILE),
    });
  } catch (error) {
    outputFatal(
      options.mode,
      options.dataDir,
      error?.message ?? 'не удалось разобрать ключ invite/display',
      options.json,
    );
    return 1;
  }

  await scanAll(context);

  const hasErrors = context.errors.length > 0;
  const auto = options.mode === 'auto';
  if (auto && context.lock.state === 'live' && context.changes.length > 0) {
    outputFatal(
      options.mode,
      options.dataDir,
      `data-dir занят живым процессом (PID ${context.lock.pid}, .instance.lock); --auto отменён, лок не изменён`,
      options.json,
    );
    return 1;
  }

  // Автоматический режим применяет только полностью чистый план: ошибки и
  // живой лок оставляют данные нетронутыми, как и ручной --apply.
  const effectiveMode =
    options.mode === 'apply' ||
    (auto && !hasErrors && context.changes.length > 0)
      ? 'apply'
      : 'dry-run';
  if (effectiveMode === 'apply' && !hasErrors && context.changes.length > 0) {
    try {
      context.backup = await createBackup(context, {
        backupDir: options.backupDir,
      });
    } catch (error) {
      addError(context, null, error?.message ?? 'не удалось создать бэкап');
    }
    if (context.errors.length === 0) {
      await applyChanges(context);
    }
  }

  const report = buildReport(context, effectiveMode);
  // В отчёте mode — запрошенный режим (`--auto` тоже виден как auto), а
  // применённые изменения и статусы считаются по effectiveMode.
  report.mode = options.mode;
  if (options.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else if (auto && !hasErrors && context.changes.length === 0) {
    process.stdout.write(renderAutoSummary(context));
  } else {
    process.stdout.write(renderHuman(context, effectiveMode));
  }

  if (context.errors.length > 0) return 1;
  if (options.mode === 'dry-run' && context.changes.length > 0) return 2;
  if (auto && context.changes.length > 0 && context.counts.applied === 0) {
    return 1;
  }
  return 0;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    process.stderr.write(
      `data:upgrade: внутренняя ошибка (${error?.name ?? 'Error'})\n`,
    );
    process.exitCode = 1;
  });
