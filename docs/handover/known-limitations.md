# Known limitations

What SWF does not do, or does not do yet. Each item says why and what a host can do meanwhile.

## By design

- **Windows are drawn flat.** A browser cannot bend arbitrary interactive DOM, so every window is
  drawn as a flat, upright card at its projected centre, whatever the projection. A rotation a
  window or surface carries of its own is not drawn; its placement is declared approximate, and
  says so.
- **Live and drawn content occlude by layers**, not per pixel: the browser has no depth test
  between an element and a canvas.
- **The platform pointer cannot be moved.** The wrapped cursor is drawn by the page. A drag that
  reaches the panorama's edge locks the pointer to the view and goes on by the mouse's motion (a
  view turn round the circle, a window carried on round the room); when the lock ends, the platform's pointer shows again where the
  lock took it, not where the drawn cursor was. Where the browser offers no pointer lock, or
  refuses it, the drag stops at the screen's edge.
- **No trust model.** SWF does not sandbox content or the modules a host loads; the host and the
  browser decide what runs.
- **Content is outside the accessibility guarantee.** The reference application's controls meet
  WCAG 2.2 AA; what a window shows is the host's.

## Not yet done

- **The reference application in a checkout of SWF on its own.** The reference application, the
  navigation controls and the navigation host are built from the wsb UI kit, taken from the folder
  beside SWF's checkout, where a checkout of wsb holds it; wsb's repository is not public. A
  checkout of SWF on its own checks, tests and builds every framework package and the other
  examples, and leaves those three out, saying so; building or serving the application says it
  needs the kit and where it is taken from.
- **Safari.** The suites run in Playwright's WebKit on Linux, which is not Safari; Safari itself
  is checked once the suites run on macOS.
- **Firefox's performance on Windows.** The Windows test guests run Firefox without a desktop
  session, so it composites in software and has no system focus there; its verdicts come from a
  Linux desktop.
- **Development tools with moderate advisories.** `npm audit` reports moderate advisories in the
  linting tools (minimatch through `eslint` 10.14.0 and `typescript-eslint` 8.72.1, fixed by
  `eslint` 10.15.0 and `typescript-eslint` 8.73.0; the documentation generator `typedoc` 0.28.20
  reaches the same minimatch advisory, and no release of it is fixed yet) and in the reference
  application's UI kit's own test runner (`vitest` 4.1.0, a development tool of the kit, installed
  in its folder because the kit is linked from a checkout, never part of what a host installs). The
  tools are taken at the fixed versions once those are two weeks old; nothing a host installs is
  affected.
