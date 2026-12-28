/**
 * ─── LANDMARK: OPENAPI DOCUMENT ────────────────────────────────────────────
 * Источник истины для /api/docs (Scalar) и /api/openapi.json.
 *
 * Спека написана вручную: API-роуты используют обычные NextResponse и
 * серверные функции, а не zod-схемы, поэтому генерация «из кода» дала бы
 * больше магии, чем пользы. Зато tests/unit/openapi.test.ts сверяет спеку с
 * реальными route.ts: если добавить/удалить метод и забыть доку, тест упадёт.
 *
 * Cookie-сессия описана как apiKey в cookie: Swagger/Scalar показывают замок,
 * но HttpOnly-cookie выставляется только после логина, вручную её не ввести.
 */
import { z } from 'zod';

import type { GeneratedPluginRegistration } from '@/games/plugin-api';
import { listGameModules, listGamePlugins } from '@/games/registry';

/**
 * ─── LANDMARK: SHEET SCHEMAS FROM PLUGINS ──────────────────────────────────
 * Поля листа описывает плагин (`GameModule.schema`, zod), поэтому спека
 * собирается из тех же схем, а не из ручного списка: `Character` не требует
 * полей, которых не требует `POST {systemId, name}`.
 *
 * `io: 'output'` — документ на диске (сервер заполнил всё), `io: 'input'` —
 * форма запроса (только то, что клиент обязан прислать).
 */
export function sheetSchemaFromPlugin(
  plugin: GeneratedPluginRegistration,
  io: 'input' | 'output',
): Record<string, unknown> {
  const generated = z.toJSONSchema(plugin.module.schema, { io }) as Record<
    string,
    unknown
  >;
  // `$schema` внутри компонента ломает ссылки документа: версия черновика
  // объявлена один раз на весь документ.
  delete generated.$schema;
  return {
    ...generated,
    title: `${plugin.manifest.id} sheet (${io})`,
    description:
      `Sheet of ${plugin.manifest.id}, schemaVersion ` +
      `${plugin.manifest.schemaVersion}. Source: plugin.json + schema.ts.`,
  };
}

export const sheetSchemas = listGamePlugins().map((plugin) => ({
  id: plugin.manifest.id,
  outputRef: `Sheet_${plugin.manifest.id}`,
  inputRef: `SheetInput_${plugin.manifest.id}`,
  output: sheetSchemaFromPlugin(plugin, 'output'),
  input: sheetSchemaFromPlugin(plugin, 'input'),
}));

export const sheetSchemaComponents = Object.fromEntries(
  sheetSchemas.flatMap((entry) => [
    [entry.outputRef, entry.output],
    [entry.inputRef, entry.input],
  ]),
);

export const jsonContent = (schema: unknown) => ({
  'application/json': { schema },
});

export const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
export const paramRef = (name: string) => ({
  $ref: `#/components/parameters/${name}`,
});

export const errorResponse = (description: string) => ({
  description,
  content: jsonContent(ref('ErrorResponse')),
});

export const jsonResponse = (description: string, schema: unknown) => ({
  description,
  content: jsonContent(schema),
});

/** JSON-ответ с сильным ETag: валидатор соответствует телу. */
export const etagJsonResponse = (description: string, schema: unknown) => ({
  description,
  headers: {
    ETag: {
      description:
        'Opaque strong validator of the response body; send it back as If-None-Match.',
      schema: { type: 'string' },
    },
  },
  content: jsonContent(schema),
});

/** Ответ на совпавший If-None-Match: без тела и с тем же ETag. */
export const notModifiedResponse = {
  description:
    'Not modified: the If-None-Match ETag matches the unchanged inputs; the body is empty.',
  headers: {
    ETag: {
      description: 'Same validator as the 200 response.',
      schema: { type: 'string' },
    },
  },
};

export const jsonBody = (schema: unknown, required = true) => ({
  required,
  content: jsonContent(schema),
});

/**
 * Значения для схем берутся из реестра и манифестов: новая игра появляется в
 * OpenAPI без правок этого файла. Дискриминант листа — только `systemId`.
 */
export const SYSTEM_IDS = listGameModules().map((gameModule) => gameModule.id);
export const GAME_TITLES = [
  ...new Map(
    listGamePlugins().map((plugin) => [
      plugin.manifest.game.id,
      plugin.manifest.game.name.en,
    ]),
  ).values(),
];
