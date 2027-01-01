import type { SwfError } from '@swf/core';
import { jsonValue, SwfFailure } from '@swf/core';
import type { Quat } from '@swf/math';
import { quatFromAxisAngle, quatRotate } from '@swf/math';
import { models } from '@swf/models';
import { answeredWithPromise, describeAnswer } from './answers.js';
import type { SnapshotLimits, WorkspaceDocument } from './document.js';
import {
  DEFAULT_SNAPSHOT_LIMITS,
  failure,
  SNAPSHOT_SCHEMA_ID,
  validateDocument,
} from './document.js';

/**
 * One step of the snapshot format: it reads documents of format `from` and writes them as format
 * `to`. It gets a copy of its own to change and never sees the workspace.
 */
export interface SchemaMigration {
  /** The format it reads, as a document's `schema` names it. */
  readonly from: string;
  /** The format it writes; the document it returns must name it in `schema`. */
  readonly to: string;
  /**
   * Turns a document of format `from` into one of format `to`, synchronously. The document is a
   * JSON copy of the step's own, which it may change and return. A throw, a promise, an answer
   * that is not an object or `warnings` that are not a list of strings fail the migration with
   * `MIGRATION_FAILED`.
   */
  migrate(document: Record<string, unknown>): {
    /** The document in format `to`: it is checked as JSON data before the next step reads it. */
    readonly document: unknown;
    /** What the step could not carry over exactly, for the person restoring. */
    readonly warnings?: readonly string[];
  };
}

/** A rotation that turns nothing. */
const UPRIGHT = Object.freeze([0, 0, 0, 1]);

/** Whether a JSON value is a rotation that turns nothing. */
function upright(rotation: unknown): boolean {
  return (
    Array.isArray(rotation) &&
    rotation.length === 4 &&
    rotation[0] === 0 &&
    rotation[1] === 0 &&
    rotation[2] === 0 &&
    (rotation[3] === 1 || rotation[3] === -1)
  );
}

/**
 * `swf.workspace/1` to `/2`, the room: every window is drawn as a card, flat, upright and facing
 * the camera, so a node holding surfaces (a window) and each surface stand upright, their own
 * rotation zeroed, each one zeroed named in a warning. Positions are the windows' places in the
 * room already; groups keep their rotation, which turns the windows in them round the camera.
 */
const ROOM: SchemaMigration = Object.freeze({
  from: 'swf.workspace/1',
  to: 'swf.workspace/2',
  migrate(document: Record<string, unknown>) {
    const warnings: string[] = [];
    const stand = (records: unknown, what: (record: Record<string, unknown>) => boolean) => {
      if (!Array.isArray(records)) {
        return;
      }
      for (const record of records as Record<string, unknown>[]) {
        const transform = record['transform'] as Record<string, unknown> | undefined;
        if (what(record) && transform !== undefined && !upright(transform['rotation'])) {
          transform['rotation'] = [...UPRIGHT];
          warnings.push(
            `${record['ownerNodeId'] === undefined ? 'window' : 'surface'} "${String(record['id'])}" was turned, which a card does not show: it stands upright now`,
          );
        }
      }
    };
    stand(
      document['nodes'],
      (node) => Array.isArray(node['surfaceIds']) && node['surfaceIds'].length > 0,
    );
    stand(document['surfaces'], () => true);
    return { document: { ...document, schema: 'swf.workspace/2' }, warnings };
  },
});

/**
 * The heading of a camera rotation, in radians to the right of straight ahead, and how far it
 * looks above or below level, in degrees; straight up or down, the heading of its up vector.
 */
function lookOfRotation(rotation: Quat): { heading: number; pitch: number } {
  const forward = quatRotate(rotation, [0, 0, -1]);
  const up = quatRotate(rotation, [0, 1, 0]);
  const horizontal = Math.hypot(forward[0], forward[2]);
  const pitch = (Math.atan2(forward[1], horizontal) * 180) / Math.PI;
  if (horizontal > 1e-9) {
    return { heading: Math.atan2(forward[0], -forward[2]), pitch };
  }
  const sign = forward[1] > 0 ? -1 : 1;
  return { heading: Math.atan2(sign * up[0], -sign * up[2]), pitch };
}

