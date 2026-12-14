import type { AttentionTone } from '@swf/core';
import type { Tone } from '@wsb/uikit/components';
import type { ChromeTokens } from '@swf/navigation';

/**
 * The kit's colours window chrome is drawn in (UX-013): frames in the kit's quiet ink, the selected
 * window in its focus ring's, the focused one in its warning ink, names in the editor's ink on the
 * editor's ground, and attention marks in the kit's tones (`waiting` its warning, `alert` its
 * danger), their sentences in the editor's ground, and a title bar's button hovered on the ground
 * the kit's icon buttons are hovered on. The kit checks each against the grounds it is drawn on, in
 * both appearances. A host that styles the panorama otherwise gives
 * `createNavigation` tokens of its own.
 */
export const KIT_CHROME: ChromeTokens = Object.freeze({
  frame: '--vscode-descriptionForeground',
  selected: '--vscode-focusBorder',
  focused: '--vscode-editorWarning-foreground',
  text: '--vscode-editor-foreground',
  ground: '--vscode-editor-background',
  waiting: '--vscode-editorWarning-foreground',
  alert: '--vscode-errorForeground',
});

/** The kit's tone each attention tone is drawn in: waiting on the person a warning, an alert a danger. */
export const KIT_ATTENTION_TONES: Readonly<Record<AttentionTone, Tone>> = Object.freeze({
  waiting: 'warning',
  alert: 'danger',
});
