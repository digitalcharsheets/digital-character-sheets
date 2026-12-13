import { describe, expect, it } from 'vitest';

import {
  applyAllowlist,
  evaluateBudgets,
  evaluateImports,
  findCycles,
  isPublicEntry,
  patternToRegExp,
  systemOfFile,
  validateAllowlist,
} from '../../scripts/systems/check.mjs';

/**
 * ─── LANDMARK: SYSTEMS GATE ────────────────────────────────────────────────
 * `scripts/systems/check.mjs` — шаг `npm run verify`, который видит то, чего
 * не видят tsc и ESLint: направление импорта между системами и рост файлов.
 * Без этого теста нарушение границ или бюджета можно «починить» правкой
 * конфига, не заметив, что сам сканер перестал ловить.
 *
 * Тест гоняет чистые функции сканера на синтетическом дереве: запрещённый
 * импорт, глубокий импорт мимо `publicEntries`, цикл, храповик allowlist и
 * потолки бюджетов. Реальный прогон по репозиторию — в `npm run verify`.
 */

type System = {
  id: string;
  status: 'enforced' | 'documented';
  paths: string[];
  mayDependOn: string[];
  publicEntries: string[];
};

const SYSTEMS: System[] = [
  {
    id: 'kernel',
    status: 'enforced',
    paths: ['src/kernel/'],
    mayDependOn: [],
    publicEntries: ['src/kernel/index.ts'],
  },
  {
    id: 'scene',
    status: 'enforced',
    paths: ['src/scene/'],
    mayDependOn: ['kernel'],
    publicEntries: ['src/scene/index.ts'],
  },
  {
    id: 'parties',
    status: 'enforced',
    paths: ['src/parties/'],
    mayDependOn: ['kernel'],
    publicEntries: [],
  },
  {
    id: 'ui-kit',
    status: 'documented',
    paths: ['src/ui/'],
    mayDependOn: ['kernel'],
    publicEntries: ['*'],
  },
];

const BUDGETS = {
  defaultMaxLines: 800,
  scope: ['src/'],
  exclude: [],
  exceptions: [
    {
      path: 'src/parties/legacy.ts',
      max: 1200,
      reason: 'существующий файл',
      removeBy: 'этап 6',
    },
  ],
};

describe('systems: сопоставление путей и систем', () => {
  it('глоб в пределах сегмента и префикс каталога', () => {
    expect(
      patternToRegExp('src/parties/scene-*.ts').test(
        'src/parties/scene-types.ts',
      ),
    ).toBe(true);
    expect(
      patternToRegExp('src/parties/scene-*.ts').test(
        'src/parties/scene-types.tsx',
      ),
    ).toBe(false);
    expect(patternToRegExp('src/lib/api/').test('src/lib/api/respond.ts')).toBe(
      true,
    );
  });

  it('systemOfFile берёт первое совпадение в порядке конфига', () => {
    expect(systemOfFile('src/scene/model.ts', SYSTEMS)?.id).toBe('scene');
    expect(systemOfFile('src/kernel/index.ts', SYSTEMS)?.id).toBe('kernel');
    expect(systemOfFile('src/app/page.tsx', SYSTEMS)).toBeNull();
    expect(systemOfFile('src/ui/button.tsx', SYSTEMS)?.status).toBe(
      'documented',
    );
  });

  it('publicEntries: файл, префикс каталога и «вся система»', () => {
    const kernel = SYSTEMS[0]!;
    expect(isPublicEntry(kernel, 'src/kernel/index.ts')).toBe(true);
    expect(isPublicEntry(kernel, 'src/kernel/internal.ts')).toBe(false);
    const uiKit = SYSTEMS[3]!;
    expect(isPublicEntry(uiKit, 'src/ui/anything.tsx')).toBe(true);
  });
});

