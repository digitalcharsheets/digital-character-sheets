import {
  texturePatternId,
  texturePatterns,
  type SceneBackground,
  type SceneTexture,
  type TexturePatternSpec,
  type TextureShape,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE TEXTURE DEFS ─────────────────────────────────────────
 * SVG-определения фактур (`<pattern>`) для плоской карты и диорамы. Компонент
 * намеренно без `<defs>`-обёртки: её даёт рендерер, который кладёт сюда же
 * сетку/маску ауры. При `texture === 'off'` не рендерит ничего, поэтому
 * разметка `off` не получает ни новых id, ни `url(#…)`.
 *
 * `renderer="flat"` использует `SceneSvg`, `renderer="diorama"` — `DioramaSvg`:
 * диораме дополнительно нужны грани стен с изометрическим `patternTransform`.
 * Префикс — уникальный для экземпляра (`useId`), чтобы канвас, превью и ТВ не
 * делили один id.
 */
export interface SceneTextureDefsProps {
  texture: SceneTexture;
  prefix: string;
  background: SceneBackground;
  renderer: 'flat' | 'diorama';
}

function TextureShapeElement({ shape }: { shape: TextureShape }) {
  if (shape.kind === 'rect') {
    return (
      <rect
        x={shape.x}
        y={shape.y}
        width={shape.width}
        height={shape.height}
        fill={shape.fill}
        {...(shape.opacity === undefined ? {} : { opacity: shape.opacity })}
        {...(shape.rx === undefined ? {} : { rx: shape.rx })}
      />
    );
  }
  if (shape.kind === 'circle') {
    return (
      <circle
        cx={shape.cx}
        cy={shape.cy}
        r={shape.r}
        fill={shape.fill}
        {...(shape.opacity === undefined ? {} : { opacity: shape.opacity })}
      />
    );
  }
  return (
    <path
      d={shape.d}
      {...(shape.fill === undefined ? {} : { fill: shape.fill })}
      {...(shape.fillOpacity === undefined
        ? {}
        : { fillOpacity: shape.fillOpacity })}
      {...(shape.stroke === undefined ? {} : { stroke: shape.stroke })}
      {...(shape.strokeOpacity === undefined
        ? {}
        : { strokeOpacity: shape.strokeOpacity })}
      {...(shape.strokeWidth === undefined
        ? {}
        : { strokeWidth: shape.strokeWidth })}
      {...(shape.strokeLinecap === undefined
        ? {}
        : { strokeLinecap: shape.strokeLinecap })}
      {...(shape.strokeLinejoin === undefined
        ? {}
        : { strokeLinejoin: shape.strokeLinejoin })}
    />
  );
}

function TexturePatternElement({
  prefix,
  spec,
}: {
  prefix: string;
  spec: TexturePatternSpec;
}) {
  return (
    <pattern
      id={texturePatternId(prefix, spec.surface)}
      width={spec.width}
      height={spec.height}
      patternUnits="userSpaceOnUse"
      {...(spec.patternTransform === undefined
        ? {}
        : { patternTransform: spec.patternTransform })}
    >
      {spec.shapes.map((shape, index) => (
        <TextureShapeElement key={index} shape={shape} />
      ))}
    </pattern>
  );
}

export function SceneTextureDefs({
  texture,
  prefix,
  background,
  renderer,
}: SceneTextureDefsProps) {
  const specs = texturePatterns(texture, prefix, { background, renderer });
  if (specs.length === 0) return null;
  return (
    <>
      {specs.map((spec) => (
        <TexturePatternElement key={spec.surface} prefix={prefix} spec={spec} />
      ))}
    </>
  );
}
