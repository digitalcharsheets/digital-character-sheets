import type { Language } from '@/lib/language';

import { MESSAGES } from '../messages';
import { renderMailHtml, renderMailText } from './layout';

export interface RenderedLoginCodeMail {
  subject: string;
  text: string;
  html: string;
}

/**
 * Письмо с кодом второй ступени входа.
 *
 * Ссылок и кнопок нет намеренно: код вводит человек на странице входа, а
 * ссылка в письме превратила бы второй фактор в magic link с другим классом
 * рисков (фишинг, пересылка письма, сканеры почты, которые открывают ссылки).
 * Срок жизни и одноразовость написаны в теле: человек читает письмо, а не
 * настройки.
 */
export function renderLoginCodeMail(input: {
  locale: Language;
  publicName: string;
  code: string;
  ttlMinutes: number;
}): RenderedLoginCodeMail {
  const messages = MESSAGES[input.locale];
  const loginCode = messages.loginCode;
  const body = {
    publicName: input.publicName,
    heading: loginCode.heading,
    paragraphs: [messages.common.greeting, loginCode.intro(input.ttlMinutes)],
    code: input.code,
    notes: [loginCode.ignore],
    footer: messages.footer,
  };
  return {
    subject: loginCode.subject(input.publicName),
    text: renderMailText(body),
    html: renderMailHtml(body),
  };
}
