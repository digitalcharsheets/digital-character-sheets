import { describe, expect, it } from 'vitest';

import { POST as campaignRoute } from '@/app/api/admin/mail/campaigns/route';
import { POST as clearRoute } from '@/app/api/admin/mail/clear/route';
import { POST as pauseRoute } from '@/app/api/admin/mail/pause/route';
import { GET as statusRoute } from '@/app/api/admin/mail/status/route';
import { POST as testRoute } from '@/app/api/admin/mail/test/route';
import { POST as resetBounceRoute } from '@/app/api/admin/users/[uid]/email/reset-bounce/route';
import { claimNextMail, markFailed, markSent } from '@/lib/mail/outbox';
import { getStoredUser } from '@/lib/server-auth';
import { writeStoredUser } from '@/lib/user-schema';

import { sessionHeaders, sudoHeaders } from '@tests/support';
import { loginAs } from '@tests/support/api-auth';
import { json } from '@tests/support/http';
import { setupMailApiTest } from '@tests/support/mail-api';

setupMailApiTest();

async function verifiedUser(username: string, role: 'user' | 'admin' = 'user') {
  const { uid } = await loginAs(username);
  const user = await getStoredUser(uid);
  await writeStoredUser(uid, {
    ...user!,
    contactEmail: username,
    contactEmailVerifiedAt: '2026-11-01T10:00:00.000Z',
    contactEmailStatus: 'ok',
    contactEmailSource: 'login-registration',
    role,
  });
  return { uid, headers: await sessionHeaders(uid) };
}

function adminHeaders(uid: string) {
  return sudoHeaders(uid);
}

describe('admin mail API', () => {
  it('status показывает очередь и аудиторию', async () => {
    const admin = await verifiedUser('admin@example.com', 'admin');
    await verifiedUser('user@example.com');

    const response = await statusRoute(
      new Request('http://localhost/api/admin/mail/status', {
        headers: await adminHeaders(admin.uid),
      }),
    );
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data).toMatchObject({
      enabled: true,
      available: true,
      paused: false,
      audience: 2,
    });
    expect(data.queue.outbox).toBe(0);
  });

  it('пауза сохраняется и читается обратно', async () => {
    const admin = await verifiedUser('admin@example.com', 'admin');
    const pause = await pauseRoute(
      json({ paused: true }, await adminHeaders(admin.uid)),
    );
    expect(pause.status).toBe(200);

    const status = await statusRoute(
      new Request('http://localhost/api/admin/mail/status', {
        headers: await adminHeaders(admin.uid),
      }),
    );
    expect((await status.json()).paused).toBe(true);
  });

  it('тест себе требует подтверждённый адрес и ставит письмо', async () => {
    const admin = await verifiedUser('admin@example.com', 'admin');
    const response = await testRoute(
      new Request('http://localhost/api/admin/mail/test', {
        method: 'POST',
        headers: await adminHeaders(admin.uid),
      }),
    );
    expect(response.status).toBe(200);

    const status = await statusRoute(
      new Request('http://localhost/api/admin/mail/status', {
        headers: await adminHeaders(admin.uid),
      }),
    );
    expect((await status.json()).queue.outbox).toBe(1);
  });

  it('рассылка ставит письма только подтверждённой аудитории', async () => {
    const admin = await verifiedUser('admin@example.com', 'admin');
    await verifiedUser('user@example.com');
    // Неподтверждённый и заблокированный не попадают в аудиторию.
    const pending = await verifiedUser('pending@example.com');
    await writeStoredUser(pending.uid, {
      ...(await getStoredUser(pending.uid))!,
      contactEmailVerifiedAt: undefined,
    });
    const blocked = await verifiedUser('blocked@example.com');
    await writeStoredUser(blocked.uid, {
      ...(await getStoredUser(blocked.uid))!,
      isBlocked: true,
    });

    const response = await campaignRoute(
      json(
        {
          subjectEn: 'Maintenance',
          subjectRu: 'Обслуживание',
          textEn: 'The server will be restarted.',
          textRu: 'Сервер будет перезапущен.',
        },
        await adminHeaders(admin.uid),
      ),
    );
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.recipients).toBe(2);
    expect(data.queued).toBe(2);
  });

  it('очищает очередь, ошибки и счётчики', async () => {
    const admin = await verifiedUser('admin@example.com', 'admin');
    const headers = await adminHeaders(admin.uid);
    const statusRequest = () =>
      statusRoute(
        new Request('http://localhost/api/admin/mail/status', { headers }),
      );

    await testRoute(
      new Request('http://localhost/api/admin/mail/test', {
        method: 'POST',
        headers,
      }),
    );
    expect((await (await statusRequest()).json()).queue.outbox).toBe(1);

    const queue = await clearRoute(json({ scope: 'queue' }, headers));
    expect(queue.status).toBe(200);
    expect((await queue.json()).removed).toBe(1);
    expect((await (await statusRequest()).json()).queue.outbox).toBe(0);

    await testRoute(
      new Request('http://localhost/api/admin/mail/test', {
        method: 'POST',
        headers,
      }),
    );
    const job = await claimNextMail();
    await markFailed(job!, new Error('550 no user'), {
      hardBounce: true,
      nowMs: Date.now(),
    });
    const failed = await clearRoute(json({ scope: 'failed' }, headers));
    expect((await failed.json()).removed).toBe(1);
    expect((await (await statusRequest()).json()).queue.failed).toBe(0);

    await testRoute(
      new Request('http://localhost/api/admin/mail/test', {
        method: 'POST',
        headers,
      }),
    );
    const sentJob = await claimNextMail();
    await markSent(sentJob!, 'test-message');
    expect((await (await statusRequest()).json()).queue.sent).toBe(1);

    const stats = await clearRoute(json({ scope: 'stats' }, headers));
    expect(stats.status).toBe(200);
    const after = await (await statusRequest()).json();
    expect(after.queue.sent).toBe(0);
    expect(after.lastError).toBeNull();
  });

  it('админ может сбросить bounced', async () => {
    const admin = await verifiedUser('admin@example.com', 'admin');
    const target = await verifiedUser('user@example.com');
    await writeStoredUser(target.uid, {
      ...(await getStoredUser(target.uid))!,
      contactEmailStatus: 'bounced',
    });

    const response = await resetBounceRoute(
      new Request('http://localhost/api/admin/users/x/email/reset-bounce', {
        method: 'POST',
        headers: await adminHeaders(admin.uid),
      }),
      { params: Promise.resolve({ uid: target.uid }) },
    );
    expect(response.status).toBe(200);
    expect((await getStoredUser(target.uid))?.contactEmailStatus).toBe('ok');
  });

  it('обычный пользователь получает 403', async () => {
    const plain = await verifiedUser('user@example.com');
    const response = await statusRoute(
      new Request('http://localhost/api/admin/mail/status', {
        headers: await adminHeaders(plain.uid),
      }),
    );
    expect(response.status).toBe(403);
  });

  it('валидирует кампанию', async () => {
    const admin = await verifiedUser('admin@example.com', 'admin');
    const response = await campaignRoute(
      json(
        { subjectEn: '', subjectRu: '', textEn: '', textRu: '' },
        await adminHeaders(admin.uid),
      ),
    );
    expect(response.status).toBe(400);
  });
});
