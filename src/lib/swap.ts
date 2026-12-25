/**
 * Swapping two players by hand on the Teams tab. They trade places, whatever
 * those are: team, role, or sitting out. The team maker isn't asked, so a swap
 * can break its rules; swapWarnings() in teamnotes.ts says when it does.
 *
 * Each game keeps its swaps in order, so they can be undone one by one and
 * told apart from the team maker's own choices.
 */
import { allowedOneTrick, roleSteps } from '../engine/rating.ts';
import type { Role } from './roles.ts';
import type { Player } from './roster.ts';
import type { Placement, Teams, TeamsGame } from './teams.ts';

/** Two players who traded places. */
export type Swap = [string, string];

/** The one-trick a player is put on in a role (its key), or null. */
export type ChampFor = (name: string, role: Role) => string | null;

/** One-tricks as the team maker hands them out: the best one allowed tonight in that role. */
export function champsFor(roster: ReadonlyMap<string, Player>, allowed: readonly string[]): ChampFor {
  const ids = new Set(allowed);
  return (name, role) => {
    const player = roster.get(name);
    return player ? allowedOneTrick(player, role, ids) : null;
  };
}

/** Whether these two can trade places: both here for this game, and at least one of them playing. */
export function canSwap(g: TeamsGame, a: string, b: string): boolean {
  const playing = (name: string) => [...g.blue, ...g.red].some((p) => p.name === name);
  const here = (name: string) => playing(name) || g.out.includes(name);
  return a !== b && here(a) && here(b) && (playing(a) || playing(b));
}

function trade(g: TeamsGame, [a, b]: Swap, champFor: ChampFor): TeamsGame {
  const other = (name: string) => (name === a ? b : name === b ? a : name);
  const seat = (p: Placement): Placement => {
    const name = other(p.name);
    return name === p.name ? p : { name, role: p.role, champ: champFor(name, p.role) };
  };
  return { ...g, blue: g.blue.map(seat), red: g.red.map(seat), out: g.out.map(other).sort((x, y) => x.localeCompare(y)) };
}

/** Undoes the last swap. */
export function undoSwap(g: TeamsGame, champFor: ChampFor): TeamsGame {
  const last = g.swaps?.at(-1);
  return last ? { ...trade(g, last, champFor), swaps: g.swaps!.slice(0, -1) } : g;
}

/** Two players trade places. Swapping the same two straight back undoes it; a swap that can't be made changes nothing. */
export function swapPlayers(g: TeamsGame, a: string, b: string, champFor: ChampFor): TeamsGame {
  if (!canSwap(g, a, b)) return g;
  const last = g.swaps?.at(-1);
  if (last?.includes(a) && last.includes(b)) return undoSwap(g, champFor);
  return { ...trade(g, [a, b], champFor), swaps: [...(g.swaps ?? []), [a, b]] };
}

/** The game as the team maker made it. Leave out `champFor` when only names and roles matter. */
export function beforeSwaps(g: TeamsGame, champFor: ChampFor = () => null): TeamsGame {
  return [...(g.swaps ?? [])].reverse().reduce<TeamsGame>((game, swap) => trade(game, swap, champFor), { ...g, swaps: [] });
}

/** A stored game's swaps, if they all fit the game; otherwise none, so it counts as made by the team maker. */
export function cleanSwaps(g: TeamsGame): Swap[] | undefined {
  const here = new Set([...g.blue, ...g.red].map((p) => p.name).concat(g.out));
  const fits = (s: unknown) => Array.isArray(s) && s.length === 2 && s[0] !== s[1] && s.every((name) => here.has(name));
  return Array.isArray(g.swaps) && g.swaps.every(fits) ? g.swaps : undefined;
}

/**
 * Who is off their main role in the last of these games they play, so first in
 * line for it next time. The team maker says so itself for the teams it makes;
 * this is the same sum for games that have been changed by hand since.
 */
export function owedAfter({ games, priority }: Pick<Teams, 'games' | 'priority'>, roster: ReadonlyMap<string, Player>): string[] {
  const owed = new Set(priority);
  for (const g of games) {
    for (const { name, role } of [...g.blue, ...g.red]) {
      const player = roster.get(name);
      if (player && roleSteps(player, role).steps > 0) owed.add(name);
      else owed.delete(name);
    }
  }
  return [...owed].sort((a, b) => a.localeCompare(b));
}
