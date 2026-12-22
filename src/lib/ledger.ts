/**
 * The fairness ledger and the sit-out outlook: what the team maker already
 * works from, laid out so the organiser can see it. The ledger says how often
 * each player has played, sat out and been moved off their main role; the
 * outlook says who is in line to sit out the next game. Both only describe the
 * rules in records.ts and engine/rotation.ts; neither changes them.
 */
import { sitOutsPerGame } from '../engine/rotation.ts';
import { knownGames, pastSitOuts, playerHistory, type KnownGame, type RecordsFile, type SitOutHistory } from './records.ts';
import type { Role } from './roles.ts';
import type { PublicPlayer } from './roster.ts';
import type { StatsFile } from './stats.ts';

export interface LedgerRow {
  name: string;
  /** Nights they were at: played or sat out at least one game. */
  nights: number;
  /** Games played. */
  games: number;
  /** Games sat out, typed-in sit-out history included. */
  satOut: number;
  /** Games on a main role / on a secondary role / on any other role. These three add up to `games`. */
  main: number;
  secondary: number;
  offRole: number;
  /** How often they've played each role that isn't one of their mains, over every known game. */
  offMainRoles: Partial<Record<Role, number>>;
  /** The same over the last RECENT_NIGHTS nights: exactly what the team maker counts (playerHistory().offRoles). */
  recentOffMain: Partial<Record<Role, number>>;
  /** The last night they were at, YYYY-MM-DD. */
  lastNight: string | null;
  /** Their own last game: the role they played, or 'out' if they sat it out. Null if they've never been at a game. */
  last: { date: string; role: Role | 'out' } | null;
  /** Off their main role in the last game they played: first in line for a main role next time. */
  owed: boolean;
  /** Sat out their own last game: they play the next one. */
  playsNext: boolean;
}

/**
 * Night -> everyone who was at it, oldest night first. Typed-in sit-outs only
 * count for nights with no saved games, as in pastSitOuts().
 */
function nightsAttended(games: readonly KnownGame[], records: RecordsFile, sitOuts: SitOutHistory): Map<string, Set<string>> {
  const nights = new Map<string, Set<string>>();
  const add = (date: string, name: string) => {
    const at = nights.get(date);
    if (at) at.add(name);
    else nights.set(date, new Set([name]));
  };
  for (const g of games) {
    for (const p of g.placements) add(g.date, p.name);
    for (const name of g.out ?? []) add(g.date, name);
  }
  const saved = new Set(records.nights.filter((n) => n.games.length).map((n) => n.date));
  for (const n of sitOuts.nights) {
    if (saved.has(n.date)) continue;
    for (const [name, c] of Object.entries(n.satOut)) if (c > 0) add(n.date, name);
  }
  return new Map([...nights].sort(([a], [b]) => a.localeCompare(b)));
}

/** One row per roster player, in roster order. */
export function ledger(records: RecordsFile, stats: StatsFile, sitOuts: SitOutHistory, players: readonly PublicPlayer[]): LedgerRow[] {
  const games = knownGames(records, stats);
  const mains = new Map(players.map((p) => [p.name, p.mains]));
  const recent = playerHistory(games, mains);
  // The same count with no limit on how far back it looks.
  const ever = playerHistory(games, mains, Infinity);
  const owed = new Set(recent.owed);
  const lastOut = new Set(recent.lastOut);
  // No night is "tonight" here, so every night counts.
  const satOut = pastSitOuts(records, sitOuts, '');

  const rows = new Map<string, LedgerRow>();
  for (const { name } of players) {
    rows.set(name, {
      name,
      nights: 0,
      games: 0,
      satOut: satOut[name] ?? 0,
      main: 0,
      secondary: 0,
      offRole: 0,
      offMainRoles: ever.offRoles[name] ?? {},
      recentOffMain: recent.offRoles[name] ?? {},
      lastNight: null,
      last: null,
      owed: owed.has(name),
      playsNext: lastOut.has(name),
    });
  }

  const byName = new Map(players.map((p) => [p.name, p]));
  for (const g of games) {
    for (const { name, role } of g.placements) {
      const row = rows.get(name);
      const player = byName.get(name);
      if (!row || !player) continue;
      row.games++;
      // With no main roles set, nothing counts as off their main role.
      if (player.mains.length === 0 || player.mains.includes(role)) row.main++;
      else if (player.secondary?.includes(role)) row.secondary++;
      else row.offRole++;
      row.last = { date: g.date, role };
    }
    for (const name of g.out ?? []) {
      const row = rows.get(name);
      if (row) row.last = { date: g.date, role: 'out' };
    }
  }

  for (const [date, names] of nightsAttended(games, records, sitOuts)) {
    for (const name of names) {
      const row = rows.get(name);
      if (!row) continue;
      row.nights++;
      row.lastNight = date;
    }
  }
  return [...rows.values()];
}