describe('systems: импорты и циклы', () => {
  it('импорт в систему не из mayDependOn — нарушение edge', () => {
    const { violations } = evaluateImports({
      systems: SYSTEMS,
      imports: [
        {
          from: 'src/scene/editor.ts',
          to: 'src/parties/store.ts',
        },
      ],
    });
    expect(violations).toEqual([
      { rule: 'edge', from: 'scene', to: 'parties', count: 1 },
    ]);
  });

  it('разрешённая зависимость мимо publicEntries — нарушение deep', () => {
    const { violations } = evaluateImports({
      systems: SYSTEMS,
      imports: [
        {
          from: 'src/scene/editor.ts',
          to: 'src/kernel/internal.ts',
        },
        {
          from: 'src/scene/editor.ts',
          to: 'src/kernel/index.ts',
        },
      ],
    });
    expect(violations).toEqual([
      { rule: 'deep', from: 'scene', to: 'kernel', count: 1 },
    ]);
  });

  it('импорт своей системы и немэппленного файла не считается', () => {
    const { violations } = evaluateImports({
      systems: SYSTEMS,
      imports: [
        { from: 'src/scene/a.ts', to: 'src/scene/b.ts' },
        { from: 'src/scene/a.ts', to: 'src/app/page.ts' },
      ],
    });
    expect(violations).toEqual([]);
  });

  it('взаимные импорты дают одну циклическую группу', () => {
    const cycles = findCycles({
      enforced: ['kernel', 'scene', 'parties'],
      edges: [
        { from: 'scene', to: 'parties' },
        { from: 'parties', to: 'scene' },
        { from: 'scene', to: 'kernel' },
      ],
    });
    expect(cycles).toEqual([
      { ids: ['parties', 'scene'], key: 'parties,scene' },
    ]);
  });

  it('ациклический граф циклов не даёт', () => {
    expect(
      findCycles({
        enforced: ['kernel', 'scene'],
        edges: [{ from: 'scene', to: 'kernel' }],
      }),
    ).toEqual([]);
  });
});

describe('systems: allowlist-храповик', () => {
  const entry = {
    rule: 'edge' as const,
    from: 'scene',
    to: 'parties',
    max: 2,
    reason: 'легаси',
    removeBy: 'этап 3',
  };

  it('пустые reason/removeBy и max ≤ 0 — ошибка конфига', () => {
    const errors = validateAllowlist([
      {
        rule: 'edge',
        from: 'scene',
        to: 'parties',
        max: 0,
        reason: '',
        removeBy: '',
      },
      {
        rule: 'edge',
        from: 'scene',
        to: 'parties',
        max: 1,
        reason: '',
        removeBy: '',
      },
    ]);
    expect(errors.join('\n')).toContain('max');
    expect(errors.join('\n')).toContain('reason');
    expect(errors.join('\n')).toContain('removeBy');
  });

  it('нарушение без записи — unresolved, сверх max — exceeded', () => {
    const result = applyAllowlist({
      entries: [entry],
      violations: [
        { rule: 'edge', from: 'scene', to: 'parties', count: 1 },
        { rule: 'deep', from: 'display', to: 'parties', count: 3 },
      ],
    });
    expect(result.exceeded).toEqual([]);
    expect(result.unresolved).toEqual([
      { rule: 'deep', from: 'display', to: 'parties', count: 3 },
    ]);
  });

  it('превышение потолка и пустая запись — ошибка', () => {
    const result = applyAllowlist({
      entries: [entry],
      violations: [{ rule: 'edge', from: 'scene', to: 'parties', count: 3 }],
    });
    expect(result.exceeded).toEqual([
      { rule: 'edge', from: 'scene', to: 'parties', count: 3, max: 2 },
    ]);
    const unused = applyAllowlist({ entries: [entry], violations: [] });
    expect(unused.unused).toHaveLength(1);
  });
});

describe('systems: бюджеты файлов', () => {
  it('новый файл больше общего бюджета — нарушение', () => {
    const { violations } = evaluateBudgets({
      files: [{ path: 'src/parties/new.ts', lines: 900 }],
      budgets: BUDGETS,
    });
    expect(violations).toEqual([
      {
        path: 'src/parties/new.ts',
        lines: 900,
        max: 800,
        reason: 'новый файл больше общего бюджета',
      },
    ]);
  });

  it('потолок «толстяка» нельзя превысить, а неактуальное исключение — ошибка', () => {
    const over = evaluateBudgets({
      files: [{ path: 'src/parties/legacy.ts', lines: 1201 }],
      budgets: BUDGETS,
    });
    expect(over.violations).toHaveLength(1);
    expect(over.stale).toEqual([]);

    const stale = evaluateBudgets({
      files: [{ path: 'src/parties/legacy.ts', lines: 400 }],
      budgets: BUDGETS,
    });
    expect(stale.violations).toEqual([]);
    expect(stale.stale.map((item) => item.path)).toEqual([
      'src/parties/legacy.ts',
    ]);
  });

  it('исключение для исчезнувшего файла — ошибка', () => {
    const { stale } = evaluateBudgets({ files: [], budgets: BUDGETS });
    expect(stale).toEqual([
      {
        path: 'src/parties/legacy.ts',
        reason: 'файла с исключением нет — уберите запись',
      },
    ]);
  });
});
