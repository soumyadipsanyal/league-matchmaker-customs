/**
 * npm run add-game -- <game.json> [--replace] [--dry-run] [--file <stats.json>]
 * npm run add-game -- --totals <YYYY-MM-DD> [--file <stats.json>]
 *
 * Adds one game's scoreboard to src/data/match-stats.json. The game file holds
 * { "date": "2026-11-26", "game": { ...a game as in match-stats.json... } }.
 * The game is checked first (names, champions, roles, numbers) and nothing is
 * written if anything is wrong. Each side's totals are then printed, to compare
 * with the scoreboard, and a note if the lineup saved for that game has blue and
 * red the other way round.
 *
 * Games go in one after another: "game" must be the night's next number (1 for
 * a new night). Champions must be spelt as they already are in the stats file.
 * A stats file with extra fields beside "nights", or beside a night's "date" and
 * "games", is refused, because writing it back would lose them.
 *
 *   --replace        overwrite the game that night already has with that number
 *                    (an error if there isn't one)
 *   --dry-run        check and print the totals, but write nothing
 *   --file <path>    use another stats file
 *   --totals <date>  only print the totals of a night already in the file
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { sidesSwapped } from '../src/lib/history.ts';
import type { RecordsFile } from '../src/lib/records.ts';
import { ROLES, ROLE_NAME } from '../src/lib/roles.ts';
import type { LockedRosterFile } from '../src/lib/roster.ts';
import { champKey, OBJECTIVE_KEYS, validateStats, type StatGame, type StatLine, type StatsFile } from '../src/lib/stats.ts';
import { LOCKED_ROSTER, MATCH_RECORDS, rel, ROOT } from './lib/paths.ts';

const STATS_FILE = path.join(ROOT, 'src', 'data', 'match-stats.json');
const CHAMPION_ICONS = path.join(ROOT, 'public', 'assets', 'champions');
const SIDES = ['blue', 'red'] as const;

/** The order the file keeps each object's fields in, whatever order they were typed in. */
const LINE_KEYS = ['player', 'champ', 'role', 'k', 'd', 'a', 'cs', 'gold', 'dmg', 'vision', 'turrets', 'taken', 'multi', 'firstBlood'];
const GAME_KEYS = ['game', 'duration', 'winner', 'blue', 'red', 'objectives'];

/**
 * An object's filled-in fields in the usual order, then any we don't know, so none on a game, a player or a
 * side's objectives is lost. The top level and nights aren't written with this: see extraFields.
 */
function fields(o: object, order: readonly string[]): [string, unknown][] {
  const known = order.filter((k) => k in o);
  const rest = Object.keys(o).filter((k) => !order.includes(k));
  return [...known, ...rest].map((k): [string, unknown] => [k, (o as Record<string, unknown>)[k]]).filter(([, v]) => v !== undefined);
}

/** { "player": "Ere", "k": 1 }: one object on one line, spaced as in the stats file. */
const inline = (o: object, order: readonly string[]) =>
  `{ ${fields(o, order)
    .map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`)
    .join(', ')} }`;

/** Lays out items one per line between brackets, `depth` levels in. */
function block(open: string, items: string[], close: string, depth: number): string {
  if (!items.length) return open + close;
  const pad = '  '.repeat(depth);
  return `${open}\n${items.map((i) => `${pad}  ${i}`).join(',\n')}\n${pad}${close}`;
}

function formatGame(g: StatGame): string {
  const items = fields(g, GAME_KEYS).map(([key, value]) => {
    let text = JSON.stringify(value);
    if (key === 'blue' || key === 'red') text = block('[', (value as StatLine[]).map((l) => inline(l, LINE_KEYS)), ']', 5);
    if (key === 'objectives') text = block('{', fields(value as object, SIDES).map(([side, o]) => `${JSON.stringify(side)}: ${inline(o as object, OBJECTIVE_KEYS)}`), '}', 5);
    return `${JSON.stringify(key)}: ${text}`;
  });
  return block('{', items, '}', 4);
}

/** Fields formatStats would lose: any at the top level but "nights", and any on a night but "date" and "games" (empty = safe to write). */
export function extraFields(file: StatsFile): string[] {
  const extra = (o: object, known: readonly string[], at: string) =>
    Object.keys(o)
      .filter((k) => !known.includes(k))
      .map((k) => `${at}: has a field "${k}", which this script can't keep. Remove it, or add the game by hand.`);
  return [...extra(file, ['nights'], 'Top level'), ...file.nights.flatMap((n) => extra(n, ['date', 'games'], `Night ${n.date}`))];
}

/** The stats file as text, laid out as it always has been: one player per line. LF line endings, with one at the end. Check extraFields first. */
export function formatStats(file: StatsFile): string {
  const nights = file.nights.map((n) => block('{', [`"date": ${JSON.stringify(n.date)}`, `"games": ${block('[', n.games.map(formatGame), ']', 3)}`], '}', 2));
  return `${block('{', [`"nights": ${block('[', nights, ']', 1)}`], '}', 0)}\n`;
}