/** Who was at each night (played or sat out), newest night first; names in roster order where known, then any others A to Z. */
export function attendance(
  records: RecordsFile,
  stats: StatsFile,
  sitOuts: SitOutHistory,
  players: readonly PublicPlayer[],
): { date: string; names: string[] }[] {
  const place = new Map(players.map((p, i) => [p.name, i]));
  const at = (name: string) => place.get(name) ?? players.length;
  return [...nightsAttended(knownGames(records, stats), records, sitOuts)]
    .map(([date, names]) => ({ date, names: [...names].sort((a, b) => at(a) - at(b) || a.localeCompare(b)) }))
    .reverse();
}

export interface SitOutOutlook {
  /** How many sit out each game (0 = everyone plays). */
  perGame: number;
  /** Certain to sit out the next game. */
  certain: string[];
  /** The remaining places are drawn from these, each with an equal chance. Empty when `draw` is 0. */
  drawnFrom: string[];
  /** How many of `drawnFrom` will sit out. */
  draw: number;
  /** Can't sit out the next game: they sat out their own last game. Empty when that rule can't be kept. */
  safe: string[];
  /** Everyone in the pool, the most likely to sit out first: by `tonight` then `past`, then name. */
  order: { name: string; past: number; tonight: number; safe: boolean }[];
}

/**
 * Who is in line to sit out the next game made.
 * `past`: sit-outs on earlier nights (pastSitOuts). `tonight`: games already sat out tonight and who sat out their own last game, when they count.
 *
 * This is game 1 of scheduleFromOrder() with an order from drawSitOrder(), with
 * the random draw left open: players level on both counts are taken together
 * while they all fit, and the group that doesn't fit is the draw.
 */
export function sitOutOutlook(
  names: readonly string[],
  past: Readonly<Record<string, number>>,
  tonight?: { satOut: Readonly<Record<string, number>>; lastOut: readonly string[] },
): SitOutOutlook {
  const perGame = sitOutsPerGame(names.length);
  const lastOut = new Set(tonight?.lastOut);
  const rested = names.filter((n) => lastOut.has(n));
  // Playing again after sitting out comes first, as long as enough others are left to sit out.
  const safe = new Set(perGame > 0 && names.length - rested.length >= perGame ? rested : []);

  type Entry = SitOutOutlook['order'][number];
  const byCounts = (a: Entry, b: Entry) => a.tonight - b.tonight || a.past - b.past;
  const order = names
    .map((name): Entry => ({ name, past: past[name] ?? 0, tonight: tonight?.satOut[name] ?? 0, safe: safe.has(name) }))
    .sort((a, b) => byCounts(a, b) || a.name.localeCompare(b.name));
  if (perGame === 0) return { perGame, certain: [], drawnFrom: [], draw: 0, safe: [], order };

  const line = order.filter((e) => !e.safe);
  // The last player to fit, and whether anyone level with them doesn't.
  const cut = line[perGame - 1];
  const next = line.at(perGame);
  const split = next !== undefined && byCounts(cut, next) === 0;
  const certain = new Set((split ? line.filter((e) => byCounts(e, cut) < 0) : line.slice(0, perGame)).map((e) => e.name));
  const drawn = new Set(split ? line.filter((e) => byCounts(e, cut) === 0).map((e) => e.name) : []);
  return {
    perGame,
    certain: names.filter((n) => certain.has(n)),
    drawnFrom: names.filter((n) => drawn.has(n)),
    draw: perGame - certain.size,
    safe: names.filter((n) => safe.has(n)),
    order,
  };
}
