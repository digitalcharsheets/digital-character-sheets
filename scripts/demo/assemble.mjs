#!/usr/bin/env node
/**
 * Сборка итоговых медиа демо-ролика из сырых клипов Playwright.
 *
 * Читает `.temp/demo/state.json`, выбирает сегменты по меткам, нормализует их
 * в 1920x1080/30 fps и собирает:
 *   • .temp/demo/out/demo.mp4 — локальный промо-ролик (в git не входит);
 *   • docs/media/demo-hero.gif — hero-GIF для README;
 *   • docs/media/demo-poster.png — постер;
 *   • docs/media/demo.json и .temp/demo/out/manifest.json — версия и состав.
 *
 * Начало видео берётся из `creation_time` самого WebM: метки состояния —
 * это моменты по часам процесса, поэтому пересчёт в секунды записи не зависит
 * от того, сколько длилась загрузка страницы. Готовые сегменты кодируются
 * один раз и склеиваются без повторного перекодирования.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const ARTIFACTS = path.resolve(
  process.env.DCS_DEMO_ARTIFACTS || path.join(APP_ROOT, '.temp/demo'),
);
const STATE_FILE =
  process.env.DCS_DEMO_STATE || path.join(ARTIFACTS, 'state.json');
const MEDIA_DIR = path.resolve(
  process.env.DCS_DEMO_MEDIA_DIR || path.join(APP_ROOT, 'docs/media'),
);
const OUT_DIR = path.join(ARTIFACTS, 'out');
const SEGMENTS_DIR = path.join(OUT_DIR, 'segments');
const GIF_SEGMENTS_DIR = path.join(OUT_DIR, 'gif-segments');
const MAX_GIF_BYTES = 5 * 1024 * 1024;
// Единый лимит темпа: интерактивные сцены идут не быстрее 0,85×, ключевые
// состояния дополнительно удерживаются, чтобы смена кадров читалась.
const INTERACTION_SPEED = 0.55;
const GIF_INTERACTION_SPEED = 0.75;

function fail(message) {
  console.error(`[demo:assemble] ✗ ${message}`);
  process.exit(1);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    ...options,
  });
  if (result.status !== 0) {
    const stderr = (result.stderr || '')
      .trim()
      .split('\n')
      .slice(-12)
      .join('\n');
    fail(`${command} завершился с кодом ${result.status}: ${stderr}`);
  }
  return result.stdout;
}

const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
const probeCache = new Map();

function probe(file) {
  if (probeCache.has(file)) return probeCache.get(file);
  const raw = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-show_entries',
      'format=duration:format_tags=creation_time',
      '-of',
      'json',
      file,
    ],
    { encoding: 'utf8' },
  );
  const parsed = JSON.parse(raw);
  const duration = Number(parsed.format?.duration);
  const creationTime = Date.parse(parsed.format?.tags?.creation_time ?? '');
  if (!Number.isFinite(duration) || !Number.isFinite(creationTime)) {
    fail(`не удалось прочитать длительность/время записи ${file}`);
  }
  const info = { duration, creationTime };
  probeCache.set(file, info);
  return info;
}

function videoFor(clipId, role) {
  const clip = state.clips?.[clipId];
  const video = clip?.videos?.find((item) => item.role === role);
  if (!video) {
    fail(`в state нет видео ${clipId}/${role}`);
  }
  return video;
}

function at(video, spec) {
  if (typeof spec.seconds === 'number') return spec.seconds;
  if (typeof spec.mark === 'string') {
    const mark = video.marks.find((item) => item.label === spec.mark);
    if (!mark) {
      fail(`у ${video.path} нет метки ${spec.mark}`);
    }
    return (
      (mark.at - probe(video.path).creationTime) / 1000 + (spec.offset ?? 0)
    );
  }
  if (typeof spec.fromEnd === 'number') {
    return probe(video.path).duration + spec.fromEnd;
  }
  fail('неизвестный способ задать время сегмента');
}

/**
 * Порядок монтажа. Метки — из state, `seconds` — от начала записи,
 * `fromEnd` — от конца файла. Смещения подобраны по просмотру сырья.
 */
