/**
 * The team maker's decisions in plain words: who's in line to sit out before
 * teams are made, and why each game looks the way it does afterwards. Also
 * which of its rules a swap by hand breaks. Built from names, roles and
 * sit-outs only, so nothing here can give away a rating.
 */
import { andList } from './format.ts';
import type { SitOutOutlook } from './ledger.ts';
import { roleWord, type Role } from './roles.ts';
import type { PublicPlayer } from './roster.ts';
import { beforeSwaps } from './swap.ts';
import type { Teams, TeamsGame } from './teams.ts';

export interface TeamNote {
  kind: 'out' | 'request' | 'owed' | 'off';
  text: string;
}

/** 1st, 2nd, 3rd, 4th, 11th, 21st. */
function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${(teen ? undefined : ['th', 'st', 'nd', 'rd'][n % 10]) ?? 'th'}`;
}

const WORDS = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const numberWord = (n: number) => WORDS[n] ?? String(n);

/** Off their main role in `role`. Never true with no main roles set (as in playerHistory). */
const offMain = (p: PublicPlayer | undefined, role: Role) => p !== undefined && p.mains.length > 0 && !p.mains.includes(role);

/** First in line for a main role going into the next game: whoever was off it in the last of these games they played. */
function inLine(teams: Teams, games: readonly TeamsGame[], pub: ReadonlyMap<string, PublicPlayer>): Set<string> {
  const owed = new Set(teams.priority);
  for (const g of games) {
    for (const p of [...g.blue, ...g.red]) {
      if (offMain(pub.get(p.name), p.role)) owed.add(p.name);
      else owed.delete(p.name);
    }
  }
  return owed;
}

const rolesIn = (g: TeamsGame) => new Map([...g.blue, ...g.red].map((p) => [p.name, p.role]));

/**
 * Plain-words notes on one game: who sits out and why, requested roles, who
 * was first in line for a main role, and who is off their main role. Names and
 * roles only, so it can be read locked or unlocked. The team maker's reasons
 * are only given for what it decided, never for what a swap by hand changed.
 * `showSwaps` (for the organiser only) says so when that was the bench; without
 * it, the note just names who sits out.
 */
export function teamNotes(teams: Teams, gameIndex: number, pub: ReadonlyMap<string, PublicPlayer>, showSwaps = false): TeamNote[] {
  const game = teams.games[gameIndex];
  if (!game) return [];
  const earlier = teams.games.slice(0, gameIndex);
  const made = beforeSwaps(game);
  const madeRole = rolesIn(made);

  // First in line for a main role going into this game. The team maker went by the earlier games as it made them,
  // so it only had someone down as first in line if they were in both that version and the one with any swaps.
  const known = inLine(teams, earlier.map((g) => beforeSwaps(g)), pub);
  const owed = new Set([...inLine(teams, earlier, pub)].filter((name) => known.has(name)));
  // Their last game played isn't the last game if they sat that one out.
  const justOut = new Set(gameIndex > 0 ? earlier[gameIndex - 1].out : teams.history?.lastOut);

  const requests: TeamNote[] = [];
  const firstInLine: TeamNote[] = [];
  const off: TeamNote[] = [];
  for (const { name, role } of [...game.blue, ...game.red]) {
    const player = pub.get(name);
    const itsChoice = madeRole.get(name) === role;
    if (teams.locks?.[name] === role) {
      requests.push({ kind: 'request', text: `${name} plays ${roleWord(role)} by request.` });
    } else if (offMain(player, role)) {
      if (itsChoice && owed.has(name)) {
        firstInLine.push({ kind: 'owed', text: `${name} is off main two games running: the team maker found no reasonable lineup that avoided it.` });
      } else if (player?.secondary?.includes(role)) {
        off.push({ kind: 'off', text: `${name} is on ${roleWord(role)}, a secondary role.` });
      } else {
        const before =
          (teams.roleCounts?.[name]?.[role] ?? 0) + earlier.filter((g) => [...g.blue, ...g.red].some((p) => p.name === name && p.role === role)).length;
        off.push({ kind: 'off', text: `${name} is on ${roleWord(role)}, an off-role${before > 0 ? ` (the ${ordinal(before + 1)} time there lately)` : ''}.` });
      }
    } else if (itsChoice && owed.has(name) && player?.mains.includes(role)) {
      const last = justOut.has(name) ? 'in the last game they played' : 'last game';
      firstInLine.push({ kind: 'owed', text: `${name} was off main ${last}, so was first in line: back on ${roleWord(role)}.` });
    }
  }

  const out: TeamNote[] = [];
  if (game.out.length) {
    const drawn = (g: TeamsGame) => andList(g.out) === andList(beforeSwaps(g).out);
    const why = drawn(game)
      ? ' That was drawn before the teams were made: fewest sit-outs first, then a fair draw.'
      : showSwaps
        ? ` That was changed by hand: the draw had ${andList(made.out)}.`
        : '';
    const rule = gameIndex > 0 && [...earlier, game].every(drawn) ? ' Nobody sits out twice before everyone has once.' : '';
    out.push({ kind: 'out', text: `${andList(game.out)} ${game.out.length === 1 ? 'sits' : 'sit'} out this game.${why}${rule}` });
  }
  return [...out, ...requests, ...firstInLine, ...off];
}

/**
 * The team maker's rules that this game's swaps by hand break, a sentence
 * each. Only what the swaps changed: a rule it had already had to break itself
 * isn't mentioned again. For the organiser only: top-lane pools hint at who is
 * rated alike.
 */
export function swapWarnings(teams: Teams, gameIndex: number, pub: ReadonlyMap<string, PublicPlayer>): string[] {
  const game = teams.games[gameIndex];
  if (!game?.swaps?.length) return [];
  const made = beforeSwaps(game);
  const madeRole = rolesIn(made);
  const later = teams.games.slice(gameIndex + 1);
  const lines: string[] = [];

  // Nobody sits out twice before everyone has once, nor two games running.
  for (const name of game.out.filter((n) => !made.out.includes(n))) {
    const others = teams.games.flatMap((g, i) => (i !== gameIndex && g.out.includes(name) ? [String(i + 1)] : []));
    if (others.length) lines.push(`${name} also sits out ${others.length === 1 ? 'game' : 'games'} ${andList(others)}.`);
    if (gameIndex === 0 && teams.history?.lastOut.includes(name)) lines.push(`${name} also sat out their last game.`);
  }

  // Nobody is off their main role two games running, unless they asked to be.
  const owed = inLine(teams, teams.games.slice(0, gameIndex), pub);
  for (const { name, role } of [...game.blue, ...game.red]) {
    const player = pub.get(name);
    const was = madeRole.get(name);
    if (!offMain(player, role) || (was && offMain(player, was)) || teams.locks?.[name] === role) continue;
    if (owed.has(name)) lines.push(`${name} was off main in their last game too.`);
    const next = later.findIndex((g) => rolesIn(g).has(name));
    if (next >= 0 && offMain(player, rolesIn(later[next]).get(name)!)) lines.push(`${name} is off main in game ${gameIndex + next + 2} too.`);
  }

  // The two top laners come from the same pool.
  const tops = (g: TeamsGame) => [g.blue[0].name, g.red[0].name];
  const poolsClash = (g: TeamsGame) => {
    const [a, b] = tops(g).map((name) => pub.get(name)?.topPool);
    return Boolean(a && b && a !== b);
  };
  if (poolsClash(game) && !poolsClash(made)) lines.push(`${andList(tops(game))} are from different top-lane pools.`);

  // Requested roles come first.
  for (const [name, role] of rolesIn(game)) {
    const asked = teams.locks?.[name];
    if (asked && asked !== role && madeRole.get(name) === asked) lines.push(`${name} asked for ${roleWord(asked)}.`);
  }
  return lines;
}

/** The outlook for the next game made, in sentences: who is certain to sit out, who the rest are drawn from, and who can't. */
export function sitOutSentences(o: SitOutOutlook): string[] {
  const lines: string[] = [];
  if (o.perGame === 0) return lines;
  if (o.certain.length) lines.push(`${andList(o.certain)} ${o.certain.length === 1 ? 'is' : 'are'} certain to sit out game 1.`);
  if (o.draw > 0) {
    const places = o.certain.length
      ? o.draw === 1
        ? 'The other place is'
        : `The other ${numberWord(o.draw)} places are`
      : o.draw === 1
        ? "Game 1's sit-out is"
        : `Game 1's ${numberWord(o.draw)} sit-outs are`;
    const from = o.drawnFrom.length === o.order.length ? "everyone who's in" : andList(o.drawnFrom);
    lines.push(`${places} drawn from ${from}, each with an equal chance.`);
  }
  if (o.safe.length) lines.push(`${andList(o.safe)} can't sit out game 1: they sat out their last game.`);
  return lines;
}
