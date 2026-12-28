/** @type {import('prettier').Config} */
const config = {
  // --- «black»-часть: форматирование без споров ---
  printWidth: 80,
  tabWidth: 2,
  useTabs: false,
  semi: true,
  singleQuote: true,
  jsxSingleQuote: false,
  trailingComma: 'all',
  bracketSpacing: true,
  arrowParens: 'always',
  endOfLine: 'lf',
  // Markdown: сохранять ручные переносы абзацев — docs читаются людьми.
  proseWrap: 'preserve',

  // YAML-frontmatter документации исторически в двойных кавычках: это не
  // JS-стиль, а данные для fumadocs; не переписываем его ради singleQuote.
  overrides: [
    { files: '*.md', options: { singleQuote: false } },
    { files: ['*.service', '*.timer'], options: { parser: 'ini' } },
  ],

  plugins: [
    // «isort»-часть: сортировка и группировка импортов. Должен быть первым.
    '@ianvs/prettier-plugin-sort-imports',
    // Скрипты и конфиги: shell, systemd/INI, nginx.
    'prettier-plugin-sh',
    'prettier-plugin-ini',
    'prettier-plugin-nginx',
    // Сортировка Tailwind-классов в className. Должен быть последним.
    'prettier-plugin-tailwindcss',
  ],

  importOrder: [
    '<BUILTIN_MODULES>',
    '',
    '^react$',
    '^react-dom(/.*)?$',
    '^next(/.*)?$',
    '',
    '<THIRD_PARTY_MODULES>',
    '',
    '^@/(.*)$',
    '',
    '^@tests/(.*)$',
    '',
    '^[.]',
  ],
  importOrderTypeScriptVersion: '5.0.0',
  importOrderParserPlugins: ['typescript', 'jsx', 'decorators-legacy'],
};

export default config;
