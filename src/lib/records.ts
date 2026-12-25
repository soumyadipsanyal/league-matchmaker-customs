/**
 * Today's match record: the games the organiser saved (names, roles and who
 * sat out), kept in src/data/match-records.json in the repo. Shown in Match
 * history, and used by "Use today's match record" so later teams that day
 * carry on from them: nobody sits out twice running, sit-outs stay fair
 * across the night, and nobody is off their main role twice running.
 */
import { ROLES, isRole, type Role } from './roles.ts';
import type { StatsFile } from './stats.ts';
import type { TeamsGame } from './teams.ts';

export interface RecordPlacement {
  name: string;
  role: Role;
}

export interface RecordGame {
  /** In role order: top, jg, mid, adc, sp. */
  blue: RecordPlacement[];
  red: RecordPlacement[];
  out: string[];
}

export interface RecordNight {
  /** YYYY-MM-DD */
  date: string;
  games: RecordGame[];
  /** The organiser pressed "All matches done": no more games tonight. */
  done?: boolean;
  /** How many times a saved game has been corrected since. Between two copies of a night, the one with more is the later one. */
  fixes?: number;
}

export interface RecordsFile {
  nights: RecordNight[];
}

export const emptyRecords = (): RecordsFile => ({ nights: [] });

/**
 * The date a game belongs to, in the player's own time zone. Games before
 * 6 am count for the night before, so a late Thursday stays on Thursday.
 */
