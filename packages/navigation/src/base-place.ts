import type { Id, SceneState } from '@swf/core';
import type { RoomPlace } from '@swf/interaction';
import type { Vec3 } from '@swf/math';
import { columnPlace } from './columns.js';
import type { CardMeasure } from './magnetic.js';
import type { ArrangeStyle, BasePlace } from './spiral.js';
import { spiralPlace } from './spiral.js';
import { stackedPlace } from './stack.js';
import type { Outline } from './world-size.js';

/** What a window put on a base is placed among, and how it is measured. */
export interface BaseSetting {
  /** Where the camera stands. */
  readonly eye: Vec3;
  /** How the view draws the cards. */
  readonly measure: CardMeasure;
  /** The windows' outlines, the window placed left out. */
  readonly outlines: readonly Outline[];
  /** The places windows are given in the change under way, in place of where they stand. */
  readonly placed: ReadonlyMap<Id, RoomPlace>;
}

/** The window put on a base: its own height, and its size in a block of columns, in world units. */
export interface BaseSize {
  /** Its height on a stack, which gives it the base's width. */
  readonly height: number;
  /** Its width and height in a block of columns. */
  readonly column: readonly [number, number];
}

/**
 * Where a window goes on window `baseId`, `floor` units out along the floor (the base's distance,
 * when left out), as `style` arranges the windows on it: on its stack (`stackedPlace`), on its
 * spiral (`spiralPlace`), or in the block of columns above or below it (`columnPlace`).
 */
export function placeInStyle(
  scene: SceneState,
  style: ArrangeStyle,
  baseId: Id,
  size: BaseSize,
  { eye, measure, outlines, placed }: BaseSetting,
  floor: number | undefined,
): BasePlace | null {
  switch (style) {
    case 'stack':
      return stackedPlace(scene, baseId, size.height, eye, measure, outlines, placed, floor);
    case 'spiral':
      return spiralPlace(scene, baseId, eye, measure, outlines, placed, floor);
    case 'stack-top':
      return columnPlace(
        scene,
        baseId,
        'above',
        size.column,
        eye,
        measure,
        outlines,
        placed,
        floor,
      );
    case 'stack-bottom':
      return columnPlace(
        scene,
        baseId,
        'below',
        size.column,
        eye,
        measure,
        outlines,
        placed,
        floor,
      );
  }
}
