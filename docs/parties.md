---
title: "Tables: dashboard, invites and the table screen"
description: "Tables (parties), roles and grants, invites and joining, the table screen and the partySummary contract"
---

# Tables: dashboard, invites and the table screen

This page describes the user-facing tables layer built on top of the party API:
the dashboard, the table list, creation, invites, joining, the table screen and
the `partySummary` contract. The server model (records, access matrix, grants,
invites, documents) is described in [api.md](api.md) and
[data-storage.md](data-storage.md).

## Terms

- A **table** (UI) is a party/campaign with one game edition.
- A **scene** is a vector map inside a table — floor, walls, water, tokens and
  per-scene initiative; the TV screen shows the active one. Scenes belong to the
  table layer and have their own API and storage.
- A **member** is an account in a table. The role belongs to the membership, not
  to the account: the same user can be a GM at one table and a player at another.
- A **grant** lets a table see a sheet. It belongs to the sheet owner; the GM
  never grants access to someone else's sheet.
- An **archived** table is read-only but alive: it stays in `data/parties` and
  keeps its documents. A **deleted** table is in the trash for 14 days; the
  owner restores it from the Trash tab of `/archive`. The archive is not trash.

## Routes

| Route                                             | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/`                                               | "My Games": per-role table slices above characters, at most three cells per tab, first-run tracks                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `/tables`                                         | Table list: active tables by default; `?archived=1` is the read-only archived list. The header has **Create table** and, when active tables exist, **Join by code**; the dashboard **My tables** card header keeps only **All tables**. Join remains in the empty states                                                                                                                                                                                                                                                                         |
| `/tables/new`                                     | Game → edition → details; the edition is fixed on creation. Steps live in the URL (`?game=…`, then `&edition=…`): reload and deep links open the same step; step transitions and in-step **Back** use `replace`, while the first step's **Back to tables** and the footer **Cancel** are back-like to `/tables`. The wizard therefore occupies one history entry and browser **Back** leaves it to the page it was opened from. The created-table screen keeps the details URL and shows the header arrow (origin, or `/tables` on a cold entry) |
| `/tables/[id]`                                    | Table screen, role-aware; the header arrow returns to where the table was opened from                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `/tables/[id]/gm`                                 | GM scene workspace (`SCENEWORKSPACE`): one scene session serves **Run game** and inline editing (`?mode=edit`); the header switch waits for pending PATCH and updates the URL without reload. Persistent `?scene=` selects the current scene, edit mode adds `?location=`/`?chapter=`; F5 keeps mode and place. The same chapter/location/scene tree is used in both modes; `/tables/[id]/run` is an old alias that redirects here preserving the query. Only the GM may enter; players and outsiders get the shared forbidden state             |
| `/tables/[id]/character/[memberId]/[characterId]` | Read-only sheet through a grant; returns to the table tab it was opened from                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `/join/[code]`                                    | Join confirmation: `GET ?code=` previews the table (name, description, game, edition, default access, `alreadyMember`) without mutating; membership is created only by `POST`. No header arrow; **Back to tables** returns to the previous place (cold: `/tables`)                                                                                                                                                                                                                                                                               |
| `/archive`                                        | Archive page in the order **Characters → Tables → Trash**; `?tab=archive\|tables\|trash` selects it                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `/display/[token]`                                | Public read-only screen for a TV/tablet (bearer token, no sign-in): active scene, party vitals, visible NPC/enemies and initiative; polls `/api/display/{token}` every 2.5 s with `ETag`, revokes and archives answer `404`. On a TV the scene has three views — flat map, skew and diorama (default) — and is auto-fitted to the occupied content and the 4:3 frame (D81); the GM can push a view from the run screen for the current session                                                                                                   |

The **Tables (N)** popover in a sheet header can also start **Join by code**:
the code opens the same `/join/<code>` confirmation, and the sheet can be
attached from the table afterwards.

The dashboard, `/tables`, `/tables/[id]` and `/settings` use the standard content
width; the creation wizard uses the wide column and the join confirmation the
auth column ([architecture.md](architecture.md#page-shell-and-widths)).

For the GM the table’s **Scenes** tab is a **library** built around chapters and
locations. The left panel lists chapters in their manual order (drag and drop,
or the up/down actions in the chapter menu); the selected chapter shows its
locations as cards with a mosaic preview, and its standalone scenes as scene
cards. Scenes without a chapter or location (for example, scenes that had no
folder before the upgrade) appear under **No chapter**, so migration data stays
reachable. A location has a **fixed canvas** of `cols`×`rows` cells (presets
48×32, the default, and 72×48; the editor lets the GM enter a custom size of
8–150 cells per side, while 8–480 stays the technical/import limit for legacy
data and API; D71) and every scene must fit it.
The scene editor offers size presets 24×16 (default), 24×24 and 16×12; a scene
inside a location inherits the location’s `unit`/`size` and background. The
Scenes tab uses one status term, **Live** (RU «В эфире»), for the scene on the
table display: the library counter row carries the single indicator
`● Live: name · 14 / 200` (or `● Not live · …`), scene and location cards show
no status badge (the active card keeps its ring and the activation button its
`aria-pressed`/title), and the old «On TV»/«On screen» wording is gone (D81). A
location card’s image opens a full-screen read-only **location viewer** (D71):
all its scenes are drawn as one composite map at their integer `x`/`y` cells on
the canvas with zoom/pan, the active scene is outlined; clicking a scene tile
opens that scene in the full-screen scene viewer on top, and «Open overview» or
the card’s **Open** button opens the **location overview**. The viewer
shows the location's portals read-only, and at zoom >1 the map can be panned by
dragging anywhere, including over scene tiles (a short click still opens the
scene); the selected chapter, overview and viewer survive a reload through URL
parameters (D72), and the scene viewer is addressable as `sceneView=sc_…`
(D79). Browser **Back** and **Forward** walk the Scenes layers in order
(chapter → location overview → location viewer → scene viewer); the scroll
position of the library and the overview comes back after Back, a new
transition starts at the top, and F5 restores the layer from the URL. The global
back stack treats each layer as a place: returning to the table from a sheet or
another screen restores the Scenes tab and the layer (`tab=scenes` plus the
`chapter`/`location`/`locationView`/`sceneView` parameters), and the header
arrow matches browser Back. The scene editor is not part of this history:
«Готово»/Esc close it and return to the gallery, and
`?tab=scenes&scene=sc_…` still opens the editor once and clears the parameter
(`?scene=` is transient and never becomes a Back target); `tab`, foreign URL
parameters and the hash are kept, and an in-app close of an overlay does not
leave duplicate history records.
In the overview, clicking a tile selects a scene and **Show** makes it live on
the existing table display; the selected-scene panel sits above two sidebar
tabs and stays visible on both, the **Scenes in this location** tab carries the
single status pill (`● Live: name` or `● Not live`), and the **Transitions**
tab holds the portal hint, «Add transition» and the transition list; the
**Table screen** note stays under the tabs (D95). The active tile is marked by
a green ring and `aria-current` (no text badge), the active row and the
selected-scene panel use highlight/ring and `aria-current` and hide «Show», and
the read-only location viewer shows one indicator in its header (D81).
In the overview's scene and transition lists the scene name takes its own
full-width line (up to two lines, full text in `title`) with Show/Edit/⋯ below
it; transition routes and captions wrap instead of truncating, and chapter meta
in the library sidebar wraps to a second line instead of being cut off.
**Link doors** (D78) connects neighbouring scenes: for
every pair of adjacent scenes (touching or at most one cell apart with an
overlap on the other side) that have doors on their shared side, one mutual
pair of transitions is created at the door points. The dialog lists the pairs
to create and the skipped pairs (already linked, no doors, doors do not line
up, or the 20-transition limit); existing and manual transitions are never
changed, duplicated or removed, non-adjacent pairs are left alone, and a
second run creates nothing. If the action has nothing to create or finish, it
says «Нечего связывать»/“Nothing to link” instead of showing the dialog.
Applying goes through the ordinary scene save
queue; if a later PATCH fails, the already created transitions stay, the error
says how many were saved, and running the action again finishes the remaining
pairs. A pair that already has its forward transition at the planned door
point but is missing the reverse one — for example after such a partial
failure — is shown with the **finish the reverse side** badge and only the
missing reverse transition is added; the saved one is left untouched. A
labelled manual transition, or one placed elsewhere or aiming at another
scene, is treated as already linked and never touched; an unlabelled manual
transition placed exactly at the door point cannot be told apart from an
automatic one, so it is completed (the known limitation). The done toast says
how many pairs were created and how many reverse sides were finished.
The overview has a «Lay out
scenes» mode with zoom/pan, a cell grid, edge snaps to neighbours and the
canvas, collision highlighting, guides, X/Y fields and automatic row/column/grid
packing. Overlaps and scenes that leave the canvas (`scene_out_of_canvas`) are
blocked before the request, and the server repeats both checks. Changing a
scene's grid inside a location is auto-fitted on save (D72): the canvas grows
up to 150×150 (per-side, or the current legacy side above 150) and overlapping
neighbours are pushed to the nearest free cells; if no room can be found the
save fails with a clear message. The composite
map and the location viewer use the GM scene preview (tokens, HP and hidden
markers are visible to the GM, D66/D71); the TV still shows only the active
scene. On a phone the library and overview are read-only; a tablet and desktop
can edit.

The GM can create, rename, reorder and delete chapters and locations; a chapter
can be deleted only when it is empty, and deleting a location keeps its scenes,
turning them into standalone scenes of that chapter. In the scene editor the Hand tool’s second row offers 25/50/100/150/200% scale
presets (Fit is in the zoom section), the knife has Split and Window modes
(walls become open pieces/arcs, Window cuts an opening of 1–3 cells, filled
ellipses split smoothly), and the Scene tab no longer repeats the table-screen
link (it lives under the table tabs on every tab, D92). The full-screen scene viewer can be
panned by dragging after zoom. A scene can be created in
the selected chapter, added to a location from the same chapter, moved between
chapters/locations or left without a parent; moving into another location
resets its position to `0,0` after confirmation. A standalone scene whose grid
or background differs from the target location can be matched explicitly; a
scene already in a location does not expose shared grid/background fields in
the editor (the location owns them). The location dialog offers the canvas presets
48×32 and 72×48 plus editable **custom width/height** fields (8–150 per side,
D71): a legacy side above 150 can be kept or reduced but not grown; the server
still accepts 8–480. Resizing the canvas does not rewrite scenes and is refused
while a placed scene would leave it. Errors and limits
are shown in place: overlap names the blocking scene and cell, a scene outside
the canvas names the scene and canvas size, grid/background conflicts explain
which location owns the values, and the 50/30/20/200 limits are explained.
A **New scene** tile opens the name dialog with the 24×16 / 24×24 / 16×12 size
presets; a scene created inside a location inherits its shared grid/background
and takes a free cell inside the canvas. The player’s
read-only Scenes tab remains a flat gallery: the same auto-fitted previews
(D81) and visible-object counts, the active scene is marked by a ring rather
than a text badge, and a card opens the same full-screen viewer, but
with no pencil, activation, delete, create, layout or drag controls. Player
scene cards count shapes only — tokens never reach a player payload, so there
is no token count — and the player viewer shows the flat map without tokens,
HP, portals or initiative. Above the gallery, a **Locations** block lists the
locations the GM opened to players (`visibleToPlayers`, party v5, D88); a card
opens a composite map of **all** the location’s scenes on the shared
`SceneCanvas`/`SceneSvg` renderer (pan, zoom, fit; scene names; no tokens,
portals, Live badge or overview), and clicking a scene area opens that scene’s
viewer (a scene inside an open location is readable even when its own flag is
off). The counts and the active-scene mark come from `/scenes/visible`, which
counts visible objects only, reports the active scene id only while that scene
is opened to players, and includes the visible locations. Both the list and
the opened scene are polled every 4 s with the
visibility pause used by the rest of the table, so a scene the GM opens or
hides during a game appears without a reload; a failed list shows a retry
button.

**Scene authoring (D83).** The scene editor has four inspector tabs —
Properties, Layers, Scene and Initiative. **Layers** lists the map’s objects
top-first, shows a flat group as a collapsible block and tokens in a separate
section; selecting a row selects the object on the map (Ctrl/Cmd-click toggles
one item, Shift-click selects a range), `+`/`−`, Alt+arrows, Alt+Shift+arrows
and the buttons move layers ±1, to the front or to the back, a group moves as a
block, and Copy/Paste sit in the same panel. A single polygon, polyline, path or
arc shows vertex handles on the map: drag vertices, anchors and Bézier control
points (with guides) or the arc centre, radii and endpoints; double-click an
edge adds a vertex/anchor, Delete removes one where the minimum count allows,
arrows nudge (Shift — a larger step), and `largeArc`/`sweep` switch for arc
segments of a path. One gesture is one undo, and handles follow rotated, scaled
and skewed shapes. The **Scene** tab has **Export scene** (Flat map / Skew 30° /
Diorama as SVG or PNG, 1×/2×, scene or transparent background; hidden GM tokens
are never included and the file is saved on this device), **Duplicate scene**
(a hidden copy named `… (copy)` in the same location or chapter, with new ids,
remapped groups and initiative, no portals and sheet links kept) and **Save as
template**. When creating a scene, **Template** offers Empty, Room, Corridor,
Arena and Camp/tavern presets plus your own templates saved on this device (up
to 20 per table); a template brings its grid, background, texture, shapes and
tokens — never portals, initiative or sheet links — and in a location its grid
must fit the canvas. **Copy**/**Paste** transfer selected shapes, groups and
tokens between scenes and tables as JSON; coordinates are shifted and clamped
into the target grid and the limits checked before anything is inserted, and
sheet links are stripped when the source table differs or a PC sheet would be
duplicated (a toast reports how many). Adaptive level-of-detail sampling and
the shared label layout lighten dense maps and keep long labels readable
(wrapped, shrunk in the diorama, truncated with the full text in the tooltip and
accessible name) without changing the saved geometry.

**Token groups (D84).** In the scene editor tokens can be grouped into a flat,
homogeneous group that moves as one formation. A plain click on a single token
selects its group; Ctrl/Cmd or Alt picks only that token; Shift toggles the
group (Ctrl/Cmd+Shift — that token). In a stack, a plain click cycles single
tokens, Alt+click steps to the next token alone (from the second when none of
the stack is selected), Ctrl/Cmd+click picks the top token without cycling, and
Shift+click toggles the top token's group (Ctrl/Cmd+Shift — only that token). A
selected group or multi-selection is not narrowed by a click; a marquee over
tokens expands to whole groups, and a stack or partial group can be selected
through **Select group** in the context menu (right-click/`⋯`) or the
inspector/token-panel group actions; the second toolbar row shows the group
size or the mixed-selection hint. Dragging a selected group or pressing the
arrow keys moves every member by the shared clamp (the formation stops at an
edge instead of squashing; one gesture/step is one undo); a single selected
token moves alone. Group/Ungroup buttons and Ctrl+G / Ctrl+Shift+G work for
tokens; a mixed primitive+token selection disables grouping and shows the
hint (Ctrl+G / Ctrl+Shift+G show it as a toast without changes). Token groups
have no resize/rotate handles — only the move — and grouping never changes HP,
initiative, visibility or sheet links; the GM run screen shows the group label
but keeps those per token and is read-only for grouping. The TV and the players
never see a token `groupId`: the display/player payload and render model omit
it, so the TV/player screens are unchanged. The grouping keys are
`scenes.selectGroup`, `groupActions`, `tokenGroupLabel`, `tokenGroupHint`,
`tokenGroupAria` and `groupMixedHint`; `scenes.runCanvasHint` mentions the group
move and single-token selection. The visual specs are
`scene-token-groups.spec.ts` and `scene-token-groups.tablet.spec.ts`.

**Wall modes (D103) and wall thickness on every shape (D85).** Since scene v12 a closed `role: 'wall'` shape carries `wallMode: 'line' | 'area'`: line keeps a contour, area fills the footprint (and can carry holes); new closed walls default to area, open walls never store it. Since scene v11 every shape has a
thickness. The Properties tab shows **Stroke width** (`scenes.strokeWidth`,
0.1–2 cells, step 0.05, `readOnly` disabled) for a single selected shape only
where the stroke is visible — `rect`, `ellipse`, `polygon` and closed `arc` at
`wall`/`door`/`hazard`/`dash`, `polyline`/open `arc` always, a `path` with an
open contour or `wall`/`door`/`hazard`/`dash`, never a label; a plain closed
fill hides the field but keeps the stored value, and a group selection hides
it. The field displays the effective value (explicit `width`, else 0.24, else a
door's 0.2) and writes through `updatePolylineWidth`; the TV diorama and flat
map use the same `width` for the prism and the stroke (`wallWidthCells`), while
default widths keep the existing TV/player look. `width` survives transforms,
vertex editing, duplicate, copy/paste, templates and the knife; a Boolean
result does not inherit it. The visual spec `scene-stroke-width.spec.ts`
checks the TV diorama/flat thickness at 1.2 vs 0.24 and the editor field/PATCH.

The GM also gets a **Run game / Edit** workspace at `/tables/<id>/gm` (button in
the table header; `/tables/<id>/run` redirects here): the same scene session
and tree serve a full-bleed run mode and inline editing (`?mode=edit`), switchable
without a page reload after pending saves flush. In run mode geometry and
primitives are read-only, while tokens are live — select/shift-select, drag with
cell snapping, visibility, `showHp`, HP/manual vitals, position and the scene's
initiative tracker. `Add player` puts a PC token from the roster (or selects
the existing one), enemies/NPCs are only manipulated. Editing adds the location overview and the inline scene editor on the same node; location groups in the tree open the overview, scenes return to the editor. The phone keeps run-only read-only access. Changes are autosaved to
the same `SceneRecord` with `If-Match`, with undo/redo and the usual conflict
dialog; there is no Save button. For a token linked to a character sheet the
run screen and the GM previews (gallery cards, location map, overview rows)
show the sheet's live current/max health, falling back to manual vitals when
the sheet is unavailable; the TV and players keep their own allowlist HP. On
the TV the diorama and the flat map honour a shape's stroke width (thickness) —
for every shape since v11 (D85) — and dashed style as set in the editor. The run screen keeps the full grid (the
auto-fit frame of D81 is for the TV, the scene viewer and the previews) and
lists the location's scenes: its header shows the current scene name and its
location/chapter context (full text in `title`; readable in full at 1024 px)
and one air badge (`gm-run-tv-status`) that is a toggle for the **current**
scene: green «Live»/«В эфире» when the scene is the active one, grey «Not
live»/«Не в эфире» when it is not. Clicking it turns the current scene on air
or takes it off air (the TV then shows the placeholder); at the GM it is a
button, on a read-only phone it is a status. The reason of an inactive TV link
is kept in the badge's `title` (`screenExpired`/`screenArchived`/`screenBlocked`/
`screenIdleHint`). Opening a scene from the scene list only opens it for the
GM: the broadcast stays on the previously active scene, so the GM can prepare
the next scene without showing it to the players. Portal transitions remain the
explicit exception and activate the target scene; “Run game” and a persistent
`?scene=` only open the scene and do not change the broadcast — the single air
toggle lives in the workspace header. Both scene
lists show a green dot for the live scene and a highlight plus `aria-current`
for the currently opened one (no text badge). The header carries no
`Live: name` / `Not live` scene badge and there is no separate «Show live»
button in the GM-RUN Initiative panel. It links
to the editor for the current scene and back to the table; on a phone it is
read-only. The run screen has no app header: its own **Back to table** button
flushes pending saves and returns to the previous table place — normally the
table with the same tab and Scenes layer it was opened from — and replaces to
the table overview on a cold entry or when there is no previous table place.
Error and unavailable run states carry their own Back/Retry controls. Scenes can
contain **transitions** (`ScenePortal`: target scene in the same location, cell
point, optional label).
The GM authors them in the editor's Scene tab (Transitions section) and in the
location overview (markers/arrows on the map and a transitions list: source
scene, target scene in the same location, label, `x`/`y`, saved through the
scene PATCH), then clicks a portal marker in the run screen to make the target
scene active; tokens, HP and initiative stay in their own scenes and are never
moved automatically. Portals are GM-only: they are not rendered on the TV or
in the players' gallery, and the display/player allowlists do not change.

The read-only viewer auto-fits the scene to its content frame (D81) and zooms
with the mouse wheel as well as the `−`/`+`/fit controls, and the GM can jump
straight into the editor from its header. The
editor opens over the whole app. On a tablet (768–1299 px) the properties panel
becomes a slide-over opened from the header, and the editor’s controls get 40 px
touch targets; a phone still only gets the gallery and the read-only viewer.
On the Scene tab the air badge is the same two-way toggle («Live»/«Not live»):
it sends the scene on air or takes it off air and replaces the old separate
«Show live» button (also removed from the Initiative tab and the GM-RUN
panel); the activation circle on library cards toggles the same way, and
read-only surfaces keep it as a status. The editor header carries the back
button (`ChevronLeft` + «Back to scenes»,
like the location overview; the old raw `←` is gone), the save state,
undo/redo, Save and Done, and the
right panel has four tabs:
**Properties** (the selected shape or token), **Layers** (flat top-to-bottom
list with order/move, eye/lock and group blocks, D83), **Scene** (name, grid,
background,
surface texture, player visibility and transitions; the active scene is marked
«Live»/«В эфире»; the display link is in the table-screen block under the tabs
(D92); the shared grid/background of a scene in a location is read-only and
owned by the location) and **Turns** (initiative). Closing the editor via Done or `Esc`
saves a dirty draft first (conflict/error keeps the editor open) and returns
to the gallery. Phone and
archived tables stay read-only.

Unsaved changes also survive leaving the scene and reloading the tab: the
editor keeps a per-scene draft in the browser tab, upgrades a draft saved under
an older scene schema (v5–v10) to the current one when it can, and merges it
only when it is based on the same server revision and the same scene —
otherwise the draft is dropped with a clear toast and the server scene is not
touched. Restoring a draft does not save it by itself. A save that takes longer
than 12 seconds does not hold Done/Esc forever: the editor stays open, the
draft is kept and a toast says that saving is taking longer. Quick switches of
the active scene follow the last click (a late answer cannot jump the highlight
back), Space turns the map into the Hand tool only when the focus is on the map
(as opposed to a field, button or menu), and Escape closes the tablet
properties panel first, then releases the Hand tool, then leaves the editor.
The shape properties offer **Dash**, **Dash spacing** and **Stroke width** where
the model allows them: since scene v11 the thickness is available on every
shape (`rect`, `ellipse`, `polygon`, `polyline`, open or closed `arc`, `path`;
0.1–2 cells, step 0.05, default 0.24, a door without `width` draws 0.2) and the
field is shown only where a stroke is visible — `wall`/`door`, `hazard`/`dash`
and open contours; a plain closed fill hides it and keeps any stored value, and
a label has none. With the diorama renderer the stroke width sets the prism
thickness, and a dashed wall shows dashed visible edges in the diorama as well
as in the flat map.

Inside the editor, dragging on empty space draws a selection marquee that
picks up shapes and tokens together; Shift-click toggles a single object. The
group panel can move, duplicate and delete the selection, change the layer
order and apply a surface role to every selected shape (layer and role stay
shape-only; group scale/rotation is out of scope for this version).

A token’s Properties tab collects HP (a bar plus manual current/max for
unlinked tokens), kind and size, opacity, the linked sheet with an “Open
sheet” shortcut, token layer order and both visibility switches. Double-click
a label to edit its text in place; double-click a rectangle or ellipse to open
a small panel with X/Y/W/H and the surface role right on the map. Arrow keys
nudge the selection by half a cell, Shift+arrows by 2.5 cells. Alongside the
explicit Save there is a safety autosave once a minute and a save when the
editor closes.

The editor itself is a vector canvas
(rectangle, ellipse, polygon, line, label, token; drag, resize, layers,
opacity, line thickness, boolean merge/subtract; wheel zoom and Space/middle-
button pan) and an inspector with per-scene initiative (enabled toggle, round,
next/previous turn, manual values) plus manual current/max vitals for unlinked tokens (neutral “HP / Wounds” label, so
the core stays game-agnostic). It saves with an explicit
Save button / `Ctrl+S` plus a 60-second safety autosave and a conflict dialog on
`409`; a scene edit never moves the party `rev`. Unsaved edits are kept when the
GM switches scenes (a save/discard dialog appears) or leaves the Scenes tab (the
draft is restored from `sessionStorage` when the same scene revision is opened
again). Each scene has a
`visibleToPlayers` switch (default off): players get a read-only Scenes gallery
of only the scenes the GM opened, with hidden tokens and `showHp: false`
vitals filtered by the server — in fact player scene and location payloads
carry no tokens at all (D88). Players see the **same card templates as the
GM** (D96): scene cards are the shared `SceneCard` and location cards use the
shared `LocationCard` in a read-only, player-audience mode — the same 16:10
preview, title, two meta lines (counts; grid size · cell step · background) and
**Open** button, but the player's location preview is the token-free composite
from `/locations/visible/:id` (empty locations show the same empty state),
clicking the preview or the button opens the player location viewer, and no GM
edit/menu actions appear; scene cards omit GM actions and count shapes only. Locations have their own `visibleToPlayers`
switch in the location dialog; an opened location is shown as a composite of
all its scenes, and a scene of an opened location is available to players even
when its own switch is off. The GM scene viewer and the GM location viewer
share one dark shell, header and zoom footer (D89): the scene viewer switches
flat/skew/diorama and X-ray (remembered separately from the TV view), shows
“Run game” for the GM and opens the editor; the GM location viewer renders the
composite with tokens, hidden markers, HP and portal markers, opens a scene
from a click and keeps one Live indicator in the header. The location overview
and editor keep the schematic `LocationMap`. Negative HP is preserved rather than clamped:
both Dark Heresy editions allow critical wounds below zero, so the TV prints
`-5/20` and leaves the bar/ring empty instead of showing a fake `0/20`.

The display screen (`/display/[token]`) is a separate full-bleed page without
the site header or footer: it is meant for a TV or a tablet standing on the
table. It has its own theme (light/dark/warm — the same global preference) and
RU/EN switch, keeps the screen awake with the Screen Wake Lock API, and shows
only what the server allowlisted: hidden tokens and `showHp: false` vitals never
reach the page. The party panel lists **every** PC grant of the table, not just
the active sheet, and a linked PC token with `showHp` draws its HP ring from the
same `partySummary` allowlist as its card. The TV auto-fits the active scene to
the occupied content and the 4:3 frame (D81); its header controls follow one
standard row — the «Live»/«В эфире» status pill (`display.live`, the link state),
32×32 outline buttons and h-8 groups — and under a GM view override the view
buttons are disabled, with the lock explained in `title`/`aria` rather than a
visible «Chosen by the GM» badge. The GM issues, rotates and revokes the one link per table; the token is
HMAC-derived from the instance secret, the table id and the issue time, so the
same link is visible in the panel at any time while only its hash is stored.
The panel reports the link honestly: `state` is `expired`, `archived` or
`blocked` when the TV would answer `404`, and only an active link offers the
address and the copy/open actions; a `stale` link (the instance secret changed)
keeps working by hash but has to be reissued to show its address again.
The “Table screen” block (`DisplayLinkBox`) sits on the table page right under
the tab strip and is visible on **every** tab (overview, characters, notes,
handouts, journal, scenes, members, settings — D92), not only on Scenes: the
link belongs to the table as a whole. The status, the address and the
copy/open actions look the same for both roles, and the player only loses the
issue, reissue and revoke controls (`audience` prop of `DisplayLinkBox`). A GM
can issue, reissue or revoke the link from any tab; on an archived table and
on a GM phone the block stays read-only (management buttons disabled; a stored
link shows its archived status, no stored link shows a disabled «Create
link»). A player sees the block only while the link is
active (no active link — no block at all, since there is nothing to open). In
the scene editor overlay the block is not duplicated: it stays on the page
behind the full-screen editor.

## First run and dashboard

An empty account (`tables = 0`, `characters = 0`, welcome not dismissed) sees
two tracks instead of the dashboard: "I run a game" → `/tables/new` and "I play"
→ `/new` or the invite dialog. The choice does not fix a role; dismissing the
screen stores `welcome-dismissed` in `localStorage` and shows the normal
dashboard. The screen disappears on its own once a table or a sheet exists.

The dashboard shows at most three cells in the **My tables** grid. The role
tabs slice the list: **All** — the latest table plus a create tile and a join
tile; **Running** — the latest two tables you run plus a create tile; **Playing**
— the latest two tables you play in plus a join tile. Everything else lives
behind **All tables** on `/tables`.

The grid has one phone rule and one `md+` rule (phone = `< 768 px`, not `sm`):

- **Phone (`< 768`):** one column for both **My tables** and **My characters**.
  Table action tiles are compact, like the character action tiles: icon plus
  label, no description, 64–72 px high. The table card keeps its natural 234 px
  height; the character card is the compact phone card (about 218 px). The
  table section no longer holds a fixed 234 px row on the phone, so switching
  tabs may change its height; tiles stay compact and equal in every tab.
- **`md+` (768 and up):** two columns from 768 and three from 1024, with every
  row at least 234 px: a table card and an action tile share one cell size,
  including an empty tab, so switching tabs does not change the section height.
  The title is clamped to one line, and the grid does not reflow by tab.

`CreateCardTile` is compact below `md` (`min-h-[64px]`, 20 px icon, description
hidden) and returns to `md:min-h-[200px]` with a 32 px icon and the description
on `md+`. In the 641–767 band the phone layout still applies (one column,
compact tiles); only density and dialog rounding switch at `sm` 640. The
character grid on `md+` keeps its own `repeat(auto-fill, minmax(18rem, 1fr))`
rule.

The tab counts are "All / Running / Playing"; the cards show the edition, the
member and character counts and the latest journal date. Those counts describe
what the viewer can open: for a player they include only the members and sheets
their settings expose, so the header and the roster never disagree.
`lastSessionAt` comes from the journal, not from the table's `updatedAt`:
renaming a table must not look like a played session.

## Invites and joining

A code is eight Crockford base32 characters. Only its HMAC is stored in
`party.json`; the code itself is derived deterministically from the party id,
the issuance moment and the invite key, so the GM can see the active code, link
and QR again after a reload without the data directory containing the secret.
A code whose stored hash does not match the re-derivation (for example after
the invite key changed) is not accepted on join and cannot be shown: the dialog
says so and offers a new code. Old random codes are cleared by the offline
upgrade (D52). **Reissue** kills the previous code
immediately (including links already shared), **Revoke** removes it; both ask
for confirmation, and the dialog does not close after either action. The dialog
also lists who already joined.

The default access for new members is the GM's preference for which sections
of players' sheets to see, saved through `PATCH /api/parties/{id}` as
`settings.defaultGrant`; it is not a requirement for the player and not a
permission on the GM's own sheet. A new table starts in the **manual** state:
a full sheet with all four sections off (`notes`, `sheetNotes`, `backstory`,
`quests`). Three presets are offered on top: **Full sheet** (sheet plus all
sections), **Without personal** (sheet without the GM notes and backstory) and
**Visiting card** (summary only). A preset applies to new grants only — already
issued grants keep their mode and sections. A hand-picked combination is not
forced into a preset; the tiles simply show none selected, and all-off is
shown as **Custom**. `POST /api/parties` without `settings` writes the all-off
default; old `party.json` files without `defaultGrant` read as all-off too.
Explicit partial `permissions` keep the existing strict fill-up (missing flags
are `true`), so older clients stay valid.

Named invites live in `parties/<id>/invites.json` (v1), separate from
`party.json` so its schema does not change. The GM creates one with a label
(1–40 characters) and a one-time code; the code is shown once and only its HMAC
is stored. The list shows only active (`pending`) invites, without the code;
a pending invite can be revoked, and the row disappears from the list
immediately. Accepted, expired and revoked invites are not listed there — the
people who joined are in **Already joined** — while the API keeps returning
their terminal statuses (`accepted`, `expired`, `revoked`) for as long as the
record is kept. Terminal records are retained for 7 days counted from
`revokedAt`, `acceptedAt` or `expiresAt` (`PARTY_LIMITS.namedInviteRetentionDays`)
and are then pruned automatically on list/create/revoke and by the startup and
daily party sweep; `pending` records are never pruned, and the file is rewritten
only when something was actually removed. A party holds at most 20 active named
invites; the limit counts only `pending` records and does not change. Creation
and revocation are GM-only, rate-limited and refused on an archived table.
Joining accepts both sources: the common code in `party.json` and any pending
named code; a revoked or expired named code answers `404`. A named join marks
the invite accepted in the same critical section as the membership write and
does not increase the common code's `uses`.

`/join/[code]` is a confirmation screen: `GET` renders it and never mutates.
Membership is created by `POST /api/parties/join` with the code in the body, so
a link preview or a click does not add a member. The page first asks
`GET /api/parties/join?code=` for a read-only preview — table name, description,
game and edition, the join-time default access and `alreadyMember` — and shows
it above the button; the game is displayed next to the edition, never the
edition alone. The preview does not consume `uses`. Unknown, expired and
exhausted codes share one `404`; an existing member gets an idempotent `200`.
The page has no header arrow: **Back to tables** returns to the previous place
when it is the table list (browser-history step) and otherwise replaces the
current entry with `/tables`, so a cold invite does not leave a dead Back.

## The table screen

The selected tab is part of the address: `?tab=overview|characters|notes|handouts|journal|scenes|members|settings`.
Opening a link or reloading the page restores the tab, an unknown or
role-forbidden value falls back to **Overview** (a player never gets the GM
notes tab, not even through a direct link). Switching tabs rewrites the address
with `replaceState`: it does not add browser-history steps, so **Back** returns
to the previous page, not to the previous tab. Because the tab is part of the
place, returning to the table from a read-only sheet, an own sheet or another
page restores the tab that was open when the link was followed; browser Back and
the header arrow do the same.

The header has one back arrow on table screens; it leads to where the table was
opened from: dashboard → table → Back returns to the dashboard, archive → table
→ Back returns to the archive with its tab, and a cold entry (bookmark, new tab,
direct URL) falls back to `/tables`. There is no fixed `/tables` override, so
the arrow and browser Back agree. The content area has no second "Back to
tables" button; when the table fails to load, the unavailable state replaces the
screen and carries its own exit controls (see
[architecture.md](architecture.md#back-navigation)).

The tab set depends on the role:

- **Overview** — roster preview, latest session, members.
- **Characters** — roster cards with a search field. The game and edition are
  shown once in the table header, not repeated on every card. A card of the
  viewer's own sheet — a PC for a player, an NPC for the GM — is marked **My
  character** (own NPC card: the GM badge), is accented and always leads to the
  editable sheet whatever the grant mode says; the mode badge stays
  informational. For a player every other card is a card only: another player's
  PC and a players-visible NPC never open a sheet (`403 summary_only`), and the
  roster reports them as `summary`. The GM reads grantees' sheets by grant, so
  on the GM's roster a foreign `sheet` grant opens the read-only copy. A
  `summary` grant on a foreign sheet shows only the card and the
  **Summary only** label. The player's own card carries **Open sheet** and
  **Remove from table**; the latter asks for confirmation and sends the
  remaining grants as the full `PUT /grants` list.
- **Notes** — GM only; players never receive the payload. Note bodies are
  Markdown and render as such in the cards (heads, lists, links; raw HTML is
  shown as text) (D90). The card has a **View** action that opens the note in a
  dialog with the same Markdown and an **Edit** button; the edit form has a
  **Preview** toggle that renders Markdown under the textarea without losing
  the input.
- **Handouts** — members see documents allowed by `visibility`; the GM edits.
  The form chooses the audience: **All players** or **Selected players** with
  checkboxes for joined players. An empty selection cannot be saved; for the
  GM the card shows **All** / **Selected (N)**, matching what the API filters,
  while a player sees the neutral **You have access** badge without a count or
  member list, and the player `/shared` response carries no `visibility` (D87).
  Handout bodies are Markdown too, with the same card rendering, View dialog
  and Preview toggle.
- **Journal** — sessions with date, recap, XP and loot; `gmNotes` exists only in
  the GM payload. The GM header has **Record session**: one click switches to the
  journal and opens the new-session form with today's date pre-filled (the day
  is the UTC date, the same one the "today" relative label uses). The same state
  is addressable as `?tab=journal&session=new`; the `session` parameter is
  consumed when the form closes, so a reload does not reopen it. Players have no
  header button and never see the form.
- **Settings** — GM only (archived: read-only); see [Table settings](#table-settings).
- **Members** — each row has the profile avatar (derived from the display
  name), the name, the role, a "you" badge and the join date; the GM comes
  first, players follow by join date. A player can **Leave table**, the GM can
  **Remove** a player; both ask for confirmation. Leaving or being removed drops
  the membership and that member's grants but never the sheets themselves. The
  rule also applies to an archived table: read-only covers the content, not the
  membership. The GM cannot leave and cannot be removed.

The owner-GM also edits the table name and description from the header
(**Edit table**, `PATCH /api/parties/{id}`); the edition is fixed, and an
archived table hides the action.

A player attaches their own sheets from the **Characters** tab with the
**Characters & access** button in the roster header: the dialog lists the
caller's sheets of that edition and saves the whole selected set through
`PUT /api/parties/{id}/grants` with `If-Match` on `grantsRev`. Grants that already exist keep their `mode` and
`permissions`; unchecking a sheet removes its grant. The same button is offered
after joining by code — the table opens on the characters tab and the welcome
banner carries it — so a new member has a direct path to a character. The dialog
is the only entry: rows are compact (checkbox, name and the **In table** / **My
character** / **Summary only** badges), and the access editor is a collapsed
section with a one-line summary (mode plus the number of allowed sections), the
three presets from `grant-presets.ts` (**Full sheet**, **Without personal**,
**Visiting card**, or **Custom** for a hand-picked combination) and the
notes/sheet-notes/backstory/quests sections. The mode hint appears once for the
whole list, the multi-table warning is a single alert, and the footer shows the
selected count next to Cancel and Save. A GM cannot grant someone else's sheet.

The GM's own sheets are a separate collection. The roster header button reads
**Add NPC** until the GM has own NPCs and **NPC & access** after that; the dialog
lists the GM's sheets of the edition and marks each one as visible to players or
hidden. A hidden NPC stays in the GM roster and disappears for players, so a
special character can enter a session and be hidden again later. The visibility
switch on an NPC card applies the same change in one click, and the card shows
the grant's access mode. A visible NPC reaches players as a **card only**: the
switch shares the visit card, not the full sheet, and the full sheet answers
`403 summary_only` for a player. The GM always opens an own NPC from its card —
the editable sheet, even when the grant says **Summary only**. This uses
`PUT /api/parties/{id}/npcs`; player grants are untouched.

The NPC dialog uses the same access editor as a player grant: **Full sheet** or
**Summary only** plus the notes/sheet-notes/backstory/quests sections, the
presets and the same `409 grants_conflict` handling. A hidden NPC keeps the
fields so its access can be prepared in advance; the explanation that players do
not see it yet sits above the editor, not instead of it. **Remove from table**
in the same dialog drops the NPC from the saved list. Both roles share one
component, so the two kinds of grant cannot drift apart.

The page polls the table card, roster, document panels and journal every **4 s**
(`use-party-polling`): only while the tab is visible, one request in flight,
`If-None-Match` with the `ETag` (`304` costs no render), and an
`AbortController` on unmount or tab switch. A background error never replaces
data that is already visible; `401` sends the user to sign-in, `403`/`404` stop
polling and show the access error. Edits use `If-Match` with the document
revision (`428` without it, `409` on a mismatch).

Archived tables open read-only; see [Archived tables](#archived-tables). The
read-only sheet is shared by the table view and a guest link: editing controls
(damage, rest, experience, point steppers, spell slots, select triggers) are
disabled or hidden, while reading controls — tabs, collapsible sections,
popovers, dialogs, and buttons that open read-only content (backstory, the XP
log, sandbox note tabs and journal) — stay usable. A reading button without
ARIA disclosure semantics is marked `data-readonly-allow`; an editing trigger
that Radix exposes as a disclosure (Select) is marked `data-readonly-block`.
The rule lives in `src/lib/share-readonly.ts` and is enforced by
`SharedSheetView`; guest writes are rejected by the server (no session).

## Table settings

The **Settings** tab exists for the GM only (a player never sees it, and a deep
link falls back to the overview). It holds four visibility switches and the
default access for new grants:

| Setting                     | Default                      | Effect                                                                                                           |
| --------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `playersSeeRoster`          | `true`                       | The member list and character cards of others are visible to players.                                            |
| `playersSeeOtherCharacters` | `false`                      | Other players' PC cards are shown read-only (card and vitals, no full sheet). Requires the roster to be visible. |
| `playersSeeHandouts`        | `true`                       | The handouts tab is visible and `GET /shared` is open to players.                                                |
| `playersSeeJournal`         | `true`                       | The journal tab is visible and `GET /journal` is open to players.                                                |
| `defaultGrant`              | sheet, all four sections off | The GM's preference for future grants; presets and manual sections, see above.                                   |

The server enforces the same switches: with `playersSeeHandouts` or
`playersSeeJournal` off a player gets `403 handouts_disabled` /
`journal_disabled`, and another player's full sheet stays `403` regardless of
the cards shown. GM notes have no switch — players never receive them. Old
`party.json` files without these fields are read with the defaults above; the
settings are saved with `PATCH /api/parties/{id}`. An archived table keeps the
settings but shows them read-only.

## Archived tables

Archiving is an owner decision, and it is not deleting. The owner moves an
active table to the archive from its card on `/tables`: the owner-only actions
next to **Invite** carry **Move to archive**, and a confirmation dialog explains
that the table leaves the active lists while players keep read-only access until
it is restored. The card then disappears from `/tables` and from the dashboard,
and the **Archive (N)** button in the `/tables` header grows by one. Restoring
puts the table back into the active list; the archive itself has no timer.

The archive lives on the **Tables** tab of `/archive`, the second tab between
the character archive and the trash. The `?tab=archive|trash|tables` parameter selects
the tab and is kept in the URL, so a reload and a shared link open the same tab;
without it the character archive opens. Switching tabs replaces the current
history entry, and returning to `/archive` from a table or another screen
restores the tab from the address. The tab carries its own count, an empty
state and a retry on a load error. A card shows the caller's role, the edition,
the archive date and the member/character counts. The owner gets **Restore** and
a separate **Move to trash** action with its own confirmation: the second one
removes the table for everyone and keeps the directory in `.trash/parties` for
14 days. The owner then sees the table in the **Trash** tab, can restore it
until the entry expires, or purge it permanently (individually or with **Clear
trash**, which clears sheets and tables together); the automatic 14-day cleanup
remains the fallback. A player gets **Open read-only** and the note that the GM
restores the table; no management action is rendered. The tab also states the
rule in words: an archive is not trash — it stays indefinitely, while the trash
has a timer. Like the character tabs, the archive and trash sections use the
same shared card and section layout; archive and trash reuse `PartyCard` (role,
edition, counts and actions), while character cards reuse the `CharacterCard`
view. The trash card takes edition and member/grant counts from the trashed
`party.json`, hides the open link and shows deletion/retention dates. **Clear
archive** on the Tables tab moves the owner's archived tables to the trash;
archived tables where the caller is only a player stay in place.

`/tables?archived=1` is a read-only deep-link view of the same list for users who
bookmark it: cards, an empty state and a **Back to active tables** action, but no
restore or delete — management lives only in `/archive`. **Back to active
tables** is a back-like control: it steps back to the active list when that is
the previous place, and otherwise replaces the current entry with `/tables`;
the archived view syncs with the URL on browser Back/Forward, so the list and
the address do not diverge. The `/tables` header
shows the **Archive (N)** button only while at least one archived table exists,
and the dashboard never lists archived tables.

An archived table keeps its directory in `data/parties` and stays readable by
every member: the card, the roster, the journal, GM notes and handouts, and a
sheet opened through a grant in read-only mode. The marker is `archivedAt` plus
the server-only `archivedBy` (the owner uid), which is never part of `PartyView`
or any response. The table screen additionally shows an "Archived" badge and an
info banner that explains why the screen is read-only and, for the owner, that
the table is restored from the archive page; a player sees that the owner
restores it.

The screen becomes read-only for both roles. The invite button, the party
settings (roster visibility and the default grant) and every add/edit/delete
action on documents and journal sessions are hidden, and the server answers
`403 party_archived` for those mutations anyway, so a stale tab or a hand-made
request cannot write. An invite code issued before archiving is paused:
`POST /api/parties/join` answers `404 not_found` for it, the code cannot be
reissued or revoked until the table is restored, and the status read stays
allowed. Reads keep working: `GET /api/parties` with `?archived=1`, the table
card, the roster and the read-only sheet through a grant.

Only the owner restores or deletes an archived table; both actions live on the
"Tables" tab of [`/archive`](../src/app/archive/page.tsx). Restoring clears the
mark and returns the screen to editing; deleting is a separate action that moves
the directory to `.trash/parties` for 14 days; the owner restores or purges it
from the Trash tab while the entry is live — an archive is not trash. The
table display endpoint (`/api/parties/<id>/display`) keeps the stored link
record while a table is archived, but the public screen answers `404` until the
table is restored; restoring brings the same link back (D39/D44).

## Multi-table warning

One sheet can be attached to up to ten tables of the same edition. The sheet
data is shared: HP, inventory and notes change everywhere at once. The
"Tables (N)" popover in the sheet header warns about this and links to the
tables; attaching a sheet is done from the table, never from the sheet. A linked
table shows its description (clamped to two lines) when the owner set one; the
edition is not repeated there because every grant on the sheet belongs to the
sheet's own edition. The character-to-tables list is owner-only: a GM reading
the sheet through a grant does not receive it. The server still keeps one PC
grant per member marked **active** internally (the first attached sheet at first
save, the previous one when it survives), but this marker is not shown in the
roster, the access dialog or the popover.

## partySummary

The table screen shows a compact sheet summary. It is an optional plugin
contract (`GameModule#partySummary`): the plugin returns up to three vitals and
up to five conditions as dictionary keys and values, plus a subtitle. The
subtitle is either `subtitleParts` — translatable facts (`labelKey?`,
`valueKey?`, `value?`) joined with `·` by the host, e.g. a translated
`Adeptus Mechanicus · Sage` instead of a raw `role: sage` id — or the older
plain `subtitleKey`/`subtitleValues` template. A condition may carry a free-text
`title` for its tooltip (for example, the full list behind a “+N” overflow
badge). The plugin declares health with `healthVitalId` (D&D 5e marks `hp`,
Dark Heresy marks `wounds`), and the server tags that vital as `isHealth` in the
public payload, so the HP bar and the token ring follow the edition instead of a
hard-coded id. Initiative lives in the scene record (`initiative`) and is
rendered by the display layer; the summary contract does not carry turn order.

