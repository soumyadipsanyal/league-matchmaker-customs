/**
 * How stats are written out, shared by the Stats tables, a player's page and
 * Match history, so a number reads the same wherever it appears.
 */
import type { RecordKey } from './stats.ts';

/** Turns a stat into text; unknowns show as a dash. */
export type Fmt = (v: number | null) => string;
export const pct: Fmt = (v) => (v === null ? '–' : `${Math.round(v * 100)}%`);
export const dec1: Fmt = (v) => (v === null ? '–' : v.toFixed(1));
export const dec2: Fmt = (v) => (v === null ? '–' : v.toFixed(2));
export const int: Fmt = (v) => (v === null ? '–' : String(Math.round(v)));
export const thou: Fmt = (v) => (v === null ? '–' : Math.round(v).toLocaleString('en-GB'));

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
