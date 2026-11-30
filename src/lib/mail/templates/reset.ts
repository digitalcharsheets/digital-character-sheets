import type { Language } from '@/lib/language';

import { MESSAGES } from '../messages';
import { renderMailHtml, renderMailText } from './layout';

export interface PasswordResetMailInput {
  locale: Language;
  publicName: string;
  /** Ссылка вида `<publicUrl>/reset-password#token=...`. */
  url: string;
}

export interface RenderedPasswordResetMail {
  subject: string;
  text: string;
  html: string;
}

/** Письмо сброса пароля: одна копия text + html, без вложений и трекинга. */
export function renderPasswordResetMail(
  input: PasswordResetMailInput,
): RenderedPasswordResetMail {
  const messages = MESSAGES[input.locale];
  const body = {
    publicName: input.publicName,
    heading: messages.reset.heading,
    paragraphs: [
      messages.common.greeting,
      messages.reset.intro,
      messages.reset.ignore,
    ],
    button: { label: messages.reset.button, url: input.url },
    fallbackLinkLabel: messages.common.fallbackLink,
    footer: messages.footer,
  };
  return {
    subject: messages.reset.subject(input.publicName),
    text: renderMailText(body),
    html: renderMailHtml(body),
  };
}
