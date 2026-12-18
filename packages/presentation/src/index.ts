/**
 * Presentation contracts for the Spatial Workspace Framework: what renderers, compositors and
 * projections advertise, how a surface's presentation is negotiated from their capabilities, the
 * fragments a view is made of, and the stages that take a committed scene to a presented frame.
 * Nothing here depends on a concrete renderer or compositor.
 */
export type {
  ClipSupport,
  CompositorCapabilities,
  LayerCategory,
  Layering,
  Occlusion,
  ProjectionProfile,
  RendererCapabilities,
  TransformMode,
} from './capabilities.js';
export {
  compositorCapabilitiesIssue,
  LAYER_CATEGORIES,
  projectionProfileIssue,
  rendererCapabilitiesIssue,
} from './capabilities.js';
export type {
  ComposedFrame,
  CompositionLayer,
  CompositionTarget,
  Compositor,
  CompositorSession,
  LossListener,
  PlannedFragment,
  RenderedFrame,
  RendererBackend,
  RendererSession,
  RenderFrame,
  ViewSize,
} from './contracts.js';
export { PRESENTATION_API_VERSION } from './contracts.js';
export type {
  ProjectedFragment,
  ScreenPoint,
  ScreenRect,
  ViewGeometry,
  ViewOutput,
} from './fragments.js';
export { createViewOutput, fragmentId, viewGeometryIssue, viewGeometryOf } from './fragments.js';
export type {
  CapabilityGap,
  FallbackDiagnostic,
  FallbackPolicy,
  Negotiation,
  NegotiationInput,
  PresentationMode,
  Requirement,
} from './negotiation.js';
export {
  DEFAULT_FALLBACK_POLICY,
  fallbackPolicy,
  negotiate,
  PRESENTATION_MODES,
} from './negotiation.js';
export type {
  BackendCapabilities,
  BackendChoice,
  DegradedFrame,
  DirtyFlag,
  FrameMetrics,
  FrameSource,
  PresentedViewport,
  Presenter,
  PresenterDiagnostic,
  PresenterEvent,
  PresenterOptions,
  PresenterResources,
  SwitchOutcome,
  SwitchReason,
  UnrestoredSurface,
  ViewportFrame,
  ViewportOptions,
  ViewportState,
  ViewportUpdate,
} from './presenter.js';
export { createPresenter } from './presenter.js';
export type {
  BackendRegistrar,
  PresentationRegistry,
  Registered,
  RegistryChange,
  RegistryDiagnostic,
} from './registry.js';
export { createPresentationRegistry } from './registry.js';
export type {
  Representation,
  RepresentationContext,
  RepresentationPolicy,
} from './representation.js';
export {
  cardScaleFor,
  frontFor,
  representationFor,
  representationPolicyIssue,
  representedOrder,
  REPRESENTATIONS,
} from './representation.js';
export type { NameObstacle, NameRequest, WindowName, WindowNames } from './names.js';
export { NAME_MARK, placeNames, windowNames, windowTitle } from './names.js';
export type { StandInReason, SurfaceCondition } from './conditions.js';
export {
  conditionFor,
  STAND_IN_REASONS,
  STAND_IN_TEXT,
  standInReason,
  surfaceCondition,
} from './conditions.js';
export type { FrameInput, ViewProjector } from './stages.js';
export type {
  CardInput,
  CardPlace,
  CardReading,
  HandleSizes,
  HoverLookup,
  PointerPrecision,
  ResizeEdge,
  TitleBarColouring,
  TitleBarColours,
  TitleBarLook,
  TitleBarShares,
  WindowCard,
  WindowHover,
} from './cards.js';
export {
  apparentDistance,
  bandEdgeAt,
  bandZones,
  CARD_PIXELS_PER_UNIT,
  cardReadingIssue,
  cardScale,
  COMPACT_CARD,
  DEFAULT_READING,
  LABEL_CARD,
  lensZoom,
  outlineOf,
  TITLE_BAR_HEIGHT,
  TITLE_BAR_LEAST_SCALE,
  TITLE_BAR_MARGIN,
  TITLE_BAR_MOST_COVER,
  TITLE_BAR_TEXT,
  TITLE_NAME_LEAST,
  titleBarLook,
  titleBarOf,
  titleBarShares,
  WINDOW_HANDLES,
  windowCard,
} from './cards.js';
export type {
  IconDrawing,
  IconPart,
  IconPoint,
  TitleBarButton,
  TitleBarButtons,
  TitleButtonBadge,
  TitleButtonTone,
} from './title-buttons.js';
export {
  ICON_GRID,
  ICON_STROKE,
  iconDrawingIssue,
  TITLE_BUTTON_ICON,
  TITLE_BUTTON_HOVER,
  TITLE_BUTTON_PRESSED,
  TITLE_BUTTON_PRESSED_STROKE,
  TITLE_BUTTON_RADIUS,
  TITLE_BUTTON_COUNT,
  TITLE_BUTTON_COUNT_MOST,
  TITLE_BUTTON_TONES,
  titleButtonBadgeIssue,
  titleButtonCountOf,
  titleButtonCountText,
  titleButtonPressedIssue,
  titleButtonsOf,
  titleButtonsWidth,
} from './title-buttons.js';
export { groupFallbacks, planFrame, PRESENTATION_STAGES } from './stages.js';
