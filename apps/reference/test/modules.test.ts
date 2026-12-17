import { describe, expect, it } from 'vitest';
import { FEATURE_IDS } from '@swf/navigation';
import { plannedByKey, planPreset } from '../src/presets.js';
import { policyWorld } from './policy-world.js';

/** Every node's place and every surface's binding: what turning a module off must not change. */
const layoutOf = (world: ReturnType<typeof policyWorld>) =>
  JSON.stringify(world.ws.serialize().nodes) + JSON.stringify(world.ws.serialize().surfaces);

describe('the seven modules, each on its own (FR-130, UX-010, AC-015, §33.2 scenario 5)', () => {
  it('leaves the focus for the room as it was when focus is turned off', () => {
    const world = policyWorld('sparse');
    const room = () =>
      JSON.stringify([world.ws.getState().cameras.get('camera'), world.ws.serialize().nodes]);
    const before = room();
    expect(world.view.focus('window-02').status).toBe('committed');
    expect(world.view.inFocus()).toBe('window-02');
    world.policies.configure({ enabled: { focus: false } });
    expect(world.view.inFocus()).toBeNull();
    expect(room()).toBe(before);
  });

  it('turns any one module off and on without touching the layout or the others', () => {
    const world = policyWorld('dense');
    const layout = layoutOf(world);
    for (const id of FEATURE_IDS) {
      world.policies.configure({ enabled: { [id]: false } });
      const enabled = world.policies.status().features.enabled;
      expect(FEATURE_IDS.filter((other) => !enabled[other])).toEqual([id]);
      expect(layoutOf(world), id).toBe(layout);
      world.policies.configure({ enabled: { [id]: true } });
    }
    expect(layoutOf(world)).toBe(layout);
  });

  it('keeps no state shared between two applications: each has its own modules', () => {
    const a = policyWorld('sparse');
    const b = policyWorld('sparse');
    a.policies.configure({ enabled: { focus: false, snap: false }, snap: { reach: 20 } });
    expect(b.policies.status().features.enabled.focus).toBe(true);
    expect(b.policies.status().features.snap.reach).toBe(10);
    expect(b.view.focus('window-02').status).toBe('committed');
    expect(b.view.inFocus()).toBe('window-02');
    expect(a.view.inFocus()).toBeNull();
  });
});

describe('the demo host’s content, found by key', () => {
  it('finds the window any preset plans from its key alone, and nothing for another key', () => {
    for (const planned of [...planPreset('sparse', 42), ...planPreset('composed', 1)]) {
      expect(plannedByKey(planned.bindingKey)).toEqual(planned);
    }
    for (const key of ['sparse/note/1/99', 'nope/note/1/01', 'sparse/tile/x/01', 'test/a', '']) {
      expect(plannedByKey(key)).toBeNull();
    }
  });
});
