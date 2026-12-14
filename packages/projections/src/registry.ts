import type { ProjectionKind, SwfErrorCode } from '@swf/core';
import { makeError, SwfFailure, VERSIONED_ID } from '@swf/core';
import { IDENTITY_MAT4 } from '@swf/math';
import type { ViewGeometry, ViewProjector } from '@swf/presentation';
import { projectionProfileIssue } from '@swf/presentation';
import type { Projection, ProjectionDomain, ProjectionModule } from './contract.js';
import { PROJECTION_API_VERSION } from './contract.js';
import { projectorOf } from './projector.js';

const PROJECTION_METHODS = [
  'describeDomain',
  'periods',
  'projectOffset',
  'placeOffset',
  'unprojectPoint',
  'interactionPlace',
] as const;

/**
 * Where a registered projection goes: the scene's projection kinds and the host's projectors.
 * The registry holds both only to register and withdraw; it never uses them otherwise.
 */
export interface ProjectionTargets {
  /** The scene side: a workspace, or its mutator. */
  readonly kinds: {
    /**
     * Lets the scene accept viewports using `kind`; throws when it refuses it. The returned
     * function withdraws it again.
     */
    registerProjectionKind(kind: ProjectionKind): () => void;
  };
  /** The presentation side: a presentation registry, or its registrar. */
  readonly projectors: {
    /**
     * Makes `projector` available for viewports using its profile's ID; throws when it refuses
     * it. The returned function withdraws it again.
     */
    registerProjector(projector: ViewProjector): () => void;
  };
}

/** The projection modules a host offers its viewports. */
export interface ProjectionRegistry {
  /** The registered module with this versioned ID, or undefined. */
  get(id: string): ProjectionModule | undefined;
  /** The registered modules' IDs, sorted; a new array on each call. */
  ids(): string[];
  /**
   * Validates a module and makes it available: the scene then accepts viewports using it, and the
   * host can project them. Returns a function that withdraws it from both. Throws
   * {@link SwfFailure}: `INVALID_INPUT` for a malformed module or a taken ID,
   * `UNSUPPORTED_CAPABILITY` for another contract version, a domain or profile that is invalid
   * or contradicts itself, or a projection that fails its probes. A target that refuses the
   * module throws its own error, and whatever was registered before it is withdrawn. The
   * returned function is safe to call twice; viewports already using the projection keep their
   * settings, and new ones cannot choose it.
   */
  register(module: ProjectionModule): () => void;
}

/**
 * A registry of projection modules that registers each one with both `targets`, the scene's
 * projection kinds and the host's projectors, and withdraws it from both. It starts empty, and
 * holds the modules it is given as they are (not copied).
 *
 * @example
 * ```ts
 * const projections = createProjectionRegistry({ kinds: workspace, projectors: registry });
 * const withdraw = projections.register(torus);
 * ```
 */
export function createProjectionRegistry(targets: ProjectionTargets): ProjectionRegistry {
  return new Registry(targets);
}

class Registry implements ProjectionRegistry {
  readonly #targets: ProjectionTargets;
  readonly #modules = new Map<string, ProjectionModule>();

  constructor(targets: ProjectionTargets) {
    this.#targets = targets;
  }

  get(id: string): ProjectionModule | undefined {
    return this.#modules.get(id);
  }

