import fs from 'node:fs';
import path from 'node:path';

/**
 * Статические титры для промо-ролика. Это не экран приложения: карточки
 * записываются в отдельном контексте и нужны только для рамки вокруг
 * демонстрации. Иконка встроена в HTML как data URI, чтобы запись не зависела
 * от сети и от того, успел ли сервер отдать статику.
 */

function iconDataUri(): string {
  const file = path.join(process.cwd(), 'public', 'icons', 'icon-512.png');
  return `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
}

const CARD_STYLE = `
  html, body {
    margin: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: #0b0f17;
    color: #f5f7fb;
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  body {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .wrap {
    display: flex;
    align-items: center;
    gap: 58px;
    width: 1640px;
    max-width: 88vw;
  }
  .icon {
    flex: 0 0 auto;
    width: 230px;
    height: 230px;
    border-radius: 52px;
    box-shadow: 0 34px 90px rgba(0, 0, 0, 0.5);
  }
  .copy { min-width: 0; }
  .eyebrow {
    color: #9bb8ff;
    font-size: 22px;
    font-weight: 700;
    letter-spacing: 0.2em;
    text-transform: uppercase;
  }
  h1 {
    margin: 18px 0 26px;
    font-size: 92px;
    line-height: 1.02;
    letter-spacing: -0.035em;
  }
  .sub {
    max-width: 1180px;
    color: #cad2e1;
    font-size: 34px;
    line-height: 1.35;
  }
  .meta {
    margin-top: 28px;
    color: #8f9bb0;
    font-size: 22px;
    line-height: 1.5;
  }
  .meta a { color: #9bb8ff; text-decoration: none; }
  .disclaimer {
    margin-top: 24px;
    color: #6f7a90;
    font-size: 20px;
  }
`;

export function introCardHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>${CARD_STYLE}</style>
</head>
<body>
  <div class="wrap">
    <img class="icon" src="${iconDataUri()}" alt="">
    <div class="copy">
      <div class="eyebrow">Dark Heresy 2e demo</div>
      <h1>Digital Character Sheets</h1>
      <div class="sub">A self-hosted campaign hub for tabletop RPGs: character sheets, a live table, scenes and a shared TV.</div>
      <div class="meta">Free and open source (MIT) · runs on your own server</div>
    </div>
  </div>
</body>
</html>`;
}

export function outroCardHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>${CARD_STYLE}</style>
</head>
<body>
  <div class="wrap">
    <img class="icon" src="${iconDataUri()}" alt="">
    <div class="copy">
      <div class="eyebrow">Digital Character Sheets</div>
      <h1>Sheets. Tables. Scenes. A shared TV.</h1>
      <div class="sub">Free and open source (MIT) · self-hosted on your own server.</div>
      <div class="meta">Live demo: <a href="https://dcsheets.space/demo">dcsheets.space/demo</a><br>github.com/digitalcharsheets/digital-character-sheets</div>
      <div class="disclaimer">Unofficial demo. Not affiliated with or endorsed by the rights holders.</div>
    </div>
  </div>
</body>
</html>`;
}
