#!/usr/bin/env node
/**
 * Управление теневыми копиями удалённых аккаунтов и столов.
 *
 * Это операторский инструмент, а не пользовательский API: он работает
 * напрямую с data-dir, не требует сессии и предназначен для восстановления
 * данных в течение срока хранения (14 дней).
 *
 *   node scripts/trash.mjs list
 *   node scripts/trash.mjs restore-account <uid|каталог>
 *   node scripts/trash.mjs list-parties
 *   node scripts/trash.mjs restore-party <partyId|каталог>
 *   node scripts/trash.mjs purge [--all] [--yes]
 *   node scripts/trash.mjs acts [--json]
 *   node scripts/trash.mjs journal
 *
 * `restore-account` возвращает каталог в `users/<uid>`, убирает служебный
 * `meta.json` и удаляет производные индексы логинов/почты/резервов: они
 * пересоберутся при старте или первом входе. Пароль, TOTP и листы
 * восстанавливаются вместе с каталогом; гостевые ссылки и сессии — нет.
 *
 * `restore-party` возвращает каталог стола в `parties/<partyId>`, не
 * перезаписывая уже существующий стол, и убирает `meta.json`. Участники
 * получают доступ обратно без дополнительных действий; архивная метка
 * (`archivedAt`) остаётся как была. `purge` по-прежнему чистит только
 * аккаунты: тени столов приложение удаляет само по сроку.
 *
 * `purge` пишет акт об уничтожении и строку журнала в `<data-dir>/destruction/`;
 * `acts` показывает акты, `journal` выгружает журнал (JSONL) для обработки.
 * Акт и выгрузка хранятся три года с момента уничтожения (приказ Роскомнадзора
 * № 179); старые записи удаляет суточная уборка приложения.
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const RETENTION_DAYS = 14;
/** п. 8 приказа Роскомнадзора № 179: акт и выгрузка из журнала — три года. */
const ACT_RETENTION_DAYS = 3 * 365;
const ACT_RETENTION_MS = ACT_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const UID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DEFAULT_OPERATOR = {
  name: '',
  postalAddress: '',
  contactEmail: 'ruslan@thfree.ru',
  registryNumber: '',
};
const ACT_CATEGORIES = {
  account: [
    'учётная запись и вход: логин, отображаемое имя, хэши пароля и фразы восстановления, TOTP-секрет, резервные коды',
    'листы персонажей, архив, корзина и история изменений',
    'почтовый контакт (если был указан)',
  ],
  character: ['лист персонажа', 'история изменений листа'],
  party: [
    'параметры стола, участники и гранты',
    'заметки мастера и раздатки',
    'журнал сессий',
    'векторные сцены',
    'ссылка на экран стола',
  ],
};
const ACT_REASON_TEXT = {
  retention_expired: 'истёк срок хранения в корзине (14 дней)',
  user_request: 'пользователь удалил запись из корзины досрочно',
  operator_purge: 'оператор очистил корзину досрочно (trash purge)',
};
const ACT_METHOD_TEXT =
  'файловое удаление файлов и каталогов (unlink / rm -rf) в каталоге данных; ' +
  'резервные копии перезаписываются при ротации (до 30 дней)';

/**
 * Формат id стола продублирован из `src/lib/parties/ids.ts`: скрипт
 * операторский и не тянет TypeScript-модули приложения. Id обязан быть
 * безопасен для пути, поэтому проверяется и при восстановлении.
 */
const PARTY_ID_RE = /^p_[0-9A-HJKMNP-TV-Z]{10}$/;

function isPartyId(value) {
  return typeof value === 'string' && PARTY_ID_RE.test(value);
}

function dataDir() {
  const fromEnv = process.env.DCS_DATA_DIR;
  return path.resolve(
    fromEnv && fromEnv.trim() !== ''
      ? fromEnv.trim()
      : path.join(process.cwd(), 'data'),
  );
}