/**
 * `swf.workspace/2` to `/3`, the torus: the room wraps up and down by the world's height as it
 * wraps round by a turn, the camera moves up and down in place of looking up and down, and the
 * panorama draws heights in rows. The scene gains its world, 40 units high. A viewport
 * shown by the equirectangular panorama (`equirectangular/1`) is shown by the torus panorama
 * (`torus/1`) across the same angle, its vertical angle and horizon left behind: the torus shows
 * the same share of the world's height down as of the turn across.
 * A camera that looked up or down, or was rolled, looks level from where it stands, keeping its
 * heading, each one named in a warning. Windows keep their places: heights wrap where they are read.
 */
/** The height the torus gave every world it made from a `swf.workspace/2` document, in world units. */
const TORUS_HEIGHT = 40;

const TORUS: SchemaMigration = Object.freeze({
  from: 'swf.workspace/2',
  to: 'swf.workspace/3',
  migrate(document: Record<string, unknown>) {
    const warnings: string[] = [];
    const viewports = document['viewports'];
    if (Array.isArray(viewports)) {
      for (const viewport of viewports as Record<string, unknown>[]) {
        const projection = viewport['projection'] as Record<string, unknown> | undefined;
        if (projection?.['id'] !== 'equirectangular/1') {
          continue;
        }
        const config = projection['config'] as Record<string, unknown> | null;
        viewport['projection'] = { id: 'torus/1', config: { horizontal: config?.['horizontal'] } };
      }
    }
    const cameras = document['cameras'];
    if (Array.isArray(cameras)) {
      for (const camera of cameras as Record<string, unknown>[]) {
        const rotation = camera['rotation'];
        if (!Array.isArray(rotation) || rotation.length !== 4) {
          continue;
        }
        const { heading, pitch } = lookOfRotation(rotation as unknown as Quat);
        const up = quatRotate(rotation as unknown as Quat, [0, 1, 0]);
        if (Math.hypot(up[0], up[1] - 1, up[2]) <= 1e-9) {
          continue;
        }
        camera['rotation'] = [...quatFromAxisAngle([0, 1, 0], -heading)];
        const degrees = Math.round(Math.abs(pitch));
        warnings.push(
          `camera "${String(camera['id'])}" ${degrees === 0 ? 'was rolled' : `looked ${String(degrees)}° ${pitch > 0 ? 'up' : 'down'}`}, which the room no longer does: it looks level from its own height now, keeping its heading`,
        );
      }
    }
    return {
      document: { ...document, schema: 'swf.workspace/3', world: { height: TORUS_HEIGHT } },
      warnings,
    };
  },
});

/**
 * How many times its height a world a `swf.workspace/3` document held is wide: twice, a typical
 * view's shape. A /3 world had no width of its own: a turn spanned as many pixels across as its
 * height did down, times the view's width over its height, so its windows had about twice as much
 * room round the turn as up and down in a view twice as wide as it is tall.
 */
const WIDTH_FOR_HEIGHT = 2;

/**
 * `swf.workspace/3` to `/4`, the world's size: the world gains its width, the world units a whole
 * turn spans, twice its height ({@link WIDTH_FOR_HEIGHT}), so its windows keep about the room round
 * the turn they had in a typical view. Every window and camera keeps its place.
 */
const SIZED: SchemaMigration = Object.freeze({
  from: 'swf.workspace/3',
  to: 'swf.workspace/4',
  migrate(document: Record<string, unknown>) {
    const world = document['world'] as Record<string, unknown> | undefined;
    const height = world?.['height'];
    if (typeof height !== 'number') {
      throw new Error(
        `world.height must be the world's height in world units (got ${JSON.stringify(height)})`,
      );
    }
    return {
      document: {
        ...document,
        schema: 'swf.workspace/4',
        world: { width: height * WIDTH_FOR_HEIGHT, height },
      },
    };
  },
});

/**
 * `swf.workspace/4` to `/5`, one view: a viewport no longer has a view mode (the panorama, focus,
 * the map or the overview), only the window it shows maximized, none to start with. A viewport
 * that showed another mode than the panorama is named in a warning: it shows the room, its camera
 * as that mode left it.
 */
