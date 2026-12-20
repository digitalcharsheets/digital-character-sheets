import fs from 'node:fs';
import path from 'node:path';

/**
 * Состояние, которое global-setup передаёт воркерам через файл.
 *
 * Данные изолированы **по паре «проект × воркер»**: визуальные тесты правят
 * персонажей (редактирование секций, массовый редактор), а `workerIndex`
 * уникален только внутри проекта. Один и тот же индекс в `desktop` и
 * `mobile` (или в `desktop-games` и `mobile-games`) — это один аккаунт,
 * поэтому параллельные проекты читают и правят одни и те же листы: один
 * тест очищает историю, пока другой её снимает, а счётчик редакций на
 * дашборде видит лишнюю карточку. Каждой паре — свой аккаунт с одинаковым
 * набором персонажей: картинки от этого не меняются (фикстуры те же), а
 * данные не пересекаются.
 *
 * Отдельный `canonical`-аккаунт нужен там, где на скриншоте виден логин:
 * страница `/settings` показывает имя пользователя, поэтому её снимают
 * всегда под фиксированным `visual-tests` — иначе эталоны разъехались бы
 * между воркерами.
 */
export interface VisualUser {
  uid: string;
  username: string;
  displayName: string;
  hasRecoveryPhrase: boolean;
  /** Роль из /api/auth (нужна /admin). */
  role?: 'admin' | 'user';
  isBlocked?: boolean;
  mustChangePassword?: boolean;
}

export interface VisualAccount {
  username: string;
  password: string;
  user: VisualUser;
  /**
   * id посеянных персонажей по сегменту игры (`dnd`, `dh`, …). Сегмент игра
   * объявляет сама в `src/games/<id>/tests/visual.json` (`nameSegment`) — том
   * же, что попадает в имена эталонов. Игры без фикстуры в наборе отсутствуют.
   */
  characters: Record<string, string>;
  /**
   * Legacy-алиасы `characters.dnd` / `characters.dh` (пустая строка, если
   * фикстуры такой игры нет). Оставлены, чтобы хостовые спеки, снимающие
   * листы D&D/DH, читались как раньше.
   */
  dndId: string;
  dhId: string;
  /**
   * Гостевые ссылки, если global-setup имел доступ к data-dir: основная — на
   * лист `characters.dnd`, `dhToken` — на лист `characters.dh`, `dh2Token` — на
   * лист второй редакции DH (публичная страница /share/<token> не требует
   * логина). `restrictedToken` и `dhRestrictedToken` — ссылки с закрытыми
   * правами (все разделы выключены), чтобы визуальные сценарии проверяли
   * скрытие контролов, а не только полный доступ. У `sandboxAdmin` в этом же
   * поле лежит ссылка на лист песочницы (`token`/`characterId`).
   */
  share?: {
    token: string;
    historyToken?: string;
    characterId: string;
    dhToken?: string;
    dhCharacterId?: string;
    dh2Token?: string;
    dh2CharacterId?: string;
    restrictedToken?: string;
    restrictedCharacterId?: string;
    dhRestrictedToken?: string;
    dhRestrictedCharacterId?: string;
    /** DH1: заметки и предыстория открыты, заметки на листе и журнал закрыты. */
    dhPartialToken?: string;
    dhPartialCharacterId?: string;
  };
  /**
   * Столы, посеянные для дашборда: свой (роль мастера) и чужой (роль игрока),
   * плюс архивные для вкладки «Столы» на `/archive` — свой (владелец) и чужой
   * (игрок). Появляются только при доступе к data-dir — при запуске с
   * `--base-url` снимки дашборда со столами пропускаются.
   */
  parties?: {
    gmId: string;
    playerId: string;
    archivedGmId: string;
    archivedPlayerId: string;
  };
}

export interface VisualState extends VisualAccount {
  baseURL: string;
}

