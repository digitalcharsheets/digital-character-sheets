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
  reset: {
    subject: (publicName: string) => `Сброс пароля в ${publicName}`,
    heading: 'Сброс пароля',
    intro:
      'Для аккаунта запрошен сброс пароля. Ссылка действует 30 минут и работает один раз.',
    button: 'Сбросить пароль',
    ignore:
      'Если вы не запрашивали сброс, просто проигнорируйте письмо: пароль не изменится.',
  },
  service: {
    heading: 'Сервисное сообщение',
  },
  loginCode: {
    subject: (publicName: string) => `Код входа в ${publicName}`,
    heading: 'Код входа',
    intro: (ttlMinutes: number) =>
      `Введите этот код, чтобы завершить вход. Код действует ${ttlMinutes} минут и работает один раз.`,
    ignore:
      'Если вы не пытались войти, никому не сообщайте код и смените пароль: кто-то знает ваш пароль.',
  },
  security: {
    heading: 'Уведомление о безопасности',
    advice:
      'Если это были не вы, смените пароль и немедленно свяжитесь с оператором.',
    events: {
      password_changed: {
        subject: (publicName: string) => `Пароль изменён в ${publicName}`,
        intro: 'Пароль аккаунта изменён.',
      },
      login_changed: {
        subject: (publicName: string) => `Логин изменён в ${publicName}`,
        intro: 'Логин аккаунта изменён.',
      },
      email_changed: {
        subject: (publicName: string) => `Почта изменена в ${publicName}`,
        intro: 'Почтовый контакт аккаунта изменён.',
      },
      email_verified: {
        subject: (publicName: string) => `Почта подтверждена в ${publicName}`,
        intro: 'Почтовый адрес аккаунта подтверждён.',
      },
      totp_enabled: {
        subject: (publicName: string) =>
          `Двухфакторная аутентификация включена в ${publicName}`,
        intro: 'Для аккаунта включена двухфакторная аутентификация.',
      },
      totp_disabled: {
        subject: (publicName: string) =>
          `Двухфакторная аутентификация выключена в ${publicName}`,
        intro: 'Для аккаунта выключена двухфакторная аутентификация.',
      },
      backup_codes: {
        subject: (publicName: string) =>
          `Резервные коды обновлены в ${publicName}`,
        intro:
          'Сгенерированы новые резервные коды; старые коды больше не работают.',
      },
      recovery_used: {
        subject: (publicName: string) => `Доступ восстановлен в ${publicName}`,
        intro:
          'Доступ к аккаунту восстановлен, пароль изменён. Все сессии завершены.',
      },
      account_blocked: {
        subject: (publicName: string) => `Аккаунт заблокирован в ${publicName}`,
        intro: 'Аккаунт заблокирован администратором.',
      },
      account_unblocked: {
        subject: (publicName: string) =>
          `Аккаунт разблокирован в ${publicName}`,
        intro: 'Аккаунт разблокирован администратором.',
      },
      email_removed: {
        subject: (publicName: string) => `Почта удалена из ${publicName}`,
        intro:
          'Почтовый контакт удалён из аккаунта. Подтверждение адреса, сброс пароля по почте и уведомления о безопасности отключены.',
      },
      email_otp_enabled: {
        subject: (publicName: string) =>
          `Код входа на почту включён в ${publicName}`,
        intro:
          'Вход по коду, который приходит на этот адрес, включён. Держите доступ к ящику: без него для входа может понадобиться фраза восстановления.',
      },
      email_otp_disabled: {
        subject: (publicName: string) =>
          `Код входа на почту выключен в ${publicName}`,
        intro:
          'Вход по коду, который приходит на этот адрес, выключен; действующие коды отменены.',
      },
    },
  },
};

export const MESSAGES: Record<Language, MailMessages> = { en, ru };

export type { MailMessages };
