import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: DEPLOY NGINX ─────────────────────────────────────────────────
 * `deploy/nginx/dcs.conf` (прод HTTPS) и `deploy/nginx/dcs-dev.conf` (стенд
 * HTTP) — версионируемые эталонные конфиги. Тест держит контракт:
 *   • прод: только canonical-имя dcsheets.space, HTTP→HTTPS, TLS/HSTS,
 *     HTTP/2 через `listen 443 ssl;` + `http2 on;`, proxy HTTP/1.1 +
 *     Upgrade, перезапись XFF/X-Forwarded-Host, limit_req на auth-мутациях,
 *     таймауты и client_max_body_size выше 20 MiB импорта; legacy-блоков
 *     *.thfree.space нет;
 *   • никаких CSP/anti-frame заголовков в nginx — их ставит next.config.ts;
 *   • dev: HTTP на 3001, свой map-переменная, без TLS/HSTS, свой auth-лимит
 *     с зоной dcs_dev_auth;
 *   • docs/deployment.md ссылается на файлы, а nginx-вставки в docs — их
 *     точные фрагменты (иначе документация и конфиг разъедутся).
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');

function read(relative: string): string {
  return fs.readFileSync(path.join(ROOT, ...relative.split('/')), 'utf8');
}

const PROD = read('deploy/nginx/dcs.conf');
const DEV = read('deploy/nginx/dcs-dev.conf');
const DEPLOYMENT = read('docs/deployment.md');
const GO_LIVE = read('docs/go-live.md');

/** Сравниваем директивы по смыслу: Prettier-nginx выравнивает параметры пробелами. */
function normalizeLine(line: string): string {
  return line.trim().replace(/\s+/g, ' ');
}

function directiveLines(text: string): string[] {
  return text
    .split('\n')
    .map(normalizeLine)
    .filter((line) => line && !line.startsWith('#'));
}

const PROD_LINES = directiveLines(PROD);
const DEV_LINES = directiveLines(DEV);

