import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import DisplayPage, { generateMetadata } from '@/app/display/[token]/page';

import { removeDir, useTempDataDir } from '@tests/support';
import { cookieFor } from '@tests/support/character-flows';
import {
  createPartyWithDisplayGrants,
  issueDisplayToken,
} from '@tests/support/party-display-grants';

/**
 * Страница публичного экрана до этого проверялась только через API и
 * скриншоты: metadata, robots/referrer и `notFound()` на неизвестный токен
 * оставались без unit-теста. Здесь проверяется серверная часть страницы без
 * рендера React — токен, заголовок и отказ.
 */

let dataDir: string;
let setup: Awaited<ReturnType<typeof createPartyWithDisplayGrants>>;

const params = (token: string) => ({ params: Promise.resolve({ token }) });

beforeEach(async () => {
  dataDir = useTempDataDir();
  setup = await createPartyWithDisplayGrants('display-page');
});

afterEach(() => {
  removeDir(dataDir);
});

describe('/display/[token]', () => {
  it('в метаданных — имя стола, noindex и no-referrer', async () => {
    const token = await issueDisplayToken(
      setup.party.id,
      cookieFor(setup.gm.uid).cookie,
    );

    const metadata = await generateMetadata(params(token));
    expect(metadata.title).toBe(setup.party.name);
    expect(metadata.robots).toMatchObject({ index: false, follow: false });
    expect(metadata.referrer).toBe('no-referrer');
  });

  it('неизвестный токен отдаёт notFound, не раскрывая причину', async () => {
    const result = DisplayPage(params('ABCD-EFGH-JKMN-PQRS'));
    await expect(result).rejects.toThrow();
    const error = (await result.catch((reason) => reason)) as {
      digest?: string;
    };
    expect(String(error.digest)).toMatch(/NOT_FOUND|404/u);
  });
});
