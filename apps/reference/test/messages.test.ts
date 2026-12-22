import { describe, expect, it } from 'vitest';
import { ENGLISH } from '../src/messages.js';

/** What a reader or the scene names: spaces, windows and scenes, as the messages take them. */
const NAMES = ['label', 'name', 'space', 'away', 'preset'];

describe('the English messages', () => {
  it('put no article before a name, which may carry its own ("The plan")', () => {
    const article = new RegExp(`\\b(?:the|an?) \\{(?:${NAMES.join('|')})\\}`, 'i');
    expect(Object.entries(ENGLISH).filter(([, text]) => article.test(text))).toEqual([]);
  });
});
