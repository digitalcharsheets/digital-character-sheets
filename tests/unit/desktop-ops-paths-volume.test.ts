import { describe, expect, it } from 'vitest';

import { defaultInspectTargetVolume } from '../../scripts/desktop-ops.mjs';

/**
 * ─── LANDMARK: DESKTOP OPS VOLUME CHECK ────────────────────────────────────
 * Тип тома цели переноса: на Windows — `System.IO.DriveInfo` через PowerShell
 * (фиксированный диск допустим, сетевой/съёмный/UNC/неизвестный — отказ), на
 * остальных платформах проверки нет. Запуск PowerShell инжектируется.
 */

describe('desktop-ops: тип тома цели', () => {
  it('не-Windows — локальный фиксированный диск; Windows — DriveInfo через PowerShell', () => {
    expect(defaultInspectTargetVolume('/var/lib/dcs/data')).toMatchObject({
      ok: true,
      kind: 'fixed',
    });

    const calls: string[][] = [];
    const fixed = defaultInspectTargetVolume('D:\\DCS\\data', {
      platform: 'win32',
      spawn: (command: string, args: string[]) => {
        calls.push([command, ...args]);
        return {
          status: 0,
          stdout: '{"driveType":"Fixed","name":"D:\\\\","format":"NTFS"}',
          stderr: '',
        };
      },
    });
    expect(fixed).toMatchObject({ ok: true, kind: 'fixed', root: 'D:\\' });
    expect(calls[0][0]).toBe('powershell.exe');
    expect(calls[0].join(' ')).toContain("DriveInfo]::new('D:\\')");

    const network = defaultInspectTargetVolume('Z:\\DCS\\data', {
      platform: 'win32',
      spawn: () => ({
        status: 0,
        stdout: '{"driveType":"Network","name":"Z:\\\\"}',
        stderr: '',
      }),
    });
    expect(network).toMatchObject({ ok: false, kind: 'network' });

    const removable = defaultInspectTargetVolume('E:\\DCS\\data', {
      platform: 'win32',
      spawn: () => ({
        status: 0,
        stdout: '{"driveType":"Removable","name":"E:\\\\"}',
        stderr: '',
      }),
    });
    expect(removable).toMatchObject({ ok: false, kind: 'removable' });

    const unc = defaultInspectTargetVolume('\\\\server\\share\\data', {
      platform: 'win32',
      spawn: () => {
        throw new Error('PowerShell не должен запускаться для UNC');
      },
    });
    expect(unc).toMatchObject({ ok: false, kind: 'unc' });

    const failed = defaultInspectTargetVolume('D:\\DCS\\data', {
      platform: 'win32',
      spawn: () => ({ status: 1, stdout: '', stderr: 'Access denied' }),
    });
    expect(failed).toMatchObject({ ok: false, kind: 'unknown' });

    const garbage = defaultInspectTargetVolume('D:\\DCS\\data', {
      platform: 'win32',
      spawn: () => ({ status: 0, stdout: 'не json', stderr: '' }),
    });
    expect(garbage).toMatchObject({ ok: false, kind: 'unknown' });
  });
});
