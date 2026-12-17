import { mount, unmount } from 'svelte';
import type { IconName } from '@wsb/uikit/components';
import { Glyph } from '@wsb/uikit/components';
import type { NavigationIcons } from '@swf/navigation';
import type { IconDrawing, IconPart, IconPoint } from '@swf/presentation';
import { iconDrawingIssue } from '@swf/presentation';

/** Each kit icon's drawing, once read, by document and name. */
const read = new WeakMap<Document, Map<IconName, IconDrawing>>();

/**
 * The wsb UI kit's icon for a meaning, as a drawing a window's title bar draws (`IconDrawing` of
 * `@swf/presentation`): the very strokes the kit's `Glyph` draws for `name`, read once from the
 * kit in `document` and kept. Throws an Error naming the icon and what it holds that a drawing
 * cannot: a part of a kind SVG strokes but a drawing has no word for, or a number that is not one.
 */
export function kitIcon(name: IconName, document: Document = globalThis.document): IconDrawing {
  let icons = read.get(document);
  if (icons === undefined) {
    icons = new Map();
    read.set(document, icons);
  }
  const known = icons.get(name);
  if (known !== undefined) {
    return known;
  }
  const target = document.createElement('div');
  const glyph = mount(Glyph, { target, props: { name } });
  let drawing: IconDrawing;
  try {
    const svg = target.querySelector('svg');
    if (svg === null) {
      throw new Error(`the kit's icon "${name}" drew no SVG`);
    }
    drawing = Object.freeze([...svg.children].map((part) => partOf(name, part)));
  } finally {
    void unmount(glyph);
  }
  const issue = iconDrawingIssue(drawing);
  if (issue !== null) {
    throw new Error(`the kit's icon "${name}" is no drawing: ${issue}`);
  }
  icons.set(name, drawing);
  return drawing;
}

/**
 * The icons of navigation's own controls on each window's title bar, the kit's: the close, focus
 * (the kit's pane zoom) and going back to the room (its pane unzoom), and the previous and next
 * window at the focused one's distance.
 */
export function kitNavigationIcons(document: Document = globalThis.document): NavigationIcons {
  return Object.freeze({
    close: kitIcon('close', document),
    focus: kitIcon('pane-zoom', document),
    leaveFocus: kitIcon('pane-unzoom', document),
    next: kitIcon('chevron-right', document),
    previous: kitIcon('back', document),
  });
}

/** One SVG element of a kit icon as a part of its drawing. */
function partOf(name: IconName, element: Element): IconPart {
  const kind = element.tagName.toLowerCase();
  const number = (attribute: string, missing?: number): number => {
    const text = element.getAttribute(attribute);
    if (text === null && missing !== undefined) {
      return missing;
    }
    const value = Number(text);
    if (text === null || text.trim() === '' || !Number.isFinite(value)) {
      throw new Error(
        `the kit's icon "${name}": its ${kind}'s ${attribute} is no number (${String(text)})`,
      );
    }
    return value;
  };
  switch (kind) {
    case 'path': {
      const d = element.getAttribute('d');
      if (d === null) {
        throw new Error(`the kit's icon "${name}": a path has no d`);
      }
      return { kind, d };
    }
    case 'line':
      return { kind, x1: number('x1'), y1: number('y1'), x2: number('x2'), y2: number('y2') };
    case 'circle':
      return { kind, cx: number('cx'), cy: number('cy'), r: number('r') };
    case 'ellipse':
      return { kind, cx: number('cx'), cy: number('cy'), rx: number('rx'), ry: number('ry') };
    case 'rect': {
      // SVG's rounding: a corner radius given on one axis only is the other's too.
      const rx = element.hasAttribute('rx') ? number('rx') : null;
      const ry = element.hasAttribute('ry') ? number('ry') : null;
      return {
        kind,
        x: number('x', 0),
        y: number('y', 0),
        width: number('width'),
        height: number('height'),
        rx: rx ?? ry ?? 0,
        ry: ry ?? rx ?? 0,
      };
    }
    case 'polyline':
    case 'polygon': {
      const numbers = (element.getAttribute('points') ?? '')
        .trim()
        .split(/[\s,]+/)
        .filter((token) => token !== '')
        .map(Number);
      if (numbers.length % 2 !== 0 || numbers.some((value) => !Number.isFinite(value))) {
        throw new Error(`the kit's icon "${name}": its ${kind}'s points are no pairs of numbers`);
      }
      const points: IconPoint[] = [];
      for (let i = 0; i < numbers.length; i += 2) {
        points.push([numbers[i] ?? 0, numbers[i + 1] ?? 0]);
      }
      return { kind, points };
    }
    default:
      throw new Error(`the kit's icon "${name}" holds a ${kind}, which a drawing has no part for`);
  }
}