/** Gives text the line endings of the file it replaces, and its last line break or lack of one (Git may check files out with either). */
export function matchEndings(text: string, original: string): string {
  const out = /\n$/.test(original) ? text : text.replace(/\n$/, '');
  return original.includes('\r\n') ? out.replace(/\n/g, '\r\n') : out;
}

/** True for a real date written as 2026-11-26. */
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);

/**
 * Adds a game to its night (creating the night), keeping nights and games in order, and returns a new file.
 * Throws unless the game is the night's next one or, when replacing, one that is already there.
 */
export function addGame(file: StatsFile, date: string, game: StatGame, { replace = false }: { replace?: boolean } = {}): StatsFile {
  if (!isDate(date)) throw new Error(`"date" must be a real date such as 2026-11-26, not ${JSON.stringify(date)}.`);
  const night = file.nights.find((n) => n.date === date) ?? { date, games: [] };
  const has = (n: number) => night.games.some((g) => g.game === n);
  if (replace) {
    if (!has(game.game)) throw new Error(`${date} has no game ${game.game} to replace. Check the date and the game number, or leave out --replace to add a new game.`);
  } else {
    if (has(game.game)) throw new Error(`${date} already has a game ${game.game}. Add --replace to overwrite it.`);
    // The first number not taken: the one after the last, or a gap left by an earlier slip.
    let next = 1;
    while (has(next)) next++;
    if (game.game !== next) throw new Error(`The next game for ${date} is game ${next}, so "game" must be ${next}, not ${JSON.stringify(game.game)}. Check the date too.`);
  }
  const games = [...night.games.filter((g) => g.game !== game.game), game].sort((a, b) => a.game - b.game);
  const nights = [...file.nights.filter((n) => n.date !== date), { ...night, games }].sort((a, b) => a.date.localeCompare(b.date));
  return { nights };
}

/** What a game is checked against. */
export interface Known {
  /** Roster names. */
  players: ReadonlySet<string>;
  /** Champion icon names, without .png. */
  icons: ReadonlySet<string>;
  /** How the stats file already spells each champion, by champKey. */
  spellings: ReadonlyMap<string, string>;
}

/** How a stats file spells each champion, by champKey. Leaves out the game being replaced, so a misspelling only it has can be corrected. */
export function championSpellings(file: StatsFile, replacing?: { date: string; game: number }): Map<string, string> {
  const spellings = new Map<string, string>();
  for (const n of file.nights) {
    for (const g of n.games) {
      if (n.date === replacing?.date && g.game === replacing.game) continue;
      for (const { champ } of [...g.blue, ...g.red]) if (!spellings.has(champKey(champ))) spellings.set(champKey(champ), champ);
    }
  }
  return spellings;
}

/** What's wrong with how a champion is written, or null. Stats groups by the exact text, so each champion needs one spelling. */
function champProblem(champ: string, known: Known): string | null {
  const key = champKey(champ);
  const tidy = champ.trim().replace(/\s+/g, ' ');
  const usual = known.spellings.get(key);
  if (!known.icons.has(key)) return `no champion called "${champ}" (there's no icon ${key}.png).`;
  if (usual !== undefined && champ !== usual) return `"${champ}" is spelt wrongly: write it as "${usual}", as elsewhere in the file.`;
  if (champ !== tidy) return `"${champ}" has stray spaces: write it as "${tidy}".`;
  if (!/^\p{Lu}/u.test(champ)) return `"${champ}" must start with a capital letter.`;
  return null;
}

/** Problems with a new game that validateStats doesn't look for (empty = fine). Run validateStats first: this expects the right shape. */
export function gameProblems(game: StatGame, known: Known): string[] {
  const errs: string[] = [];
  const typo = (o: object, order: readonly string[], at: string) => {
    for (const k of Object.keys(o)) if (!order.includes(k)) errs.push(`${at}: unknown field "${k}".`);
  };
  typo(game, GAME_KEYS, 'Game');
  const seen = new Set<string>();
  for (const side of SIDES) {
    for (const l of game[side]) {
      const at = `${side}, ${l.player}`;
      typo(l, LINE_KEYS, at);
      if (!known.players.has(l.player)) errs.push(`${at}: isn't on the roster.`);
      if (seen.has(l.player)) errs.push(`${at}: is in the game twice.`);
      seen.add(l.player);
      const champ = champProblem(l.champ, known);
      if (champ) errs.push(`${at}: ${champ}`);
      if (!l.role) errs.push(`${at}: needs a "role" (${ROLES.join(', ')}).`);
    }
    for (const role of ROLES) {
      const n = game[side].filter((l) => l.role === role).length;
      if (n !== 1) errs.push(`${side}: needs one ${ROLE_NAME[role]} ("${role}"), not ${n}.`);
    }
    // Executions can make deaths higher than the other side's kills, never lower.
    const other = side === 'blue' ? 'red' : 'blue';
    const { k } = sideTotals(game[side]);
    const { d } = sideTotals(game[other]);
    if (k > d) errs.push(`${side}: has ${k} kills in total, but ${other} has only ${d} deaths. Check both against the scoreboard.`);
  }
  return errs;
}

