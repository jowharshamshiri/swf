import type { Mark, NodeState, SentenceIssue } from '@swf/models';
import { models } from '@swf/models';
import { RejectionSignal } from './errors.js';
import { describe } from './json.js';
import type { Attention, AttentionTone, Id } from './model.js';
import { ATTENTION_TONES } from './model.js';
import type { NodeLookup } from './query.js';
import { effectiveState } from './query.js';
import { Table, TableDraft } from './table.js';
import { expectRecord, invalid } from './validate.js';

/**
 * Each node's attention mark, as the attention model (`Swf.Attention`) decides it: what
 * `attention.set` does to the marks, and which marks a commit keeps. The scene's nodes say which
 * node a request names and whether it is active; the model decides the rest.
 */

/** A mark as `attention.set` gives it: a tone and a sentence, or null to clear it. */
export function expectAttention(value: unknown, path: string): Attention | null {
  if (value === null) {
    return null;
  }
  const record = expectRecord(value, path, ['tone', 'sentence']);
  const tone = record['tone'];
  if (!ATTENTION_TONES.includes(tone as AttentionTone)) {
    throw invalid(
      `${path}.tone`,
      `must be one of ${ATTENTION_TONES.map((t) => `"${t}"`).join(', ')} (got ${describe(tone)})`,
    );
  }
  const sentence = record['sentence'];
  if (typeof sentence !== 'string') {
    throw invalid(`${path}.sentence`, `must be a string (got ${describe(sentence)})`);
  }
  return Object.freeze({ tone: tone as AttentionTone, sentence });
}

/**
 * The marks after `attention.set` of `attention` on the node `id`, as the model decides them.
 *
 * @throws {@link RejectionSignal} `UNKNOWN_ENTITY` for an ID that names no node, and
 * `INVALID_INPUT` for a mark set on a node that is not active or with a sentence a mark cannot
 * say, naming the field.
 */
export function setAttention(
  marks: Table<Attention>,
  nodes: NodeLookup,
  id: Id,
  attention: Attention | null,
  path: string,
): Table<Attention> {
  const step = models.attentionStep(
    toMarks(marks),
    attention === null
      ? { kind: 'clear', node: id }
      : { kind: 'set', node: id, tone: { kind: attention.tone }, sentence: attention.sentence },
    nodeState(nodes, id),
  );
  if (step.kind === 'marked') {
    return fromMarks(step.marks);
  }
  const why = step.why;
  switch (why.kind) {
    case 'unknown':
      throw new RejectionSignal('UNKNOWN_ENTITY', `${path}.id names no node ("${id}")`, {
        entityId: id,
        path: `${path}.id`,
      });
    case 'archived':
      throw invalid(
        `${path}.id`,
        `names node "${id}", which is not active: only an active node is marked`,
      );
    case 'sentence':
      throw invalid(`${path}.attention.sentence`, sentenceIssueText(why.issue));
  }
}

/**
 * The marks a commit keeps: those whose node is active in `nodes`, in their order
 * (`Swf.Attention.attentionSettle`). The same table when it keeps them all.
 */
export function settleAttention(marks: Table<Attention>, nodes: NodeLookup): Table<Attention> {
  if (marks.size === 0) {
    return marks;
  }
  const active = [...marks.ids()].filter((id) => nodeState(nodes, id).kind === 'active');
  const kept = models.attentionSettle(toMarks(marks), active);
  return kept.length === marks.size ? marks : fromMarks(kept);
}

/** Where the node `id` stands, as the model reads it: absent, not active, or active. */
function nodeState(nodes: NodeLookup, id: Id): NodeState {
  const state = effectiveState(nodes, id);
  return { kind: state === undefined ? 'absent' : state.active ? 'active' : 'archived' };
}

function toMarks(marks: Table<Attention>): Mark[] {
  const out: Mark[] = [];
  for (const id of marks.ids()) {
    const attention = marks.get(id);
    if (attention !== undefined) {
      out.push({ node: id, tone: { kind: attention.tone }, sentence: attention.sentence });
    }
  }
  return out;
}

function fromMarks(marks: readonly Mark[]): Table<Attention> {
  const draft = new TableDraft<Attention>();
  for (const mark of marks) {
    draft.set(mark.node, Object.freeze({ tone: mark.tone.kind, sentence: mark.sentence }));
  }
  return draft.freeze();
}

function sentenceIssueText(issue: SentenceIssue): string {
  switch (issue.kind) {
    case 'missing':
      return 'must say something: it is blank';
    case 'padded':
      return 'must not start or end with spaces';
    case 'broken':
      return 'must be one line, with no control character or line break';
    case 'tooLong':
      return `must be at most ${String(issue.max)} characters long`;
  }
}

/** No marks. */
export const NO_ATTENTION: Table<Attention> = Table.empty<Attention>();
