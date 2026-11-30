import type { RateLimitDecision } from '@/lib/security/rate-limit';

import { jsonError } from './respond';

/** Единый ответ лимитера: 429 + Retry-After, как у остальных auth-роутов. */
export function tooManyRequests(decision: RateLimitDecision) {
  return jsonError(429, 'Too many attempts. Try again later.', 'rate_limited', {
    'Retry-After': String(decision.retryAfterSeconds),
  });
}
