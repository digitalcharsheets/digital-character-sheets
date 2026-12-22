import {
  errorResponse,
  jsonBody,
  jsonResponse,
  paramRef,
  ref,
} from './helpers';

const chapterIdPattern = '^ch_[0-9A-HJKMNP-TV-Z]{10}$';
export const locationIdPattern = '^loc_[0-9A-HJKMNP-TV-Z]{10}$';
export const locationGrid = {
  type: 'object',
  required: ['unit', 'size'],
  properties: {
    unit: { type: 'string', enum: ['ft', 'm'] },
    size: { type: 'integer', minimum: 1, maximum: 100 },
  },
  additionalProperties: false,
} as const;

/** Холст локации: ширина/высота в клетках; сцена обязана в него влезать. */
export const locationCanvasSize = {
  type: 'integer',
  minimum: 8,
  maximum: 480,
} as const;

const layoutWriteResponses = {
  400: { $ref: '#/components/responses/BadRequest' },
  401: { $ref: '#/components/responses/Unauthorized' },
  403: errorResponse('`gm_required` or `party_archived`.'),
  404: { $ref: '#/components/responses/NotFound' },
  409: errorResponse(
    '`rev_mismatch` (stale `If-Match`), `layout_conflict` (`code`), `quota_exceeded` or `broken_reference`.',
  ),
  413: errorResponse('The request body is over 8 MiB.'),
  428: errorResponse('`if_match_required`.'),
} as const;

const layoutReadResponses = {
  400: { $ref: '#/components/responses/BadRequest' },
  401: { $ref: '#/components/responses/Unauthorized' },
  403: errorResponse('`gm_required`.'),
  404: { $ref: '#/components/responses/NotFound' },
} as const;

/**
 * ─── LANDMARK: OPENAPI LAYOUT ────────────────────────────────────────────
 * Главы, локации и расстановка сцен: библиотека мастера поверх сцен.
 * `If-Match` у мутаций несёт `scenesRev`, а не `rev` стола; тела и ответы
 * описаны отдельно от `scene.ts`, чтобы контракт сцен не разрастался.
 */
