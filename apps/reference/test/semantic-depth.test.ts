import { equirectangular, projectorOf } from '@swf/projections';
import type { CardReading, RepresentationPolicy } from '@swf/presentation';
import { DEFAULT_READING, representationFor, viewGeometryOf } from '@swf/presentation';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FEATURES,
  FOCUS_ID,
  PANORAMA,
  distanceFrom,
  panoramaAt,
  focusCards,
  representationAt,
  semanticDepth,
} from '@swf/navigation';
import { planPreset } from '../src/presets.js';
import { FOCUS, note, policyWorld, VIEWPORT } from './policy-world.js';

const BANDS = { full: 4, compact: 5.5 };

describe('semantic depth (FR-122, ARCH-025)', () => {
  it('maps distance bands to full, compact and label-only representations', () => {
    const at = (distance: number) => representationAt(distance, 360, BANDS, DEFAULT_READING);
    expect(at(0)).toBe('full');
    expect(at(3.99)).toBe('full');
    // A band's end belongs to the next band.
    expect(at(4)).toBe('compact');
    expect(at(5.49)).toBe('compact');
    expect(at(5.5)).toBe('label');
    expect(at(500)).toBe('label');
    expect(() => at(-1)).toThrow(/finite and zero or more/);
    expect(() => at(Number.NaN)).toThrow(/finite and zero or more/);
  });

  it('reads the bands by how far a window looks: its distance along the floor zoomed by the field of view', () => {
    const reading: CardReading = { distance: null, fieldOfView: 85 };
    // 5 out is compact at the reading field of view; zoomed in to half the angle it looks 2.5 out,
    // and shows in full; zoomed out to twice the angle it looks 10 out, its label alone.
    expect(representationAt(5, 85, BANDS, reading)).toBe('compact');
    expect(representationAt(5, 42.5, BANDS, reading)).toBe('full');
    expect(representationAt(5, 170, BANDS, reading)).toBe('label');
    // 3 out is full at 85°, and goes compact and then a label as the view widens.
    expect(representationAt(3, 85, BANDS, reading)).toBe('full');
    expect(representationAt(3, 120, BANDS, reading)).toBe('compact');
    expect(representationAt(3, 160, BANDS, reading)).toBe('label');
  });

  it('brings a far window back to full by zooming in on it, and reduces a near one by zooming out', () => {
    const w = policyWorld([
      note('near', { heading: 0, reach: 3 }),
      note('far', { heading: 20, reach: 9 }),
    ]);
    const policy = semanticDepth({
      bands: BANDS,
      focusModeId: FOCUS_ID,
      focus: FOCUS,
      reading: DEFAULT_READING,
    });
    const shown = (nodeId: string) => {
      const scene = w.ws.getState();
      return representationFor(policy, {
        scene,
        view: viewGeometryOf(scene, VIEWPORT),
        surfaceId: `${nodeId}-surface`,
        nodeId,
      });
    };
    // At the whole circle, the reading field of view here: by distance along the floor.
    expect([shown('near'), shown('far')]).toEqual(['full', 'label']);
    // Zoomed in to 120°, the far window looks 3 out: in full again.
    expect(w.modes.fieldOfView(120).status).toBe('committed');
    expect([shown('near'), shown('far')]).toEqual(['full', 'full']);
    // A host reading at 85° zoomed out to the whole circle: the near window looks 12.7 out.
    const wide = semanticDepth({
      bands: BANDS,
      focusModeId: FOCUS_ID,
      focus: FOCUS,
      reading: { distance: null, fieldOfView: 85 },
    });
    expect(w.modes.fieldOfView(360).status).toBe('committed');
    const scene = w.ws.getState();
    expect(
      representationFor(wide, {
        scene,
        view: viewGeometryOf(scene, VIEWPORT),
        surfaceId: 'near-surface',
        nodeId: 'near',
      }),
    ).toBe('label');
  });

  it('represents each window of a scene by its distance from the camera along the floor, reading only the scene', () => {
    const w = policyWorld('dense');
    const state = w.ws.getState();
    const view = viewGeometryOf(state, VIEWPORT);
    const policy = semanticDepth({
      bands: DEFAULT_FEATURES.depth,
      focusModeId: FOCUS_ID,
      focus: FOCUS,
      reading: DEFAULT_READING,
    });
    const counts = { full: 0, compact: 0, label: 0 };
    for (const planned of planPreset('dense', 1)) {
      const chosen = representationFor(policy, {
        scene: state,
        view,
        surfaceId: `${planned.id}-surface`,
        nodeId: planned.id,
      });
      // The planned reach is the window's distance from the camera along the floor, and its band
      // decides, whatever its height.
      const distance = distanceFrom(state, planned.id, view);
      expect(distance).toBeCloseTo(planned.reach, 9);
      expect(chosen).toBe(representationAt(distance, 360, DEFAULT_FEATURES.depth, DEFAULT_READING));
      counts[chosen] += 1;
    }
    // The dense scene spans every band.
    expect(counts.full).toBeGreaterThan(0);
    expect(counts.compact).toBeGreaterThan(0);
    expect(counts.label).toBeGreaterThan(0);
    // Representing changed nothing in the scene.
    expect(w.ws.getState()).toBe(state);
  });

  it('follows a window as it moves nearer, and turns with the workspace without changing band', () => {
    const w = policyWorld('dense');
    const policy = semanticDepth({
      bands: BANDS,
      focusModeId: FOCUS_ID,
      focus: FOCUS,
      reading: DEFAULT_READING,
    });
    const represent = (nodeId: string) => {
      const scene = w.ws.getState();
      return representationFor(policy, {
        scene,
        view: viewGeometryOf(scene, VIEWPORT),
        surfaceId: `${nodeId}-surface`,
        nodeId,
      });
    };
    const far = planPreset('dense', 1).find((p) => p.reach >= 5.5);
    if (far === undefined) {
      throw new Error('the dense scene has no far window');
    }
    expect(represent(far.id)).toBe('label');
    // Turned round the camera with the workspace: as far as before.
    w.policies.turnWorkspace(90);
    expect(represent(far.id)).toBe('label');
    // Brought nearer along the floor, and raised high: 3 out, so shown in full, though 4.2 away.
    const node = w.ws.getState().nodes.get(far.id);
    const [x, , z] = node?.transform.position ?? [0, 0, 0];
    const k = 3 / Math.hypot(x, z);
    w.ws.transaction(
      [
        {
          type: 'node.patch',
          id: far.id,
          transform: {
            ...(node?.transform ?? { rotation: [0, 0, 0, 1], scale: [1, 1, 1] }),
            position: [x * k, 3, z * k],
          },
        },
      ],
      { source: 'user' },
    );
    expect(represent(far.id)).toBe('full');
  });

  it('shows the window focus presents in full, whatever its distance', () => {
    const w = policyWorld('dense');
    const policy = semanticDepth({
      bands: BANDS,
      focusModeId: FOCUS_ID,
      focus: FOCUS,
      reading: DEFAULT_READING,
    });
    const far = planPreset('dense', 1).find((p) => p.reach >= 5.5);
    if (far === undefined) {
      throw new Error('the dense scene has no far window');
    }
    w.ws.transaction([
      { type: 'focus.set', id: far.id },
      { type: 'viewport.patch', id: VIEWPORT, mode: FOCUS_ID },
    ]);
    const scene = w.ws.getState();
    const view = viewGeometryOf(scene, VIEWPORT);
    const context = { scene, view, surfaceId: `${far.id}-surface`, nodeId: far.id };
    expect(representationFor(policy, context)).toBe('full');
    // Focused but in the panorama, it is represented by its distance like any other.
    w.ws.transaction([{ type: 'viewport.patch', id: VIEWPORT, mode: 'panorama' }]);
    const panorama = w.ws.getState();
    expect(
      representationFor(policy, {
        ...context,
        scene: panorama,
        view: viewGeometryOf(panorama, VIEWPORT),
      }),
    ).toBe('label');
  });

  it("draws a window in full at a host's reading distance R at R / r times the zoom, its drawn size following it continuously across the room at any field of view, with semantic depth on or off, and the window focus shows as without it", () => {
    const R = 3.8;
    const READING = 85;
    const w = policyWorld([
      note('moving', { heading: 0, reach: 2 }),
      note('other', { heading: 90, reach: 5 }),
    ]);
    const policies: readonly (readonly [string, (r: CardReading) => RepresentationPolicy])[] = [
      // Semantic depth's full band reaching past the room, so every place shows the window in full.
      [
        'semantic depth',
        (reading) =>
          semanticDepth({
            bands: { full: 60, compact: 90 },
            focusModeId: FOCUS_ID,
            focus: FOCUS,
            reading,
          }),
      ],
      [
        'every window in full',
        (reading) => focusCards({ focusModeId: FOCUS_ID, focus: FOCUS, reading }),
      ],
    ];
    const moveTo = (r: number) => {
      const node = w.ws.getState().nodes.get('moving');
      if (node === undefined) {
        throw new Error('no moving window');
      }
      const moved = w.ws.dispatch({
        type: 'node.patch',
        id: 'moving',
        transform: { ...node.transform, position: [0, 0, -r] },
      });
      expect(moved.status).toBe('committed');
    };
    const drawnScale = (drawn: RepresentationPolicy, id: string) => {
      const state = w.ws.getState();
      const card = projectorOf(equirectangular)
        .project(state, viewGeometryOf(state, VIEWPORT), (s) => w.ws.surfaceGeometry(s), drawn)
        .find((f) => f.nativeOwner && state.surfaces.get(f.surfaceId)?.ownerNodeId === id)?.card;
      if (card === undefined) {
        throw new Error(`window "${id}" has no card`);
      }
      // A 1-unit note's card across, over the 80 pixels it is at its own size.
      return card[2] / 80;
    };
    for (const horizontal of [24, 85, 150, 360]) {
      const zoom = READING / horizontal;
      const fov = w.ws.dispatch({
        type: 'viewport.patch',
        id: VIEWPORT,
        projection: panoramaAt(horizontal, READING),
      });
      expect(fov.status).toBe('committed');
      for (const [name, policy] of policies) {
        const reading = policy({ distance: R, fieldOfView: READING });
        moveTo(R);
        expect(drawnScale(reading, 'moving'), `${name} at ${horizontal}°`).toBeCloseTo(zoom, 9);
        // From the room's nearest place to its farthest, in steps of a hundredth of a unit: each
        // farther place draws the window smaller, never by more than the slope allows.
        let previous = Infinity;
        for (let i = 0; i <= 1150; i += 1) {
          const r = 2 + i / 100;
          moveTo(r);
          const scale = drawnScale(reading, 'moving');
          expect(scale, `${name} at ${horizontal}°, ${r.toFixed(2)} out`).toBeCloseTo(
            (R / r) * zoom,
            9,
          );
          if (previous !== Infinity) {
            expect(scale).toBeLessThan(previous);
            expect(previous - scale).toBeLessThanOrEqual((R / 4) * zoom * 0.01 + 1e-9);
          }
          previous = scale;
        }
        // Focus frames its window as it does without one.
        moveTo(9);
        w.ws.transaction([
          { type: 'focus.set', id: 'moving' },
          { type: 'viewport.patch', id: VIEWPORT, mode: FOCUS_ID },
        ]);
        expect(drawnScale(reading, 'moving')).toBe(
          drawnScale(policy({ distance: null, fieldOfView: READING }), 'moving'),
        );
        w.ws.transaction([{ type: 'viewport.patch', id: VIEWPORT, mode: PANORAMA.id }]);
      }
    }
  });
});
