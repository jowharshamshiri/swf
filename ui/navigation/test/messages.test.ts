import { describe, expect, it } from 'vitest';
import { NAVIGATION_ENGLISH } from '../src/index.js';

/** What a host names: its windows, groups and surfaces, as the messages take them. */
const HOST_NAMES = ['label', 'name', 'group', 'groups'];

describe('the English messages', () => {
  it('put no article before a name the host gives, which may carry its own ("The room")', () => {
    const article = new RegExp(`\\b(?:the|an?) \\{(?:${HOST_NAMES.join('|')})\\}`, 'i');
    expect(Object.entries(NAVIGATION_ENGLISH).filter(([, text]) => article.test(text))).toEqual([]);
  });
});