export const layoutPaths = {
  '/api/parties/{id}/chapters': {
    post: {
      tags: ['Parties'],
      operationId: 'createPartyChapter',
      summary: 'Create a chapter',
      description:
        'GM only. Requires `If-Match: <scenesRev>`. Adds a chapter at the end unless `order` is given; bumps `scenesRev`.',
      parameters: [paramRef('PartyId')],
      requestBody: jsonBody(ref('ChapterCreateRequest')),
      responses: {
        201: jsonResponse('Chapter created.', ref('ChapterResponse')),
        ...layoutWriteResponses,
      },
    },
  },
  '/api/parties/{id}/chapters/order': {
    put: {
      tags: ['Parties'],
      operationId: 'reorderPartyChapters',
      summary: 'Reorder chapters',
      description:
        'GM only. Requires `If-Match: <scenesRev>`. `ids` must list every chapter exactly once; `order` becomes the index. Bumps `scenesRev`.',
      parameters: [paramRef('PartyId')],
      requestBody: jsonBody(ref('ChapterOrderRequest')),
      responses: {
        200: jsonResponse('New order.', ref('ChaptersResponse')),
        ...layoutWriteResponses,
      },
    },
  },
  '/api/parties/{id}/chapters/{chapterId}': {
    patch: {
      tags: ['Parties'],
      operationId: 'updatePartyChapter',
      summary: 'Rename a chapter',
      description:
        'GM only. Requires `If-Match: <scenesRev>`. Renames the chapter; order and membership stay. Bumps `scenesRev`.',
      parameters: [paramRef('PartyId'), paramRef('ChapterId')],
      requestBody: jsonBody(ref('ChapterUpdateRequest')),
      responses: {
        200: jsonResponse('Chapter updated.', ref('ChapterResponse')),
        ...layoutWriteResponses,
      },
    },
    delete: {
      tags: ['Parties'],
      operationId: 'deletePartyChapter',
      summary: 'Delete an empty chapter',
      description:
        'GM only. Requires `If-Match: <scenesRev>`. Only an empty chapter (no locations and no single scenes) can be deleted; otherwise `409 chapter_not_empty`. Bumps `scenesRev`.',
      parameters: [paramRef('PartyId'), paramRef('ChapterId')],
      responses: {
        200: jsonResponse(
          'Chapter deleted; revision returned.',
          ref('ChapterDeleteResponse'),
        ),
        ...layoutWriteResponses,
      },
    },
  },
  '/api/parties/{id}/locations': {
    post: {
      tags: ['Parties'],
      operationId: 'createPartyLocation',
      summary: 'Create a location',
      description:
        'GM only. Requires `If-Match: <scenesRev>`. A location belongs to one chapter and owns the shared `grid.unit`/`grid.size`, `background` and the `cols`×`rows` canvas; defaults are 1 m cells, `stone-dark` and a 48×32 canvas (presets 48×32, 72×48). `cols`/`rows` are integers 8–480. Bumps `scenesRev`.',
      parameters: [paramRef('PartyId')],
      requestBody: jsonBody(ref('LocationCreateRequest')),
      responses: {
        201: jsonResponse('Location created.', ref('LocationResponse')),
        ...layoutWriteResponses,
      },
    },
  },
  '/api/parties/{id}/locations/order': {
    put: {
      tags: ['Parties'],
      operationId: 'reorderPartyLocations',
      summary: 'Reorder locations',
      description:
        'GM only. Requires `If-Match: <scenesRev>`. `ids` must list every location exactly once; `order` becomes the index. Bumps `scenesRev`.',
      parameters: [paramRef('PartyId')],
      requestBody: jsonBody(ref('LocationOrderRequest')),
      responses: {
        200: jsonResponse('New order.', ref('LocationsResponse')),
        ...layoutWriteResponses,
      },
    },
  },
  '/api/parties/{id}/locations/{locationId}': {
    patch: {
      tags: ['Parties'],
      operationId: 'updatePartyLocation',
      summary: 'Update a location',
      description:
        'GM only. Requires `If-Match: <scenesRev>`. Changes name, shared grid, background and/or the `cols`×`rows` canvas (integers 8–480). Changing grid/background while scenes are placed needs `applyToScenes: true`; otherwise `409 layout_conflict` with `grid_mismatch`/`background_mismatch`. With `applyToScenes`, matching scene files are rewritten synchronously and their portals are preserved (only `unit`/`size` and background change). Resizing the canvas never rewrites scenes and needs no `applyToScenes`; shrinking it below a placed scene answers `409 layout_conflict` with `code: scene_out_of_canvas`. Bumps `scenesRev`.',
      parameters: [paramRef('PartyId'), paramRef('LocationId')],
      requestBody: jsonBody(ref('LocationUpdateRequest')),
      responses: {
        200: jsonResponse('Location updated.', ref('LocationResponse')),
        ...layoutWriteResponses,
      },
    },
    delete: {
      tags: ['Parties'],
      operationId: 'deletePartyLocation',
      summary: 'Delete a location, keeping its scenes',
      description:
        'GM only. Requires `If-Match: <scenesRev>`. Scenes of the location become single scenes in its chapter (`locationId` removed, `chapterId` set) and lose their portals (portals exist only between scenes of one location); deletion never deletes scenes. Bumps `scenesRev`.',
      parameters: [paramRef('PartyId'), paramRef('LocationId')],
      responses: {
        200: jsonResponse(
          'Location deleted; scenes detached.',
          ref('LocationDeleteResponse'),
        ),
        ...layoutWriteResponses,
      },
    },
  },
  '/api/parties/{id}/scenes/{sceneId}/placement': {
    put: {
      tags: ['Parties'],
      operationId: 'placePartyScene',
      summary: 'Place a scene in a chapter or location',
      description:
        "GM only. Requires `If-Match: <scenesRev>`. `chapter` makes it a single scene in a chapter, `location` places it at integer cell `x`,`y` (scene grid unit/size and background must match the location; the scene must fit the location canvas: `x + cols <= location.cols` and `y + rows <= location.rows`), `none` leaves it without a parent. A scene cannot be in a chapter and a location at once. Moving into another location uses the supplied position; a scene outside the canvas answers `409 layout_conflict` (`scene_out_of_canvas`), overlapping rectangles answer `409 layout_conflict` (`placement_overlap`). Leaving a location (to a chapter, to `none` or to another location) removes the moved scene's own portals and the incoming portals to it from its old location neighbours in the same operation; moving within the same location keeps portals. Bumps `scenesRev`.",
      parameters: [paramRef('PartyId'), paramRef('SceneId')],
      requestBody: jsonBody(ref('PlacementRequest')),
      responses: {
        200: jsonResponse('Scene placed.', ref('PlacementResponse')),
        ...layoutWriteResponses,
      },
    },
  },
};