const MAXIMIZED: SchemaMigration = Object.freeze({
  from: 'swf.workspace/4',
  to: 'swf.workspace/5',
  migrate(document: Record<string, unknown>) {
    const viewports = document['viewports'];
    if (!Array.isArray(viewports)) {
      throw new Error(`viewports must be a list (got ${JSON.stringify(viewports)})`);
    }
    const warnings: string[] = [];
    const next = viewports.map((raw: unknown, i) => {
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
        throw new Error(`viewports[${String(i)}] must be an object (got ${JSON.stringify(raw)})`);
      }
      const { mode, ...viewport } = raw as Record<string, unknown>;
      if (typeof mode !== 'string' || mode === '') {
        throw new Error(
          `viewports[${String(i)}].mode must be the view mode it showed (got ${JSON.stringify(mode)})`,
        );
      }
      if (mode !== 'panorama') {
        warnings.push(
          `viewport "${String(viewport['id'])}" showed the ${mode} mode, which is gone: it shows the room`,
        );
      }
      return { ...viewport, maximized: null };
    });
    return {
      document: { ...document, schema: 'swf.workspace/5', viewports: next },
      warnings,
    };
  },
});

/**
 * `swf.workspace/5` to `/6`, a world that follows its windows: the world gains the least size it is
 * to have, the size it had, so it is no smaller than the reader left it, and the middle of the wall
 * it makes, straight ahead at height 0, its seam behind. Every window and camera keeps its place.
 */
const FITTED: SchemaMigration = Object.freeze({
  from: 'swf.workspace/5',
  to: 'swf.workspace/6',
  migrate(document: Record<string, unknown>) {
    const world = document['world'];
    if (typeof world !== 'object' || world === null || Array.isArray(world)) {
      throw new Error(`world must be the world's size (got ${JSON.stringify(world)})`);
    }
    const { width, height } = world as Record<string, unknown>;
    return {
      document: {
        ...document,
        schema: 'swf.workspace/6',
        world: { ...world, least: { width, height }, middle: { across: 0, height: 0 } },
      },
    };
  },
});

/**
 * The steps of the snapshot format, oldest first: each later format adds the step from the one
 * before, with fixtures of every format still read. `swf.workspace/2` is the room's (`ROOM`),
 * `swf.workspace/3` the torus's (`TORUS`), `swf.workspace/4` the world's size's (`SIZED`),
 * `swf.workspace/5` one view's, with a window maximized in place of a view mode (`MAXIMIZED`), and
 * `swf.workspace/6` a world's that follows its windows, with its least size and its middle (`FITTED`).
 */
export const SNAPSHOT_MIGRATIONS: readonly SchemaMigration[] = Object.freeze([
  ROOM,
  TORUS,
  SIZED,
  MAXIMIZED,
  FITTED,
]);

/** One migration step that ran, as a restore reports it. Frozen. */
export interface MigrationStep {
  /** The format it read. */
  readonly from: string;
  /** The format it wrote. */
  readonly to: string;
  /** What it could not carry over exactly, as it said, each as a string. */
  readonly warnings: readonly string[];
}

/** A document brought to the current format, with how it got there. Frozen. */
export interface Migrated {
  /** The document in the current format: validated, canonical and deeply frozen. */
  readonly document: WorkspaceDocument;
  /** The format the document was in. */
  readonly sourceVersion: string;
  /** The format it is in now: always {@link SNAPSHOT_SCHEMA_ID}. */
  readonly targetVersion: string;
  /** The steps that ran, in order: none when the document was in the current format. */
  readonly steps: readonly MigrationStep[];
}

/**
 * Brings a snapshot of any format still read to the current one and validates it. Each step works
 * on a copy of its own, so the input is never changed and a failure leaves nothing half done.
 * `migrations` are tried before the built-in steps (a host's converter of an older layout, say).
 *
 * @param value - The snapshot, as parsed JSON; it names its format in `schema`.
 * @param options - Steps of the host's own (default none), and the limits the result is
 *   validated within (default {@link DEFAULT_SNAPSHOT_LIMITS}).
 * @throws {@link @swf/core!SwfFailure} with `details.sourceVersion` (null when the snapshot names
 *   no format): `SNAPSHOT_INVALID` for a snapshot without a `schema`, a format no step leads
 *   from, data a step cannot be given, or a result that is not valid; `MIGRATION_FAILED` for a
 *   step that throws or does not write its format (with `details.from` and `details.to`).
 */
