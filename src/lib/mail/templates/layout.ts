/**
 * ─── LANDMARK: MAIL LAYOUT ──────────────────────────────────────────────────
 * Минимальный HTML письма: одна колонка, системный шрифт, никаких картинок,
 * трекинга и внешних ресурсов. Все подставляемые значения экранируются;
 * `dangerouslySetInnerHTML` здесь нет — только строки.
 */

/** Экранирование текста и атрибутов; никакого raw HTML из переменных. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface MailLayoutInput {
  publicName: string;
  heading: string;
  paragraphs: string[];
  button?: { label: string; url: string };
  fallbackLinkLabel?: string;
  footer: string;
}

/** Собрать text/html одной копией: text + html, без вложений. */
export function renderMailHtml(input: MailLayoutInput): string {
  const paragraphs = input.paragraphs
    .map(
      (paragraph) =>
        `<p style="margin:0 0 14px;line-height:1.5;color:#222">${escapeHtml(paragraph)}</p>`,
    )
    .join('');

  const button = input.button
    ? `<p style="margin:22px 0"><a href="${escapeHtml(input.button.url)}" ` +
      'style="display:inline-block;padding:12px 18px;background:#2f5d8a;' +
      'color:#fff;text-decoration:none;border-radius:6px">' +
      `${escapeHtml(input.button.label)}</a></p>` +
      (input.fallbackLinkLabel
        ? `<p style="margin:0 0 14px;color:#555;font-size:13px">${escapeHtml(
            input.fallbackLinkLabel,
          )}<br><span style="word-break:break-all">${escapeHtml(
            input.button.url,
          )}</span></p>`
        : '')
    : '';

  return (
    '<!doctype html><html><body style="margin:0;padding:24px;background:#f4f4f5;' +
    'font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif">' +
    '<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;' +
    'padding:28px">' +
    `<p style="margin:0 0 18px;font-size:13px;color:#666">${escapeHtml(
      input.publicName,
    )}</p>` +
    `<h1 style="margin:0 0 18px;font-size:22px;line-height:1.3;color:#111">${escapeHtml(
      input.heading,
    )}</h1>` +
    paragraphs +
    button +
    `<hr style="border:none;border-top:1px solid #e5e5e5;margin:26px 0 14px">` +
    `<p style="margin:0;font-size:12px;color:#777;line-height:1.5">${escapeHtml(
      input.footer,
    )}</p>` +
    '</div></body></html>'
  );
}

/** Простой текст: те же абзацы, ссылка отдельной строкой. */
export function renderMailText(input: MailLayoutInput): string {
  const lines = input.paragraphs.slice();
  if (input.button) {
    lines.push('');
    lines.push(input.button.label);
    lines.push(input.button.url);
  }
  lines.push('');
  lines.push(input.footer);
  return `${lines.join('\n')}\n`;
}
