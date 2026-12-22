/**
 * Everything the site knows about one player, gathered for their own page.
 * It only collects: the maths is stats.ts (the Stats tables), performance.ts
 * (the score) and ledger.ts (nights, sit-outs and roles), so a number here
 * always agrees with the same number elsewhere.
 *
 * The scores, the rank and what's built on them are worked out for everyone,
 * but only the organiser may see them; the page decides what to show.
 */
import { ledger, type LedgerRow } from './ledger.ts';
import { minGamesForStars } from './medals.ts';
import { rankPlayers, scoreLines, scoreText, type ScoredLine, type ScoreRow } from './performance.ts';
import type { RecordsFile, SitOutHistory } from './records.ts';
import { ROLES, type Role } from './roles.ts';
import type { PublicPlayer } from './roster.ts';
import { aggregate, playerRow, records as gameRecords, type PlayerRow, type RecordHolder, type RecordKey, type StatsFile } from './stats.ts';

export interface ProfileSources {
  stats: StatsFile;
  records: RecordsFile;
  sitOuts: SitOutHistory;
  players: readonly PublicPlayer[];
}

/** One of their games. */
export interface ProfileGame extends ScoredLine {
  /** Their Stats row for this game alone, so a game has every stat their totals have. */
  stats: PlayerRow;
}

/** Their games in one role. */
export interface RoleRow {
  role: Role;
  /** One of their main roles. */
  main: boolean;
  /** The same row the Stats table shows for this role. */
  stats: PlayerRow;
  /** Their score in this role, over these games; null if none could be scored. */
  score: ScoreRow | null;
}

/** Their games on one champion. */
export interface ChampionRow {
  champ: string;
  /** Roles they've played it in, map order. */
  roles: Role[];
  /** Their Stats row over these games, support games included. */
  stats: PlayerRow;
  /** Plain average of the game scores; null if none could be scored. */
  score: number | null;
}

/** Someone they've played with or against. Won and lost are this player's own results. */
export interface CompanyRow {
  name: string;
  games: number;
  won: number;
  lost: number;
}

/** A single-game record they hold, alone or tied. */
export interface HeldRecord {
  key: RecordKey;
  /** True for something that either happened in a game or didn't (a penta), so there's no number to show. */
  flag: boolean;
  value: number;
  /** Their own games that reached it, oldest first. */
  games: RecordHolder[];
  /** Anyone else level with them. */
  sharedWith: string[];
}

export interface PlayerProfile {
  name: string;
  /** Their roster entry; null for a guest. */
  player: PublicPlayer | null;
  /** False when the name is neither on the roster nor in any game. */
  known: boolean;
  /** Their line in every game with a scoreboard, newest first. */
  lines: ProfileGame[];
  /** All roles together, as on Stats (support games counted apart); null with no games. */
  all: PlayerRow | null;
  /** One row per role played, map order. */
  roles: RoleRow[];
  /** Most played first, then A to Z. */
  champions: ChampionRow[];
  /** Most games first, then most won, then A to Z. */
  teammates: CompanyRow[];
  opponents: CompanyRow[];
  held: HeldRecord[];
  /** Their overall score; null if no game could be scored. */
  score: ScoreRow | null;
  /** Their place among everyone with enough games to be ranked; null below that. */
  rank: { place: number; of: number } | null;
  /** Nights, sit-outs and roles. A guest has no main roles, so only the counts mean anything for them. Null for a name nobody has. */
  ledger: LedgerRow | null;
}

/** Everyone who has a page: the roster in its own order, then anyone else in the stats, A to Z. */
export function profileNames(stats: StatsFile, players: readonly PublicPlayer[]): string[] {
  const names = new Set(players.map((p) => p.name));
  const guests = new Set<string>();
  for (const n of stats.nights) {
    for (const g of n.games) {
      for (const l of [...g.blue, ...g.red]) if (!names.has(l.player)) guests.add(l.player);
    }
  }
  return [...names, ...[...guests].sort((a, b) => a.localeCompare(b))];
}

/** A difference with its sign and thousands separators: "+2,680", "−1,076" (a real minus sign), "0"; unknown shows as a dash. */
export function signed(v: number | null): string {
  if (v === null) return '–';
  const n = Math.round(v);
  if (n === 0) return '0';
  return `${n > 0 ? '+' : '−'}${Math.abs(n).toLocaleString('en-GB')}`;
}

