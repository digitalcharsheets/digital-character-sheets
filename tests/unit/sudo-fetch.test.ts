import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchWithSudo } from '@/lib/sudo-fetch';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchWithSudo', () => {
  it('обычный ответ не трогает', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { success: true }));
    vi.stubGlobal('fetch', fetchMock);
    const requestSudo = vi.fn();

    const res = await fetchWithSudo('/api/x', { method: 'POST' }, requestSudo);
    expect(res.status).toBe(200);
    expect(requestSudo).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('403 с другой причиной не открывает подтверждение', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(json(403, { reason: 'invalid_password' }));
    vi.stubGlobal('fetch', fetchMock);
    const requestSudo = vi.fn();

    const res = await fetchWithSudo('/api/x', undefined, requestSudo);
    expect(res.status).toBe(403);
    expect(requestSudo).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('отмена диалога оставляет исходный 403', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(json(403, { reason: 'sudo_required' }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await fetchWithSudo('/api/x', undefined, async () => false);
    expect(res.status).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('после подтверждения повторяет запрос ровно один раз', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(403, { reason: 'sudo_required' }))
      .mockResolvedValueOnce(json(200, { success: true }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await fetchWithSudo(
      '/api/x',
      { method: 'POST' },
      async () => true,
    );
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]).toEqual(fetchMock.mock.calls[0]);
  });
});
