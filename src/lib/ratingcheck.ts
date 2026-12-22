/**
 * Were the teams fair, by today's ratings? For each recorded game, each side's
 * ratings are added up in the roles and on the champions actually played, and
 * the favourite is compared with who won. The ratings are secret, so this is
 * only for screens shown once the roster is unlocked.
 */
import { placedSlot } from '../engine/rating.ts';
import { ROLES, type Role } from './roles.ts';
import type { Player } from './roster.ts';
import { champKey, type StatGame, type StatLine, type StatNight } from './stats.ts';

/** A gap between team totals under this is too close to call a favourite. */
export const CLOSE_GAP = 0.5;

/** Adding decimals can land a hair under the true gap; this keeps a gap of exactly CLOSE_GAP a favourite. */
const ROUNDING = 1e-9;

export interface RatedGame {
  date: string;
  game: number;
  winner: 'blue' | 'red';
  /** Team totals by the ratings passed in, in the roles and on the champions actually played. */
  blue: number;
  red: number;
  /** |blue − red| */
  gap: number;
  /** The higher-rated side, or null when the gap is under CLOSE_GAP. */
  favourite: 'blue' | 'red' | null;
  /** Whether the favourite won; null when too close to call. */
  favouriteWon: boolean | null;
  /** Each role's two players and their ratings in it. */
  lanes: Record<Role, { bluePlayer: string; blue: number; redPlayer: string; red: number }>;
}

/** A side's line for each role, or null unless it has the five roles exactly once each. */
function byRole(team: readonly StatLine[]): Map<Role, StatLine> | null {
  const lines = new Map<Role, StatLine>();
  for (const l of team) {
    if (!l.role || lines.has(l.role)) return null;
    lines.set(l.role, l);
  }
  return lines.size === ROLES.length ? lines : null;
}

/** A player's rating in a role, on their one-trick if that's what they played there (as the team maker counts it). */
function playedRating(p: Player, role: Role, champ: string, drop: number): number {
  const key = champKey(champ);
  const oneTrick = p.ot.some((o) => o.key === key && o.role === role);
  return placedSlot(p, role, oneTrick ? key : null, drop).value;
}

/** Null when the game can't be rated: a role missing or doubled on a side, or a player who isn't in `rated`. */
export function rateGame(date: string, g: StatGame, rated: ReadonlyMap<string, Player>, drop: number): RatedGame | null {
  const blueLines = byRole(g.blue);
  const redLines = byRole(g.red);
  if (!blueLines || !redLines) return null;

  const lanes = {} as RatedGame['lanes'];
  let blue = 0;
  let red = 0;
  for (const role of ROLES) {
    const b = blueLines.get(role)!;
    const r = redLines.get(role)!;
    const bluePlayer = rated.get(b.player);
    const redPlayer = rated.get(r.player);
    if (!bluePlayer || !redPlayer) return null;
    const lane = {
      bluePlayer: b.player,
      blue: playedRating(bluePlayer, role, b.champ, drop),
      redPlayer: r.player,
      red: playedRating(redPlayer, role, r.champ, drop),
    };
    lanes[role] = lane;
    blue += lane.blue;
    red += lane.red;
  }

  const gap = Math.abs(blue - red);
  const favourite = gap < CLOSE_GAP - ROUNDING ? null : blue > red ? 'blue' : 'red';
  return { date, game: g.game, winner: g.winner, blue, red, gap, favourite, favouriteWon: favourite === null ? null : favourite === g.winner, lanes };
}

/** Every game of the given nights, oldest first, and how many couldn't be rated. */
export function rateGames(nights: readonly StatNight[], rated: ReadonlyMap<string, Player>, drop: number): { games: RatedGame[]; skipped: number } {
  const games: RatedGame[] = [];
  let skipped = 0;
  for (const n of [...nights].sort((a, b) => a.date.localeCompare(b.date))) {
    for (const g of [...n.games].sort((a, b) => a.game - b.game)) {
      const r = rateGame(n.date, g, rated, drop);
      if (r) games.push(r);
      else skipped++;
    }
  }
  return { games, skipped };
}

export interface FairnessSummary {
  games: number;
  /** Games with a favourite (gap of CLOSE_GAP or more). */
  called: number;
  /** How many of those the favourite won. */
  favouriteWon: number;
  /** Mean gap over all rated games (0 when there are none). */
  averageGap: number;
}

/** How close the teams were overall, and how often the favourite won. */
export function fairness(games: readonly RatedGame[]): FairnessSummary {
  return {
    games: games.length,
    called: games.filter((g) => g.favourite !== null).length,
    favouriteWon: games.filter((g) => g.favouriteWon === true).length,
    averageGap: games.length ? games.reduce((sum, g) => sum + g.gap, 0) / games.length : 0,
  };
}

/** Each player's average rating edge over their lane opponent (own rating in the role minus the opponent's), over the given games; with a role, only their games in that role. */
export function laneEdges(games: readonly RatedGame[], role: Role | null = null): Map<string, { games: number; edge: number }> {
  const totals = new Map<string, { games: number; sum: number }>();
  const add = (name: string, edge: number) => {
    const t = totals.get(name) ?? { games: 0, sum: 0 };
    totals.set(name, { games: t.games + 1, sum: t.sum + edge });
  };
  for (const g of games) {
    for (const r of role ? [role] : ROLES) {
      const lane = g.lanes[r];
      add(lane.bluePlayer, lane.blue - lane.red);
      add(lane.redPlayer, lane.red - lane.blue);
    }
  }
  return new Map([...totals].map(([name, t]) => [name, { games: t.games, edge: t.sum / t.games }]));
}
