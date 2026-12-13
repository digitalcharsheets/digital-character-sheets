import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: SECOND FACTOR CARD STATIC CHECKS ────────────────────────────
 * Компонентных библиотек в проекте нет, поэтому проверяем то, что видно в
 * исходнике и что нельзя поймать визуальным снимком:
 *
 *   • своей `<form>` у карточки нет — страница уже держит карточки вне формы
 *     профиля, и вложенная форма ломала бы submit (так же проверяется EmailCard);
 *   • код и пароль не уходят в localStorage: состояние живёт в памяти вкладки;
 *   • статус объявляется вежливо (`aria-live`), чтобы скринридер сказал
 *     «включено», а не молчал.
 */

const CARD = fs.readFileSync(
  path.join(process.cwd(), 'src/components/settings/totp-card.tsx'),
  'utf8',
);

describe('карточка способов подтверждения', () => {
  it('не содержит собственного form', () => {
    expect(CARD).not.toMatch(/<form\b/);
  });

  it('не сохраняет пароль или код в localStorage', () => {
    // Упоминание в комментарии допустимо, вызов — нет.
    expect(CARD).not.toMatch(/localStorage\.(get|set|remove)Item/);
  });

  it('объявляет результат включения через aria-live', () => {
    expect(CARD).toMatch(/aria-live/);
  });

  it('показывает причину «почта недоступна», а не прячет переключатель молча', () => {
    expect(CARD).toContain('settings.secondFactorMailOff');
  });

  it('предупреждает, когда почта — единственный второй фактор', () => {
    expect(CARD).toContain('settings.secondFactorEmailOnlyWarning');
  });

  it('зовёт одну ручку включения и выключения кода на почту', () => {
    expect(CARD).toContain("'/api/auth/email-otp'");
    expect(CARD).toMatch(/method: emailOtpEnabled \? 'DELETE' : 'POST'/);
  });
});

describe('страница входа: вторая ступень', () => {
  /*
    Вторая ступень вынесена из маршрута: запросы к challenge-ручкам живут в
    хуке, разметка кода — в секции. Читаем оба файла вместе, как раньше читали
    страницу, чтобы проверки не привязывались к расположению кода.
  */
  const PAGE = [
    'src/components/identity/login/use-login-page.ts',
    'src/components/identity/login/two-factor-step.tsx',
  ]
    .map((file) => fs.readFileSync(path.join(process.cwd(), file), 'utf8'))
    .join('\n');

  it('зовёт challenge-ручки, а не шлёт код вместе с паролем', () => {
    expect(PAGE).toContain("'/api/auth/2fa/request'");
    expect(PAGE).toContain("'/api/auth/2fa/verify'");
    // Старое поле inline-кода убрано: пароль и код разведены по ступеням.
    expect(PAGE).not.toContain('auth-totp');
  });

  it('не пишет код в localStorage и не логирует его', () => {
    expect(PAGE).not.toMatch(/localStorage/);
    expect(PAGE).not.toMatch(/console\.(log|info|warn|error)\([^)]*Code/);
  });

  it('фокусирует поле кода и просит цифровую клавиатуру', () => {
    expect(PAGE).toMatch(/autoFocus/);
    expect(PAGE).toMatch(/inputMode="numeric"/);
  });

  it('объявляет отправку кода через aria-live', () => {
    expect(PAGE).toMatch(/aria-live="polite"/);
  });
});
