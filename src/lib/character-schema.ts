import fs from 'fs/promises';
import type { Dirent } from 'node:fs';
import path from 'path';

import {
  getCharactersDir,
  getUsersDir,
  withDataLock,
  writeJsonAtomic,
} from '@/lib/storage';

import { applyCharacterDerive } from './character-derive';
import {
  readCharacterRevision,
  stampCharacterRevision,
} from './character-revision';
import {
  normalizeCharacterRecord,
  type ParsedCharacterRecord,
} from './character-version';
import { isUid } from './ids';

/**
 * ─── LANDMARK: CHARACTER SCAN ──────────────────────────────────────────────
 * Startup-обход `users/<uid>/characters/*.json`: валидирует и чинит листы
 * текущей версии, пересчитывает отставшие производные и пишет только реально
 * изменившиеся файлы. Чистая логика версий — в `character-version.ts`.
 *
 * Старые версии схемы здесь не нормализуются и не переписываются: файл
 * остаётся как есть с issue в отчёте (preflight не даст серверу
 * подняться со старыми файлами).
 */
export interface NormalizeCharactersReport {
  total: number;
  updated: number;
  /** Сколько листов получило пересчитанные производные. */
  derived: number;
  issues: string[];
}

/**
 * Пройти по всем `users/<uid>/characters/*.json`, нормализовать и записать
 * изменённые файлы. Вызывается из startup maintenance. Ошибки не бросаются:
 * один битый/чужой файл не должен мешать подняться серверу.
 */
export async function normalizeAllCharacters(): Promise<NormalizeCharactersReport> {
  const report: NormalizeCharactersReport = {
    total: 0,
    updated: 0,
    derived: 0,
    issues: [],
  };

  let userDirs: Dirent[];
  try {
    userDirs = await fs.readdir(getUsersDir(), { withFileTypes: true });
  } catch {
    return report;
  }

  for (const userEntry of userDirs) {
    if (!userEntry.isDirectory() || !isUid(userEntry.name)) continue;
    const charsDir = getCharactersDir(userEntry.name);
    let files: string[] = [];
    try {
      files = (await fs.readdir(charsDir)).filter((f) => f.endsWith('.json'));
    } catch {
      continue;
    }

    for (const file of files) {
      const full = path.join(charsDir, file);
      report.total += 1;
      let parsed: unknown;
      try {
        parsed = JSON.parse(await fs.readFile(full, 'utf8'));
      } catch (error) {
        report.issues.push(
          `users/${userEntry.name}/characters/${file}: не читается (${error instanceof Error ? error.message : 'unknown'})`,
        );
        continue;
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        report.issues.push(
          `users/${userEntry.name}/characters/${file}: JSON не объект`,
        );
        continue;
      }

      const normalized: ParsedCharacterRecord = normalizeCharacterRecord(
        parsed as Record<string, unknown>,
      );
      for (const issue of normalized.issues) {
        report.issues.push(
          `users/${userEntry.name}/characters/${file}: ${issue}`,
        );
      }
      // Неподдерживаемый лист (старая/новая версия, неизвестный плагин) не
      // трогаем: ни нормализации, ни пересчёта, ни записи.
      if (!normalized.supported) continue;

      // Лист текущей версии обязан быть согласован сам с собой: производные
      // пересчитываются, даже если версия схемы не менялась (правила `derive`
      // могли измениться между сохранениями). Пересчёт идёт по тем же
      // правилам, что и ремонт нормализацией: изменённый лист уходит в `.bak`
      // и получает новый `rev`.
      const derived = applyCharacterDerive(
        normalized.character as unknown as Record<string, unknown>,
      ) as unknown as ParsedCharacterRecord['character'];
      const derivedChanged =
        JSON.stringify(derived) !==
        JSON.stringify(
          normalized.character as unknown as Record<string, unknown>,
        );

      if (!normalized.changed && !derivedChanged) continue;

      const rewritten = derivedChanged ? derived : normalized.character;
      // Перезапись файла — это запись содержимого, поэтому `rev` растёт и при
      // стартовом ремонте: для событий и проверки конфликта лист изменился,
      // даже если команду сохранения никто не посылал.
      const stamped = stampCharacterRevision(
        rewritten as unknown as Record<string, unknown>,
        readCharacterRevision(parsed),
      );

      try {
        if (derivedChanged) report.derived += 1;
        await withDataLock(() =>
          writeJsonAtomic(full, stamped, { backup: true }),
        );
        report.updated += 1;
      } catch (error) {
        report.issues.push(
          `users/${userEntry.name}/characters/${file}: не удалось записать (${error instanceof Error ? error.message : 'unknown'})`,
        );
      }
    }
  }

  return report;
}
