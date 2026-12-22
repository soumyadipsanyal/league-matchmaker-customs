/**
 * The ratings beside the results, for the Rankings view: who has enough games
 * to be ranked, how the ranking by score compares with the ranking by rating,
 * and the words that go with both. The ratings are secret, so this is only for
 * screens shown once the roster is unlocked.
 */
import { baseRating, roleSteps } from '../engine/rating.ts';
import { fmt, plural } from './format.ts';
import { scoreText } from './performance.ts';
import { CLOSE_GAP, type FairnessSummary, type RatedGame } from './ratingcheck.ts';
import { ROLES, type Role } from './roles.ts';
import type { Player } from './roster.ts';

/** 1 = highest. Values that read the same share a rank, and the next rank is skipped (1, 2, 2, 4). */
function ranksBy<T>(items: readonly T[], value: (x: T) => number, shown: (v: number) => string): Map<T, number> {
  const sorted = [...items].sort((a, b) => value(b) - value(a));
  const out = new Map<T, number>();
  sorted.forEach((x, i) => {
    const above = sorted[i - 1];
    out.set(x, above !== undefined && shown(value(above)) === shown(value(x)) ? out.get(above)! : i + 1);
  });
  return out;
}

/**
 * A player's rating as the Roster shows it: their main rating, or with a role
 * their rating in that role (one-tricks not counted). Null for someone who
 * isn't in the roster or doesn't list the role. With no roles set yet, any
 * role counts as one step off main.
 */
export function shownRating(p: Player | undefined, role: Role | null, drop: number): number | null {
  if (!p) return null;
  if (!role) return p.rating;
  const { steps, unlisted } = roleSteps(p, role);
  return unlisted ? null : baseRating(p, role, steps, false, drop);
}

/** How a ranked player's place by rating compares with their place by score. */
export interface RankCheck {
  ratingRank: number;
  /**
   * Their place by score among the same players. It only differs from their
   * rank in the table when someone ranked has no rating (a guest): leaving
   * those out of both keeps the two places comparable.
   */
  scoreRank: number;
  /** How many players both places are out of. */
  of: number;
  /** ratingRank − scoreRank: positive when the stats place them higher than their rating does. */
  difference: number;
}

export interface CheckedRow<R> {
  row: R;
  /** Rank by score among players with enough games; null for the others. */
  rank: number | null;
  rating: number | null;
  /** Null for anyone unranked or without a rating. */
  check: RankCheck | null;
}

/** Ranked players first, best score first, then those with too few games, also by score. */
export function checkRanks<R extends { player: string; games: number; score: number }>(rows: readonly R[], minGames: number, ratingOf: (player: string) => number | null): CheckedRow<R>[] {
  const all = [...rows].sort((a, b) => b.score - a.score).map((row) => ({ row, rating: ratingOf(row.player) }));
  const ranked = all.filter((x) => x.row.games >= minGames);
  const rated = ranked.filter((x): x is typeof x & { rating: number } => x.rating !== null);
  const ranks = ranksBy(ranked, (x) => x.row.score, scoreText);
  const scoreRanks = ranksBy<(typeof all)[number]>(rated, (x) => x.row.score, scoreText);
  const ratingRanks = ranksBy<(typeof all)[number]>(rated, (x) => x.rating ?? 0, fmt);
  const checked = all.map((x): CheckedRow<R> => {
    const ratingRank = ratingRanks.get(x);
    const scoreRank = scoreRanks.get(x);
    return {
      ...x,
      rank: ranks.get(x) ?? null,
      check: ratingRank === undefined || scoreRank === undefined ? null : { ratingRank, scoreRank, of: rated.length, difference: ratingRank - scoreRank },
    };
  });
  return [...checked.filter((c) => c.rank !== null), ...checked.filter((c) => c.rank === null)];
}

/** 1st, 2nd, 3rd, 4th, 11th, 21st. */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${(teen ? undefined : ['', 'st', 'nd', 'rd'][n % 10]) || 'th'}`;
}

/** "Rated 6th of 14, 3rd on score". */
export function checkText({ ratingRank, scoreRank, of }: RankCheck, rank: number | null): string {
  const text = `Rated ${ordinal(ratingRank)} of ${of}, ${ordinal(scoreRank)} on score`;
  return scoreRank === rank ? text : `${text} (counting only ranked players with a rating)`;
}

/** The role with the largest rating difference between the two lane opponents; null when every lane is level. */
export function biggestLane(g: Pick<RatedGame, 'lanes'>): Role | null {
  let best: Role | null = null;
  let most = 1e-9;
  for (const role of ROLES) {
    const gap = Math.abs(g.lanes[role].blue - g.lanes[role].red);
    // Only a clearly larger gap takes over, so the first lane keeps a tie.
    if (gap > most + 1e-9) {
      best = role;
      most = gap;
    }
  }
  return best;
}

/** The fairness summary in words. */
export function fairnessText({ games, called, favouriteWon, averageGap }: FairnessSummary): string {
  if (games === 0) return 'None of these games could be rated.';
  const close = games - called;
  const within = fmt(CLOSE_GAP);
  const average = `Average gap: ${fmt(averageGap)}.`;
  if (called === 0) {
    const all = games === 1 ? 'the only game was' : `all ${games} games were`;
    return `By today's ratings no game had a favourite: ${all} within ${within} and too close to call. ${average}`;
  }
  const won =
    called === 1
      ? `the higher-rated side ${favouriteWon ? 'won' : 'lost'} the only game that had a favourite`
      : `the higher-rated side won ${favouriteWon} of the ${plural(called, 'game')} that had a favourite`;
  const rest = close === 0 ? `No game was within ${within}.` : `${close} ${close === 1 ? 'was' : 'were'} within ${within} and too close to call.`;
  return `By today's ratings ${won}. ${rest} ${average}`;
}
