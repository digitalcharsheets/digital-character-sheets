import { describe, expect, it } from 'vitest';

import {
  between,
  installerFunction,
  installerLines,
  installerSection,
  INSTALLER_TEMPLATE as template,
} from '@tests/support/l2-installer';

/**
 * ─── LANDMARK: L2 INSTALLER UPDATE TESTS ───────────────────────────────────
 * Этап 6 WINTRAY: обновление поверх запущенного приложения. До изменения
 * файлов helper из `$PLUGINSDIR` вызывает
 * `--shutdown --report-running --app-dir $INSTDIR` (коды 0/4/2/1); 2 и 1
 * прерывают установку до удаления файлов. В папке по умолчанию payload
 * распаковывается в `app.staging`, старый app уходит в `app.old`, portable
 * `data/` переносится, обязательные файлы проверяются, при сбое старый app и
 * данные возвращаются. В кастомной папке — манифестная логика. Выборы
 * «Рабочий стол»/«Автозапуск» берутся из фактических ярлыков; работавший
 * сервер возвращается в фоне (`--background`), свежая `/S` установка ничего не
 * запускает.
 */

const main = installerSection(template, 'Section "$(SecApp)" SecApp');
const init = installerFunction(template, '.onInit');
const runApp = installerFunction(template, 'RunApp');

const defaultBranch = between(main, 'dcs_default_dir:', 'dcs_custom_dir:');
const customBranch = between(main, 'dcs_custom_dir:', 'dcs_entries:');
const entries = main.slice(main.indexOf('dcs_entries:'));

describe('L2 installer: остановка запущенного приложения до изменения файлов', () => {
  it('helper извлекается в $PLUGINSDIR и вызывается с --shutdown --report-running', () => {
    const extractAt = main.indexOf(
      'File /oname=$PLUGINSDIR\\${TRAY_EXE} "${TRAY_HELPER}"',
    );
    const shutdownAt = main.indexOf(
      `ExecWait '"$PLUGINSDIR\\\${TRAY_EXE}" --shutdown --report-running --app-dir "$INSTDIR" --lang $DCS_LANG' $R0`,
    );
    expect(extractAt).toBeGreaterThan(0);
    expect(shutdownAt).toBeGreaterThan(extractAt);
    // Старый установленный helper не используется: у старой версии может не
    // быть --report-running и даже самого dcs-tray.exe.
    expect(main).not.toMatch(
      /"\$INSTDIR\\\$\{TRAY_EXE\}" --shutdown --report-running/,
    );
    expect(template).toContain('!define TRAY_HELPER "{{TRAY_HELPER}}"');
    // Остановка идёт до распаковки staging и до любых rename/delete app.
    const unpackAt = main.indexOf('SetOutPath "$DCS_STAGING"');
    expect(shutdownAt).toBeLessThan(unpackAt);
    expect(shutdownAt).toBeLessThan(
      main.indexOf('Rename "$INSTDIR" "$DCS_OLD"'),
    );
    expect(shutdownAt).toBeLessThan(
      main.indexOf('!insertmacro DCS_REMOVE_MANIFESTED'),
    );
    expect(main).not.toMatch(/taskkill|TerminateProcess|Stop-Process/i);
  });

  it('коды 0/4/2/1: 4 — вернуть приложение, 2 и ошибка — сообщение и Abort до файлов', () => {
    const shutdownBlock = between(
      main,
      'ExecWait \'"$PLUGINSDIR',
      'dcs_after_shutdown:',
    );
    expect(shutdownBlock).toContain('${If} $R0 == 4');
    expect(shutdownBlock).toContain('StrCpy $DCS_WAS_RUNNING 1');
    expect(shutdownBlock).toContain('${ElseIf} $R0 == 2');
    expect(shutdownBlock).toContain('$(StrShutdownOldConsole)');
    expect(shutdownBlock).toContain('$(StrShutdownFailed)');
    expect(shutdownBlock).toContain('Abort');
    // В ветках 2/1 нет ни удаления, ни распаковки, ни переименований.
    expect(shutdownBlock).not.toContain('Rename');
    expect(shutdownBlock).not.toContain('Delete');
    expect(shutdownBlock).not.toContain('File /r');
    expect(main).toContain('StrCpy $DCS_WAS_RUNNING 0');
    // Понятное сообщение про старую консольную версию, без тихого убийства.
    expect(template).toMatch(
      /StrShutdownOldConsole 1033 "[^"]*old console version[^"]*Close its console window/,
    );
    expect(template).toMatch(
      /StrShutdownOldConsole 1049 "[^"]*Старая консольная версия[^"]*Закройте её консольное окно/,
    );
  });

  it('при запущенном трее после замены сервер возвращается в фоне (--background)', () => {
    const restoreAt = entries.indexOf('${If} $DCS_WAS_RUNNING == 1');
    expect(restoreAt).toBeGreaterThan(0);
    expect(entries.slice(restoreAt)).toContain(
      `Exec '"$INSTDIR\\\${TRAY_EXE}" --background'`,
    );
    // Свежая установка и /S ничего не запускают: запуск только по коду 4.
    expect(main).toMatch(/\$\{If\} \$DCS_WAS_RUNNING == 1/);
    expect(main.match(/StrCpy \$DCS_WAS_RUNNING \d/g)).toEqual([
      'StrCpy $DCS_WAS_RUNNING 0',
      'StrCpy $DCS_WAS_RUNNING 1',
    ]);
    // Финишная галочка Run — обычный режим (браузер), без --background.
    expect(runApp).toContain(`Exec '"$INSTDIR\\\${TRAY_EXE}"'`);
    expect(runApp).not.toContain('--background');
    // Возврат приложения — часть основной секции, а не позднего callback,
    // который можно пропустить закрытием окна.
    expect(template).not.toContain('.onInstSuccess');
  });
});

