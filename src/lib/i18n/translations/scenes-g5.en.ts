/**
 * EN-словарь домена «scenes»: слои, экспорт, шаблоны, дубликат и
 * буфер обмена (G5, D83). Вынесен из `scenes.en.ts`, чтобы домен держался
 * в бюджете 800 строк; ключи остаются с доменом `scenes.`.
 */
export const enScenesG5 = {
  // Layers panel (G5.1): flat z-order list, group blocks, tokens and moves.
  'scenes.panelLayers': 'Layers',
  'scenes.layersTreeLabel': 'Scene layers',
  'scenes.layersObjectsLabel': 'Scene objects',
  'scenes.layersTokensLabel': 'Scene tokens',
  'scenes.layersHint':
    'Top rows are drawn above. Ctrl/Cmd-click toggles one item, Shift-click selects a range; + and - move the layer, Alt+Arrow moves too.',
  'scenes.layersTokensHint':
    'Token depth on the map follows position and occlusion; the order here is the data order.',
  'scenes.layersGroup': 'Group ({count})',
  'scenes.layersCollapseGroup': 'Collapse group',
  'scenes.layersExpandGroup': 'Expand group',
  'scenes.layerToFront': 'To front',
  'scenes.layerToBack': 'To back',
  'scenes.layersEmpty': 'Nothing on the map yet. Draw a shape or add a token.',
  'scenes.copySelection': 'Copy',
  'scenes.pasteSelection': 'Paste',

  // Clipboard (G5.3): JSON payload between scenes and tables, link stripping.
  'scenes.pasteEmpty': 'Clipboard is empty. Copy objects in a scene first.',
  'scenes.pasteInvalid': 'The clipboard does not contain scene objects.',
  'scenes.pasteUnsupported':
    'The copied objects were made in an incompatible version.',
  'scenes.pasteInvalidPayload':
    'The copied objects are damaged and cannot be pasted.',
  'scenes.pasteLinksStripped':
    'Pasted. Sheet links were removed from tokens: {count}.',

  // Scene export (G5.2): view, format, PNG scale/background, download toasts.
  'scenes.exportScene': 'Export scene',
  'scenes.exportTitle': 'Export scene',
  'scenes.exportDescription':
    'The file is saved on this device; nothing is sent to the server. Hidden GM tokens are not included.',
  'scenes.exportViewLabel': 'View',
  'scenes.exportViewFlat': 'Flat map',
  'scenes.exportViewSkew': 'Skew 30°',
  'scenes.exportViewDiorama': 'Diorama',
  'scenes.exportFormatLabel': 'Format',
  'scenes.exportFormatSvg': 'SVG',
  'scenes.exportFormatSvgDesc': 'Vector, for print and layout',
  'scenes.exportFormatPng': 'PNG',
  'scenes.exportFormatPngDesc': 'Raster, for chat and slides',
  'scenes.exportScaleLabel': 'PNG scale',
  'scenes.exportScale1': '1×',
  'scenes.exportScale2': '2×',
  'scenes.exportBgLabel': 'PNG background',
  'scenes.exportBgScene': 'Scene background',
  'scenes.exportBgTransparent': 'Transparent',
  'scenes.exportRun': 'Export',
  'scenes.exportRunning': 'Exporting…',
  'scenes.exportDone': 'Exported: {filename}',
  'scenes.exportAborted': 'Export cancelled',
  'scenes.exportFailed': 'Could not export the scene. Try again.',
  'scenes.exportRasterFailed':
    'Could not rasterize the PNG. Try SVG or another view.',
  'scenes.exportDownloadFailed':
    'Could not save the file: the browser blocked the download.',
  'scenes.exportBrowserOnly': 'Export works only in the browser.',

  // Scene templates (G5.3): built-in presets and user templates on this device.
  'scenes.templateLabel': 'Template',
  'scenes.templateBlankTitle': 'Empty scene',
  'scenes.templateBlankDesc': 'A clean grid; pick its size below.',
  'scenes.templateRoomTitle': 'Room',
  'scenes.templateRoomDesc': 'A walled hall with a door, pillars and a table.',
  'scenes.templateCorridorTitle': 'Corridor',
  'scenes.templateCorridorDesc':
    'A narrow passage with doors at both ends and a trap.',
  'scenes.templateArenaTitle': 'Arena',
  'scenes.templateArenaDesc':
    'A round platform, pillars, four doors and an enemy.',
  'scenes.templateCampTitle': 'Camp / tavern',
  'scenes.templateCampDesc': 'A warm stop: tents, a campfire and two NPCs.',
  'scenes.templateLocal': 'On this device',
  'scenes.templateLocalHint':
    'Your templates are stored only in this browser on this device.',
  'scenes.templateSizeFromPreset': 'Size from the presets below',
  'scenes.templateNoFit': 'Does not fit {cols}×{rows}',
  'scenes.templateGridNote':
    'The grid, background and texture come from the template.',
  'scenes.templateLocationHint':
    'Cell size and background follow the location; the template brings its grid size, texture and objects.',
  'scenes.templateDelete': 'Delete template',
  'scenes.templateDeleteNamed': 'Delete template “{name}”',
  'scenes.templateNotFound':
    'The template was not found on this device. Pick another one.',
  'scenes.templateInvalid':
    'The template is damaged or incompatible; the scene was not created.',
  'scenes.templateApplyError':
    'Could not apply the template content. The scene was not created.',
  'scenes.templateLimit':
    'Template limit reached ({limit}). Delete an old template first.',
  'scenes.templateStorageError':
    'Could not save the template: the browser storage is unavailable or full.',
  'scenes.templateSaved': 'Template “{name}” saved on this device',
  'scenes.templateSaveTitle': 'Save as template',
  'scenes.templateSaveDesc':
    'The new scene gets the grid, background, texture, shapes and tokens of this scene. Portals, initiative and sheet links are not saved.',
  'scenes.templateName': 'Template name',
  'scenes.templateDescription': 'Description (optional)',
  'scenes.templateDescriptionPlaceholder': 'A short note for the list',
  'scenes.templateDescriptionTooLong':
    'Description must be at most {limit} characters.',
  'scenes.templateSaveInvalid':
    'This scene cannot be saved as a template: its content is not valid for a new scene.',
  'scenes.templateSave': 'Save template',
  'scenes.saveAsTemplate': 'Save as template',
  'scenes.duplicateScene': 'Duplicate scene',
  'scenes.duplicateError':
    'Could not duplicate the scene. The copy was not created.',
  'scenes.duplicateInvalid':
    'This scene cannot be duplicated: its content is not valid for a copy.',
  'scenes.duplicateDone': 'Scene duplicated: “{name}”',
} satisfies Record<string, string>;