export function nightDate(now: Date = new Date()): string {
  const d = new Date(now.getTime() - 6 * 60 * 60 * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Whole days from one YYYY-MM-DD date to another. */
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

const latestNight = (file: RecordsFile): RecordNight | undefined => [...file.nights].sort((a, b) => a.date.localeCompare(b.date)).at(-1);

/**
 * The night games are being saved to. The latest night stays open, however
 * late it gets, until the organiser presses "All matches done" (or it's more
 * than a day old, in case they forgot). Otherwise a new night starts, dated by
 * nightDate().
 */
export function currentNight(file: RecordsFile, now: Date = new Date()): string {
  const latest = latestNight(file);
  const fresh = nightDate(now);
  // Within a day either way (a device a little ahead or behind on the date still carries on tonight).
  if (latest && !latest.done && Math.abs(daysBetween(latest.date, fresh)) <= 1) return latest.date;
  return fresh;
}

/** The latest night, if the organiser marked it done in the last day or so (for the "all matches done" notice). */
export function recentlyFinished(file: RecordsFile, now: Date = new Date()): RecordNight | null {
  const latest = latestNight(file);
  if (!latest?.done) return null;
  return Math.abs(daysBetween(latest.date, nightDate(now))) <= 1 ? latest : null;
}

/** Marks a night done (or reopens it). Unknown nights are left alone. */
export function setDone(file: RecordsFile, date: string, done: boolean): { file: RecordsFile; changed: boolean } {
  const night = file.nights.find((n) => n.date === date);
  if (!night || (night.done === true) === done) return { file, changed: false };
  return { file: { nights: file.nights.map((n) => (n.date === date ? { ...n, done } : n)) }, changed: true };
}

export function toRecordGame(g: TeamsGame): RecordGame {
  const side = (s: TeamsGame['blue']) => s.map((p) => ({ name: p.name, role: p.role }));
  return { blue: side(g.blue), red: side(g.red), out: [...g.out].sort((a, b) => a.localeCompare(b)) };
}

/** Same teams and roles, either side. */
export function recordKey(g: RecordGame): string {
  const side = (s: RecordPlacement[]) => s.map((p) => `${p.role}:${p.name}`).join(' ');
  return [side(g.blue), side(g.red)].sort().join(' v ');
}

/** Adds a game to a night (creating the night). Returns the new file and the game's number. */
export function addGame(file: RecordsFile, date: string, game: RecordGame): { file: RecordsFile; number: number; already: boolean } {
  const nights = file.nights.map((n) => ({ ...n, games: [...n.games] }));
  let night = nights.find((n) => n.date === date);
  if (!night) {
    night = { date, games: [] };
    nights.push(night);
    nights.sort((a, b) => a.date.localeCompare(b.date));
  }
  const at = night.games.findIndex((g) => recordKey(g) === recordKey(game));
  if (at >= 0) return { file: { nights }, number: at + 1, already: true };
  night.games.push(game);
  // Saving another game means the night isn't over after all.
  if (night.done) night.done = false;
  return { file: { nights }, number: night.games.length, already: false };
}

/**
 * Puts a corrected lineup in place of a saved game, found by the lineup it was
 * saved with (its recordKey). Nothing changes if the new lineup is in that
 * night's record already. Null if neither is.
 */
export function replaceGame(file: RecordsFile, date: string, was: string, game: RecordGame): { file: RecordsFile; number: number; changed: boolean } | null {
  const night = file.nights.find((n) => n.date === date);
  const keys = night?.games.map(recordKey) ?? [];
  const already = keys.indexOf(recordKey(game));
  if (already >= 0) return { file, number: already + 1, changed: false };
  const at = keys.indexOf(was);
  if (!night || at < 0) return null;
  const fixed: RecordNight = { ...night, games: night.games.map((g, i) => (i === at ? game : g)), fixes: (night.fixes ?? 0) + 1 };
  return { file: { nights: file.nights.map((n) => (n === night ? fixed : n)) }, number: at + 1, changed: true };
}

/**
 * Joins two copies of the records (e.g. the site's and this device's), keeping
 * each game once. Where the second copy says whether a night is done, it wins.
 * If only one copy of a night has a game's correction, that copy is the later
 * one and counts as it stands: joining them would bring the old lineup back.
 */
export function mergeRecords(a: RecordsFile, b: RecordsFile): RecordsFile {
  let out: RecordsFile = { nights: a.nights.map((n) => ({ ...n, games: [...n.games] })) };
  for (const n of b.nights) {
    const newer = (n.fixes ?? 0) - (out.nights.find((x) => x.date === n.date)?.fixes ?? 0);
    if (newer > 0) out = { nights: [...out.nights.filter((x) => x.date !== n.date), { ...n, games: [...n.games] }].sort((x, y) => x.date.localeCompare(y.date)) };
    if (newer !== 0) continue;
    for (const g of n.games) out = addGame(out, n.date, g).file;
    if (typeof n.done === 'boolean') {
      if (!out.nights.some((x) => x.date === n.date)) out = { nights: [...out.nights, { date: n.date, games: [] }].sort((x, y) => x.date.localeCompare(y.date)) };
      out = { nights: out.nights.map((x) => (x.date === n.date ? { ...x, done: n.done } : x)) };
    }
  }
  return out;
}

/** Sit-outs on nights that weren't saved game by game (src/data/sitout-history.json). */
export interface SitOutHistory {
  nights: { date: string; satOut: Record<string, number> }[];
}

/**
 * How often each player has sat out on nights before tonight: every saved
 * game's sit-outs, plus nights typed into the sit-out history by hand (unless
 * that night was saved after all, so it isn't counted twice).
 */
export function pastSitOuts(file: RecordsFile, history: SitOutHistory, tonight: string): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (name: string, c: number) => (out[name] = (out[name] ?? 0) + c);
  const saved = new Set<string>();
  for (const night of file.nights) {
    if (night.date === tonight || night.games.length === 0) continue;
    saved.add(night.date);
    for (const g of night.games) for (const name of g.out) add(name, 1);
  }
  for (const night of history.nights) {
    if (night.date === tonight || saved.has(night.date)) continue;
    for (const [name, c] of Object.entries(night.satOut)) add(name, c);
  }
  return out;
}

/** Problems with the sit-out history file (empty = fine). */
export function validateSitOutHistory(data: unknown, names: ReadonlySet<string>): string[] {
  const errs: string[] = [];
  const f = data as SitOutHistory;
  if (!f || typeof f !== 'object' || !Array.isArray(f.nights)) return ['The sit-out history needs a "nights" list.'];
  f.nights.forEach((n, i) => {
    const at = `Night ${i + 1}${n?.date ? ` (${n.date})` : ''}`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(n?.date ?? '')) errs.push(`${at}: "date" must look like 2026-11-26.`);
    if (!n?.satOut || typeof n.satOut !== 'object') {
      errs.push(`${at}: needs "satOut", e.g. {"Ere": 1}.`);
      return;
    }
    for (const [name, c] of Object.entries(n.satOut)) {
      if (!names.has(name)) errs.push(`${at}: "${name}" isn't on the roster.`);
      if (!Number.isInteger(c) || c < 1) errs.push(`${at}: ${name}'s sit-outs must be a whole number, 1 or more.`);
    }
  });
  return errs;
}

/** One game we know about. `out` is null when the night was only typed in from the scoreboards. */
export interface KnownGame {
  date: string;
  placements: RecordPlacement[];
  out: string[] | null;
}

/**
 * Every game we know about, oldest first: games saved with the Save button,
 * plus nights only typed in from the post-game scoreboards (Stats), which say
 * who played where but not who sat out.
 */
