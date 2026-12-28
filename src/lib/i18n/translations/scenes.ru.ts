/** RU-словарь домена «scenes»: ключи/значения перенесены из монолита без изменений. */
export const ruScenes = {
  'scenes.playerEmpty': 'Мастер пока не открыл ни одной сцены.',
  'scenes.playerLocationsHint':
    'Карты локаций, которые мастер открыл вам, — без токенов.',
  'scenes.playerLocationViewerHint':
    'Просмотр без токенов · клик по сцене откроет её · Esc закроет',
  'scenes.playerEmptyHint':
    'Сцены появятся здесь, когда мастер отметит их видимыми для игроков.',
  'scenes.booleanFailed':
    'Нечего объединять: выберите минимум две замкнутые фигуры (прямоугольник, эллипс, дуга, полигон, путь или замкнутая area-стена). Line-стены не участвуют.',
  'scenes.booleanFailedLineWall':
    'Line-стены не участвуют в Boolean. Переключите их в «Площадь» или исключите из выделения.',
  'scenes.booleanFailedGeometry':
    'Не удалось построить точный результат: фигуры касаются или пересекаются неоднозначно. Измените их и повторите операцию.',
  'scenes.booleanFailedLimit':
    'Результат слишком сложный: он превышает лимиты сцены. Упростите фигуры и повторите операцию.',
  'scenes.multiSelection': 'Выбрано: {count}',
  'scenes.merge': 'Объединить',
  'scenes.subtract': 'Вычесть',
  'scenes.booleanHint':
    '«Объединить» сливает выбранные замкнутые фигуры; «Вычесть» вырезает остальные из выбранной базы. Внутренние отверстия сохраняются. Line-стены не участвуют.',
  'scenes.booleanLineWallHint':
    'Line-стены исключены из Boolean. Переключите их в «Площадь» или уберите из выделения.',
  'scenes.booleanBase': 'Вычесть из:',
  'scenes.booleanBaseHint':
    'Вычитается из выбранной базы; остальные выбранные фигуры вырезаются. Внутренние отверстия сохраняются.',
  'scenes.booleanPreviewMerge': 'Объединение',
  'scenes.booleanPreviewSubtract': 'Вычитание',
  'scenes.booleanPreviewEmpty': 'Результат пуст',
  'scenes.toolMarquee': 'Рамка',
  'scenes.selectAll': 'Выбрать всё',
  'scenes.invertSelection': 'Инвертировать',
  'scenes.selectionActions': 'Действия с выделением',
  'scenes.toolbarInteraction': 'Взаимодействие',
  'scenes.toolbarShapes': 'Формы',
  'scenes.toolbarHistory': 'История',
  'scenes.toolbarZoom': 'Масштаб',
  'scenes.labelSizeS': 'S',
  'scenes.labelSizeM': 'M',
  'scenes.labelSizeL': 'L',
  'scenes.opacity100': '100%',
  'scenes.opacity75': '75%',
  'scenes.opacity50': '50%',
  'scenes.linkSheetBusy':
    'Этот лист уже привязан к другому токену игрока. Выберите другой лист или «Без персонажа».',
  'scenes.marqueeHint':
    'Протяните рамку по фигурам и токенам · Shift добавляет к выделению · Alt вычитает из выделения',
  'scenes.toolKnife': 'Нож',
  'scenes.knifeModeSplit': 'Разрезать',
  'scenes.knifeModeWindow': 'Окно',
  'scenes.knifeWindowSize': 'Проём, клеток',
  'scenes.knifeWindowHint':
    'Проведите ножом поперёк стены — в ней появится проём; по заливке нож вырезает щель шириной в проём, остальная фигура сохраняется.',
  'scenes.handZoomPresets': 'Масштаб',
  'scenes.zoomPercent': '{percent}%',
  'scenes.toolCurve': 'Кривая',
  'scenes.kindArc': 'Дуга',
  'scenes.curveClosed': 'Замкнуть контур',
  'scenes.knifeHint':
    'Проведите ножом по фигурам: режутся выбранные, иначе все пересечённые; стены делятся на открытые части, фигуры — на части, которые остаются.',
  'scenes.curveHint':
    'Кликайте опорные точки; Enter, двойной клик или «Готово» завершают кривую.',
  'scenes.group': 'Сгруппировать',
  'scenes.ungroup': 'Разгруппировать',
  'scenes.selectGroup': 'Выбрать группу',
  'scenes.groupActions': 'Действия с группой',
  'scenes.groupHint':
    'Клик по участнику выбирает всю группу; двойной клик или Ctrl+клик — отдельный элемент.',
  'scenes.tokenGroupLabel': 'Группа ({count})',
  'scenes.tokenGroupHint':
    'Клик по токену выбирает его группу; в стопке клик перебирает токены; Ctrl/Cmd-клик или Alt-клик — один токен; Shift-клик переключает группу.',
  'scenes.tokenGroupAria': 'Группа токенов: {count}',
  'scenes.groupMixedHint':
    'Группа не может смешивать фигуры и токены. Выберите только фигуры или только токены; существующие группы сохраняются.',
  'scenes.knifeNothing':
    'Нож не задел ни одной подходящей стены или фигуры. Выделите её или проведите по ней.',
  'scenes.knifeGeometryFailed':
    'Разрез отменён: геометрия фигуры вырождена или слишком сложна. Сцена не изменена.',
  'scenes.vitalsLabel': 'HP / Раны',
  'scenes.vitalsCurrent': 'Текущее',
  'scenes.vitalsMax': 'Максимум',
  'scenes.manualVitalsHint':
    'Для токена без привязанного листа. На экране — только при включённом «Показывать HP».',
  'scenes.strokeWidth': 'Толщина линии (клетки)',
  'scenes.zoomIn': 'Приблизить',
  'scenes.zoomOut': 'Отдалить',
  'scenes.zoomFit': 'Вписать',
  'scenes.initiative': 'Инициатива',
  'scenes.initiativeHint':
    'Порядок ходов этой сцены. Если выключить, ТВ её скроет, но значения сохранятся.',
  'scenes.initiativeRound': 'Раунд',
  'scenes.initiativeNext': 'Следующий ход',
  'scenes.initiativePrevious': 'Предыдущий ход',
  'scenes.initiativeResetRound': 'Сбросить раунд',
  'scenes.initiativeMakeCurrent': 'Сделать текущим',
  'scenes.initiativeValue': 'Инициатива',
  'scenes.initiativeRemove': 'Убрать из инициативы',
  'scenes.initiativeAdd': 'Добавить токен',
  'scenes.initiativeEmpty':
    'Участников нет: добавьте токены ниже или включите трекер на сцене с видимыми токенами.',
  'scenes.limitHint': 'Лимит: {limit} сцен на стол',
  'scenes.limits':
    'Фигуры {primitives}/{maxPrimitives} · Токены {tokens}/{maxTokens} · Точки {points}/{maxPoints}',
  'scenes.overLimits':
    'Сцена превышает серверные лимиты: уменьшите число фигур или точек перед сохранением.',
  'scenes.clearMap': 'Очистить карту',
  'scenes.clearMapTitle': 'Очистить карту?',
  'scenes.clearMapDesc':
    'Все фигуры и метки этой сцены будут удалены. Токены, инициатива и сама сцена останутся.',
  'scenes.labelSize': 'Размер метки',
  'scenes.initiativeUnsaved':
    'Изменения ещё не сохранены: нажмите «Сохранить» (Ctrl/Cmd+S), чтобы ТВ их увидел.',
  'scenes.initiativeInactive':
    'На ТВ инициатива видна только у активной сцены.',
  'scenes.screenIdleHint':
    'Одна ссылка на весь стол; активную сцену выбирает мастер.',
  'scenes.playerScreenStale':
    'У мастера есть активный экран; попросите перевыпустить ссылку.',
  'scenes.dashed': 'Пунктирная линия',
  'scenes.dashSpacing': 'Интервал пунктира (в толщинах)',
  'scenes.sceneName': 'Название сцены',
  'scenes.visibleToPlayers': 'Показывать игрокам',
  'scenes.visibleToPlayersHint':
    'Добавляет сцену во вкладку «Сцены» игроков — только чтение. По умолчанию выключено.',
  'scenes.locationVisibleToPlayers': 'Показывать локацию игрокам',
  'scenes.locationVisibleToPlayersHint':
    'Добавляет композитную карту всех её сцен во вкладку «Сцены» игрока: только чтение и без токенов. По умолчанию выключено.',
  'scenes.size3': '3×3',
  'scenes.opacity': 'Прозрачность',
  'scenes.primitiveKind': 'Фигура',
  'scenes.primitiveRole': 'Поверхность',
  'scenes.pointsCount': 'Точек: {count}',
  'scenes.layerForward': 'Выше',
  'scenes.layerBackward': 'Ниже',
  'scenes.duplicate': 'Дублировать',
  'scenes.selectHint': 'Выберите фигуру или токен на карте, чтобы изменить её.',
  'scenes.wallMode': 'Режим стены',
  'scenes.wallModeLine': 'Линия',
  'scenes.wallModeArea': 'Площадь',
  'scenes.wallModeMixed': 'У выбранных стен разные режимы.',
  'scenes.roleLabel': 'Поверхность',
  'scenes.roleFloor': 'Пол',
  'scenes.roleWall': 'Стена',
  'scenes.roleDoor': 'Дверь',
  'scenes.roleWater': 'Вода',
  'scenes.roleHazard': 'Опасно',
  'scenes.roleDecor': 'Декор',
  'scenes.toolRect': 'Прямоугольник',
  'scenes.toolEllipse': 'Эллипс',
  'scenes.toolPolygon': 'Полигон',
  'scenes.toolLine': 'Линия',
  'scenes.polygonHint':
    'Кликайте, чтобы добавить точки · «Готово», Enter или двойной клик завершают · Esc отменяет · Backspace убирает точку',
  'scenes.geometry.x': 'X',
  'scenes.geometry.y': 'Y',
  'scenes.geometry.w': 'Ширина',
  'scenes.geometry.h': 'Высота',
  'scenes.geometry.cx': 'Центр X',
  'scenes.geometry.cy': 'Центр Y',
  'scenes.geometry.rx': 'Радиус X',
  'scenes.geometry.ry': 'Радиус Y',
  'scenes.saveNow': 'Сохранить',
  'scenes.dirty': 'Есть несохранённые изменения',
  'scenes.draftRestored': 'Восстановлен несохранённый черновик',
  'scenes.draftOutdated': 'Черновик сброшен: сцена изменилась на сервере',
  'scenes.draftUnsupported':
    'Черновик сброшен: он сохранён более новой версией',
  'scenes.draftInvalid': 'Черновик сброшен: он несовместим или повреждён',
  'scenes.saveShortcut': 'Ctrl+S',
  'scenes.conflictDesc':
    'Сцена сохранена в другом окне. Выберите, какую версию оставить.',
  'scenes.conflictServer':
    'Версия сервера: {date}, фигур: {primitives}, токенов: {tokens}',
  'scenes.conflictKeepMine': 'Сохранить мою',
  'scenes.conflictReload': 'Загрузить версию сервера',
  'scenes.title': 'Сцены',
  'scenes.onMapHint': 'Enter/Esc — закрыть; значения применяются сразу',
  'scenes.autosaveHint': 'автосохранение раз в минуту',
  'scenes.openSheet': 'Открыть лист',
  'scenes.linkedVitalsHint':
    'HP берётся из листа персонажа; ручные виталии доступны только несвязанному токену.',
  'scenes.overlayHint': 'Редактор сцены · Esc — сохранить и вернуться',
  'scenes.closeEditor': 'Готово',
  'scenes.panelProperties': 'Свойства',
  'scenes.panelScene': 'Сцена',
  'scenes.panelInitiative': 'Ходы',
  'scenes.backToScenes': 'К сценам',
  'scenes.open': 'Открыть',
  'scenes.openSceneNamed': 'Открыть сцену «{name}»',
  'scenes.previewSceneNamed': 'Просмотреть сцену «{name}»',
  'scenes.openEditor': 'Редактировать',
  'scenes.openWorkspace': 'Открыть мастерскую',
  'scenes.launcherHint':
    'Выберите сцену для просмотра или откройте мастерскую для редактирования.',
  'scenes.cardMeta': '{primitives} фигур · {tokens} токенов',
  'scenes.cardMetaShapes': '{primitives} фигур',
  'scenes.thumbFailed': 'Превью не загрузилось',
  'scenes.viewerTitle': 'Сцена «{name}»',
  'scenes.viewerHint':
    'Просмотр без редактирования · карту можно перетаскивать · Esc — закрыть',
  'scenes.viewerClose': 'Закрыть сцену',
  'scenes.new': 'Новая сцена',
  'scenes.newTitle': 'Новая сцена',
  'scenes.newDescription':
    'Назовите сцену и выберите её размер; единицу сетки и фон можно поменять в инспекторе.',
  'scenes.namePlaceholder': 'Мост через каньон',
  'scenes.create': 'Создать',
  'scenes.creating': 'Создаём…',
  'scenes.createTileDesc': 'Одиночная сцена в этой главе',
  'scenes.editNamed': 'Редактировать сцену «{name}»',
  'scenes.sceneActions': 'Действия со сценой',
  'scenes.treeActions': 'Действия дерева',
  'scenes.deleteScene': 'Удалить сцену',
  'scenes.deleteNamed': 'Удалить сцену «{name}»',
  'scenes.deleteNamedTitle': 'Удалить сцену «{name}»?',
  'scenes.empty': 'Здесь пока нет одиночных сцен',
  'scenes.emptyHint':
    'Создайте сцену или добавьте существующую в локацию из обзора локации.',
  'scenes.deleteTitle': 'Удалить сцену?',
  'scenes.deleteDesc':
    'Сцена и её токены исчезнут со стола. Отменить это нельзя.',
  'scenes.archived': 'Стол архивный: сцены только для чтения.',
  'scenes.mobileReadOnly':
    'Редактор сцен и локаций доступен на компьютере и планшете. На телефоне их можно только смотреть.',
  'scenes.loading': 'Загружаем сцену…',
  'scenes.loadError': 'Не удалось загрузить сцену.',
  'scenes.retry': 'Повторить',
  'scenes.saveError': 'Не удалось сохранить сцену.',
  'scenes.saveTimeout':
    'Сохранение затянулось. Черновик сохранён — попробуйте ещё раз чуть позже.',
  'scenes.conflict':
    'Сцена изменилась в другом окне. Перезагрузите её, чтобы продолжить.',
  'scenes.reload': 'Перезагрузить',
  'scenes.saveFailed': 'Сохранение не удалось',
  'scenes.saveEmptyText':
    'Название сцены, подписи токенов и тексты меток не могут быть пустыми.',
  'scenes.saveInvalid':
    'В сцене есть недопустимые данные: исправьте их перед сохранением.',
  'scenes.saved': 'Сохранено',
  'scenes.saving': 'Сохраняем…',
  'scenes.toolSelect': 'Выбор',
  'scenes.toolHand': 'Рука',
  'scenes.toolFloor': 'Пол',
  'scenes.toolWall': 'Стена',
  'scenes.toolDoor': 'Дверь',
  'scenes.toolWater': 'Вода',
  'scenes.toolHazard': 'Опасно',
  'scenes.toolLabel': 'Метка',
  'scenes.toolToken': 'Токен',
  'scenes.undo': 'Отменить',
  'scenes.redo': 'Повторить',
  'scenes.canvasHint': 'Клик — выбрать; рамка — рисовать; сетка {size} {unit}',
  'scenes.sceneSection': 'Сцена',
  'scenes.grid': 'Сетка',
  'scenes.gridCols': 'Колонки',
  'scenes.gridRows': 'Строки',
  'scenes.gridUnit': 'Единица',
  'scenes.gridSize': 'Размер клетки',
  'scenes.unitFt': 'фт',
  'scenes.unitM': 'м',
  'scenes.background': 'Фон',
  'scenes.backgroundStone': 'Тёмный камень',
  'scenes.backgroundPaper': 'Бумага',
  'scenes.backgroundNone': 'Без фона',
  'scenes.texture': 'Фактура',
  'scenes.textureOff': 'Без фактуры',
  'scenes.textureSoft': 'Мягкая',
  'scenes.textureStrong': 'Выразительная',
  'scenes.textureHint':
    '«Без фактуры» — карта как раньше; «Мягкая» — сдержанные узоры; «Выразительная» — контрастнее.',
  'scenes.selectedToken': 'Выбранный токен',
  'scenes.selectedPrimitive': 'Выбранная фигура',
  'scenes.noSelection': 'Выберите токен или фигуру, чтобы отредактировать.',
  'scenes.transform': 'Трансформация',
  'scenes.transformHint':
    'Угол, масштаб и наклон применяются к выбранной фигуре; «Сбросить» возвращает её локальную форму.',
  'scenes.transformGroupHint':
    'Трансформация группы относительная: поля стартуют с нейтрали и применяются вокруг центра группы.',
  'scenes.rotate': 'Угол (°)',
  'scenes.rotateHandle': 'Ручка поворота',
  'scenes.scaleX': 'Масштаб X (%)',
  'scenes.scaleY': 'Масштаб Y (%)',
  'scenes.skewX': 'Наклон X (°)',
  'scenes.applyTransform': 'Применить',
  'scenes.resetTransform': 'Сбросить трансформацию',
  'scenes.transformInvalid':
    'Введите корректные углы и положительные проценты масштаба.',
  'scenes.transformOutOfBounds':
    'Результат выходит за холст или превышает пределы трансформации. Ничего не изменено.',
  // Правка вершин: ручки polygon/polyline/path/arc, подсказки, меню и a11y.
  'scenes.vertexHint':
    'Ручки вершин: тяните, чтобы двигать · двойной клик по ребру добавит вершину · Delete удаляет выбранную ручку · стрелки сдвигают (Shift — крупнее) · Esc снимает выбор',
  'scenes.arcHint':
    'Ручки дуги: тяните центр, радиусы или концы · стрелки сдвигают (Shift — крупнее) · Esc снимает выбор',
  'scenes.vertexSelectedHint':
    '{handle} выбран: стрелки сдвигают, Delete удаляет, Esc снимает выбор',
  'scenes.arcSelectedHint':
    '{handle} выбран: стрелки сдвигают, Esc снимает выбор',
  'scenes.vertexHandlesLabel': 'Ручки фигуры',
  'scenes.vertexHandleVertex': 'Вершина {index}',
  'scenes.vertexHandleHoleVertex': 'Дырка {hole}, вершина {index}',
  'scenes.vertexHandleAnchor': 'Якорь {index}',
  'scenes.vertexHandleControl':
    'Контрольная точка {control} сегмента {segment}',
  'scenes.vertexHandleArcCenter': 'Центр дуги',
  'scenes.vertexHandleArcRadius': 'Радиус дуги {axis}',
  'scenes.vertexHandleArcStart': 'Начало дуги',
  'scenes.vertexHandleArcEnd': 'Конец дуги',
  'scenes.addVertex': 'Добавить вершину',
  'scenes.deleteVertex': 'Удалить вершину',
  'scenes.arcFlags': 'Флаги дуги',
  'scenes.arcLargeArcSegment': 'Сегмент {index}: большая дуга',
  'scenes.arcSweepSegment': 'Сегмент {index}: разворот дуги',
  'scenes.tokenLabel': 'Подпись',
  'scenes.tokenKind': 'Вид',
  'scenes.kindPc': 'Игрок',
  'scenes.kindNpc': 'НПС',
  'scenes.kindEnemy': 'Враг',
  'scenes.tokenSize': 'Размер (клетки)',
  'scenes.size1': '1×1',
  'scenes.size2': '2×2',
  'scenes.visible': 'Виден игрокам',
  'scenes.visibleHint':
    'Скрытые токены остаются в панели и не попадают на экран.',
  'scenes.showHp': 'Показывать HP',
  'scenes.showHpHint': 'У врагов HP по умолчанию скрыто.',
  'scenes.linkCharacter': 'Связанный персонаж',
  'scenes.linkNone': 'Без персонажа',
  'scenes.primitiveType': 'Фигура',
  'scenes.primitiveLabel': 'Подпись зоны',
  'scenes.primitiveText': 'Текст',
  'scenes.deleteSelection': 'Удалить',
  'scenes.limitReached': 'Достигнут лимит ({limit})',
  'scenes.screen': 'Экран стола',
  'scenes.screenActive': 'Ссылка активна.',
  'scenes.screenInactive': 'Ссылки пока нет.',
  'scenes.screenIssue': 'Выпустить ссылку',
  'scenes.screenRotate': 'Перевыпустить',
  'scenes.screenVisible':
    'Ссылка видна здесь в любой момент. Перевыпуск сменит адрес — старый сразу перестанет работать.',
  'scenes.screenStale':
    'Ссылку не удалось восстановить: секрет инстанса изменился. Перевыпустите её для показа экрана.',
  'scenes.screenDead': 'Ссылка неактивна.',
  'scenes.screenExpired':
    'Срок ссылки истёк. Выпустите новую, чтобы показать экран.',
  'scenes.screenArchived':
    'Стол в архиве: экран недоступен, ссылка оживёт после восстановления стола.',
  'scenes.screenBlocked': 'Владелец заблокирован: экран недоступен.',
  'scenes.screenRevoke': 'Отозвать',
  'scenes.screenOpen': 'Открыть экран',
  'scenes.screenCopy': 'Копировать ссылку',
  'scenes.screenCopied': 'Ссылка скопирована',
  'scenes.screenCopyFailed':
    'Не удалось скопировать ссылку. Выделите её вручную.',
  'scenes.screenExpires': 'Действует до {date}',
  'scenes.screenUntilRevoked': 'До отзыва',
  'scenes.screenHint':
    'Заметки, секреты и скрытые токены на экран не попадают.',
  'scenes.screenRevokeTitle': 'Отозвать экран игроков?',
  'scenes.screenRevokeDesc': 'Старая ссылка перестанет работать сразу.',
  'scenes.screenRotateTitle': 'Перевыпустить ссылку?',
  'scenes.screenRotateDesc': 'Текущая ссылка перестанет работать сразу.',
  'scenes.actionsMenu': 'Действия со сценой',
  'scenes.moreActions': 'Ещё действия',
  'scenes.sceneProperties': 'Свойства сцены',
  'scenes.openProperties': 'Все свойства…',
  'scenes.deselect': 'Снять выделение',
  'scenes.editGeometry': 'Редактировать геометрию',
  'scenes.editText': 'Редактировать текст',
  'scenes.hpEdit': 'Изменить HP…',
  'scenes.hpDamage': 'Урон {amount}',
  'scenes.hpHeal': 'Лечение {amount}',
  'scenes.initiativeAddToken': 'Добавить в инициативу',
  'scenes.hiddenToken': 'Скрыт',
  'scenes.polygonDone': 'Готово',
  'scenes.finishPolygon': 'Завершить полигон',
  'scenes.finishLine': 'Завершить линию',
  'scenes.hpFromSheet': 'HP берётся из листа',
  'scenes.openInitiative': 'Открыть трекер ходов',
  'scenes.opacityValue': '{percent}% непрозрачности',
  'scenes.panelTabs': 'Вкладки панели сцены',
  'scenes.locationPanelTabs': 'Вкладки панели локации',
  'scenes.actionLimit': 'Действие превысит лимиты сцены.',
  'scenes.libraryHint':
    'Главы объединяют локации и одиночные сцены. Экран стола по-прежнему показывает одну активную сцену.',
  'scenes.chapters': 'Главы',
  'scenes.chapterName': 'Название главы',
  'scenes.chapterNamePlaceholder': 'Глава 1',
  'scenes.createChapter': 'Создать главу',
  'scenes.chapterMeta': 'Локации: {locations} · одиночные: {standalone}',
  'scenes.chapterEmpty': 'Пусто',
  'scenes.chapterSelect': 'Открыть главу «{name}»',
  'scenes.chapterActions': 'Действия с главой',
  'scenes.newChapter': 'Новая глава',
  'scenes.newChapterTitle': 'Новая глава',
  'scenes.newChapterDesc':
    'Глава объединяет локации и одиночные сцены. Удалить можно только пустую главу.',
  'scenes.renameChapter': 'Переименовать главу',
  'scenes.renameChapterNamed': 'Переименовать главу «{name}»',
  'scenes.renameScene': 'Переименовать сцену',
  'scenes.sceneOrderUp': 'Переместить сцену выше',
  'scenes.sceneOrderDown': 'Переместить сцену ниже',
  'scenes.deleteChapter': 'Удалить главу',
  'scenes.deleteChapterNamed': 'Удалить главу «{name}»',
  'scenes.deleteChapterTitle': 'Удалить главу «{name}»?',
  'scenes.deleteChapterDesc':
    'Пустая глава будет удалена. Локации и сцены не затрагиваются.',
  'scenes.deleteChapterNotEmpty':
    'Удалить можно только пустую главу: сначала перенесите или удалите её локации и одиночные сцены.',
  'scenes.chapterOrderUp': 'Поднять главу',
  'scenes.chapterOrderDown': 'Опустить главу',
  'scenes.noChaptersTitle': 'Глав пока нет',
  'scenes.noChaptersDesc':
    'Создайте главу, чтобы объединить локации и одиночные сцены. Сцены без главы остаются видны ниже.',
  'scenes.locations': 'Локации',
  'scenes.newLocation': 'Новая локация',
  'scenes.newLocationDesc': 'Соберите одну карту из нескольких сцен',
  'scenes.newLocationTitle': 'Новая локация',
  'scenes.newLocationInChapter': 'Новая локация в главе «{chapter}»',
  'scenes.newLocationChapterRequired':
    'Сначала создайте главу: локация всегда принадлежит главе.',
  'scenes.editLocation': 'Редактировать локацию',
  'scenes.editLocationNamed': 'Редактировать локацию «{name}»',
  'scenes.locationName': 'Название локации',
  'scenes.locationNamePlaceholder': 'Затопленный склеп',
  'scenes.locationGridHint':
    'Все сцены локации используют общий размер клетки и фон. Размеры сцен могут различаться.',
  'scenes.locationMeta': 'Сцен: {scenes} · {cols}×{rows} клеток',
  'scenes.locationSceneCount': 'Сцен: {scenes}',
  'scenes.cardGridSize': '{cols}×{rows} клеток',
  'scenes.openLocationNamed': 'Открыть локацию «{name}»',
  'scenes.previewLocationNamed': 'Просмотреть локацию «{name}»',
  'scenes.locationViewerTitle': 'Локация «{name}»',
  'scenes.locationViewerHint':
    'Просмотр без редактирования · карту можно перетаскивать · клик по сцене — открыть сцену · Esc — закрыть',
  'scenes.locationViewerClose': 'Закрыть локацию',
  'scenes.locationViewerOverview': 'Открыть обзор',
  'scenes.locationActions': 'Действия с локацией',
  'scenes.locationOrderUp': 'Поднять локацию',
  'scenes.locationOrderDown': 'Опустить локацию',
  'scenes.locationEmpty': 'В локации пока нет сцен',
  'scenes.locationEmptyHint':
    'Добавьте сцены из этой главы или создайте новую сцену в локации.',
  'scenes.locationsEmpty': 'Здесь пока нет локаций',
  'scenes.locationsEmptyHint':
    'Создайте локацию, чтобы собрать сцены в одну карту.',
  'scenes.locationScenesLimit': 'В локации может быть не больше {limit} сцен.',
  'scenes.locationsLimit': 'Достигнут лимит локаций ({limit})',
  'scenes.chaptersLimit': 'Достигнут лимит глав ({limit})',
  'scenes.standaloneScenes': 'Одиночные сцены',
  'scenes.noChapter': 'Без главы',
  'scenes.noChapterHint':
    'Сцены без главы и локации — например, после миграции. Перенесите их в главу, чтобы упорядочить.',
  'scenes.moveScene': 'Переместить сцену…',
  'scenes.moveSceneNamed': 'Переместить сцену «{name}»…',
  'scenes.moveSceneTitle': 'Переместить сцену «{name}»',
  'scenes.moveSceneDesc':
    'Сцена может быть одиночной в главе или стоять в одной из её локаций.',
  'scenes.moveToLocation': 'Локации главы «{chapter}»',
  'scenes.moveTargetChapter': 'Одиночная в главе «{chapter}»',
  'scenes.moveTargetChapterHint': 'Сцена станет одиночной в главе.',
  'scenes.moveNoChapterTarget': 'Без главы',
  'scenes.moveNoChapterHint': 'Сцена перейдёт в раздел «Без главы».',
  'scenes.moveTargetLocationHint': 'Сцена встанет на карту локации.',
  'scenes.moveCurrent': 'Текущее',
  'scenes.moveCurrentLocation': 'Текущая локация',
  'scenes.moveNoLocations': 'В этой главе пока нет локаций.',
  'scenes.moveAssignChapterFirst':
    'Сначала назначьте сцену главе, чтобы добавить её в локацию.',
  'scenes.moveHere': 'Перенести сюда',
  'scenes.makeStandalone': 'Сделать одиночной',
  'scenes.moveToTargetNamed': 'Переместить сцену в «{name}»',
  'scenes.moveToLocationNamed': 'Переместить сцену в локацию «{name}»',
  'scenes.moveToChapterNamed': 'Сделать сцену одиночной в главе «{name}»',
  'scenes.moveConfirm': 'Переместить сцену',
  'scenes.moveResetLocationTitle': 'Переместить сцену в «{location}»?',
  'scenes.moveResetLocationDesc':
    'Сейчас сцена стоит в «{from}». В новой локации её позиция сбросится в 0,0.',
  'scenes.moveResetStandaloneTitle': 'Убрать сцену из «{location}»?',
  'scenes.moveResetStandaloneDesc':
    'Сцена станет одиночной в главе «{chapter}»; её позиция в локации будет потеряна.',
  'scenes.moveResetNoChapterDesc':
    'Сцена останется без главы; её позиция в «{location}» будет потеряна.',
  'scenes.moveTargetOccupied':
    'Клетка 0,0 в «{location}» занята сценой «{scene}». Сначала освободите её.',
  'scenes.mismatchGrid':
    'Сетка не совпадает: у сцены {sceneGrid}, у локации {locationGrid}.',
  'scenes.mismatchBackground':
    'Фон не совпадает: у сцены «{sceneBackground}», у локации «{locationBackground}».',
  'scenes.mismatchBlocked':
    'Измените сетку и фон сцены в редакторе или подстройте её под локацию.',
  'scenes.mismatchInLocation':
    'Сцена стоит в «{location}». Сначала уберите её из этой локации, затем подстройте сетку и фон.',
  'scenes.matchLocation': 'Подстроить под локацию',
  'scenes.matchLocationHint':
    'Сцена получит сетку и фон локации и встанет в свободную клетку.',
  'scenes.show': 'Показать',
  'scenes.onAir': 'В эфире',
  'scenes.onAirNamed': 'В эфире: {name}',
  'scenes.onAirScene': 'В эфире · {name}',
  'scenes.notOnAir': 'Не в эфире',
  'scenes.hideFromAir': 'Снять с эфира',
  'scenes.hideFromAirNamed': 'Снять сцену «{name}» с эфира',
  'scenes.showOnAir': 'Показать в эфире',
  'scenes.showOnAirNamed': 'Показать сцену «{name}» в эфире',
  'scenes.activeOnAirNamed': 'Сцена «{name}» уже в эфире',
  'scenes.editLayout': 'Расставить сцены',
  'scenes.finishLayout': 'Завершить расстановку',
  'scenes.layoutHint':
    'Перетаскивайте сцены по клеткам или используйте стрелки. Сцены притягиваются к краям холста и соседей с направляющими; наложение подсвечивается красным и не сохраняется. Позиции сохраняются сразу.',
  'scenes.mapLabel': 'Карта локации «{name}»',
  'scenes.mapTileLabel': 'Сцена «{name}» в клетке {x},{y}',
  'scenes.mapTileOnAir': 'Сцена «{name}» в клетке {x},{y}, в эфире',
  'scenes.mapShowHint':
    'Нажмите на сцену, чтобы выбрать её; кнопка «Показать» включает её в эфире.',
  'scenes.scenePosition': 'x: {x} · y: {y}',
  'scenes.positionXFor': 'Позиция X сцены «{name}»',
  'scenes.positionYFor': 'Позиция Y сцены «{name}»',
  'scenes.positionInvalid': 'Введите целое число клеток: 0 или больше.',
  'scenes.positionOverlap':
    'Клетка {x},{y} занята сценой «{name}». Выберите свободную клетку.',
  'scenes.locationScenes': 'Сцены в локации',
  'scenes.addScene': 'Добавить сцену',
  'scenes.addSceneTitle': 'Добавить сцену в «{location}»',
  'scenes.addSceneDesc':
    'Одиночные сцены главы «{chapter}» и сцены из других локаций этой главы.',
  'scenes.addSceneStandalone': 'Одиночные в главе «{chapter}»',
  'scenes.addSceneFromLocation': 'Из локации «{location}»',
  'scenes.addSceneNone':
    'Добавлять нечего: создайте новую сцену в локации или сначала сделайте сцену одиночной в главе.',
  'scenes.addSceneNamed': 'Добавить сцену «{name}» в локацию',
  'scenes.addSceneMoveNamed': 'Перенести сцену «{name}» сюда',
  'scenes.matchSceneNamed': 'Подстроить сцену «{name}» под локацию',
  'scenes.addSceneAction': 'Добавить',
  'scenes.addSceneMoveAction': 'Перенести сюда',
  'scenes.addSceneMoveTitle': 'Перенести сцену из «{location}»?',
  'scenes.addSceneMoveDesc':
    'Сцена переедет в «{target}». Её позиция в «{location}» будет потеряна и сбросится в 0,0.',
  'scenes.addSceneLimit': 'В локации уже {limit} сцен — достигнут лимит.',
  'scenes.tableScreenNoteTitle': 'Экран стола',
  'scenes.tableScreenNote':
    'Карта локации — для мастера. Экран стола показывает только активную сцену.',
  'scenes.locationDialogTitleEdit': 'Настройки локации',
  'scenes.locationSettingsDesc':
    'Локация задаёт общие сетку и фон. Их изменение может обновить все размещённые сцены.',
  'scenes.applyToScenesTitle':
    'Применить новые сетку и фон к сценам ({count})?',
  'scenes.applyToScenesDesc':
    'Все сцены локации «{location}» получат новый размер клетки и фон. Карты и объекты сохранятся; версии сцен вырастут.',
  'scenes.applyToScenesConfirm': 'Применить к сценам',
  'scenes.applyToScenesHint': 'Будут обновлены размещённые сцены: {count}.',
  'scenes.locationOwnsGrid':
    'Сетка и фон принадлежат локации «{name}». Измените их в настройках локации.',
  'scenes.deleteLocation': 'Удалить локацию',
  'scenes.deleteLocationNamed': 'Удалить локацию «{name}»',
  'scenes.deleteLocationTitle': 'Удалить локацию «{name}»?',
  'scenes.deleteLocationDesc':
    'Сцены сохранятся: {count} станут одиночными в главе «{chapter}». Удалится только карта локации.',
  'scenes.deleteLocationEmptyDesc':
    'Пустая локация будет удалена. Сцены не затрагиваются.',
  'scenes.locationSave': 'Сохранить локацию',
  'scenes.locationCreate': 'Создать локацию',
  'scenes.layoutErrorOverlap':
    'Сцены перекрываются. Выберите свободную клетку.',
  'scenes.layoutErrorGrid':
    'Сетка сцены не совпадает с сеткой локации. Сначала обновите сцену или локацию.',
  'scenes.layoutErrorBackground':
    'Фон сцены не совпадает с фоном локации. Сначала обновите сцену или локацию.',
  'scenes.layoutErrorLocationLimit':
    'В локации не может быть больше {limit} сцен.',
  'scenes.layoutErrorLocationsLimit': 'Достигнут лимит стола: {limit} локаций.',
  'scenes.layoutErrorChaptersLimit': 'Достигнут лимит стола: {limit} глав.',
  'scenes.layoutErrorScenesLimit': 'Достигнут лимит стола: {limit} сцен.',
  'scenes.layoutErrorChapterNotEmpty':
    'Глава не пуста: сначала перенесите или удалите её локации и одиночные сцены.',
  'scenes.layoutErrorRevMismatch':
    'Раскладка изменилась в другом окне. Список обновлён — повторите действие.',
  'scenes.layoutErrorBroken':
    'Раскладка стола повреждена. Обновите страницу или обратитесь к администратору.',
  'scenes.layoutErrorNotFound':
    'Элемент не найден: возможно, его удалили в другом окне. Список обновлён.',
  'scenes.layoutErrorName': 'Введите название не длиннее {limit} символов.',
  'scenes.layoutErrorGeneric':
    'Не удалось сохранить изменения. Повторите попытку.',
  'scenes.newInChapterDesc': 'Сцена войдёт в главу «{chapter}» как одиночная.',
  'scenes.newInLocationDesc':
    'Сцена войдёт в локацию «{location}» и унаследует её размер клетки и фон. Выбранный размер сцены сразу ставится на карту.',
  'scenes.portalsTitle': 'Переходы',
  'scenes.portalsHint':
    'Связывают сцены одной локации. Мастер запускает переход вручную на экране ведения; на ТВ порталы не показываются.',
  'scenes.portalsOnlyInLocation':
    'Переходы доступны только для сцены внутри локации.',
  'scenes.portalTarget': 'Целевая сцена',
  'scenes.portalTargetPlaceholder': 'Выберите сцену',
  'scenes.portalLabel': 'Подпись перехода',
  'scenes.portalLabelPlaceholder': 'Например, «В коридор»',
  'scenes.portalX': 'Координата X перехода',
  'scenes.portalY': 'Координата Y перехода',
  'scenes.portalAdd': 'Добавить переход',
  'scenes.portalRemove': 'Удалить переход',
  'scenes.portalRemoveNamed': 'Удалить переход в «{name}»',
  'scenes.portalListEmpty': 'Переходов пока нет.',
  'scenes.portalNoTargets': 'В этой локации нет других сцен для перехода.',
  'scenes.portalLimit': 'Не больше {limit} переходов на сцену.',
  'scenes.portalTargetMissing': 'Целевая сцена перехода не найдена.',
  'scenes.portalTargetMismatch': 'Переход ведёт в сцену другой локации.',
  'scenes.portalTargetSelf': 'Переход ведёт в ту же сцену.',
  'scenes.portalOnNonLocation':
    'Переходы допустимы только у сцены внутри локации.',
  'scenes.portalGoTo': 'Перейти в «{name}»',
  'scenes.portalUnnamed': 'Переход',
  'scenes.runTitle': 'Ведение игры',
  'scenes.runScene': 'Вести игру',
  'scenes.runSceneNamed': 'Вести игру: {name}',
  'scenes.previewView': 'Вид карты',
  'scenes.runBackToTable': 'Назад в стол',
  'scenes.runEditScene': 'Редактировать сцену',
  'scenes.runMap': 'Карта ведения',
  'scenes.runCanvasHint':
    'Токены перетаскиваются; выбранная группа двигается целиком, Ctrl/Cmd-клик или Alt-клик выбирает один токен. Пробел или средняя кнопка — панорама, колесо — масштаб; геометрия заблокирована.',
  'scenes.runCanvasHintTablet':
    'Токены перетаскиваются; выбранная группа двигается целиком, тап выбирает токен или его группу. Пустое место — панорама; кнопки +/− и «Вписать» меняют масштаб; геометрия заблокирована.',
  'scenes.runMobileReadOnly':
    'На телефоне экран ведения только для просмотра: управляйте токенами на планшете или компьютере.',
  'scenes.runEmptyTitle': 'Пока нечего вести',
  'scenes.runEmptyDesc':
    'Создайте сцену в редакторе — она появится здесь и будет готова к ведению.',
  'scenes.runGoToScenes': 'Открыть сцены',
  'scenes.runForbiddenTitle': 'Только для мастера',
  'scenes.runForbiddenDesc': 'Ведение игры доступно только мастеру стола.',
  'scenes.runArchivedTitle': 'Стол в архиве',
  'scenes.runArchivedDesc':
    'Архивный стол нельзя вести. Восстановите стол, чтобы продолжить.',
  'scenes.runActivateError': 'Не удалось переключить активную сцену.',
  'scenes.runSceneError': 'Не удалось загрузить сцену для ведения.',
  'scenes.runSceneMissing': 'Сцена удалена или недоступна.',
  'scenes.runSelectTokenHint':
    'Выберите токен на карте или в списке, чтобы управлять им.',
  'scenes.runTokensTitle': 'Токены',
  'scenes.runPanelToggle': 'Панель',
  'scenes.runStandaloneGroup': 'Одиночные сцены',
  'scenes.runNoTokens': 'На сцене пока нет токенов.',
  'scenes.runTokenPanel': 'Панель токенов',
  'scenes.runScenesList': 'Сцены стола',
  'scenes.runAddPlayer': 'Добавить игрока',
  'scenes.runAddPlayerTitle': 'Добавить токен игрока',
  'scenes.runAddPlayerDesc':
    'Выберите лист игрока из ростера. Токен привяжется к листу и встанет на свободную клетку.',
  'scenes.runAddPlayerEmpty': 'В ростере нет доступных листов игроков.',
  'scenes.runAddPlayerLimit':
    'Достигнут лимит токенов: новый токен не поместится.',
  'scenes.runAddPlayerExisting':
    'У этого листа уже есть токен на сцене — он выбран.',
  'scenes.runAddPlayerAdded': 'Токен игрока добавлен на сцену.',
  'scenes.runOnScene': 'На сцене',
  'scenes.runCurrentTurn': 'Текущий ход',
  'scenes.runPosition': 'Позиция',
  'scenes.runPositionX': 'Позиция X',
  'scenes.runPositionY': 'Позиция Y',
  'scenes.runTvView': 'Вид ТВ',
  'scenes.runTvViewAuto': 'Как на ТВ',
  'scenes.runTvViewFlat': 'Плоская карта',
  'scenes.runTvViewSkew': 'Скос',
  'scenes.runTvViewDiorama': 'Диорама',
  'scenes.runTvViewSaved': 'Вид ТВ обновлён',
  'scenes.workspaceLiveEditWarning':
    'Сцена в эфире. Правки появятся на ТВ после сохранения.',
  'scenes.workspaceNoScene': 'Выберите сцену в дереве, чтобы редактировать её.',
  'scenes.runTvViewFailed': 'Не удалось сменить вид ТВ',

  // ─── Холст локации, пресеты и авто-раскладка ─────────────────────────────
  'scenes.canvasLabel': 'Холст карты',
  'scenes.locationCanvasHint':
    'Карта рисуется на фиксированном холсте. Сцены должны в него помещаться: 48×32 — по умолчанию, на 72×48 помещается больше сцен, или задайте свой размер до 150×150.',
  'scenes.canvasPresetDefault': 'По умолчанию',
  'scenes.canvasPresetLarge': 'Большой',
  'scenes.canvasPresetCustom': 'Нестандартный ({cols}×{rows})',
  'scenes.canvasCustomTitle': 'Свой размер',
  'scenes.canvasCustomHint':
    'Ширина и высота — от 8 до 150 клеток; ГМ выбирает размер сам. Сцены должны помещаться в холст.',
  'scenes.canvasWidth': 'Ширина, клеток',
  'scenes.canvasHeight': 'Высота, клеток',
  'scenes.canvasRange': 'Целые числа от {min} до {max} клеток.',
  'scenes.canvasLegacyHint':
    'Сторона больше {max} клеток сохранена для совместимости: её можно уменьшить, но не увеличить.',
  'scenes.canvasPresetCustomHint':
    'Свой холст: ширину и высоту можно изменить ниже.',
  'scenes.canvasShrinkBlocked':
    'Сцены не помещаются в холст {cols}×{rows}: {names}. Сначала сдвиньте или уменьшите их.',
  'scenes.gridPresetLabel': 'Размер сцены',
  'scenes.gridPresetWide': 'Широкая · по умолчанию',
  'scenes.gridPresetSquare': 'Квадратная арена',
  'scenes.gridPresetSmall': 'Небольшая комната',
  'scenes.gridPresetNoFit':
    'Ни один размер сцены не помещается в холст локации {cols}×{rows}.',
  'scenes.autoLayoutGroup': 'Разложить автоматически',
  'scenes.autoLayoutGrid': 'Сеткой',
  'scenes.autoLayoutRow': 'В ряд',
  'scenes.autoLayoutColumn': 'В колонку',
  'scenes.autoLayoutNoFit':
    'В такой раскладке сценам нужно {needCols}×{needRows} клеток, а холст локации — {canvasCols}×{canvasRows}. Расставьте сцены вручную или уменьшите их размеры.',
  'scenes.autoLayoutNoFitSuggestLarge':
    'В такой раскладке сценам нужно {needCols}×{needRows} клеток, а холст локации — {canvasCols}×{canvasRows}. Попробуйте холст 72×48 в настройках локации или расставьте сцены вручную.',
  'scenes.autoLayoutBlocked':
    'Нет свободного места, чтобы переставить сцены автоматически. Сдвиньте сцену вручную или увеличьте холст.',
  'scenes.layoutErrorNoSpace':
    'На холсте локации нет свободного места для этой сцены. Сдвиньте или уменьшите сцену либо увеличьте холст.',
  'scenes.layoutErrorSceneOutOfCanvas':
    'Сцена «{name}» не помещается в холст {cols}×{rows}. Сначала сдвиньте её внутрь холста или увеличьте холст.',
  'scenes.layoutErrorSceneOutOfCanvasGeneric':
    'Сцена не помещается в холст локации. Сначала сдвиньте её внутрь холста или увеличьте холст.',
  'scenes.layoutErrorResizeNoSpace':
    'Не удалось раздвинуть сцены: на холсте до 150×150 не хватает места. Уменьшите сцену или сдвиньте соседей вручную.',
  'scenes.portalDragLabel': 'Перетащить переход «{from} → {to}»',

  // ─── Карта: выбор, зум и переходы ────────────────────────────────────────
  'scenes.mapZoomHint':
    'Колесо или кнопки меняют масштаб карты; фон можно перетаскивать для панорамы.',
  'scenes.mapOverlap': 'Наложение',
  'scenes.selectedSceneLabel': 'Выбранная сцена',
  'scenes.locationNoSelection':
    'Нажмите на сцену на карте, чтобы выбрать её. На ТВ показывается только активная сцена.',
  'scenes.locationPortalsHint':
    'Переходы нарисованы на карте стрелками; маркер можно перетаскивать мышкой. На ТВ они не показываются; мастер запускает их на экране ведения.',
  'scenes.portalsLoading': 'Загружаем переходы…',
  'scenes.portalsLoadError': 'Не удалось загрузить переходы.',
  'scenes.portalRoute': '{from} → {to}',
  'scenes.portalEdit': 'Изменить переход',
  'scenes.portalEditNamed': 'Изменить переход «{name}»',
  'scenes.portalDelete': 'Удалить переход',
  'scenes.portalDeleteNamed': 'Удалить переход «{name}»',
  'scenes.portalDialogAddTitle': 'Новый переход',
  'scenes.portalDialogEditTitle': 'Изменить переход',
  'scenes.portalDialogAddDesc':
    'Свяжите две сцены этой локации. Переход начинается в точке внутри исходной сцены и запускается вручную на экране ведения.',
  'scenes.portalDialogEditDesc':
    'Измените цель, подпись или точку перехода. Исходная сцена остаётся прежней.',
  'scenes.portalSource': 'Исходная сцена',
  'scenes.portalSourcePlaceholder': 'Выберите исходную сцену',
  'scenes.portalTargetRequired': 'Выберите целевую сцену этой локации.',
  'scenes.portalLabelTooLong':
    'Подпись перехода может быть не длиннее {limit} символов.',
  'scenes.portalPositionInvalid':
    'Введите точку в клетках с шагом 0.5 внутри сцены: X 0…{cols}, Y 0…{rows}.',
  'scenes.portalPositionHint':
    'Точка в клетках с шагом 0.5: X 0…{cols}, Y 0…{rows}.',
  // ─── Авто-связь соседних дверей ─────────────────────────────────────────
  'scenes.doorLinksButton': 'Связать двери',
  'scenes.doorLinksTitle': 'Связать двери соседних сцен',
  'scenes.doorLinksDesc':
    'Для каждой пары соседних сцен с дверями на общей стороне создаётся одна взаимная пара переходов в точках дверей. Если у пары уже есть подходящий переход в одну сторону, добавляется только недостающая обратная сторона. Пары с ручными или несовпадающими переходами пропускаются; существующие переходы не меняются и не удаляются.',
  'scenes.doorLinksPairsTitle': 'Будет создано переходов: {count}',
  'scenes.doorLinksSkippedTitle': 'Пропущено: {count}',
  'scenes.doorLinksConfirm': 'Создать переходы ({count})',
  'scenes.doorLinksApplying': 'Связываем…',
  'scenes.doorLinksDone': 'Создано переходов: {count}',
  'scenes.doorLinksDoneComplete': 'Доделано обратных сторон: {count}',
  'scenes.doorLinksNothing': 'Нечего связывать',
  'scenes.doorLinksNothingDesc':
    'У соседних сцен нет подходящих дверей или они уже связаны.',
  'scenes.doorLinksLoadError':
    'Не удалось загрузить сцены для связывания. Попробуйте ещё раз.',
  'scenes.doorLinksFailed': 'Не удалось создать все переходы',
  'scenes.doorLinksPartial':
    'Создано: {count}. Уже созданные переходы остались; запустите действие ещё раз, чтобы завершить.',
  'scenes.doorLinkComplete': 'доделать обратную сторону',
  'scenes.doorLinkSkipAlreadyLinked': 'уже есть переход',
  'scenes.doorLinkSkipNoDoor': 'нет дверей на общей стороне',
  'scenes.doorLinkSkipNoMatch': 'двери на общей стороне не совпадают',
  'scenes.doorLinkSkipLimit': 'достигнут лимит переходов ({limit} на сцену)',
} satisfies Record<string, string>;
