# Integrate SWF into a host

This guide takes a web application (the host) from no SWF to windows of its own content
presented, manipulated, saved and restored, and taken down cleanly. Each step names the package
and links to the README's description of its behaviour. The finished code of a minimal host is
[`examples/browser-host/host.js`](../../examples/browser-host/host.js).

The host keeps everything it shows: SWF places, arranges and presents it, and never creates,
runs, pauses or stops it. Whatever the host gives SWF to present is an opaque endpoint behind a
binding key.

## Install the packages

The packages are not on a package registry. Each is released as a git ref of the repository,
`<folder>/v<version>`, and installed by its git URL; it requires its sibling packages by their
refs of the same release, so npm brings them too. Install the packages a host uses from one
release: that release's `COMPATIBILITY.md` lists every package with its URL
([Versions and compatibility](../reference/versions-and-compatibility.md)). For a browser host of
release 0.1.0 of each package:

```sh
npm install \
  git+https://github.com/jowharshamshiri/swf.git#core/v0.1.0 \
  git+https://github.com/jowharshamshiri/swf.git#surfaces/v0.1.0 \
  git+https://github.com/jowharshamshiri/swf.git#presentation/v0.1.0 \
  git+https://github.com/jowharshamshiri/swf.git#projections/v0.1.0 \
  git+https://github.com/jowharshamshiri/swf.git#interaction/v0.1.0 \
  git+https://github.com/jowharshamshiri/swf.git#backend-dom/v0.1.0
```

The packages keep their names, so the host imports `@swf/core` and the rest as usual. npm
records each package's commit in the host's lock, so a reinstall gets the very same files.

They are ES2022 modules with `sideEffects: false` (except `@swf/models`, which loads its
WebAssembly program when first imported), so a bundler keeps only what the host uses. Without a
bundler, an import map naming each package's `dist/index.js` is enough, as the
[browser host example](../../examples/browser-host/index.html) shows.

## 1. Make the workspace

```ts
import { createWorkspace } from '@swf/core';
import { animationFrames } from '@swf/backend-dom';

const frames = animationFrames(window);
const workspace = createWorkspace({
  id: 'main',
  frameBoundary: (flush) => frames.request(flush),
  timer: () => performance.now(),
});
```