describe('L2 installer: staging, data/ и откат в папке по умолчанию', () => {
  it('распаковка в app.staging, rename app → app.old, staging → app, затем data', () => {
    expect(main).toContain('StrCpy $DCS_OLD "$INSTDIR.old"');
    expect(main).toContain('StrCpy $DCS_STAGING "$INSTDIR.staging"');
    const stageUnpackAt = defaultBranch.indexOf('SetOutPath "$DCS_STAGING"');
    const uninstallerAt = defaultBranch.indexOf(
      'WriteUninstaller "$DCS_STAGING\\uninstall.exe"',
    );
    const checkStagingAt = defaultBranch.indexOf(
      '!insertmacro DCS_CHECK_REQUIRED $DCS_STAGING $R5',
    );
    const renameOldAt = defaultBranch.indexOf(
      'Rename "$INSTDIR" "$DCS_OLD"',
      0,
    );
    const renameNewAt = defaultBranch.indexOf(
      'Rename "$DCS_STAGING" "$INSTDIR"',
    );
    const checkInstalledAt = defaultBranch.indexOf(
      '!insertmacro DCS_CHECK_REQUIRED $INSTDIR $R5',
    );
    const dataMoveAt = defaultBranch.indexOf(
      'Rename "$DCS_OLD\\data" "$INSTDIR\\data"',
    );
    const removeOldAt = defaultBranch.indexOf(
      'RMDir /r "$DCS_OLD"',
      dataMoveAt,
    );
    expect(stageUnpackAt).toBeGreaterThan(0);
    expect(uninstallerAt).toBeGreaterThan(stageUnpackAt);
    expect(checkStagingAt).toBeGreaterThan(uninstallerAt);
    expect(checkStagingAt).toBeLessThan(renameOldAt);
    expect(renameOldAt).toBeLessThan(renameNewAt);
    expect(renameNewAt).toBeLessThan(checkInstalledAt);
    expect(checkInstalledAt).toBeLessThan(dataMoveAt);
    expect(dataMoveAt).toBeLessThan(removeOldAt);
    // Проверка payload случается до переноса/удаления старого app.
    expect(defaultBranch).toContain(
      'IfFileExists "$DCS_OLD\\data\\*.*" 0 dcs_default_swapped',
    );
    // app.old удаляется best-effort: запертый leftover не валит установку.
    expect(defaultBranch).toContain('Best effort');
    expect(defaultBranch).toContain('StrStagingInvalid');
    expect(defaultBranch).toContain(
      '!insertmacro DCS_CHECK_REQUIRED $DCS_STAGING $R5',
    );
  });

  it('обязательные файлы: трей, launcher, desktop-модули (включая uninstall), start.js, runtime, server, package, manifest, uninstall', () => {
    const required = between(
      template,
      '!macro DCS_CHECK_REQUIRED',
      '!macroend',
      template.indexOf('!macro DCS_REQUIRE_FILE'),
    );
    for (const file of [
      '"${TRAY_EXE}"',
      '"launcher.mjs"',
      '"desktop-agent.mjs"',
      '"desktop-ops.mjs"',
      '"desktop-protocol.mjs"',
      '"desktop-settings.mjs"',
      '"desktop-uninstall.mjs"',
      '"start.js"',
      '"server.js"',
      '"package.json"',
      '"start.cmd"',
      '"runtime\\node.exe"',
      '"lan-access.cmd"',
      '"${MANIFEST_NAME}"',
      '"uninstall.exe"',
    ]) {
      expect(required, file).toContain(file);
    }
    // Проверка выполняется и для staging, и для установленной папки.
    expect(main.match(/DCS_CHECK_REQUIRED \$DCS_STAGING \$R5/g)?.length).toBe(
      2,
    );
    expect(defaultBranch).toContain('DCS_CHECK_REQUIRED $INSTDIR $R5');
    expect(customBranch).toContain('DCS_CHECK_REQUIRED $INSTDIR $R5');
  });

  it('сбой rename старого app: staging убирается, app не тронут, сообщение и Abort', () => {
    const failed = between(
      defaultBranch,
      'dcs_default_rename_old_failed:',
      'dcs_default_rename_new_failed:',
    );
    expect(failed).toContain('RMDir /r "$DCS_STAGING"');
    expect(failed).toContain('Goto dcs_fail_untouched');
    const untouched = between(
      defaultBranch,
      'dcs_fail_untouched:',
      'dcs_fail_rolled_back:',
    );
    expect(untouched).toContain('$(StrSwapFailed)');
    expect(untouched).toContain('Abort');
    // В обработчике сбоя нет переноса data/: она остаётся в старом app.
    expect(failed).not.toContain('\\data');
    expect(failed).not.toContain('Rename "$DCS_OLD"');
  });

  it('сбой после swap/переноса data: новый app убирается, app.old возвращается с данными', () => {
    const rollback = between(
      defaultBranch,
      'dcs_default_rollback:',
      'dcs_fail_rolled_back:',
    );
    expect(rollback).toContain('Rename "$INSTDIR" "$DCS_STAGING"');
    expect(rollback).toContain('dcs_restore_old_only');
    expect(rollback).toContain('Rename "$DCS_OLD" "$INSTDIR"');
    expect(rollback).toContain('RMDir /r "$DCS_STAGING"');
    expect(rollback).toContain('Goto dcs_fail_rolled_back');
    expect(rollback).toContain('IfErrors dcs_fail_keep_old');
    expect(rollback).toContain('Goto dcs_fail_no_old');
    // Сообщения об откате и о сохранённом app.old + Abort.
    const failMessages = defaultBranch.slice(
      defaultBranch.indexOf('dcs_fail_untouched:'),
    );
    expect(failMessages).toContain('$(StrUpdateRolledBack)');
    expect(failMessages).toContain('$(StrUpdateKeepOld)');
    expect(failMessages).toContain('$DCS_OLD');
    expect(failMessages).toContain('$(StrInstallFailed)');
    expect(failMessages).toContain('Abort');
    // data/ переносится в успешной ветке после проверки файлов и не в откате.
    expect(rollback).not.toContain('Rename "$DCS_OLD\\data"');
  });

  it('прерванное обновление восстанавливается: app.old с данными важнее нового app', () => {
    const recovery = between(
      defaultBranch,
      'dcs_default_dir:',
      'dcs_default_no_recovery:',
    );
    expect(recovery).toContain('IfFileExists "$DCS_OLD\\launcher.mjs"');
    expect(recovery).toContain('dcs_default_restore');
    expect(recovery).toContain('IfFileExists "$DCS_OLD\\data\\*.*"');
    expect(recovery).toContain('IfFileExists "$INSTDIR\\data\\*.*"');
    expect(recovery).toContain('dcs_default_stale_old');
    expect(recovery).toContain('Rename "$DCS_OLD" "$INSTDIR"');
    expect(recovery).toContain('$(StrUpdateKeepOld)');
    // Запертые staging/old не дают начать замену: сообщение и Abort.
    expect(defaultBranch).toContain('dcs_default_busy:');
    expect(defaultBranch).toContain('$(StrStagingBusy)');
  });
});

