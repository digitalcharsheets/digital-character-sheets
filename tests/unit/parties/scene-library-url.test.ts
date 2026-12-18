import { describe, expect, it } from 'vitest';

import {
  readSceneLibraryUrl,
  writeSceneLibraryUrl,
  type SceneLibraryUrlState,
} from '@/components/parties/scene-library-url';

/**
 * Контракт адреса вкладки «Сцены»: `chapter`/`location`/`locationView` и
 * просмотр сцены `sceneView` переживают F5, `tab`/`scene` и чужие параметры
 * не теряются, а невалидные id не попадают ни в состояние, ни в адрес.
 */

const CHAPTER_A = 'ch_0123456789';
const CHAPTER_B = 'ch_ABCDEFGHJK';
const LOCATION_A = 'loc_0123456789';
const LOCATION_B = 'loc_ABCDEFGHJK';
const SCENE_ID = 'sc_0123456789';
const SCENE_B = 'sc_ABCDEFGHJK';
const ORIGIN = 'http://example.test';
const BASE = '/tables/p_0000000000';

const state = (
  chapterId: string | null,
  locationId: string | null = null,
  locationView = false,
  sceneViewId: string | null = null,
): SceneLibraryUrlState => ({
  chapterId,
  locationId,
  locationView,
  sceneViewId,
});
const EMPTY = state(null);

/** Разобрать адрес, который вернула запись: относительный и абсолютный. */
function readHref(href: string): SceneLibraryUrlState {
  return readSceneLibraryUrl(new URL(href, ORIGIN).search);
}

