import type { Dirent } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { logFailure, logWarn } from '@/lib/log';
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
      logFailure('quarantine.report.failed', error);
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
    logWarn('quarantine.copied', {
      group: options.group,
      name: options.name,
      reason: options.reason,
    });
    return true;
  } catch (error) {
    // Неудачная попытка не должна блокировать повтор: подпись забываем,
    // чтобы следующее чтение могло попробовать снова.
    copiedSignatures.delete(signature);
    logFailure('quarantine.copy.failed', error, {
      group: options.group,
      name: options.name,
    });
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

/**
 * Срок хранения копий карантина. Копия — диагностическое доказательство, а не
 * данные пользователя, поэтому она не должна копиться вечно; отчёт
 * `report.jsonl` живёт отдельно и чисткой не затрагивается.
 */
const QUARANTINE_RETENTION_DAYS = 90;
const QUARANTINE_RETENTION_MS = QUARANTINE_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export interface QuarantineCleanupReport {
  removed: number;
  errors: string[];
}

async function listDirectory(dir: string): Promise<Dirent[]> {
  try {
    return await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

/**
 * Удалить копии карантина старше срока. Возраст считается по mtime файла:
 * имя содержит метку копии, но mtime переживает переименование и не требует
 * разбора имени. Каталоги групп (uid или `parties`) и `report.jsonl` в корне
 * не трогаем; опустевший каталог группы убираем, чтобы не копить пустые uid.
 */
export async function pruneExpiredQuarantine(
  nowMs: number = Date.now(),
): Promise<QuarantineCleanupReport> {
  const report: QuarantineCleanupReport = { removed: 0, errors: [] };
  const cutoff = nowMs - QUARANTINE_RETENTION_MS;

  for (const group of await listDirectory(getQuarantineDir())) {
    if (!group.isDirectory()) continue;

    const groupDir = path.join(getQuarantineDir(), group.name);
    for (const entry of await listDirectory(groupDir)) {
      if (!entry.isFile()) continue;

      const file = path.join(groupDir, entry.name);
      try {
        const stat = await fs.stat(file);
        if (stat.mtimeMs > cutoff) continue;
        await fs.unlink(file);
        report.removed += 1;
      } catch (error) {
        report.errors.push(
          `${group.name}/${entry.name}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    try {
      if ((await fs.readdir(groupDir)).length === 0) await fs.rmdir(groupDir);
    } catch {
      // Не пуст или уже удалён: следующий такт попробует снова.
    }
  }

  return report;
}
