import type { Language } from '@/lib/language';

import { MESSAGES } from '../messages';
import { renderMailHtml, renderMailText } from './layout';

export interface RenderedMail {
  subject: string;
  text: string;
  html: string;
}

export interface VerifyMailInput {
  locale: Language;
  publicName: string;
  email: string;
  /** Ссылка вида `<publicUrl>/verify-email#token=...`. */
  url: string;
}

/** Письмо подтверждения адреса: одна копия text + html, без вложений. */
export function renderVerifyMail(input: VerifyMailInput): RenderedMail {
  const messages = MESSAGES[input.locale];
  const body = {
    publicName: input.publicName,
    heading: messages.verify.heading,
    paragraphs: [
      messages.common.greeting,
      messages.verify.intro(input.email, input.publicName),
      messages.verify.expiry,
      messages.verify.ignore,
    ],
    button: { label: messages.verify.button, url: input.url },
    fallbackLinkLabel: messages.common.fallbackLink,
    footer: messages.footer,
  };
  return {
    subject: messages.verify.subject(input.publicName),
    text: renderMailText(body),
    html: renderMailHtml(body),
  };
}
