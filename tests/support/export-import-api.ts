/**
 * Общие вызовы маршрутов экспорта/импорта для хостовых тестов: заголовки,
 * URL и разбор ответа живут в одном месте, чтобы `import.test.ts` и его
 * доменные файлы не копировали один и тот же каркас.
 */

import { expect } from 'vitest';

import { GET as exportGet } from '@/app/api/export/route';
import { POST as importPost } from '@/app/api/import/route';

import { jsonRequest, req } from './http';

export const IMPORT_URL = 'http://localhost/api/import';
export const EXPORT_URL = 'http://localhost/api/export';
/** Фиксированная дата в конвертах: `exportDate` не должен дрейфовать. */
export const IMPORT_TEST_DATE = new Date('2026-12-10T00:00:00.000Z');

/** `GET /api/export?…` с cookie; 200 обязателен, возвращается JSON. */
export async function exportAs(cookie: string, query: string) {
  const res = await exportGet(req(`${EXPORT_URL}${query}`, 'GET', { cookie }));
  expect(res.status).toBe(200);
  return res.json();
}

/** `POST /api/import` с телом и cookie. */
export function importAs(cookie: string, payload: unknown) {
  return importPost(jsonRequest(IMPORT_URL, 'POST', payload, { cookie }));
}
