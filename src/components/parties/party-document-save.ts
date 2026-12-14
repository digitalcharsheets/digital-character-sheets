import type { SaveResult } from '@/lib/storage/client';

/**
 * Один транспортный вызов для документа стола и сессии журнала: JSON-POST/PUT
 * с `If-Match` при правке. Адаптеры панелей отличаются только URL, методом и
 * телом; обвязку контроллера они не повторяют.
 */
export async function sendPartyDocumentSave(options: {
  url: string;
  method: 'POST' | 'PUT';
  ifMatch?: string;
  body: unknown;
}): Promise<SaveResult> {
  const response = await fetch(options.url, {
    method: options.method,
    headers: {
      'content-type': 'application/json',
      ...(options.ifMatch ? { 'if-match': options.ifMatch } : {}),
    },
    body: JSON.stringify(options.body),
  }).catch(() => null);
  return { status: response?.status ?? null };
}
