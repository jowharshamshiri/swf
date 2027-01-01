/**
 * Navigation and spatial interaction for the Spatial Workspace Framework: a host's own content
 * presented in one viewport, the panorama round the camera, any one window of it in focus over the
 * whole view, the seven capabilities and the experiments that isolate each, search, and
 * the window operations every navigation control runs, each a named command. A host starts it in
 * its element with {@link createNavigation} and its own surface adapters; navigation never looks
 * into the content, which stays the host's.
 */
export type {
  CommandResult,
  NavigationCommandId,
  NavigationCommandSpecs,
  NavigationCommands,
} from './commands.js';
export {
  NAVIGATION_COMMAND_IDS,
  committed,
  createNavigationCommands,
  refusalOf,
  rejected,
} from './commands.js';
export type { CompositionPlan, GroupTarget, NewWindow, SurfaceLayout } from './composition.js';
export {
  CompositionRefusal,
  WINDOW_FRAME,
  detachSurface,
  freeId,
  layoutSurfaces,
  mergeWindow,
  moveSurface,
  partOf,
  recombineParts,
  regroupWindow,
  splitWindow,
} from './composition.js';
export {
  GroupingRefusal,
  arrangeLeadsOf,
  groupCommands,
  groupTreeOf,
  movesWith,
  selectedGroupsOf,
  selectionOnPress,
  selectionOnTap,
  selectionOnTurn,
  selectionToggled,
  tidyCommands,
  ungroupCommands,
  windowsIn,
} from './grouping.js';
export type { Experiment, ExperimentContext, ExperimentId, ExperimentPlan } from './experiments.js';
export {
  CAPABILITY_ORDER,
  EXPERIMENTS,
  EXPERIMENT_IDS,
  experimentOf,
  experimentPlan,
} from './experiments.js';
export type {
  DepthBands,
  FeatureId,
  FeaturePatch,
  FeatureSettings,
  SnapSettings,
} from './features.js';
export {
  ALL_ENABLED,
  DEFAULT_FEATURES,
  FEATURE_IDS,
  FeatureError,
  ARRANGE_RINGS,
  SNAP_RINGS,
  SNAP_SPACING,
  updateFeatures,
} from './features.js';
export {
  FOCUS_HOLD_COMMAND_ID,
  FOCUS_HOLD_POLICY_ID,
  FOCUS_STEP_COMMAND_ID,
  focusHoldCommand,
  focusHoldPolicy,
  focusKeymap,
  focusStepCommand,
} from './focus-hold.js';
export type { FocusDirection } from './focus.js';
export { FOCUS_DIRECTIONS, focusRound, focusSeats, focusTarget } from './focus.js';
export { isFreeKey, MAGNETIC_POLICY_ID, MAGNETIC_RESIZE_POLICY_ID } from './magnetic-policy.js';
export type { WorldSizeRange } from './world-size.js';
export { WORLD_SIZE } from './world-size.js';
export type { Standing, Wall, WallOutline, WallPlace, WallWindow } from './wall.js';
export { inRoom, standing, wallOf, wallWith } from './wall.js';
export type { OnBase } from './base-place.js';
export type { Apart, Beside } from './beside.js';
export { besidePlace, ownPlace } from './beside.js';
export type { Stack, StackedPlace } from './stack.js';
export { STACK_REACH, stackOf, stackedPlace } from './stack.js';
export type { ArrangeStyle, SpiralPlaced } from './spiral.js';
export { ARRANGE_STYLES, SPIRAL_SLACK, spiralPlace } from './spiral.js';
export type { ColumnPlaced } from './columns.js';
export { BLOCK_LEEWAY, columnPlace } from './columns.js';
export type {
  CardMeasure,
  Snap,
  SnapBox,
  SnapConstraint,
  SnapGrip,
  SnapGuide,
  SnappedPlace,
  SnapSide,
  SnapTaking,
} from './magnetic.js';
export {
  cardMeasureOf,
  MOVE_GRIP,
  NO_SNAP,
  outlineOf,
  resolveSnap,
  snappedPlace,
  SNAPPING_MOVE,
  spacedPlace,
  unionBox,
} from './magnetic.js';
export type {
  ArrangeDistances,
  ArrangedDistance,
  ArrangeRules,
  AroundSide,
  MapCamera,
  MapMarker,
  MapScene,
  MapView,
  MarkerSnap,
  PartLink,
  ViewShares,
} from './map.js';
export {
  MarkerDrag,
  aroundCamera,
  arrangedAround,
  hostDistances,
  ringDistances,
  windowsInView,
  viewShares,
  mapScene,
  markerAt,
  partLinks,
  placedAt,
  MAP_REACH,
  radarView,
  ringStep,
  standingAt,
  toGround,
  toMap,
  traced,
} from './map.js';
export type { FocusTier, View } from './view.js';
export {
  FIELD_OF_VIEW,
  ViewRefusal,
  createView,
  fieldOfViewOf,
  panoramaProjection,
} from './view.js';
export type {
  BackendId,
  ChromeTokens,
  CompositionStep,
  Navigation,
  NavigationOptions,
  NavigationStatus,
  NavigationWords,
  ObservedInput,
  WindowsRemoved,
  WindowTraits,
} from './navigation.js';
export {
  BACKEND_IDS,
  CAMERA_ID,
  LAYERED_RENDERER_ID,
  VIEWPORT_ID,
  createNavigation,
} from './navigation.js';
export type { NavigationIcons, PressTitleButton, WindowAction } from './title-buttons.js';
export {
  CLOSE_BUTTON_ID,
  FOCUS_BUTTON_ID,
  NAVIGATION_BUTTON_IDS,
  NEXT_BUTTON_ID,
  PREVIOUS_BUTTON_ID,
  PRESS_COMMAND_ID,
  TITLE_BUTTON_POLICY_ID,
  pressCommand,
  titleButtonPolicy,
} from './title-buttons.js';
export type { OrbitEvent, OrbitState, OrbitTransition } from './orbit.js';
export {
  cameraHeading,
  cameraHeight,
  nodeHeading,
  orbitHeading,
  orbitKeymap,
  orbitRepair,
  orbitStateOf,
  orbitTransition,
} from './orbit.js';
export type {
  EndedGesture,
  Policies,
  PolicyOptions,
  PolicyStatus,
  RunningGesture,
} from './policies.js';
export { PolicyRefusal, createPolicies } from './policies.js';
export type { Pose, PoseTarget } from './pose.js';
export { poseOf, posedPatch, wrapDegrees } from './pose.js';
export type {
  Attachment,
  Coverage,
  GroupOption,
  Search,
  SearchFilters,
  SearchOptions,
  SearchQuery,
  SearchResult,
  SortKey,
  Timers,
} from './search.js';
export {
  ATTACHMENT_FILTERS,
  COVERAGE_FILTERS,
  DEFAULT_DEBOUNCE_MS,
  DEFAULT_QUERY,
  LOCK_FILTERS,
  NO_FILTERS,
  PAGE_SIZE,
  SORT_KEYS,
  VISIBILITY_FILTERS,
  createSearch,
} from './search.js';
export {
  READING_CARDS_ID,
  SEMANTIC_DEPTH_ID,
  distanceFrom,
  readingCards,
  representationAt,
  semanticDepth,
} from './semantic-depth.js';
export type { SpaceStatus } from './space.js';
export { spaceStatus } from './space.js';
export type { WrapFrame, WrappedInputOptions } from './wrapped-cursor.js';
export { wrappedInput } from './wrapped-cursor.js';
export type { SemanticDepthOptions } from './semantic-depth.js';
