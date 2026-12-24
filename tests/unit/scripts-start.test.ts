import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { resolveNextStartArgs } from '../../scripts/lib/start-args.mjs';

/**
 * ─── LANDMARK: START ARGS ──────────────────────────────────────────────────
 * `next start` не читает HOSTNAME: без `-H` он слушает 0.0.0.0 независимо от
 * env. Чистая resolveNextStartArgs решает, когда добавить `-H`: явный флаг
 * пользователя не перетираем, контейнерный HOSTNAME-id не bind-адрес, а LAN
 * без HOSTNAME должен слушать 0.0.0.0.
 *
 * Связка start.mjs/release.mjs проверяется по исходникам: release без
 * собранного standalone не запустить, а забытый `--require` или `level:`
 * ломает LAN/логи уже в архиве.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');

describe('resolveNextStartArgs: хост для next start', () => {
  it('явный -H/--hostname не перетирается даже в LAN', () => {
    const env = { DCS_LAN: '1', HOSTNAME: '127.0.0.1' };
    expect(resolveNextStartArgs(['-H', '10.0.0.5'], env)).toEqual([
      '-H',
      '10.0.0.5',
    ]);
    expect(resolveNextStartArgs(['--hostname', '10.0.0.6'], env)).toEqual([
      '--hostname',
      '10.0.0.6',
    ]);
    expect(resolveNextStartArgs(['--hostname=10.0.0.7'], env)).toEqual([
      '--hostname=10.0.0.7',
    ]);
    expect(resolveNextStartArgs(['-H=10.0.0.8'], env)).toEqual(['-H=10.0.0.8']);
    expect(resolveNextStartArgs(['-H10.0.0.9'], env)).toEqual(['-H10.0.0.9']);
  });

  it('DCS_LAN=1 без HOSTNAME слушает 0.0.0.0', () => {
    expect(resolveNextStartArgs(['-p', '3000'], { DCS_LAN: '1' })).toEqual([
      '-p',
      '3000',
      '-H',
      '0.0.0.0',
    ]);
  });

  it('DCS_LAN=1 использует HOSTNAME, если это IP или localhost', () => {
    for (const hostname of ['127.0.0.1', '192.168.1.20', 'localhost', '::1']) {
      expect(
        resolveNextStartArgs([], { DCS_LAN: '1', HOSTNAME: hostname }),
        hostname,
      ).toEqual(['-H', hostname]);
    }
  });

  it('DCS_LAN=1 не биндится на контейнерный HOSTNAME-id', () => {
    expect(
      resolveNextStartArgs([], { DCS_LAN: '1', HOSTNAME: 'a1b2c3d4e5f6' }),
    ).toEqual(['-H', '0.0.0.0']);
    expect(resolveNextStartArgs([], { DCS_LAN: '1', HOSTNAME: '' })).toEqual([
      '-H',
      '0.0.0.0',
    ]);
  });

  it('без DCS_LAN HOSTNAME-IP задаёт bind, контейнерный id игнорируется', () => {
    expect(resolveNextStartArgs([], { HOSTNAME: '127.0.0.1' })).toEqual([
      '-H',
      '127.0.0.1',
    ]);
    expect(resolveNextStartArgs([], { HOSTNAME: ' localhost ' })).toEqual([
      '-H',
      'localhost',
    ]);
    // Иначе остаётся дефолт next start (0.0.0.0), и контейнер не ломается.
    expect(
      resolveNextStartArgs(['-p', '3000'], { HOSTNAME: 'container-id' }),
    ).toEqual(['-p', '3000']);
    expect(resolveNextStartArgs(['-p', '3000'], {})).toEqual(['-p', '3000']);
    expect(
      resolveNextStartArgs([], { DCS_LAN: '0', HOSTNAME: '127.0.0.1' }),
    ).toEqual(['-H', '127.0.0.1']);
  });

  it('сохраняет -p и прочие аргументы, не мутирует вход', () => {
    const args = ['-p', '3100'];
    const result = resolveNextStartArgs(args, {
      DCS_LAN: '1',
      HOSTNAME: '127.0.0.1',
    });

    expect(result).toEqual(['-p', '3100', '-H', '127.0.0.1']);
    expect(args).toEqual(['-p', '3100']);
    expect(result).not.toBe(args);
  });
});

describe('scripts/start.mjs: preload и аргументы next start', () => {
  const source = fs.readFileSync(
    path.join(ROOT, 'scripts', 'start.mjs'),
    'utf8',
  );

  it('подключает graceful-shim, затем lan-edge-shim через --require', () => {
    const graceful = source.indexOf("'graceful-shim.cjs'");
    const lan = source.indexOf("'lan-edge-shim.cjs'");
    expect(graceful).toBeGreaterThan(-1);
    expect(lan).toBeGreaterThan(-1);
    expect(graceful).toBeLessThan(lan);
    expect(source.match(/['"]--require['"]/g) ?? []).toHaveLength(2);
  });

  it('передаёт в next start аргументы из resolveNextStartArgs', () => {
    expect(source).toContain("from './lib/start-args.mjs'");
    expect(source).toContain(
      'resolveNextStartArgs(process.argv.slice(2), process.env)',
    );
    expect(source).toContain("'start'");
    expect(source).toContain('...nextArgs');
  });

  it('запускает data-upgrade --auto до next start и уважает DCS_AUTO_UPGRADE=0', () => {
    const upgrade = source.indexOf("'data-upgrade.mjs'");
    const nextSpawn = source.indexOf('const child = spawn(');
    expect(upgrade).toBeGreaterThan(-1);
    expect(upgrade).toBeLessThan(nextSpawn);
    expect(source).toContain("'--auto'");
    expect(source).toContain('DCS_AUTO_UPGRADE');
    expect(source).toContain('data-upgrade --auto завершился с кодом');
  });

  it('передаёт shutdown в next start по IPC и не оставляет его сиротой', () => {
    expect(source).toMatch(/stdio: \['inherit', 'inherit', 'inherit', 'ipc'\]/);
    expect(source).toContain("process.on('message'");
    expect(source).toContain("process.on('disconnect'");
    expect(source).toContain("child.send({ type: 'shutdown' })");
    expect(source).toContain("child.kill('SIGTERM')");
  });
});

describe('scripts/graceful-shim.cjs: остановка по IPC и сигналам', () => {
  const source = fs.readFileSync(
    path.join(ROOT, 'scripts', 'graceful-shim.cjs'),
    'utf8',
  );

  it('слушает команду shutdown и обрыв канала, сохраняя SIGTERM/SIGINT', () => {
    expect(source).toContain("process.on('message'");
    expect(source).toContain("message.type === 'shutdown'");
    expect(source).toContain("shutdown('ipc')");
    expect(source).toContain("process.on('disconnect'");
    expect(source).toContain("shutdown('ipc-disconnect')");
    expect(source).toContain("process.on('SIGTERM'");
    expect(source).toContain("process.on('SIGINT'");
    expect(source).toContain("event: 'shutdown.start'");
    expect(source).toContain("event: 'shutdown.done'");
  });
});

describe('scripts/release.mjs: LAN-шим и start.js архива', () => {
  const source = fs.readFileSync(
    path.join(ROOT, 'scripts', 'release.mjs'),
    'utf8',
  );

  it('копирует lan-edge-shim.cjs в корень stage рядом с start.js', () => {
    expect(source).toContain("join(root, 'scripts', 'lan-edge-shim.cjs')");
    expect(source).toContain("join(stageDir, 'lan-edge-shim.cjs')");
  });

  it('генерируемый start.js подключает shim до server.js', () => {
    const shimRequire = source.indexOf("require('./lan-edge-shim.cjs')");
    const serverRequire = source.indexOf("require('./server.js')");
    expect(shimRequire).toBeGreaterThan(-1);
    expect(serverRequire).toBeGreaterThan(shimRequire);
  });

  it('логи start.js пишут severity вместо level', () => {
    expect(source).not.toMatch(/\blevel:/);
    expect(source.match(/\bseverity: '/g)?.length ?? 0).toBeGreaterThanOrEqual(
      4,
    );
  });

  it('генерируемый start.js вызывает ops/data-upgrade.mjs --auto до server', () => {
    const upgrade = source.indexOf("'ops', 'data-upgrade.mjs'");
    const serverRequire = source.indexOf("require('./server.js')");
    expect(upgrade).toBeGreaterThan(-1);
    expect(upgrade).toBeLessThan(serverRequire);
    expect(source).toContain("'--auto'");
    expect(source).toContain("event: 'start.data_upgrade'");
    expect(source).toContain('DCS_AUTO_UPGRADE');
  });

  it('shim не входит в forbidden-список', () => {
    const forbidden = source.match(/const forbidden = \[([\s\S]*?)\];/);
    expect(forbidden).not.toBeNull();
    expect(forbidden?.[1]).not.toContain('lan-edge-shim');
    expect(forbidden?.[1]).toContain("'scripts'");
  });
});
