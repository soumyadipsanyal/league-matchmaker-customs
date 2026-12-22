/**
 * Addresses within the site. Screens live in the hash ("#stats"); a player's
 * own page is "#player/Darky", so any name anywhere can simply link to it and
 * the browser's Back button returns to where the link was.
 */
const PLAYER = 'player/';

/** The address of a player's page. */
export const playerHref = (name: string): string => `#${PLAYER}${encodeURIComponent(name)}`;

/** The player named in a "#player/…" address, or null if it isn't one. */
export function playerFromHash(hash: string): string | null {
  const h = hash.replace(/^#\/?/, '');
  if (!h.startsWith(PLAYER)) return null;
  try {
    return decodeURIComponent(h.slice(PLAYER.length)) || null;
  } catch {
    return null;
  }
}
