import type { Workspace } from '@swf/core';
import type { PresentedViewport } from '@swf/presentation';
import { TITLE_BAR_HEIGHT, titleButtonsOf, viewGeometryOf } from '@swf/presentation';
import { projectorOf, torus } from '@swf/projections';

/**
 * Where a point of a window's card lies in the application's view, in the view's own pixels:
 * `local` in the window's own units from its centre (x right, y up), on the card the view draws for
 * it with the representation policy it draws by. Where the view shows a whole period of the world
 * and a card is drawn at both edges, across or down, the copy nearest `nearX` across when it is
 * given, else the copy that shows the point. With `presented`, as every view presents the scene now, a preview included. Null when the
 * view draws no card for the window.
 */
export function cardPoint(
  app: { readonly workspace: Workspace; readonly viewport: PresentedViewport },
  id: string,
  [lx, ly]: readonly [number, number],
  presented = false,
  nearX?: number,
): [number, number] | null {
  const state = presented ? app.workspace.getPresented() : app.workspace.getState();
  const node = state.nodes.get(id);
  const view = viewGeometryOf(state, app.viewport.viewportId);
  const own = projectorOf(torus)
    .project(
      state,
      view,
      (surfaceId) => app.workspace.surfaceGeometry(surfaceId),
      app.viewport.representation(),
    )
    .find((f) => f.nativeOwner && state.surfaces.get(f.surfaceId)?.ownerNodeId === id);
  if (node === undefined || own === undefined) {
    return null;
  }
  const [x, y, w, h] = own.card;
  const px = x + w / 2 + (lx * w) / node.bounds[0];
  const py = y + h / 2 - (ly * h) / node.bounds[1];
  // Its copies a whole period away across and down, as the projector draws them where a period
  // fits the view.
  const { across, down } = torus.create(view.projectionConfig).periods(view);
  const xs = across <= view.width ? [px, px - across, px + across] : [px];
  const ys = down <= view.height ? [py, py - down, py + down] : [py];
  const shownY = ys.find((c) => c >= 0 && c < view.height) ?? py;
  if (nearX !== undefined) {
    const nearest = [...xs].sort((a, b) => Math.abs(a - nearX) - Math.abs(b - nearX))[0];
    return [nearest ?? px, shownY];
  }
  return [xs.find((c) => c >= 0 && c < view.width) ?? px, shownY];
}

/**
 * A point of a window's title bar in the application's view: `x` across in the window's own units
 * from its centre, halfway down the bar, which runs across the top of its card; on the copy nearest
 * `nearX` when it is given.
 */
export function titleBarPoint(
  app: { readonly workspace: Workspace; readonly viewport: PresentedViewport },
  id: string,
  x = 0,
  nearX?: number,
): [number, number] {
  const node = app.workspace.getState().nodes.get(id);
  const top = cardPoint(app, id, [x, (node?.bounds[1] ?? 0) / 2], false, nearX);
  if (node === undefined || top === null) {
    throw new Error(`${id} has no card in view`);
  }
  return [top[0], top[1] - TITLE_BAR_HEIGHT / 2];
}

/**
 * The middle of button `at` of the `count` on a window's title bar in the application's view, as
 * the bar stands them at its right end (`titleButtonsOf`), on the card the view draws for the
 * window itself.
 */
export function titleButtonPoint(
  app: { readonly workspace: Workspace; readonly viewport: PresentedViewport },
  id: string,
  at: number,
  count: number,
): [number, number] {
  const state = app.workspace.getState();
  const view = viewGeometryOf(state, app.viewport.viewportId);
  const own = projectorOf(torus)
    .project(
      state,
      view,
      (surfaceId) => app.workspace.surfaceGeometry(surfaceId),
      app.viewport.representation(),
    )
    .find((f) => f.nativeOwner && state.surfaces.get(f.surfaceId)?.ownerNodeId === id);
  const place = own === undefined ? null : (titleButtonsOf(own, count)[at] ?? null);
  if (place === null) {
    throw new Error(`${id} shows no button ${String(at)} of ${String(count)} on its title bar`);
  }
  const [x, y, w, h] = place;
  return [x + w / 2, y + h / 2];
}
