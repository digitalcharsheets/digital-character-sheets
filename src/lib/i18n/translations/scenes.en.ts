/** EN-словарь домена «scenes»: ключи/значения перенесены из монолита без изменений. */
export const enScenes = {
  'scenes.playerEmpty': 'The GM has not opened any scenes yet.',
  'scenes.playerLocationsHint':
    'Maps of locations the GM opened to you — without tokens.',
  'scenes.playerLocationViewerHint':
    'Read-only view · click a scene to open it · Esc to close',
  'scenes.playerEmptyHint':
    'Scenes appear here when the GM marks them as visible to players.',
  'scenes.booleanFailed':
    'Nothing to combine: select at least two closed shapes (rectangle, ellipse, arc, polygon, path or a closed area wall). Line walls are not used.',
  'scenes.booleanFailedLineWall':
    'Line walls do not participate in Boolean operations. Switch them to Area or exclude them from the selection.',
  'scenes.booleanFailedGeometry':
    'Could not build an exact result: the shapes touch or overlap ambiguously. Adjust them and run the operation again.',
  'scenes.booleanFailedLimit':
    'The result is too complex: it exceeds the scene limits. Simplify the shapes and run the operation again.',
  'scenes.multiSelection': 'Selected: {count}',
  'scenes.merge': 'Merge',
  'scenes.subtract': 'Subtract',
  'scenes.booleanHint':
    'Merge unites the selected closed shapes; Subtract cuts the others out of the chosen base. Inner holes are kept. Line walls are not used.',
  'scenes.booleanLineWallHint':
    'Line walls are excluded from Boolean operations. Switch them to Area or remove them from the selection.',
  'scenes.booleanBase': 'Subtract from:',
  'scenes.booleanBaseHint':
    'Subtracted from the chosen base; the other selected shapes are cut out. Inner holes are kept.',
  'scenes.booleanPreviewMerge': 'Merge result',
  'scenes.booleanPreviewSubtract': 'Subtract result',
  'scenes.booleanPreviewEmpty': 'Result is empty',
  'scenes.toolMarquee': 'Marquee',
  'scenes.selectAll': 'Select all',
  'scenes.invertSelection': 'Invert selection',
  'scenes.selectionActions': 'Selection actions',
  'scenes.toolbarInteraction': 'Interaction',
  'scenes.toolbarShapes': 'Shapes',
  'scenes.toolbarHistory': 'History',
  'scenes.toolbarZoom': 'Zoom',
  'scenes.labelSizeS': 'S',
  'scenes.labelSizeM': 'M',
  'scenes.labelSizeL': 'L',
  'scenes.opacity100': '100%',
  'scenes.opacity75': '75%',
  'scenes.opacity50': '50%',
  'scenes.linkSheetBusy':
    'This sheet is already linked to another player token. Pick another sheet or “No character”.',
  'scenes.marqueeHint':
    'Drag a frame over shapes and tokens · Shift adds to selection · Alt removes from selection',
  'scenes.toolKnife': 'Knife',
  'scenes.knifeModeSplit': 'Split',
  'scenes.knifeModeWindow': 'Window',
  'scenes.knifeWindowSize': 'Opening (cells)',
  'scenes.knifeWindowHint':
    'Drag the knife across a wall to cut an opening; across a fill it cuts a gap as wide as the opening, so the rest of the shape stays.',
  'scenes.handZoomPresets': 'Zoom',
  'scenes.zoomPercent': '{percent}%',
  'scenes.toolCurve': 'Curve',
  'scenes.kindArc': 'Arc',
  'scenes.curveClosed': 'Close contour',
  'scenes.knifeHint':
    'Drag the knife across shapes: the selected ones are cut, otherwise every crossed one; walls split into open pieces, shapes into parts that stay.',
  'scenes.curveHint':
    'Click anchor points; Enter, double-click or Done finishes the curve.',
  'scenes.group': 'Group',
  'scenes.ungroup': 'Ungroup',
  'scenes.selectGroup': 'Select group',
  'scenes.groupActions': 'Group actions',
  'scenes.groupHint':
    'Clicking a member selects the whole group; double-click or Ctrl-click selects a single element.',
  'scenes.tokenGroupLabel': 'Group ({count})',
  'scenes.tokenGroupHint':
    'Clicking a token selects its group; in a stack, click cycles tokens; Ctrl/Cmd-click or Alt-click selects one token; Shift-click toggles the group.',
  'scenes.tokenGroupAria': 'Token group: {count} tokens',
  'scenes.groupMixedHint':
    'A group cannot mix shapes and tokens. Select only shapes or only tokens; existing groups are kept.',
  'scenes.knifeNothing':
    'The knife did not cross any eligible wall or shape. Select one or draw across it.',
  'scenes.knifeGeometryFailed':
    'The cut was cancelled: the shape geometry is degenerate or too complex. The scene is unchanged.',
  'scenes.vitalsLabel': 'HP / Wounds',
  'scenes.vitalsCurrent': 'Current',
  'scenes.vitalsMax': 'Max',
  'scenes.manualVitalsHint':
    'For a token without a linked sheet. Shown on screen only when “Show HP” is on.',
  'scenes.strokeWidth': 'Line thickness (cells)',
  'scenes.zoomIn': 'Zoom in',
  'scenes.zoomOut': 'Zoom out',
  'scenes.zoomFit': 'Fit to view',
  'scenes.initiative': 'Initiative',
  'scenes.initiativeHint':
    'Turn order for this scene. When disabled, the TV hides it but the values are kept.',
  'scenes.initiativeRound': 'Round',
  'scenes.initiativeNext': 'Next turn',
  'scenes.initiativePrevious': 'Previous turn',
  'scenes.initiativeResetRound': 'Reset round',
  'scenes.initiativeMakeCurrent': 'Make current',
  'scenes.initiativeValue': 'Initiative value',
  'scenes.initiativeRemove': 'Remove from initiative',
  'scenes.initiativeAdd': 'Add a token',
  'scenes.initiativeEmpty':
    'No participants: add tokens below or enable the tracker on a scene with visible tokens.',
  'scenes.limitHint': 'Limit: {limit} scenes per table',
  'scenes.limits':
    'Shapes {primitives}/{maxPrimitives} · Tokens {tokens}/{maxTokens} · Points {points}/{maxPoints}',
  'scenes.overLimits':
    'The scene is over the server limits: reduce shapes or points before saving.',
  'scenes.clearMap': 'Clear map',
  'scenes.clearMapTitle': 'Clear the map?',
  'scenes.clearMapDesc':
    'All shapes and labels on this scene will be removed. Tokens, initiative and the scene itself stay.',
  'scenes.labelSize': 'Label size',
  'scenes.initiativeUnsaved':
    'Changes are not saved yet: press Save (Ctrl/Cmd+S) so the TV sees them.',
  'scenes.initiativeInactive':
    'The TV shows initiative only for the active scene.',
  'scenes.screenIdleHint':
    'One link for the whole table; the GM picks the active scene.',
  'scenes.playerScreenStale':
    'The GM has an active screen; ask them to reissue the link.',
  'scenes.dashed': 'Dashed line',
  'scenes.dashSpacing': 'Dash spacing (line widths)',
  'scenes.sceneName': 'Scene name',
  'scenes.visibleToPlayers': 'Show to players',
  'scenes.visibleToPlayersHint':
    'Adds the scene to the players’ Scenes tab, read-only. Off by default.',
  'scenes.locationVisibleToPlayers': 'Show location to players',
  'scenes.locationVisibleToPlayersHint':
    'Adds a composite map of all its scenes to the players’ Scenes tab, read-only and without tokens. Off by default.',
  'scenes.size3': '3×3',
  'scenes.opacity': 'Opacity',
  'scenes.primitiveKind': 'Shape',
  'scenes.primitiveRole': 'Surface',
  'scenes.pointsCount': 'Points: {count}',
  'scenes.layerForward': 'Forward',
  'scenes.layerBackward': 'Backward',
  'scenes.duplicate': 'Duplicate',
  'scenes.selectHint': 'Pick a shape or token on the map to edit it.',
  'scenes.wallMode': 'Wall mode',
  'scenes.wallModeLine': 'Line',
  'scenes.wallModeArea': 'Area',
  'scenes.wallModeMixed': 'Selected walls have both modes.',
  'scenes.roleLabel': 'Surface',
  'scenes.roleFloor': 'Floor',
  'scenes.roleWall': 'Wall',
  'scenes.roleDoor': 'Door',
  'scenes.roleWater': 'Water',
  'scenes.roleHazard': 'Hazard',
  'scenes.roleDecor': 'Decor',
  'scenes.toolRect': 'Rectangle',
  'scenes.toolEllipse': 'Ellipse',
  'scenes.toolPolygon': 'Polygon',
  'scenes.toolLine': 'Line',
  'scenes.polygonHint':
    'Click to add points · Done, Enter or double-click finishes · Esc cancels · Backspace removes a point',
  'scenes.geometry.x': 'X',
  'scenes.geometry.y': 'Y',
  'scenes.geometry.w': 'Width',
  'scenes.geometry.h': 'Height',
  'scenes.geometry.cx': 'Center X',
  'scenes.geometry.cy': 'Center Y',
  'scenes.geometry.rx': 'Radius X',
  'scenes.geometry.ry': 'Radius Y',
  'scenes.saveNow': 'Save',
  'scenes.dirty': 'Unsaved changes',
  'scenes.draftRestored': 'Restored the unsaved draft',
  'scenes.draftOutdated': 'Dropped the draft: the scene changed on the server',
  'scenes.draftUnsupported':
    'Dropped the draft: it was saved by a newer version',
  'scenes.draftInvalid': 'Dropped the draft: it is incompatible or corrupted',
  'scenes.saveShortcut': 'Ctrl+S',
  'scenes.conflictDesc':
    'Another window saved this scene. Choose which version to keep.',
  'scenes.conflictServer':
    'Server version: {date}, {primitives} shapes, {tokens} tokens',
  'scenes.conflictKeepMine': 'Keep my version',
  'scenes.conflictReload': 'Load server version',
  'scenes.title': 'Scenes',
  'scenes.onMapHint': 'Enter/Esc to close; values apply immediately',
  'scenes.autosaveHint': 'autosave once a minute',
  'scenes.openSheet': 'Open sheet',
  'scenes.linkedVitalsHint':
    'HP comes from the character sheet; manual vitals are for an unlinked token.',
  'scenes.overlayHint': 'Scene editor · Esc saves and returns',
  'scenes.closeEditor': 'Done',
  'scenes.panelProperties': 'Properties',
  'scenes.panelScene': 'Scene',
  'scenes.panelInitiative': 'Turns',
  'scenes.backToScenes': 'Back to scenes',
  'scenes.open': 'Open',
  'scenes.openSceneNamed': 'Open scene “{name}”',
  'scenes.previewSceneNamed': 'View scene “{name}”',
  'scenes.openEditor': 'Edit',
  'scenes.openWorkspace': 'Open workspace',
  'scenes.launcherHint':
    'Choose a scene to view it, or open the workspace to edit.',
  'scenes.cardMeta': '{primitives} shapes · {tokens} tokens',
  'scenes.cardMetaShapes': '{primitives} shapes',
  'scenes.thumbFailed': 'Preview failed to load',
  'scenes.viewerTitle': 'Scene “{name}”',
  'scenes.viewerHint': 'Read-only view · drag to pan · Esc to close',
  'scenes.viewerClose': 'Close scene',
  'scenes.new': 'New scene',
  'scenes.newTitle': 'New scene',
  'scenes.newDescription':
    'Name the scene and pick its size; the grid unit and background can be changed in the inspector.',
  'scenes.namePlaceholder': 'Bridge over the canyon',
  'scenes.create': 'Create',
  'scenes.creating': 'Creating…',
  'scenes.createTileDesc': 'A standalone scene in this chapter',
  'scenes.editNamed': 'Edit scene “{name}”',
  'scenes.sceneActions': 'Scene actions',
  'scenes.treeActions': 'Tree actions',
  'scenes.deleteScene': 'Delete scene',
  'scenes.deleteNamed': 'Delete scene “{name}”',
  'scenes.deleteNamedTitle': 'Delete the scene “{name}”?',
  'scenes.empty': 'No standalone scenes here yet',
  'scenes.emptyHint':
    'Create a scene or add an existing one to a location from the location overview.',
  'scenes.deleteTitle': 'Delete the scene?',
  'scenes.deleteDesc':
    'The scene and its tokens are removed from the table. This cannot be undone.',
  'scenes.archived': 'The table is archived: scenes are read-only.',
  'scenes.mobileReadOnly':
    'Editing scenes and locations is available on desktop and tablet. On a phone you can only view them.',
  'scenes.loading': 'Loading the scene…',
  'scenes.loadError': 'Could not load the scene.',
  'scenes.retry': 'Retry',
  'scenes.saveError': 'Could not save the scene.',
  'scenes.saveTimeout':
    'Saving is taking longer than usual. The draft is kept — try again in a moment.',
  'scenes.conflict':
    'The scene changed in another window. Reload it to continue.',
  'scenes.reload': 'Reload',
  'scenes.saveFailed': 'Save failed',
  'scenes.saveEmptyText':
    'The scene name, token labels and label text cannot be empty.',
  'scenes.saveInvalid': 'The scene has invalid data: fix it before saving.',
  'scenes.saved': 'Saved',
  'scenes.saving': 'Saving…',
  'scenes.toolSelect': 'Select',
  'scenes.toolHand': 'Hand',
  'scenes.toolFloor': 'Floor',
  'scenes.toolWall': 'Wall',
  'scenes.toolDoor': 'Door',
  'scenes.toolWater': 'Water',
  'scenes.toolHazard': 'Hazard',
  'scenes.toolLabel': 'Label',
  'scenes.toolToken': 'Token',
  'scenes.undo': 'Undo',
  'scenes.redo': 'Redo',
  'scenes.canvasHint': 'Click to select; drag to draw; {size} {unit} grid',
  'scenes.sceneSection': 'Scene',
  'scenes.grid': 'Grid',
  'scenes.gridCols': 'Columns',
  'scenes.gridRows': 'Rows',
  'scenes.gridUnit': 'Unit',
  'scenes.gridSize': 'Cell size',
  'scenes.unitFt': 'ft',
  'scenes.unitM': 'm',
  'scenes.background': 'Background',
  'scenes.backgroundStone': 'Dark stone',
  'scenes.backgroundPaper': 'Paper',
  'scenes.backgroundNone': 'None',
  'scenes.texture': 'Surface texture',
  'scenes.textureOff': 'Off',
  'scenes.textureSoft': 'Soft',
  'scenes.textureStrong': 'Strong',
  'scenes.textureHint':
    'Off keeps the map as before; Soft adds subtle patterns; Strong is richer.',
  'scenes.selectedToken': 'Selected token',
  'scenes.selectedPrimitive': 'Selected shape',
  'scenes.noSelection': 'Select a token or a shape to edit it.',
  'scenes.transform': 'Transform',
  'scenes.transformHint':
    'Angle, scale and skew apply to the selected shape; Reset returns its local geometry.',
  'scenes.transformGroupHint':
    'Group transform is relative: fields start neutral and apply around the centre of the group.',
  'scenes.rotate': 'Angle (°)',
  'scenes.rotateHandle': 'Rotate handle',
  'scenes.scaleX': 'Scale X (%)',
  'scenes.scaleY': 'Scale Y (%)',
  'scenes.skewX': 'Skew X (°)',
  'scenes.applyTransform': 'Apply',
  'scenes.resetTransform': 'Reset transform',
  'scenes.transformInvalid':
    'Enter valid angles and positive scale percentages.',
  'scenes.transformOutOfBounds':
    'The result would leave the canvas or exceed the transform limits. Nothing was changed.',
  // Vertex editing: polygon/polyline/path/arc handles, hints, menu and a11y.
  'scenes.vertexHint':
    'Vertex handles: drag to move · double-click an edge adds a vertex · Delete removes the selected handle · arrows nudge (Shift — larger step) · Esc clears',
  'scenes.arcHint':
    'Arc handles: drag the center, radii or endpoints · arrows nudge (Shift — larger step) · Esc clears the selection',
  'scenes.vertexSelectedHint':
    '{handle} selected: arrows nudge, Delete removes, Esc clears',
  'scenes.arcSelectedHint': '{handle} selected: arrows nudge, Esc clears',
  'scenes.vertexHandlesLabel': 'Shape handles',
  'scenes.vertexHandleVertex': 'Vertex {index}',
  'scenes.vertexHandleHoleVertex': 'Hole {hole}, vertex {index}',
  'scenes.vertexHandleAnchor': 'Anchor {index}',
  'scenes.vertexHandleControl': 'Control point {control} of segment {segment}',
  'scenes.vertexHandleArcCenter': 'Arc center',
  'scenes.vertexHandleArcRadius': 'Arc radius {axis}',
  'scenes.vertexHandleArcStart': 'Arc start',
  'scenes.vertexHandleArcEnd': 'Arc end',
  'scenes.addVertex': 'Add vertex',
  'scenes.deleteVertex': 'Delete vertex',
  'scenes.arcFlags': 'Arc flags',
  'scenes.arcLargeArcSegment': 'Segment {index}: large arc',
  'scenes.arcSweepSegment': 'Segment {index}: sweep',
  'scenes.tokenLabel': 'Label',
  'scenes.tokenKind': 'Kind',
  'scenes.kindPc': 'Player',
  'scenes.kindNpc': 'NPC',
  'scenes.kindEnemy': 'Enemy',
  'scenes.tokenSize': 'Size (cells)',
  'scenes.size1': '1×1',
  'scenes.size2': '2×2',
  'scenes.visible': 'Visible to players',
  'scenes.visibleHint':
    'Hidden tokens stay in the panel and never reach the screen.',
  'scenes.showHp': 'Show HP',
  'scenes.showHpHint': 'For enemies HP is hidden by default.',
  'scenes.linkCharacter': 'Linked character',
  'scenes.linkNone': 'No character',
  'scenes.primitiveType': 'Shape',
  'scenes.primitiveLabel': 'Area label',
  'scenes.primitiveText': 'Text',
  'scenes.deleteSelection': 'Delete',
  'scenes.limitReached': 'Limit reached ({limit})',
  'scenes.screen': 'Table screen',
  'scenes.screenActive': 'The link is active.',
  'scenes.screenInactive': 'No link yet.',
  'scenes.screenIssue': 'Create link',
  'scenes.screenRotate': 'Reissue link',
  'scenes.screenVisible':
    'The link is visible here at any time. Reissuing changes the address — the old one stops working immediately.',
  'scenes.screenStale':
    'The link cannot be restored because the instance secret changed. Reissue it to show the screen.',
  'scenes.screenDead': 'The link is inactive.',
  'scenes.screenExpired':
    'The link has expired. Issue a new one to show the screen.',
  'scenes.screenArchived':
    'The table is archived: the screen is unavailable, and the link resumes after the table is restored.',
  'scenes.screenBlocked': 'The owner is blocked: the screen is unavailable.',
  'scenes.screenRevoke': 'Revoke',
  'scenes.screenOpen': 'Open screen',
  'scenes.screenCopy': 'Copy link',
  'scenes.screenCopied': 'Link copied',
  'scenes.screenCopyFailed': 'Could not copy the link. Select it manually.',
  'scenes.screenExpires': 'Expires {date}',
  'scenes.screenUntilRevoked': 'Until revoked',
  'scenes.screenHint':
    'Notes, secrets and hidden tokens never reach the screen.',
  'scenes.screenRevokeTitle': 'Revoke the player screen?',
  'scenes.screenRevokeDesc': 'The old link stops working immediately.',
  'scenes.screenRotateTitle': 'Reissue the link?',
  'scenes.screenRotateDesc': 'The current link stops working immediately.',
  'scenes.actionsMenu': 'Scene actions',
  'scenes.moreActions': 'More actions',
  'scenes.sceneProperties': 'Scene properties',
  'scenes.openProperties': 'All properties…',
  'scenes.deselect': 'Clear selection',
  'scenes.editGeometry': 'Edit geometry',
  'scenes.editText': 'Edit text',
  'scenes.hpEdit': 'Edit HP…',
  'scenes.hpDamage': 'Damage {amount}',
  'scenes.hpHeal': 'Heal {amount}',
  'scenes.initiativeAddToken': 'Add to initiative',
  'scenes.hiddenToken': 'Hidden',
  'scenes.polygonDone': 'Done',
  'scenes.finishPolygon': 'Finish polygon',
  'scenes.finishLine': 'Finish line',
  'scenes.hpFromSheet': 'HP comes from the sheet',
  'scenes.openInitiative': 'Open turn tracker',
  'scenes.opacityValue': '{percent}% opacity',
  'scenes.panelTabs': 'Scene panel tabs',
  'scenes.locationPanelTabs': 'Location panel tabs',
  'scenes.actionLimit': 'The action would exceed the scene limits.',
  'scenes.libraryHint':
    'Chapters hold locations and standalone scenes. The table screen still shows one active scene.',
  'scenes.chapters': 'Chapters',
  'scenes.chapterName': 'Chapter name',
  'scenes.chapterNamePlaceholder': 'Chapter 1',
  'scenes.createChapter': 'Create chapter',
  'scenes.chapterMeta': 'Locations: {locations} · standalone: {standalone}',
  'scenes.chapterEmpty': 'Empty',
  'scenes.chapterSelect': 'Show chapter “{name}”',
  'scenes.chapterActions': 'Chapter actions',
  'scenes.newChapter': 'New chapter',
  'scenes.newChapterTitle': 'New chapter',
  'scenes.newChapterDesc':
    'A chapter groups locations and standalone scenes. Only an empty chapter can be deleted.',
  'scenes.renameChapter': 'Rename chapter',
  'scenes.renameChapterNamed': 'Rename chapter “{name}”',
  'scenes.renameScene': 'Rename scene',
  'scenes.sceneOrderUp': 'Move scene up',
  'scenes.sceneOrderDown': 'Move scene down',
  'scenes.deleteChapter': 'Delete chapter',
  'scenes.deleteChapterNamed': 'Delete chapter “{name}”',
  'scenes.deleteChapterTitle': 'Delete the chapter “{name}”?',
  'scenes.deleteChapterDesc':
    'The empty chapter will be removed. Locations and scenes are not affected.',
  'scenes.deleteChapterNotEmpty':
    'Only an empty chapter can be deleted: move or delete its locations and standalone scenes first.',
  'scenes.chapterOrderUp': 'Move chapter up',
  'scenes.chapterOrderDown': 'Move chapter down',
  'scenes.noChaptersTitle': 'No chapters yet',
  'scenes.noChaptersDesc':
    'Create a chapter to group locations and standalone scenes. Scenes without a chapter stay visible below.',
  'scenes.locations': 'Locations',
  'scenes.newLocation': 'New location',
  'scenes.newLocationDesc': 'Compose one map from several scenes',
  'scenes.newLocationTitle': 'New location',
  'scenes.newLocationInChapter': 'New location in “{chapter}”',
  'scenes.newLocationChapterRequired':
    'Create a chapter first: a location always belongs to a chapter.',
  'scenes.editLocation': 'Edit location',
  'scenes.editLocationNamed': 'Edit location “{name}”',
  'scenes.locationName': 'Location name',
  'scenes.locationNamePlaceholder': 'Flooded crypt',
  'scenes.locationGridHint':
    'All scenes in the location share the cell size and background. Scene sizes may differ.',
  'scenes.locationMeta': 'Scenes: {scenes} · {cols}×{rows} cells',
  'scenes.locationSceneCount': 'Scenes: {scenes}',
  'scenes.cardGridSize': '{cols}×{rows} cells',
  'scenes.openLocationNamed': 'Open location “{name}”',
  'scenes.previewLocationNamed': 'View location “{name}”',
  'scenes.locationViewerTitle': 'Location “{name}”',
  'scenes.locationViewerHint':
    'Read-only view · drag to pan · click a scene to open it · Esc to close',
  'scenes.locationViewerClose': 'Close location',
  'scenes.locationViewerOverview': 'Open overview',
  'scenes.locationActions': 'Location actions',
  'scenes.locationOrderUp': 'Move location up',
  'scenes.locationOrderDown': 'Move location down',
  'scenes.locationEmpty': 'No scenes in this location yet',
  'scenes.locationEmptyHint':
    'Add scenes from this chapter or create a new scene in the location.',
  'scenes.locationsEmpty': 'No locations here yet',
  'scenes.locationsEmptyHint':
    'Create a location to combine scenes into one map.',
  'scenes.locationScenesLimit': 'A location holds at most {limit} scenes.',
  'scenes.locationsLimit': 'Location limit reached ({limit})',
  'scenes.chaptersLimit': 'Chapter limit reached ({limit})',
  'scenes.standaloneScenes': 'Standalone scenes',
  'scenes.noChapter': 'No chapter',
  'scenes.noChapterHint':
    'Scenes without a chapter or location — for example, after migration. Move them into a chapter to organise them.',
  'scenes.moveScene': 'Move scene…',
  'scenes.moveSceneNamed': 'Move scene “{name}”…',
  'scenes.moveSceneTitle': 'Move scene “{name}”',
  'scenes.moveSceneDesc':
    'A scene can be standalone in a chapter or placed in one of its locations.',
  'scenes.moveToLocation': 'Locations in “{chapter}”',
  'scenes.moveTargetChapter': 'Standalone in “{chapter}”',
  'scenes.moveTargetChapterHint':
    'The scene becomes standalone in the chapter.',
  'scenes.moveNoChapterTarget': 'No chapter',
  'scenes.moveNoChapterHint': 'The scene moves to the “No chapter” section.',
  'scenes.moveTargetLocationHint': 'The scene is placed on the location map.',
  'scenes.moveCurrent': 'Current',
  'scenes.moveCurrentLocation': 'Current location',
  'scenes.moveNoLocations': 'This chapter has no locations yet.',
  'scenes.moveAssignChapterFirst':
    'Assign the scene to a chapter first to add it to a location.',
  'scenes.moveHere': 'Move here',
  'scenes.makeStandalone': 'Make standalone',
  'scenes.moveToTargetNamed': 'Move scene to “{name}”',
  'scenes.moveToLocationNamed': 'Move scene to location “{name}”',
  'scenes.moveToChapterNamed': 'Make the scene standalone in “{name}”',
  'scenes.moveConfirm': 'Move scene',
  'scenes.moveResetLocationTitle': 'Move scene to “{location}”?',
  'scenes.moveResetLocationDesc':
    'The scene currently stands in “{from}”. Its position resets to 0,0 in the new location.',
  'scenes.moveResetStandaloneTitle': 'Move scene out of “{location}”?',
  'scenes.moveResetStandaloneDesc':
    'The scene becomes standalone in “{chapter}”; its position in the location will be lost.',
  'scenes.moveResetNoChapterDesc':
    'The scene becomes unassigned; its position in “{location}” will be lost.',
  'scenes.moveTargetOccupied':
    'Cell 0,0 in “{location}” is occupied by “{scene}”. Free the cell first.',
  'scenes.mismatchGrid':
    'Grid differs: the scene uses {sceneGrid}, the location uses {locationGrid}.',
  'scenes.mismatchBackground':
    'Background differs: the scene uses “{sceneBackground}”, the location uses “{locationBackground}”.',
  'scenes.mismatchBlocked':
    'Change the scene’s grid and background in its editor, or match it to the location.',
  'scenes.mismatchInLocation':
    'The scene sits in “{location}”. Move it out of that location first, then match its grid and background.',
  'scenes.matchLocation': 'Match location',
  'scenes.matchLocationHint':
    'The scene takes the location’s grid and background and is placed in a free cell.',
  'scenes.show': 'Show',
  'scenes.onAir': 'Live',
  'scenes.onAirNamed': 'Live: {name}',
  'scenes.onAirScene': 'Live · {name}',
  'scenes.notOnAir': 'Not live',
  'scenes.hideFromAir': 'Take off air',
  'scenes.hideFromAirNamed': 'Take scene “{name}” off air',
  'scenes.showOnAir': 'Show live',
  'scenes.showOnAirNamed': 'Show scene “{name}” live',
  'scenes.activeOnAirNamed': 'Scene “{name}” is live',
  'scenes.editLayout': 'Edit layout',
  'scenes.finishLayout': 'Finish layout',
  'scenes.layoutHint':
    'Drag scenes by cells or use the arrow keys. Scenes snap to the canvas and neighbour edges with guides; overlaps are highlighted red and are not saved. Positions are saved automatically.',
  'scenes.mapLabel': 'Map of “{name}”',
  'scenes.mapTileLabel': 'Scene “{name}” at {x},{y}',
  'scenes.mapTileOnAir': 'Scene “{name}” at {x},{y}, live',
  'scenes.mapShowHint': 'Click a scene to select it; use Show to put it live.',
  'scenes.scenePosition': 'x {x} · y {y}',
  'scenes.positionXFor': 'X position of “{name}”',
  'scenes.positionYFor': 'Y position of “{name}”',
  'scenes.positionInvalid': 'Enter a whole number of cells: 0 or more.',
  'scenes.positionOverlap':
    'Cell {x},{y} is occupied by “{name}”. Choose a free cell.',
  'scenes.locationScenes': 'Scenes in this location',
  'scenes.addScene': 'Add scene',
  'scenes.addSceneTitle': 'Add scene to “{location}”',
  'scenes.addSceneDesc':
    'Standalone scenes from “{chapter}” and scenes from other locations of the chapter.',
  'scenes.addSceneStandalone': 'Standalone in “{chapter}”',
  'scenes.addSceneFromLocation': 'From “{location}”',
  'scenes.addSceneNone':
    'Nothing to add: create a new scene in this location or make a scene standalone in the chapter first.',
  'scenes.addSceneNamed': 'Add scene “{name}” to the location',
  'scenes.addSceneMoveNamed': 'Move scene “{name}” here',
  'scenes.matchSceneNamed': 'Match scene “{name}” to the location',
  'scenes.addSceneAction': 'Add',
  'scenes.addSceneMoveAction': 'Move here',
  'scenes.addSceneMoveTitle': 'Move the scene from “{location}”?',
  'scenes.addSceneMoveDesc':
    'The scene moves to “{target}”. Its position in “{location}” is lost and resets to 0,0.',
  'scenes.addSceneLimit':
    'The location already has {limit} scenes — the limit.',
  'scenes.tableScreenNoteTitle': 'Table screen',
  'scenes.tableScreenNote':
    'The location map is for the GM. The table screen shows only the active scene.',
  'scenes.locationDialogTitleEdit': 'Location settings',
  'scenes.locationSettingsDesc':
    'The location owns the shared grid and background. Changing them can update all placed scenes.',
  'scenes.applyToScenesTitle':
    'Apply the new grid and background to {count} scenes?',
  'scenes.applyToScenesDesc':
    'All scenes in “{location}” get the new cell size and background. Their maps and objects stay; scene versions will increase.',
  'scenes.applyToScenesConfirm': 'Apply to scenes',
  'scenes.applyToScenesHint': 'Placed scenes will be updated: {count}.',
  'scenes.locationOwnsGrid':
    'The grid and background belong to the location “{name}”. Change them in the location settings.',
  'scenes.deleteLocation': 'Delete location',
  'scenes.deleteLocationNamed': 'Delete location “{name}”',
  'scenes.deleteLocationTitle': 'Delete the location “{name}”?',
  'scenes.deleteLocationDesc':
    'Scenes are kept: {count} will become standalone in “{chapter}”. Only the location map is removed.',
  'scenes.deleteLocationEmptyDesc':
    'The empty location will be removed. Scenes are not affected.',
  'scenes.locationSave': 'Save location',
  'scenes.locationCreate': 'Create location',
  'scenes.layoutErrorOverlap': 'The scenes overlap. Choose a free cell.',
  'scenes.layoutErrorGrid':
    'The scene’s grid does not match the location’s. Update the scene or the location first.',
  'scenes.layoutErrorBackground':
    'The scene’s background does not match the location’s. Update the scene or the location first.',
  'scenes.layoutErrorLocationLimit':
    'The location cannot hold more than {limit} scenes.',
  'scenes.layoutErrorLocationsLimit':
    'The table has reached its limit of {limit} locations.',
  'scenes.layoutErrorChaptersLimit':
    'The table has reached its limit of {limit} chapters.',
  'scenes.layoutErrorScenesLimit':
    'The table has reached its limit of {limit} scenes.',
  'scenes.layoutErrorChapterNotEmpty':
    'The chapter is not empty: move or delete its locations and standalone scenes first.',
  'scenes.layoutErrorRevMismatch':
    'The layout changed in another window. The list has been refreshed — try again.',
  'scenes.layoutErrorBroken':
    'The table layout is inconsistent. Reload the page or contact the administrator.',
  'scenes.layoutErrorNotFound':
    'The item was not found: it may have been deleted in another window. The list has been refreshed.',
  'scenes.layoutErrorName': 'Enter a name up to {limit} characters.',
  'scenes.layoutErrorGeneric': 'Could not save the changes. Try again.',
  'scenes.newInChapterDesc':
    'The scene joins “{chapter}” as a standalone scene.',
  'scenes.newInLocationDesc':
    'The scene joins “{location}” and inherits its cell size and background. The chosen scene size is placed on the map automatically.',
  'scenes.portalsTitle': 'Transitions',
  'scenes.portalsHint':
    'Connect scenes of the same location. The GM triggers a transition manually from the run screen; the TV never shows portals.',
  'scenes.portalsOnlyInLocation':
    'Transitions are available only for a scene inside a location.',
  'scenes.portalTarget': 'Target scene',
  'scenes.portalTargetPlaceholder': 'Pick a scene',
  'scenes.portalLabel': 'Portal label',
  'scenes.portalLabelPlaceholder': 'For example, “To the corridor”',
  'scenes.portalX': 'Portal X',
  'scenes.portalY': 'Portal Y',
  'scenes.portalAdd': 'Add transition',
  'scenes.portalRemove': 'Remove transition',
  'scenes.portalRemoveNamed': 'Remove transition to “{name}”',
  'scenes.portalListEmpty': 'No transitions yet.',
  'scenes.portalNoTargets':
    'There are no other scenes in this location to link to.',
  'scenes.portalLimit': 'At most {limit} transitions per scene.',
  'scenes.portalTargetMissing': 'The transition target is missing.',
  'scenes.portalTargetMismatch':
    'The transition leads to a scene of another location.',
  'scenes.portalTargetSelf': 'The transition leads to the same scene.',
  'scenes.portalOnNonLocation':
    'Transitions are allowed only on a scene inside a location.',
  'scenes.portalGoTo': 'Go to “{name}”',
  'scenes.portalUnnamed': 'Transition',
  'scenes.runTitle': 'Run game',
  'scenes.runScene': 'Run game',
  'scenes.runSceneNamed': 'Run game: {name}',
  'scenes.previewView': 'Map view',
  'scenes.runBackToTable': 'Back to table',
  'scenes.runEditScene': 'Edit scene',
  'scenes.runMap': 'Run map',
  'scenes.runCanvasHint':
    'Drag tokens to move them; a selected group moves together, Ctrl/Cmd-click or Alt-click selects one token. Space or the middle button pans, the wheel zooms; shapes are locked.',
  'scenes.runCanvasHintTablet':
    'Drag tokens to move them; a selected group moves together, tap selects a token or its group. Drag empty space to pan; +/− and Fit change the zoom; shapes are locked.',
  'scenes.runMobileReadOnly':
    'On a phone the run screen is view-only: manage tokens on a tablet or desktop.',
  'scenes.runEmptyTitle': 'No scenes to run yet',
  'scenes.runEmptyDesc':
    'Create a scene in the editor and it will appear here ready to run.',
  'scenes.runGoToScenes': 'Open scenes',
  'scenes.runForbiddenTitle': 'GM only',
  'scenes.runForbiddenDesc':
    'Running the game is available only to the table’s GM.',
  'scenes.runArchivedTitle': 'The table is archived',
  'scenes.runArchivedDesc':
    'An archived table cannot be run. Restore the table to continue.',
  'scenes.runActivateError': 'Could not switch the active scene.',
  'scenes.runSceneError': 'Could not load the scene for running.',
  'scenes.runSceneMissing': 'The scene was deleted or is unavailable.',
  'scenes.runSelectTokenHint':
    'Pick a token on the map or in the list to manage it.',
  'scenes.runTokensTitle': 'Tokens',
  'scenes.runPanelToggle': 'Panel',
  'scenes.runStandaloneGroup': 'Standalone scenes',
  'scenes.runNoTokens': 'No tokens on this scene yet.',
  'scenes.runTokenPanel': 'Token panel',
  'scenes.runScenesList': 'Scenes of the table',
  'scenes.runAddPlayer': 'Add player',
  'scenes.runAddPlayerTitle': 'Add a player token',
  'scenes.runAddPlayerDesc':
    'Pick a player sheet from the roster. The token is linked to the sheet and placed on a free cell.',
  'scenes.runAddPlayerEmpty': 'The roster has no available player sheets.',
  'scenes.runAddPlayerLimit':
    'The token limit is reached: there is no room for another token.',
  'scenes.runAddPlayerExisting':
    'This sheet already has a token on the scene — selected it.',
  'scenes.runAddPlayerAdded': 'Player token added to the scene.',
  'scenes.runOnScene': 'On scene',
  'scenes.runCurrentTurn': 'Current turn',
  'scenes.runPosition': 'Position',
  'scenes.runPositionX': 'X position',
  'scenes.runPositionY': 'Y position',
  'scenes.runTvView': 'TV view',
  'scenes.runTvViewAuto': 'As on TV',
  'scenes.runTvViewFlat': 'Flat map',
  'scenes.runTvViewSkew': 'Skew',
  'scenes.runTvViewDiorama': 'Diorama',
  'scenes.runTvViewSaved': 'TV view updated',
  'scenes.workspaceLiveEditWarning':
    'This scene is live. Changes appear on the TV after saving.',
  'scenes.workspaceNoScene': 'Select a scene in the tree to edit it.',
  'scenes.runTvViewFailed': 'Could not change the TV view',

  // Location canvas, presets and auto-arrange
  'scenes.canvasLabel': 'Map canvas',
  'scenes.locationCanvasHint':
    'The map is drawn on a fixed canvas. Scenes must fit inside it: 48×32 is the default, 72×48 fits more scenes, or set a custom size up to 150×150.',
  'scenes.canvasPresetDefault': 'Default',
  'scenes.canvasPresetLarge': 'Large',
  'scenes.canvasPresetCustom': 'Custom ({cols}×{rows})',
  'scenes.canvasCustomTitle': 'Custom size',
  'scenes.canvasCustomHint':
    'Width and height: 8 to 150 cells; the GM picks the size. Scenes must fit inside.',
  'scenes.canvasWidth': 'Width (cells)',
  'scenes.canvasHeight': 'Height (cells)',
  'scenes.canvasRange': 'Whole numbers from {min} to {max} cells.',
  'scenes.canvasLegacyHint':
    'A side larger than {max} cells is kept for compatibility: you can shrink it, not grow it.',
  'scenes.canvasPresetCustomHint':
    'Custom canvas: change the width and height below.',
  'scenes.canvasShrinkBlocked':
    'The scenes do not fit the {cols}×{rows} canvas: {names}. Move or shrink them first.',
  'scenes.gridPresetLabel': 'Scene size',
  'scenes.gridPresetWide': 'Wide · default',
  'scenes.gridPresetSquare': 'Square arena',
  'scenes.gridPresetSmall': 'Small chamber',
  'scenes.gridPresetNoFit':
    'No scene size fits the {cols}×{rows} location canvas.',
  'scenes.autoLayoutGroup': 'Arrange automatically',
  'scenes.autoLayoutGrid': 'Grid',
  'scenes.autoLayoutRow': 'Row',
  'scenes.autoLayoutColumn': 'Column',
  'scenes.autoLayoutNoFit':
    'In this arrangement the scenes need {needCols}×{needRows} cells, but the location canvas is {canvasCols}×{canvasRows}. Arrange them manually or reduce the scene sizes.',
  'scenes.autoLayoutNoFitSuggestLarge':
    'In this arrangement the scenes need {needCols}×{needRows} cells, but the location canvas is {canvasCols}×{canvasRows}. Try the 72×48 canvas in the location settings, or arrange them manually.',
  'scenes.autoLayoutBlocked':
    'There is no free space to rearrange the scenes automatically. Move a scene manually or enlarge the canvas.',
  'scenes.layoutErrorNoSpace':
    'No free space on the location canvas for this scene. Move or shrink a scene, or enlarge the canvas.',
  'scenes.layoutErrorSceneOutOfCanvas':
    'Scene “{name}” does not fit the {cols}×{rows} canvas. Move it inside the canvas or enlarge the canvas first.',
  'scenes.layoutErrorSceneOutOfCanvasGeneric':
    'A scene does not fit the location canvas. Move it inside the canvas or enlarge the canvas first.',
  'scenes.layoutErrorResizeNoSpace':
    'Could not make room: the canvas up to 150×150 is too small. Shrink the scene or move its neighbours manually.',
  'scenes.portalDragLabel': 'Drag portal “{from} → {to}”',

  // Map selection, zoom and transitions
  'scenes.mapZoomHint':
    'Wheel or buttons zoom the map; drag the background to pan.',
  'scenes.mapOverlap': 'Overlap',
  'scenes.selectedSceneLabel': 'Selected scene',
  'scenes.locationNoSelection':
    'Click a scene on the map to select it. The TV shows only the active scene.',
  'scenes.locationPortalsHint':
    'Transitions are drawn on the map as arrows; drag a marker to move it. The TV never shows them; the GM triggers them from the run screen.',
  'scenes.portalsLoading': 'Loading transitions…',
  'scenes.portalsLoadError': 'Could not load the transitions.',
  'scenes.portalRoute': '{from} → {to}',
  'scenes.portalEdit': 'Edit transition',
  'scenes.portalEditNamed': 'Edit transition “{name}”',
  'scenes.portalDelete': 'Delete transition',
  'scenes.portalDeleteNamed': 'Delete transition “{name}”',
  'scenes.portalDialogAddTitle': 'Add transition',
  'scenes.portalDialogEditTitle': 'Edit transition',
  'scenes.portalDialogAddDesc':
    'Link two scenes of this location. The transition starts from a point in cells inside the source scene and is triggered manually from the run screen.',
  'scenes.portalDialogEditDesc':
    'Change the target, label or point of the transition. The source scene stays the same.',
  'scenes.portalSource': 'Source scene',
  'scenes.portalSourcePlaceholder': 'Pick a source scene',
  'scenes.portalTargetRequired': 'Pick a target scene of this location.',
  'scenes.portalLabelTooLong':
    'The transition label can be at most {limit} characters.',
  'scenes.portalPositionInvalid':
    'Enter a point in cells with step 0.5 within the scene: X 0…{cols}, Y 0…{rows}.',
  'scenes.portalPositionHint':
    'Point in cells with step 0.5: X 0…{cols}, Y 0…{rows}.',
  // Adjacent door links (one mutual pair per neighbouring pair of scenes)
  'scenes.doorLinksButton': 'Link doors',
  'scenes.doorLinksTitle': 'Link doors between adjacent scenes',
  'scenes.doorLinksDesc':
    'For each pair of adjacent scenes with doors on the shared side, one mutual pair of transitions is created at the door points. If a pair already has a matching transition in one direction, only the missing reverse side is added. Pairs with manual or non-matching transitions are skipped; existing transitions are never changed or removed.',
  'scenes.doorLinksPairsTitle': 'Transitions to create: {count}',
  'scenes.doorLinksSkippedTitle': 'Skipped: {count}',
  'scenes.doorLinksConfirm': 'Create transitions ({count})',
  'scenes.doorLinksApplying': 'Linking…',
  'scenes.doorLinksDone': 'Transitions created: {count}',
  'scenes.doorLinksDoneComplete': 'Reverse sides finished: {count}',
  'scenes.doorLinksNothing': 'Nothing to link',
  'scenes.doorLinksNothingDesc':
    'Adjacent scenes either have no matching doors or are already linked.',
  'scenes.doorLinksLoadError':
    'Could not load the scenes for linking. Try again.',
  'scenes.doorLinksFailed': 'Could not create all transitions',
  'scenes.doorLinksPartial':
    'Created: {count}. The transitions already created stay in place; run the action again to finish.',
  'scenes.doorLinkComplete': 'finish the reverse side',
  'scenes.doorLinkSkipAlreadyLinked': 'already has transitions',
  'scenes.doorLinkSkipNoDoor': 'no doors on the shared side',
  'scenes.doorLinkSkipNoMatch': 'doors on the shared side do not line up',
  'scenes.doorLinkSkipLimit': 'transition limit reached ({limit} per scene)',
} satisfies Record<string, string>;