export function knownGames(records: RecordsFile, stats: StatsFile): KnownGame[] {
  const saved = new Set(records.nights.filter((n) => n.games.length).map((n) => n.date));
  const out: KnownGame[] = [];
  for (const n of records.nights) for (const g of n.games) out.push({ date: n.date, placements: [...g.blue, ...g.red], out: g.out });
  for (const n of stats.nights) {
    if (saved.has(n.date)) continue;
    for (const g of [...n.games].sort((a, b) => a.game - b.game)) {
      const placements = [...g.blue, ...g.red].flatMap((l) => (l.role ? [{ name: l.player, role: l.role }] : []));
      out.push({ date: n.date, placements, out: null });
    }
  }
  // Stable: games within a night keep their order.
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** How many recent nights (tonight included) count towards "the same off-role again". */
export const RECENT_NIGHTS = 4;

export interface PlayerHistory {
  /** Off their main role in the last game they played (sat-out games and games they missed don't change that): owed it next. */
  owed: string[];
  /** Sat out the last game they were at, however many games they missed since: they play next. */
  lastOut: string[];
  /** How often each player was put in each off-role over the last few nights. */
  offRoles: Record<string, Partial<Record<Role, number>>>;
}

/** What each player's own past games mean for the next teams. `mains` is each player's main roles. */
export function playerHistory(games: readonly KnownGame[], mains: ReadonlyMap<string, readonly Role[]>, recentNights = RECENT_NIGHTS): PlayerHistory {
  const lastPlayedOff = new Map<string, boolean>();
  const lastWasOut = new Map<string, boolean>();
  const recent = new Set([...new Set(games.map((g) => g.date))].sort().slice(-recentNights));
  const offRoles: PlayerHistory['offRoles'] = {};
  for (const g of games) {
    for (const p of g.placements) {
      const m = mains.get(p.name);
      const off = m !== undefined && m.length > 0 && !m.includes(p.role);
      lastPlayedOff.set(p.name, off);
      lastWasOut.set(p.name, false);
      if (off && recent.has(g.date)) {
        const r = (offRoles[p.name] ??= {});
        r[p.role] = (r[p.role] ?? 0) + 1;
      }
    }
    for (const name of g.out ?? []) lastWasOut.set(name, true);
  }
  const yes = (m: Map<string, boolean>) => [...m].filter(([, v]) => v).map(([n]) => n).sort((a, b) => a.localeCompare(b));
  return { owed: yes(lastPlayedOff), lastOut: yes(lastWasOut), offRoles };
}

export interface NightState {
  games: number;
  /** Games each player sat out. */
  satOut: Record<string, number>;
  /** Who sat out the last game. */
  lastOut: string[];
  /** Off their main role in the last game they played. */
  owed: string[];
}

/** What a night's saved games mean for the next teams. `mains` is each player's main roles. */
export function nightState(night: RecordNight | undefined, mains: ReadonlyMap<string, readonly Role[]>): NightState {
  const games = night?.games ?? [];
  const satOut: Record<string, number> = {};
  const lastRole = new Map<string, Role>();
  for (const g of games) {
    for (const n of g.out) satOut[n] = (satOut[n] ?? 0) + 1;
    for (const p of [...g.blue, ...g.red]) lastRole.set(p.name, p.role);
  }
  const owed = [...lastRole]
    .filter(([name, role]) => {
      const m = mains.get(name);
      return m !== undefined && m.length > 0 && !m.includes(role);
    })
    .map(([name]) => name)
    .sort((a, b) => a.localeCompare(b));
  return { games: games.length, satOut, lastOut: games.length ? [...games[games.length - 1].out] : [], owed };
}

/** Problems with a records file, as readable messages (empty = fine). */
export function validateRecords(data: unknown): string[] {
  const errs: string[] = [];
  const f = data as RecordsFile;
  if (!f || typeof f !== 'object' || !Array.isArray(f.nights)) return ['The records file needs a "nights" list.'];
  f.nights.forEach((n, i) => {
    const at = `Night ${i + 1}${n?.date ? ` (${n.date})` : ''}`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(n?.date ?? '')) errs.push(`${at}: "date" must look like 2026-11-27.`);
    if (n?.done !== undefined && typeof n.done !== 'boolean') errs.push(`${at}: "done" must be true or false.`);
    if (n?.fixes !== undefined && !(Number.isInteger(n.fixes) && n.fixes > 0)) errs.push(`${at}: "fixes" must be a whole number, 1 or more.`);
    if (!Array.isArray(n?.games)) {
      errs.push(`${at}: needs a "games" list.`);
      return;
    }
    n.games.forEach((g, j) => {
      const gt = `${at}, game ${j + 1}`;
      for (const side of ['blue', 'red'] as const) {
        const s = g?.[side];
        if (!Array.isArray(s) || s.length !== 5) {
          errs.push(`${gt}: ${side} needs 5 players.`);
          continue;
        }
        s.forEach((p, k) => {
          if (!p || typeof p.name !== 'string' || !p.name) errs.push(`${gt}: ${side} ${k + 1} needs a name.`);
          if (!isRole(p?.role) || p.role !== ROLES[k]) errs.push(`${gt}: ${side} ${k + 1} should be ${ROLES[k]}.`);
        });
      }
      if (!Array.isArray(g?.out) || !g.out.every((x) => typeof x === 'string')) errs.push(`${gt}: "out" must be a list of names.`);
    });
  });
  return errs;
}
