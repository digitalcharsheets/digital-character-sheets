import {
  buildDisplayPartyCards,
  buildDisplayTokenSummary,
  getPartyLastSessionAt,
  readActivePartyScene,
  resolveMemberColor,
  type DisplayInitiativeView,
  type DisplayPayload,
  type DisplaySceneView,
  type DisplayTokenView,
  type DisplayVitalView,
  type PartyRecordV1,
} from '@/lib/parties';
import type { SceneRecord } from '@/lib/scene';

import { getDisplayViewOverride } from './view-override';

/**
 * ─── LANDMARK: DISPLAY PAYLOAD ────────────────────────────────────────────
 * Публичный ответ экрана игроков. Здесь именно allowlist, а не «взять партию
 * и вырезать лишнее»: в payload попадают только имя/редакция/дата сессии,
 * активная сцена без скрытых токенов, витрина PC-грантов и порядок ходов по
 * видимым токенам.
 *
 * Что не отдаётся никогда: uid и email участников, `ownerUid`, заметки
 * мастера, `gmNotes`, документы, полные листы, `hash` дисплейного токена,
 * скрытые токены и виталии при `showHp: false`. Проверка — тестом по
 * `JSON.stringify` ответа, а не глазами.
 *
 * Виталии считает плагин (`partySummary`), поэтому ядро не знает, где у
 * редакции HP и раны. Ошибка одного листа не роняет экран: карточка
 * пропускается.
 */

const TONE_FALLBACK = new Set([
  'success',
  'warning',
  'destructive',
  'info',
  'secondary',
]);

function copyVitals(
  vitals: readonly { id: string; labelKey: string; value: string }[],
  healthVitalId?: string,
): DisplayVitalView[] {
  return vitals.map((vital) => ({
    id: vital.id,
    labelKey: vital.labelKey,
    value: vital.value,
    ...(vital.id === healthVitalId ? { isHealth: true } : {}),
  }));
}

function copyConditions(
  conditions:
    | readonly {
        id: string;
        labelKey: string;
        value?: string;
        tone?: string;
        title?: string;
      }[]
    | undefined,
) {
  if (!conditions) return undefined;
  return conditions.slice(0, 5).map((condition) => ({
    id: condition.id,
    labelKey: condition.labelKey,
    ...(condition.value === undefined ? {} : { value: condition.value }),
    // Полный перечень за «+N» обещан контрактом как title: без него бейдж
    // не раскрывает, какие именно состояния скрыты.
    ...(condition.title === undefined ? {} : { title: condition.title }),
    ...(condition.tone && TONE_FALLBACK.has(condition.tone)
      ? {
          tone: condition.tone as
            'success' | 'warning' | 'destructive' | 'info' | 'secondary',
        }
      : {}),
  }));
}

/**
 * Публичное представление одной сцены: скрытые токены отсекаются на сервере
 * (CSS-фильтр не считается защитой), HP/состояния NPC — только по `showHp` и
 * видимому гранту. Используется и ТВ-экраном (активная сцена), и вкладкой
 * «Сцены» игрока (сцена с флагом `visibleToPlayers`).
 */
