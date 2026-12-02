import { useEffect, useState } from 'react';

// Restaurants and offers share one starred set: keys are "r:<id>" / "o:<id>".
// Stored in localStorage only (this device / browser); nothing leaves the page.
const KEY = 'amex-dining-starred';

export function loadStarred(raw: string | null): Set<string> {
  try {
    const v = JSON.parse(raw ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function toggled(set: Set<string>, key: string): Set<string> {
  const next = new Set(set);
  if (!next.delete(key)) next.add(key);
  return next;
}

export function useStarred() {
  const [starred, setStarred] = useState(() => loadStarred(localStorage.getItem(KEY)));
  useEffect(() => localStorage.setItem(KEY, JSON.stringify([...starred])), [starred]);
  // Keep two tabs in sync.
  useEffect(() => {
    const on = (e: StorageEvent) => { if (e.key === KEY) setStarred(loadStarred(e.newValue)); };
    window.addEventListener('storage', on);
    return () => window.removeEventListener('storage', on);
  }, []);
  return { starred, toggle: (key: string) => setStarred((s) => toggled(s, key)) };
}
export type Starred = ReturnType<typeof useStarred>;

export function StarButton({ on, onToggle, label }: { on: boolean; onToggle: () => void; label: string }) {
  return (
    <button type="button" className={`star${on ? " on" : ""}`} aria-pressed={on} aria-label={label} title={label} onClick={onToggle}>
      {on ? "★" : "☆"}
    </button>
  );
}
