import {
  errorResponse,
  jsonBody,
  jsonResponse,
  paramRef,
  ref,
} from './helpers';
import { sceneCurveSchemas, WALL_MODE } from './scene-curves';
import { sceneTextureSchemas } from './scene-texture';

/** Фрагмент OpenAPI-документа: scene. Собран из монолита без изменения контракта. */
export const scenePaths = {
  '/api/parties/{id}/scenes': {
    get: {
      tags: ['Parties'],
      operationId: 'listPartyScenes',
      summary: 'Scenes of a table',
      description:
        'GM only. Returns summaries (no primitives/tokens) ordered by `sceneOrder` (creation time for the rest), the chapter/location tree (`chapters`, `locations`), `activeSceneId` and `scenesRev`. Scene summaries carry `chapterId`/`locationId` for their parent and `texture`. A broken layout reference or a file of another schema version fails closed. A broken scene file or a file of another schema version is quarantined and skipped; a newer version is left untouched. Archived parties stay readable.',
      parameters: [paramRef('PartyId')],
      responses: {
        200: jsonResponse('Scenes.', ref('SceneListResponse')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`gm_required`.'),
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
    post: {
      tags: ['Parties'],
      operationId: 'createPartyScene',
      summary: 'Create a scene',
      description:
        'GM only. Defaults: 24×16 grid, 1 m cells, `stone-dark` background, `texture: "off"`, empty primitives and tokens. `texture` is `off | soft | strong`; an explicit unknown value answers `400 invalid_payload`. `grid` accepts any valid scene size (4–24 per side; presets 24×16, 24×24, 16×12); the location canvas is checked later when the scene is placed. The first scene — or one replacing a vanished active scene — becomes active. Limits: 200 scenes per table, 300 primitives, 64 tokens, 64 points per polygon/polyline, 256 segments and 32 contours per `path`, 600 points per scene (`arc` = 1; `path` = anchors + 2×A segments, `C` control points are not counted), 1 MiB per scene file.',
      parameters: [paramRef('PartyId')],
      requestBody: jsonBody(ref('SceneCreateRequest')),
      responses: {
        201: jsonResponse('Scene created.', ref('SceneResponse')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`gm_required` or `party_archived`.'),
        404: { $ref: '#/components/responses/NotFound' },
        409: errorResponse('`quota_exceeded` (`limit: scenes | bytes`).'),
        413: errorResponse('The request body is over 8 MiB.'),
      },
    },
  },
  '/api/parties/{id}/scenes/order': {
    put: {
      tags: ['Parties'],
      operationId: 'reorderPartyScenes',
      summary: 'Reorder scenes',
      description:
        'GM only. Persists the scene order used by the GM list (drag and drop). `ids` must contain every scene exactly once; a stale set answers `409 rev_mismatch`. Bumps `scenesRev`.',
      parameters: [paramRef('PartyId')],
      requestBody: jsonBody({
        type: 'object',
        required: ['ids'],
        additionalProperties: false,
        properties: {
          ids: {
            type: 'array',
            maxItems: 200,
            items: {
              type: 'string',
              pattern: '^sc_[0-9A-HJKMNP-TV-Z]{10}$',
            },
          },
        },
      }),
      responses: {
        200: jsonResponse('New order.', ref('SceneListResponse')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`gm_required` or `party_archived`.'),
        404: { $ref: '#/components/responses/NotFound' },
        409: errorResponse('`rev_mismatch` — the scene set changed.'),
      },
    },
  },
  '/api/parties/{id}/scenes/{sceneId}': {
    get: {
      tags: ['Parties'],
      operationId: 'getPartyScene',
      summary: 'One scene, for the GM editor',
      description:
        'GM only. Returns the full scene (schema v12: v8 `arc`, `path` contours L/C/A with `fillRule`, optional `groupId` on primitives and tokens, optional affine `matrix` on shapes and labels, optional `width` (0.1–2) on every shape, plus the required `texture`), including hidden tokens and `portals`: the display payload is a separate server-side allowlist and never reuses this response (portals and groups are GM-only and never appear in the display payload or the player allowlist).',
      parameters: [paramRef('PartyId'), paramRef('SceneId')],
      responses: {
        200: jsonResponse('Scene.', ref('SceneResponse')),
        400: errorResponse('`invalid_id`.'),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`gm_required`.'),
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
    patch: {
      tags: ['Parties'],
      operationId: 'updatePartyScene',
      summary: 'Update a scene',
      description:
        'GM only. Requires `If-Match: <scene.rev>`; a mismatch answers `409 rev_mismatch` with the current revision. Omitted fields keep their values, `primitives`/`tokens`/`portals` replace the whole list, and the merged scene is validated as a whole against scene schema v12 (strict: an explicit `v` different from 12 — including `v: 11` — answers `400`; a smaller grid cannot leave tokens or portals outside; `arc` counts as 1 and a `path` as anchors + 2×A segments toward the 600-point scene budget). `texture` (`off | soft | strong`) is an ordinary scene field: it changes `rev`/`ETag` and an unknown value answers `400 invalid_payload`. `width` (0.1–2 cells, default 0.24) is optional on every shape in scene v12: for walls it sets the flat stroke and the diorama extrusion thickness, for doors and dashed contours the stroke/dash width, and on plain closed fills it is stored without a visible effect. `primitives` carry an optional affine `matrix` on shapes and labels; a matrix is validated strictly (6 finite numbers, `|det| >= 1e-6`, singular values 0.01–100, `|e|,|f| <= 10000`; an explicit identity is normalized away). `tokens` carry an optional `groupId` (`grp_…`): flat token groups, selected and moved together while HP, initiative, `visible`/`showHp` and PC-sheet uniqueness stay per-token; a `groupId` shared by primitives and tokens is `400 invalid_payload`. The v6 `path` form (`points`/`closed`) is rejected, and `path`/`arc` geometry is exact (off-grid) while shapes stay on the 0.5 grid; token `x`/`y` use a 0.25 grid (quarter-cell values are accepted; legacy 0.5 values remain valid). Wall clearance is an editor/GM-RUN placement rule, not a schema error: existing tokens on a wall line load and save; a token whose centre is in front stays visible in cinematic views, and a token on or behind the wall line is covered (D94). Parent (`chapterId`/`locationId`) is changed only through `PUT /scenes/{sceneId}/placement`. Portals are accepted only while the scene is in a location; every `targetSceneId` must exist, not be the scene itself and be in the same location — otherwise `409 layout_conflict` with `code` (`portal_on_non_location` | `portal_target_self` | `portal_target_unknown` | `portal_target_mismatch`). A PATCH without layout-affecting fields (`grid`, `background`, `portals`) skips the layout read and does not load the other scenes. `scenesRev` is a structural revision: a content-only PATCH (`name`, `texture`, `primitives`, `tokens`, `initiative`, `visibleToPlayers`, `grid`/`background` without an auto-fit) updates only the scene file and `scene.rev`, without writing `party.json` or bumping `scenesRev`; an auto-fit or a structural operation (create/delete/order/active scene/chapters/locations/placement) bumps it. `X-DCS-Scene-Save: runtime` marks a GM run-screen save: the scene file is still written atomically with fsync, but `<scene>.json.bak` is not refreshed; the header changes neither rights, `If-Match`, body validation nor quota, and without it the `.bak` behaviour is unchanged.',
      parameters: [paramRef('PartyId'), paramRef('SceneId')],
      requestBody: jsonBody(ref('ScenePatchRequest')),
      responses: {
        200: jsonResponse('Scene updated.', ref('SceneResponse')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`gm_required` or `party_archived`.'),
        404: { $ref: '#/components/responses/NotFound' },
        409: errorResponse(
          '`rev_mismatch`, `quota_exceeded` or `layout_conflict` (`code`: portal/layout problem).',
        ),
        413: errorResponse('The request body is over 8 MiB.'),
        428: errorResponse('`if_match_required`.'),
      },
    },
    delete: {
      tags: ['Parties'],
      operationId: 'deletePartyScene',
      summary: 'Delete a scene',
      description:
        'GM only. Removes incoming portals to the deleted scene from the other scenes of its location in the same operation; the rest of their portals are kept. Removing the active scene moves the display to the oldest remaining scene, or clears it when none is left.',
      parameters: [paramRef('PartyId'), paramRef('SceneId')],
      responses: {
        200: jsonResponse(
          'Scene deleted; active scene state returned.',
          ref('SceneDeleteResponse'),
        ),
        400: errorResponse('`invalid_id`.'),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`gm_required` or `party_archived`.'),
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
  '/api/parties/{id}/scenes/visible': {
    get: {
      tags: ['Parties'],
      operationId: 'listPlayerVisibleScenes',
      summary: 'Scenes the GM opened to players',
      description:
        'Any party member. Returns only scenes with `visibleToPlayers: true` (shape count and `texture`; tokens are never counted or returned in player views), the active scene id when the on-screen scene is opened, and `locations` with `visibleToPlayers: true` (composite maps of all their scenes, without tokens). The players’ Scenes tab is a read-only gallery, not the GM editor.',
      parameters: [paramRef('PartyId')],
      responses: {
        200: jsonResponse('Visible scenes.', ref('PlayerSceneListResponse')),
        400: errorResponse('`invalid_id`.'),
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
  '/api/parties/{id}/scenes/visible/{sceneId}': {
    get: {
      tags: ['Parties'],
      operationId: 'getPlayerVisibleScene',
      summary: 'One scene opened to players',
      description:
        'Any party member. Answers with the public allowlist view of the scene (including `texture`, so the player view matches the TV) with an empty `tokens` list — player views never show tokens. A scene of an open location (`visibleToPlayers: true` on the location) is available even when its own flag is false, so a click on the composite location map opens it. An unopened, unknown or foreign scene answers the same `404`.',
      parameters: [paramRef('PartyId'), paramRef('SceneId')],
      responses: {
        200: jsonResponse('Visible scene.', ref('PlayerSceneResponse')),
        400: errorResponse('`invalid_id`.'),
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
  '/api/parties/{id}/locations/visible/{locationId}': {
    get: {
      tags: ['Parties'],
      operationId: 'getPlayerVisibleLocation',
      summary: 'Composite map of one location opened to players',
      description:
        'Any party member. Returns all scenes of the location (including scenes hidden individually) as a composite map on the location canvas — primitives and placement only; tokens, portals, initiative and uids are never included. A hidden, unknown or foreign location answers the same `404`.',
      parameters: [paramRef('PartyId'), paramRef('LocationId')],
      responses: {
        200: jsonResponse(
          'Composite location map.',
          ref('PlayerLocationResponse'),
        ),
        400: errorResponse('`invalid_id`.'),
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
  '/api/parties/{id}/active-scene': {
    put: {
      tags: ['Parties'],
      operationId: 'setPartyActiveScene',
      summary: 'Choose the scene on the display',
      description:
        'GM only. Sets `activeSceneId` (or clears it with `null`) and bumps the structural `scenesRev`, which the TV invalidation stream carries; the party `rev`/`updatedAt` do not move, so scene switching does not reorder the table list or break an unrelated `If-Match`.',
      parameters: [paramRef('PartyId')],
      requestBody: jsonBody(ref('SceneActiveRequest')),
      responses: {
        200: jsonResponse(
          'Active scene state.',
          ref('SceneActiveStateResponse'),
        ),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`gm_required` or `party_archived`.'),
        404: { $ref: '#/components/responses/NotFound' },
        413: errorResponse('The request body is over 8 MiB.'),
      },
    },
  },
};

/** Толщина обводки/стены: общая для rect/ellipse/polygon/polyline. */
const STROKE_WIDTH = {
  type: 'number',
  minimum: 0.1,
  maximum: 2,
  description:
    'Stroke/extrusion width in cells (0.1–2, step 0.05 in the editor); default 0.24 (door without width — 0.2). Scene v12 allows it on every shape (since v11) (rect, ellipse, polygon, polyline, arc, path): it is visible on walls/doors and dashed contours; a plain closed fill stores it without a visible effect.',
};

export const sceneSchemas = {
  ...sceneCurveSchemas,
  ...sceneTextureSchemas,
  SceneGrid: {
    type: 'object',
    required: ['cols', 'rows', 'unit', 'size'],
    description:
      'Abstract grid. `size` is the cell size in `unit` (5 ft, 2 m); `cols` is 4–24 and `rows` is 4–24 (the default and the location-scene presets are 24×16, 24×24 and 16×12; the scene must fit the location canvas).',
    properties: {
      cols: { type: 'integer', minimum: 4, maximum: 24 },
      rows: { type: 'integer', minimum: 4, maximum: 24 },
      unit: { type: 'string', enum: ['ft', 'm'] },
      size: { type: 'integer', minimum: 1, maximum: 100 },
    },
    additionalProperties: false,
  },
  ScenePoint: {
    type: 'object',
    required: ['x', 'y'],
    description:
      'Point in cells. Shapes and labels snap to 0.5 and tokens to 0.25 (legacy 0.5 token values remain valid) and stay inside the grid; `path` contour `start` and segment endpoints are exact (off-grid) but stay inside the grid, and `C` control points may overhang it slightly.',
    properties: {
      x: { type: 'number', minimum: 0 },
      y: { type: 'number', minimum: 0 },
    },
    additionalProperties: false,
  },
  SceneMatrix: {
    type: 'array',
    minItems: 6,
    maxItems: 6,
    items: { type: 'number' },
    description:
      "Scene v8 affine transform `[a, b, c, d, e, f]` (SVG `matrix(a b c d e f)`): `x' = a·x + c·y + e`, `y' = b·x + d·y + f`. Maps a primitive’s local geometry to world cells; absent = identity. An explicit identity is accepted and normalized away; values are rounded to 1e-6. Strict: exactly 6 finite numbers, `|det| >= 1e-6`, singular values 0.01–100, `|e|,|f| <= 10000`; `det < 0` (reflection) is allowed. World bounds (the scene canvas) are validated separately; tokens, portals and the scene itself never carry a matrix.",
  },
  ScenePrimitive: {
    description:
      'A vector primitive. Geometry is `rect | ellipse | polygon | polyline | arc | path`; `role` is the surface meaning (`floor|wall|door|water|hazard|decor`). `opacity` is 0.05–1. `arc` is a parametric elliptical arc (`SceneArc`); `path` is one or more contours of L/C/A segments with `fillRule: "evenodd"` (`ScenePath`); the v6 `path` form (`points`/`closed`) is no longer accepted. `polygon` may carry `holes` (inner rings rendered with evenodd); scene v12 allows `width` (since v11; 0.1–2 cells, default 0.24) on every shape and adds `wallMode` on closed walls: `rect`, `ellipse`, `polygon`, `polyline`, open or closed `arc` and any `path` (it strokes walls/doors and dashed contours; a plain closed fill stores it without a visible effect). `arc` and `path` geometry is exact (off-grid), while rect/ellipse/polygon/polyline/label stay on the 0.5 grid. Scene v8 adds an optional affine `matrix` (`SceneMatrix`) on every shape and label; local geometry is unchanged and the matrix maps it into world cells (absent = identity). Shape and label primitives may carry an optional `groupId` (`grp_…`) that groups them for move/cut operations; groups are homogeneous — the same `groupId` never appears on both primitives and tokens (flat token groups use the same field on `SceneToken`). Labels are a separate geometry `kind: "label"` with text. Arrays are rendered bottom-up, so their order is the z-order.',
    oneOf: [
      {
        type: 'object',
        required: ['id', 'kind', 'role', 'opacity', 'x', 'y', 'w', 'h'],
        properties: {
          id: {
            type: 'string',
            pattern: '^sp_[0-9A-HJKMNP-TV-Z]{10}$',
          },
          kind: { type: 'string', enum: ['rect'] },
          role: ref('ScenePrimitiveRole'),
          opacity: { type: 'number', minimum: 0.05, maximum: 1 },
          x: { type: 'number', minimum: 0 },
          y: { type: 'number', minimum: 0 },
          w: { type: 'number', minimum: 0.5 },
          h: { type: 'number', minimum: 0.5 },
          label: { type: 'string', maxLength: 80 },
          dash: {
            type: 'boolean',
            description: 'Dashed contour (any shape, not only polylines).',
          },
          dashSpacing: {
            type: 'number',
            minimum: 1,
            maximum: 10,
            description: 'Dash gap in line widths; default 2.',
          },
          width: STROKE_WIDTH,
          wallMode: WALL_MODE,
          groupId: ref('SceneGroupId'),
          matrix: ref('SceneMatrix'),
        },
        additionalProperties: false,
      },
      {
        type: 'object',
        required: ['id', 'kind', 'role', 'opacity', 'cx', 'cy', 'rx', 'ry'],
        properties: {
          id: {
            type: 'string',
            pattern: '^sp_[0-9A-HJKMNP-TV-Z]{10}$',
          },
          kind: { type: 'string', enum: ['ellipse'] },
          role: ref('ScenePrimitiveRole'),
          opacity: { type: 'number', minimum: 0.05, maximum: 1 },
          cx: { type: 'number', minimum: 0 },
          cy: { type: 'number', minimum: 0 },
          rx: { type: 'number', minimum: 0.5 },
          ry: { type: 'number', minimum: 0.5 },
          label: { type: 'string', maxLength: 80 },
          dash: {
            type: 'boolean',
            description: 'Dashed contour (any shape, not only polylines).',
          },
          dashSpacing: {
            type: 'number',
            minimum: 1,
            maximum: 10,
            description: 'Dash gap in line widths; default 2.',
          },
          width: STROKE_WIDTH,
          wallMode: WALL_MODE,
          groupId: ref('SceneGroupId'),
          matrix: ref('SceneMatrix'),
        },
        additionalProperties: false,
      },
      {
        type: 'object',
        required: ['id', 'kind', 'role', 'opacity', 'points'],
        description:
          'Polygon (at least 3 points) or polyline (at least 2 points) on the 0.5 grid. `holes` is allowed on `polygon` only; since scene v11 `width` (0.1–2 cells, default 0.24) is allowed on both `polygon` and `polyline` — it strokes walls/doors and dashed contours; a plain closed polygon fill stores it without a visible effect.',
        properties: {
          id: {
            type: 'string',
            pattern: '^sp_[0-9A-HJKMNP-TV-Z]{10}$',
          },
          kind: { type: 'string', enum: ['polygon', 'polyline'] },
          role: ref('ScenePrimitiveRole'),
          opacity: { type: 'number', minimum: 0.05, maximum: 1 },
          points: {
            type: 'array',
            minItems: 2,
            maxItems: 64,
            items: ref('ScenePoint'),
          },
          holes: {
            type: 'array',
            description:
              'Inner rings (holes) of a `polygon`: up to 64 rings of 3–64 snapped points, rendered with fill-rule evenodd. Allowed on `polygon` only; `holes` on `polyline`/`arc`/`path` answers `400 invalid_payload`.',
            maxItems: 64,
            items: {
              type: 'array',
              minItems: 3,
              maxItems: 64,
              items: ref('ScenePoint'),
            },
          },
          label: { type: 'string', maxLength: 80 },
          width: STROKE_WIDTH,
          wallMode: WALL_MODE,
          dash: {
            type: 'boolean',
            description: 'Dashed contour (any shape, not only polylines).',
          },
          dashSpacing: {
            type: 'number',
            minimum: 1,
            maximum: 10,
            description: 'Dash gap in line widths; default 2.',
          },
          groupId: ref('SceneGroupId'),
          matrix: ref('SceneMatrix'),
        },
        allOf: [
          {
            if: {
              properties: { kind: { const: 'polygon' } },
              required: ['kind'],
            },
            then: { properties: { points: { minItems: 3 } } },
          },
          {
            if: {
              properties: { kind: { const: 'polyline' } },
              required: ['kind'],
            },
            then: { not: { required: ['holes'] } },
          },
        ],
        additionalProperties: false,
      },
      ref('SceneArc'),
      ref('ScenePath'),
      {
        type: 'object',
        required: ['id', 'kind', 'x', 'y', 'text', 'opacity'],
        properties: {
          id: {
            type: 'string',
            pattern: '^sp_[0-9A-HJKMNP-TV-Z]{10}$',
          },
          kind: { type: 'string', enum: ['label'] },
          x: { type: 'number', minimum: 0 },
          y: { type: 'number', minimum: 0 },
          text: { type: 'string', minLength: 1, maxLength: 80 },
          opacity: { type: 'number', minimum: 0.05, maximum: 1 },
          size: {
            type: 'number',
            minimum: 0.5,
            maximum: 3,
            description: 'Label text scale; default 1.',
          },
          groupId: ref('SceneGroupId'),
          matrix: ref('SceneMatrix'),
        },
        additionalProperties: false,
      },
    ],
  },
  SceneGroupId: {
    type: 'string',
    pattern: '^grp_[0-9A-HJKMNP-TV-Z]{10}$',
    description:
      'Group id shared by primitives that move and cut together, or by tokens that are selected and moved together (scene v10). Generated by the editor. A group is flat and homogeneous: the same `groupId` never appears on both primitives and tokens; token groups never contain primitives, and HP/initiative/visibility remain per-token. Token groups are GM-side only and never enter the display/player payload.',
  },
  ScenePrimitiveRole: {
    type: 'string',
    enum: ['floor', 'wall', 'door', 'water', 'hazard', 'decor'],
  },
  SceneToken: {
    type: 'object',
    required: ['id', 'kind', 'label', 'x', 'y', 'size', 'visible', 'showHp'],
    description:
      'A token on the map. `visible: false` keeps it in the GM editor only; the display payload filters it out on the server. `showHp` defaults to true for PC and false for NPC/enemy. `manualVitals` is the manual HP band for a token without a linked sheet: it is shown only with `showHp: true` and no `characterId`; a linked sheet’s vitals take precedence. Scene v10 adds an optional `groupId` (`grp_…`): flat token groups are selected and moved together while HP, initiative, visibility, PC-sheet uniqueness and the token stack stay per-token; a `groupId` shared with primitives is rejected, and the field never leaves for the TV/player payload. `x`/`y` are the top-left corner on a 0.25-cell grid (legacy 0.5 values remain valid); walls block token placement in the editor/GM-RUN, not in the schema (D94).',
    properties: {
      id: {
        type: 'string',
        pattern: '^tk_[0-9A-HJKMNP-TV-Z]{10}$',
      },
      kind: { type: 'string', enum: ['pc', 'npc', 'enemy'] },
      memberId: {
        type: 'string',
        pattern: '^m_[0-9A-HJKMNP-TV-Z]{10}$',
        description: 'PC token owner; must belong to the party.',
      },
      characterId: {
        type: 'string',
        pattern: '^[A-Za-z0-9_-]{1,64}$',
        description:
          'Sheet id; the display payload returns a summary, never the full sheet.',
      },
      label: { type: 'string', minLength: 1, maxLength: 80 },
      x: { type: 'number', minimum: 0 },
      y: { type: 'number', minimum: 0 },
      size: { type: 'integer', enum: [1, 2, 3] },
      visible: { type: 'boolean' },
      showHp: { type: 'boolean' },
      manualVitals: ref('SceneTokenManualVitals'),
      opacity: { type: 'number', minimum: 0.05, maximum: 1 },
      groupId: ref('SceneGroupId'),
    },
    additionalProperties: false,
  },
  SceneTokenManualVitals: {
    type: 'object',
    required: ['current', 'max'],
    description:
      'Manual vitals of a token not linked to a sheet (`characterId` absent): integer `current` 0–9999 and integer `max` 1–9999 with `current <= max`. The TV and GM screens show them only with `showHp: true`; a linked sheet’s vitals take precedence. `current <= max` is enforced by server validation (JSON Schema has no cross-field comparison).',
    properties: {
      current: {
        type: 'integer',
        minimum: 0,
        maximum: 9999,
        description:
          'Current manual HP; integer 0–9999, not greater than `max`.',
      },
      max: {
        type: 'integer',
        minimum: 1,
        maximum: 9999,
        description: 'Maximum manual HP; integer 1–9999.',
      },
    },
    additionalProperties: false,
  },
  SceneInitiativeEntry: {
    type: 'object',
    required: ['tokenId', 'value'],
    properties: {
      tokenId: { type: 'string', pattern: '^tk_[0-9A-HJKMNP-TV-Z]{10}$' },
      value: { type: 'integer', minimum: -999, maximum: 999 },
    },
    additionalProperties: false,
  },
  SceneInitiative: {
    type: 'object',
    required: ['enabled', 'round', 'turnTokenId', 'entries'],
    description:
      'Per-scene turn tracker. `enabled: false` hides it on the TV without losing values; entries reference tokens of this scene and are filtered to visible tokens by the public payload.',
    properties: {
      enabled: { type: 'boolean' },
      round: { type: 'integer', minimum: 1, maximum: 999 },
      turnTokenId: {
        oneOf: [
          { type: 'string', pattern: '^tk_[0-9A-HJKMNP-TV-Z]{10}$' },
          { type: 'null' },
        ],
      },
      entries: {
        type: 'array',
        maxItems: 64,
        items: ref('SceneInitiativeEntry'),
      },
    },
    additionalProperties: false,
  },
  ScenePortal: {
    type: 'object',
    required: ['id', 'targetSceneId', 'x', 'y'],
    description:
      'A manual transition (portal) from this scene to another scene of the same location. GM-only: rendered in the editor and GM run screen, never in the display payload or the player allowlist. `x`/`y` snap to 0.5 inside the scene grid; `label` is trimmed to 1–80 characters. Up to 20 portals per scene. Only location scenes (`locationId`) may have portals; the target must exist, differ from the scene and be in the same location (enforced by the layout service).',
    properties: {
      id: {
        type: 'string',
        pattern: '^po_[0-9A-HJKMNP-TV-Z]{10}$',
      },
      targetSceneId: {
        type: 'string',
        pattern: '^sc_[0-9A-HJKMNP-TV-Z]{10}$',
        description: 'Target scene in the same location; not the scene itself.',
      },
      x: { type: 'number', minimum: 0 },
      y: { type: 'number', minimum: 0 },
      label: { type: 'string', minLength: 1, maxLength: 80 },
    },
    additionalProperties: false,
  },
  SceneView: {
    type: 'object',
    description:
      'Scene schema v12: v8 geometry (`arc`, `path` contours L/C/A, `fillRule`, optional affine `matrix`), required `texture` (`off` — no patterns, `soft`/`strong` — procedural surface patterns), flat homogeneous groups (`groupId` on primitives or, since v10, on tokens; never mixed), `width` (0.1–2) on every shape, and `wallMode` on closed walls since v12.',
    required: [
      'v',
      'id',
      'name',
      'grid',
      'background',
      'texture',
      'primitives',
      'tokens',
      'visibleToPlayers',
      'rev',
      'createdAt',
      'updatedAt',
    ],
    properties: {
      v: { type: 'integer', enum: [12] },
      id: { type: 'string', pattern: '^sc_[0-9A-HJKMNP-TV-Z]{10}$' },
      name: { type: 'string', minLength: 1, maxLength: 80 },
      grid: ref('SceneGrid'),
      background: {
        type: 'string',
        enum: ['stone-dark', 'paper', 'none'],
      },
      texture: ref('SceneTexture'),
      primitives: {
        type: 'array',
        maxItems: 300,
        items: ref('ScenePrimitive'),
      },
      tokens: {
        type: 'array',
        maxItems: 64,
        items: ref('SceneToken'),
      },
      visibleToPlayers: {
        type: 'boolean',
        description:
          'Whether the players’ Scenes tab lists this scene (default false).',
      },
      chapterId: {
        type: 'string',
        pattern: '^ch_[0-9A-HJKMNP-TV-Z]{10}$',
        description:
          'Chapter of a single scene; absent for location scenes and parentless scenes.',
      },
      locationId: {
        type: 'string',
        pattern: '^loc_[0-9A-HJKMNP-TV-Z]{10}$',
        description: 'Location of the scene; absent for single scenes.',
      },
      portals: {
        type: 'array',
        maxItems: 20,
        items: ref('ScenePortal'),
        description:
          'Manual transitions to other scenes of the same location (GM only). Absent when empty; only location scenes may carry portals.',
      },
      initiative: ref('SceneInitiative'),
      rev: { type: 'integer', minimum: 1 },
      createdAt: { type: 'string', format: 'date-time' },
      updatedAt: { type: 'string', format: 'date-time' },
    },
    additionalProperties: false,
  },
  SceneSummaryView: {
    type: 'object',
    required: [
      'id',
      'name',
      'grid',
      'background',
      'texture',
      'rev',
      'createdAt',
      'updatedAt',
      'primitiveCount',
      'tokenCount',
      'visibleTokenCount',
      'active',
      'visibleToPlayers',
    ],
    properties: {
      id: { type: 'string', pattern: '^sc_[0-9A-HJKMNP-TV-Z]{10}$' },
      name: { type: 'string' },
      grid: ref('SceneGrid'),
      background: {
        type: 'string',
        enum: ['stone-dark', 'paper', 'none'],
      },
      texture: ref('SceneTexture'),
      rev: { type: 'integer', minimum: 1 },
      createdAt: { type: 'string', format: 'date-time' },
      updatedAt: { type: 'string', format: 'date-time' },
      primitiveCount: { type: 'integer', minimum: 0 },
      tokenCount: { type: 'integer', minimum: 0 },
      visibleTokenCount: { type: 'integer', minimum: 0 },
      active: {
        type: 'boolean',
        description: 'This scene is the one shown on the TV screen.',
      },
      visibleToPlayers: {
        type: 'boolean',
        description: 'The scene is listed in the players’ Scenes tab.',
      },
      chapterId: {
        type: 'string',
        pattern: '^ch_[0-9A-HJKMNP-TV-Z]{10}$',
        description: 'Chapter of a single scene.',
      },
      locationId: {
        type: 'string',
        pattern: '^loc_[0-9A-HJKMNP-TV-Z]{10}$',
        description: 'Location of the scene.',
      },
    },
    additionalProperties: false,
  },
  SceneListResponse: {
    type: 'object',
    required: [
      'success',
      'scenes',
      'chapters',
      'locations',
      'activeSceneId',
      'scenesRev',
    ],
    properties: {
      success: { type: 'boolean' },
      scenes: { type: 'array', items: ref('SceneSummaryView') },
      chapters: { type: 'array', items: ref('ChapterView') },
      locations: { type: 'array', items: ref('LocationView') },
      activeSceneId: {
        oneOf: [
          { type: 'string', pattern: '^sc_[0-9A-HJKMNP-TV-Z]{10}$' },
          { type: 'null' },
        ],
      },
      scenesRev: { type: 'integer', minimum: 0 },
    },
    additionalProperties: false,
  },
  SceneResponse: {
    type: 'object',
    required: ['success', 'scene'],
    properties: {
      success: { type: 'boolean' },
      scene: ref('SceneView'),
    },
    additionalProperties: false,
  },
  SceneCreateRequest: {
    type: 'object',
    required: ['name'],
    description:
      'A new scene starts empty and without a parent or portals, with `texture: "off"` unless explicitly set. `grid` accepts any valid scene size (presets 24×16, 24×24, 16×12); it is not tied to a location until placement. Portals are set with `PATCH /scenes/{sceneId}` after the scene is placed in a location; `portals` in the create body answers `400 invalid_payload`.',
    properties: {
      name: { type: 'string', minLength: 1, maxLength: 80 },
      grid: ref('SceneGrid'),
      background: {
        type: 'string',
        enum: ['stone-dark', 'paper', 'none'],
      },
      texture: ref('SceneTexture'),
    },
    additionalProperties: false,
  },
  ScenePatchRequest: {
    type: 'object',
    description:
      'Omitted fields keep their values; `primitives`, `tokens` and `portals` replace the whole list (`portals: []` clears them). Requires `If-Match: <scene.rev>`. A content-only PATCH writes the scene and moves `scene.rev` without writing `party.json` or `scenesRev`; an auto-fit or a structural operation bumps `scenesRev`. `texture` (`off | soft | strong`) changes the surface texture and bumps `rev`/`ETag`; an unknown value answers `400 invalid_payload`. `primitives` may include `arc`, `path` contours (L/C/A segments, `fillRule`), `groupId`, `wallMode` on closed walls, the scene-v12 `width` (0.1–2 cells on any shape; walls/door and dashed contours render it, plain closed fills store it), and the scene-v8 affine `matrix`; the v6 `path` form (`points`/`closed`) is rejected. `tokens` may carry `groupId` (v10 flat token groups) but not `matrix`; a `groupId` shared by primitives and tokens, an invalid group id or an unknown group reference answers `400 invalid_payload`.',
    properties: {
      v: {
        type: 'integer',
        enum: [12],
        description:
          'Optional schema version; when present it must be 12 (a v11 or other version answers 400).',
      },
      name: { type: 'string', minLength: 1, maxLength: 80 },
      grid: ref('SceneGrid'),
      background: {
        type: 'string',
        enum: ['stone-dark', 'paper', 'none'],
      },
      texture: ref('SceneTexture'),
      primitives: {
        type: 'array',
        maxItems: 300,
        items: ref('ScenePrimitive'),
      },
      tokens: {
        type: 'array',
        maxItems: 64,
        items: ref('SceneToken'),
      },
      portals: {
        type: 'array',
        maxItems: 20,
        items: ref('ScenePortal'),
        description:
          'Replaces all portals; empty array clears them. Only for scenes with `locationId`; targets must exist in the same location.',
      },
      visibleToPlayers: { type: 'boolean' },
      initiative: ref('SceneInitiative'),
    },
    additionalProperties: false,
  },
  SceneActiveRequest: {
    type: 'object',
    required: ['sceneId'],
    description:
      'The scene shown on the display; `null` leaves the screen empty.',
    properties: {
      sceneId: {
        oneOf: [
          { type: 'string', pattern: '^sc_[0-9A-HJKMNP-TV-Z]{10}$' },
          { type: 'null' },
        ],
      },
    },
    additionalProperties: false,
  },
  SceneActiveStateResponse: {
    type: 'object',
    required: ['success', 'activeSceneId', 'scenesRev'],
    properties: {
      success: { type: 'boolean' },
      activeSceneId: {
        oneOf: [
          { type: 'string', pattern: '^sc_[0-9A-HJKMNP-TV-Z]{10}$' },
          { type: 'null' },
        ],
      },
      scenesRev: {
        type: 'integer',
        minimum: 0,
        description:
          'Structural revision of the scene set and layout; content edits move only `scene.rev` and do not bump it. Scene edits do not move the party `rev`.',
      },
    },
    additionalProperties: false,
  },
  SceneDeleteResponse: {
    type: 'object',
    required: ['success', 'activeSceneId', 'scenesRev'],
    properties: {
      success: { type: 'boolean' },
      activeSceneId: {
        oneOf: [
          { type: 'string', pattern: '^sc_[0-9A-HJKMNP-TV-Z]{10}$' },
          { type: 'null' },
        ],
      },
      scenesRev: { type: 'integer', minimum: 0 },
    },
    additionalProperties: false,
  },
};
