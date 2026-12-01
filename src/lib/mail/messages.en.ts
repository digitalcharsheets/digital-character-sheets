/**
 * Серверные строки писем (EN). Не в клиентском i18n: шаблоны не должны
 * попадать в бандл браузера.
 */
export const en = {
  footer: 'This is a service message; no reply is needed.',
  common: {
    greeting: 'Hello!',
    fallbackLink: 'If the button does not work, open this link:',
  },
  verify: {
    subject: (publicName: string) => `Confirm your email for ${publicName}`,
    heading: 'Confirm your email',
    intro: (email: string, publicName: string) =>
      `Confirm ${email} to enable password recovery and security notices for your ${publicName} account.`,
    button: 'Confirm email',
    expiry: 'The link is valid for 24 hours and can be used once.',
    ignore: 'If you did not request this, ignore this message.',
  },
  reset: {
    subject: (publicName: string) => `Reset password in ${publicName}`,
    heading: 'Reset your password',
    intro:
      'A password reset was requested for your account. The link is valid for 30 minutes and can be used once.',
    button: 'Reset password',
    ignore:
      'If you did not request this, ignore this message: the password will not change.',
  },
  service: {
    heading: 'Service notice',
  },
  loginCode: {
    subject: (publicName: string) => `Sign-in code for ${publicName}`,
    heading: 'Your sign-in code',
    intro: (ttlMinutes: number) =>
      `Enter this code to finish signing in. It is valid for ${ttlMinutes} minutes and can be used once.`,
    ignore:
      'If you were not trying to sign in, do not share this code with anyone and change your password: someone knows it.',
  },
  security: {
    heading: 'Security notice',
    advice:
      'If you did not do this, change your password and contact the operator immediately.',
    events: {
      password_changed: {
        subject: (publicName: string) => `Password changed in ${publicName}`,
        intro: 'The account password was changed.',
      },
      login_changed: {
        subject: (publicName: string) => `Login changed in ${publicName}`,
        intro: 'The account login was changed.',
      },
      email_changed: {
        subject: (publicName: string) => `Email changed in ${publicName}`,
        intro: 'The mail contact for the account was changed.',
      },
      email_verified: {
        subject: (publicName: string) => `Email confirmed in ${publicName}`,
        intro: 'The email address of the account was confirmed.',
      },
      totp_enabled: {
        subject: (publicName: string) =>
          `Two-factor authentication enabled in ${publicName}`,
        intro: 'Two-factor authentication was enabled for the account.',
      },
      totp_disabled: {
        subject: (publicName: string) =>
          `Two-factor authentication disabled in ${publicName}`,
        intro: 'Two-factor authentication was disabled for the account.',
      },
      backup_codes: {
        subject: (publicName: string) =>
          `Backup codes renewed in ${publicName}`,
        intro: 'New backup codes were generated; the old codes no longer work.',
      },
      recovery_used: {
        subject: (publicName: string) => `Access recovered in ${publicName}`,
        intro:
          'The account was recovered and its password was changed. All sessions were signed out.',
      },
      account_blocked: {
        subject: (publicName: string) => `Account blocked in ${publicName}`,
        intro: 'The account was blocked by an administrator.',
      },
      account_unblocked: {
        subject: (publicName: string) => `Account unblocked in ${publicName}`,
        intro: 'The account was unblocked by an administrator.',
      },
      email_removed: {
        subject: (publicName: string) => `Email removed from ${publicName}`,
        intro:
          'The mail contact was removed from your account. Address verification, password reset by email and security notices are now off.',
      },
      email_otp_enabled: {
        subject: (publicName: string) =>
          `Email sign-in code enabled in ${publicName}`,
        intro:
          'Sign-in by a code sent to this address is now enabled. Keep access to this mailbox: without it, sign-in may require your recovery phrase.',
      },
      email_otp_disabled: {
        subject: (publicName: string) =>
          `Email sign-in code disabled in ${publicName}`,
        intro:
          'Sign-in by a code sent to this address is now disabled and pending codes were cancelled.',
      },
    },
  },
};

export type MailMessages = typeof en;
