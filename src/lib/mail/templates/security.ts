import type { Language } from '@/lib/language';

import { MESSAGES } from '../messages';
import { renderMailHtml, renderMailText } from './layout';

export type SecurityEvent = 'email_removed';

export interface RenderedSecurityMail {
  subject: string;
  text: string;
  html: string;
}

/**
 * Security-письмо уходит только на подтверждённый адрес и только при
 * изменении состояния аккаунта. Ссылок и кнопок нет: это уведомление, а не
 * действие; отвечать на него не нужно.
 */
export function renderSecurityMail(input: {
  locale: Language;
  publicName: string;
  event: SecurityEvent;
}): RenderedSecurityMail {
  const messages = MESSAGES[input.locale];
  const event = messages.security.emailRemoved;
  const body = {
    publicName: input.publicName,
    heading: messages.security.heading,
    paragraphs: [messages.common.greeting, event.intro, event.advice],
    footer: messages.footer,
  };
  return {
    subject: event.subject(input.publicName),
    text: renderMailText(body),
    html: renderMailHtml(body),
  };
}
