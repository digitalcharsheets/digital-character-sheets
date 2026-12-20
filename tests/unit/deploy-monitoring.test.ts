import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: DEPLOY MONITORING ────────────────────────────────────────────
 * Контракт OPS-7: health-проба, systemd-юнит с таймером, вебхук и документация
 * ссылаются на существующие файлы и ключевые значения. Скрипт проверяется
 * поведением в `health-probe.test.ts`, health — в `health-disk.test.ts`;
 * здесь — статическая связка файлов и docs.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');

function read(relative: string): string {
  return fs.readFileSync(path.join(ROOT, ...relative.split('/')), 'utf8');
}

function exists(relative: string): boolean {
  return fs.existsSync(path.join(ROOT, ...relative.split('/')));
}

const UNIT = read('scripts/deploy/dcs-health-probe.service');
const TIMER = read('scripts/deploy/dcs-health-probe.timer');
const DEPLOYMENT = read('docs/deployment.md');
const GO_LIVE = read('docs/go-live.md');
const API_DOC = read('docs/api.md');
const ENV_EXAMPLE = read('.env.example');

describe('scripts/deploy/dcs-health-probe.service и .timer', () => {
  it('service: oneshot, скрипт из scripts/, состояние в StateDirectory, env-файл', () => {
    expect(UNIT).toContain('Type=oneshot');
    expect(UNIT).toContain(
      'ExecStart=/bin/bash /opt/dcs/current/scripts/dcs-health-probe.sh',
    );
    expect(UNIT).toContain('StateDirectory=dcs-health-probe');
    expect(UNIT).toContain(
      'Environment=DCS_PROBE_STATE_FILE=/var/lib/dcs-health-probe/consecutive-failures',
    );
    expect(UNIT).toContain(
      'Environment=DCS_HEALTH_URL=http://127.0.0.1:3000/api/health',
    );
    expect(UNIT).toContain('EnvironmentFile=-/etc/dcs/health-probe.env');
    expect(UNIT).toMatch(/^TimeoutStartSec=\d+s$/m);
    // Вебхук — только в 0600 env-файле, не в версионируемом юните.
    expect(UNIT).not.toContain('DCS_ALERT_WEBHOOK=');
    expect(UNIT).toContain('docs/deployment.md');
  });

  it('timer: раз в минуту после boot и после прошлого запуска, enable timer', () => {
    expect(TIMER).toContain('OnBootSec=1min');
    expect(TIMER).toContain('OnUnitActiveSec=1min');
    expect(TIMER).toContain('Unit=dcs-health-probe.service');
    expect(TIMER).toContain('WantedBy=timers.target');
    expect(TIMER).toContain('systemctl enable --now dcs-health-probe.timer');
    expect(TIMER).toContain('docs/deployment.md');
  });

  it('все упомянутые в docs файлы существуют и в LF', () => {
    for (const relative of [
      'scripts/dcs-health-probe.sh',
      'scripts/deploy/dcs-health-probe.service',
      'scripts/deploy/dcs-health-probe.timer',
      'scripts/deploy/dcs-prod.service',
      'deploy/nginx/dcs.conf',
      'deploy/nginx/dcs-dev.conf',
    ]) {
      expect(exists(relative), relative).toBe(true);
      expect(read(relative), relative).not.toContain('\r');
    }
  });
});

describe('docs: мониторинг, диск и алерты', () => {
  it('deployment.md: раздел Monitoring and alerts и все ключевые темы', () => {
    for (const token of [
      '## Monitoring and alerts',
      '### What the probe checks',
      '### Webhook payload and secrets',
      '### systemd timer',
      '### 5xx, restart and memory alerts',
      'scripts/dcs-health-probe.sh',
      'scripts/deploy/dcs-health-probe.service',
      'scripts/deploy/dcs-health-probe.timer',
      'DCS_ALERT_WEBHOOK',
      'DCS_HEALTH_URL',
      'DCS_HEALTH_TIMEOUT',
      'DCS_HEALTH_FAILURE_THRESHOLD',
      'DCS_PROBE_STATE_FILE',
      'DCS_MIN_FREE_BYTES',
      'three consecutive failures',
      'consecutiveFailures',
      'checks.disk',
      'http.request',
      '5xx',
      'uptime',
      'journalctl -u dcs-health-probe',
      'OnBootSec=1min',
      'OnUnitActiveSec=1min',
    ]) {
      expect(DEPLOYMENT, token).toContain(token);
    }
    // Секреты вебхука не логируются и не кладутся в юнит — это написано явно.
    expect(DEPLOYMENT).toContain('never writes the webhook URL');
    expect(DEPLOYMENT).toContain('/etc/dcs/health-probe.env');
    expect(DEPLOYMENT).toContain('0600');
  });

  it('deployment.md: Health checks описывает disk/503 и не обещает старый контракт', () => {
    for (const token of [
      '`checks.disk` (`ok`/`low`/`error`)',
      '`disk.freeBytes`',
      '`disk.totalBytes`',
      '`disk.minFreeBytes`',
      '`bavail × bsize`',
      '`checks.disk: "error"`',
      '503',
    ]) {
      expect(DEPLOYMENT, token).toContain(token);
    }
    expect(DEPLOYMENT).not.toContain(
      '- `503` with `status: "degraded"` — the data directory is missing/read-only;',
    );
  });

  it('go-live.md: чек-лист пробника, диска и алертов', () => {
    for (const token of [
      'deployment.md#monitoring-and-alerts',
      'scripts/deploy/dcs-health-probe.service',
      'scripts/dcs-health-probe.sh',
      'DCS_ALERT_WEBHOOK',
      'three consecutive',
      'DCS_MIN_FREE_BYTES',
      'checks.disk: "ok"',
      'checks.disk: "error"',
      'systemctl list-timers',
      'journalctl -u dcs-health-probe',
      'deployment.md#5xx-restart-and-memory-alerts',
    ]) {
      expect(GO_LIVE, token).toContain(token);
    }
    expect(GO_LIVE).toContain('../deploy/nginx/dcs.conf');
  });

  it('api.md и .env.example описывают новые поля и порог', () => {
    expect(API_DOC).toContain('checks.disk');
    expect(API_DOC).toContain('DCS_MIN_FREE_BYTES');
    expect(API_DOC).toContain('disk.{freeBytes,totalBytes,minFreeBytes}');
    expect(ENV_EXAMPLE).toMatch(/^DCS_MIN_FREE_BYTES=67108864$/m);
    expect(ENV_EXAMPLE).toContain('checks.disk: "low"');
  });
});
