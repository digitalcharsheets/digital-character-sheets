/**
 * RU-словарь домена «scenes»: слои, экспорт, шаблоны, дубликат и
 * буфер обмена (G5, D83). Вынесен из `scenes.ru.ts`, чтобы домен держался
 * в бюджете 800 строк; ключи остаются с доменом `scenes.`.
 */
export const ruScenesG5 = {
  // Панель слоёв (G5.1): плоский z-порядок, блоки групп, токены и перемещение.
  'scenes.panelLayers': 'Слои',
  'scenes.layersTreeLabel': 'Слои сцены',
  'scenes.layersObjectsLabel': 'Объекты сцены',
  'scenes.layersTokensLabel': 'Токены сцены',
  'scenes.layersHint':
    'Верхние строки рисуются поверх. Ctrl/Cmd-клик переключает один элемент, Shift-клик выбирает диапазон; + и − двигают слой, Alt+стрелка — тоже.',
  'scenes.layersTokensHint':
    'Глубина токенов на карте зависит от позиции и перекрытий; порядок здесь — порядок в данных.',
  'scenes.layersGroup': 'Группа ({count})',
  'scenes.layersCollapseGroup': 'Свернуть группу',
  'scenes.layersExpandGroup': 'Развернуть группу',
  'scenes.layerToFront': 'На передний план',
  'scenes.layerToBack': 'На задний план',
  'scenes.layersEmpty':
    'На карте пока пусто. Нарисуйте фигуру или добавьте токен.',
  'scenes.copySelection': 'Копировать',
  'scenes.pasteSelection': 'Вставить',

  // Буфер обмена (G5.3): JSON между сценами и столами, снятие привязок.
  'scenes.pasteEmpty': 'Буфер пуст: сначала скопируйте объекты в сцене.',
  'scenes.pasteInvalid': 'В буфере нет копии объектов сцены.',
  'scenes.pasteUnsupported': 'Копия сделана в несовместимой версии.',
  'scenes.pasteInvalidPayload': 'Копия повреждена и не может быть вставлена.',
  'scenes.pasteLinksStripped':
    'Вставлено. Привязки к листам сняты у токенов: {count}.',

  // Экспорт сцены (G5.2): вид, формат, масштаб/фон PNG, тосты скачивания.
  'scenes.exportScene': 'Экспорт сцены',
  'scenes.exportTitle': 'Экспорт сцены',
  'scenes.exportDescription':
    'Файл сохраняется на этом устройстве; на сервер ничего не отправляется. Скрытые токены мастера в файл не попадают.',
  'scenes.exportViewLabel': 'Вид',
  'scenes.exportViewFlat': 'Плоская карта',
  'scenes.exportViewSkew': 'Наклон 30°',
  'scenes.exportViewDiorama': 'Диорама',
  'scenes.exportFormatLabel': 'Формат',
  'scenes.exportFormatSvg': 'SVG',
  'scenes.exportFormatSvgDesc': 'Вектор, для печати и вёрстки',
  'scenes.exportFormatPng': 'PNG',
  'scenes.exportFormatPngDesc': 'Растр, для чата и слайдов',
  'scenes.exportScaleLabel': 'Масштаб PNG',
  'scenes.exportScale1': '1×',
  'scenes.exportScale2': '2×',
  'scenes.exportBgLabel': 'Фон PNG',
  'scenes.exportBgScene': 'Фон сцены',
  'scenes.exportBgTransparent': 'Прозрачный',
  'scenes.exportRun': 'Экспортировать',
  'scenes.exportRunning': 'Экспорт…',
  'scenes.exportDone': 'Экспортировано: {filename}',
  'scenes.exportAborted': 'Экспорт отменён',
  'scenes.exportFailed': 'Не удалось экспортировать сцену. Попробуйте ещё раз.',
  'scenes.exportRasterFailed':
    'Не удалось растеризовать PNG. Попробуйте SVG или другой вид.',
  'scenes.exportDownloadFailed':
    'Не удалось сохранить файл: браузер заблокировал скачивание.',
  'scenes.exportBrowserOnly': 'Экспорт доступен только в браузере.',

  // Шаблоны сцен (G5.3): встроенные пресеты и пользовательские на устройстве.
  'scenes.templateLabel': 'Шаблон',
  'scenes.templateBlankTitle': 'Пустая сцена',
  'scenes.templateBlankDesc': 'Чистая сетка; размер выберите ниже.',
  'scenes.templateRoomTitle': 'Комната',
  'scenes.templateRoomDesc': 'Зал в стенах с дверью, колоннами и столом.',
  'scenes.templateCorridorTitle': 'Коридор',
  'scenes.templateCorridorDesc': 'Узкий проход с дверями по торцам и ловушкой.',
  'scenes.templateArenaTitle': 'Арена',
  'scenes.templateArenaDesc':
    'Круглая площадка, колонны, четыре двери и противник.',
  'scenes.templateCampTitle': 'Лагерь / таверна',
  'scenes.templateCampDesc':
    'Тёплое место для привала: шатры, костёр и два NPC.',
  'scenes.templateLocal': 'На этом устройстве',
  'scenes.templateLocalHint':
    'Ваши шаблоны хранятся только в этом браузере на этом устройстве.',
  'scenes.templateSizeFromPreset': 'Размер — из пресетов ниже',
  'scenes.templateNoFit': 'Не влезает в {cols}×{rows}',
  'scenes.templateGridNote': 'Сетка, фон и фактура берутся из шаблона.',
  'scenes.templateLocationHint':
    'Клетка и фон — от локации; шаблон приносит размер сетки, фактуру и объекты.',
  'scenes.templateDelete': 'Удалить шаблон',
  'scenes.templateDeleteNamed': 'Удалить шаблон «{name}»',
  'scenes.templateNotFound':
    'Шаблон не найден на этом устройстве. Выберите другой.',
  'scenes.templateInvalid':
    'Шаблон повреждён или несовместим; сцена не создана.',
  'scenes.templateApplyError':
    'Не удалось применить содержимое шаблона. Сцена не создана.',
  'scenes.templateLimit':
    'Достигнут лимит шаблонов ({limit}). Удалите старый шаблон.',
  'scenes.templateStorageError':
    'Не удалось сохранить шаблон: хранилище браузера недоступно или переполнено.',
  'scenes.templateSaved': 'Шаблон «{name}» сохранён на этом устройстве',
  'scenes.templateSaveTitle': 'Сохранить как шаблон',
  'scenes.templateSaveDesc':
    'Новая сцена получит сетку, фон, фактуру, фигуры и токены этой сцены. Переходы, инициатива и привязки к листам не сохраняются.',
  'scenes.templateName': 'Название шаблона',
  'scenes.templateDescription': 'Описание (необязательно)',
  'scenes.templateDescriptionPlaceholder': 'Короткая заметка для списка',
  'scenes.templateDescriptionTooLong':
    'Описание — не длиннее {limit} символов.',
  'scenes.templateSaveInvalid':
    'Эту сцену нельзя сохранить шаблоном: содержимое не подходит для новой сцены.',
  'scenes.templateSave': 'Сохранить шаблон',
  'scenes.saveAsTemplate': 'Сохранить как шаблон',
  'scenes.duplicateScene': 'Дублировать сцену',
  'scenes.duplicateError': 'Не удалось дублировать сцену. Копия не создана.',
  'scenes.duplicateInvalid':
    'Эту сцену нельзя дублировать: содержимое не подходит для копии.',
  'scenes.duplicateDone': 'Сцена дублирована: «{name}»',
} satisfies Record<string, string>;