function accountTrashDir() {
  return path.join(dataDir(), '.trash', 'users');
}

function partyTrashDir() {
  return path.join(dataDir(), '.trash', 'parties');
}

/**
 * Перемещение с фолбэком на EXDEV: data-dir может лежать на 9p/overlayfs,
 * где rename между каталогами запрещён. Копируем и удаляем источник.
 */
function movePath(source, destination) {
  try {
    fs.renameSync(source, destination);
  } catch (error) {
    if (error?.code !== 'EXDEV') throw error;
    fs.cpSync(source, destination, { recursive: true, force: true });
    fs.rmSync(source, { recursive: true, force: true });
  }
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function listAccounts() {
  const root = accountTrashDir();
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const items = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(root, entry.name);
    const meta = readJson(path.join(dir, 'meta.json'));
    const expiresAt = meta?.expiresAt ? Date.parse(meta.expiresAt) : NaN;
    items.push({
      dir,
      name: entry.name,
      uid: typeof meta?.uid === 'string' ? meta.uid : null,
      deletedAt: typeof meta?.deletedAt === 'string' ? meta.deletedAt : null,
      expiresAt: Number.isFinite(expiresAt)
        ? new Date(expiresAt).toISOString()
        : null,
      expired: Number.isFinite(expiresAt) ? expiresAt <= Date.now() : false,
    });
  }
  return items.sort((a, b) => a.name.localeCompare(b.name));
}

/** Id стола: из метаданных, а при их отсутствии — из имени каталога. */
function partyIdFromEntry(dirName, meta) {
  if (isPartyId(meta?.partyId)) return meta.partyId;
  const dash = dirName.indexOf('-');
  const candidate = dash === -1 ? dirName : dirName.slice(0, dash);
  return isPartyId(candidate) ? candidate : null;
}

function listParties() {
  const root = partyTrashDir();
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const items = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(root, entry.name);
    const meta = readJson(path.join(dir, 'meta.json'));
    const expiresAt = meta?.expiresAt ? Date.parse(meta.expiresAt) : NaN;
    items.push({
      dir,
      name: entry.name,
      partyId: partyIdFromEntry(entry.name, meta),
      nameLabel: typeof meta?.name === 'string' ? meta.name : null,
      ownerUid: typeof meta?.ownerUid === 'string' ? meta.ownerUid : null,
      reason: typeof meta?.reason === 'string' ? meta.reason : null,
      deletedAt: typeof meta?.deletedAt === 'string' ? meta.deletedAt : null,
      expiresAt: Number.isFinite(expiresAt)
        ? new Date(expiresAt).toISOString()
        : null,
      expired: Number.isFinite(expiresAt) ? expiresAt <= Date.now() : false,
    });
  }
  return items.sort((a, b) => a.name.localeCompare(b.name));
}

/** Рекурсивное слияние объектов: повторяет порядок конфига приложения. */
function mergeConfig(base, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return base;
  const result =
    base && typeof base === 'object' && !Array.isArray(base) ? { ...base } : {};
  for (const [key, value] of Object.entries(patch)) {
    const current = result[key];
    result[key] =
      value && typeof value === 'object' && !Array.isArray(value)
        ? mergeConfig(
            current && typeof current === 'object' && !Array.isArray(current)
              ? current
              : {},
            value,
          )
        : value;
  }
  return result;
}

/**
 * Реквизиты оператора и название ИСПДн для акта. Читаем тот же конфиг, что и
 * приложение (`DCS_CONFIG_PATH` или `dcs.config.json`, затем `DCS_CONFIG`), но
 * молча падаем на умолчания: операторский скрипт не должен отказываться
 * удалять данные из-за нечитаемого конфига.
 */