const timeline = [
  {
    label: 'intro',
    clip: '00-intro',
    role: 'card',
    still: path.join(ARTIFACTS, 'cards', 'intro.png'),
    durationSeconds: 3.2,
  },
  {
    label: 'table-wizard',
    clip: '01-table',
    role: 'gm',
    // Начинаем с видимой формы, без пустого кадра загрузки.
    start: { mark: 'wizard' },
    // Обрываем до клика «Create table»: экран успеха показывает invite-ссылку
    // с `127.0.0.1`, и в финальном ролике её быть не должно.
    end: { mark: 'submit', offset: -0.6 },
    speed: INTERACTION_SPEED,
  },
  {
    label: 'table-created',
    clip: '01-table',
    role: 'gm',
    start: { mark: 'table-open', offset: 0.1 },
    end: { fromEnd: -0.1 },
    holdSeconds: 0.6,
  },
  {
    label: 'scene-create',
    clip: '02-scene',
    role: 'gm',
    // Форма имени сцены без пустого редактора и пустого обзора.
    start: { mark: 'scene-page-ready' },
    end: { mark: 'scene-dialog', offset: 0.75 },
    speed: INTERACTION_SPEED,
  },
  {
    label: 'location-assembly',
    clip: '02-scene',
    role: 'gm',
    // Три сцены на общем холсте и переходы между ними.
    start: { mark: 'location-assembly' },
    end: { mark: 'location-assembly', offset: 3.0 },
    holdSeconds: 0.5,
  },
  {
    label: 'scene-preview',
    clip: '02-scene',
    role: 'gm',
    // Готовая сцена крупно: стены, вода, враги и NPC.
    start: { mark: 'scene-preview' },
    end: { mark: 'scene-preview', offset: 3.0 },
    holdSeconds: 0.5,
  },
  {
    label: 'character-form',
    clip: '03-sheet',
    role: 'p1',
    start: { mark: 'form-ready' },
    end: { mark: 'character-created', offset: -0.2 },
    speed: INTERACTION_SPEED,
  },
  {
    label: 'character-sheet',
    clip: '03-sheet',
    role: 'p1',
    start: { mark: 'character-created' },
    end: { fromEnd: -0.1 },
    holdSeconds: 0.3,
  },
  {
    label: 'join',
    clip: '04-join',
    role: 'p1',
    start: { mark: 'join-ready' },
    end: { fromEnd: -0.1 },
    speed: INTERACTION_SPEED,
    holdSeconds: 0.8,
  },
  {
    label: 'roster',
    clip: '05-roster',
    role: 'gm',
    start: { mark: 'roster-ready' },
    end: { fromEnd: -0.1 },
    speed: INTERACTION_SPEED,
    holdSeconds: 0.8,
  },
  {
    label: 'run',
    clip: '06-run',
    role: 'gm',
    start: { mark: 'run-ready' },
    end: { mark: 'transition-gm', offset: -0.6 },
    speed: INTERACTION_SPEED,
    holdSeconds: 1.0,
  },
  {
    label: 'transition-gm',
    clip: '06-run',
    role: 'gm',
    start: { mark: 'transition-gm', offset: -0.2 },
    end: { mark: 'transition-corridor', offset: 0.2 },
    speed: 0.9,
    holdSeconds: 0.4,
  },
  {
    label: 'transition-tv',
    clip: '06-run',
    role: 'tv',
    start: { mark: 'transition-corridor', offset: -0.2 },
    end: { mark: 'transition-corridor', offset: 2.0 },
    holdSeconds: 0.4,
  },
  {
    label: 'transition-back',
    clip: '06-run',
    role: 'gm',
    start: { mark: 'transition-back', offset: -0.2 },
    end: { mark: 'transition-hall', offset: 0.2 },
    speed: 0.9,
  },
  {
    label: 'tv-before',
    clip: '07-live',
    role: 'tv',
    start: { mark: 'tv-updated', offset: -3.2 },
    end: { mark: 'tv-updated', offset: -0.2 },
  },
  {
    label: 'sheet-wounds',
    clip: '07-live',
    role: 'p1',
    start: { mark: 'wounds-visible', offset: -0.6 },
    end: { mark: 'sheet-saved', offset: 0.55 },
    speed: INTERACTION_SPEED,
    holdSeconds: 0.8,
  },
  {
    label: 'tv-after',
    clip: '07-live',
    role: 'tv',
    start: { mark: 'tv-updated', offset: -0.2 },
    end: { mark: 'tv-updated', offset: 3.0 },
    holdSeconds: 0.5,
  },
  {
    label: 'outro',
    clip: '99-outro',
    role: 'card',
    still: path.join(ARTIFACTS, 'cards', 'outro.png'),
    durationSeconds: 3.6,
  },
];