describe('readSceneLibraryUrl', () => {
  it('пустой адрес и адрес без параметров библиотеки дают пустое состояние', () => {
    expect(readSceneLibraryUrl('')).toEqual(EMPTY);
    expect(readSceneLibraryUrl('?tab=scenes')).toEqual(EMPTY);
    expect(
      readSceneLibraryUrl('?tab=scenes&scene=sc_0123456789&foo=bar'),
    ).toEqual(EMPTY);
  });

  it('читает главу, обзор и просмотр локации', () => {
    expect(
      readSceneLibraryUrl(
        `?tab=scenes&chapter=${CHAPTER_A}&location=${LOCATION_A}&locationView=1`,
      ),
    ).toEqual(state(CHAPTER_A, LOCATION_A, true));
    expect(
      readSceneLibraryUrl(
        `?tab=scenes&chapter=${CHAPTER_A}&location=${LOCATION_A}`,
      ),
    ).toEqual(state(CHAPTER_A, LOCATION_A));
    expect(readSceneLibraryUrl(`?chapter=${CHAPTER_B}`)).toEqual(
      state(CHAPTER_B),
    );
    expect(readSceneLibraryUrl(`?location=${LOCATION_B}`)).toEqual(
      state(null, LOCATION_B),
    );
  });

  it('принимает search без ведущего вопросительного знака', () => {
    expect(
      readSceneLibraryUrl(
        `tab=scenes&chapter=${CHAPTER_A}&location=${LOCATION_A}&locationView=1`,
      ),
    ).toEqual(state(CHAPTER_A, LOCATION_A, true));
  });

  it('locationView — только литерал 1 и только вместе с локацией', () => {
    for (const value of ['0', 'true', 'yes', '', '01', '2']) {
      expect(
        readSceneLibraryUrl(
          `?chapter=${CHAPTER_A}&location=${LOCATION_A}&locationView=${value}`,
        ),
        `locationView=${JSON.stringify(value)}`,
      ).toEqual(state(CHAPTER_A, LOCATION_A));
    }
    expect(readSceneLibraryUrl('?locationView=1')).toEqual(EMPTY);
    expect(readSceneLibraryUrl(`?chapter=${CHAPTER_A}&locationView=1`)).toEqual(
      state(CHAPTER_A),
    );
    expect(readSceneLibraryUrl('?location=loc_bad&locationView=1')).toEqual(
      EMPTY,
    );
  });

  it('отбрасывает id неверного формата и чужой префикс', () => {
    const badChapters = [
      'ch_short',
      'ch_ABCDEFGHJ',
      'ch_ABCDEFGHJKL',
      'ch_abcdefghjk',
      'ch_ABCDEFGHIL',
      'ch_ABCDEFGHJO',
      'ch_ABCDEFGHJU',
      `loc_${LOCATION_A.slice(4)}`,
      '0123456789',
      '',
    ];
    for (const value of badChapters) {
      expect(
        readSceneLibraryUrl(`?chapter=${encodeURIComponent(value)}`),
        `chapter=${value}`,
      ).toEqual(EMPTY);
    }
    const badLocations = [
      'loc_short',
      'loc_ABCDEFGHJ',
      'loc_ABCDEFGHIL',
      'loc_abcdefghjk',
      `ch_${CHAPTER_A.slice(3)}`,
      'not-an-id',
    ];
    for (const value of badLocations) {
      expect(
        readSceneLibraryUrl(`?location=${encodeURIComponent(value)}`),
        `location=${value}`,
      ).toEqual(EMPTY);
    }
  });

  it('принимает канонические id с цифрами и буквами Crockford', () => {
    expect(
      readSceneLibraryUrl(
        '?chapter=ch_0000000000&location=loc_ZZZZZZZZZZ&locationView=1',
      ),
    ).toEqual(state('ch_0000000000', 'loc_ZZZZZZZZZZ', true));
  });

  it('декодирует percent-encoding параметров', () => {
    expect(
      readSceneLibraryUrl(
        `?chapter=ch%5F${CHAPTER_A.slice(3)}&location=loc%5F${LOCATION_A.slice(4)}&locationView=%31`,
      ),
    ).toEqual(state(CHAPTER_A, LOCATION_A, true));
  });

  it('не смешивает совпадающие по имени чужие параметры и дубли', () => {
    // `URLSearchParams.get` берёт первое значение: невалидное первое не
    // заменяется валидным вторым.
    expect(readSceneLibraryUrl(`?chapter=bad&chapter=${CHAPTER_A}`)).toEqual(
      EMPTY,
    );
    expect(
      readSceneLibraryUrl(`?CHAPTER=${CHAPTER_A}&LocatioN=${LOCATION_A}`),
    ).toEqual(EMPTY);
  });

  it('читает просмотр сцены: с локацией, с обзором и без локации', () => {
    expect(
      readSceneLibraryUrl(
        `?chapter=${CHAPTER_A}&location=${LOCATION_A}&locationView=1&sceneView=${SCENE_ID}`,
      ),
    ).toEqual(state(CHAPTER_A, LOCATION_A, true, SCENE_ID));
    expect(
      readSceneLibraryUrl(
        `?chapter=${CHAPTER_A}&location=${LOCATION_A}&sceneView=${SCENE_ID}`,
      ),
    ).toEqual(state(CHAPTER_A, LOCATION_A, false, SCENE_ID));
    expect(readSceneLibraryUrl(`?sceneView=${SCENE_ID}`)).toEqual(
      state(null, null, false, SCENE_ID),
    );
    expect(
      readSceneLibraryUrl(`?chapter=${CHAPTER_A}&sceneView=${SCENE_ID}`),
    ).toEqual(state(CHAPTER_A, null, false, SCENE_ID));
  });

  it('отбрасывает невалидный sceneView и не путает его с scene', () => {
    for (const value of [
      'sc_short',
      'sc_ABCDEFGHJ',
      'sc_abcdefghjk',
      'sc_ABCDEFGHIL',
      `ch_${SCENE_ID.slice(3)}`,
      'bad',
      '',
    ]) {
      expect(
        readSceneLibraryUrl(`?chapter=${CHAPTER_A}&sceneView=${value}`),
        `sceneView=${value}`,
      ).toEqual(state(CHAPTER_A));
    }
    expect(readSceneLibraryUrl(`?tab=scenes&scene=${SCENE_ID}`)).toEqual(EMPTY);
    expect(
      readSceneLibraryUrl(`?scene=${SCENE_B}&sceneView=${SCENE_ID}`),
    ).toEqual(state(null, null, false, SCENE_ID));
  });

  it('sceneView без locationView остаётся, а locationView без location — нет', () => {
    expect(
      readSceneLibraryUrl(`?locationView=1&sceneView=${SCENE_ID}`),
    ).toEqual(state(null, null, false, SCENE_ID));
    expect(
      readSceneLibraryUrl(`?location=bad&locationView=1&sceneView=${SCENE_ID}`),
    ).toEqual(state(null, null, false, SCENE_ID));
    expect(readSceneLibraryUrl(`?locationView=1&sceneView=sc_bad`)).toEqual(
      EMPTY,
    );
  });
});