function operatorConfig() {
  let raw = {};
  const file =
    process.env.DCS_CONFIG_PATH?.trim() ||
    path.join(process.cwd(), 'dcs.config.json');
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    raw = {};
  }
  const inline = process.env.DCS_CONFIG?.trim();
  if (inline) {
    try {
      raw = mergeConfig(raw, JSON.parse(inline));
    } catch {
      // Некорректный inline-конфиг приложение всё равно не примет на старте.
    }
  }
  const instance =
    raw && typeof raw.instance === 'object' && raw.instance ? raw.instance : {};
  const legal =
    raw && typeof raw.legal === 'object' && raw.legal ? raw.legal : {};
  const operator =
    legal.operator && typeof legal.operator === 'object' ? legal.operator : {};
  const pick = (value, fallback) =>
    typeof value === 'string' ? value : fallback;
  return {
    informationSystem:
      pick(instance.publicName, 'Digital Character Sheets').trim() ||
      'Digital Character Sheets',
    operator: {
      name: pick(operator.name, DEFAULT_OPERATOR.name),
      postalAddress: pick(
        operator.postalAddress,
        DEFAULT_OPERATOR.postalAddress,
      ),
      contactEmail: pick(operator.contactEmail, DEFAULT_OPERATOR.contactEmail),
      registryNumber: pick(
        operator.registryNumber,
        DEFAULT_OPERATOR.registryNumber,
      ),
    },
  };
}

/** Акт об уничтожении в формате `src/lib/trash.ts` (приказ № 179). */
function buildAct({ kind, uid, objectId, reason, now, performedBy }) {
  const config = operatorConfig();
  const destroyedAt = new Date(now).toISOString();
  return {
    version: 1,
    id: `act_${destroyedAt.replace(/[-:.]/g, '')}_${randomBytes(4).toString('hex')}`,
    destroyedAt,
    retainUntil: new Date(now + ACT_RETENTION_MS).toISOString(),
    operator: config.operator,
    processor: null,
    informationSystem: config.informationSystem,
    subject: {
      kind,
      uid: typeof uid === 'string' && UID_RE.test(uid) ? uid : null,
      objectId: typeof objectId === 'string' && objectId ? objectId : null,
    },
    categories: [...ACT_CATEGORIES[kind]],
    method: 'file_delete',
    methodText: ACT_METHOD_TEXT,
    reason,
    reasonText: ACT_REASON_TEXT[reason],
    performedBy,
    responsible: config.operator.name.trim() ? config.operator.name : null,
    signature: null,
  };
}

function writeAct(act) {
  const root = path.join(dataDir(), 'destruction');
  fs.mkdirSync(path.join(root, 'acts'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'acts', `${act.id}.json`),
    `${JSON.stringify(act, null, 2)}\n`,
    { mode: 0o600 },
  );
  const entry = {
    event: 'destruction',
    actId: act.id,
    destroyedAt: act.destroyedAt,
    retainUntil: act.retainUntil,
    subject: act.subject,
    categories: act.categories,
    informationSystem: act.informationSystem,
    reason: act.reason,
    reasonText: act.reasonText,
  };
  fs.appendFileSync(
    path.join(root, 'journal.jsonl'),
    `${JSON.stringify(entry)}\n`,
    { mode: 0o600 },
  );
}

function listActs() {
  const dir = path.join(dataDir(), 'destruction', 'acts');
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const acts = [];
  for (const name of names.filter((entry) => entry.endsWith('.json')).sort()) {
    const act = readJson(path.join(dir, name));
    if (act && typeof act === 'object') acts.push(act);
  }
  return acts;
}

function cmdActs(asJson) {
  const acts = listActs();
  if (asJson) {
    console.log(JSON.stringify(acts, null, 2));
    return;
  }
  if (acts.length === 0) {
    console.log('Актов об уничтожении нет.');
    return;
  }
  for (const act of acts) {
    const subject = act.subject ?? {};
    console.log(
      `${act.id}  ${act.destroyedAt ?? '?'}  ${subject.kind ?? '?'}` +
        `  uid=${subject.uid ?? '-'}  object=${subject.objectId ?? '-'}` +
        `  reason=${act.reason ?? '?'}`,
    );
  }
}