/**
 * Короткий hero-GIF по той же петле, но без длинного вступления ТВ:
 * ТВ до 9/9 → лист игрока 9→2 → ТВ после 2/9. Порядок даёт причину и
 * следствие в одном цикле.
 */
const gifTimeline = [
  {
    label: 'tv-before',
    clip: '07-live',
    role: 'tv',
    start: { mark: 'tv-updated', offset: -4.6 },
    end: { mark: 'tv-updated', offset: -2.1 },
  },
  {
    label: 'sheet-wounds',
    clip: '07-live',
    role: 'p1',
    start: { mark: 'wounds-visible', offset: -0.6 },
    end: { mark: 'sheet-saved', offset: 0.55 },
    speed: GIF_INTERACTION_SPEED,
    holdSeconds: 0.4,
  },
  {
    label: 'tv-after',
    clip: '07-live',
    role: 'tv',
    start: { mark: 'tv-updated', offset: -0.2 },
    end: { mark: 'tv-updated', offset: 2.8 },
  },
  {
    label: 'view-switch',
    clip: '07-live',
    role: 'tv-flat',
    start: { mark: 'tv-flat-switch', offset: -0.3 },
    end: { mark: 'tv-flat-diorama', offset: 1.2 },
    speed: GIF_INTERACTION_SPEED,
    holdSeconds: 0.4,
  },
];

function normalizeFilter(speed) {
  return [
    `setpts=(PTS-STARTPTS)/${speed}`,
    'fps=30',
    'scale=1920:1080:force_original_aspect_ratio=decrease',
    'pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0x0b0f17',
    'setsar=1',
  ].join(',');
}

fs.mkdirSync(MEDIA_DIR, { recursive: true });

function buildSegments(items, dir, prefix, logTag = '') {
  fs.mkdirSync(dir, { recursive: true });
  for (const entry of fs.readdirSync(dir)) {
    fs.rmSync(path.join(dir, entry), { recursive: true, force: true });
  }
  const files = [];
  const manifest = [];
  items.forEach((item, index) => {
    if (item.still) {
      const duration = item.durationSeconds ?? 4;
      const segmentFile = path.join(
        dir,
        `${prefix}-${String(index).padStart(2, '0')}-${item.label}.mp4`,
      );
      run('ffmpeg', [
        '-y',
        '-loop',
        '1',
        '-framerate',
        '30',
        '-t',
        duration.toFixed(3),
        '-i',
        item.still,
        '-an',
        '-vf',
        normalizeFilter(1),
        '-r',
        '30',
        '-c:v',
        'libx264',
        '-preset',
        'medium',
        '-crf',
        '20',
        '-pix_fmt',
        'yuv420p',
        segmentFile,
      ]);
      files.push(segmentFile);
      manifest.push({
        label: item.label,
        clip: item.clip,
        role: item.role,
        source: item.still,
        startSeconds: 0,
        endSeconds: duration,
        speed: 1,
        holdSeconds: 0,
      });
      console.log(
        `[demo:assemble] ${logTag}${item.label}: ${duration.toFixed(2)} с (титр)`,
      );
      return;
    }
    const video = videoFor(item.clip, item.role);
    const info = probe(video.path);
    const start = Math.max(0, at(video, item.start));
    const end = Math.min(info.duration, at(video, item.end));
    if (!(end > start)) {
      fail(`сегмент ${item.label}: пустой диапазон ${start}..${end}`);
    }
    const speed = item.speed ?? 1;
    const holdSeconds = item.holdSeconds ?? 0;
    const segmentFile = path.join(
      dir,
      `${prefix}-${String(index).padStart(2, '0')}-${item.label}.mp4`,
    );
    run('ffmpeg', [
      '-y',
      '-ss',
      start.toFixed(3),
      '-t',
      (end - start).toFixed(3),
      '-i',
      video.path,
      '-an',
      '-vf',
      holdSeconds > 0
        ? `${normalizeFilter(speed)},tpad=stop_mode=clone:stop_duration=${holdSeconds}`
        : normalizeFilter(speed),
      '-r',
      '30',
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      segmentFile,
    ]);
    files.push(segmentFile);
    manifest.push({
      label: item.label,
      clip: item.clip,
      role: item.role,
      source: video.path,
      startSeconds: Number(start.toFixed(3)),
      endSeconds: Number(end.toFixed(3)),
      speed,
      holdSeconds,
    });
    console.log(
      `[demo:assemble] ${logTag}${item.label}: ${((end - start) / speed + holdSeconds).toFixed(2)} с (${item.clip}/${item.role})`,
    );
  });
  return { files, manifest };
}

