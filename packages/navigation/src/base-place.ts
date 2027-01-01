import type { Id } from '@swf/core';
import { columnPlace } from './columns.js';
import type { ArrangeStyle } from './spiral.js';
import { spiralPlace } from './spiral.js';
import { stackedPlace } from './stack.js';
import type { Wall, WallPlace } from './wall.js';

/** How a window is put on a base. */
export interface OnBase {
  /** How the windows like it are arranged on the base. */
  readonly style: ArrangeStyle;
  /** Its height on a stack, in world units: a stack gives it the base's width. */
  readonly height: number;
  /** Its width and height in a block of columns, in world units. */
  readonly size: readonly [number, number];
  /** How far out along the floor it stands, in world units; the base's distance, when left out. */
  readonly floor?: number | undefined;
}

/**
 * Where a window goes on window `baseId` of `wall`, as `how` arranges it there: on its stack
 * (`stackedPlace`), on its spiral (`spiralPlace`), or in the block of columns above or below it
 * (`columnPlace`). Null when the base does not stand on the wall.
 */
export function placeInStyle(wall: Wall, baseId: Id, how: OnBase): WallPlace | null {
  switch (how.style) {
    case 'stack':
      return stackedPlace(wall, baseId, how.height, how.floor);
    case 'spiral':
      return spiralPlace(wall, baseId, how.floor);
    case 'stack-top':
      return columnPlace(wall, baseId, 'above', how.size, how.floor);
    case 'stack-bottom':
      return columnPlace(wall, baseId, 'below', how.size, how.floor);
  }
}