export interface VisualStateFile {
  baseURL: string;
  /** Аккаунт для скриншотов, где виден логин (страница настроек). */
  canonical: VisualAccount;
  /**
   * Изолированные аккаунты: блоки по проектам в порядке `projects`, внутри
   * блока — воркеры `0..workersPerProject-1`.
   */
  workers: VisualAccount[];
  /** Имена проектов Playwright в порядке блоков `workers`. */
  projects?: string[];
  /** Столы посеяны в data-dir; без них снимки дашборда со столами пропускаются. */
  partiesSeeded?: boolean;
  /**
   * Пустой аккаунт для снимка первого входа: без листов и столов, чтобы
   * дашборд показал `WelcomeTracks`. Не пересекается с воркерами, иначе
   * сценарии создания листов ломали бы «пустоту».
   */
  empty?: VisualAccount;
  /**
   * Аккаунт для сценариев создания стола: пустой, используется только файлом
   * `tables.spec.ts`, поэтому мутации не задевают снимки дашборда.
   */
  tables?: VisualAccount;
  /** Размер блока `workers` на один проект. */
  workersPerProject?: number;
  /**
   * Аккаунт для гостевых снимков `/share/<token>`: один на прогон, отдельно
   * от воркеров. Очистка истории в `history.spec` не должна менять то, что
   * видит гость.
   */
  guest?: VisualAccount;
  /**
   * Второй администратор — только для проверки шрифта Sandbox. Отдельный,
   * чтобы созданный лист не попадал на дашборд основного админа и в его
   * снимки профильного меню.
   */
  sandboxAdmin?: VisualAccount;
  /**
   * Аккаунт мастера для снимков ТВ-экрана и редактора сцен: своя партия со
   * сценой и дисплейной ссылкой, поэтому мутации редактора не задевают
   * снимки `/tables` и дашборда.
   */
  display?: VisualAccount;
  /** Аккаунт игрока того же стола: снимки read-only вкладки «Сцены». */
  displayPlayer?: VisualAccount;
  /** Партия и токен экрана, посеянные для аккаунта `display`. */
  displayParty?: { id: string; token: string };
  /**
   * Столы экрана ведения (`/tables/<id>/run`) по host-проектам: свой мастер,
   * игрок, локация из трёх сцен с переходами, PC-токен и дисплейная ссылка.
   * Отдельные от `display`, чтобы переключение активной сцены и live-правки
   * не задевали снимки редактора и ТВ.
   */
  runs?: Record<string, RunProjectVisualState>;
  /**
   * Служебный администратор временного сервера. Появляется, только когда
   * global-setup знает DCS_DATA_DIR (запуск через scripts/visual.sh). Без
   * него админские снимки честно пропускаются.
   */
  admin?: VisualAccount;
}

/**
 * Стол экрана ведения для одного host-проекта: мастер, игрок (проверка
 * отказа), партия и токен ТВ. Проекты Playwright идут параллельно, поэтому
 * у каждого свой стол — live-правки и переключение активной сцены не
 * пересекаются.
 */
export interface RunProjectVisualState {
  account: VisualAccount;
  player: VisualAccount;
  partyId: string;
  token: string;
}

export const STATE_FILE =
  process.env.DCS_VISUAL_STATE ||
  path.resolve(process.cwd(), '.visual-state.json');

/**
 * Приводит запись аккаунта к текущему формату: `characters` — источник истины,
 * `dndId`/`dhId` — производные алиасы. Файл состояния мог остаться от прошлой
 * сборки (там были только алиасы), поэтому читаем оба варианта.
 */
function normalizeAccount(account: Partial<VisualAccount>): VisualAccount {
  const characters: Record<string, string> = { ...(account.characters ?? {}) };
  if (!characters.dnd && account.dndId) characters.dnd = account.dndId;
  if (!characters.dh && account.dhId) characters.dh = account.dhId;
  return {
    ...(account as VisualAccount),
    characters,
    dndId: characters.dnd ?? '',
    dhId: characters.dh ?? '',
  };
}