describe('L2 installer: кастомная папка — манифестная логика', () => {
  it('staging внутри папки, старый манифест откладывается, чужие файлы и data/ не трогаются', () => {
    expect(customBranch).toContain(
      'StrCpy $DCS_STAGING "$INSTDIR\\.dcs-staging"',
    );
    expect(customBranch).toContain('SetOutPath "$DCS_STAGING"');
    expect(customBranch).toContain(
      'Rename "$INSTDIR\\${MANIFEST_NAME}" "$DCS_STAGING\\old-manifest.txt"',
    );
    expect(customBranch).toContain(
      '!insertmacro DCS_REMOVE_MANIFESTED "$DCS_STAGING\\old-manifest.txt"',
    );
    expect(customBranch).toContain(
      '!insertmacro DCS_MOVE_MANIFESTED "$DCS_STAGING\\${MANIFEST_NAME}" $DCS_STAGING $INSTDIR $R5',
    );
    expect(customBranch).toContain('StrCustomManifestBusy');
    // data/ и чужие файлы в кастомной ветке не удаляются и не переименовываются.
    expect(customBranch).not.toMatch(/RMDir \/r "\$INSTDIR\\data"/);
    expect(customBranch).not.toMatch(/Rename "\$INSTDIR\\data"/);
    expect(customBranch).not.toMatch(/Delete "\$INSTDIR\\data/);
    // Манифест и uninstall.exe переносятся отдельно и скрываются.
    expect(customBranch).toContain(
      'Rename "$DCS_STAGING\\${MANIFEST_NAME}" "$INSTDIR\\${MANIFEST_NAME}"',
    );
    expect(customBranch).toContain(
      'SetFileAttributes "$INSTDIR\\${MANIFEST_NAME}" HIDDEN',
    );
    expect(customBranch).toContain(
      'Rename "$DCS_STAGING\\uninstall.exe" "$INSTDIR\\uninstall.exe"',
    );
  });

  it('сбой в кастомной папке возвращает старый манифест и сообщает, что файлы могли остаться', () => {
    const failed = between(
      customBranch,
      'dcs_custom_move_failed:',
      'dcs_custom_manifest_busy:',
    );
    expect(failed).toContain('Delete "$INSTDIR\\${MANIFEST_NAME}"');
    expect(failed).toContain(
      'Rename "$DCS_STAGING\\old-manifest.txt" "$INSTDIR\\${MANIFEST_NAME}"',
    );
    expect(failed).toContain('RMDir /r "$DCS_STAGING"');
    expect(failed).toContain('$(StrCustomFailed)');
    expect(failed).toContain('Abort');
    // Манифестный перенос двигает только перечисленные файлы: чужие не в списке.
    const move = between(
      template,
      '!macro DCS_MOVE_MANIFESTED',
      '!macroend',
      template.indexOf('!macro DCS_REMOVE_MANIFESTED'),
    );
    expect(move).toContain('${If} $R7 == "D|"');
    expect(move).toContain('${If} $R7 == "F|"');
    expect(move).toContain('Rename "${SRC_DIR}\\$R6" "${DST_DIR}\\$R6"');
    expect(move).toContain('StrCpy ${OUTVAR} "$R6"');
  });
});

describe('L2 installer: выборы при обновлении, /S и сообщения', () => {
  it('обновление берёт «Рабочий стол»/«Автозапуск» из фактических ярлыков', () => {
    expect(init).toContain('ReadRegStr $R1 HKCU "${APP_KEY}" "InstallDir"');
    expect(init).toContain('IfFileExists "$INSTDIR\\${MANIFEST_NAME}" 0 +2');
    expect(init).toContain(
      'IfFileExists "$DESKTOP\\${APP_NAME}.lnk" 0 dcs_init_desktop_off',
    );
    expect(init).toContain('!insertmacro SelectSection ${SEC_DESKTOP}');
    expect(init).toContain('!insertmacro UnselectSection ${SEC_DESKTOP}');
    expect(init).toContain(
      'IfFileExists "$SMSTARTUP\\${APP_NAME}.lnk" 0 dcs_init_autostart_off',
    );
    expect(init).toContain('!insertmacro SelectSection ${SEC_AUTOSTART}');
    expect(init).toContain('!insertmacro UnselectSection ${SEC_AUTOSTART}');
    // Всё это только для обновления: чистая установка сохраняет дефолты
    // (рабочий стол вкл, автозапуск выкл), включая /S.
    expect(init).toContain('${If} $R0 == 1');
    const updateBranch = init.slice(init.indexOf('${If} $R0 == 1'));
    expect(updateBranch.indexOf('SelectSection ${SEC_DESKTOP}')).toBeLessThan(
      updateBranch.indexOf('UnselectSection ${SEC_DESKTOP}'),
    );
    expect(template).toContain('Section "$(SecDesktop)" SecDesktop');
    expect(template).toContain('Section /o "$(SecAutoStart)" SecAutoStart');
    // Установщик не удаляет существующий desktop.json, data/ и backups/:
    // desktop.json удаляет только деинсталлятор после успешного удаления app.
    // На чистой установке setup создаёт минимальный desktop.json (seeding
    // языка) через tmp+rename и только когда файла ещё нет.
    const installerOnly = template.slice(
      0,
      template.indexOf('Section "Uninstall"'),
    );
    expect(installerOnly).not.toMatch(
      /(?:Delete|RMDir)[^\n]*desktop\.json(?![.\w-])/,
    );
    expect(installerOnly).not.toMatch(/WriteRegStr[^\n]*desktop\.json/);
    for (const line of installerLines(installerOnly, 'Rename')) {
      if (line.includes('desktop.json')) {
        expect(line, line).toContain(
          'desktop.json.dcs-setup.tmp" "$LOCALAPPDATA\\DigitalCharsheets\\desktop.json"',
        );
      }
    }
    // data-move.json удаляется деинсталлятором; каталоги data/ не трогаются.
    expect(template).not.toMatch(
      /(?:Delete|RMDir|Rename)[^\n]*DigitalCharsheets\\data(?=[\\"])/,
    );
  });

  it('/S: все MessageBox с /SD IDOK, страницы пропускаются, браузер не открывается', () => {
    const boxes = installerLines(template, 'MessageBox');
    expect(boxes.length).toBeGreaterThanOrEqual(12);
    for (const line of boxes) {
      expect(line.trimEnd(), line).toMatch(/\/SD IDOK$/);
    }
    expect(template).not.toContain('MB_YESNO');
    expect(template).not.toContain('ExecShell "open"');
    expect(template).not.toContain('start.cmd" ""');
  });
});