export function migrateDocument(
  value: unknown,
  options: {
    readonly migrations?: readonly SchemaMigration[];
    readonly limits?: SnapshotLimits;
  } = {},
): Migrated {
  const migrations = [...(options.migrations ?? []), ...SNAPSHOT_MIGRATIONS];
  const limits = options.limits ?? DEFAULT_SNAPSHOT_LIMITS;
  const schema =
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)['schema']
      : undefined;
  if (typeof schema !== 'string') {
    throw failure('SNAPSHOT_INVALID', 'a snapshot names its format in "schema"', 'schema', {
      sourceVersion: null,
    });
  }
  const sourceVersion = schema;
  const withSource = (error: SwfError, extra: Readonly<Record<string, unknown>> = {}) =>
    new SwfFailure({
      ...error,
      details: { ...(error.details ?? {}), ...extra, sourceVersion },
    });
  // The migration model (`Swf.Migration`) plans the steps; they run here, each on a copy of its own.
  const plan = models.migrationPlan(
    migrations.map((m): [string, string] => [m.from, m.to]),
    sourceVersion,
    SNAPSHOT_SCHEMA_ID,
  );
  let current: unknown = value;
  const steps: MigrationStep[] = [];
  for (const index of plan.steps) {
    const step = migrations[Number(index)];
    if (step === undefined) {
      throw new Error(`the migration model planned step ${String(index)}, which is not given`);
    }
    let copy: Record<string, unknown>;
    try {
      // The step's own copy: JSON data only, nothing shared with the input.
      copy = JSON.parse(JSON.stringify(jsonValue(current, 'snapshot'))) as Record<string, unknown>;
    } catch (error) {
      throw error instanceof SwfFailure
        ? withSource({ ...error.error, code: 'SNAPSHOT_INVALID' })
        : error;
    }
    const stepFailed = (message: string, path?: string) =>
      failure('MIGRATION_FAILED', message, path, {
        sourceVersion,
        from: step.from,
        to: step.to,
      });
    let result: unknown;
    let document: unknown;
    let warnings: unknown;
    let written: unknown;
    try {
      result = step.migrate(copy);
      if (typeof result === 'object' && result !== null && !answeredWithPromise(result)) {
        ({ document, warnings } = result as { document?: unknown; warnings?: unknown });
        written =
          typeof document === 'object' && document !== null
            ? (document as { schema?: unknown }).schema
            : undefined;
      }
    } catch (error) {
      throw stepFailed(
        `migrating from "${step.from}" to "${step.to}" failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (answeredWithPromise(result)) {
      throw stepFailed(
        `the migration from "${step.from}" returned a promise; a step runs synchronously`,
      );
    }
    if (typeof result !== 'object' || result === null) {
      throw stepFailed(
        `the migration from "${step.from}" returned ${describeAnswer(result)}, not { document, warnings }`,
      );
    }
    if (
      warnings !== undefined &&
      !(Array.isArray(warnings) && warnings.every((w) => typeof w === 'string'))
    ) {
      throw stepFailed(
        `the migration from "${step.from}": warnings must be a list of strings`,
        'warnings',
      );
    }
    if (written !== step.to) {
      throw stepFailed(
        `the migration from "${step.from}" wrote format ${typeof written === 'string' ? JSON.stringify(written) : describeAnswer(written)}, not "${step.to}"`,
        'schema',
      );
    }
    steps.push(
      Object.freeze({
        from: step.from,
        to: step.to,
        warnings: Object.freeze([...((warnings as readonly string[] | undefined) ?? [])]),
      }),
    );
    current = document;
  }
  if (plan.blocked !== null) {
    throw failure(
      'SNAPSHOT_INVALID',
      `schema "${plan.blocked}" is not supported: this engine reads "${SNAPSHOT_SCHEMA_ID}" and migrates ${migrations.length === 0 ? 'no older format' : `from ${migrations.map((m) => `"${m.from}"`).join(', ')}`}`,
      'schema',
      { sourceVersion },
    );
  }
  try {
    return Object.freeze({
      document: validateDocument(current, limits),
      sourceVersion,
      targetVersion: SNAPSHOT_SCHEMA_ID,
      steps: Object.freeze(steps),
    });
  } catch (error) {
    throw error instanceof SwfFailure ? withSource(error.error) : error;
  }
}