export async function buildPublicSceneView(
  party: PartyRecordV1,
  scene: SceneRecord,
  options: { includeTokens?: boolean } = {},
): Promise<DisplaySceneView> {
  const tokens: DisplayTokenView[] = [];
  // Игроку сцены на вкладке «Сцены» токены не показываются вовсе (Q1):
  // allowlist-вид отдаёт пустой список, а не фильтрует на клиенте. ТВ и
  // ГМ-просмотр идут сюда с includeTokens: true (дефолт).
  if (options.includeTokens === false) {
    return {
      id: scene.id,
      name: scene.name,
      grid: { ...scene.grid },
      background: scene.background,
      texture: scene.texture,
      primitives: scene.primitives.map((primitive) => ({ ...primitive })),
      tokens: [],
      rev: scene.rev,
    };
  }
  for (const token of scene.tokens) {
    if (!token.visible) continue;
    const tokenMember =
      token.kind === 'pc' && token.memberId
        ? party.members.find((member) => member.id === token.memberId)
        : null;
    const view: DisplayTokenView = {
      id: token.id,
      kind: token.kind,
      ...(tokenMember ? { color: await resolveMemberColor(tokenMember) } : {}),
      ...(token.kind === 'pc' && token.memberId
        ? { memberId: token.memberId }
        : {}),
      label: token.label,
      x: token.x,
      y: token.y,
      size: token.size,
      showHp: token.showHp,
      ...(token.opacity === undefined ? {} : { opacity: token.opacity }),
    };
    // HP и состояния на токене — только по `showHp` и гранту: NPC/враг по
    // видимому гранту мастера, PC по гранту своего участника (те же данные,
    // что уже в карточке партии). Скрытый NPC данных не даёт.
    if (token.showHp) {
      if (token.characterId) {
        const loaded = await buildDisplayTokenSummary(
          party,
          token.characterId,
          token.kind === 'pc' ? token.memberId : undefined,
        );
        if (loaded) {
          if (token.kind !== 'pc') view.characterName = loaded.characterName;
          if (loaded.summary) {
            view.vitals = copyVitals(
              loaded.summary.vitals,
              loaded.summary.healthVitalId,
            );
            const conditions = copyConditions(loaded.summary.conditions);
            if (conditions) view.conditions = conditions;
          }
        }
      } else if (token.manualVitals) {
        // «Несвязанный» токен: значения ввёл мастер, полоса — та же, что у
        // листа; подпись редакции рисует клиент по `labelKey`.
        view.vitals = [
          {
            id: 'hp',
            labelKey: 'display.vitalsHp',
            value: `${token.manualVitals.current}/${token.manualVitals.max}`,
            isHealth: true,
          },
        ];
      }
    }
    tokens.push(view);
  }

  return {
    id: scene.id,
    name: scene.name,
    grid: { ...scene.grid },
    background: scene.background,
    texture: scene.texture,
    primitives: scene.primitives.map((primitive) => ({ ...primitive })),
    tokens,
    rev: scene.rev,
  };
}

async function buildScene(
  party: PartyRecordV1,
): Promise<{ scene: DisplaySceneView; source: SceneRecord } | null> {
  const source = await readActivePartyScene(party);
  if (!source) return null;
  return { scene: await buildPublicSceneView(party, source), source };
}

/**
 * Порядок ходов фильтруется по видимым токенам активной сцены: строка
 * скрытого врага не попадает на экран даже как число инициативы.
 */
function buildInitiative(
  source: SceneRecord | null,
  scene: DisplaySceneView | null,
): DisplayInitiativeView | null {
  const initiative = source?.initiative;
  if (!initiative?.enabled || !scene) return null;
  const visibleIds = new Set(scene.tokens.map((token) => token.id));
  const entries = initiative.entries
    .filter((entry) => visibleIds.has(entry.tokenId))
    .sort((left, right) => right.value - left.value)
    .map((entry) => ({ tokenId: entry.tokenId, value: entry.value }));
  if (entries.length === 0) return null;
  const turnTokenId =
    initiative.turnTokenId && visibleIds.has(initiative.turnTokenId)
      ? initiative.turnTokenId
      : null;
  return { round: initiative.round, entries, turnTokenId };
}

/** Собрать публичный payload для разрешённой ссылки. */
export async function buildDisplayPayload(
  party: PartyRecordV1,
): Promise<DisplayPayload> {
  const [bundle, partyCards, lastSessionAt] = await Promise.all([
    buildScene(party),
    buildDisplayPartyCards(party),
    getPartyLastSessionAt(party.id),
  ]);

  return {
    party: {
      name: party.name,
      systemId: party.systemId,
      lastSessionAt,
    },
    scene: bundle?.scene ?? null,
    partyCards,
    initiative: buildInitiative(bundle?.source ?? null, bundle?.scene ?? null),
    view: getDisplayViewOverride(party.id),
  };
}
