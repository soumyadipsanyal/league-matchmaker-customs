import { ROLES, ROLE_NAME, isRole, type Role } from './roles.ts';
import type { Player, PublicPlayer } from './roster.ts';
import { placedSlot, type Slot } from '../engine/rating.ts';
import { scoreLineup, type GameNumbers } from '../engine/score.ts';
import type { Placement } from '../engine/lineup.ts';
import { andList, plural } from './format.ts';
import { adjustFactor, adjustSlot, cleanAdjustments, type Adjustments } from './adjust.ts';
import { cleanLocks, type RoleLocks } from './locks.ts';
import { cleanSwaps, type Swap } from './swap.ts';

export type { Placement };

/** One game's lineup: who plays what, and who sits out. No numbers. */
export interface TeamsGame {
  /** In role order: top, jg, mid, adc, sp. */
  blue: Placement[];
  red: Placement[];
  out: string[];
  /** Swaps made by hand since the team maker made this game, in order (see swap.ts). */
  swaps?: Swap[];
  /** The lineup this game was last saved with (its recordKey), once a swap has changed it. */
  saved?: string;
}

/** The night's teams. Holds no ratings, so it is safe to keep in localStorage. */
export interface Teams {
  games: TeamsGame[];
  /** Everyone in the pool (playing or sitting out). */
  players: string[];
  /** One-tricks allowed when the teams were made. */
  allowed: string[];
  /** Tonight's adjustments the teams were made with (percentage lower, by player). */
  adjust: Adjustments;
  /** Who was owed their main role when the teams were made (off it the game before). */
  priority: string[];
  /** Today's saved games the teams carried on from (sit-out counts, last game's sit-outs), if used. */
  history?: { satOut: Record<string, number>; lastOut: string[] };
  /** The sit-out order drawn when the teams were made, so Shuffle keeps the same sit-outs. */
  sitOrder?: string[];
  /** How often each player had already been put in each off-role when the teams were made. */
  roleCounts?: Record<string, Partial<Record<Role, number>>>;
  /** Requested roles the teams were made with, so Shuffle keeps them. */
  locks?: RoleLocks;
  /** Bumped on every make/shuffle, to replay the board animation. */
  seq: number;
}

export interface GameView {
  blue: Slot[];
  red: Slot[];
  numbers: GameNumbers;
}

/** Works out every number for a game from the unlocked roster. */
export function gameView(g: TeamsGame, byName: Map<string, Player>, drop: number, adjust: Adjustments = {}): GameView | null {
  const slot = (p: Placement) => {
    const pl = byName.get(p.name);
    return pl ? adjustSlot(placedSlot(pl, p.role, p.champ, drop), adjustFactor(adjust, p.name)) : null;
  };
  const blue = g.blue.map(slot);
  const red = g.red.map(slot);
  if (blue.some((s) => !s) || red.some((s) => !s)) return null;
  const b = blue as Slot[];
  const r = red as Slot[];
  return { blue: b, red: r, numbers: scoreLineup(b, r) };
}

/** Champion display name for a key ("MasterYi" → "Master Yi"). */
export function champName(byName: Map<string, PublicPlayer>, player: string, key: string): string {
  return byName.get(player)?.ot.find((o) => o.key === key)?.champ ?? key;
}

/** Plain text for the group chat: every game, or just the one at index `only`. Never includes ratings. */
export function teamsToText(t: Teams, byName: Map<string, PublicPlayer>, only?: number): string {
  const who = (p: Placement) => (p.champ ? `${p.name} (${champName(byName, p.name, p.champ)})` : p.name);
  const many = t.games.length > 1;
  const one = many && only !== undefined ? t.games[only] : undefined;
  const lines = [one ? `Thursday Customs: game ${only! + 1} of ${t.games.length}` : `Thursday Customs: ${plural(t.games.length, 'game')}`];
  (one ? [one] : t.games).forEach((g, i) => {
    // On its own, a game is already named in the first line.
    lines.push('', many && !one ? `Game ${i + 1}: Blue v Red` : 'Blue v Red');
    ROLES.forEach((r, k) => lines.push(`${ROLE_NAME[r]}: ${who(g.blue[k])} v ${who(g.red[k])}`));
    if (g.out.length) lines.push(`Sitting out: ${andList(g.out)}`);
  });
  return lines.join('\n');
}

function cleanHistory(x: unknown, names: Set<string>): Teams['history'] {
  if (!x || typeof x !== 'object') return undefined;
  const h = x as { satOut?: unknown; lastOut?: unknown };
  const satOut: Record<string, number> = {};
  if (h.satOut && typeof h.satOut === 'object') {
    for (const [n, c] of Object.entries(h.satOut as Record<string, unknown>)) {
      if (names.has(n) && typeof c === 'number' && Number.isInteger(c) && c >= 0) satOut[n] = c;
    }
  }
  const lastOut = Array.isArray(h.lastOut) ? h.lastOut.filter((n): n is string => typeof n === 'string' && names.has(n)) : [];
  return { satOut, lastOut };
}

function cleanRoleCounts(x: unknown, names: Set<string>): Teams['roleCounts'] {
  if (!x || typeof x !== 'object') return undefined;
  const out: NonNullable<Teams['roleCounts']> = {};
  for (const [n, roles] of Object.entries(x as Record<string, unknown>)) {
    if (!names.has(n) || !roles || typeof roles !== 'object') continue;
    for (const [r, c] of Object.entries(roles as Record<string, unknown>)) {
      if (isRole(r) && typeof c === 'number' && Number.isInteger(c) && c > 0) (out[n] ??= {})[r] = c;
    }
  }
  return out;
}

/** Checks teams loaded from storage against the current roster. */
export function validTeams(x: unknown, names: Set<string>): Teams | null {
  if (!x || typeof x !== 'object') return null;
  const t = x as Teams;
  if (!Array.isArray(t.games) || t.games.length < 1 || t.games.length > 3) return null;
  if (!Array.isArray(t.players) || !Array.isArray(t.allowed)) return null;
  const okSide = (s: unknown) =>
    Array.isArray(s) &&
    s.length === 5 &&
    s.every((p: Placement, k) => p && names.has(p.name) && isRole(p.role) && p.role === ROLES[k] && (p.champ === null || typeof p.champ === 'string'));
  for (const g of t.games) {
    if (!okSide(g.blue) || !okSide(g.red) || !Array.isArray(g.out) || !g.out.every((n) => names.has(n))) return null;
  }
  if (!t.players.every((n) => names.has(n))) return null;
  return {
    games: t.games.map((g) => ({ ...g, swaps: cleanSwaps(g), saved: typeof g.saved === 'string' ? g.saved : undefined })),
    players: t.players,
    allowed: t.allowed.filter((a) => typeof a === 'string'),
    adjust: cleanAdjustments(t.adjust, names, t.players),
    priority: Array.isArray(t.priority) ? t.priority.filter((n) => typeof n === 'string' && t.players.includes(n)) : [],
    history: cleanHistory(t.history, names),
    sitOrder: Array.isArray(t.sitOrder) ? t.sitOrder.filter((n) => typeof n === 'string' && t.players.includes(n)) : undefined,
    roleCounts: cleanRoleCounts(t.roleCounts, names),
    locks: cleanLocks(t.locks, names, t.players),
    seq: 0,
  };
}
