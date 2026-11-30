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
  security: {
    heading: 'Your email was removed',
    emailRemoved: {
      subject: (publicName: string) => `Email removed from ${publicName}`,
      intro:
        'The mail contact was removed from your account. Address verification, password reset by email and security notices are now off.',
      advice:
        'If you did not do this, change your password and contact the operator immediately.',
    },
  },
};

export type MailMessages = typeof en;