const { files: segments, manifest: manifestSegments } = buildSegments(
  timeline,
  SEGMENTS_DIR,
  'seg',
);

const concatList = path.join(OUT_DIR, 'concat.txt');
fs.writeFileSync(
  concatList,
  segments.map((file) => `file '${file.replaceAll("'", "'\\''")}'`).join('\n') +
    '\n',
);
const videoOut = path.join(OUT_DIR, 'demo.mp4');
run('ffmpeg', [
  '-y',
  '-f',
  'concat',
  '-safe',
  '0',
  '-i',
  concatList,
  '-c',
  'copy',
  '-movflags',
  '+faststart',
  '-metadata',
  'title=Digital Character Sheets — Dark Heresy 2e demo',
  '-metadata',
  'comment=Unofficial demo; not affiliated with rights holders.',
  videoOut,
]);

const tvVideo = videoFor('07-live', 'tv');
const tvUpdated = at(tvVideo, { mark: 'tv-updated' });

const { files: gifSegments, manifest: gifManifest } = buildSegments(
  gifTimeline,
  GIF_SEGMENTS_DIR,
  'gif',
  'gif/',
);
const gifConcatList = path.join(OUT_DIR, 'gif-concat.txt');
fs.writeFileSync(
  gifConcatList,
  gifSegments
    .map((file) => `file '${file.replaceAll("'", "'\\''")}'`)
    .join('\n') + '\n',
);
const gifMp4 = path.join(OUT_DIR, 'demo-gif.mp4');
run('ffmpeg', [
  '-y',
  '-f',
  'concat',
  '-safe',
  '0',
  '-i',
  gifConcatList,
  '-c',
  'copy',
  gifMp4,
]);
const gifDurationSource = mediaDuration(gifMp4);
if (gifDurationSource < 8) {
  fail(`hero-GIF слишком короткий: ${gifDurationSource.toFixed(2)} с`);
}

const gifOut = path.join(MEDIA_DIR, 'demo-hero.gif');
let gifWidth = 960;
let gifFps = 15;
let gifColors = 128;
for (const attempt of [
  { fps: 15, width: 960, colors: 128 },
  { fps: 12, width: 960, colors: 96 },
  { fps: 12, width: 900, colors: 96 },
  { fps: 10, width: 900, colors: 64 },
]) {
  gifWidth = attempt.width;
  gifFps = attempt.fps;
  gifColors = attempt.colors;
  run('ffmpeg', [
    '-y',
    '-i',
    gifMp4,
    '-vf',
    `fps=${gifFps},scale=${gifWidth}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=${gifColors}:stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=4`,
    '-loop',
    '0',
    gifOut,
  ]);
  if (fs.statSync(gifOut).size <= MAX_GIF_BYTES) break;
}
if (fs.statSync(gifOut).size > MAX_GIF_BYTES) {
  fail(
    `hero-GIF не уложился в ${MAX_GIF_BYTES} байт: ${fs.statSync(gifOut).size}`,
  );
}
const gifDuration = Number(mediaDuration(gifOut).toFixed(2));
const gifTimelineMeta = gifManifest.map(
  ({ label, clip, role, startSeconds, endSeconds, speed, holdSeconds }) => ({
    label,
    clip,
    role,
    startSeconds,
    endSeconds,
    speed,
    holdSeconds,
  }),
);

