import { NextResponse } from 'next/server';

import { jsonError } from '@/lib/api/respond';
import { accountExists } from '@/lib/identity';
import { readAuthJson } from '@/lib/security/payload';
import {
  EXISTS_RATE_LIMIT,
  getAuthRateLimiter,
  rateLimitKey,
} from '@/lib/security/rate-limit';

/**
 * ─── LANDMARK: ACCOUNT EXISTS ───────────────────────────────────────────────
 * POST /api/auth/exists — есть ли аккаунт с таким логином.
 *
 * Нужен странице /login: до отправки пароля она проверяет существование
 * аккаунта и показывает «аккаунт не найден» вместо молчаливого 404. Логин
 * нормализуется (`Hero@Example.com` == `hero@example.com`).
 *
 * Это оракул перечисления, поэтому он под лимитером (20 запросов за 10 минут
 * на IP+логин) и отвечает `429` с `Retry-After`, когда лимит исчерпан.
 */
export async function POST(request: Request) {
  try {
    const parsedBody = await readAuthJson(request);
    if (!parsedBody.ok) {
      return jsonError(parsedBody.status, parsedBody.error, parsedBody.reason);
    }
    const { username } = parsedBody.body;

    if (typeof username !== 'string' || username.trim() === '') {
      return jsonError(400, 'Username/Email is required.');
    }

    const limiter = getAuthRateLimiter().check(
      rateLimitKey('exists', request, username),
      EXISTS_RATE_LIMIT,
    );
    if (!limiter.allowed) {
      return jsonError(
        429,
        'Too many checks. Try again later.',
        'rate_limited',
        { 'Retry-After': String(limiter.retryAfterSeconds) },
      );
    }

    return NextResponse.json({
      success: true,
      exists: await accountExists(username),
    });
  } catch {
    return jsonError(500, 'An unexpected error occurred.');
  }
}