/** `server { ... }` верхнего уровня с учётом вложенности скобок. */
function serverBlocks(text: string): string[] {
  const lines = text.split('\n');
  const blocks: string[] = [];
  let current: string[] | null = null;
  let depth = 0;
  for (const line of lines) {
    const normalized = normalizeLine(line);
    if (!current && /^server\s*\{$/.test(normalized)) {
      current = [normalized];
      depth = 1;
      continue;
    }
    if (!current) continue;
    current.push(normalized);
    depth += (normalized.match(/\{/g) ?? []).length;
    depth -= (normalized.match(/\}/g) ?? []).length;
    if (depth === 0) {
      blocks.push(current.join('\n'));
      current = null;
    }
  }
  return blocks;
}

const PROD_SERVERS = serverBlocks(PROD);

describe('deploy/nginx/dcs.conf: production HTTPS', () => {
  it('TLS/HSTS только на каноническом dcsheets.space; legacy-блоков нет', () => {
    const canonical = PROD_SERVERS.find(
      (block) =>
        block.includes('server_name dcsheets.space;') &&
        block.includes('listen 443 ssl;') &&
        block.includes('http2 on;'),
    );
    expect(canonical, 'server 443 для dcsheets.space').toBeDefined();
    expect(canonical).toContain('ssl_certificate');
    expect(canonical).toContain('ssl_certificate_key');
    expect(canonical).toContain(
      'add_header Strict-Transport-Security "max-age=31536000" always;',
    );

    const hstsBlocks = PROD_SERVERS.filter((block) =>
      block.includes('Strict-Transport-Security'),
    );
    expect(hstsBlocks).toHaveLength(1);
    expect(hstsBlocks[0]).toBe(canonical);
    // В эталонном конфиге нет старых хостов: только canonical HTTP→HTTPS
    // и production-блок.
    expect(PROD_SERVERS).toHaveLength(2);
    expect(PROD).not.toContain('dcs.thfree.space');
    expect(PROD).not.toContain('dcs-dev.thfree.space');
    expect(PROD_LINES).toContain(
      normalizeLine('return 301 https://dcsheets.space$request_uri;'),
    );
    expect(PROD_LINES).toContain('listen 443 ssl;');
    expect(PROD_LINES).toContain('http2 on;');
    expect(PROD_LINES).not.toContain('listen 443 ssl http2;');
  });

  it('proxy: HTTP/1.1 + Upgrade, перезапись XFF и X-Forwarded-Host, длинные таймауты', () => {
    for (const line of [
      'map $http_upgrade $connection_upgrade {',
      'proxy_pass http://127.0.0.1:3000;',
      'proxy_http_version 1.1;',
      'proxy_set_header Upgrade $http_upgrade;',
      'proxy_set_header Connection $connection_upgrade;',
      'proxy_set_header Host $host;',
      'proxy_set_header X-Real-IP $remote_addr;',
      'proxy_set_header X-Forwarded-For $remote_addr;',
      'proxy_set_header X-Forwarded-Host $host;',
      'proxy_set_header X-Forwarded-Proto $scheme;',
      'proxy_buffering off;',
      'proxy_connect_timeout 10s;',
      'proxy_send_timeout 3600s;',
      'proxy_read_timeout 3600s;',
    ]) {
      expect(PROD_LINES, line).toContain(normalizeLine(line));
    }
    // Только перезапись: append дал бы клиенту выбирать свой rate-limit bucket.
    expect(PROD_LINES.join('\n')).not.toContain('$proxy_add_x_forwarded_for');
    expect(
      PROD_LINES.filter(
        (line) => line === 'proxy_set_header X-Forwarded-For $remote_addr;',
      ),
    ).toHaveLength(2);
  });

  it('лимиты: edge limit_req на auth-мутациях, slow-client таймауты, body 21m', () => {
    for (const line of [
      'limit_req_zone $binary_remote_addr zone=dcs_auth:10m rate=20r/m;',
      'location ~ ^/api/auth(?:/(?:register|recover(?:/.*)?|pre-consent|exists))?$ {',
      'limit_req zone=dcs_auth burst=5 nodelay;',
      'limit_req_status 429;',
      'client_header_timeout 10s;',
      'client_body_timeout   20s;',
      'client_max_body_size  21m;',
    ]) {
      expect(PROD_LINES, line).toContain(normalizeLine(line));
    }
    // 21m > 20 MiB (EXPORT_BACKUP_IMPORT_MAX_BYTES): приложение успевает
    // ответить своим JSON 413 на превышение лимита импорта.
    expect(PROD).toContain('20 MiB');
  });

  it('не дублирует заголовки безопасности приложения (CSP и др.)', () => {
    for (const header of [
      'Content-Security-Policy',
      'X-Frame-Options',
      'X-Content-Type-Options',
      'Referrer-Policy',
      'Permissions-Policy',
    ]) {
      expect(PROD_LINES.join('\n')).not.toContain(`add_header ${header}`);
    }
    expect(PROD).toContain('next.config.ts');
  });
});

describe('deploy/nginx/dcs-dev.conf: стенд HTTP', () => {
  it('слушает 80, проксирует на 3001, без TLS/HSTS, свой auth-лимит dcs_dev_auth; только dev.dcsheets.space', () => {
    for (const line of [
      'map $http_upgrade $dcs_dev_connection_upgrade {',
      'limit_req_zone $binary_remote_addr zone=dcs_dev_auth:10m rate=20r/m;',
      'listen 80;',
      'server_name dev.dcsheets.space;',
      'location ~ ^/api/auth(?:/(?:register|recover(?:/.*)?|pre-consent|exists))?$ {',
      'limit_req zone=dcs_dev_auth burst=5 nodelay;',
      'limit_req_status 429;',
      'proxy_pass http://127.0.0.1:3001;',
      'proxy_http_version 1.1;',
      'proxy_set_header Upgrade $http_upgrade;',
      'proxy_set_header Connection $dcs_dev_connection_upgrade;',
      'proxy_set_header Host $host;',
      'proxy_set_header X-Real-IP $remote_addr;',
      'proxy_set_header X-Forwarded-For $remote_addr;',
      'proxy_set_header X-Forwarded-Host $host;',
      'proxy_set_header X-Forwarded-Proto $scheme;',
      'proxy_buffering off;',
      'client_header_timeout 10s;',
      'client_body_timeout   20s;',
      'client_max_body_size  21m;',
    ]) {
      expect(DEV_LINES, line).toContain(normalizeLine(line));
    }
    expect(DEV_LINES.join('\n')).not.toContain('listen 443');
    expect(DEV_LINES.join('\n')).not.toContain('ssl_certificate');
    expect(DEV_LINES.join('\n')).not.toContain('Strict-Transport-Security');
    expect(DEV_LINES.join('\n')).not.toContain('zone=dcs_auth:');
    expect(DEV_LINES.join('\n')).not.toContain('$proxy_add_x_forwarded_for');
    expect(DEV).not.toContain('dcs.thfree.space');
    expect(DEV).not.toContain('dcs-dev.thfree.space');
  });

  it('оба файла — LF, без CRLF, начинаются с комментария-шапки', () => {
    for (const [name, text] of [
      ['dcs.conf', PROD],
      ['dcs-dev.conf', DEV],
    ] as const) {
      expect(text, name).not.toContain('\r');
      expect(text.startsWith('#'), name).toBe(true);
    }
  });
});

describe('docs и deploy/nginx: ссылки и синхронность вставок', () => {
  it('docs ссылаются на версионируемые конфиги и не обещают внешний каталог', () => {
    expect(DEPLOYMENT).toContain('../deploy/nginx/dcs.conf');
    expect(DEPLOYMENT).toContain('../deploy/nginx/dcs-dev.conf');
    expect(DEPLOYMENT).toContain('nginx -t');
    expect(DEPLOYMENT).not.toContain('reference configs live outside');
    expect(GO_LIVE).toContain('../deploy/nginx/dcs.conf');
    expect(GO_LIVE).toContain('nginx -t');
  });

  it('каждая nginx-вставка docs/deployment.md есть в одном из конфигов', () => {
    const fences = [...DEPLOYMENT.matchAll(/```nginx\n([\s\S]*?)```/g)].map(
      (match) => match[1],
    );
    expect(fences.length).toBeGreaterThanOrEqual(3);
    const configLines = new Set([...PROD_LINES, ...DEV_LINES]);
    const missing: string[] = [];
    for (const fence of fences) {
      for (const line of directiveLines(fence)) {
        if (!configLines.has(line)) missing.push(line);
      }
    }
    expect(missing, 'вставки в docs разошлись с deploy/nginx/*.conf').toEqual(
      [],
    );
  });

  it('документация описывает canonical-домены, HTTP→HTTPS, HSTS, лимиты и XFF', () => {
    for (const token of [
      'dcsheets.space',
      'dev.dcsheets.space',
      'canonical',
      'return 301',
      'Strict-Transport-Security',
      'limit_req',
      'limit_req_status 429',
      'client_max_body_size 21m',
      'X-Forwarded-For $remote_addr',
      'X-Forwarded-Host',
      'dcs_dev_connection_upgrade',
      'dcs_dev_auth',
      'http2 on;',
      'nginx 1.25.1+',
    ]) {
      expect(DEPLOYMENT.replace(/[ \t]+/g, ' '), token).toContain(token);
    }
    expect(DEPLOYMENT).not.toContain('dcs.thfree.space');
    expect(DEPLOYMENT).not.toContain('dcs-dev.thfree.space');
  });

  it('документация описывает SSE, буферизацию и fallback', () => {
    for (const token of [
      'Server-sent events (SSE)',
      '/api/display/<token>/events',
      'proxy_buffering off',
      'heartbeat',
      'fallback',
      'DCS_LAN=1',
      'curl -N',
    ]) {
      expect(DEPLOYMENT.replace(/[ \t]+/g, ' '), token).toContain(token);
    }
  });
});
