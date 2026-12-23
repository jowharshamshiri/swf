import '@wsb/uikit/styles/uikit.scss';
import '@wsb/uikit/fonts';
import { createMemoryStore } from '@swf/persistence';
import type { ViewportFrame } from '@swf/presentation';
import { installAutomation } from '@wsb/uikit/automation';
import type { SurfaceAutomation } from '@wsb/uikit/automation';
import { ROOT_CLASS, setAppearance, setDensity } from '@wsb/uikit/primitives';
import { mount, unmount } from 'svelte';
import { afterEach, describe, expect, it } from 'vitest';
import type { ReferenceApp } from '../../src/app.js';
import { parseConfig } from '../../src/config.js';
import { VIEWPORT_ID } from '@swf/navigation';
import { createMessages, ENGLISH } from '../../src/messages.js';
import { ShellModel } from '../../src/shell/model.svelte.js';
import Shell from '../../src/shell/Shell.svelte';

interface Mounted {
  readonly model: ShellModel;
  readonly app: ReferenceApp;
  readonly root: HTMLElement;
  readonly driver: SurfaceAutomation;
  readonly settle: () => Promise<void>;
}

let current: { model: ShellModel; shell: ReturnType<typeof mount>; root: HTMLElement } | null =
  null;

afterEach(async () => {
  if (current !== null) {
    await current.model.dispose();
    await unmount(current.shell);
    current.root.remove();
    current = null;
  }
});

async function start(search: string, size = { width: 1512, height: 949 }): Promise<Mounted> {
  const html = document.documentElement;
  html.classList.add(ROOT_CLASS);
  setAppearance(html, 'light');
  setDensity(html, 'default');
  const root = document.createElement('div');
  root.style.setProperty('position', 'absolute');
  root.style.setProperty('inset', '0 auto auto 0');
  root.style.setProperty('width', `${String(size.width)}px`);
  root.style.setProperty('height', `${String(size.height)}px`);
  document.body.append(root);
  // A store and a memory of its own, as a fresh page has: nothing one visit leaves is shown to the
  // next.
  let shown: string | null = null;
  const model = new ShellModel(createMessages(), parseConfig(search), {
    store: createMemoryStore(),
    spaceMemory: {
      get: () => shown,
      set: (name) => {
        shown = name;
      },
    },
  });
  const shell = mount(Shell, { target: root, props: { model, developer: null } });
  current = { model, shell, root };
  const driver = installAutomation(root, () => 'reference');
  const settle = async () => {
    await driver.settled();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await driver.settled();
  };
  await expect.poll(() => model.status, { timeout: 10_000 }).not.toBeNull();
  await settle();
  const app = model.app;
  if (app === null) throw new Error('no application');
  return { model, app, root, driver, settle };
}

/** A frame presented now, once every surface has settled its binding. */
async function frame(app: ReferenceApp): Promise<ViewportFrame> {
  await expect
    .poll(() => app.runtime.list().every((s) => s.state !== 'binding'), { timeout: 5000 })
    .toBe(true);
  const update = await app.viewport.update();
  if (update.status !== 'presented') throw new Error(update.error.message);
  return update;
}

/** The scene's layout: nodes and surfaces as the snapshot holds them. */
function layout(app: ReferenceApp) {
  const s = app.workspace.serialize();
  return JSON.stringify([s.rootIds, s.nodes, s.surfaces]);
}

describe('focus in the shell (FR-120, UX-003)', () => {
  it('gives one window the whole view, steps among those at its distance from the line, and gives the room back exactly', async () => {
    const { app, driver, root, settle } = await start('?preset=sparse');
    const room = () => {
      const state = app.workspace.getState();
      return JSON.stringify([
        layout(app),
        state.cameras.get(state.viewports.get(VIEWPORT_ID)?.cameraId ?? ''),
        state.viewports.get(VIEWPORT_ID)?.projection,
      ]);
    };
    const before = room();
    const first = [...app.workspace.getState().nodes.values()].find((n) => n.kind === 'window');
    if (first === undefined) throw new Error('no window to focus');
    expect(await app.commands.run('swf.focus.enter', { id: first.id })).toMatchObject({
      status: 'done',
    });
    await settle();
    expect(app.status().focused).toBe(first.id);
    // Drawn alone, over the whole view under its title bar.
    const owners = (f: ViewportFrame) =>
      new Set(
        f.frame.planned.map(
          (p) => app.workspace.getState().surfaces.get(p.fragment.surfaceId)?.ownerNodeId,
        ),
      );
    expect(owners(await frame(app))).toEqual(new Set([first.id]));
    // The line names it, and its controls step among the windows at its distance.
    const round = app.view.focusRound();
    expect(round).toContain(first.id);
    expect(root.textContent).toContain(first.label ?? first.id);
    if (round.length > 1) {
      driver.act('page.focus.next', 'press');
      await settle();
      expect(app.status().focused).toBe(round[(round.indexOf(first.id) + 1) % round.length]);
      driver.act('page.focus.previous', 'press');
      await settle();
      expect(app.status().focused).toBe(first.id);
    }
    expect(room()).toBe(before);
    // Back to the room: exactly as it was, every window drawn again.
    driver.act('page.focus.leave', 'press');
    await settle();
    expect(app.status().focused).toBeNull();
    expect(room()).toBe(before);
    expect(owners(await frame(app)).size).toBeGreaterThan(1);
  });

  it('refuses focus with nothing to focus, saying why', async () => {
    const { app } = await start('?preset=sparse');
    app.workspace.transaction([
      { type: 'selection.set', ids: [] },
      { type: 'focus.set', id: null },
    ]);
    expect(await app.commands.run('swf.focus.enter', {})).toMatchObject({
      status: 'rejected',
      field: 'id',
    });
  });
});