export const layoutSchemas = {
  ChapterView: {
    type: 'object',
    required: ['id', 'name', 'order', 'createdAt', 'updatedAt'],
    properties: {
      id: { type: 'string', pattern: chapterIdPattern },
      name: { type: 'string', minLength: 1, maxLength: 80 },
      order: { type: 'integer', minimum: 0 },
      createdAt: { type: 'string', format: 'date-time' },
      updatedAt: { type: 'string', format: 'date-time' },
    },
    additionalProperties: false,
  },
  LocationScenePlacementView: {
    type: 'object',
    required: ['sceneId', 'x', 'y'],
    properties: {
      sceneId: { type: 'string', pattern: '^sc_[0-9A-HJKMNP-TV-Z]{10}$' },
      x: { type: 'integer', minimum: 0 },
      y: { type: 'integer', minimum: 0 },
    },
    additionalProperties: false,
  },
  LocationView: {
    type: 'object',
    required: [
      'id',
      'chapterId',
      'name',
      'order',
      'cols',
      'rows',
      'grid',
      'background',
      'visibleToPlayers',
      'scenes',
      'createdAt',
      'updatedAt',
    ],
    properties: {
      id: { type: 'string', pattern: locationIdPattern },
      chapterId: { type: 'string', pattern: chapterIdPattern },
      name: { type: 'string', minLength: 1, maxLength: 80 },
      order: { type: 'integer', minimum: 0 },
      cols: locationCanvasSize,
      rows: locationCanvasSize,
      grid: locationGrid,
      background: { type: 'string', enum: ['stone-dark', 'paper', 'none'] },
      visibleToPlayers: {
        type: 'boolean',
        description:
          'Location is visible to players (party v5): composite map of all its scenes without tokens/portals.',
      },
      scenes: {
        type: 'array',
        maxItems: 20,
        items: ref('LocationScenePlacementView'),
      },
      createdAt: { type: 'string', format: 'date-time' },
      updatedAt: { type: 'string', format: 'date-time' },
    },
    additionalProperties: false,
  },
  ChapterCreateRequest: {
    type: 'object',
    required: ['name'],
    properties: {
      name: { type: 'string', minLength: 1, maxLength: 80 },
      order: { type: 'integer', minimum: 0 },
    },
    additionalProperties: false,
  },
  ChapterUpdateRequest: {
    type: 'object',
    required: ['name'],
    properties: { name: { type: 'string', minLength: 1, maxLength: 80 } },
    additionalProperties: false,
  },
  ChapterOrderRequest: {
    type: 'object',
    required: ['ids'],
    properties: {
      ids: {
        type: 'array',
        maxItems: 50,
        items: { type: 'string', pattern: chapterIdPattern },
      },
    },
    additionalProperties: false,
  },
  LocationCreateRequest: {
    type: 'object',
    required: ['chapterId', 'name'],
    properties: {
      chapterId: { type: 'string', pattern: chapterIdPattern },
      name: { type: 'string', minLength: 1, maxLength: 80 },
      cols: locationCanvasSize,
      rows: locationCanvasSize,
      grid: locationGrid,
      background: { type: 'string', enum: ['stone-dark', 'paper', 'none'] },
      visibleToPlayers: { type: 'boolean' },
    },
    additionalProperties: false,
  },
  LocationUpdateRequest: {
    type: 'object',
    description:
      'At least one of `name`, `grid`, `background`, `cols`, `rows`, `visibleToPlayers`. Changing shared grid/background while scenes are placed requires `applyToScenes: true`; resizing the canvas does not, and shrinking it below a placed scene answers `409 layout_conflict` (`scene_out_of_canvas`).',
    properties: {
      name: { type: 'string', minLength: 1, maxLength: 80 },
      cols: locationCanvasSize,
      rows: locationCanvasSize,
      grid: locationGrid,
      background: { type: 'string', enum: ['stone-dark', 'paper', 'none'] },
      visibleToPlayers: { type: 'boolean' },
      applyToScenes: { type: 'boolean' },
    },
    additionalProperties: false,
  },
  LocationOrderRequest: {
    type: 'object',
    required: ['ids'],
    properties: {
      ids: {
        type: 'array',
        maxItems: 30,
        items: { type: 'string', pattern: locationIdPattern },
      },
    },
    additionalProperties: false,
  },
  PlacementChapterRequest: {
    type: 'object',
    required: ['kind', 'chapterId'],
    properties: {
      kind: { type: 'string', enum: ['chapter'] },
      chapterId: { type: 'string', pattern: chapterIdPattern },
    },
    additionalProperties: false,
  },
  PlacementLocationRequest: {
    type: 'object',
    required: ['kind', 'locationId', 'x', 'y'],
    properties: {
      kind: { type: 'string', enum: ['location'] },
      locationId: { type: 'string', pattern: locationIdPattern },
      x: { type: 'integer', minimum: 0 },
      y: { type: 'integer', minimum: 0 },
    },
    additionalProperties: false,
  },
  PlacementNoneRequest: {
    type: 'object',
    required: ['kind'],
    properties: { kind: { type: 'string', enum: ['none'] } },
    additionalProperties: false,
  },
  PlacementRequest: {
    oneOf: [
      ref('PlacementChapterRequest'),
      ref('PlacementLocationRequest'),
      ref('PlacementNoneRequest'),
    ],
  },
  ChapterResponse: {
    type: 'object',
    required: ['success', 'chapter', 'scenesRev'],
    properties: {
      success: { type: 'boolean' },
      chapter: ref('ChapterView'),
      scenesRev: { type: 'integer', minimum: 0 },
    },
    additionalProperties: false,
  },
  ChaptersResponse: {
    type: 'object',
    required: ['success', 'chapters', 'scenesRev'],
    properties: {
      success: { type: 'boolean' },
      chapters: { type: 'array', items: ref('ChapterView') },
      scenesRev: { type: 'integer', minimum: 0 },
    },
    additionalProperties: false,
  },
  ChapterDeleteResponse: {
    type: 'object',
    required: ['success', 'scenesRev'],
    properties: {
      success: { type: 'boolean' },
      scenesRev: { type: 'integer', minimum: 0 },
    },
    additionalProperties: false,
  },
  LocationResponse: {
    type: 'object',
    required: ['success', 'location', 'scenesRev'],
    properties: {
      success: { type: 'boolean' },
      location: ref('LocationView'),
      scenes: {
        type: 'array',
        items: ref('SceneView'),
        description: 'All scenes of the location after `applyToScenes`.',
      },
      scenesRev: { type: 'integer', minimum: 0 },
    },
    additionalProperties: false,
  },
  LocationsResponse: {
    type: 'object',
    required: ['success', 'locations', 'scenesRev'],
    properties: {
      success: { type: 'boolean' },
      locations: { type: 'array', items: ref('LocationView') },
      scenesRev: { type: 'integer', minimum: 0 },
    },
    additionalProperties: false,
  },
  LocationDeleteResponse: {
    type: 'object',
    required: ['success', 'scenesRev', 'detachedSceneIds'],
    properties: {
      success: { type: 'boolean' },
      scenesRev: { type: 'integer', minimum: 0 },
      detachedSceneIds: {
        type: 'array',
        items: { type: 'string', pattern: '^sc_[0-9A-HJKMNP-TV-Z]{10}$' },
      },
    },
    additionalProperties: false,
  },
  PlacementResponse: {
    type: 'object',
    required: ['success', 'scene', 'scenesRev'],
    properties: {
      success: { type: 'boolean' },
      scene: ref('SceneView'),
      scenesRev: { type: 'integer', minimum: 0 },
    },
    additionalProperties: false,
  },
};
