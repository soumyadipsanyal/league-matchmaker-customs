/**
 * A performance score for every player in every recorded game, worked out
 * from the scoreboards alone. Each game is compared with every other recorded
 * game played in the same role, so supports are measured against supports.
 *
 * The comparison uses standings (what share of those games did it beat?)
 * rather than raw distances: they stay sensible with few games, and one freak
 * number can't throw them. Because every game counts, a score shifts a little
 * as nights are added.
 */
import type { Role } from './roles.ts';
import { minutesOf, type StatGame, type StatLine, type StatNight } from './stats.ts';

export const SCORE_PARTS = ['kda', 'kp', 'dmgShare', 'goldShare', 'csm', 'deaths', 'vspm'] as const;
export type ScorePart = (typeof SCORE_PARTS)[number];

const CARRY_PARTS = ['kda', 'kp', 'dmgShare', 'goldShare', 'csm', 'deaths'] as const satisfies readonly ScorePart[];

/** The parts that count in each role. */
export const ROLE_PARTS: Record<Role, readonly ScorePart[]> = {
  top: CARRY_PARTS,
  jg: CARRY_PARTS,
  mid: CARRY_PARTS,
  adc: CARRY_PARTS,
  sp: ['kda', 'kp', 'vspm', 'deaths'],
};

export interface ScoredLine {
  /** The night, YYYY-MM-DD. */
  date: string;
  game: number;
  side: 'blue' | 'red';
  won: boolean;
  /** Length of the game; NaN if the duration can't be read. */
  minutes: number;
  line: StatLine;
  team: StatLine[];
  /** The other team's player in the same role; null when roles aren't recorded. */
  opponent: StatLine | null;
  /** Each part's raw value (deaths = deaths per minute); null when unknown. Filled for every part, whatever the role. */
  values: Record<ScorePart, number | null>;
  /** Where each counted part stands among every recorded game in the same role: 0–1, higher is better (deaths already flipped). Only the role's parts, and only those that are known. */
  parts: Partial<Record<ScorePart, number>>;
  /** 0–100: the mean of `parts` × 100. Null when the role isn't recorded or no part is known. */
  score: number | null;
  /** Theirs minus the lane opponent's, at the end of the game; null without an opponent (dmg also null unless both are recorded). */
  goldDiff: number | null;
  csDiff: number | null;
  dmgDiff: number | null;
}

/** Numbers this close count as equal, so rounding noise never splits a tie. */
const SAME = 1e-9;
/** Sorts high to low, treating near-equal numbers as a tie. */
const highFirst = (a: number, b: number): number => (Math.abs(a - b) <= SAME ? 0 : b - a);

const sum = (xs: readonly number[]): number => xs.reduce((s, x) => s + x, 0);
/** Plain average; null for an empty list. */
const mean = (xs: readonly number[]): number | null => (xs.length ? sum(xs) / xs.length : null);

function rawValues(line: StatLine, team: readonly StatLine[], minutes: number): Record<ScorePart, number | null> {
  const kills = sum(team.map((l) => l.k));
  const gold = sum(team.map((l) => l.gold));
  const damage = team.map((l) => l.dmg).filter((d) => typeof d === 'number');
  // A damage share only means something when the whole team's damage is known.
  const teamDmg = damage.length === team.length ? sum(damage) : 0;
  const perMinute = (v: number | null | undefined) => (typeof v === 'number' && minutes > 0 ? v / minutes : null);
  return {
    kda: (line.k + line.a) / Math.max(1, line.d),
    kp: kills > 0 ? (line.k + line.a) / kills : null,
    dmgShare: typeof line.dmg === 'number' && teamDmg > 0 ? line.dmg / teamDmg : null,
    goldShare: gold > 0 ? line.gold / gold : null,
    csm: perMinute(line.cs),
    deaths: perMinute(line.d),
    vspm: perMinute(line.vision),
  };
}

/**
 * Where a value stands in its pool, 0–1: the share it beats, with ties
 * (itself included) counting half. Alone in the pool it gets 0.5, and the
 * average over any pool is 0.5.
 */
function standing(v: number, pool: readonly number[]): number {
  let below = 0;
  let equal = 0;
  for (const x of pool) {
    if (Math.abs(x - v) <= SAME) equal++;
    else if (x < v) below++;
  }
  return (below + 0.5 * equal) / pool.length;
}

/** One game's ten lines with everything that needs only that game; standings and scores come later. */
function gameLines(date: string, g: StatGame): ScoredLine[] {
  const minutes = minutesOf(g.duration);
  return (['blue', 'red'] as const).flatMap((side) => {
    const team = g[side];
    const others = g[side === 'blue' ? 'red' : 'blue'];
    return team.map((line): ScoredLine => {
      const sameRole = line.role ? others.filter((l) => l.role === line.role) : [];
      const opponent = sameRole.length === 1 ? sameRole[0] : null;
      return {
        date,
        game: g.game,
        side,
        won: g.winner === side,
        minutes,
        line,
        team,
        opponent,
        values: rawValues(line, team, minutes),
        parts: {},
        score: null,
        goldDiff: opponent ? line.gold - opponent.gold : null,
        csDiff: opponent ? line.cs - opponent.cs : null,
        dmgDiff: opponent && typeof line.dmg === 'number' && typeof opponent.dmg === 'number' ? line.dmg - opponent.dmg : null,
      };
    });
  });
}

