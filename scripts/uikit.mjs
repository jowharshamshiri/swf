import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

/**
 * Whether this checkout has the UI kit the reference application (`apps/reference`), the
 * navigation controls (`ui/navigation`) and the navigation host (`examples/navigation-host`) are
 * built from, and what to say when it has not. The kit is wsb's, and is taken from the folder
 * beside this checkout (`../uikit`): SWF is a submodule of wsb at `wsb/daemon/swf`, beside the
 * kit at `wsb/daemon/uikit`. A checkout of SWF on its own has no kit beside it: it checks and
 * builds every framework package and the other examples, and leaves those three out, saying so.
 */

const ROOT = path.resolve(import.meta.dirname, '..');

/** The kit's manifest, present when this checkout is SWF's submodule in a checkout of wsb. */
const MANIFEST = path.join(ROOT, '../uikit/package.json');

/** Whether the reference application's UI kit is in this checkout. */
export function uikitPresent() {
  return existsSync(MANIFEST);
}

/** What a checkout without the kit is told. */
export const UIKIT_MISSING =
  'The reference application (apps/reference) is built from the wsb UI kit, which is taken from ' +
  'the folder beside this checkout (../uikit), where a checkout of wsb holds it: SWF is the ' +
  'submodule wsb/daemon/swf of wsb (https://github.com/jowharshamshiri/wsb), beside ' +
  'wsb/daemon/uikit. This checkout has no kit beside it: build those parts in the submodule ' +
  'wsb/daemon/swf of a checkout of wsb, after `npm install` there.';

/** What the package checks say when they leave the reference application out. */
export const UIKIT_SKIPPED = `${UIKIT_MISSING} Here the reference application, the navigation controls (ui/navigation) and the navigation host (examples/navigation-host) are skipped; every framework package and the other examples are checked.`;

/** Set in the environment of a process whose parent has said the kit is missing already. */
export const UIKIT_SAID = 'SWF_UIKIT_SKIP_SAID';

/**
 * Whether the kit is present; when it is not, says once in this process that the reference
 * application is skipped. The test and lint configurations ask this.
 */
export function withReferenceApp() {
  const present = uikitPresent();
  const said = Symbol.for('swf.uikit.skipped');
  if (!present && globalThis[said] !== true && process.env[UIKIT_SAID] !== '1') {
    globalThis[said] = true;
    process.stderr.write(`${UIKIT_SKIPPED}\n`);
  }
  return present;
}
