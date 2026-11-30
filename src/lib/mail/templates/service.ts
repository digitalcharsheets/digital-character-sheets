import type { Language } from '@/lib/language';

import { MESSAGES } from '../messages';
import { renderMailHtml, renderMailText } from './layout';

export interface ServiceMailInput {
  locale: Language;
  publicName: string;
  subject: string;
  /** Простой текст: пустая строка разделяет абзацы. */
  text: string;
}

export interface RenderedServiceMail {
  subject: string;
  text: string;
  html: string;
}

/**
 * Сервисная/срочная рассылка: тему и текст задаёт админ, шаблон только
 * экранирует и раскладывает по абзацам. Никакого raw HTML, картинок и
 * трекинга; ссылки — обычный текст, кликабельные только в HTML-копии.
 */
export function renderServiceMail(
  input: ServiceMailInput,
): RenderedServiceMail {
  const messages = MESSAGES[input.locale];
  const paragraphs = input.text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  const body = {
    publicName: input.publicName,
    heading: messages.service.heading,
    paragraphs: [messages.common.greeting, ...paragraphs],
    footer: messages.footer,
  };
  return {
    subject: input.subject.trim(),
    text: renderMailText(body),
    html: renderMailHtml(body),
  };
}