/**
 * Every player's line in every recorded game, oldest first (night, then game
 * number, blue before red, file order within a team).
 *
 * Always pass every night: the standings compare against all of them, so a
 * game's score stays the same whatever a screen shows. Filter afterwards, in
 * rankPlayers.
 */
export function scoreLines(nights: readonly StatNight[]): ScoredLine[] {
  const lines = [...nights]
    .sort((a, b) => a.date.localeCompare(b.date))
    .flatMap((n) => [...n.games].sort((a, b) => a.game - b.game).flatMap((g) => gameLines(n.date, g)));

  for (const role of Object.keys(ROLE_PARTS) as Role[]) {
    const inRole = lines.filter((l) => l.line.role === role);
    for (const part of ROLE_PARTS[role]) {
      const pool = inRole.map((l) => l.values[part]).filter((v) => v !== null);
      for (const l of inRole) {
        const v = l.values[part];
        if (v === null) continue;
        const s = standing(v, pool);
        // Fewer deaths is better.
        l.parts[part] = part === 'deaths' ? 1 - s : s;
      }
    }
    for (const l of inRole) {
      const m = mean(Object.values(l.parts));
      l.score = m === null ? null : m * 100;
    }
  }
  return lines;
}

/** Games' worth of "average" mixed into a player's score, so a single great night doesn't top the table. */
export const STEADY_GAMES = 2;
/** An average pulled towards 50 while games are few: 50 + (mean − 50) × games ÷ (games + STEADY_GAMES). */
export function steadied(mean: number, games: number): number {
  return 50 + ((mean - 50) * games) / (games + STEADY_GAMES);
}

/** A score as shown, always to one decimal ("64.1", "50.0"). Shared ranks go by this text, so show scores with it. */
export function scoreText(score: number): string {
  return (Math.round(score * 10 + SAME) / 10).toFixed(1);
}

export interface ScoreRow {
  player: string;
  /** Scored games in view. */
  games: number;
  wins: number;
  /** Plain average of their game scores. */
  average: number;
  /** The average steadied for few games: what the ranking sorts by. */
  score: number;
  best: ScoredLine;
  worst: ScoredLine;
  /** Mean standing (0–1) in each part, over the games where it counted. */
  parts: Partial<Record<ScorePart, number>>;
  /** Average gold lead over the lane opponent, over the games where it's known; null if none. */
  goldDiff: number | null;
  /** 1 = best. Players whose score shows the same to one decimal share a rank, and the next rank is skipped (1, 2, 2, 4). */
  rank: number;
}

/** A line known to have a score. */
type Scored = ScoredLine & { score: number };

/** One player's row, from their scored lines (at least one, oldest first). The rank is filled in once everyone is sorted. */
function rowFor(player: string, own: readonly Scored[]): ScoreRow {
  const average = sum(own.map((l) => l.score)) / own.length;
  const parts: Partial<Record<ScorePart, number>> = {};
  for (const part of SCORE_PARTS) {
    const m = mean(own.map((l) => l.parts[part]).filter((v) => v !== undefined));
    if (m !== null) parts[part] = m;
  }
  return {
    player,
    games: own.length,
    wins: own.filter((l) => l.won).length,
    average,
    score: steadied(average, own.length),
    // Only a clearly better (or worse) game takes over, so the earliest wins ties.
    best: own.reduce((b, l) => (l.score > b.score + SAME ? l : b)),
    worst: own.reduce((w, l) => (l.score < w.score - SAME ? l : w)),
    parts,
    goldDiff: mean(own.map((l) => l.goldDiff).filter((v) => v !== null)),
    rank: 0,
  };
}

/** Players ranked best first, over the lines that pass the filter (a role and/or a set of nights). Lines without a score are left out. */
export function rankPlayers(lines: readonly ScoredLine[], filter: { role?: Role | null; dates?: ReadonlySet<string> | null } = {}): ScoreRow[] {
  const { role, dates } = filter;
  const byPlayer = new Map<string, Scored[]>();
  for (const l of lines) {
    if (l.score === null || (role && l.line.role !== role) || (dates && !dates.has(l.date))) continue;
    const own = byPlayer.get(l.line.player) ?? [];
    own.push(l as Scored);
    byPlayer.set(l.line.player, own);
  }
  const rows = [...byPlayer]
    .map(([player, own]) => rowFor(player, own))
    .sort((a, b) => highFirst(a.score, b.score) || highFirst(a.average, b.average) || b.games - a.games || a.player.localeCompare(b.player));
  rows.forEach((row, i) => {
    const above = rows[i - 1];
    row.rank = above && scoreText(above.score) === scoreText(row.score) ? above.rank : i + 1;
  });
  return rows;
}