describe('going between every view of one scene (FR-129, AC-007, §33.2 scenario 3)', () => {
  it('a window in focus, another window in focus, the room: IDs, attachments, content and transforms unchanged', async () => {
    // It reads the DOM backend's own elements: the DOM backend, by name.
    const { app, driver, root, settle } = await start('?preset=seam&backend=dom');
    // Settled as the reader first sees it: every window in view presented.
    await frame(app);
    await settle();
    await frame(app);
    // What a reader writes in a note is the note's own, kept nowhere in the scene.
    const text = root.querySelector('[data-reference-content] [contenteditable]');
    if (text === null) throw new Error('no note on the page');
    text.textContent = 'written before the first focus';

    const camera = () => {
      const state = app.workspace.getState();
      const viewport = state.viewports.get(VIEWPORT_ID);
      return JSON.stringify([
        state.cameras.get(viewport?.cameraId ?? ''),
        viewport?.projection,
        viewport?.maximized,
      ]);
    };
    const attachments = () =>
      JSON.stringify(app.runtime.list().map((s) => [s.surfaceId, s.state, s.generation]));
    const scene = layout(app);
    const seenFrom = camera();
    const attached = attachments();
    const handles = new Map(
      app.runtime.list().map((s) => [s.surfaceId, app.runtime.handleOf(s.surfaceId)]),
    );
    expect(handles.size).toBeGreaterThan(1);
    // The view's own element: in the page all the way through.
    const viewport = root.querySelector('[data-swf-viewport]');
    expect(viewport).not.toBeNull();

    // Focus the window straight ahead, then go to one behind the camera: the focus moves to it.
    expect(await app.commands.run('swf.focus.enter', { id: 'window-07' })).toMatchObject({
      status: 'done',
    });
    await settle();
    await frame(app);
    expect(app.status().focused).toBe('window-07');
    expect(layout(app)).toBe(scene);
    expect(await app.commands.run('swf.window.reveal', { id: 'window-04' })).toMatchObject({
      status: 'done',
    });
    await settle();
    await frame(app);
    expect(app.status().focused).toBe('window-04');
    expect(layout(app)).toBe(scene);

    // Back to the room, the window chosen last still selected.
    driver.act('page.focus.leave', 'press');
    await settle();
    await frame(app);
    expect(app.status().focused).toBeNull();
    expect(app.workspace.getState().selection).toEqual(['window-04']);
    expect(layout(app)).toBe(scene);
    expect(camera()).toBe(seenFrom);
    expect(root.querySelector('[data-swf-viewport]')).toBe(viewport);
    for (const [id, handle] of handles) {
      expect(app.runtime.handleOf(id), id).toBe(handle);
    }
    expect(attachments()).toBe(attached);
    expect(text.isConnected).toBe(true);
    expect(text.textContent).toBe('written before the first focus');
  });
});

describe('search (§19, FR-190–FR-193)', () => {
  it('finds windows by metadata after typing pauses, lists hundreds without drawing them all, and acts on one', async () => {
    const { app, driver, root, settle } = await start('?preset=dense');
    driver.act('workshop.view#windows', 'press');
    await settle();
    const rows = () => root.querySelectorAll('[data-wsb^="page.windows.window#"]').length;
    // 250 windows, a few dozen rows drawn.
    expect(root.textContent).toContain('250 windows');
    expect(rows()).toBeGreaterThan(0);
    expect(rows()).toBeLessThan(80);
    const colour = app.workspace.getState().nodes.get('window-01')?.metadata[
      'host.reference.colour'
    ];
    if (typeof colour !== 'string') throw new Error('no colour');
    driver.act('page.windows.search.field', 'type', colour.toLowerCase());
    // Typing waits for its pause before it searches.
    expect(app.search.pending()).toBe(true);
    expect(app.search.query().text).toBe('');
    await expect.poll(() => app.search.query().text, { timeout: 2000 }).toBe(colour.toLowerCase());
    await settle();
    const found = app.search.ids();
    expect(found).toContain('window-01');
    expect(found.length).toBeLessThan(250);
    expect(root.textContent).toContain(`${String(found.length)} windows`);
    // Focus from its row: the window over the whole view, and nothing moved.
    const before = layout(app);
    driver.act('page.windows.window#window-01', 'hover');
    driver.act('page.windows.row.focus#window-01', 'press');
    await settle();
    expect(app.status().focused).toBe('window-01');
    expect(app.workspace.getState().selection).toEqual(['window-01']);
    expect(layout(app)).toBe(before);
  });

  it('says when nothing matches, and clears its filters or resets', async () => {
    const { driver, root, settle } = await start('?preset=sparse');
    driver.act('workshop.view#windows', 'press');
    await settle();
    driver.act('page.windows.filters', 'press');
    await settle();
    driver.act('page.windows.filter.lock', 'choose', 'locked');
    await settle();
    expect(root.textContent).toContain(ENGLISH['search.empty']);
    driver.act('page.windows.empty.clear', 'press');
    await settle();
    expect(root.textContent).toContain('6 windows');
    driver.act('page.windows.search.field', 'type', 'nothing like this');
    await expect.poll(() => root.textContent.includes(ENGLISH['search.empty'])).toBe(true);
    driver.act('page.windows.empty.reset', 'press');
    await settle();
    expect(root.textContent).toContain('6 windows');
  });
});
