/**
 * Which stats there are and how they're written out, shared by the Stats
 * tables, a player's page and Match history, so a number reads the same
 * wherever it appears.
 */
import type { PlayerRow, Rates, RecordKey } from './stats.ts';

/** Turns a stat into text; unknowns show as a dash. */
export type Fmt = (v: number | null) => string;
export const pct: Fmt = (v) => (v === null ? '–' : `${Math.round(v * 100)}%`);
export const dec1: Fmt = (v) => (v === null ? '–' : v.toFixed(1));
export const dec2: Fmt = (v) => (v === null ? '–' : v.toFixed(2));
export const int: Fmt = (v) => (v === null ? '–' : String(Math.round(v)));
export const thou: Fmt = (v) => (v === null ? '–' : Math.round(v).toLocaleString('en-GB'));

/** One column of a stats table. */
export interface Col<R> {
  key: string;
  label: string;
  title: string;
  value: (r: R) => number | string | null;
  fmt?: Fmt;
}

/** What a column shows for a row, as text. */
export function cellText<R>(c: Col<R>, r: R): string {
  const v = c.value(r);
  return typeof v === 'string' ? v : (c.fmt ?? String)(v);
}

/** Every stat kept for a player: the Stats tab's full version and the player's own page both show all of these. */
export const PLAYER_COLS: Col<PlayerRow>[] = [
  { key: 'games', label: 'Games', title: 'Games played', value: (r) => r.games, fmt: int },
  { key: 'winRate', label: 'Win rate', title: 'Share of games won', value: (r) => r.winRate, fmt: pct },
  { key: 'kda', label: 'KDA', title: '(Kills + assists) ÷ deaths, over all games', value: (r) => r.kda, fmt: dec1 },
  { key: 'avgK', label: 'Avg kills', title: 'Kills per game', value: (r) => r.avgK, fmt: dec1 },
  { key: 'avgD', label: 'Avg deaths', title: 'Deaths per game', value: (r) => r.avgD, fmt: dec1 },
  { key: 'avgA', label: 'Avg assists', title: 'Assists per game', value: (r) => r.avgA, fmt: dec1 },
  { key: 'csm', label: 'CSM', title: 'Creep score per minute', value: (r) => r.csm, fmt: dec1 },
  { key: 'gpm', label: 'GPM', title: 'Gold per minute', value: (r) => r.gpm, fmt: int },
  { key: 'kp', label: 'KP%', title: "Kill participation: kills + assists as a share of the team's kills", value: (r) => r.kp, fmt: pct },
  { key: 'dmgShare', label: 'DMG%', title: "Share of the team's damage to champions", value: (r) => r.dmgShare, fmt: pct },
  { key: 'goldShare', label: 'Gold%', title: "Share of the team's gold", value: (r) => r.goldShare, fmt: pct },
  { key: 'dtShare', label: 'DT%', title: "Share of the team's damage taken", value: (r) => r.dtShare, fmt: pct },
  { key: 'dpm', label: 'DPM', title: 'Damage to champions per minute', value: (r) => r.dpm, fmt: int },
  { key: 'turretDmg', label: 'Turret dmg', title: 'Average damage to turrets per game', value: (r) => r.turretDmg, fmt: thou },
  { key: 'vspm', label: 'VSPM', title: 'Vision score per minute', value: (r) => r.vspm, fmt: dec2 },
  { key: 'firstBloods', label: 'FB', title: 'First blood kills', value: (r) => r.firstBloods, fmt: int },
  { key: 'quadras', label: 'Quadras', title: 'Games where their biggest multi-kill was a quadra kill', value: (r) => r.quadras, fmt: int },
  { key: 'pentas', label: 'Pentas', title: 'Games where they got a penta kill', value: (r) => r.pentas, fmt: int },
];

/** What a jungler's team took, per game: extra stats for games played as jungle. */
export const OBJECTIVE_COLS: Col<Rates>[] = [
  { key: 'drakesPg', label: 'Drakes', title: 'Elemental drakes their team took per game (Elder not included)', value: (r) => r.drakesPg, fmt: dec1 },
  { key: 'grubsPg', label: 'Grubs', title: 'Void grubs their team took per game', value: (r) => r.grubsPg, fmt: dec1 },
  { key: 'heraldsPg', label: 'Heralds', title: 'Rift Heralds their team took per game', value: (r) => r.heraldsPg, fmt: dec1 },
  { key: 'baronsPg', label: 'Barons', title: 'Barons their team took per game', value: (r) => r.baronsPg, fmt: dec1 },
  { key: 'eldersPg', label: 'Elders', title: 'Elder dragons their team took per game', value: (r) => r.eldersPg, fmt: dec1 },
];

/** How each single-game record is named and shown. */
export const RECORD_INFO: Record<RecordKey, { label: string; fmt: Fmt }> = {
  kda: { label: 'Highest KDA', fmt: dec1 },
  kills: { label: 'Most kills', fmt: int },
  deaths: { label: 'Most deaths', fmt: int },
  assists: { label: 'Most assists', fmt: int },
  csm: { label: 'Highest CSM', fmt: dec1 },
  gpm: { label: 'Highest GPM', fmt: int },
  kp: { label: 'Highest KP%', fmt: pct },
  dmgShare: { label: 'Highest DMG%', fmt: pct },
  goldShare: { label: 'Highest Gold%', fmt: pct },
  dtShare: { label: 'Highest DT%', fmt: pct },
  dpm: { label: 'Highest DPM', fmt: int },
  turretDmg: { label: 'Most turret damage', fmt: thou },
  vspm: { label: 'Highest VSPM', fmt: dec2 },
  penta: { label: 'Penta kill', fmt: int },
};
