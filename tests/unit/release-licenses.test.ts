import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  assertComplete,
  collectLicenseBundle,
  LicenseBundleError,
} from '../../scripts/release/licenses.mjs';

/**
 * ─── LANDMARK: RELEASE LICENSE BUNDLE FIXTURES ────────────────────────────
 * Генератор комплекта лицензий — гейт поставки, поэтому его правила
 * проверяются на синтетических каталогах: настоящие `node_modules` и `docs/`
 * меняются, а фикстуры держат случаи, на которых гейт ошибался бы.
 *
 * Ключевая особенность реальной поставки: Next копирует в standalone только
 * рабочие файлы пакета, без `LICENSE`. Поэтому список пакетов приходит из
 * stage, а тексты — из установленного `node_modules` репозитория с проверкой
 * версии; фикстура повторяет именно это.
 */

const MIT_BODY = `MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction.

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
`;

const APACHE_BODY = `Apache License
Version 2.0, January 2004

Copyright [yyyy] [name of copyright owner]

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Copyright (C) 2012-present Example LLC
`;

const OFL_BODY = 'SIL OPEN FONT LICENSE Version 1.1\n';

const SCALAR_BODY = `MIT License

Copyright (c) 2023-present Scalar
${MIT_BODY.split('\n').slice(4).join('\n')}`;

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeTree(root: string, files: Record<string, string>): void {
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(root, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
}

function packageJson(name: string, version: string, license: string): string {
  return `${JSON.stringify({ name, version, license }, null, 2)}\n`;
}

interface FixtureOptions {
  /** Тела MIT-лицензий двух пакетов расходятся не только copyright-строкой. */
  divergentMit?: boolean;
  /** В репозитории тоже нет текста MIT — гейт обязан упасть. */
  noMitText?: boolean;
  /** Версия пакета в поставке отличается от установленной. */
  versionMismatch?: boolean;
  /** В поставке есть LGPL-пакет. */
  lgpl?: boolean;
  /** В репозитории нет OFL, но в поставке есть .woff2. */
  missingFonts?: boolean;
}

function makeFixture(options: FixtureOptions = {}) {
  const repo = tempDir('dcs-license-repo-');
  const stage = tempDir('dcs-license-stage-');

  const mitA = MIT_BODY.replace(
    'Permission is hereby granted, free of charge',
    'Copyright (c) 2020 Alpha\n\nPermission is hereby granted, free of charge',
  );
  const mitB = (
    options.divergentMit
      ? MIT_BODY.replace(
          'THE SOFTWARE IS PROVIDED',
          'THE SOFTWARE IS PROVIDED HEREBY',
        )
      : MIT_BODY
  ).replace(
    'Permission is hereby granted, free of charge',
    'Copyright (c) 2021 Beta\n\nPermission is hereby granted, free of charge',
  );

  const repoFiles: Record<string, string> = {
    'node_modules/mit-a/package.json': packageJson('mit-a', '1.0.0', 'MIT'),
    'node_modules/mit-b/package.json': packageJson('mit-b', '1.0.0', 'MIT'),
    'node_modules/apache/package.json': packageJson(
      'apache',
      '2.0.0',
      'Apache-2.0',
    ),
    'node_modules/apache/LICENSE': APACHE_BODY,
    'public/vendor/scalar/LICENSE': SCALAR_BODY,
    'public/vendor/xlsx/LICENSE': APACHE_BODY,
  };
  if (!options.noMitText) {
    repoFiles['node_modules/mit-a/LICENSE'] = mitA;
    repoFiles['node_modules/mit-b/LICENSE'] = mitB;
  }
  if (!options.missingFonts) {
    repoFiles['src/app/fonts/OFL-Inter.txt'] = OFL_BODY;
    repoFiles['src/games/example/assets/OFL.txt'] = OFL_BODY;
  }
  if (options.lgpl) {
    repoFiles['node_modules/lgpl/package.json'] = packageJson(
      'lgpl',
      '3.0.0',
      'LGPL-3.0-or-later',
    );
    repoFiles['node_modules/lgpl/COPYING'] =
      'GNU LESSER GENERAL PUBLIC LICENSE\nVersion 3, 29 June 2007\n';
  }
  writeTree(repo, repoFiles);

  const stageFiles: Record<string, string> = {
    'node_modules/mit-a/package.json': packageJson('mit-a', '1.0.0', 'MIT'),
    'node_modules/mit-b/package.json': packageJson(
      'mit-b',
      options.versionMismatch ? '9.9.9' : '1.0.0',
      'MIT',
    ),
    'node_modules/apache/package.json': packageJson(
      'apache',
      '2.0.0',
      'Apache-2.0',
    ),
    '.next/static/media/inter.woff2': 'font',
    'public/vendor/scalar/api-reference-1.2.3.js': 'bundle',
    'public/vendor/scalar/README.md': '# Scalar\n\nVersion 1.2.3\n',
    'public/vendor/xlsx/xlsx.mini.min.js': 'bundle',
    'public/vendor/xlsx/README.md': '# xlsx\n\nxlsx@0.20.3\n',
  };
  if (options.lgpl) {
    stageFiles['node_modules/lgpl/package.json'] = packageJson(
      'lgpl',
      '3.0.0',
      'LGPL-3.0-or-later',
    );
  }
  writeTree(stage, stageFiles);

  return { repo, stage };
}

function collect(options: FixtureOptions = {}) {
  const { repo, stage } = makeFixture(options);
  return {
    repo,
    stage,
    bundle: collectLicenseBundle({ stageDir: stage, repoRoot: repo }),
  };
}

function fileContent(
  bundle: { files: { path: string; content: string }[] },
  wanted: string,
): string {
  const found = bundle.files.find((file) => file.path === wanted);
  expect(found, `${wanted} отсутствует в комплекте`).toBeDefined();
  return found?.content ?? '';
}

describe('release licenses: комплект поставки', () => {
  it('собирает тексты, README, вендоренные ассеты и OFL шрифтов', () => {
    const { bundle } = collect();
    const paths = bundle.files.map((file) => file.path);

    expect(paths).toContain('licenses/MIT.txt');
    expect(paths).toContain('licenses/Apache-2.0.txt');
    expect(paths).toContain('licenses/vendor/scalar.txt');
    expect(paths).toContain('licenses/vendor/xlsx.txt');
    expect(paths).toContain('licenses/fonts/OFL-Inter.txt');
    expect(paths).toContain('licenses/fonts/OFL-example.txt');
    expect(paths).toContain('licenses/README.md');
    expect(bundle.report.problems).toEqual([]);
    expect(() => assertComplete(bundle)).not.toThrow();
  });

  it('канонический текст общий, copyright-строки каждой версии — в README', () => {
    const { bundle } = collect();
    const mit = fileContent(bundle, 'licenses/MIT.txt');
    const readme = fileContent(bundle, 'licenses/README.md');

    expect(mit).not.toContain('Copyright (c) 2020 Alpha');
    expect(mit).not.toContain('Copyright (c) 2021 Beta');
    expect(readme).toContain('Copyright (c) 2020 Alpha');
    expect(readme).toContain('Copyright (c) 2021 Beta');
  });

  it('сохраняет тело Apache-2.0 и выносит copyright в README', () => {
    const { bundle } = collect();
    const apache = fileContent(bundle, 'licenses/Apache-2.0.txt');
    const readme = fileContent(bundle, 'licenses/README.md');

    expect(apache).toContain('Licensed under the Apache License, Version 2.0');
    expect(apache).not.toContain('Copyright (C) 2012-present Example LLC');
    expect(readme).toContain('Copyright (C) 2012-present Example LLC');
  });

  it('вендоренные ассеты описаны версией и текстом', () => {
    const { bundle } = collect();
    const readme = fileContent(bundle, 'licenses/README.md');

    expect(readme).toContain('`public/vendor/scalar/api-reference-1.2.3.js`');
    expect(readme).toContain('| 1.2.3 |');
    expect(readme).toContain('| 0.20.3 |');
    expect(fileContent(bundle, 'licenses/vendor/scalar.txt')).toContain(
      'Scalar',
    );
  });

  it('LGPL добавляет текст и оферту исходников', () => {
    const { bundle } = collect({ lgpl: true });
    const paths = bundle.files.map((file) => file.path);

    expect(paths).toContain('licenses/LGPL-3.0-or-later.txt');
    expect(paths).toContain('licenses/SOURCE-OFFER.md');
    expect(fileContent(bundle, 'licenses/SOURCE-OFFER.md')).toContain(
      'libvips',
    );
    expect(bundle.report.notes.join('\n')).toContain('LGPL');
    expect(() => assertComplete(bundle)).not.toThrow();
  });
});

describe('release licenses: гейт неполного комплекта', () => {
  it('падает, если тексты одной лицензии расходятся', () => {
    const { bundle } = collect({ divergentMit: true });

    expect(bundle.report.problems.join('\n')).toContain('расходятся');
    expect(() => assertComplete(bundle)).toThrow(LicenseBundleError);
  });

  it('падает, если у поставленного пакета нет текста в репозитории', () => {
    const { bundle } = collect({ noMitText: true });

    expect(bundle.report.problems.join('\n')).toContain(
      'нет файла лицензии у пакетов с MIT',
    );
    expect(() => assertComplete(bundle)).toThrow(LicenseBundleError);
  });

  it('падает, если версия в поставке не совпадает с установленной', () => {
    const { bundle } = collect({ versionMismatch: true });

    expect(bundle.report.problems.join('\n')).toContain(
      'версии mit-b расходятся',
    );
    expect(() => assertComplete(bundle)).toThrow(LicenseBundleError);
  });

  it('падает, если в поставке есть .woff2, но OFL не найден', () => {
    const { bundle } = collect({ missingFonts: true });

    expect(bundle.report.problems.join('\n')).toContain(
      'но текстов OFL не найдено',
    );
    expect(() => assertComplete(bundle)).toThrow(LicenseBundleError);
  });
});
