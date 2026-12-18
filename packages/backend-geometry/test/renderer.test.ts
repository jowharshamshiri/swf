import type { SceneCommand } from '@swf/core';
import { SwfFailure } from '@swf/core';
import type {
  CompositionLayer,
  RenderedFrame,
  RepresentationPolicy,
  TitleBarButton,
  TitleButtonTone,
  WindowHover,
} from '@swf/presentation';
import { TITLE_BUTTON_HOVER, TITLE_BUTTON_PRESSED } from '@swf/presentation';
import { describe, expect, it, vi } from 'vitest';
import type { GeometryInks } from '../src/index.js';
import {
  DEFAULT_GEOMETRY_INKS,
  drawableIssue,
  GeometryRenderer,
  isGeometryLayer,
  LAYER_COMPOSITOR_CAPABILITIES,
  LAYER_COMPOSITOR_ID,
  LayeredRenderer,
} from '../src/index.js';
import { plan, scene } from './fixture.js';

/** How wide a text is written here, where no canvas measures it: seven pixels a letter. */
const measureText = (text: string) => 7 * text.length;

/** A drawable stand-in: the renderer only records it into its drawing commands. */
const drawable = { source: {} as CanvasImageSource, width: 64, height: 32 };

async function render(
  placed: Parameters<typeof scene>[0],
  options: ConstructorParameters<typeof GeometryRenderer>[0] = {},
  horizontal = 360,
  withProjections = true,
  representation?: RepresentationPolicy,
  commands: readonly SceneCommand[] = [],
): Promise<{ frame: ReturnType<typeof plan>; rendered: RenderedFrame }> {
  const { ws, projections, kinds } = scene(placed, horizontal);
  if (commands.length > 0 && ws.transaction(commands).status !== 'committed') {
    throw new Error(`the scene took no ${JSON.stringify(commands)}`);
  }
  const renderer = new GeometryRenderer({
    drawables: () => drawable,
    ...(withProjections ? { projections } : {}),
    measureText,
    ...options,
  });
  const frame = plan(
    ws,
    projections,
    kinds,
    { id: renderer.id, capabilities: renderer.capabilities() },
    { id: LAYER_COMPOSITOR_ID, capabilities: LAYER_COMPOSITOR_CAPABILITIES },
    false,
    representation,
  );
  const session = await renderer.prepare(frame.scene, frame.view);
  return { frame, rendered: session.render(frame) };
}

