import {
  OCCLUSION,
  SCENE_CELL_PX,
  SCENE_PALETTE,
  type LabelBox,
  type SceneRenderToken,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE TOKEN LAYER ──────────────────────────────────────────
 * Рисование плоских токенов и их призраков для `SceneSvg`. Вынесено из
 * `scene-svg.tsx`, чтобы рендерер не перевалил за бюджет строк: подписи,
 * слои и разводка остаются там, а геометрия кружка/HP/хода/маркера скрытости
 * живёт здесь. Перекрытия (D68) приходят готовыми флагами: `focused`,
 * `dimmed`, `overlapped`; призрак — отдельный элемент `token-ghost` без
 * `data-token-id`, чтобы не ломать подсчёты обычных токенов.
 */

const CELL = SCENE_CELL_PX;

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

export function tokenRadius(size: number): number {
  if (size >= 3) return CELL * 1.15;
  if (size === 2) return CELL * 0.8;
  return CELL * 0.4;
}

/**
 * Габарит токена на плоской карте для обхода подписей зон и меток: квадрат
 * клетки плюс внешнее кольцо (HP или маркер скрытого токена). Кольцо хода
 * лежит внутри базы и габарит не расширяет; подпись токена разводится
 * отдельно как обычная подпись (приоритет 1). Квадрат и круг соосны, поэтому
 * объединение — квадрат с половиной стороны `max(полклетки, внешний радиус)`.
 */
export function tokenObstacleBox(token: SceneRenderToken): LabelBox {
  const radius = tokenRadius(token.size);
  const cx = (token.x + token.size / 2) * CELL;
  const cy = (token.y + token.size / 2) * CELL;
  let outer = radius + CELL * 0.02;
  if (token.visible === false) outer = radius + CELL * 0.32;
  else if (token.showHp && token.presentation.hp) {
    outer = radius + CELL * 0.19;
  }
  const half = Math.max((token.size * CELL) / 2, outer);
  return {
    left: cx - half,
    right: cx + half,
    top: cy - half,
    bottom: cy + half,
  };
}

export function TokenGlyph({
  token,
  active,
  focused,
  dimmed,
  overlapped,
}: {
  token: SceneRenderToken;
  active: boolean;
  focused: boolean;
  dimmed: boolean;
  overlapped: boolean;
}) {
  const radius = tokenRadius(token.size);
  const cx = (token.x + token.size / 2) * CELL;
  const cy = (token.y + token.size / 2) * CELL;
  const { color, initials } = token.presentation;
  // Кольцо HP — только при открытом `showHp`: payload с виталиями без флага
  // не должен раскрывать здоровье через рендер (DioramaSvg проверяет так же).
  const hp = token.showHp ? token.presentation.hp : undefined;
  const hpRatio =
    hp && Number.isFinite(hp.ratio) ? Math.max(0, Math.min(1, hp.ratio)) : 0;
  // HP — кольцо вокруг кружка, а не полоска под ним: на карте полоса
  // перекрывала подпись и плохо читалась на ТВ, кольцо же видно со всех сторон.
  const ringRadius = radius + CELL * 0.12;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const hpStrokeWidth = CELL * 0.14;
  // Кольцо хода — внутри кружка токена, у самого обода: снаружи его
  // перекрывал толстый HP-ободок (32 % толщины), а при HP mid жёлтый turn
  // сливался с янтарным HP. Теперь HP снаружи базы, turn внутри — кольца не
  // пересекаются (зазор 4 px viewBox), и «чей ход» читается на любом фоне.
  const turnRingRadius = radius - CELL * 0.08;
  const turnStrokeWidth = CELL * 0.06;
  const baseOpacity = token.opacity ?? 1;
  const opacity = dimmed
    ? round(baseOpacity * OCCLUSION.dimOpacity)
    : baseOpacity;
  // Скрытый токен видит только мастер (редактор, GM-превью, GM-RUN): на ТВ и
  // у игрока таких токенов нет в allowlist-виде. Маркер — пунктирное кольцо
  // снаружи HP/хода и слэш поверх кружка; подложка держит его читаемым и на
  // камне, и на бумаге. HP, кольцо хода и рамка выделения остаются на месте.
  // Призрак скрытого токена маркера не получает: ghost — отдельный элемент.
  const hidden = token.visible === false;
  const hiddenRingRadius = radius + CELL * 0.26;
  const slash = radius * 0.72;

  return (
    <g
      data-token-id={token.id}
      data-token-label={token.label}
      data-token-kind={token.kind}
      data-focused={focused ? 'true' : undefined}
      data-dimmed={dimmed ? 'true' : undefined}
      data-overlap={overlapped ? 'token' : undefined}
      opacity={opacity}
    >
      <circle
        data-testid="token-base"
        cx={cx}
        cy={cy}
        r={radius}
        fill={color}
        stroke={SCENE_PALETTE.tokenLabelHalo}
        strokeWidth={CELL * 0.04}
      />
      <text
        x={cx}
        y={cy}
        fontSize={Math.min(radius * 0.9, CELL * 0.8)}
        fontWeight={700}
        fill={SCENE_PALETTE.tokenText}
        textAnchor="middle"
        dominantBaseline="central"
      >
        {initials}
      </text>
      {hp ? (
        <g data-testid="token-hp-ring">
          <circle
            data-testid="token-hp-track"
            cx={cx}
            cy={cy}
            r={ringRadius}
            fill="none"
            stroke={SCENE_PALETTE.hpTrack}
            strokeWidth={hpStrokeWidth}
          />
          {/* Нулевая доля — только трек: dasharray «0 …» с round-окончанием
              рисует точку и создаёт ложное «немного HP» на нуле. */}
          {hpRatio > 0 ? (
            <circle
              data-testid="token-hp-arc"
              cx={cx}
              cy={cy}
              r={ringRadius}
              fill="none"
              stroke={
                hp.tone === 'low'
                  ? SCENE_PALETTE.hpLow
                  : hp.tone === 'mid'
                    ? SCENE_PALETTE.hpMid
                    : SCENE_PALETTE.hpHigh
              }
              strokeWidth={hpStrokeWidth}
              strokeLinecap="round"
              strokeDasharray={`${ringCircumference * hpRatio} ${ringCircumference}`}
              transform={`rotate(-90 ${cx} ${cy})`}
            />
          ) : null}
        </g>
      ) : null}
      {active ? (
        <circle
          data-testid="token-turn-ring"
          cx={cx}
          cy={cy}
          r={turnRingRadius}
          fill="none"
          stroke={SCENE_PALETTE.turnRing}
          strokeWidth={turnStrokeWidth}
        />
      ) : null}
      {hidden ? (
        <g data-testid="token-hidden-marker">
          <circle
            cx={cx}
            cy={cy}
            r={hiddenRingRadius}
            fill="none"
            stroke={SCENE_PALETTE.tokenLabelHalo}
            strokeWidth={CELL * 0.12}
            strokeOpacity={0.8}
          />
          <circle
            cx={cx}
            cy={cy}
            r={hiddenRingRadius}
            fill="none"
            stroke={SCENE_PALETTE.hiddenMarker}
            strokeWidth={CELL * 0.065}
            strokeDasharray={`${CELL * 0.13} ${CELL * 0.1}`}
          />
          <line
            x1={cx - slash}
            y1={cy - slash}
            x2={cx + slash}
            y2={cy + slash}
            stroke={SCENE_PALETTE.tokenLabelHalo}
            strokeWidth={CELL * 0.16}
            strokeLinecap="round"
          />
          <line
            x1={cx - slash}
            y1={cy - slash}
            x2={cx + slash}
            y2={cy + slash}
            stroke={SCENE_PALETTE.hiddenMarker}
            strokeWidth={CELL * 0.085}
            strokeLinecap="round"
          />
        </g>
      ) : null}
    </g>
  );
}

/**
 * Призрак перекрытого токена: та же геометрия, что у обычного, но со своими
 * testid (`token-ghost-*`), без `data-token-id` и без маркера скрытости.
 * Рисуется поверх обычных токенов, чтобы задний токен не терялся в стопке.
 */
export function TokenGhost({
  token,
  active,
}: {
  token: SceneRenderToken;
  active: boolean;
}) {
  const radius = tokenRadius(token.size);
  const cx = (token.x + token.size / 2) * CELL;
  const cy = (token.y + token.size / 2) * CELL;
  const { color, initials } = token.presentation;
  const hp = token.showHp ? token.presentation.hp : undefined;
  const hpRatio =
    hp && Number.isFinite(hp.ratio) ? Math.max(0, Math.min(1, hp.ratio)) : 0;
  const ringRadius = radius + CELL * 0.12;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const hpStrokeWidth = CELL * 0.14;
  // Геометрия колец повторяет `TokenGlyph`: HP снаружи базы, ход — внутри.
  const turnRingRadius = radius - CELL * 0.08;
  const turnStrokeWidth = CELL * 0.06;
  const opacity = round(OCCLUSION.ghostOpacity * (token.opacity ?? 1));

  return (
    <g
      data-testid="token-ghost"
      data-ghost-token-id={token.id}
      data-ghost-reason="token"
      data-token-kind={token.kind}
      opacity={opacity}
    >
      <circle
        data-testid="token-ghost-base"
        cx={cx}
        cy={cy}
        r={radius}
        fill={color}
        stroke={SCENE_PALETTE.tokenLabelHalo}
        strokeWidth={CELL * 0.04}
      />
      <text
        x={cx}
        y={cy}
        fontSize={Math.min(radius * 0.9, CELL * 0.8)}
        fontWeight={700}
        fill={SCENE_PALETTE.tokenText}
        textAnchor="middle"
        dominantBaseline="central"
      >
        {initials}
      </text>
      {hp ? (
        <g data-testid="token-ghost-hp-ring">
          <circle
            data-testid="token-ghost-hp-track"
            cx={cx}
            cy={cy}
            r={ringRadius}
            fill="none"
            stroke={SCENE_PALETTE.hpTrack}
            strokeWidth={hpStrokeWidth}
          />
          {hpRatio > 0 ? (
            <circle
              data-testid="token-ghost-hp-arc"
              cx={cx}
              cy={cy}
              r={ringRadius}
              fill="none"
              stroke={
                hp.tone === 'low'
                  ? SCENE_PALETTE.hpLow
                  : hp.tone === 'mid'
                    ? SCENE_PALETTE.hpMid
                    : SCENE_PALETTE.hpHigh
              }
              strokeWidth={hpStrokeWidth}
              strokeLinecap="round"
              strokeDasharray={`${ringCircumference * hpRatio} ${ringCircumference}`}
              transform={`rotate(-90 ${cx} ${cy})`}
            />
          ) : null}
        </g>
      ) : null}
      {active ? (
        <circle
          data-testid="token-ghost-turn-ring"
          cx={cx}
          cy={cy}
          r={turnRingRadius}
          fill="none"
          stroke={SCENE_PALETTE.turnRing}
          strokeWidth={turnStrokeWidth}
        />
      ) : null}
    </g>
  );
}