The roster endpoint computes the summary server-side from the sheet it already
reads for the visit card, so the UI does not issue one extra request per member.
A plugin without the method simply shows the name and the edition.

## System contract and scene client

The tables layer is a system with a single module entry: server code imports
`@/lib/parties`, and the files behind it are internal. Scene files are
persisted inside the table (`scenes.ts`), while the scene engine itself is the
separate `@/lib/scene` system; the table keeps the route wrapper, the active
scene service and the player/read adapters.

Client data for the Scenes tab is split by ownership:
[`scene-client.ts`](../src/components/scene/scene-client.ts) covers the scene
side (list with chapters/locations, one scene, gallery preview, roster, create,
scene `PATCH` with `If-Match`, order, delete, active scene), while
`components/parties/layout-client.ts` covers chapters, locations and placement
with `If-Match: <scenesRev>` and maps server reasons/codes to i18n keys. The
editor, library and overview do not call the API themselves; they use these
clients through `use-scene-data`, the scene controller, `use-scene-library` and
the placement actions. `DisplayLinkBox` stays here: the link is table settings,
not part of the public screen, and the table page renders it under the tabs on
every tab (D92).

## Related

- [api.md](api.md) — party, grant, invite, document and journal endpoints.
- [data-storage.md](data-storage.md) — `data/parties/<id>/` layout and limits.
- [security.md](security.md) — access matrix, IDOR and invite invariants.
- [i18n.md](i18n.md) — `dashboard.*`, `parties.*` and `tables.*` domains.
- [architecture.md](architecture.md) — shell and content widths.
- [`src/lib/parties/types.ts`](../src/lib/parties/types.ts),
  [`src/app/tables/[id]/page.tsx`](../src/app/tables/[id]/page.tsx),
  [`src/components/parties/`](../src/components/parties/).
