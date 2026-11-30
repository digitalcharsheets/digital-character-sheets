import fs from 'node:fs';
import path from 'node:path';

import { getMailOutboxDir } from '@/lib/data-dir';

import { readJson } from './data-dir';

/**
 * Чтение очереди в тестах: задания ещё не отправлены, поэтому ссылку с
 * токеном можно достать из outbox до запуска worker.
 */
export function queuedMailJobs(): Array<Record<string, unknown>> {
  const dir = getMailOutboxDir();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .map((name) => readJson<Record<string, unknown>>(path.join(dir, name)));
}

export function queuedToken(kind: 'verify' | 'reset'): string {
  const job = queuedMailJobs().find((item) => item.kind === kind);
  if (!job) throw new Error(`no queued ${kind} mail`);
  const match = /#token=([A-Za-z0-9_-]+)/.exec(String(job.text));
  if (!match) throw new Error(`no token in queued ${kind} mail`);
  return match[1];
}
