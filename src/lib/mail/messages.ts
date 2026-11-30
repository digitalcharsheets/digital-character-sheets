import type { Language } from '@/lib/language';

import { en, type MailMessages } from './messages.en';

/**
 * Словари серверных писем. Английский текст живёт рядом (`messages.en.ts`),
 * русский — здесь: один вход `MESSAGES` для шаблонов, без клиентского i18n и
 * без строк в бандле браузера.
 */
const ru: MailMessages = {
  footer: 'Это сервисное сообщение, отвечать на него не нужно.',
  common: {
    greeting: 'Здравствуйте!',
    fallbackLink: 'Если кнопка не работает, откройте ссылку:',
  },
  verify: {
    subject: (publicName: string) => `Подтвердите почту в ${publicName}`,
    heading: 'Подтвердите почту',
    intro: (email: string, publicName: string) =>
      `Подтвердите адрес ${email}, чтобы включить восстановление доступа и уведомления о безопасности в ${publicName}.`,
    button: 'Подтвердить почту',
    expiry: 'Ссылка действует 24 часа и работает один раз.',
    ignore:
      'Если вы не запрашивали подтверждение, просто проигнорируйте письмо.',
  },
  security: {
    heading: 'Почта удалена',
    emailRemoved: {
      subject: (publicName: string) => `Почта удалена из ${publicName}`,
      intro:
        'Почтовый контакт удалён из аккаунта. Подтверждение адреса, сброс пароля по почте и уведомления о безопасности отключены.',
      advice:
        'Если это были не вы, смените пароль и немедленно свяжитесь с оператором.',
    },
  },
};

export const MESSAGES: Record<Language, MailMessages> = { en, ru };

export type { MailMessages };
