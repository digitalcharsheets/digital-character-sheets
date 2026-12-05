/**
 * Цвет аватара по логину.
 *
 * У профиля нет ни загруженного файла, ни Gravatar-зависимости: цвет считается
 * из логина и потому одинаков на клиенте и на сервере, не требует сети и
 * хранения. При смене темы он не меняется — меняется только подложка вокруг.
 *
 * Цвет — вторичный признак. Палитра конечна (восемь оттенков), совпадения
 * неизбежны, поэтому узнаваемость держится на инициалах рядом, а не на цвете.
 * Отсюда курированный список, а не `hsl(hash % 360)`: непрерывный hue даёт
 * соседние неразличимые оттенки и непредсказуемый контраст с белой буквой.
 * Все восемь значений проверены на контраст >= 4.5:1 к белому тексту
 * (`tests/unit/avatar.test.ts`).
 */

/*
  Идентификационные цвета — не семантика и не статус (primary/success/...):
  это палитра «кто это», одинаковая во всех трёх темах, потому что заливка
  задаётся абсолютным значением, а не токеном темы. Гейт палитры
  (`ui-color-guard`) разрешает такие значения только явной пометкой строки.
*/
const PALETTE = [
  '#3B5BDB', // ui-color-guard: allow — identity: индиго
  '#0B7285', // ui-color-guard: allow — identity: бирюза
  '#7048E8', // ui-color-guard: allow — identity: фиолетовый
  '#C92A2A', // ui-color-guard: allow — identity: красный
  '#B34700', // ui-color-guard: allow — identity: охра
  '#087F5B', // ui-color-guard: allow — identity: зелёный
  '#A61E4D', // ui-color-guard: allow — identity: малина
  '#9C36B5', // ui-color-guard: allow — identity: пурпур
];

/**
 * Логин приводится к одной форме до хэширования: иначе `"ANNA"`, `" anna "` и
 * `"аnna"` (NFC/NFD) дали бы разные цвета одному человеку.
 */
function seedBytes(seed: string): Uint8Array {
  return new TextEncoder().encode(seed.normalize('NFC').trim().toLowerCase());
}

/** FNV-1a, 32 бита: распределяет короткие логины лучше, чем `h * 31 + c`. */
function fnv1a(bytes: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Финальный avalanche-mix. Без него у соседних логинов (`user1`, `user2`)
 * остаются соседние младшие биты, и в списке подряд идут одинаковые цвета.
 */
function mix32(value: number): number {
  let mixed = value >>> 0;
  mixed ^= mixed >>> 16;
  mixed = Math.imul(mixed, 0x7feb352d);
  mixed ^= mixed >>> 15;
  mixed = Math.imul(mixed, 0x846ca68b);
  mixed ^= mixed >>> 16;
  return mixed >>> 0;
}

/** Цвет аватара для логина. Один и тот же логин — всегда один и тот же цвет. */
export function avatarColor(seed: string): string {
  const state = (mix32(fnv1a(seedBytes(seed ?? ''))) + 0x9e3779b9) >>> 0;
  return PALETTE[mix32(state) % PALETTE.length];
}
