import '@wsb/uikit/styles/uikit.scss';
import '@wsb/uikit/fonts';
import { installAutomation } from '@wsb/uikit/automation';
import { ROOT_CLASS, setAppearance, setDensity } from '@wsb/uikit/primitives';
import { flushSync, mount, unmount } from 'svelte';
import {
  CAMERA_ID,
  FIELD_OF_VIEW,
  FOCUS_ID,
  MAP,
  OVERVIEW,
  PANORAMA,
  VIEWPORT_ID,
} from '@swf/navigation';
import { cameraRotation } from '@swf/projections';
import { afterEach, describe, expect, it } from 'vitest';
import { commands, userEvent } from 'vitest/browser';
import Host from '../src/Host.svelte';
import Swapped from './support/Swapped.svelte';
import { Host as HostState, OPENING_FIELD_OF_VIEW } from '../src/host.svelte.js';

/**
 * The host example as a host page runs it: its own live content presented with the framework's
 * whole navigation experience through the navigation controls' package. What the host made stays
 * its own: the same elements, interactive, with what was typed, ticked and scrolled in them, across
 * every way the view moves, and each control can be turned off or replaced on its own.
 */

declare module 'vitest/browser' {
  interface BrowserCommands {
    mouse: (
      action: 'move' | 'down' | 'up' | 'double' | 'release',
      x: number,
      y: number,
      modifiers?: readonly string[],
    ) => Promise<void>;
  }
}

interface Visit {
  readonly host: HostState;
  readonly settle: () => Promise<void>;
}

const visits: { host: HostState; page: ReturnType<typeof mount>; root: HTMLElement }[] = [];

afterEach(async () => {
  for (const visit of visits.splice(0)) {
    await visit.host.dispose();
    await unmount(visit.page);
    visit.root.remove();
  }
});

/** Mounts the host page at a size, as its page does, and waits for its navigation. */
async function visit(size = { width: 1280, height: 900 }): Promise<Visit> {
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
  const host = new HostState(document);
  const page = mount(Host, { target: root, props: { host } });
  visits.push({ host, page, root });
  const driver = installAutomation(root, () => 'host');
  await host.started();
  expect(host.problem).toBeNull();
  const settle = async () => {
    await driver.settled();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await driver.settled();
  };
  await settle();
  return { host, settle };
}

/** A part of the host's content the test reads, or an Error naming what is missing. */
function need<T>(value: T | null, what: string): T {
  if (value === null) {
    throw new Error(`the host's content has no ${what}`);
  }
  return value;
}

/** The element a kit handle marks, or null. */
const handle = (name: string) =>
  document.querySelector<HTMLElement>(`[data-wsb="${name}"], [data-wsb^="${name}#"]`);

/** Runs a navigation command through the controls' model, failing on a refusal. */
async function run(
  host: HostState,
  ...[id, params]: Parameters<HostState['model']['runNavigation']>
): Promise<void> {
  const done = await host.model.runNavigation(id, params);
  expect(done, `${id}: ${JSON.stringify(host.model.refusal)}`).toBe(true);
}