const posterOut = path.join(MEDIA_DIR, 'demo-poster.png');
const posterAt = Math.min(probe(tvVideo.path).duration - 0.1, tvUpdated + 1.3);
run('ffmpeg', [
  '-y',
  '-ss',
  posterAt.toFixed(3),
  '-i',
  tvVideo.path,
  '-frames:v',
  '1',
  '-vf',
  'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0x0b0f17,setsar=1',
  posterOut,
]);

function fileSize(file) {
  return fs.statSync(file).size;
}

function mediaDuration(file) {
  return Number(
    execFileSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'csv=p=0',
        file,
      ],
      { encoding: 'utf8' },
    ).trim(),
  );
}

const version = JSON.parse(
  fs.readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8'),
).version;
const commit = execFileSync('git', ['rev-parse', 'HEAD'], {
  cwd: APP_ROOT,
  encoding: 'utf8',
}).trim();

const videoRelativePath = path
  .relative(APP_ROOT, videoOut)
  .split(path.sep)
  .join('/');

const metadata = {
  generatedAt: new Date().toISOString(),
  version,
  recordedFromCommit: commit,
  locale: 'en-US',
  scenario: 'Dark Heresy 2e',
  timeline: manifestSegments,
  video: {
    path: videoRelativePath,
    committed: false,
    durationSeconds: Number(mediaDuration(videoOut).toFixed(2)),
    width: 1920,
    height: 1080,
    fps: 30,
    codec: 'h264',
    audio: false,
  },
  gif: {
    path: 'docs/media/demo-hero.gif',
    durationSeconds: Number(gifDuration.toFixed(2)),
    width: gifWidth,
    fps: gifFps,
    colors: gifColors,
    bytes: fileSize(gifOut),
    timeline: gifTimelineMeta,
  },
  poster: {
    path: 'docs/media/demo-poster.png',
    atSeconds: Number(posterAt.toFixed(2)),
    bytes: fileSize(posterOut),
  },
  rawVideos: manifestSegments.map((item) => item.source),
};

const manifestOut = path.join(OUT_DIR, 'manifest.json');
fs.writeFileSync(manifestOut, `${JSON.stringify(metadata, null, 2)}\n`);

// В docs/media не переносим машинные пути исходников: публичный JSON
// фиксирует версию, состав и размеры, а не каталог конкретной рабочей копии.
const publicMetadata = {
  generatedAt: metadata.generatedAt,
  version: metadata.version,
  recordedFromCommit: metadata.recordedFromCommit,
  locale: metadata.locale,
  scenario: metadata.scenario,
  timeline: manifestSegments.map((item) => ({
    label: item.label,
    clip: item.clip,
    role: item.role,
    startSeconds: item.startSeconds,
    endSeconds: item.endSeconds,
    speed: item.speed,
    holdSeconds: item.holdSeconds,
  })),
  video: metadata.video,
  gif: metadata.gif,
  poster: metadata.poster,
};
const mediaMetadataOut = path.join(MEDIA_DIR, 'demo.json');
fs.writeFileSync(
  mediaMetadataOut,
  `${JSON.stringify(publicMetadata, null, 2)}\n`,
);

console.log(
  `[demo:assemble] видео ${metadata.video.durationSeconds} с, ` +
    `${(fileSize(videoOut) / 1024 / 1024).toFixed(1)} МБ`,
);
console.log(
  `[demo:assemble] GIF ${metadata.gif.durationSeconds} с, ` +
    `${(fileSize(gifOut) / 1024).toFixed(0)} КБ` +
    (fileSize(gifOut) <= MAX_GIF_BYTES ? ' (в лимите)' : ' (выше 5 МБ)'),
);
console.log(
  `[demo:assemble] постер ${(fileSize(posterOut) / 1024).toFixed(0)} КБ`,
);
console.log(`[demo:assemble] manifest: ${manifestOut}`);