Give the workspace and the presenter (step 4) the same frame source, so a drag's preview is
announced and presented in the same animation frame. The workspace owns the scene: nodes
(windows and groups), surface associations, cameras, viewports. Change it only through
`workspace.transaction`, which commits every command or none
([Using the kernel](../../README.md#using-the-kernel)).

## 2. Register a projection and create a view

```ts
import { createPresentationRegistry } from '@swf/presentation';
import { cameraRotation, createProjectionRegistry, torus } from '@swf/projections';

const presentation = createPresentationRegistry();
const projections = createProjectionRegistry({
  kinds: workspace.mutator(),
  projectors: presentation.registrar(),
});
projections.register(torus);

workspace.transaction([
  { type: 'camera.create', camera: { id: 'eye', rotation: cameraRotation(0) } },
  {
    type: 'viewport.create',
    viewport: {
      id: 'main-view',
      cameraId: 'eye',
      projection: { id: 'torus/1', config: { horizontal: 360 } },
      size: { width: 1600, height: 800, devicePixelRatio: window.devicePixelRatio },
    },
  },
]);
```

A viewport's `size` is its container's size in CSS pixels: when the container resizes, patch the
viewport (`viewport.patch`) with the new size. The torus draws a world unit the same pixels across
and down, `CARD_PIXELS_PER_UNIT` at the host's reading field of view (register `torusAt(reading)`,
as navigation does with its `readingFieldOfView`), zoomed by the field of view as a lens: a turn
spans the world's width in units, and its height the world's height. Give the world its size with
`world.set` (its width and height in world units, `DEFAULT_WORLD` 80 by 40 by default; the size
given is its least too, unless the command gives another). Navigation then keeps it as large as the
windows need where they stand, and no smaller than its least: give `worldGap` for the room to keep
free besides, and let the reader set the least through `swf.world.size` (the `WorldControls`
sliders). Every window and camera keeps its place through a change of size, in world units; its
heading, a share of the turn, changes with the world's width. Several
viewports can show the same scene, each through its own camera and projection.

## 3. Bind the host's content

Write one adapter per kind of content the host presents (an editor, a video, an image), and
register it with the surface runtime. [Write a surface adapter](write-a-surface-adapter.md) says
what each method must do.

```ts
import { createSurfaceRuntime } from '@swf/surfaces';

const surfaces = createSurfaceRuntime(workspace, { bindingTimeoutMs: 15_000 });
const unregister = surfaces.registerAdapter(editorAdapter);
```

Then attach a surface to a window for each piece of content, naming its adapter type and the
binding key the adapter resolves:

```ts
workspace.transaction([
  {
    type: 'node.create',
    node: {
      id: 'notes',
      kind: 'window',
      bounds: [1.6, 0.9, 0.01],
      transform: { position: [0, 0, -3], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
      label: 'Notes',
    },
  },
  {
    type: 'surface.attach',
    surface: {
      id: 'notes-view',
      ownerNodeId: 'notes',
      bindingKey: 'editor-42',
      adapterTypeId: 'host.editor/1',
      bounds: [1.6, 0.9, 0.01],
    },
  },
]);
```

The binding key is the host's stable name for the content, saved with the layout: choose keys
that still mean the same content after a reload. A key the adapter does not know, or a surface
whose adapter is not registered yet, stays an `unbound` placeholder and binds in place when it
can ([Binding surfaces](../../README.md#binding-surfaces)).

## 4. Present the viewport

```ts
import { createPresenter } from '@swf/presentation';
import {
  DOM_COMPOSITOR_ID,
  DOM_RENDERER_ID,
  DomCompositor,
  DomRenderer,
  showDegraded,
} from '@swf/backend-dom';

presentation.registerRenderer(new DomRenderer({ document, chrome: { projections } }));
presentation.registerCompositor(new DomCompositor());
const presenter = createPresenter({
  workspace,
  runtime: surfaces,
  registry: presentation,
  frames,
  showDegraded,
});
const view = await presenter.open({
  viewportId: 'main-view',
  container: document.querySelector('#main-view'),
  backends: [{ renderer: DOM_RENDERER_ID, compositor: DOM_COMPOSITOR_ID }],
});
```

The container is the host's element; the presenter fills it and leaves it in place when
disposed. List more than one backend pair in `backends` to have a fallback: with
`@swf/backend-geometry`'s `LayeredRenderer` and `LayerCompositor` registered too, a viewport that
loses its DOM backend continues drawn on canvases
([Drawing and layering](../../README.md#drawing-and-layering)). When no backend works, the
viewport shows why and the scene keeps taking commands.

## 5. Route input

```ts
import { createInteractionRouter } from '@swf/interaction';
import { createDomInput } from '@swf/backend-dom';

const router = createInteractionRouter({
  workspace,
  projections,
  presentation: (surfaceId) => view.presentation(surfaceId),
});
const stopInput = router.registerInputAdapter(
  createDomInput({
    root: document.querySelector('#main-view'),
    viewportId: 'main-view',
    events: (listener) => router.subscribe(listener),
  }),
);
```

The router's built-in policies drag windows by their frames, turn the camera by the background,
resize by the edges, and act on the keyboard
([Interaction](../../README.md#interaction)). Input over live content stays with the content
unless the takeover modifier (Alt) is held, and what content shows in the page's top layer (its
open popovers, modal dialogs and fullscreen elements) keeps all of its input, over a window or
over the room. Every gesture is also a command, dispatched as an
intent (`router.dispatch({ kind: 'command', command: 'node.move', args: { viewportId: 'main-view', right: 0.2 }, deviceId: 'menu', timestamp: performance.now() })`),
so a host's own controls, menus and assistive technology can do what the pointer does.

## 6. Save and restore the layout

```ts
import { createIndexedDbStore, createPersistence, createSaver } from '@swf/persistence';

const persistence = createPersistence({ workspace: workspace.persistence() });
const store = createIndexedDbStore(indexedDB, { database: 'my-app' });
const stored = await store.load('main');
if (stored !== null) await persistence.restore(stored.document);
const saver = createSaver({
  persistence,
  store,
  key: 'main',
  ...(stored === null
    ? {}
    : { saved: { revision: stored.revision, changes: persistence.changes() } }),
});
```

Save when the host chooses (after each commit, on a timer, on leaving the page) with
`saver.save()`. A snapshot holds the layout and the binding keys, never the content: after a
restore each surface binds again through its adapter. Register the host's own state that belongs
with the layout as an extension (`persistence.registerExtension`) under a `host.*` namespace
([Saving layouts](../../README.md#saving-layouts)).

## 7. Take it all down

Dispose in the reverse order of creation, awaiting each, and release what the host subscribed
to itself:

```ts
stopInput();
router.dispose();
saver.dispose();
persistence.dispose();
await presenter.dispose();
await surfaces.dispose();
await workspace.dispose();
```

Nothing of the host's is touched: its container elements stay in the page and its content keeps
running. [Lifecycle and ownership](../reference/lifecycle-and-ownership.md) lists what each
disposal releases.

## Show the whole navigation experience

Steps 1 to 5 build a viewport by hand. A host that wants what the reference application shows (the
room round the camera with any one window in focus over it, the radar, search, workspace orbit,
magnetic snapping, semantic depth, composition, and every action as a named command) makes it with `@swf/navigation` in one call, with its own adapters:

```ts
import { createNavigation, createNavigationCommands } from '@swf/navigation';

const navigation = await createNavigation({
  root: element, // the host's element; the viewport is as large as it, always
  id: 'workbench',
  adapters: [myAdapter],
  windows: {
    partOfKey: 'host.partOf', // where a window made from another's surface keeps its origin
    searchKeys: ['host.kind'], // the host's metadata search reads
    category: (node) => kindOf(node), // the category a window is listed in
    arrangeKey: (node) => kindOf(node) ?? '', // what arranging round the camera orders by
    stackOn: (node) => baseOf(node), // the window it stands on when arranged, or null
    arrangeStyle: (node, base) => 'spiral', // how it stands on its base: on a 'stack', round it on a 'spiral', or in columns above ('stack-top') or below it ('stack-bottom')
    columnSize: (node, base) => [8, 5.5], // its size in a base's columns, in world units
    beside: (node) => openedFrom(node), // the window it stands beside when arranged, or null
    arrangeDistance: (node) => distanceOf(node), // how far out arranging stands it, and the windows focus steps through
    newWindowFor: (surface) => ({ tags: [], metadata: {} }), // a composed window's own
    actions: (node) => actionsOf(node), // buttons on a window's title bar, before focus and close
  },
  backend: 'geometry',
  chrome: KIT_CHROME, // the custom properties window chrome is drawn in
  words: navigationWords(messages), // what the viewport says, in the host's language
  icons: kitNavigationIcons(document), // the kit's icons for navigation's own controls
  groupRoot: 'desk', // the group the host's windows stand in, which grouping groups them in; null: the root
});
navigation.workspace.transaction(myOpeningCommands);
// A window opened later: on the window it belongs to, beside it, or in a place of its own. What
// makes the world large enough for it goes first, in the same transaction.
const at =
  navigation.placeBeside(openerId, { size: [8, 5.5] }) ??
  navigation.placeApart({ size: [8, 5.5], floor: 4 });
navigation.workspace.transaction([...at.commands, ...myWindowCommands(at.place, at.bounds)]);
navigation.revealWindow(newId, { least: true }); // in sight, what it was opened from too
const commands = createNavigationCommands(() => navigation); // every swf.* command
```

A host names the group its windows stand in (`groupRoot`), or null when they stand at the scene's
root. Windows in it are grouped as a vector editor groups shapes
([ADR 0040](../adr/0040-windows-group-as-shapes-do-in-a-vector-editor.md)): `navigation.group()`
and `swf.window.group` (Ctrl+G, ⌘G on a Mac) gather what is selected into one group, which a press
then selects whole and a drag, the keys, the wheel, snapping and arranging move as one shape;
`navigation.ungroup()` and `swf.window.ungroup` (Ctrl+Shift+G) break it apart a level. A host that
removes windows outside navigation's own commands tidies the groups they leave in the same change,
with `tidyCommands`. A host whose windows stand in a group of its own and names none would have a
press take that whole group.

A host gives the field of view it reads at (`readingFieldOfView`, in degrees within
`FIELD_OF_VIEW`): the panorama opens there, and there every card takes its own size. The field of
view is a lens: narrower, every window and the spacing between them are magnified by the same
factor, `readingFieldOfView / θ`; wider, both shrink alike. A host that gives none reads at the
whole circle.

A host whose windows hold live content read and worked in where they stand (editors, terminals,
forms) gives a reading distance too: the distance along the floor, in world units, at which a
window shown in full is drawn at exactly its own size at the reading field of view, its content's
CSS pixels the screen's. Give the distance it opens windows at; a window in full r units out is then
drawn at `R / r` of its size there, smaller and smaller as it moves away and larger as it comes
near, times the zoom of the field of view
([ADR 0020](../adr/0020-windows-in-full-drawn-by-perspective.md),
[ADR 0022](../adr/0022-the-field-of-view-zooms-as-a-lens.md)).

A host gives its own settings of the capabilities as a change to `DEFAULT_FEATURES`: navigation
starts with them, and putting the capabilities back (`swf.feature.reset`) returns to them, not to
the defaults. A host that wants every window drawn whole however far it stands turns semantic depth
off there; one a capability does not suit turns it off.

```ts
const navigation = await createNavigation({
  ...options,
  readingDistance: 3.8,
  readingFieldOfView: 85,
  features: { enabled: { depth: false } },
});
```

A host on the wsb UI kit takes the controls from `@swf/navigation-ui`: a `NavigationModel` bound
to the navigation, and the components it wants, each taking only that model.

```svelte
<script lang="ts">
  const model = new NavigationModel({ messages, content: myContent });
  // In the panorama's onsurface: make the navigation there, then
  // model.attach(navigation, createNavigationCommands(() => navigation), NAVIGATION_COMMAND_NAMES);
</script>

<Panorama {model} onsurface={start} />
<NavigationSwitch {model} />
<Radar {model} open ontoggle={…} />
<Inspector {model} />
<WorldControls {model} />
<ExperimentPanel {model} />
```

`WorldControls` holds the sliders of the world's least width and height, which run `swf.world.size`,
and says the size it has; place it where the host has room for two more sliders, beside the inspector or under the view's controls.

- **Turn one off** by not mounting it; the rest work on. `Panorama` takes `controls` as `null` to
  show no view controls.
- **Replace one** with a component of the host's own that reads the same model and runs the same
  commands (`model.runNavigation`): `Panorama`'s `controls` takes the host's snippet in the
  package's place.
- **Style them** through the kit's theme, which every control draws from, and window chrome through
  the `ChromeTokens` the host gives `createNavigation`.
- **Give them the host's words** for its content in `HostContent` (what a surface and a window
  show), its empty state through `Panorama`'s `empty`, its problems and
  messages through `NavigationStatus` (below), and navigation's keys through
  `navigationKey(model, event)` in its page's key handler. No key removes a window: its close
  control does, or a control or menu item of the host's that names it and runs `swf.window.remove`.
- **Say what navigation says in the head**: navigation's status line goes at the start of the
  centre's head, as the kit's `CentreState.status`. Make one
  `NavigationStatus` for the model and read it in a `$derived`, with the host's own problem and
  message (`HostStatus`, each a `CentreStatus` or null): it gives one thing at a time, a problem,
  the gesture under way, a message with its undo, or a hint, and the panorama never moves for it
  ([ADR 0036](../adr/0036-what-navigation-says-stands-in-one-status-line-in-the-hosts-head.md)):

  ```ts
  const said = new NavigationStatus(model);
  const status = $derived(
    said.read({
      problem: startProblem === null ? null : { label: 'What went wrong', text: startProblem },
    }),
  );
  // <Application centre={{ label, view, actions, status }} … />
  ```

- **Act on a window from its title bar**: `WindowTraits.actions` gives each window the host's
  actions (`WindowAction`: an ID, a label said as its tooltip and its name to assistive
  technology, an icon, such as `kitIcon(name)` draws from the kit, and what it does), shown as
  buttons on its title bar before navigation's own: focus, which gives the window the whole view
  and pressed again gives the room back as it was (with previous and next before it on the window
  in focus, stepping through the windows at its distance), and close, which removes the window
  from the workspace and leaves its content as it is (`NavigationWords` and `NavigationIcons` name
  and draw them). A tap on a button presses it and nothing else; the
  command `window.press` `{ nodeId, button }` presses it from a key or a program
  ([ADR 0024](../adr/0024-buttons-on-a-windows-title-bar.md)). The actions are read at every
  frame: when what they rest on changes outside the scene, ask for a frame with
  `navigation.viewport.invalidate()` so the bars show them as they now are:

  ```ts
  actions: (node) =>
    isSession(node)
      ? [{ id: 'host.restart', label: 'Restart', icon: kitIcon('refresh'), run: () => restart(node) }]
      : [],
  ```

  An action that stands for things waiting behind it carries a badge (`badge: { count, tone }`): a
  `neutral` one is drawn as every button, a `waiting` or `alert` one as that attention mark, on a
  ground of its ink, and two or more are counted on the button. Say the count in its label too,
  which the pill does not ([ADR 0038](../adr/0038-a-title-bars-button-carries-a-count-and-a-tone.md)):

  ```ts
  { id: 'host.unread', label: `${n} unread from ${name}`, icon: kitIcon('alarm'),
    badge: { count: n, tone: urgent ? 'alert' : 'waiting' }, run: () => openUnread(node) }
  ```

  An action that switches something on and off is a toggle (`pressed`), drawn pressed while it is
  on and as every button while it is off. Keep its icon either way, and say the state in its label,
  which the look does not ([ADR 0039](../adr/0039-a-title-bars-button-may-be-a-toggle.md)):

  ```ts
  { id: 'host.pause', label: paused ? `${name} is paused: resume it` : `Pause ${name}`,
    icon: kitIcon('pause'), pressed: paused, run: () => (paused ? resume(node) : pause(node)) }
  ```

- **Mark a window that needs its reader** with `attention.set`, kept outside the reader's history,
  and clear it with `attention: null` once what it said has passed; its title bar and its dot on
  the radar show it, in `ChromeTokens.waiting` or
  `ChromeTokens.alert`:

  ```ts
  navigation.workspace.dispatch(
    {
      type: 'attention.set',
      id: 'build',
      attention: { tone: 'waiting', sentence: 'Waiting for a permission prompt' },
    },
    { history: 'outside' },
  );
  ```

The content stays the host's: an element is attached where the view shows it and detached into the
host's keeping when a backend hands the viewport to another, which moves it between backends' slots.
What a browser forgets when an element leaves the page (where it was scrolled) the host's adapter
keeps across `detach` and `attach`. [`examples/navigation-host`](../../examples/navigation-host/)
is a host page doing all of this with content of its own.

## Next

- Check the integration with `@swf/conformance`
  ([Checking an implementation](../../README.md#checking-an-implementation)).
- Report what a running presentation is doing with `@swf/diagnostics`
  ([Diagnostics](../../README.md#diagnostics)).
- Load a projection, backend or adapter only when it is needed:
  [Load modules on demand](load-modules-on-demand.md).