describe('writeSceneLibraryUrl', () => {
  it('пишет главу, обзор и просмотр, сохраняя tab, scene и чужие параметры', () => {
    const href = `${BASE}?tab=scenes&scene=${SCENE_ID}&foo=bar`;
    const withChapter = writeSceneLibraryUrl(href, state(CHAPTER_A));
    expect(withChapter).toBe(
      `${BASE}?tab=scenes&scene=${SCENE_ID}&foo=bar&chapter=${CHAPTER_A}`,
    );
    const withLocation = writeSceneLibraryUrl(
      withChapter,
      state(CHAPTER_A, LOCATION_A),
    );
    expect(withLocation).toBe(
      `${BASE}?tab=scenes&scene=${SCENE_ID}&foo=bar&chapter=${CHAPTER_A}&location=${LOCATION_A}`,
    );
    const withView = writeSceneLibraryUrl(
      withLocation,
      state(CHAPTER_A, LOCATION_A, true),
    );
    expect(withView).toBe(
      `${BASE}?tab=scenes&scene=${SCENE_ID}&foo=bar&chapter=${CHAPTER_A}&location=${LOCATION_A}&locationView=1`,
    );
  });

  it('пишет и удаляет sceneView, сохраняя scene, tab, чужие параметры и hash', () => {
    const href = `${BASE}?tab=scenes&scene=${SCENE_ID}&foo=bar&chapter=${CHAPTER_A}&location=${LOCATION_A}&locationView=1#hash`;
    const withScene = writeSceneLibraryUrl(
      href,
      state(CHAPTER_A, LOCATION_A, true, SCENE_B),
    );
    expect(withScene).toBe(
      `${BASE}?tab=scenes&scene=${SCENE_ID}&foo=bar&chapter=${CHAPTER_A}&location=${LOCATION_A}&locationView=1&sceneView=${SCENE_B}#hash`,
    );
    expect(
      writeSceneLibraryUrl(
        `${BASE}?tab=scenes&scene=${SCENE_ID}&foo=bar`,
        state(CHAPTER_A, null, false, SCENE_ID),
      ),
    ).toBe(
      `${BASE}?tab=scenes&scene=${SCENE_ID}&foo=bar&chapter=${CHAPTER_A}&sceneView=${SCENE_ID}`,
    );
    expect(
      writeSceneLibraryUrl(withScene, state(CHAPTER_A, LOCATION_A, true)),
    ).toBe(
      `${BASE}?tab=scenes&scene=${SCENE_ID}&foo=bar&chapter=${CHAPTER_A}&location=${LOCATION_A}&locationView=1#hash`,
    );
    expect(
      writeSceneLibraryUrl(withScene, state(CHAPTER_A, null, true, 'sc_bad')),
    ).toBe(
      `${BASE}?tab=scenes&scene=${SCENE_ID}&foo=bar&chapter=${CHAPTER_A}#hash`,
    );
  });

  it('обновляет существующие параметры на месте, не меняя порядок', () => {
    const href = `${BASE}?tab=scenes&chapter=${CHAPTER_A}&location=${LOCATION_A}&locationView=1&scene=${SCENE_ID}#top`;
    expect(writeSceneLibraryUrl(href, state(CHAPTER_B, LOCATION_B, true))).toBe(
      `${BASE}?tab=scenes&chapter=${CHAPTER_B}&location=${LOCATION_B}&locationView=1&scene=${SCENE_ID}#top`,
    );
  });

  it('null удаляет параметр, а hash остаётся нетронутым', () => {
    const href = `${BASE}?tab=scenes&chapter=${CHAPTER_A}&location=${LOCATION_A}&locationView=1&scene=${SCENE_ID}#/inner?chapter=${CHAPTER_B}`;
    const withoutView = writeSceneLibraryUrl(
      href,
      state(CHAPTER_A, LOCATION_A),
    );
    expect(withoutView).toBe(
      `${BASE}?tab=scenes&chapter=${CHAPTER_A}&location=${LOCATION_A}&scene=${SCENE_ID}#/inner?chapter=${CHAPTER_B}`,
    );
    const withoutLocation = writeSceneLibraryUrl(withoutView, state(CHAPTER_A));
    expect(withoutLocation).toBe(
      `${BASE}?tab=scenes&chapter=${CHAPTER_A}&scene=${SCENE_ID}#/inner?chapter=${CHAPTER_B}`,
    );
    const libraryOnly = writeSceneLibraryUrl(withoutLocation, EMPTY);
    expect(libraryOnly).toBe(
      `${BASE}?tab=scenes&scene=${SCENE_ID}#/inner?chapter=${CHAPTER_B}`,
    );
  });

  it('locationView true без локации не попадает в адрес', () => {
    const href = `${BASE}?tab=scenes&location=${LOCATION_A}&locationView=1`;
    expect(writeSceneLibraryUrl(href, state(CHAPTER_A, null, true))).toBe(
      `${BASE}?tab=scenes&chapter=${CHAPTER_A}`,
    );
    expect(writeSceneLibraryUrl(BASE, state(null, null, true))).toBe(BASE);
  });

  it('удаляет хвостовой вопросительный знак, когда параметров не осталось', () => {
    expect(writeSceneLibraryUrl(`${BASE}?chapter=${CHAPTER_A}`, EMPTY)).toBe(
      BASE,
    );
    expect(writeSceneLibraryUrl(`${BASE}?`, EMPTY)).toBe(BASE);
  });

  it('добавляет query к адресу без него и не трогает hash', () => {
    expect(writeSceneLibraryUrl(`${BASE}#section`, state(CHAPTER_A))).toBe(
      `${BASE}?chapter=${CHAPTER_A}#section`,
    );
    expect(writeSceneLibraryUrl(`${BASE}#section`, EMPTY)).toBe(
      `${BASE}#section`,
    );
  });

  it('сохраняет origin и форму адреса (абсолютный/относительный)', () => {
    const absolute = `https://example.test${BASE}?tab=scenes`;
    expect(writeSceneLibraryUrl(absolute, state(CHAPTER_A))).toBe(
      `https://example.test${BASE}?tab=scenes&chapter=${CHAPTER_A}`,
    );
    expect(
      writeSceneLibraryUrl(`tables/p_0000000000?tab=scenes`, state(CHAPTER_A)),
    ).toBe(`tables/p_0000000000?tab=scenes&chapter=${CHAPTER_A}`);
  });

  it('невалидные id в состоянии трактуются как отсутствующие', () => {
    const href = `${BASE}?tab=scenes&chapter=${CHAPTER_A}&location=${LOCATION_A}&locationView=1`;
    expect(writeSceneLibraryUrl(href, state('ch_bad', 'loc_bad', true))).toBe(
      `${BASE}?tab=scenes`,
    );
  });

  it('канонизирует percent-encoding id из старого адреса', () => {
    const encoded = `?tab=scenes&chapter=ch%5F${CHAPTER_A.slice(3)}`;
    expect(
      writeSceneLibraryUrl(`${BASE}${encoded}`, readSceneLibraryUrl(encoded)),
    ).toBe(`${BASE}?tab=scenes&chapter=${CHAPTER_A}`);
  });

  it('roundtrip: записанный адрес читается тем же состоянием', () => {
    const states: SceneLibraryUrlState[] = [
      EMPTY,
      state(CHAPTER_A),
      state(CHAPTER_A, LOCATION_A),
      state(CHAPTER_A, LOCATION_A, true),
      state(CHAPTER_A, LOCATION_A, true, SCENE_ID),
      state(CHAPTER_A, null, false, SCENE_B),
      state(null, LOCATION_B),
      state(CHAPTER_B),
    ];
    const href = `${BASE}?tab=scenes&scene=${SCENE_ID}&foo=bar#hash`;
    for (const item of states) {
      const written = writeSceneLibraryUrl(href, item);
      expect(readHref(written), JSON.stringify(item)).toEqual(item);
      // Повторная запись того же состояния идемпотентна.
      expect(writeSceneLibraryUrl(written, item)).toBe(written);
      // Чужие параметры и hash пережили запись.
      expect(written).toContain('tab=scenes');
      expect(written).toContain(`scene=${SCENE_ID}`);
      expect(written).toContain('foo=bar');
      expect(written.endsWith('#hash')).toBe(true);
    }
  });

  it('roundtrip: locationView без локации нормализуется в false', () => {
    const href = `${BASE}?tab=scenes&location=${LOCATION_A}&locationView=1`;
    const written = writeSceneLibraryUrl(href, state(CHAPTER_A, null, true));
    expect(readHref(written)).toEqual(state(CHAPTER_A));
  });

  it('сценарий навигации: глава → обзор → просмотр → закрытие обзора', () => {
    let href = `${BASE}?tab=scenes&scene=${SCENE_ID}`;
    const apply = (next: SceneLibraryUrlState) => {
      href = writeSceneLibraryUrl(href, next);
      return href;
    };
    expect(apply(state(CHAPTER_A))).toBe(
      `${BASE}?tab=scenes&scene=${SCENE_ID}&chapter=${CHAPTER_A}`,
    );
    expect(apply(state(CHAPTER_A, LOCATION_A))).toBe(
      `${BASE}?tab=scenes&scene=${SCENE_ID}&chapter=${CHAPTER_A}&location=${LOCATION_A}`,
    );
    expect(apply(state(CHAPTER_A, LOCATION_A, true))).toBe(
      `${BASE}?tab=scenes&scene=${SCENE_ID}&chapter=${CHAPTER_A}&location=${LOCATION_A}&locationView=1`,
    );
    expect(apply(state(CHAPTER_A, LOCATION_A, true, SCENE_ID))).toBe(
      `${BASE}?tab=scenes&scene=${SCENE_ID}&chapter=${CHAPTER_A}&location=${LOCATION_A}&locationView=1&sceneView=${SCENE_ID}`,
    );
    expect(apply(state(CHAPTER_A, LOCATION_A, true))).toBe(
      `${BASE}?tab=scenes&scene=${SCENE_ID}&chapter=${CHAPTER_A}&location=${LOCATION_A}&locationView=1`,
    );
    // Крестик просмотра: обзор не открывается, но адрес ещё помнит локацию.
    expect(apply(state(CHAPTER_A, LOCATION_A))).toBe(
      `${BASE}?tab=scenes&scene=${SCENE_ID}&chapter=${CHAPTER_A}&location=${LOCATION_A}`,
    );
    // «Назад» из обзора: локация уходит, глава и сцена остаются.
    expect(apply(state(CHAPTER_A))).toBe(
      `${BASE}?tab=scenes&scene=${SCENE_ID}&chapter=${CHAPTER_A}`,
    );
    expect(new URL(href, ORIGIN).searchParams.get('scene')).toBe(SCENE_ID);
    expect(new URL(href, ORIGIN).searchParams.get('tab')).toBe('scenes');
  });
});
