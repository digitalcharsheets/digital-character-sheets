/** Содержимое слоя `data-layer="..."` в SSR-разметке `SceneSvg`. */
export function svgLayer(markup: string, name: string): string {
  const start = markup.indexOf(`data-layer="${name}"`);
  if (start < 0) throw new Error(`нет слоя ${name}`);
  const next = markup.indexOf('<g data-layer="', start + 1);
  return markup.slice(start, next < 0 ? undefined : next);
}
