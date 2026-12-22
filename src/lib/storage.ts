/**
 * localStorage, wrapped so a private window or blocked storage never breaks
 * the app. Only selections, settings and lineups (names and roles) are kept.
 * Never the password, never ratings.
 */
const PREFIX = 'thursday-customs:';

export function load<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function save(key: string, value: unknown): void {
  try {
    if (value === null || value === undefined) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* storage unavailable: carry on without it */
  }
}

/** Forgets everything this site has saved on this device (selections, settings, lineups and its copy of the records). */
export function clearSaved(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(PREFIX)) keys.push(k);
    }
    for (const k of keys) localStorage.removeItem(k);
  } catch {
    /* storage unavailable: nothing to forget */
  }
}
