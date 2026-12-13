/**
 * ─── LANDMARK: LICENSE POLICY ───────────────────────────────────────────────
 * Политика лицензий зависимостей: что проект считает допустимым, что требует
 * упоминания в THIRD-PARTY-NOTICES.md, а что запрещено. Чистые функции без
 * файловой системы — их проверяют unit-тесты, а CLI (`check-licenses.mjs`)
 * только читает lockfile и печатает результат.
 *
 * Смысл политики для MIT-проекта: copyleft в браузерном бандле или в
 * поставляемом сервере меняет условия распространения всего приложения.
 * Поэтому GPL/AGPL запрещены, LGPL разрешён только для нативных бинарников
 * sharp/libvips (они не попадают в JS-бандл и линкуются динамически), а
 * MPL-2.0/CC-BY-4.0 разрешены с обязательной атрибуцией.
 */

/** Лицензии, которые не меняют условия распространения кода проекта. */
export const ALLOWED = new Set([
  '0BSD',
  'Apache-2.0',
  'BSD',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'BlueOak-1.0.0',
  'CC0-1.0',
  'ISC',
  'MIT',
  'MIT-0',
  'Python-2.0',
  'Unlicense',
  'WTFPL',
  'X11',
  'Zlib',
]);

/**
 * Лицензии с обязательной атрибуцией: их можно использовать, но пакет и
 * текст обязательства должны попасть в THIRD-PARTY-NOTICES.md.
 */
export const ATTRIBUTION = new Map([
  [
    'MPL-2.0',
    'файловый copyleft: файлы пакета не изменялись, исходники доступны в самом пакете',
  ],
  [
    'CC-BY-4.0',
    'данные распространяются с указанием авторства; attribution — в этом файле',
  ],
]);

/**
 * Copyleft, допустимый только для конкретных пакетов и с объяснением.
 * `test` получает имя пакета, `reason` попадает в отчёт и в notices.
 */
export const RESTRICTED = [
  {
    idPrefix: 'LGPL-',
    test: (pkg) => /^@img\/sharp(?:-|$)/.test(pkg),
    reason:
      'нативные бинарники libvips для sharp: в репозитории и dev-сборке допустимы (линкуются динамически, не изменялись), но в релизный архив попадать не должны — это проверяет scripts/release/licenses.mjs и исключение sharp из standalone',
  },
];

/** Явно запрещённые семейства: даже как dev-зависимость это меняет условия. */
const DENIED_PREFIXES = ['AGPL-', 'GPL-', 'SSPL-', 'BUSL-'];

/** Разобрать SPDX-выражение в дерево. Бросает на неизвестном токене. */
export function parseExpression(expression) {
  const tokens = tokenize(expression);
  let position = 0;

  const peek = () => tokens[position];
  const next = () => tokens[position++];

  function parseOr() {
    let node = parseAnd();
    while (peek()?.type === 'OR') {
      next();
      node = { type: 'or', left: node, right: parseAnd() };
    }
    return node;
  }

  function parseAnd() {
    let node = parseFactor();
    while (peek()?.type === 'AND') {
      next();
      node = { type: 'and', left: node, right: parseFactor() };
    }
    return node;
  }

  function parseFactor() {
    const token = next();
    if (!token) throw new Error(`неожиданный конец выражения "${expression}"`);
    if (token.type === '(') {
      const node = parseOr();
      const close = next();
      if (close?.type !== ')') {
        throw new Error(`нет закрывающей скобки в "${expression}"`);
      }
      return node;
    }
    if (token.type !== 'ID') {
      throw new Error(`ожидался идентификатор в "${expression}"`);
    }
    if (peek()?.type === 'WITH') {
      next();
      const exception = next();
      if (exception?.type !== 'ID') {
        throw new Error(`ожидалось исключение после WITH в "${expression}"`);
      }
      return { type: 'id', id: token.value, exception: exception.value };
    }
    return { type: 'id', id: token.value };
  }

  const tree = parseOr();
  if (position !== tokens.length) {
    throw new Error(`лишние токены в "${expression}"`);
  }
  return tree;
}

function tokenize(expression) {
  const tokens = [];
  let index = 0;
  while (index < expression.length) {
    const char = expression[index];
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }
    if (char === '(' || char === ')') {
      tokens.push({ type: char });
      index += 1;
      continue;
    }
    const operator = /^(AND|OR|WITH)\b/.exec(expression.slice(index));
    if (operator) {
      tokens.push({ type: operator[1] });
      index += operator[0].length;
      continue;
    }
    const identifier = /^[A-Za-z0-9][A-Za-z0-9.+-]*/.exec(
      expression.slice(index),
    );
    if (!identifier) {
      throw new Error(`неизвестный токен "${char}" в "${expression}"`);
    }
    tokens.push({ type: 'ID', value: identifier[0] });
    index += identifier[0].length;
  }
  return tokens;
}

/** Все идентификаторы лицензий из дерева — для отчёта. */
export function licenseIds(node) {
  if (node.type === 'id') return [node.id];
  return [...licenseIds(node.left), ...licenseIds(node.right)];
}

function isAllowedId(id, pkg) {
  if (ALLOWED.has(id)) return true;
  if (ATTRIBUTION.has(id)) return true;
  for (const rule of RESTRICTED) {
    if (id.startsWith(rule.idPrefix) && rule.test(pkg)) return true;
  }
  return false;
}

function isDeniedId(id) {
  return DENIED_PREFIXES.some((prefix) => id.startsWith(prefix));
}

/**
 * Проверить выражение для пакета.
 * OR означает выбор: «(MIT OR GPL-3.0)» допустимо по ветке MIT.
 * AND требует, чтобы были допустимы обе ветки.
 */
export function evaluateExpression(expression, pkg) {
  let tree;
  try {
    tree = parseExpression(expression);
  } catch (error) {
    return {
      ok: false,
      ids: [],
      failing: [],
      error: error.message,
    };
  }

  const ids = licenseIds(tree);

  function evaluate(node) {
    if (node.type === 'id') {
      return isAllowedId(node.id, pkg);
    }
    if (node.type === 'or') {
      return evaluate(node.left) || evaluate(node.right);
    }
    return evaluate(node.left) && evaluate(node.right);
  }

  const ok = evaluate(tree);
  const failing = ok
    ? []
    : ids.filter((id) => !isAllowedId(id, pkg) || isDeniedId(id));

  return { ok, ids, failing };
}

/** Объяснение, почему лицензия не подошла: для сообщения гейта. */
export function explainDenial(id) {
  if (isDeniedId(id)) {
    return `${id}: copyleft, который меняет условия распространения проекта`;
  }
  const restricted = RESTRICTED.find((rule) => id.startsWith(rule.idPrefix));
  if (restricted) {
    return `${id}: разрешена только для ${restricted.test.toString()} (${restricted.reason})`;
  }
  return `${id}: нет в allowlist scripts/quality/licenses/policy.mjs`;
}