/** Выгрузка журнала уничтожения: JSONL как есть, для автоматизированной обработки. */
function cmdJournal() {
  const file = path.join(dataDir(), 'destruction', 'journal.jsonl');
  try {
    process.stdout.write(fs.readFileSync(file, 'utf8'));
  } catch {
    // Журнала ещё нет — пустая выгрузка.
  }
}

function usage() {
  console.log(`Использование:
  node scripts/trash.mjs list
  node scripts/trash.mjs restore-account <uid|каталог>
  node scripts/trash.mjs list-parties
  node scripts/trash.mjs restore-party <partyId|каталог>
  node scripts/trash.mjs purge [--all] [--yes]
  node scripts/trash.mjs acts [--json]
  node scripts/trash.mjs journal

DCS_DATA_DIR — каталог данных (по умолчанию ./data).
Срок хранения теневой копии — ${RETENTION_DAYS} дней; purge без --all удаляет
только просроченные записи аккаунтов. Тени столов чистятся приложением по
сроку; restore-party возвращает стол в parties/<partyId>, не перезаписывая
существующий.
purge пишет акт об уничтожении и строку журнала в <data-dir>/destruction/;
acts показывает акты, journal выгружает журнал (JSONL). Акт и выгрузка
хранятся ${ACT_RETENTION_DAYS} дней (три года, приказ Роскомнадзора № 179).`);
}

function cmdList() {
  const items = listAccounts();
  if (items.length === 0) {
    console.log('Теневых копий аккаунтов нет.');
    return;
  }
  for (const item of items) {
    console.log(
      `${item.expired ? ' expired ' : ' active  '} ${item.name}` +
        `  uid=${item.uid ?? '?'}  expiresAt=${item.expiresAt ?? '?'}`,
    );
  }
}

function cmdRestore(target) {
  if (!target) {
    console.error('restore-account: нужен uid или каталог теневой копии.');
    process.exitCode = 2;
    return;
  }

  const items = listAccounts();
  const item = items.find(
    (candidate) =>
      candidate.name === target ||
      candidate.dir === path.resolve(target) ||
      candidate.uid === target,
  );
  if (!item) {
    console.error(`restore-account: копия не найдена: ${target}`);
    process.exitCode = 1;
    return;
  }

  const meta = readJson(path.join(item.dir, 'meta.json'));
  const uid = typeof meta?.uid === 'string' ? meta.uid : item.uid;
  if (!uid) {
    console.error('restore-account: в meta.json нет uid.');
    process.exitCode = 1;
    return;
  }

  const destination = path.join(dataDir(), 'users', uid);
  if (fs.existsSync(destination)) {
    console.error(
      `restore-account: users/${uid} уже существует, не перезаписываю.`,
    );
    process.exitCode = 1;
    return;
  }

  fs.mkdirSync(path.dirname(destination), { recursive: true });
  movePath(item.dir, destination);
  try {
    fs.unlinkSync(path.join(destination, 'meta.json'));
  } catch {
    // Служебный файл мог не записаться — не мешает восстановлению.
  }
  for (const indexFile of ['logins.json', 'emails.json', 'reservations.json']) {
    try {
      fs.unlinkSync(path.join(dataDir(), 'index', indexFile));
    } catch {
      // Индексы производные и пересоберутся на старте.
    }
  }
  console.log(`Восстановлен аккаунт ${uid} → users/${uid}.`);
}

function cmdListParties() {
  const items = listParties();
  if (items.length === 0) {
    console.log('Теневых копий столов нет.');
    return;
  }
  for (const item of items) {
    const reason = item.reason ? `  reason=${item.reason}` : '';
    console.log(
      `${item.expired ? ' expired ' : ' active  '} ${item.name}` +
        `  partyId=${item.partyId ?? '?'}  name=${item.nameLabel ?? '?'}` +
        `  owner=${item.ownerUid ?? '?'}${reason}` +
        `  expiresAt=${item.expiresAt ?? '?'}`,
    );
  }
}

