/**
 * Только для unit-тестов (NODE_ENV=test): в Node нет Worker, а проверять
 * содержимое .xlsx нужно по-настоящему. В production-сборке ветка
 * `NODE_ENV === 'test'` вырезается, поэтому npm-пакет xlsx не попадает в
 * клиентские чанки — в public/ один vendor-бандл (этап 5).
 */
export async function exportWorkbookOnMainThread(
  rows: unknown[][],
  sheetName: string,
  filename: string,
  columns: { wch: number }[],
): Promise<{ success: true; filename: string }> {
  const XLSX = await import('xlsx');
  const worksheet = XLSX.utils.aoa_to_sheet(rows);
  worksheet['!cols'] = columns;
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  XLSX.writeFile(workbook, filename);
  return { success: true, filename };
}