describe('geometry renderer', () => {
  it('draws every kind of surface it is planned for, and shows live ones as proxies', async () => {
    const { frame, rendered } = await render([
      { id: 'live', kind: 'live', heading: -0.8, distance: 3 },
      { id: 'drawn', kind: 'drawn', heading: 0, distance: 3 },
      { id: 'prox', kind: 'proxied', heading: 0.8, distance: 3 },
      { id: 'none', kind: 'unbound', heading: 1.6, distance: 3 },
    ]);
    const categories = Object.fromEntries(
      rendered.layers
        .filter((l) => l.surfaceId !== null)
        .map((l) => [l.surfaceId ?? '', l.category] as const),
    );
    expect(categories).toEqual({
      'live-s': 'proxy',
      'drawn-s': 'content-raster',
      'prox-s': 'proxy',
      'none-s': 'placeholder',
    });
    expect(rendered.layers.every((l) => isGeometryLayer(l.content))).toBe(true);
    expect(rendered.size).toEqual({ width: 800, height: 400, devicePixelRatio: 1 });
    // A live surface became a proxy because this renderer cannot present it, and says so.
    const live = frame.planned.find((p) => p.fragment.surfaceId === 'live-s');
    expect(live?.negotiation.fallback?.gaps.some((g) => g.requirement === 'renderer')).toBe(true);
  });

  it('writes why a placeholder stands in, in the host’s words when it gives them (FR-195)', async () => {
    const placed = [
      { id: 'drawn', kind: 'drawn', heading: 0, distance: 3, label: 'Drawn' },
      { id: 'none', kind: 'unbound', heading: 0.8, distance: 3, label: 'None' },
    ] as const;
    const of = (rendered: RenderedFrame, surfaceId: string) =>
      rendered.layers.find((l) => l.surfaceId === surfaceId);
    const english = await render(placed);
    expect(drawn(of(english.rendered, 'none-s'))).toEqual([
      'fill',
      'stroke',
      'fillText:Unbound: no content is bound',
    ]);
    // Drawn content is itself: nothing is said over it.
    expect(drawn(of(english.rendered, 'drawn-s'))).not.toContain(
      'fillText:Unbound: no content is bound',
    );
    const host = await render(placed, { standIn: (reason) => `[${reason}]` });
    expect(drawn(of(host.rendered, 'none-s'))).toContain('fillText:[unbound]');
  });

  it('draws drawn content exactly on its card, whatever the projection (AC-005, ARCH-012)', async () => {
    const { frame, rendered } = await render([
      { id: 'drawn', kind: 'drawn', heading: 0, distance: 3 },
    ]);
    const planned = frame.planned.find((p) => p.fragment.surfaceId === 'drawn-s');
    expect(planned?.negotiation).toMatchObject({
      mode: 'exact',
      shapeFidelity: 'exact',
      contentFidelity: 'exact',
      layer: 'content-raster',
      fallback: null,
    });
    // The drawable is drawn whole into the surface's place on the card.
    const images = drawnImages(rendered.layers.find((l) => l.surfaceId === 'drawn-s'));
    expect(images).toEqual([[...(planned?.fragment.bounds ?? [])]]);
  });

  it('stacks each window’s card ground before its first fragment, its chrome, title bar and all, after its last, and indicators on top', async () => {
    const { frame, rendered } = await render(
      [
        { id: 'a', kind: 'drawn', heading: 0, distance: 3, label: 'A' },
        { id: 'b', kind: 'proxied', heading: 0.6, distance: 4, label: 'B' },
        { id: 'away', kind: 'drawn', heading: Math.PI, distance: 3, label: 'Away' },
      ],
      {},
      120,
    );
    const ids = rendered.layers.map((l) => l.id);
    const fragmentIds = frame.planned.map((p) => p.fragment.id);
    // The fragments keep the plan's order; each window's ground comes right before its fragment
    // and its chrome right after it.
    expect(ids.filter((id) => !/^(chrome|ground|overlay):/.test(id))).toEqual(
      frame.planned.map((p) => `${p.negotiation.layer}:${p.fragment.id}`),
    );
    for (const node of ['a', 'b']) {
      const at = ids.indexOf(`chrome:${node}`);
      const fragment = fragmentIds.find((f) => f.includes(`/${node}-s/`));
      expect(ids[at - 1]).toContain(fragment);
      const content = rendered.layers[at]?.content;
      expect(isGeometryLayer(content) && content.after).toBe(fragment);
      const ground = ids.indexOf(`ground:${node}`);
      expect(ids[ground + 1]).toContain(fragment);
      const under = rendered.layers[ground];
      expect(under?.category).toBe('chrome');
      expect(isGeometryLayer(under?.content) && under.content.before).toBe(fragment);
      // The card filled in the ground ink.
      expect(inked(under)).toEqual([`fill ${DEFAULT_GEOMETRY_INKS.ground}`]);
    }
    // Each window's title bar is in its own chrome, named on it (no window here is shown by its
    // label alone, so no name is written elsewhere); the window behind the camera is out of a 120°
    // view: an indicator points the way.
    expect(ids.slice(-1)).toEqual(['overlay:indicators']);
    expect(ids.filter((id) => id.startsWith('overlay:'))).toEqual(['overlay:indicators']);
    // B stands farther: its chrome, bar and all, is drawn first, and A over it.
    expect(ids.indexOf('chrome:b')).toBeLessThan(ids.findIndex((id) => id.includes('/a-s/')));
    expect(drawn(rendered.layers.find((l) => l.id === 'chrome:b'))).toContain('fillText:B');
    expect(drawn(rendered.layers.find((l) => l.id === 'chrome:a'))).toContain('fillText:A');
    expect(frame.planned.some((p) => p.fragment.surfaceId === 'away-s')).toBe(false);
  });

  it('draws each window’s title bar in the host’s colours for it, at every place its card is drawn', async () => {
    const { frame, rendered } = await render(
      [
        // Straddling the seam behind the camera: its card drawn at both edges.
        { id: 'seam', kind: 'drawn', heading: Math.PI - 0.02, distance: 3, label: 'Seam' },
        { id: 'plain', kind: 'drawn', heading: 0, distance: 3, label: 'Plain' },
      ],
      {
        titleBars: (nodeId) =>
          nodeId === 'seam' ? { fill: 'rgb(10, 20, 30)', text: 'rgb(40, 50, 60)' } : null,
      },
    );
    expect(frame.planned.filter((p) => p.fragment.surfaceId === 'seam-s')).toHaveLength(2);
    const seam = inked(rendered.layers.find((l) => l.id === 'chrome:seam'));
    expect(seam.filter((call) => call === 'fillText:Seam rgb(40, 50, 60)')).toHaveLength(2);
    expect(seam).toContain('fill rgb(10, 20, 30)');
    // A window the host gives no colours is drawn in the inks.
    expect(inked(rendered.layers.find((l) => l.id === 'chrome:plain'))).toContain(
      `fillText:Plain ${DEFAULT_GEOMETRY_INKS.text}`,
    );
  });

  it('says a window’s attention mark on its title bar after its name, its sentence in the ground ink on its tone’s, each cut to its share where the bar is too narrow', async () => {
    const inks: GeometryInks = {
      ...DEFAULT_GEOMETRY_INKS,
      text: 'rgb(4, 4, 4)',
      ground: 'rgb(5, 5, 5)',
      waiting: 'rgb(6, 6, 6)',
      alert: 'rgb(7, 7, 7)',
    };
    const placed = [
      { id: 'a', kind: 'drawn', heading: -1, distance: 3, size: [4, 2], label: 'Agent' },
      { id: 'b', kind: 'drawn', heading: 0.2, distance: 3, size: [4, 2], label: 'Builds' },
      { id: 'c', kind: 'drawn', heading: 1.4, distance: 3, size: [4, 2], label: 'Calm' },
    ] as const;
    const said = 'Waiting for a permission prompt';
    const { rendered } = await render(placed, { inks: () => inks }, 360, true, undefined, [
      { type: 'attention.set', id: 'a', attention: { tone: 'waiting', sentence: said } },
      { type: 'attention.set', id: 'b', attention: { tone: 'alert', sentence: 'Failed' } },
    ]);
    const layer = (id: string) => inked(rendered.layers.find((l) => l.id === id));
    // The bar, its name, then the mark on its tone's fill, its sentence in the ground ink.
    expect(layer('chrome:a').slice(0, 4)).toEqual([
      'fill rgb(5, 5, 5)',
      'fillText:Agent rgb(4, 4, 4)',
      'fill rgb(6, 6, 6)',
      `fillText:${said} rgb(5, 5, 5)`,
    ]);
    expect(layer('chrome:b').slice(0, 4)).toEqual([
      'fill rgb(5, 5, 5)',
      'fillText:Builds rgb(4, 4, 4)',
      'fill rgb(7, 7, 7)',
      'fillText:Failed rgb(5, 5, 5)',
    ]);
    // A window without a mark has its name alone.
    expect(layer('chrome:c').slice(0, 2)).toEqual([
      'fill rgb(5, 5, 5)',
      'fillText:Calm rgb(4, 4, 4)',
    ]);
    expect(layer('chrome:c').filter((call) => call.startsWith('fillText:'))).toEqual([
      'fillText:Calm rgb(4, 4, 4)',
    ]);

    // A sentence too long for the bar: the name kept whole, being under half the bar, and the
    // sentence cut short to the rest.
    const long = 'Waiting for you '.repeat(12).trim();
    const narrow = await render(placed, { inks: () => inks }, 360, true, undefined, [
      { type: 'attention.set', id: 'a', attention: { tone: 'waiting', sentence: long } },
    ]);
    const texts = inked(narrow.rendered.layers.find((l) => l.id === 'chrome:a'))
      .filter((call) => call.startsWith('fillText:'))
      .map((call) => call.slice('fillText:'.length, call.lastIndexOf(' rgb(')));
    expect(texts).toHaveLength(2);
    const [name = '', mark = ''] = texts;
    expect(name).toBe('Agent');
    expect(mark.endsWith('…')).toBe(true);
    expect(mark.length).toBeLessThan(long.length);
    expect(mark.length).toBeGreaterThan(name.length);
  });

  it('edges the window hovered where a press would take it in the selection’s ink, or the edge of its band hovered', async () => {
    const inks: GeometryInks = {
      frame: 'rgb(1, 1, 1)',
      selected: 'rgb(2, 2, 2)',
      focused: 'rgb(3, 3, 3)',
      text: 'rgb(4, 4, 4)',
      ground: 'rgb(5, 5, 5)',
      waiting: 'rgb(6, 6, 6)',
      alert: 'rgb(7, 7, 7)',
    };
    const placed = [
      { id: 'a', kind: 'drawn', heading: -0.4, distance: 3, label: 'A' },
      { id: 'b', kind: 'drawn', heading: 0.4, distance: 3, label: 'B' },
    ] as const;
    const hovered = async (hover: WindowHover | null) => {
      const { rendered } = await render(placed, { inks: () => inks, hover: () => hover });
      return (id: string) => inked(rendered.layers.find((l) => l.id === id));
    };
    // Each chrome: its bar (filled, edged where it is, named), then its frame.
    let layer = await hovered({ nodeId: 'b', edge: null, button: null });
    // B's bar and frame edged in the selection's ink, A's not.
    expect(layer('chrome:b')).toEqual([
      'fill rgb(5, 5, 5)',
      'stroke rgb(2, 2, 2)',
      'fillText:B rgb(4, 4, 4)',
      'stroke rgb(2, 2, 2)',
    ]);
    expect(layer('chrome:a')).toEqual([
      'fill rgb(5, 5, 5)',
      'fillText:A rgb(4, 4, 4)',
      'stroke rgb(1, 1, 1)',
    ]);
    // The east edge of A's band hovered: its frame as it is, the edge drawn over it.
    layer = await hovered({ nodeId: 'a', edge: 'e', button: null });
    expect(layer('chrome:a')).toEqual([
      'fill rgb(5, 5, 5)',
      'fillText:A rgb(4, 4, 4)',
      'stroke rgb(1, 1, 1)',
      'stroke rgb(2, 2, 2)',
    ]);
    expect(layer('chrome:b')).toEqual([
      'fill rgb(5, 5, 5)',
      'fillText:B rgb(4, 4, 4)',
      'stroke rgb(1, 1, 1)',
    ]);
  });

  it('draws the buttons on a title bar at its right end in the name’s ink, the one hovered on that ink, faint, the name given the rest', async () => {
    vi.stubGlobal(
      'Path2D',
      class {
        constructor(readonly d: string) {}
      },
    );
    const inks: GeometryInks = {
      frame: 'rgb(1, 1, 1)',
      selected: 'rgb(2, 2, 2)',
      focused: 'rgb(3, 3, 3)',
      text: 'rgb(4, 4, 4)',
      ground: 'rgb(5, 5, 5)',
      waiting: 'rgb(6, 6, 6)',
      alert: 'rgb(7, 7, 7)',
    };
    const close: TitleBarButton = {
      id: 'close',
      label: 'Close',
      icon: [
        { kind: 'path', d: 'M18 6 6 18' },
        { kind: 'line', x1: 6, y1: 6, x2: 18, y2: 18 },
      ],
    };
    const jolt: TitleBarButton = {
      id: 'jolt',
      label: 'Jolt',
      icon: [
        {
          kind: 'polygon',
          points: [
            [13, 2],
            [3, 14],
            [12, 14],
            [11, 22],
          ],
        },
      ],
    };
    const placed = [{ id: 'a', kind: 'drawn', heading: 0, distance: 3, label: 'A' }] as const;
    const drawn = async (hover: WindowHover | null) => {
      const { rendered } = await render(placed, {
        inks: () => inks,
        hover: () => hover,
        buttons: (nodeId) => (nodeId === 'a' ? [jolt, close] : []),
      });
      return inked(rendered.layers.find((l) => l.id === 'chrome:a'));
    };
    // The bar, its name, each button's strokes in the name's ink, then the frame.
    expect(await drawn(null)).toEqual([
      'fill rgb(5, 5, 5)',
      'fillText:A rgb(4, 4, 4)',
      'stroke rgb(4, 4, 4)',
      'stroke rgb(4, 4, 4)',
      'stroke rgb(4, 4, 4)',
      'stroke rgb(1, 1, 1)',
    ]);
    // The close hovered: grounded in the name's own ink, faint, under its strokes, so it reads on a
    // bar of any colour; the window not edged, as the button and not the window is what a press
    // there takes.
    expect(await drawn({ nodeId: 'a', edge: null, button: 'close' })).toEqual([
      'fill rgb(5, 5, 5)',
      'fillText:A rgb(4, 4, 4)',
      'stroke rgb(4, 4, 4)',
      `fill rgb(4, 4, 4) at ${String(TITLE_BUTTON_HOVER)}`,
      'stroke rgb(4, 4, 4)',
      'stroke rgb(4, 4, 4)',
      'stroke rgb(1, 1, 1)',
    ]);
    vi.unstubAllGlobals();
  });

  it('draws a button with a waiting or alert badge as that attention mark, on its tone’s ink in the ground ink, two or more counted in a pill of the icon’s ink at its corner, one by its tone alone', async () => {
    const inks: GeometryInks = {
      frame: 'rgb(1, 1, 1)',
      selected: 'rgb(2, 2, 2)',
      focused: 'rgb(3, 3, 3)',
      text: 'rgb(4, 4, 4)',
      ground: 'rgb(5, 5, 5)',
      waiting: 'rgb(6, 6, 6)',
      alert: 'rgb(7, 7, 7)',
    };
    const alarm = (count: number, tone: TitleButtonTone): TitleBarButton => ({
      id: 'alarm',
      label: 'Alarm',
      icon: [{ kind: 'circle', cx: 12, cy: 12, r: 8 }],
      badge: { count, tone },
    });
    const close: TitleBarButton = {
      id: 'close',
      label: 'Close',
      icon: [{ kind: 'line', x1: 6, y1: 6, x2: 18, y2: 18 }],
    };
    const placed = [{ id: 'a', kind: 'drawn', heading: 0, distance: 3, label: 'A' }] as const;
    const drawn = async (first: TitleBarButton) => {
      const { rendered } = await render(placed, {
        inks: () => inks,
        buttons: () => [first, close],
      });
      return inked(rendered.layers.find((l) => l.id === 'chrome:a'));
    };
    // Its ground in the alert ink, its icon and its pill in the ground ink, the figures in the alert ink.
    expect(await drawn(alarm(3, 'alert'))).toEqual([
      'fill rgb(5, 5, 5)',
      'fillText:A rgb(4, 4, 4)',
      'fill rgb(7, 7, 7)',
      'stroke rgb(5, 5, 5)',
      'fill rgb(5, 5, 5)',
      'fillText:3 rgb(7, 7, 7)',
      'stroke rgb(4, 4, 4)',
      'stroke rgb(1, 1, 1)',
    ]);
    expect(await drawn(alarm(1, 'waiting'))).toEqual([
      'fill rgb(5, 5, 5)',
      'fillText:A rgb(4, 4, 4)',
      'fill rgb(6, 6, 6)',
      'stroke rgb(5, 5, 5)',
      'stroke rgb(4, 4, 4)',
      'stroke rgb(1, 1, 1)',
    ]);
    // Neutral: in the name's ink as every button, its pill of that ink and the figures in the ground ink.
    expect(await drawn(alarm(120, 'neutral'))).toEqual([
      'fill rgb(5, 5, 5)',
      'fillText:A rgb(4, 4, 4)',
      'stroke rgb(4, 4, 4)',
      'fill rgb(4, 4, 4)',
      'fillText:99+ rgb(5, 5, 5)',
      'stroke rgb(4, 4, 4)',
      'stroke rgb(1, 1, 1)',
    ]);
  });

  it('draws a toggle that is on grounded in its icon’s ink, faint, and outlined in it, under the hover’s ground, and one that is off as every other button', async () => {
    const inks: GeometryInks = {
      frame: 'rgb(1, 1, 1)',
      selected: 'rgb(2, 2, 2)',
      focused: 'rgb(3, 3, 3)',
      text: 'rgb(4, 4, 4)',
      ground: 'rgb(5, 5, 5)',
      waiting: 'rgb(6, 6, 6)',
      alert: 'rgb(7, 7, 7)',
    };
    const toggle = (pressed: boolean, tone?: TitleButtonTone): TitleBarButton => ({
      id: 'pause',
      label: pressed ? 'Paused: resume' : 'Pause',
      icon: [{ kind: 'line', x1: 10, y1: 4, x2: 10, y2: 20 }],
      pressed,
      ...(tone === undefined ? {} : { badge: { count: 1, tone } }),
    });
    const placed = [{ id: 'a', kind: 'drawn', heading: 0, distance: 3, label: 'A' }] as const;
    const drawn = async (button: TitleBarButton, hover: WindowHover | null = null) => {
      const { rendered } = await render(placed, {
        inks: () => inks,
        hover: () => hover,
        buttons: () => [button],
      });
      return inked(rendered.layers.find((l) => l.id === 'chrome:a'));
    };
    // Off: its icon in the name's ink, as every other button.
    expect(await drawn(toggle(false))).toEqual([
      'fill rgb(5, 5, 5)',
      'fillText:A rgb(4, 4, 4)',
      'stroke rgb(4, 4, 4)',
      'stroke rgb(1, 1, 1)',
    ]);
    // On: grounded in the name's ink at the pressed opacity, outlined in it, its icon over both.
    expect(await drawn(toggle(true))).toEqual([
      'fill rgb(5, 5, 5)',
      'fillText:A rgb(4, 4, 4)',
      `fill rgb(4, 4, 4) at ${String(TITLE_BUTTON_PRESSED)}`,
      'stroke rgb(4, 4, 4)',
      'stroke rgb(4, 4, 4)',
      'stroke rgb(1, 1, 1)',
    ]);
    // On and hovered: the hover's ground over the pressed one.
    expect(await drawn(toggle(true), { nodeId: 'a', edge: null, button: 'pause' })).toEqual([
      'fill rgb(5, 5, 5)',
      'fillText:A rgb(4, 4, 4)',
      `fill rgb(4, 4, 4) at ${String(TITLE_BUTTON_PRESSED)}`,
      'stroke rgb(4, 4, 4)',
      `fill rgb(4, 4, 4) at ${String(TITLE_BUTTON_HOVER)}`,
      'stroke rgb(4, 4, 4)',
      'stroke rgb(1, 1, 1)',
    ]);
    // On, with an alert badge: the tone's ground, then the pressed look in the icon's ink, the ground ink.
    expect(await drawn(toggle(true, 'alert'))).toEqual([
      'fill rgb(5, 5, 5)',
      'fillText:A rgb(4, 4, 4)',
      'fill rgb(7, 7, 7)',
      `fill rgb(5, 5, 5) at ${String(TITLE_BUTTON_PRESSED)}`,
      'stroke rgb(5, 5, 5)',
      'stroke rgb(5, 5, 5)',
      'stroke rgb(1, 1, 1)',
    ]);
  });

  it('refuses a toggle whose state is neither on nor off, naming the window, the button and the field', async () => {
    const placed = [{ id: 'a', kind: 'drawn', heading: 0, distance: 3, label: 'A' }] as const;
    const icon = [{ kind: 'circle' as const, cx: 12, cy: 12, r: 4 }];
    const odd = { id: 'pause', label: 'Pause', icon, pressed: 'yes' } as unknown as TitleBarButton;
    await expect(render(placed, { buttons: () => [odd] })).rejects.toThrow(
      'button 0 ("pause") on the title bar of window "a": its pressed: true or false (got "yes")',
    );
  });

  it('draws every button’s icon at the bar’s scale, whichever its place on the bar', async () => {
    const button = (id: string): TitleBarButton => ({
      id,
      label: id,
      icon: [{ kind: 'circle', cx: 12, cy: 12, r: 4 }],
    });
    for (const distance of [1.5, 3]) {
      const placed = [{ id: 'a', kind: 'drawn', heading: 0, distance, label: 'A' }] as const;
      const { rendered } = await render(placed, {
        buttons: () => [button('b0'), button('b1'), button('b2')],
      });
      const units = iconUnits(rendered.layers.find((l) => l.id === 'chrome:a'));
      expect(units, `at ${String(distance)}`).toHaveLength(3);
      // The same size for each, and drawn: a button's place never sizes its icon.
      expect(units[0], `at ${String(distance)}`).toBeGreaterThan(0);
      expect(new Set(units).size, `at ${String(distance)}: ${JSON.stringify(units)}`).toBe(1);
    }
  });

  it('writes a window’s name short of the buttons on its bar', async () => {
    const long = 'A window named at length '.repeat(4).trim();
    const placed = [{ id: 'a', kind: 'drawn', heading: 0, distance: 3, label: long }] as const;
    const button = (id: string): TitleBarButton => ({
      id,
      label: id,
      icon: [{ kind: 'circle', cx: 12, cy: 12, r: 4 }],
    });
    const name = async (count: number) => {
      const { rendered } = await render(placed, {
        buttons: () => Array.from({ length: count }, (_, i) => button(`b${String(i)}`)),
      });
      const text = inked(rendered.layers.find((l) => l.id === 'chrome:a')).find((call) =>
        call.startsWith('fillText:'),
      );
      return text?.slice('fillText:'.length, text.lastIndexOf(' rgb(')) ?? '';
    };
    const none = await name(0);
    const three = await name(3);
    expect(none.endsWith('…')).toBe(true);
    // Three buttons, three bars' heights of the bar: three letters of 7 px each in 24 px, at least.
    expect(none.length - three.length).toBeGreaterThanOrEqual(9);
  });

  it('refuses a button it cannot draw, naming the window and the button', async () => {
    const placed = [{ id: 'a', kind: 'drawn', heading: 0, distance: 3, label: 'A' }] as const;
    const buttons = (given: TitleBarButton[]) => () => given;
    const icon = [{ kind: 'circle' as const, cx: 12, cy: 12, r: 4 }];
    await expect(
      render(placed, { buttons: buttons([{ id: 'x', label: ' ', icon }]) }),
    ).rejects.toThrow('button 0 ("x") on the title bar of window "a": its label says what it does');
    await expect(
      render(placed, {
        buttons: buttons([
          { id: 'x', label: 'X', icon },
          { id: 'x', label: 'Y', icon },
        ]),
      }),
    ).rejects.toThrow('button 1 ("x") on the title bar of window "a": its ID is not empty');
    await expect(
      render(placed, { buttons: buttons([{ id: 'x', label: 'X', icon: [] }]) }),
    ).rejects.toThrow('button 0 ("x") on the title bar of window "a": its icon: ');
  });

  it('draws a window the view brings in front over every other window, title bars and all', async () => {
    const { frame, rendered } = await render(
      [
        { id: 'a', kind: 'drawn', heading: 0, distance: 3, label: 'A' },
        { id: 'b', kind: 'drawn', heading: 0.3, distance: 6, label: 'B' },
      ],
      {},
      360,
      true,
      {
        id: 'test.front/1',
        representationOf: () => 'full',
        frontOf: ({ nodeId }) => nodeId === 'b',
      },
    );
    // B, though farther, is planned last; A, its bar with it, lies under B's card, B over it.
    expect(frame.planned.at(-1)?.fragment.surfaceId).toBe('b-s');
    const ids = rendered.layers.map((l) => l.id);
    const lastOfA = frame.planned.findLastIndex((p) => p.fragment.surfaceId === 'a-s');
    const chromeOfA = rendered.layers.find((l) => l.id === 'chrome:a')?.content;
    expect(isGeometryLayer(chromeOfA) && chromeOfA.after).toBe(frame.planned[lastOfA]?.fragment.id);
    expect(ids.indexOf('chrome:a')).toBeLessThan(ids.findIndex((id) => id.includes('/b-s/')));
    expect(ids.filter((id) => id.startsWith('chrome:'))).toEqual(['chrome:a', 'chrome:b']);
    expect(drawn(rendered.layers.find((l) => l.id === 'chrome:a'))).toContain('fillText:A');
    expect(drawn(rendered.layers.find((l) => l.id === 'chrome:b'))).toContain('fillText:B');
  });

  it('draws a compact window as its proxy, and a label-only one as a mark named beside it, without chrome (FR-122)', async () => {
    const chosen: Record<string, 'compact' | 'label'> = { near: 'compact', far: 'label' };
    const { rendered } = await render(
      [
        { id: 'near', kind: 'drawn', heading: 0, distance: 4, label: 'Near' },
        { id: 'far', kind: 'drawn', heading: 0.8, distance: 7, label: 'Far' },
      ],
      {},
      360,
      true,
      { id: 'test.depth/1', representationOf: ({ nodeId }) => chosen[nodeId] ?? 'full' },
    );
    const of = (surfaceId: string) => rendered.layers.find((l) => l.surfaceId === surfaceId);
    // Drawable content that could be drawn exactly is represented instead.
    expect(of('near-s')?.category).toBe('proxy');
    expect(of('far-s')?.category).toBe('proxy');
    expect(drawn(of('near-s'))).toEqual(['fill', 'stroke']);
    // The label alone: a mark, no box, its name with the others.
    expect(drawn(of('far-s'))).toEqual(['fill']);
    const ids = rendered.layers.map((l) => l.id);
    expect(ids).toContain('chrome:near');
    expect(ids).not.toContain('chrome:far');
    // The compact window named on its title bar, the label alone beside its mark.
    expect(
      drawn(rendered.layers.find((l) => l.id === 'chrome:near')).filter((call) =>
        call.startsWith('fillText:'),
      ),
    ).toEqual(['fillText:Near']);
    const names = drawn(rendered.layers.find((l) => l.id === 'overlay:names'));
    expect(names).toEqual(['fillText:Far']);
  });

  it('draws chrome, labels and indicators in the host’s inks, read every frame (WCAG 1.4.3, 1.4.11, 2.4.7)', async () => {
    const { ws, projections, kinds } = scene(
      [
        { id: 'a', kind: 'drawn', heading: 0, distance: 3, label: 'A' },
        { id: 'b', kind: 'drawn', heading: 0.6, distance: 3, label: 'B' },
        { id: 'c', kind: 'drawn', heading: -0.6, distance: 3, label: 'C' },
        { id: 'away', kind: 'drawn', heading: Math.PI, distance: 3, label: 'Away' },
      ],
      120,
    );
    ws.transaction([
      { type: 'selection.set', ids: ['a'] },
      { type: 'focus.set', id: 'b' },
    ]);
    let inks: GeometryInks = {
      frame: 'rgb(1, 1, 1)',
      selected: 'rgb(2, 2, 2)',
      focused: 'rgb(3, 3, 3)',
      text: 'rgb(4, 4, 4)',
      ground: 'rgb(5, 5, 5)',
      waiting: 'rgb(6, 6, 6)',
      alert: 'rgb(7, 7, 7)',
    };
    const renderer = new GeometryRenderer({
      drawables: () => drawable,
      projections,
      inks: () => inks,
      measureText,
    });
    const draw = async () => {
      const frame = plan(
        ws,
        projections,
        kinds,
        { id: renderer.id, capabilities: renderer.capabilities() },
        { id: LAYER_COMPOSITOR_ID, capabilities: LAYER_COMPOSITOR_CAPABILITIES },
      );
      const session = await renderer.prepare(frame.scene, frame.view);
      const rendered = session.render(frame);
      return (id: string) => inked(rendered.layers.find((l) => l.id === id));
    };
    let layer = await draw();
    // Each title bar in the ground ink with its name in the text ink, the selected one's edged in
    // its ink and the focused one's in its (the host gives no colours of its own here); then the
    // selected window's frame and its handles, the focused one's frame, any other's frame.
    expect(layer('chrome:a')).toEqual([
      'fill rgb(5, 5, 5)',
      'stroke rgb(2, 2, 2)',
      'fillText:A rgb(4, 4, 4)',
      'stroke rgb(2, 2, 2)',
      'fill rgb(2, 2, 2)',
    ]);
    expect(layer('chrome:b')).toEqual([
      'fill rgb(5, 5, 5)',
      'stroke rgb(3, 3, 3)',
      'fillText:B rgb(4, 4, 4)',
      'stroke rgb(3, 3, 3)',
    ]);
    expect(layer('chrome:c')).toEqual([
      'fill rgb(5, 5, 5)',
      'fillText:C rgb(4, 4, 4)',
      'stroke rgb(1, 1, 1)',
    ]);
    // Each mark at the edge ringed in the ground ink, so it reads over a window there too, then
    // its window's name on its ground.
    expect(layer('overlay:indicators')).toEqual([
      'stroke rgb(5, 5, 5)',
      'fill rgb(1, 1, 1)',
      'fill rgb(5, 5, 5)',
      'fillText:Away rgb(4, 4, 4)',
    ]);
    // A change of the host's inks (a switch to a dark appearance) is drawn at the next frame.
    inks = { ...inks, frame: 'rgb(9, 9, 9)', text: 'rgb(8, 8, 8)', ground: 'rgb(7, 7, 7)' };
    layer = await draw();
    expect(layer('chrome:c')).toEqual([
      'fill rgb(7, 7, 7)',
      'fillText:C rgb(8, 8, 8)',
      'stroke rgb(9, 9, 9)',
    ]);
    expect(layer('overlay:indicators').slice(0, 2)).toEqual([
      'stroke rgb(7, 7, 7)',
      'fill rgb(9, 9, 9)',
    ]);
    expect(DEFAULT_GEOMETRY_INKS).toEqual({
      frame: 'rgb(118, 118, 118)',
      selected: 'rgb(0, 95, 184)',
      focused: 'rgb(168, 74, 0)',
      text: 'rgb(30, 30, 30)',
      ground: 'rgb(255, 255, 255)',
      waiting: 'rgb(146, 64, 14)',
      alert: 'rgb(185, 28, 28)',
    });
  });

  it('draws a stand-in’s words on a ground of its own, whatever the view is drawn over', async () => {
    const { rendered } = await render([
      { id: 'prox', kind: 'proxied', heading: 0, distance: 3, label: 'P' },
      { id: 'none', kind: 'unbound', heading: 0.8, distance: 3, label: 'N' },
    ]);
    const of = (surfaceId: string) => inked(rendered.layers.find((l) => l.surfaceId === surfaceId));
    // Opaque grounds, each with an ink 4.5:1 or more on it.
    expect(of('prox-s')).toEqual(['fill rgb(72, 84, 108)', 'stroke rgb(48, 56, 72)']);
    expect(of('none-s')).toEqual([
      'fill rgb(220, 220, 220)',
      'stroke rgb(90, 90, 90)',
      'fillText:Unbound: no content is bound rgb(40, 40, 40)',
    ]);
  });

  it('draws chrome from the cards alone, and indicators only with projection modules', async () => {
    const placed = [
      { id: 'a', kind: 'drawn', heading: 0, distance: 3, label: 'A' },
      { id: 'away', kind: 'drawn', heading: Math.PI, distance: 3, label: 'Away' },
    ] as const;
    const without = await render(placed, {}, 120, false);
    expect(without.rendered.layers.map((l) => l.id)).not.toContain('overlay:indicators');
    expect(without.rendered.layers.map((l) => l.category)).toEqual([
      'chrome',
      'content-raster',
      'chrome',
    ]);
    const withModules = await render(placed, {}, 120, true);
    expect(withModules.rendered.layers.map((l) => l.id)).toContain('overlay:indicators');
    expect(new GeometryRenderer().capabilities().transformMode).toBe('affine-2d');
  });

  it('refuses what it cannot draw, saying which surface', async () => {
    await expect(
      render([{ id: 'a', kind: 'drawn', heading: 0, distance: 3 }], { drawables: () => undefined }),
    ).rejects.toThrow(/drawable of surface "a-s": there is none/);
    await expect(
      render([{ id: 'a', kind: 'drawn', heading: 0, distance: 3 }], {
        drawables: () => ({ source: {}, width: 0, height: 4 }),
      }),
    ).rejects.toThrow(/width must be a positive finite number/);
    const { ws, projections, kinds } = scene([{ id: 'a', kind: 'live', heading: 0, distance: 3 }]);
    const renderer = new GeometryRenderer({ projections });
    // A frame planned for a renderer that presents live content.
    const frame = plan(
      ws,
      projections,
      kinds,
      {
        id: 'native/1',
        capabilities: { ...renderer.capabilities(), handleKinds: { 'native-dom': 'native' } },
      },
      { id: LAYER_COMPOSITOR_ID, capabilities: LAYER_COMPOSITOR_CAPABILITIES },
    );
    const session = await renderer.prepare(frame.scene, frame.view);
    expect(() => session.render(frame)).toThrow(SwfFailure);
    expect(() => session.render(frame)).toThrow(/cannot present live content/);
    await session.release();
    expect(() => session.render(frame)).toThrow(/released/);
  });
});

