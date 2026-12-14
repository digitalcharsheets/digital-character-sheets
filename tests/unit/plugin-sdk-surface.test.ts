import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import * as pluginApi from '@/games/plugin-api';
import * as pluginHost from '@/games/plugin-host';

import snapshot from './fixtures/plugin-sdk-surface.json';

/**
 * ─── LANDMARK: PLUGIN SDK SURFACE SNAPSHOT ────────────────────────────────
 * Публичный контракт плагина (2.0) заморожен: рантайм-экспорты
 * `plugin-host`/`plugin-api`, экспорты `types`/`plugin-api`/констант, поля
 * ключевых типов контекста/хуков/реестра и хэши схемы манифеста и границ
 * импорта сверяются со снимком `fixtures/plugin-sdk-surface.json`.
 *
 * Правило 2.x: добавление — осознанное обновление снимка в том же коммите,
 * что и контракт; удаление/переименование/смена семантики — только мажор с
 * отдельным решением владельца. Поэтому падение этого теста — сигнал
 * проверить, действительно ли изменение публичное и согласовано.
 */

const ROOT = path.resolve(__dirname, '../..');

function read(relative: string): string {
  return fs.readFileSync(path.join(ROOT, relative), 'utf8');
}

function sha256(relative: string): string {
  return createHash('sha256').update(read(relative)).digest('hex');
}

/** Имена экспортов файла: объявления и `export {…} from`, включая типы. */
function exportNames(relative: string): string[] {
  const file = path.join(ROOT, relative);
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const names = new Set<string>();
  const collectBinding = (name: ts.BindingName) => {
    if (ts.isIdentifier(name)) {
      names.add(name.text);
    } else {
      for (const element of name.elements) {
        if (ts.isBindingElement(element)) collectBinding(element.name);
      }
    }
  };
  for (const statement of source.statements) {
    if (ts.isExportDeclaration(statement)) {
      if (statement.exportClause && ts.isNamedExports(statement.exportClause)) {
        for (const element of statement.exportClause.elements) {
          names.add(element.name.text);
        }
      }
      continue;
    }
    const modifiers = ts.canHaveModifiers(statement)
      ? (ts.getModifiers(statement) ?? [])
      : [];
    if (!modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) {
      continue;
    }
    if (
      ts.isInterfaceDeclaration(statement) ||
      ts.isTypeAliasDeclaration(statement) ||
      ts.isFunctionDeclaration(statement) ||
      ts.isClassDeclaration(statement) ||
      ts.isEnumDeclaration(statement)
    ) {
      if (statement.name) names.add(statement.name.text);
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        collectBinding(declaration.name);
      }
    }
  }
  return [...names].sort();
}

/** Поля интерфейса (включая методы) — для ключевых типов контракта. */
function interfaceMembers(relative: string, name: string): string[] {
  const file = path.join(ROOT, relative);
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  for (const statement of source.statements) {
    if (ts.isInterfaceDeclaration(statement) && statement.name.text === name) {
      return statement.members
        .map((member) => {
          if (member.name && ts.isIdentifier(member.name)) {
            return member.name.text;
          }
          if (member.name && ts.isStringLiteral(member.name)) {
            return member.name.text;
          }
          return '';
        })
        .filter(Boolean)
        .sort();
    }
  }
  return [];
}

function sortedKeys(value: object): string[] {
  return Object.keys(value).sort();
}

describe('Plugin SDK 2.0: снимок поверхности', () => {
  it('рантайм-экспорты plugin-host совпадают со снимком', () => {
    expect(sortedKeys(pluginHost)).toEqual(snapshot.hostRuntime);
  });

  it('рантайм-экспорты plugin-api совпадают со снимком', () => {
    expect(sortedKeys(pluginApi)).toEqual(snapshot.apiRuntime);
  });

  it('экспорты plugin-host (значения и типы) совпадают со снимком', () => {
    expect(exportNames('src/games/plugin-host.ts')).toEqual(
      snapshot.hostExports,
    );
  });

  it('экспорты plugin-api и его реэкспорты типов совпадают со снимком', () => {
    expect(exportNames('src/games/plugin-api.ts')).toEqual(snapshot.apiExports);
  });

  it('экспорты types и констант совпадают со снимком', () => {
    expect(exportNames('src/games/types.ts')).toEqual(snapshot.typesExports);
    expect(exportNames('src/games/plugin-api.constants.mjs')).toEqual(
      snapshot.constantsExports,
    );
  });

  it('ключевые типы контекста, секционного SDK и реестра заморожены', () => {
    expect(
      interfaceMembers(
        'src/context/characters/context.ts',
        'CharacterContextType',
      ),
    ).toEqual(snapshot.contextFields);
    expect(
      interfaceMembers('src/hooks/use-section-draft.ts', 'SectionDraft'),
    ).toEqual(snapshot.sectionDraftFields);
    expect(
      interfaceMembers('src/hooks/use-section-draft.ts', 'SectionDraftOptions'),
    ).toEqual(snapshot.sectionDraftOptions);
    expect(
      interfaceMembers(
        'src/lib/storage/client/registry.ts',
        'SheetSaveRegistry',
      ),
    ).toEqual(snapshot.registryMethods);
  });

  it('удалённые имена 2.0 не вернулись в контракт', () => {
    const host = read('src/games/plugin-host.ts');
    const context = read('src/context/characters/context.ts');
    expect(host).not.toMatch(/\bEditSaveBar\b/);
    expect(host).not.toMatch(/\buseSheetSave\b/);
    expect(context).not.toContain('showEditButtons');
    expect(context).not.toContain('setShowEditButtons');
    expect(context).not.toContain('setHasUnsavedChanges');
    expect(snapshot.contextFields).toContain('editMode');
    expect(snapshot.contextFields).toContain('setEditMode');
    expect(snapshot.contextFields).not.toContain('showEditButtons');
  });

  it('версия API и хэш схемы манифеста соответствуют снимку', () => {
    expect(pluginApi.PLUGIN_API_VERSION).toBe('2.0.0');
    expect(sha256('src/games/plugin.schema.json')).toBe(snapshot.schemaSha256);
  });

  it('границы импорта плагинов заморожены', () => {
    expect(sha256('scripts/plugins/boundaries.json')).toBe(
      snapshot.boundariesSha256,
    );
  });
});