/** "1st", "2nd", "3rd", "4th", "11th", "21st". */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const end = teen ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${end}`;
}

/** A line with the Stats row for that one game; it's their own game, so there always is one. */
const withStats = (l: ScoredLine, stats: StatsFile): ProfileGame => ({
  ...l,
  stats: playerRow(stats.nights, l.line.player, (_, date, game) => date === l.date && game === l.game)!,
});

function championRows(name: string, lines: readonly ScoredLine[], stats: StatsFile): ChampionRow[] {
  return [...new Set(lines.map((l) => l.line.champ))]
    .map((champ): ChampionRow => {
      const own = lines.filter((l) => l.line.champ === champ);
      const scores = own.map((l) => l.score).filter((s) => s !== null);
      return {
        champ,
        roles: ROLES.filter((r) => own.some((l) => l.line.role === r)),
        stats: playerRow(stats.nights, name, (line) => line.champ === champ)!,
        score: scores.length ? scores.reduce((s, x) => s + x, 0) / scores.length : null,
      };
    })
    .sort((a, b) => b.stats.games - a.stats.games || a.champ.localeCompare(b.champ));
}

/** Who they've shared a team with and who they've faced, with how it went. */
function company(name: string, own: readonly ScoredLine[], everyone: readonly ScoredLine[]): { teammates: CompanyRow[]; opponents: CompanyRow[] } {
  const gameOf = (l: ScoredLine) => `${l.date} ${l.game}`;
  const mine = new Map(own.map((l) => [gameOf(l), l]));
  const withThem = new Map<string, CompanyRow>();
  const against = new Map<string, CompanyRow>();
  for (const l of everyone) {
    const me = mine.get(gameOf(l));
    const other = l.line.player;
    if (!me || other === name) continue;
    const table = l.side === me.side ? withThem : against;
    const row = table.get(other) ?? { name: other, games: 0, won: 0, lost: 0 };
    row.games++;
    if (me.won) row.won++;
    else row.lost++;
    table.set(other, row);
  }
  const sorted = (m: Map<string, CompanyRow>) => [...m.values()].sort((a, b) => b.games - a.games || b.won - a.won || a.name.localeCompare(b.name));
  return { teammates: sorted(withThem), opponents: sorted(against) };
}

function heldRecords(name: string, stats: StatsFile): HeldRecord[] {
  return gameRecords(stats.nights, null).flatMap((r): HeldRecord[] => {
    const games = r.holders.filter((h) => h.player === name);
    if (r.value === null || games.length === 0) return [];
    const others = new Set(r.holders.map((h) => h.player).filter((p) => p !== name));
    return [{ key: r.key, flag: r.flag, value: r.value, games, sharedWith: [...others] }];
  });
}

/** Their place among the players with enough games, counted afresh so nobody below the limit takes up a place. Ties go by the score as shown. */
function placeOf(name: string, rows: readonly ScoreRow[]): PlayerProfile['rank'] {
  const ranked = rows.filter((r) => r.games >= minGamesForStars('all'));
  const me = ranked.find((r) => r.player === name);
  if (!me) return null;
  return { place: ranked.findIndex((r) => scoreText(r.score) === scoreText(me.score)) + 1, of: ranked.length };
}

/** Gathers one player's page. A name nobody has comes back with `known` false and everything empty. */
export function playerProfile(name: string, { stats, records, sitOuts, players }: ProfileSources): PlayerProfile {
  const player = players.find((p) => p.name === name) ?? null;
  const everyone = scoreLines(stats.nights);
  const lines = everyone
    .filter((l) => l.line.player === name)
    .reverse()
    .map((l) => withStats(l, stats));
  // The ledger only covers the players it's given, so a guest goes in with no roles set.
  const row = ledger(records, stats, sitOuts, player ? players : [...players, { name, roles: [], mains: [], ot: [] }]).find((r) => r.name === name) ?? null;
  const known = player !== null || lines.length > 0 || (row !== null && row.nights > 0);

  const statsRow = (role: Role | null) => aggregate(stats.nights, role).players.find((r) => r.player === name) ?? null;
  const overall = rankPlayers(everyone);
  return {
    name,
    player,
    known,
    lines,
    all: statsRow(null),
    roles: ROLES.flatMap((role): RoleRow[] => {
      const own = statsRow(role);
      if (!own) return [];
      return [{ role, main: player?.mains.includes(role) ?? false, stats: own, score: rankPlayers(everyone, { role }).find((r) => r.player === name) ?? null }];
    }),
    champions: championRows(name, lines, stats),
    ...company(name, lines, everyone),
    held: heldRecords(name, stats),
    score: overall.find((r) => r.player === name) ?? null,
    rank: placeOf(name, overall),
    ledger: known ? row : null,
  };
}
