/**
 * Схема фактуры поверхности сцены (`texture`, scene v9+). Вынесена из
 * `openapi/scene.ts`, чтобы описание поля и enum жили в одном месте для
 * SceneView, сводок мастера/игрока, display-вида и запросов create/patch,
 * а сам `scene.ts` не перевалил бюджет строк.
 */

export const SCENE_TEXTURE_DESCRIPTION =
  'Surface texture of the scene (scene schema v9+, current v11): `off` keeps the v8 look without procedural patterns, `soft` adds subtle patterns and `strong` richer ones. Independent of `background`; it never changes the allowlist, hidden tokens or geometry. New scenes default to `off`; unknown values answer `400 invalid_payload`.';

export const sceneTextureSchemas = {
  SceneTexture: {
    type: 'string',
    enum: ['off', 'soft', 'strong'],
    description: SCENE_TEXTURE_DESCRIPTION,
  },
};