describe('layered renderer', () => {
  it('claims only what both renderers can do together', () => {
    const native = {
      id: 'test.native/1',
      apiVersion: 1,
      capabilities: () => ({
        handleKinds: { 'native-dom': 'native' as const, 'proxy-only': 'proxy' as const },
        transformMode: 'perspective-3d' as const,
        clipping: 'rect' as const,
        hitMapping: false,
        layering: 'dom' as const,
        resourceOwnership: 'renderer' as const,
        recovery: 'rebuild' as const,
      }),
      prepare: () => Promise.reject(new Error('not used')),
    };
    const caps = new LayeredRenderer({
      native,
      geometry: new GeometryRenderer({ projections: scene([]).projections }),
    }).capabilities();
    expect(caps).toEqual({
      handleKinds: { drawable: 'exact', 'proxy-only': 'proxy', 'native-dom': 'native' },
      transformMode: 'affine-2d',
      clipping: 'rect',
      hitMapping: false,
      layering: 'dom-and-raster',
      resourceOwnership: 'renderer',
      recovery: 'rebuild',
    });
    expect(() =>
      new LayeredRenderer({
        native: { ...native, capabilities: () => ({ ...native.capabilities(), handleKinds: {} }) },
        geometry: new GeometryRenderer(),
      }).capabilities(),
    ).toThrow(/presents no live content/);
    expect(
      () => new LayeredRenderer({ id: 'layered', native, geometry: new GeometryRenderer() }),
    ).toThrow(RangeError);
  });
});