describe('the host page', () => {
  it('presents its own views in the panorama with every navigation control', async () => {
    const { host } = await visit();
    expect(host.model.status?.windows).toBe(6);
    // Each live element the host made is in the view, in a slot the backend gave it.
    for (const key of ['notes', 'tasks', 'run', 'log', 'inbox', 'outbox']) {
      const element = host.views.element(key);
      expect(element.isConnected, key).toBe(true);
      expect(element.closest('[data-swf-slot]'), key).not.toBeNull();
    }
    // The controls: the switcher, the view's controls, the radar, the inspector, the experiments.
    for (const name of [
      'editor.actions.mode',
      'page.view.heading',
      'page.view.fov',
      'page.radar.toggle',
      'page.inspector',
    ]) {
      expect(handle(name), name).not.toBeNull();
    }
  });

  it('keeps its view where the camera has it when the page brings content out of view into view, as a focus or a find does, on either backend', async () => {
    const { host, settle } = await visit();
    // The narrowest view: some of the host's views stand outside it.
    expect(host.navigation?.modes.fieldOfView(FIELD_OF_VIEW.min).status).toBe('committed');
    await settle();
    const keys = ['notes', 'tasks', 'run', 'log', 'inbox', 'outbox'];
    const places = () =>
      keys.map((key) => {
        const box = host.views.element(key).getBoundingClientRect();
        return [key, Math.round(box.x), Math.round(box.y)];
      });
    // What holds the host's content, up to the page: scrolled, it moves what is drawn off the camera.
    const scrolled = () => {
      const moved: string[] = [];
      for (
        let each = host.views.element('notes').parentElement;
        each !== null;
        each = each.parentElement
      ) {
        if (each.scrollLeft !== 0 || each.scrollTop !== 0) {
          moved.push(
            each.getAttribute('data-swf-viewport') ??
              each.getAttribute('data-swf-composition') ??
              each.getAttribute('data-swf-layer') ??
              each.tagName,
          );
        }
      }
      return moved;
    };
    for (const backend of ['geometry', 'dom'] as const) {
      if (backend === 'dom') {
        await run(host, 'swf.backend.switch', { backend: 'dom' });
        await settle();
      }
      // The notes window straddling the view's right edge: turned to, then half the view away.
      const app = need(host.navigation, 'navigation');
      const notes = need(
        [...app.workspace.getState().nodes.values()].find((node) => node.label === 'Notes') ?? null,
        'notes window',
      );
      expect(app.revealWindow(notes.id).status).toBe('committed');
      const heading =
        (Math.atan2(notes.transform.position[0], -notes.transform.position[2]) * 180) / Math.PI;
      expect(
        app.workspace.dispatch({
          type: 'camera.patch',
          id: CAMERA_ID,
          rotation: cameraRotation(((heading - FIELD_OF_VIEW.min / 2) * Math.PI) / 180, 0),
        }).status,
      ).toBe('committed');
      await settle();
      // Its title bar as the DOM backend draws it, or its content where the geometry backend draws the bar on its canvas.
      const shown =
        document.querySelector<HTMLElement>(`[data-swf-title-bar="${notes.id}"]`) ??
        host.views.element('notes');
      const before = places();
      shown.scrollIntoView();
      host.views.element('notes').focus();
      await settle();
      expect(scrolled(), `nothing scrolled on the ${backend} backend`).toEqual([]);
      expect(
        places(),
        `every window stands where the camera has it on the ${backend} backend`,
      ).toEqual(before);
    }
  });

  it('follows the keyboard out of its content when its own Svelte update takes away the part that had it', async () => {
    const { host, settle } = await visit();
    const inbox = host.views.element('inbox');
    const slot = need(inbox.closest('[data-swf-slot]'), 'a slot for the inbox');
    const surfaceId = need(slot.getAttribute('data-swf-slot'), "the inbox slot's surface");
    const windowId = host.model.navigation?.workspace
      .getState()
      .surfaces.get(surfaceId)?.ownerNodeId;
    expect(windowId).toBeDefined();

    const swapper = {
      swap: () => {
        throw new Error('the swapped part was not mounted');
      },
    };
    const part = mount(Swapped, { target: inbox, props: { swapper } });
    try {
      flushSync();
      const button = need(
        inbox.querySelector<HTMLButtonElement>('[data-swapped="button"]'),
        'the swapped button',
      );
      button.focus();
      await settle();
      expect(host.model.contentFocused, 'the keyboard is in the inbox').toBe(windowId);

      // The host's own update removes the focused button inside one of its blocks: the browser
      // says the keyboard left as it goes, in the middle of that update.
      expect(() => {
        swapper.swap();
        flushSync();
      }).not.toThrow();
      expect(inbox.querySelector('[data-swapped="words"]')).not.toBeNull();
      await settle();
      expect(host.model.contentFocused, 'no content has the keyboard').toBeNull();
    } finally {
      await unmount(part);
    }
  });

  it('keeps its content interactive, and the same elements with their state, across movement, focus, projection, backends and modes', async () => {
    const { host, settle } = await visit();
    const notes = host.views.element('notes') as HTMLTextAreaElement;
    const tasks = host.views.element('tasks');
    const log = host.views.element('log');
    const run1 = host.views.element('run');
    const box = need(tasks.querySelector<HTMLInputElement>('input[type="checkbox"]'), 'a task');
    const go = need(run1.querySelector('button'), 'the run button');
    const said = need(run1.querySelector('output'), 'the run output');

    // Interactive as the page's own: typed in, ticked, pressed and scrolled by real input.
    await userEvent.click(notes);
    await userEvent.keyboard('{Control>}{End}{/Control} typed by hand');
    // A task ticked by a press on its words, as a label's press ticks its box.
    await userEvent.click(box.closest('label') ?? box);
    await userEvent.click(go);
    log.scrollTop = 40;
    const typed = notes.value;
    expect(typed).toMatch(/typed by hand$/);
    expect(box.checked).toBe(true);
    expect(said.textContent).toBe('Ran build (1)');
    const scrolled = log.scrollTop;
    expect(scrolled).toBeGreaterThan(0);

    /** What the editor holds now: what was typed, and after the move, the full stop typed too. */
    let expected = typed;
    /** Every element is the one the host made, with what was done in it. */
    const held = (step: string) => {
      for (const [key, element] of [
        ['notes', notes],
        ['tasks', tasks],
        ['log', log],
        ['run', run1],
      ] as const) {
        expect(host.views.element(key), `${step}: ${key}`).toBe(element);
        expect(element.isConnected, `${step}: ${key}`).toBe(true);
        // Never copied: the page holds it once.
        const named = `${element.localName}[aria-label="${element.getAttribute('aria-label') ?? ''}"]`;
        expect(document.querySelectorAll(named).length, `${step}: one ${key}`).toBe(1);
      }
      expect(notes.value, step).toBe(expected);
      expect(box.checked, step).toBe(true);
      expect(said.textContent, step).toBe('Ran build (1)');
      // Scrolled where it was left, wherever it is shown (out of view it is not laid out).
      if (log.getClientRects().length > 0) {
        expect(log.scrollTop, step).toBe(scrolled);
      }
    };

    // Movement in view: the editor keeps the keyboard while its window moves, and typing goes on.
    await userEvent.click(notes);
    await run(host, 'swf.window.place', { id: 'notes', x: -1.6, y: 0.1, z: -2.5 });
    await settle();
    expect(document.activeElement).toBe(notes);
    await userEvent.keyboard('{Control>}{End}{/Control}.');
    expected = `${typed}.`;
    expect(notes.value).toBe(expected);
    // Movement out of view and back: the window behind the camera and in front again, the view
    // turned away and back; what lies out of view is shown again as it was left.
    await run(host, 'swf.window.sendBehind', { id: 'notes' });
    await run(host, 'swf.window.bringFront', { id: 'notes' });
    await run(host, 'swf.view.heading', { degrees: -120 });
    await settle();
    await run(host, 'swf.view.heading', { degrees: 0 });
    await settle();
    held('moved');

    // Focus: the window shown readably, then the next, then back out.
    await run(host, 'swf.focus.enter', { id: 'notes' });
    await settle();
    expect(host.model.status?.mode).toBe(FOCUS_ID);
    held('focused');
    await run(host, 'swf.focus.step', { direction: 'right' });
    await run(host, 'swf.focus.exit', {});
    await settle();
    held('out of focus');

    // Projection: the panorama narrowed and widened again.
    await run(host, 'swf.view.fov', { degrees: 150 });
    await settle();
    held('narrowed');
    await run(host, 'swf.view.fov', { degrees: FIELD_OF_VIEW.max });
    await settle();
    held('widened');
    // Back at the width it opened with, where each of its windows is shown in full: zoomed out to
    // the whole circle, semantic depth shows the farther ones as compact previews.
    await run(host, 'swf.view.fov', { degrees: OPENING_FIELD_OF_VIEW });
    await settle();
    held('opened width');

    // Backends: handed to the DOM backend and back to the geometry one.
    await run(host, 'swf.backend.switch', { backend: 'dom' });
    await settle();
    expect(host.model.status?.backend).toBe('dom');
    held('on the DOM backend');
    await run(host, 'swf.backend.switch', { backend: 'geometry' });
    await settle();
    expect(host.model.status?.backend).toBe('geometry');
    held('on the geometry backend');

    // Modes: the map, the overview, and the panorama again.
    for (const mode of [MAP.id, OVERVIEW.id, PANORAMA.id]) {
      await run(host, 'swf.mode.switch', { mode });
      await settle();
      expect(host.model.status?.mode).toBe(mode);
      held(`in ${mode}`);
    }

    // Back in the panorama the log is shown again, scrolled where it was left.
    expect(log.getClientRects().length).toBeGreaterThan(0);
    expect(log.scrollTop).toBe(scrolled);

    // Still the page's own: at the width it opened with, it takes input as it did at first.
    await run(host, 'swf.view.fov', { degrees: OPENING_FIELD_OF_VIEW });
    await settle();
    await userEvent.click(go);
    expect(said.textContent).toBe('Ran build (2)');
    await userEvent.click(notes);
    await userEvent.keyboard('{Control>}{End}{/Control}!');
    expect(notes.value).toBe(`${expected}!`);
  });

  it('turns each control off on its own, the rest working on', async () => {
    const { host, settle } = await visit();
    const shownBy = {
      switcher: 'editor.actions.mode',
      radar: 'page.radar.toggle',
      inspector: 'page.inspector',
    } as const;
    for (const [key, name] of Object.entries(shownBy) as [keyof typeof shownBy, string][]) {
      host.components = { ...host.components, [key]: false };
      await settle();
      expect(handle(name), `${key} off`).toBeNull();
      for (const [other, otherName] of Object.entries(shownBy)) {
        if (other !== key) {
          expect(handle(otherName), `${other} stays while ${key} is off`).not.toBeNull();
        }
      }
      // Navigation goes on: a window revealed, and selected, with the control gone.
      await run(host, 'swf.window.reveal', { id: 'run' });
      expect(host.model.selected?.id).toBe('run');
      host.components = { ...host.components, [key]: true };
      await settle();
      expect(handle(name), `${key} on again`).not.toBeNull();
    }

    // The view's controls off: none across the panorama, and the view still turns.
    host.components = { ...host.components, controls: 'none' };
    await settle();
    expect(handle('page.view.heading')).toBeNull();
    await run(host, 'swf.view.heading', { degrees: 30 });

    // The strip, the map and the overview off: their modes show the panorama whole.
    host.components = {
      ...host.components,
      controls: 'package',
      strip: false,
      map: false,
      overview: false,
    };
    await settle();
    await run(host, 'swf.focus.enter', { id: 'tasks' });
    await settle();
    expect(handle('page.focus.strip')).toBeNull();
    await run(host, 'swf.focus.exit', {});
    await run(host, 'swf.mode.switch', { mode: MAP.id });
    await settle();
    expect(handle('page.map.zoom-in')).toBeNull();
    await run(host, 'swf.mode.switch', { mode: OVERVIEW.id });
    await settle();
    expect(handle('page.overview.board')).toBeNull();

    // Each on: its control is shown in its mode.
    host.components = { ...host.components, strip: true, map: true, overview: true };
    await settle();
    expect(handle('page.overview.board')).not.toBeNull();
    await run(host, 'swf.mode.switch', { mode: MAP.id });
    await settle();
    expect(handle('page.map.zoom-in')).not.toBeNull();
    await run(host, 'swf.mode.switch', { mode: PANORAMA.id });
    await run(host, 'swf.focus.enter', { id: 'tasks' });
    await settle();
    expect(handle('page.focus.strip')).not.toBeNull();
  });

  it('puts its own view controls in the package’s place, driving the same view', async () => {
    const { host, settle } = await visit();
    host.components = { ...host.components, controls: 'own' };
    await settle();
    expect(handle('page.view.heading')).toBeNull();
    const heading = handle('page.host-view.heading');
    expect(heading).not.toBeNull();
    const navigation = host.navigation;
    if (navigation === null || heading === null) {
      throw new Error('the host did not start');
    }
    const facing = () =>
      navigation.workspace
        .getState()
        .cameras.get(navigation.workspace.getState().viewports.get(VIEWPORT_ID)?.cameraId ?? '')
        ?.rotation;
    const before = facing();
    const thumb = heading.querySelector<HTMLElement>('[role="slider"]') ?? heading;
    await userEvent.click(thumb);
    await userEvent.keyboard('{PageUp}');
    await settle();
    expect(facing()).not.toEqual(before);
  });

  it('leaves Alt and a press to its terminal-like log, whose content keeps them, and moves no window', async () => {
    const { host, settle } = await visit();
    await run(host, 'swf.focus.enter', { id: 'log' });
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 700));
    const navigation = need(host.navigation, 'navigation');
    const log = need(document.querySelector('ol[aria-label="Session log"]'), 'session log');
    const line = need(log.querySelector('li'), 'line in the log');
    const box = line.getBoundingClientRect();
    const [x, y] = [Math.round(box.left + box.width / 3), Math.round(box.top + box.height / 2)];
    const before = navigation.poseOf('log');
    let started = 0;
    navigation.router.subscribe((event) => {
      if (event.type === 'gesture.started') started += 1;
    });
    // Alt and a press: the log's own, which marks the line pressed.
    await commands.mouse('move', x, y);
    await commands.mouse('down', x, y, ['Alt']);
    await commands.mouse('up', x, y, ['Alt']);
    await settle();
    expect(line.hasAttribute('data-marked')).toBe(true);
    // Alt and a drag takes nothing over: the window stands where it stood.
    await commands.mouse('down', x, y, ['Alt']);
    for (let step = 1; step <= 6; step += 1) {
      await commands.mouse('move', x + step * 8, y, ['Alt']);
    }
    await commands.mouse('up', x + 48, y, ['Alt']);
    await settle();
    expect(started).toBe(0);
    expect(navigation.poseOf('log')?.heading).toBe(before?.heading);
  });
});