  ids(): string[] {
    return [...this.#modules.keys()].sort();
  }

  register(module: ProjectionModule): () => void {
    validateProjectionModule(module);
    if (this.#modules.has(module.id)) {
      fail('INVALID_INPUT', `projection "${module.id}" is already registered`);
    }
    const removeKind = this.#targets.kinds.registerProjectionKind(module);
    let removeProjector: () => void;
    try {
      removeProjector = this.#targets.projectors.registerProjector(projectorOf(module));
    } catch (error) {
      removeKind();
      throw error;
    }
    this.#modules.set(module.id, module);
    let removed = false;
    return () => {
      if (!removed) {
        removed = true;
        this.#modules.delete(module.id);
        removeProjector();
        removeKind();
      }
    };
  }
}

function fail(code: SwfErrorCode, message: string): never {
  throw new SwfFailure(makeError(code, message));
}

/**
 * Checks that a projection module is complete and behaves as it declares: its shape and contract
 * version, its profile, a projection created from its default configuration, that projection's
 * domain, and a round trip through the centre of a probe view, a card for it placed there too. Throws {@link SwfFailure} naming
 * the first problem.
 */
export function validateProjectionModule(module: ProjectionModule): void {
  const raw: unknown = module;
  if (typeof raw !== 'object' || raw === null) {
    fail('INVALID_INPUT', 'projection module must be an object');
  }
  if (typeof module.id !== 'string' || !VERSIONED_ID.test(module.id)) {
    fail(
      'INVALID_INPUT',
      `projection module ID must look like "name/1" (got ${JSON.stringify((raw as { id?: unknown }).id)})`,
    );
  }
  const what = `projection "${module.id}"`;
  for (const method of ['configIssue', 'create'] as const) {
    if (typeof module[method] !== 'function') {
      fail('INVALID_INPUT', `${what} must implement ${method}()`);
    }
  }
  if (module.apiVersion !== PROJECTION_API_VERSION) {
    fail(
      'UNSUPPORTED_CAPABILITY',
      `${what} implements contract version ${String(module.apiVersion)}, not ${String(PROJECTION_API_VERSION)}`,
    );
  }
  const profileIssue = projectionProfileIssue(module.profile);
  if (profileIssue !== null) {
    fail('UNSUPPORTED_CAPABILITY', `${what}: ${profileIssue}`);
  }
  if (module.profile.id !== module.id) {
    fail('UNSUPPORTED_CAPABILITY', `${what} has profile ID "${module.profile.id}"`);
  }
  const probe = (step: string, run: () => void) => {
    try {
      run();
    } catch (error) {
      if (error instanceof SwfFailure) {
        throw error;
      }
      fail(
        'UNSUPPORTED_CAPABILITY',
        `${what} failed to ${step}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };
  let projection: Projection | undefined;
  probe('accept its default configuration', () => {
    const issue = module.configIssue(module.defaultConfig);
    if (issue !== null) {
      throw new Error(issue);
    }
    projection = module.create(module.defaultConfig);
  });
  if (projection === undefined || typeof projection !== 'object') {
    return fail('UNSUPPORTED_CAPABILITY', `${what} created no projection`);
  }
  const created = projection;
  for (const method of PROJECTION_METHODS) {
    if (typeof created[method] !== 'function') {
      fail('UNSUPPORTED_CAPABILITY', `${what} creates projections without ${method}()`);
    }
  }
  if (created.id !== module.id) {
    fail('UNSUPPORTED_CAPABILITY', `${what} creates projections with ID "${created.id}"`);
  }
  probe('describe its domain', () => {
    const issue = domainIssue(created.describeDomain(), module);
    if (issue !== null) {
      throw new Error(issue);
    }
  });
  probe('map the centre of a probe view and back', () => {
    const view: ViewGeometry = {
      viewportId: 'probe',
      width: 400,
      height: 200,
      devicePixelRatio: 1,
      camera: IDENTITY_MAT4,
      near: 0.05,
      far: null,
      projectionId: module.id,
      projectionConfig: module.defaultConfig,
      worldHeight: 40,
    };
    const place = created.unprojectPoint(200, 100, view);
    if (place.kind !== 'place') {
      throw new Error(`the centre is ${place.kind}: ${place.reason}`);
    }
    // The place a unit out along the floor, at the point's heading and rise.
    const offset = [Math.sin(place.longitude), place.rise, -Math.cos(place.longitude)] as const;
    const images = created.projectOffset(offset, view).images;
    const tolerance = 1e-6 * view.width + created.describeDomain().maxInverseError * view.width;
    if (!images.some(([x, y]) => Math.hypot(x - 200, y - 100) <= tolerance)) {
      throw new Error(
        `the centre's place projects to ${JSON.stringify(images)}, not back to (200, 100)`,
      );
    }
    const placed = created.placeOffset(offset, view);
    if (Math.hypot(placed[0] - 200, placed[1] - 100) > tolerance) {
      throw new Error(
        `the centre's place places a card for it at ${JSON.stringify(placed)}, not at (200, 100)`,
      );
    }
    const periods = created.periods(view);
    if (!(periods.across >= view.width - 1e-9 && Number.isFinite(periods.across))) {
      throw new Error(`a turn spans ${String(periods.across)} pixels, less than the view's width`);
    }
    if (!(periods.down > 0 && Number.isFinite(periods.down))) {
      throw new Error(`the world's height spans ${String(periods.down)} pixels`);
    }
  });
}

function domainIssue(domain: ProjectionDomain, module: ProjectionModule): string | null {
  const raw: unknown = domain;
  if (typeof raw !== 'object' || raw === null) {
    return 'domain must be an object';
  }
  const angle = (value: number, max: number) =>
    typeof value === 'number' && value > 0 && value <= max + 1e-12;
  if (!angle(domain.horizontalCoverage, 2 * Math.PI)) {
    return 'horizontalCoverage must be in (0, 2π]';
  }
  if (!angle(domain.verticalShare, 1)) {
    return 'verticalShare must be in (0, 1]';
  }
  for (const key of [
    'seamWrapping',
    'fullCircle',
    'orientationDependent',
    'nonInjective',
  ] as const) {
    if (typeof domain[key] !== 'boolean') {
      return `${key} must be a boolean`;
    }
  }
  if (domain.fullCircle !== domain.horizontalCoverage >= 2 * Math.PI - 1e-12) {
    return 'fullCircle must hold exactly when horizontalCoverage is 2π';
  }
  if (domain.seamWrapping && !module.profile.seamWrapping) {
    return 'the domain wraps at a seam but the profile says it does not';
  }
  if (!domain.nonInjective) {
    return "the room repeats a world's height up and down, which makes the mapping non-injective, but nonInjective is false";
  }
  // Modules may be plain JavaScript, so the declared kind is checked, not assumed.
  const inverse: unknown = domain.inverse;
  if (inverse !== 'exact' && inverse !== 'approximate') {
    return 'inverse must be "exact" or "approximate"';
  }
  if (!(domain.maxInverseError >= 0 && Number.isFinite(domain.maxInverseError))) {
    return 'maxInverseError must be a non-negative finite number';
  }
  if ((domain.inverse === 'exact') !== (domain.maxInverseError === 0)) {
    return 'maxInverseError must be 0 exactly when the inverse is exact';
  }
  if ((domain.inverse === 'exact') !== module.profile.exactInverse) {
    return `the inverse is ${domain.inverse} but the profile says exactInverse is ${String(module.profile.exactInverse)}`;
  }
  return null;
}
