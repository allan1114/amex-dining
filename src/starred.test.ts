import { describe, expect, it } from 'vitest';
import { loadStarred, toggled } from './starred';

describe('starred', () => {
  it('toggles a key on and off without mutating the input', () => {
    const a = new Set<string>();
    const b = toggled(a, 'r:1');
    expect([...b]).toEqual(['r:1']);
    expect(a.size).toBe(0);
    expect(toggled(b, 'r:1').size).toBe(0);
  });
  it('survives missing or corrupt storage', () => {
    expect(loadStarred(null).size).toBe(0);
    expect(loadStarred('not json').size).toBe(0);
    expect(loadStarred('{"a":1}').size).toBe(0);
    expect([...loadStarred('["r:1", 2, "o:x"]')]).toEqual(['r:1', 'o:x']);
  });
});
