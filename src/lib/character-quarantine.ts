import fs from 'node:fs/promises';
import path from 'node:path';

import {
  getDataDir,
  getQuarantineDir,
  getQuarantineReportFile,
} from './data-dir';

/**
 * ─── LANDMARK: CHARACTER QUARANTINE ────────────────────────────────────────
 * Битый файл листа раньше просто пропускался при чтении: строка в ошибке лога
 * и пустое место в списке. Пользователь не понимал, почему «пропал» персонаж,
 * а оператор не мог разобрать файл, потому что следующая запись поверх него
 * уничтожала остатки JSON.
 *
 * Карантин — копия файла (оригинал остаётся на месте) и одна строка отчёта на
 * файл. Копия делается один раз на подпись `(путь, ino, mtime, size)`:
 * иначе каждое чтение битого файла плодило бы копии и записи в отчёте.
 * Подпись живёт в памяти процесса — после рестарта первое чтение может
 * добавить вторую копию; это осознанный компромисс, проверка отчёта дороже.
 */

export interface QuarantineReportEntry {
  at: string;
  uid: string;
  id: string;
  /** Путь относительно data-dir: абсолютные пути в отчёт не пишем. */
  file: string;
  reason: string;
}

/** Уже скопированные подписи; ограничен, чтобы долгий процесс не рос. */
const copiedSignatures = new Set<string>();
const MAX_TRACKED_SIGNATURES = 500;

/** Записи отчёта идут строго по очереди: строки JSONL не должны смешиваться. */
let reportChain: Promise<void> = Promise.resolve();

function appendReport(entry: QuarantineReportEntry): Promise<void> {
  const line = `${JSON.stringify(entry)}\n`;
  reportChain = reportChain
    .then(() => fs.appendFile(getQuarantineReportFile(), line, 'utf8'))
    .catch((error) => {
      // Отчёт — диагностика: его сбой не должен превращаться в необработанный
      // rejection или ронять чтение листа.
      console.error('Failed to append quarantine report:', error);
    });
  return reportChain;
}

function rememberSignature(signature: string): boolean {
  if (copiedSignatures.has(signature)) return false;
  copiedSignatures.add(signature);
  if (copiedSignatures.size > MAX_TRACKED_SIGNATURES) {
    const oldest = copiedSignatures.values().next().value;
    if (oldest !== undefined) copiedSignatures.delete(oldest);
  }
  return true;
}

/**
 * Скопировать битый лист в `.quarantine/<uid>/` и записать строку отчёта.
 * Возвращает `true`, если копия действительно создана (первое чтение файла).
 * Ошибки копирования логируются, но не бросаются: чтение и без карантина
 * должно отвечать «лист не найден», а не 500.
 */
export async function quarantineBrokenCharacter(
  userId: string,
  characterId: string,
  filePath: string,
  reason: string,
): Promise<boolean> {
  let signature: string;
  try {
    const stat = await fs.stat(filePath);
    signature = `${filePath}:${stat.ino}:${stat.mtimeMs}:${stat.size}`;
  } catch {
    return false;
  }
  if (!rememberSignature(signature)) return false;

  const at = new Date().toISOString();
  try {
    const dir = getQuarantineDir(userId);
    await fs.mkdir(dir, { recursive: true });
    // Двоеточия и точки в имени ломают Windows и сортировку: заменяем на '-'.
    const stamp = at.replace(/[:.]/g, '-');
    await fs.copyFile(filePath, path.join(dir, `${characterId}-${stamp}.json`));
    await appendReport({
      at,
      uid: userId,
      id: characterId,
      file: path.relative(getDataDir(), filePath),
      reason,
    });
    console.warn(
      `[dcs] карантин: лист ${userId}/${characterId} скопирован в .quarantine (${reason})`,
    );
    return true;
  } catch (error) {
    // Неудачная попытка не должна блокировать повтор: подпись забываем,
    // чтобы следующее чтение могло попробовать снова.
    copiedSignatures.delete(signature);
    console.error(
      `Failed to quarantine character ${userId}/${characterId}:`,
      error,
    );
    return false;
  }
}
