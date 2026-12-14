import fs from 'node:fs/promises';
import path from 'node:path';

import {
  appendText,
  copyPath,
  getDataDir,
  getQuarantineDir,
  getQuarantineReportFile,
} from '@/lib/storage';

/**
 * ─── LANDMARK: BROKEN FILE QUARANTINE ──────────────────────────────────────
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
 *
 * Помощник общий для листов и партий: у партии нет uid, поэтому группа копии
 * и набор полей отчёта передаются вызывающим.
 */

export interface QuarantineReportEntry {
  at: string;
  /** uid владельца для листа; у партийного карантина поля нет. */
  uid?: string;
  id: string;
  /** Путь относительно data-dir: абсолютные пути в отчёт не пишем. */
  file: string;
  reason: string;
  /** Метка нестандартного объекта; строка листа остаётся без неё. */
  kind?: 'party';
}

export interface QuarantineFileOptions {
  /** Подкаталог `.quarantine/<group>/`: uid листа или `parties`. */
  group: string;
  /** Основа имени копии — id листа или партии. */
  name: string;
  reason: string;
  /** Поля строки отчёта, кроме общих `at`/`file`/`reason`. */
  report: Omit<QuarantineReportEntry, 'at' | 'file' | 'reason'>;
}

/** Уже скопированные подписи; ограничен, чтобы долгий процесс не рос. */
const copiedSignatures = new Set<string>();
const MAX_TRACKED_SIGNATURES = 500;

/** Записи отчёта идут строго по очереди: строки JSONL не должны смешиваться. */
let reportChain: Promise<void> = Promise.resolve();

function appendReport(entry: QuarantineReportEntry): Promise<void> {
  const line = `${JSON.stringify(entry)}\n`;
  reportChain = reportChain
    .then(() => appendText(getQuarantineReportFile(), line))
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

/** Скопировать битый файл и записать строку отчёта; `true` — копия создана. */
export async function quarantineFile(
  filePath: string,
  options: QuarantineFileOptions,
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
    const dir = path.join(getQuarantineDir(), options.group);
    // Двоеточия и точки в имени ломают Windows и сортировку: заменяем на '-'.
    const stamp = at.replace(/[:.]/g, '-');
    // Копия — доказательство: copyPath не перезаписывает существующую и
    // создаёт каталог группы сам.
    await copyPath(filePath, path.join(dir, `${options.name}-${stamp}.json`));
    await appendReport({
      at,
      ...options.report,
      file: path.relative(getDataDir(), filePath),
      reason: options.reason,
    });
    console.warn(
      `[dcs] карантин: ${options.group}/${options.name} скопирован в .quarantine (${options.reason})`,
    );
    return true;
  } catch (error) {
    // Неудачная попытка не должна блокировать повтор: подпись забываем,
    // чтобы следующее чтение могло попробовать снова.
    copiedSignatures.delete(signature);
    console.error(
      `Failed to quarantine ${options.group}/${options.name}:`,
      error,
    );
    return false;
  }
}

/**
 * Скопировать битый лист в `.quarantine/<uid>/` и записать строку отчёта.
 * Ошибки копирования логируются, но не бросаются: чтение и без карантина
 * должно отвечать «лист не найден», а не 500.
 */
export function quarantineBrokenCharacter(
  userId: string,
  characterId: string,
  filePath: string,
  reason: string,
): Promise<boolean> {
  return quarantineFile(filePath, {
    group: userId,
    name: characterId,
    reason,
    report: { uid: userId, id: characterId },
  });
}