export interface SideTotals {
  k: number;
  d: number;
  a: number;
  gold: number;
  /** Damage to champions, or null if any player's is missing. */
  dmg: number | null;
}

/** A side's totals, as the scoreboard shows them. */
export function sideTotals(team: readonly StatLine[]): SideTotals {
  const sum = (key: 'k' | 'd' | 'a' | 'gold') => team.reduce((t, l) => t + l[key], 0);
  const dmg = team.reduce<number | null>((t, l) => (t === null || typeof l.dmg !== 'number' ? null : t + l.dmg), 0);
  return { k: sum('k'), d: sum('d'), a: sum('a'), gold: sum('gold'), dmg };
}

/** Both sides' totals as lines to print. */
export function totalsText(date: string, g: StatGame): string {
  const num = (n: number) => n.toLocaleString('en-GB');
  const lines = SIDES.map((side) => {
    const t = sideTotals(g[side]);
    return `  ${side.padEnd(4)}  ${t.k}/${t.d}/${t.a} (K/D/A), ${num(t.gold)} gold, ${t.dmg === null ? 'damage not all typed in' : `${num(t.dmg)} damage to champions`}`;
  });
  return [`${date}, game ${g.game} (${g.duration}, ${g.winner} won)`, ...lines].join('\n');
}

function readJson(file: string): { text: string; data: unknown } {
  if (!fs.existsSync(file)) throw new Error(`Can't find ${file}.`);
  // Some Windows editors start a file with an invisible mark that JSON.parse rejects.
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  try {
    return { text, data: JSON.parse(text) };
  } catch (e) {
    throw new Error(`${file} isn't valid JSON: ${(e as Error).message}`);
  }
}

const fixFirst = (what: string, problems: string[]) => new Error(`Please fix ${what} first (nothing was written):\n  - ${problems.join('\n  - ')}`);

function run(argv: string[]) {
  const { values: opts, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { replace: { type: 'boolean' }, 'dry-run': { type: 'boolean' }, file: { type: 'string' }, totals: { type: 'string' } },
  });
  const statsPath = opts.file ? path.resolve(opts.file) : STATS_FILE;
  if (positionals.length !== (opts.totals === undefined ? 1 : 0)) {
    throw new Error('Usage: npm run add-game -- <game.json> [--replace] [--dry-run] [--file <stats.json>]\n       npm run add-game -- --totals <YYYY-MM-DD> [--file <stats.json>]');
  }

  const { text, data } = readJson(statsPath);
  const already = validateStats(data);
  if (already.length) throw fixFirst(statsPath, already);
  const stats = data as StatsFile;

  if (opts.totals !== undefined) {
    const night = stats.nights.find((n) => n.date === opts.totals);
    if (!night) throw new Error(`${statsPath} has no night dated ${opts.totals}.`);
    console.log(night.games.map((g) => totalsText(night.date, g)).join('\n\n'));
    return;
  }

  const extra = extraFields(stats);
  if (extra.length) throw fixFirst(statsPath, extra);

  const typed = readJson(path.resolve(positionals[0])).data as { date?: unknown; game?: unknown } | null;
  if (typeof typed?.date !== 'string' || !typed.game || typeof typed.game !== 'object') {
    throw new Error(`${positionals[0]} must look like { "date": "2026-11-26", "game": { … } }.`);
  }
  const { date } = typed;
  const game = typed.game as StatGame;
  const next = addGame(stats, date, game, { replace: opts.replace });

  const roster = readJson(LOCKED_ROSTER).data as Pick<LockedRosterFile, 'players'>;
  const known: Known = {
    players: new Set(roster.players.map((p) => p.name)),
    // Listed rather than looked up one by one: Windows ignores capitals in file names but the live site doesn't.
    icons: new Set(fs.readdirSync(CHAMPION_ICONS).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4))),
    spellings: championSpellings(stats, opts.replace ? { date, game: game.game } : undefined),
  };
  let problems = validateStats(next);
  if (!problems.length) problems = gameProblems(game, known);
  if (problems.length) throw fixFirst(positionals[0], problems);

  console.log(`${totalsText(date, game)}\n`);
  // Only a note: the lobby may really have been set up the other way round.
  const saved = (readJson(MATCH_RECORDS).data as RecordsFile).nights.find((n) => n.date === date)?.games[game.game - 1];
  if (saved && sidesSwapped(saved, game)) {
    console.log(
      `Check the sides: the lineup saved for this game has blue and red the other way round. The scoreboard's "Team 1" is the team of whoever took the screenshot, not always blue.\n`,
    );
  }
  if (opts['dry-run']) {
    console.log('Dry run: the game is fine, and nothing was written.');
    return;
  }
  fs.writeFileSync(statsPath, matchEndings(formatStats(next), text));
  console.log(`Wrote ${statsPath === STATS_FILE ? rel(statsPath) : statsPath}. Check the totals above against the scoreboard.`);
}

/** Runs the command and returns its exit code. */
export function main(argv: string[]): number {
  try {
    run(argv);
    return 0;
  } catch (e) {
    console.error(`\n${(e as Error).message}`);
    return 1;
  }
}

// Only when run as a command, so tests can import the parts above.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
