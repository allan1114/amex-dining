import { describe, expect, it } from 'vitest';
import { loadStarred, parseShare, shareUrl, toggled } from './starred';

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

describe('share links', () => {
  it('round-trips starred keys through the URL hash', () => {
    const url = shareUrl(['r:6bc89497-43f3-4bdb-b0be-3d7fad135958', 'o:dining-kappo-ro-ann', 'r:dc-2046895'], 'https://example.com/?x=1#old');
    expect(url).toBe('https://example.com/?x=1#share=r:6bc89497-43f3-4bdb-b0be-3d7fad135958,o:dining-kappo-ro-ann,r:dc-2046895');
    expect(parseShare(new URL(url).hash)).toEqual(['r:6bc89497-43f3-4bdb-b0be-3d7fad135958', 'o:dining-kappo-ro-ann', 'r:dc-2046895']);
  });
  it('ignores junk, duplicates and non-share hashes', () => {
    expect(parseShare('#share=r:a,r:a,x:b,r:<script>,o:ok%2Co:two')).toEqual(['r:a', 'o:ok', 'o:two']);
    expect(parseShare('#offers')).toEqual([]);
    expect(parseShare('#share=%E0%A4%A')).toEqual([]);
  });
});
