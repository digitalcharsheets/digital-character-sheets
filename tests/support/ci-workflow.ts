/**
 * Общий разбор workflow-файлов для контрактных тестов CI (`ci-portable`,
 * `ci-perf`): тело job по отступу от `  <job>:` до следующего ключа
 * верхнего уровня.
 */
export function jobBlock(workflow: string, job: string): string {
  const lines = workflow.split('\n');
  const start = lines.findIndex((line) => line.trimEnd() === `  ${job}:`);
  if (start < 0) throw new Error(`в workflow нет job «${job}»`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^ {0,2}[A-Za-z_][\w-]*:/.test(line));
  return [lines[start], ...(end === -1 ? rest : rest.slice(0, end))].join('\n');
}
