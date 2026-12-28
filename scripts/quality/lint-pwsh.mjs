#!/usr/bin/env node
/**
 * Статический анализ PowerShell-скриптов (без установленного PowerShell).
 *
 * Используется набор высокосигнальных правил PSScriptAnalyzer из
 * eslint-plugin-powershell: секреты, инъекции, небезопасные алгоритмы,
 * сравнение с $null, неиспользуемые параметры и подозрительные присваивания.
 * Стилевые правила (позиционные параметры, комментарии, именование функций)
 * не включаются — за стиль отвечает format-pwsh.mjs.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { lintText } from 'eslint-plugin-powershell/linter';

import { collectFiles, ROOT } from './lib/files.mjs';

const RULES = [
  'PSAvoidUsingInvokeExpression',
  'PSAvoidUsingPlainTextForPassword',
  'PSAvoidUsingConvertToSecureStringWithPlainText',
  'PSAvoidUsingUsernameAndPasswordParams',
  'PSAvoidUsingComputerNameHardcoded',
  'PSAvoidUsingBrokenHashAlgorithms',
  'PSAvoidUsingWMICmdlet',
  'PSAvoidUsingAllowUnencryptedAuthentication',
  'PSAvoidUsingDeprecatedManifestFields',
  'PSAvoidOverwritingBuiltInCmdlets',
  'PSAvoidInvokingEmptyMembers',
  'PSAvoidDefaultValueForMandatoryParameter',
  'PSAvoidDefaultValueSwitchParameter',
  'PSAvoidNullOrEmptyHelpMessageAttribute',
  'PSReviewUnusedParameter',
  'PSPossibleIncorrectComparisonWithNull',
  'PSPossibleIncorrectUsageOfAssignmentOperator',
  'PSMisleadingBacktick',
  'PSUseLiteralInitializerForHashtable',
];

function collect() {
  return collectFiles(ROOT, ['.ps1', '.psm1', '.psd1']);
}

const files = collect();
if (files.length === 0) {
  console.log('lint-pwsh: PowerShell-файлов нет');
  process.exit(0);
}

const rules = Object.fromEntries(
  RULES.map((rule) => [`powershell/${rule}`, 'error']),
);
let count = 0;

for (const file of files) {
  const source = readFileSync(resolve(ROOT, file), 'utf8');
  const result = lintText(source, { filePath: file, rules });
  for (const message of result.messages) {
    count += 1;
    console.error(
      `${file}:${message.line}:${message.column} ${message.ruleId}: ${message.message}`,
    );
  }
}

if (count > 0) {
  console.error(`lint-pwsh: найдено проблем: ${count}`);
  process.exit(1);
}
console.log(`lint-pwsh: проверено файлов: ${files.length}`);