function cmdRestoreParty(target) {
  if (!target) {
    console.error('restore-party: нужен partyId или каталог теневой копии.');
    process.exitCode = 2;
    return;
  }

  const root = partyTrashDir();
  const items = listParties();
  const item = items.find(
    (candidate) =>
      candidate.name === target ||
      candidate.dir === path.resolve(target) ||
      candidate.partyId === target,
  );
  if (!item) {
    console.error(`restore-party: копия не найдена: ${target}`);
    process.exitCode = 1;
    return;
  }

  // Каталог обязан быть непосредственным ребёнком `.trash/parties`: путь
  // оператора не должен вывести восстановление за пределы корзины.
  const resolved = path.resolve(item.dir);
  if (path.dirname(resolved) !== path.resolve(root)) {
    console.error(
      `restore-party: каталог вне .trash/parties, отказываюсь: ${item.dir}`,
    );
    process.exitCode = 1;
    return;
  }

  if (!isPartyId(item.partyId)) {
    console.error(
      `restore-party: в meta.json нет безопасного partyId: ${item.name}`,
    );
    process.exitCode = 1;
    return;
  }

  const destination = path.join(dataDir(), 'parties', item.partyId);
  if (fs.existsSync(destination)) {
    console.error(
      `restore-party: parties/${item.partyId} уже существует, не перезаписываю.`,
    );
    process.exitCode = 1;
    return;
  }

  fs.mkdirSync(path.dirname(destination), { recursive: true });
  movePath(item.dir, destination);
  try {
    fs.unlinkSync(path.join(destination, 'meta.json'));
  } catch {
    // Служебный файл мог не записаться — не мешает восстановлению.
  }
  console.log(`Восстановлен стол ${item.partyId} → parties/${item.partyId}.`);
}

function cmdPurge(all, yes) {
  const items = listAccounts().filter((item) => all || item.expired);
  if (items.length === 0) {
    console.log('Нечего очищать.');
    return;
  }
  if (!yes) {
    console.error(
      `Будет удалено записей: ${items.length}. Повторите с --yes, чтобы подтвердить.`,
    );
    process.exitCode = 2;
    return;
  }
  let failed = 0;
  for (const item of items) {
    fs.rmSync(item.dir, { recursive: true, force: true });
    try {
      const reason = item.expired ? 'retention_expired' : 'operator_purge';
      const act = buildAct({
        kind: 'account',
        uid: item.uid,
        objectId: item.uid ? null : item.name,
        reason,
        now: Date.now(),
        performedBy: 'operator',
      });
      writeAct(act);
      console.log(`Удалено: ${item.name} (акт ${act.id})`);
    } catch (error) {
      failed += 1;
      console.error(
        `Удалено: ${item.name}, но акт не записан: ${error?.message ?? error}`,
      );
    }
  }
  if (failed > 0) process.exitCode = 1;
}

const [command, ...args] = process.argv.slice(2);
switch (command) {
  case 'list':
    cmdList();
    break;
  case 'restore-account':
    cmdRestore(args.find((arg) => !arg.startsWith('--')));
    break;
  case 'list-parties':
    cmdListParties();
    break;
  case 'restore-party':
    cmdRestoreParty(args.find((arg) => !arg.startsWith('--')));
    break;
  case 'purge':
    cmdPurge(args.includes('--all'), args.includes('--yes'));
    break;
  case 'acts':
    cmdActs(args.includes('--json'));
    break;
  case 'journal':
    cmdJournal();
    break;
  case undefined:
  case '-h':
  case '--help':
    usage();
    break;
  default:
    console.error(`Неизвестная команда: ${command}`);
    usage();
    process.exitCode = 2;
}