function readStateFile(): VisualStateFile {
  if (!fs.existsSync(STATE_FILE)) {
    throw new Error(
      `Нет файла состояния ${STATE_FILE}. Запускайте тесты через "npm run test:visual" ` +
        '(или "npx playwright test", если сервер уже поднят и global-setup может его заполнить).',
    );
  }
  const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as
    VisualStateFile | VisualState;

  // Совместимость со старым форматом (один аккаунт): global-setup мог быть
  // из другой сборки, а файл состояния остался.
  if (!('workers' in parsed)) {
    const legacy = parsed as VisualState;
    const account = normalizeAccount({
      username: legacy.username,
      password: legacy.password,
      user: legacy.user,
      characters: legacy.characters,
      dndId: legacy.dndId,
      dhId: legacy.dhId,
    });
    return { baseURL: legacy.baseURL, canonical: account, workers: [account] };
  }
  return {
    baseURL: parsed.baseURL,
    canonical: normalizeAccount(parsed.canonical),
    workers: parsed.workers.map(normalizeAccount),
    ...(parsed.empty ? { empty: normalizeAccount(parsed.empty) } : {}),
    ...(parsed.tables ? { tables: normalizeAccount(parsed.tables) } : {}),
    ...(parsed.projects ? { projects: parsed.projects } : {}),
    ...(parsed.workersPerProject
      ? { workersPerProject: parsed.workersPerProject }
      : {}),
    ...(parsed.partiesSeeded !== undefined
      ? { partiesSeeded: parsed.partiesSeeded }
      : {}),
    ...(parsed.admin ? { admin: normalizeAccount(parsed.admin) } : {}),
    ...(parsed.guest ? { guest: normalizeAccount(parsed.guest) } : {}),
    ...(parsed.sandboxAdmin
      ? { sandboxAdmin: normalizeAccount(parsed.sandboxAdmin) }
      : {}),
    ...(parsed.display ? { display: normalizeAccount(parsed.display) } : {}),
    ...(parsed.displayPlayer
      ? { displayPlayer: normalizeAccount(parsed.displayPlayer) }
      : {}),
    ...(parsed.displayParty ? { displayParty: parsed.displayParty } : {}),
    ...(parsed.runs
      ? {
          runs: Object.fromEntries(
            Object.entries(parsed.runs).map(([project, entry]) => [
              project,
              {
                ...entry,
                account: normalizeAccount(entry.account),
                player: normalizeAccount(entry.player),
              },
            ]),
          ),
        }
      : {}),
  };
}

/**
 * Индекс аккаунта в плоском списке `workers` для пары «проект × воркер».
 *
 * `workerIndex` уникален только внутри проекта, поэтому без имени проекта
 * (старый файл состояния, `--list`) остаётся прежний выбор по воркеру.
 */
export function projectAccountIndex(
  projects: readonly string[] | undefined,
  workersPerProject: number | undefined,
  projectName: string | undefined,
  workerIndex: number,
  workerCount: number,
): number {
  const projectIndex =
    projectName && projects ? projects.indexOf(projectName) : -1;
  const perProject = workersPerProject ?? 0;
  const raw =
    projectIndex >= 0 && perProject > 0
      ? projectIndex * perProject + (workerIndex % perProject)
      : workerIndex;
  return workerCount > 0 ? raw % workerCount : 0;
}

/**
 * Состояние аккаунта конкретной пары «проект × воркер».
 *
 * `projectName` — `test.info().project.name`; без него (или для старого файла
 * состояния без `projects`) остаётся прежний выбор по `workerIndex`.
 */
export function readState(projectName?: string, workerIndex = 0): VisualState {
  const file = readStateFile();
  const workers = file.workers.length ? file.workers : [file.canonical];
  const index = projectAccountIndex(
    file.projects,
    file.workersPerProject,
    projectName,
    workerIndex,
    workers.length,
  );
  const account = workers[index];
  return { baseURL: file.baseURL, ...account };
}

/** Аккаунт для снимков, где виден логин (страница настроек). */
export function readCanonicalState(): VisualState {
  const file = readStateFile();
  return { baseURL: file.baseURL, ...file.canonical };
}

/**
 * Служебный администратор для снимков /admin. `null` — global-setup не смог
 * его подготовить (например, запуск с --base-url без доступа к data-dir):
 * админские визуальные тесты в этом случае пропускаются.
 */
