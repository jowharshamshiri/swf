/// <reference types="vite/client" />
import { MockOpaqueAdapter } from '@swf/conformance';
import type { JsonValue, Workspace } from '@swf/core';
import { createWorkspace } from '@swf/core';
import { quatFromAxisAngle, quatMultiply, quatSameRotation } from '@swf/math';
import { createSurfaceRuntime } from '@swf/surfaces';
import { describe, expect, it } from 'vitest';
import type { PersistenceExtension, RestoreOutcome, SchemaMigration } from '../src/index.js';
import {
  createPersistence,
  migrateDocument,
  SNAPSHOT_MIGRATIONS,
  SNAPSHOT_SCHEMA_ID,
} from '../src/index.js';
import { commit, edited, layout, PANORAMA, persistenceOf, settle, workspace } from './fixtures.js';

/** Snapshots of each format, as published: each still restores. */
const fixtures = {
  1: import.meta.glob<string>('../fixtures/swf.workspace-1/*.json', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
  2: import.meta.glob<string>('../fixtures/swf.workspace-2/*.json', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
  3: import.meta.glob<string>('../fixtures/swf.workspace-3/*.json', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
  4: import.meta.glob<string>('../fixtures/swf.workspace-4/*.json', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
  5: import.meta.glob<string>('../fixtures/swf.workspace-5/*.json', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
  6: import.meta.glob<string>('../fixtures/swf.workspace-6/*.json', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
};

/** A fixture of format `version` by its file name. */
function fixtureOf(version: 1 | 2 | 3 | 4 | 5 | 6, name: string): string {
  const text = fixtures[version][`../fixtures/swf.workspace-${String(version)}/${name}`];
  if (text === undefined) {
    throw new Error(`no swf.workspace/${String(version)} fixture ${name}`);
  }
  return text.trimEnd();
}

/** A layout's snapshot text, taken from a workspace of its own. */
async function snapshotText(ws: Workspace = layout()): Promise<string> {
  const p = persistenceOf(ws);
  return p.export((await p.capture()).document);
}

function restored(outcome: RestoreOutcome) {
  if (outcome.status !== 'restored') {
    throw new Error(`rejected: ${outcome.error.code} ${outcome.error.message}`);
  }
  return outcome;
}

function rejectedWith(outcome: RestoreOutcome) {
  if (outcome.status !== 'rejected') {
    throw new Error('it was restored');
  }
  return outcome.error;
}

/** The scene of a workspace without what identifies its own copy. */
const sceneOf = (ws: Workspace) => ({ ...ws.serialize(), workspaceId: null, revision: null });

describe('restoring a snapshot (FR-002, FR-163, FR-165, FR-167, API-011)', () => {
  it('brings a layout into another workspace exactly, as one revision', async () => {
    const source = layout();
    const text = await snapshotText(source);
    const target = workspace();
    const outcome = restored(await persistenceOf(target).restore(text));
    expect(outcome).toMatchObject({
      sourceVersion: SNAPSHOT_SCHEMA_ID,
      targetVersion: SNAPSHOT_SCHEMA_ID,
      migrations: [],
      failures: [],
      revision: 1,
    });
    expect(sceneOf(target)).toEqual(sceneOf(source));
  });

  it('replaces, never duplicates, however often the same snapshot is restored', async () => {
    const text = await snapshotText();
    const ws = workspace();
    const p = persistenceOf(ws);
    restored(await p.restore(text));
    const once = ws.getState();
    restored(await p.restore(text));
    restored(await p.restore(JSON.parse(text)));
    expect(ws.getState().nodes.size).toBe(2);
    expect(ws.getState().nodes.get('a')).toBe(once.nodes.get('a'));
    expect(sceneOf(ws)).toEqual({ ...sceneOf(layout()) });
  });

  it('changes nothing when the snapshot is corrupted, oversized, cyclic or of an unknown format (§33.2 scenario 8)', async () => {
    const text = await snapshotText();
    const document = JSON.parse(text) as Record<string, unknown>;
    const ws = layout(workspace());
    commit(ws, [{ type: 'node.patch', id: 'a', label: 'current' }]);
    const p = persistenceOf(ws, { limits: { maxBytes: text.length + 10 } });
    let restoredCalls = 0;
    p.registerExtension({
      namespace: 'ext.notes',
      version: 1,
      capture: () => ({ mine: true }),
      restore: () => {
        restoredCalls += 1;
      },
    });
    const before = ws.getState();
    const known = (await p.capture()).document.extensions;
    const loop: Record<string, unknown> = {};
    loop['self'] = loop;
    const cases: [string, unknown, Record<string, unknown>][] = [
      [
        'corrupted',
        text.slice(0, text.length / 2),
        { code: 'SNAPSHOT_INVALID', message: expect.stringMatching(/is not JSON/) },
      ],
      [
        'oversized',
        text.replace('"label":"Notes"', `"label":"${'x'.repeat(100)}"`),
        { code: 'SNAPSHOT_INVALID', details: { limit: text.length + 10 } },
      ],
      [
        'cyclic data',
        edited(document as never, ['nodes.0.metadata', { 'host.loop': loop }]),
        { code: 'SNAPSHOT_INVALID', message: expect.stringMatching(/contains itself/) },
      ],
      [
        'cyclic hierarchy',
        edited(
          document as never,
          ['rootIds', []],
          ['nodes.0.parentId', 'b'],
          ['nodes.1.childIds', ['a']],
        ),
        {
          code: 'SNAPSHOT_INVALID',
          path: 'nodes[0].parentId',
          details: { sourceVersion: SNAPSHOT_SCHEMA_ID },
        },
      ],
      [
        'unknown format',
        { ...document, schema: 'swf.workspace/9' },
        { code: 'SNAPSHOT_INVALID', path: 'schema', details: { sourceVersion: 'swf.workspace/9' } },
      ],
      [
        'unregistered projection',
        edited(document as never, ['viewports.0.projection.id', 'other.pano/1']),
        {
          code: 'SNAPSHOT_INVALID',
          path: 'viewports[0].projection.id',
          details: { sourceVersion: SNAPSHOT_SCHEMA_ID },
        },
      ],
    ];
    for (const [what, input, expected] of cases) {
      const error = rejectedWith(await p.restore(input));
      expect(error, what).toMatchObject(expected);
      expect(error.message.length, what).toBeGreaterThan(10);
    }
    expect(ws.getState()).toBe(before);
    expect(restoredCalls).toBe(0);
    expect((await p.capture()).document.extensions).toEqual(known);
    // A stale expectation is refused too.
    expect(rejectedWith(await p.restore(text, { expectedRevision: 0 }))).toMatchObject({
      code: 'CONFLICT',
      details: { sourceVersion: SNAPSHOT_SCHEMA_ID },
    });
  });

  it('restores missing bindings as named placeholders that bind in place later (AC-009, FR-170)', async () => {
    const text = await snapshotText();
    const ws = workspace();
    const runtime = createSurfaceRuntime(ws);
    const p = persistenceOf(ws);
    restored(await p.restore(text));
    await settle();
    // No adapter yet: the layout is there, the surface a placeholder that keeps its key.
    expect(runtime.get('a-s')).toMatchObject({
      state: 'unbound',
      unboundReason: 'adapter-unavailable',
      binding: { bindingKey: 'editor-42', adapterTypeId: 'host.editor/1' },
    });
    expect(ws.getState().nodes.get('a')?.label).toBe('Notes');
    // A later snapshot still holds the binding.
    expect((await p.capture()).document.surfaces[0]?.bindingKey).toBe('editor-42');
    // The adapter arrives: the surface binds where it is, as the same surface.
    const position = ws.getState().nodes.get('a')?.transform.position;
    runtime.registerAdapter(new MockOpaqueAdapter('host.editor/1'));
    await settle();
    expect(runtime.get('a-s')?.state).toBe('ready');
    expect(ws.getState().nodes.get('a')?.transform.position).toBe(position);
    expect(ws.getState().surfaces.size).toBe(1);
    await runtime.dispose();
  });
});

describe('policies and extensions taking back their state (FR-162, FR-169, FR-187)', () => {
  function extension(
    namespace: string,
    over: Partial<PersistenceExtension> = {},
  ): PersistenceExtension & { got: JsonValue[] } {
    const got: JsonValue[] = [];
    return {
      namespace,
      version: 1,
      capture: () => ({ from: namespace }),
      restore: (data) => {
        got.push(data);
      },
      got,
      ...over,
    };
  }

  async function savedWith(setup: (p: ReturnType<typeof persistenceOf>) => void): Promise<string> {
    const p = persistenceOf(layout());
    setup(p);
    return p.export((await p.capture()).document);
  }

  it('gives each extension and policy its own state back, and keeps that of absent owners', async () => {
    const text = await savedWith((p) => {
      p.registerExtension(extension('ext.notes', { capture: () => ({ items: ['a'] }) }));
      p.registerExtension(extension('ext.gone', { capture: () => ({ keep: 'me' }) }));
      p.registerPolicy({ id: 'swf.interaction/1', capture: () => ({ slopPx: 7 }) });
      p.registerPolicy({ id: 'host.gone/1', capture: () => ({ x: 1 }) });
    });
    const p = persistenceOf(workspace());
    const notes = extension('ext.notes');
    p.registerExtension(notes);
    const settings: JsonValue[] = [];
    p.registerPolicy({
      id: 'swf.interaction/1',
      capture: () => ({ slopPx: 4 }),
      restore: (parameters) => {
        settings.push(parameters);
      },
    });
    const outcome = restored(await p.restore(text));
    expect(notes.got).toEqual([{ items: ['a'] }]);
    expect(settings).toEqual([{ slopPx: 7 }]);
    expect(outcome.warnings).toEqual([
      'extension "ext.gone" is not registered: its state is kept as it was',
      'policy "host.gone/1" is not registered: its parameters are kept as they were',
    ]);
    const again = (await p.capture()).document;
    expect(again.extensions['ext.gone']).toEqual({ version: 1, data: { keep: 'me' } });
    expect(again.policies['host.gone/1']).toEqual({ x: 1 });
  });

  it('migrates an older extension state on a copy, and keeps one it cannot migrate', async () => {
    const text = await savedWith((p) => {
      p.registerExtension(extension('ext.notes', { capture: () => ({ list: ['a', 'b'] }) }));
      p.registerExtension(extension('ext.stuck', { capture: () => ({ v: 1 }) }));
      p.registerExtension(extension('ext.future', { version: 5, capture: () => ({ v: 5 }) }));
    });
    const ws = workspace();
    const p = persistenceOf(ws);
    const notes = extension('ext.notes', {
      version: 2,
      migrate: (data, from) => {
        expect(from).toBe(1);
        const old = data as { list: string[] };
        old.list.push('mutated copy');
        return { items: old.list.map((text) => ({ text })) };
      },
    });
    const stuck = extension('ext.stuck', { version: 2 });
    const future = extension('ext.future', { version: 2 });
    p.registerExtension(notes);
    p.registerExtension(stuck);
    p.registerExtension(future);
    const outcome = restored(await p.restore(text));
    expect(notes.got).toEqual([
      { items: [{ text: 'a' }, { text: 'b' }, { text: 'mutated copy' }] },
    ]);
    expect(outcome.warnings).toContain(
      'extension "ext.notes" state was migrated from version 1 to 2',
    );
    expect(outcome.failures.map((f) => [f.id, f.error.code, f.error.path])).toEqual([
      ['ext.future', 'EXTENSION_FAILED', 'extensions.ext.future.version'],
      ['ext.stuck', 'EXTENSION_FAILED', 'extensions.ext.stuck.version'],
    ]);
    expect(stuck.got).toEqual([]);
    // The layout is restored; what could not be migrated is kept as it was for later snapshots.
    expect(ws.getState().nodes.size).toBe(2);
    // The extension that took back its state is captured as it is now; the two that could not
    // take theirs back are held, their state from the snapshot kept, never captured over.
    const again = await p.capture();
    expect(again.document.extensions['ext.notes']).toEqual({
      version: 2,
      data: { from: 'ext.notes' },
    });
    expect(again.document.extensions['ext.stuck']).toEqual({ version: 1, data: { v: 1 } });
    expect(again.document.extensions['ext.future']).toEqual({ version: 5, data: { v: 5 } });
    expect(again.failures.map((f) => [f.id, f.error.details?.['reason']])).toEqual([
      ['ext.stuck', 'held'],
      ['ext.future', 'held'],
    ]);
  });

  it('reports an extension that fails to take back its state, and keeps the layout restored', async () => {
    const text = await savedWith((p) => {
      p.registerExtension(extension('ext.broken'));
      p.registerExtension(extension('ext.slow'));
    });
    const ws = workspace();
    const p = createPersistence({ workspace: ws.persistence(), hookTimeoutMs: 20 });
    p.registerExtension(
      extension('ext.broken', {
        restore: () => {
          throw new Error('cannot open');
        },
      }),
    );
    p.registerExtension(extension('ext.slow', { restore: () => new Promise(() => undefined) }));
    const outcome = restored(await p.restore(text));
    expect(outcome.failures.map((f) => [f.id, f.error.message])).toEqual([
      ['ext.broken', 'extension "ext.broken" failed to restore its state: cannot open'],
      ['ext.slow', 'extension "ext.slow" did not restore its state within 20 ms'],
    ]);
    expect(ws.getState().nodes.size).toBe(2);
    // Their state from the snapshot stays in later snapshots until a restore they take back.
    const again = await p.capture();
    expect(again.document.extensions['ext.broken']?.data).toEqual({ from: 'ext.broken' });
    expect(again.failures.map((f) => f.id)).toEqual(['ext.broken', 'ext.slow']);
  });
});

interface Placed {
  id: string;
  transform: { position: number[]; rotation: number[] };
}

describe('migrations (MIG-003, MIG-004)', () => {
  /** A host's earlier layout format: windows by name with a position, nothing else. */
  const legacy = {
    schema: 'host.legacy-layout/1',
    windows: [
      { name: 'Notes', x: -1, y: 0.2, z: -3 },
      { name: 'Board', x: 1, y: 0, z: -3 },
    ],
  };
  const converter: SchemaMigration = {
    from: 'host.legacy-layout/1',
    to: SNAPSHOT_SCHEMA_ID,
    migrate(document) {
      const windows = [
        ...(document['windows'] as { name: string; x: number; y: number; z: number }[]),
      ];
      // The step changes its own copy freely.
      (document as { windows: unknown[] }).windows.length = 0;
      return {
        document: {
          schema: SNAPSHOT_SCHEMA_ID,
          engine: 'host.converter/1',
          createdAt: 0,
          workspaceId: 'legacy',
          revision: 0,
          rootIds: windows.map((_, i) => `w${String(i)}`),
          nodes: windows.map((w, i) => ({
            id: `w${String(i)}`,
            kind: 'window',
            parentId: null,
            childIds: [],
            surfaceIds: [],
            transform: { position: [w.x, w.y, w.z], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
            bounds: [1.6, 0.9, 0.01],
            flags: {
              visible: true,
              selectable: true,
              draggable: true,
              resizable: true,
              rotatable: true,
              pointerEnabled: true,
              locked: false,
              presentationPriority: 0,
            },
            label: w.name,
            tags: [],
            metadata: {},
            status: 'active',
            createdAt: 0,
            updatedAt: 0,
          })),
          surfaces: [],
          cameras: [],
          viewports: [],
          orbitRootId: null,
          world: {
            width: 80,
            height: 40,
            least: { width: 80, height: 40 },
            middle: { across: 0, height: 0 },
          },
          selection: [],
          focusedId: null,
          policies: {},
          extensions: {},
        },
        warnings: ['window sizes were not recorded; they are the default 1.6 × 0.9'],
      };
    },
  };

  it('steps swf.workspace/1 to /2, standing each window and surface upright and saying which', () => {
    expect(SNAPSHOT_MIGRATIONS.map((m) => [m.from, m.to])).toEqual([
      ['swf.workspace/1', 'swf.workspace/2'],
      ['swf.workspace/2', 'swf.workspace/3'],
      ['swf.workspace/3', 'swf.workspace/4'],
      ['swf.workspace/4', 'swf.workspace/5'],
      ['swf.workspace/5', 'swf.workspace/6'],
    ]);
    const v1 = JSON.parse(fixtureOf(1, 'layout.json')) as {
      nodes: Placed[];
      surfaces: Placed[];
    };
    // A surface turned on its window, too.
    const viewer = v1.surfaces.find((surface) => surface.id === 'viewer-view');
    if (viewer === undefined) {
      throw new Error('no viewer-view in the fixture');
    }
    viewer.transform.rotation = [0, 0.6, 0, 0.8];
    const before = new Map(v1.nodes.map((n) => [n.id, n.transform]));
    const migrated = migrateDocument(v1);
    expect(migrated).toMatchObject({
      sourceVersion: 'swf.workspace/1',
      targetVersion: 'swf.workspace/6',
      steps: [
        {
          from: 'swf.workspace/1',
          to: 'swf.workspace/2',
          warnings: [
            'window "editor" was turned, which a card does not show: it stands upright now',
            'surface "viewer-view" was turned, which a card does not show: it stands upright now',
          ],
        },
        { from: 'swf.workspace/2', to: 'swf.workspace/3', warnings: [] },
        { from: 'swf.workspace/3', to: 'swf.workspace/4', warnings: [] },
        {
          from: 'swf.workspace/4',
          to: 'swf.workspace/5',
          warnings: ['viewport "map" showed the map mode, which is gone: it shows the room'],
        },
        { from: 'swf.workspace/5', to: 'swf.workspace/6', warnings: [] },
      ],
    });
    const after = new Map(migrated.document.nodes.map((n) => [n.id, n.transform]));
    expect(after.get('editor')?.rotation).toEqual([0, 0, 0, 1]);
    expect(
      migrated.document.surfaces.find((surface) => surface.id === 'viewer-view')?.transform
        .rotation,
    ).toEqual([0, 0, 0, 1]);
    // Where each stands is kept; a group keeps its rotation, turning its windows round the camera.
    expect(after.get('editor')?.position).toEqual(before.get('editor')?.position);
    expect(after.get('desk')).toEqual(before.get('desk'));
    // The document given is not changed.
    expect(viewer.transform.rotation).toEqual([0, 0.6, 0, 0.8]);
    expect(() => migrateDocument({ schema: 'swf.workspace/0' })).toThrow(/is not supported/);
  });

  it('steps swf.workspace/2 to /3, the torus: the world, the panorama by its angle across, every camera level', () => {
    const v2 = JSON.parse(fixtureOf(2, 'layout.json')) as {
      cameras: { id: string; position: number[]; rotation: number[] }[];
      viewports: { id: string; projection: { id: string; config: unknown } }[];
    };
    const [eye, overhead] = v2.cameras;
    const [main, map] = v2.viewports;
    if (eye === undefined || overhead === undefined || main === undefined || map === undefined) {
      throw new Error('the fixture lost its cameras or viewports');
    }
    // The room's panorama as /2 wrote it, and two cameras that look up and down.
    main.projection = { id: 'equirectangular/1', config: { horizontal: 170, vertical: 120 } };
    const heading = 0.6;
    eye.rotation = [
      ...quatMultiply(quatFromAxisAngle([0, 1, 0], -heading), quatFromAxisAngle([1, 0, 0], 0.5)),
    ];
    overhead.rotation = [...quatFromAxisAngle([1, 0, 0], -Math.PI / 2)];
    const before = JSON.stringify(v2);
    const migrated = migrateDocument(v2);
    expect(migrated.steps).toEqual([
      {
        from: 'swf.workspace/2',
        to: 'swf.workspace/3',
        warnings: [
          'camera "eye" looked 29° up, which the room no longer does: it looks level from its own height now, keeping its heading',
          'camera "overhead" looked 90° down, which the room no longer does: it looks level from its own height now, keeping its heading',
        ],
      },
      { from: 'swf.workspace/3', to: 'swf.workspace/4', warnings: [] },
      {
        from: 'swf.workspace/4',
        to: 'swf.workspace/5',
        warnings: ['viewport "map" showed the map mode, which is gone: it shows the room'],
      },
      { from: 'swf.workspace/5', to: 'swf.workspace/6', warnings: [] },
    ]);
    const document = migrated.document;
    expect(document.schema).toBe('swf.workspace/6');
    // The torus's world, 40 units high, then twice as wide.
    expect(document.world).toEqual({
      width: 80,
      height: 40,
      least: { width: 80, height: 40 },
      middle: { across: 0, height: 0 },
    });
    expect(document.viewports.find((v) => v.id === 'main')?.projection).toEqual({
      id: 'torus/1',
      config: { horizontal: 170 },
    });
    // Another projection is the host's: left as it was.
    expect(document.viewports.find((v) => v.id === 'map')?.projection).toEqual(map.projection);
    // Level, its heading and position kept.
    const level = document.cameras.find((c) => c.id === 'eye');
    expect(
      quatSameRotation(level?.rotation ?? [0, 0, 0, 1], quatFromAxisAngle([0, 1, 0], -heading)),
    ).toBe(true);
    expect(level?.position).toEqual(eye.position);
    // The document given is not changed.
    expect(JSON.stringify(v2)).toBe(before);
  });

  it('steps swf.workspace/3 to /4, the world twice as wide as it is high, every window and camera where it stood', () => {
    const v3 = JSON.parse(fixtureOf(3, 'layout.json')) as {
      world: { height: number };
      nodes: { id: string; transform: unknown }[];
      cameras: { id: string; position: number[]; rotation: number[] }[];
    };
    v3.world = { height: 12 };
    const before = JSON.stringify(v3);
    const migrated = migrateDocument(v3);
    expect(migrated.steps).toEqual([
      { from: 'swf.workspace/3', to: 'swf.workspace/4', warnings: [] },
      {
        from: 'swf.workspace/4',
        to: 'swf.workspace/5',
        warnings: ['viewport "map" showed the map mode, which is gone: it shows the room'],
      },
      { from: 'swf.workspace/5', to: 'swf.workspace/6', warnings: [] },
    ]);
    const document = migrated.document;
    expect(document.schema).toBe('swf.workspace/6');
    expect(document.world).toEqual({
      width: 24,
      height: 12,
      least: { width: 24, height: 12 },
      middle: { across: 0, height: 0 },
    });
    expect(document.nodes.map((n) => [n.id, n.transform])).toEqual(
      v3.nodes.map((n) => [n.id, n.transform]),
    );
    expect(document.cameras.map((c) => [c.id, c.position, c.rotation])).toEqual(
      v3.cameras.map((c) => [c.id, c.position, c.rotation]),
    );
    // The document given is not changed.
    expect(JSON.stringify(v3)).toBe(before);
  });

  it('steps swf.workspace/4 to /5, one view: each viewport shows no window maximized, one that showed another mode named', () => {
    const v4 = JSON.parse(fixtureOf(4, 'layout.json')) as {
      viewports: { id: string; mode: string }[];
      cameras: unknown[];
      nodes: unknown[];
    };
    const [main] = v4.viewports;
    if (main === undefined) {
      throw new Error('the fixture lost its viewports');
    }
    main.mode = 'focus';
    const before = JSON.stringify(v4);
    const migrated = migrateDocument(v4);
    expect(migrated.steps).toEqual([
      {
        from: 'swf.workspace/4',
        to: 'swf.workspace/5',
        warnings: [
          'viewport "main" showed the focus mode, which is gone: it shows the room',
          'viewport "map" showed the map mode, which is gone: it shows the room',
        ],
      },
      { from: 'swf.workspace/5', to: 'swf.workspace/6', warnings: [] },
    ]);
    const document = migrated.document;
    expect(document.schema).toBe('swf.workspace/6');
    for (const viewport of document.viewports) {
      expect(viewport.maximized, viewport.id).toBeNull();
      expect(viewport, viewport.id).not.toHaveProperty('mode');
    }
    // Nothing else moves: the cameras and every window stay where they stood.
    expect(document.cameras).toEqual(v4.cameras);
    expect(document.nodes).toEqual(v4.nodes);
    // The document given is not changed.
    expect(JSON.stringify(v4)).toBe(before);
    v4.viewports.forEach((viewport) => {
      Reflect.deleteProperty(viewport, 'mode');
    });
    expect(() => migrateDocument(v4)).toThrow(
      /viewports\[0\]\.mode must be the view mode it showed/,
    );
  });

  it('steps swf.workspace/5 to /6, a world that follows its windows: no smaller than it was, its middle straight ahead', () => {
    const v5 = JSON.parse(fixtureOf(5, 'layout.json')) as Record<string, unknown>;
    v5['world'] = { width: 200, height: 64 };
    const migrated = migrateDocument(v5);
    expect(migrated.steps).toEqual([
      { from: 'swf.workspace/5', to: 'swf.workspace/6', warnings: [] },
    ]);
    expect(migrated.document.world).toEqual({
      width: 200,
      height: 64,
      least: { width: 200, height: 64 },
      middle: { across: 0, height: 0 },
    });
    expect(migrated.document.nodes).toEqual(v5['nodes']);
    expect(migrated.document.cameras).toEqual(v5['cameras']);
  });

  it('keeps a window’s height in the world and the world’s size through a save and a restore', async () => {
    const source = layout();
    commit(source, [
      { type: 'world.set', width: 30, height: 12 },
      {
        type: 'node.patch',
        id: 'a',
        transform: {
          position: [-1, 5.75, -3],
          rotation: quatFromAxisAngle([0, 1, 0], 0.4),
          scale: [1, 1, 1],
        },
      },
      { type: 'camera.patch', id: 'cam', position: [0, -5.5, 0] },
    ]);
    const target = workspace();
    restored(await persistenceOf(target).restore(await snapshotText(source)));
    const state = target.getState();
    expect(state.world).toEqual({
      width: 30,
      height: 12,
      least: { width: 30, height: 12 },
      middle: { across: 0, height: 0 },
    });
    expect(state.nodes.get('a')?.transform.position).toEqual([-1, 5.75, -3]);
    expect(state.cameras.get('cam')?.position).toEqual([0, -5.5, 0]);
  });

  it('refuses a snapshot whose world has no width or height, naming it', async () => {
    const document = JSON.parse(await snapshotText()) as Record<string, unknown>;
    const sized = {
      width: 80,
      height: 40,
      least: { width: 80, height: 40 },
      middle: { across: 0, height: 0 },
    };
    for (const world of [
      undefined,
      {},
      { height: 40 },
      { width: 80 },
      { width: 80, height: 0 },
      { width: 0, height: 40 },
      { width: 80, height: -3 },
      { width: -1, height: 40 },
      { width: 80, height: 'tall' },
      { width: 'wide', height: 40 },
      { ...sized, least: { width: 81, height: 40 } },
      { ...sized, least: undefined },
      { ...sized, middle: { across: 'left', height: 0 } },
      { ...sized, middle: undefined },
    ]) {
      const error = rejectedWith(await persistenceOf(workspace()).restore({ ...document, world }));
      expect(error.code).toBe('SNAPSHOT_INVALID');
      expect(error.path ?? '').toMatch(/^world/);
    }
  });

  it('runs a step on a copy of its own, recording source, target and warnings', async () => {
    const frozen = JSON.parse(JSON.stringify(legacy)) as typeof legacy;
    Object.freeze(frozen.windows);
    const migrated = migrateDocument(frozen, { migrations: [converter] });
    expect(frozen.windows).toHaveLength(2);
    expect(migrated).toMatchObject({
      sourceVersion: 'host.legacy-layout/1',
      targetVersion: SNAPSHOT_SCHEMA_ID,
      steps: [
        {
          from: 'host.legacy-layout/1',
          to: SNAPSHOT_SCHEMA_ID,
          warnings: [expect.stringMatching(/window sizes/)],
        },
      ],
    });
    expect(migrated.document.nodes.map((n) => n.label)).toEqual(['Notes', 'Board']);
    // Restoring through it.
    const ws = workspace();
    const p = persistenceOf(ws, { migrations: [converter] });
    const outcome = restored(await p.restore(JSON.stringify(legacy)));
    expect(outcome).toMatchObject({
      sourceVersion: 'host.legacy-layout/1',
      warnings: [expect.stringMatching(/window sizes/)],
    });
    expect([...ws.getState().nodes.values()].map((n) => n.label)).toEqual(['Notes', 'Board']);
  });

  it('fails without changing anything when a step throws, writes another format or a bad result', async () => {
    const ws = layout();
    const before = ws.getState();
    const cases: [SchemaMigration['migrate'], Record<string, unknown>][] = [
      [
        () => {
          throw new Error('unreadable');
        },
        {
          code: 'MIGRATION_FAILED',
          details: { sourceVersion: 'host.legacy-layout/1', from: 'host.legacy-layout/1' },
        },
      ],
      [
        () => ({ document: { schema: 'swf.workspace/7' } }),
        { code: 'MIGRATION_FAILED', path: 'schema' },
      ],
      [
        () => ({ document: { schema: SNAPSHOT_SCHEMA_ID } }),
        { code: 'SNAPSHOT_INVALID', details: { sourceVersion: 'host.legacy-layout/1' } },
      ],
    ];
    for (const [migrate, expected] of cases) {
      const p = persistenceOf(ws, { migrations: [{ ...converter, migrate }] });
      expect(rejectedWith(await p.restore(legacy))).toMatchObject(expected);
    }
    // A chain that leads back to where it started is not followed forever.
    const loop: SchemaMigration[] = [
      { from: 'a/1', to: 'b/1', migrate: (d) => ({ document: { ...d, schema: 'b/1' } }) },
      { from: 'b/1', to: 'a/1', migrate: (d) => ({ document: { ...d, schema: 'a/1' } }) },
    ];
    expect(() => migrateDocument({ schema: 'a/1' }, { migrations: loop })).toThrow(
      /is not supported/,
    );
    expect(ws.getState()).toBe(before);
  });

  /** A workspace restored from `text`, and the snapshot it writes back. */
  const roundTrip = async (text: string) => {
    const createdAt = (JSON.parse(text) as { createdAt: number }).createdAt;
    const ws = createWorkspace({
      id: 'restored',
      projectionKinds: [PANORAMA, { id: 'fixture.pano/1', configIssue: () => null }],
    });
    const p = createPersistence({ workspace: ws.persistence(), now: () => createdAt });
    const outcome = restored(await p.restore(text));
    return { outcome, again: p.export((await p.capture()).document) };
  };
  const withoutId = (text: string) => text.replace(/"workspaceId":"[^"]*"/, '');

  it('reads every swf.workspace/6 fixture and writes it back byte for byte', async () => {
    const names = Object.keys(fixtures[6]).map((path) => path.split('/').at(-1));
    expect(names).toEqual(['empty.json', 'extensions.json', 'layout.json']);
    for (const name of names) {
      const fixture = fixtureOf(6, name ?? '');
      const { outcome, again } = await roundTrip(fixture);
      expect(outcome.failures, name).toEqual([]);
      expect(withoutId(again), name).toBe(withoutId(fixture));
    }
  });

  it('restores every older fixture as its swf.workspace/6 fixture', async () => {
    for (const version of [1, 2, 3, 4, 5] as const) {
      const names = Object.keys(fixtures[version]).map((path) => path.split('/').at(-1));
      expect(names).toEqual(['empty.json', 'extensions.json', 'layout.json']);
      for (const name of names) {
        const { outcome, again } = await roundTrip(fixtureOf(version, name ?? ''));
        expect(outcome.sourceVersion, name).toBe(`swf.workspace/${String(version)}`);
        expect(withoutId(again), name).toBe(withoutId(fixtureOf(6, name ?? '')));
      }
    }
  });
});