describe('drawables', () => {
  it('accepts only sized image sources as drawables', () => {
    expect(drawableIssue(drawable)).toBeNull();
    expect(drawableIssue(null)).toMatch(/object/);
    expect(drawableIssue({ width: 1, height: 1 })).toMatch(/image source/);
    expect(drawableIssue({ source: {}, width: Infinity, height: 1 })).toMatch(/width/);
  });
});

/** The drawing calls a layer makes (fills, strokes and the text it writes), in order. */
/** What a layer draws, each fill, stroke and text with the colour it is drawn in. */
function inked(layer: CompositionLayer | undefined): string[] {
  const content = layer?.content;
  if (!isGeometryLayer(content)) {
    throw new Error('not a drawn layer');
  }
  const calls: string[] = [];
  const style = { fillStyle: '', strokeStyle: '', globalAlpha: 1 };
  const saved: (typeof style)[] = [];
  const ctx = new Proxy(style, {
    get(target, name) {
      if (name === 'save') {
        return () => saved.push({ ...target });
      }
      if (name === 'restore') {
        return () => Object.assign(target, saved.pop());
      }
      if (name === 'fill') {
        // A fill at less than full opacity says it.
        return () =>
          calls.push(
            `fill ${target.fillStyle}${target.globalAlpha === 1 ? '' : ` at ${String(target.globalAlpha)}`}`,
          );
      }
      if (name === 'fillRect') {
        // Handles are drawn as squares, one ink for all of them.
        return () => {
          const call = `fill ${target.fillStyle}`;
          if (calls.at(-1) !== call) {
            calls.push(call);
          }
        };
      }
      if (name === 'stroke' || name === 'strokeRect') {
        return () => calls.push(`stroke ${target.strokeStyle}`);
      }
      if (name === 'fillText') {
        return (text: string) => calls.push(`fillText:${text} ${target.fillStyle}`);
      }
      return () => undefined;
    },
    set(target, name, value: string | number) {
      if ((name === 'fillStyle' || name === 'strokeStyle') && typeof value === 'string') {
        target[name] = value;
      }
      if (name === 'globalAlpha' && typeof value === 'number') {
        target.globalAlpha = value;
      }
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  content.draw(ctx);
  return calls;
}

/** The unit each icon a layer draws is scaled by (`scale(unit, unit)`), in order. */
function iconUnits(layer: CompositionLayer | undefined): number[] {
  const content = layer?.content;
  if (!isGeometryLayer(content)) {
    throw new Error('not a drawn layer');
  }
  const units: number[] = [];
  const ctx = new Proxy(
    {},
    {
      get(_target, name) {
        if (name === 'scale') {
          return (x: number, y: number) => {
            expect(x).toBe(y);
            units.push(x);
          };
        }
        if (name === 'measureText') {
          return (text: string) => ({ width: measureText(text) });
        }
        return () => undefined;
      },
      set: () => true,
    },
  ) as unknown as CanvasRenderingContext2D;
  content.draw(ctx);
  return units;
}

/** Where a layer draws images: each `drawImage` call's destination rect. */
function drawnImages(layer: CompositionLayer | undefined): number[][] {
  const content = layer?.content;
  if (!isGeometryLayer(content)) {
    throw new Error('not a drawn layer');
  }
  const images: number[][] = [];
  const ctx = new Proxy(
    {},
    {
      get(_target, name) {
        if (name === 'drawImage') {
          return (_source: unknown, ...args: number[]) => images.push(args.slice(-4));
        }
        return () => undefined;
      },
      set: () => true,
    },
  ) as CanvasRenderingContext2D;
  content.draw(ctx);
  return images;
}

function drawn(layer: CompositionLayer | undefined): string[] {
  const content = layer?.content;
  if (!isGeometryLayer(content)) {
    throw new Error('not a drawn layer');
  }
  const calls: string[] = [];
  const ctx = new Proxy(
    {},
    {
      get(_target, name) {
        if (name === 'fill' || name === 'stroke') {
          return () => calls.push(name);
        }
        if (name === 'fillText') {
          return (text: string) => calls.push(`fillText:${text}`);
        }
        return () => undefined;
      },
      set: () => true,
    },
  ) as CanvasRenderingContext2D;
  content.draw(ctx);
  return calls;
}
