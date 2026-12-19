import { describe, expect, it } from 'vitest';

import { jobBlock, readRepoFile as read } from '@tests/support/ci-workflow';

/**
 * ─── LANDMARK: PORTABLE KIT MACOS RETRY TESTS ──────────────────────────────
 * Повторный macOS smoke и alert в `portable.yml`: macos-15-раннеры иногда
 * отменяют job после 15+ минут очереди, поэтому после failure/cancelled
 * основного smoke запускается один retry-job с отдельным алертом.
 */

const portable = read('.github/workflows/portable.yml');
const testing = read('docs/testing.md');

describe('portable.yml: macOS smoke retry и alert', () => {
  const retry = jobBlock(portable, 'smoke-mac-retry');

  it('запускается после failure/cancelled основного smoke на macos-15', () => {
    expect(retry).toContain('needs: [build, smoke]');
    expect(retry).toContain('always()');
    expect(retry).toContain("needs.build.result == 'success'");
    expect(retry).toMatch(
      /needs\.smoke\.result == 'failure' \|\| needs\.smoke\.result == 'cancelled'/,
    );
    expect(retry).toContain('runs-on: macos-15');
    expect(retry).toMatch(/timeout-minutes: \d+/);
  });

  it('повторяет ровно mac-arm64 smoke из portable-kits через runtime комплекта', () => {
    expect(retry).toContain('actions/checkout@');
    expect(retry).toContain('actions/download-artifact@');
    expect(retry).toContain('name: portable-kits');
    expect(retry).toContain('unzip -q');
    expect(retry).toContain('mac-arm64.zip');
    expect(retry).toContain('scripts/kit-smoke.mjs');
    expect(retry).toContain('--app-dir');
    expect(retry).toContain('--node');
    expect(retry).not.toMatch(/\bnpm\b/);
  });

  it('алертит при провале retry и фиксирует успешное восстановление', () => {
    expect(retry).toContain('Alert on failed retry');
    expect(retry).toContain('::error::macOS smoke');
    expect(retry).toContain('GITHUB_STEP_SUMMARY');
    expect(retry).toContain('Report recovered run');
    expect(retry).toContain(
      '::warning::macOS smoke прошёл только со второй попытки',
    );
    expect(retry).toContain('kit-smoke-mac-arm64-retry');
    expect(retry).toContain('if: failure()');
  });

  it('docs/testing.md описывает retry и alert', () => {
    expect(testing).toContain('smoke-mac-retry');
    expect(testing).toContain('kit-smoke-mac-arm64-retry');
    expect(testing).toContain('macos-15');
  });
});
