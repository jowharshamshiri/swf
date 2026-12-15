/**
 * Projections for the Spatial Workspace Framework: the contract a projection implements (forward
 * and inverse mapping of places in the room, interaction places), its registration and validation,
 * the torus panorama, the projector that places every window as a card at the image of its centre,
 * and helpers that derive a camera's look.
 */
export type {
  Continuity,
  PlaceResult,
  ProjectedOffset,
  Projection,
  ProjectionDomain,
  ProjectionModule,
  ProjectionPeriods,
} from './contract.js';
export { PROJECTION_API_VERSION } from './contract.js';
export type { TorusConfig } from './torus.js';
export { DEFAULT_TORUS_CONFIG, torus, torusAt, torusUnit } from './torus.js';
export type { GeometryOf } from './projector.js';
export { projectionFor, projectorOf } from './projector.js';
export type { ProjectionRegistry, ProjectionTargets } from './registry.js';
export { createProjectionRegistry, validateProjectionModule } from './registry.js';
export { cameraRotation, headingOf } from './view.js';
