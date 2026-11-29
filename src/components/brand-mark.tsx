/**
 * ─── LANDMARK: BRAND MARK ──────────────────────────────────────────────────
 * Знак в шапке — та же плитка, что во вкладке браузера: на листе игры это
 * знак игры, вне листа — знак продукта. Источники — `assets/brand/icon.svg`
 * и `src/games/<id>/assets/favicon.svg`; `scripts/icons/build.mjs` копирует
 * их в `public/` без растеризации, поэтому знак остаётся чётким при зуме
 * интерфейса (80–150%) и любом DPR.
 *
 * `next/image` в приложении выключен (`images.unoptimized`), поэтому обычный
 * `<img>`; знак декоративный — ссылка вокруг него несёт текстовое имя.
 */
export function BrandMark({
  src,
  className,
}: {
  src: string;
  className?: string;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- локальный SVG-логотип, оптимизатор next/image выключен
    <img
      src={src}
      alt=""
      aria-hidden="true"
      width={24}
      height={24}
      draggable={false}
      className={className}
    />
  );
}