export function readAdminState(): VisualState | null {
  // При `playwright --list` global-setup не запускается и файла может не быть:
  // админские тесты в этом режиме просто пропускаются, остальные спеки не
  // должны падать на импорте.
  if (!fs.existsSync(STATE_FILE)) return null;
  const file = readStateFile();
  if (!file.admin) return null;
  return { baseURL: file.baseURL, ...file.admin };
}

/**
 * Гостевая ссылка для снимков `/share/<token>`: свой аккаунт, чтобы
 * сценарии владельца (очистка истории) не меняли то, что видит гость.
 * `null` — global-setup не смог посеять ссылки.
 */
export function readGuestShare(): NonNullable<VisualAccount['share']> | null {
  if (!fs.existsSync(STATE_FILE)) return null;
  const file = readStateFile();
  return file.guest?.share ?? null;
}

/**
 * Администратор для сценария Sandbox: свой аккаунт, чтобы песочный лист не
 * попадал в снимки основного админа. `null` — нет data-dir или аккаунт не
 * подготовлен; тест тогда пропускается.
 */
/** Аккаунт для создания стола и приглашений. */
export function readTablesState(): VisualState | null {
  if (!fs.existsSync(STATE_FILE)) return null;
  const file = readStateFile();
  if (!file.tables) return null;
  return { baseURL: file.baseURL, ...file.tables };
}

/**
 * Аккаунт мастера для снимков экрана и редактора сцен; `null` — нет data-dir
 * или setup не посеял партию со сценой.
 */
export function readDisplayState(): VisualState | null {
  if (!fs.existsSync(STATE_FILE)) return null;
  const file = readStateFile();
  if (!file.display) return null;
  return { baseURL: file.baseURL, ...file.display };
}

/** Игрок стола `visual-display`: read-only вкладка «Сцены». */
export function readDisplayPlayerState(): VisualState | null {
  if (!fs.existsSync(STATE_FILE)) return null;
  const file = readStateFile();
  if (!file.displayPlayer) return null;
  return { baseURL: file.baseURL, ...file.displayPlayer };
}

/** Партия и токен экрана для публичной страницы `/display/<token>`. */
export function readDisplayParty(): { id: string; token: string } | null {
  if (!fs.existsSync(STATE_FILE)) return null;
  const file = readStateFile();
  return file.displayParty ?? null;
}

/** Мастер экрана ведения для проекта; `null` — сид не готов. */
export function readRunState(project: string | undefined): VisualState | null {
  if (!fs.existsSync(STATE_FILE)) return null;
  const file = readStateFile();
  const entry = project ? file.runs?.[project] : undefined;
  if (!entry) return null;
  return { baseURL: file.baseURL, ...entry.account };
}

/** Игрок стола ведения для проекта: проверка отказа на экране ведения. */
export function readRunPlayerState(
  project: string | undefined,
): VisualState | null {
  if (!fs.existsSync(STATE_FILE)) return null;
  const file = readStateFile();
  const entry = project ? file.runs?.[project] : undefined;
  if (!entry) return null;
  return { baseURL: file.baseURL, ...entry.player };
}

/** Партия и токен экрана для сценариев ведения и ТВ. */
export function readRunParty(
  project: string | undefined,
): { id: string; token: string } | null {
  if (!fs.existsSync(STATE_FILE)) return null;
  const entry = project ? readStateFile().runs?.[project] : undefined;
  return entry ? { id: entry.partyId, token: entry.token } : null;
}

/** Пустой аккаунт первого входа; `null` — global-setup не смог его завести. */
export function readEmptyState(): VisualState | null {
  if (!fs.existsSync(STATE_FILE)) return null;
  const file = readStateFile();
  if (!file.empty) return null;
  return { baseURL: file.baseURL, ...file.empty };
}

export function readSandboxAdminState(): VisualState | null {
  if (!fs.existsSync(STATE_FILE)) return null;
  const file = readStateFile();
  if (!file.sandboxAdmin) return null;
  return { baseURL: file.baseURL, ...file.sandboxAdmin };
}

export function readAllAccounts(): VisualAccount[] {
  const file = readStateFile();
  return [file.canonical, ...file.workers, ...(file.guest ? [file.guest] : [])];
}
