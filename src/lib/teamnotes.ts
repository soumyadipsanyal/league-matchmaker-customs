/**
 * The team maker's decisions in plain words: who's in line to sit out before
 * teams are made, and why each game looks the way it does afterwards. Built
 * from names, roles and sit-outs only, so nothing here can give away a rating.
 */
import { andList } from './format.ts';
import type { SitOutOutlook } from './ledger.ts';
import { roleWord, type Role } from './roles.ts';
import type { PublicPlayer } from './roster.ts';
import type { Teams } from './teams.ts';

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

/**
 * Plain-words notes on one game: who sits out and why, requested roles, who
 * was first in line for a main role, and who is off their main role. Names and
 * roles only, so it reads the same locked or unlocked.
 */
export function teamNotes(teams: Teams, gameIndex: number, pub: ReadonlyMap<string, PublicPlayer>): TeamNote[] {
  const game = teams.games[gameIndex];
  if (!game) return [];
  const earlier = teams.games.slice(0, gameIndex);

  // First in line for a main role going into this game: whoever was off it in the last game they played.
  const owed = new Set(teams.priority);
  for (const g of earlier) {
    for (const p of [...g.blue, ...g.red]) {
      if (offMain(pub.get(p.name), p.role)) owed.add(p.name);
      else owed.delete(p.name);
    }
  }
  // Their last game played isn't the last game if they sat that one out.
  const justOut = new Set(gameIndex > 0 ? earlier[gameIndex - 1].out : teams.history?.lastOut);

  const requests: TeamNote[] = [];
  const firstInLine: TeamNote[] = [];
  const off: TeamNote[] = [];
  for (const { name, role } of [...game.blue, ...game.red]) {
    const player = pub.get(name);
    if (teams.locks?.[name] === role) {
      requests.push({ kind: 'request', text: `${name} plays ${roleWord(role)} by request.` });
    } else if (offMain(player, role)) {
      if (owed.has(name)) {
        firstInLine.push({ kind: 'owed', text: `${name} is off main two games running: the team maker found no reasonable lineup that avoided it.` });
      } else if (player?.secondary?.includes(role)) {
        off.push({ kind: 'off', text: `${name} is on ${roleWord(role)}, a secondary role.` });
      } else {
        const before =
          (teams.roleCounts?.[name]?.[role] ?? 0) + earlier.filter((g) => [...g.blue, ...g.red].some((p) => p.name === name && p.role === role)).length;
        off.push({ kind: 'off', text: `${name} is on ${roleWord(role)}, an off-role${before > 0 ? ` (the ${ordinal(before + 1)} time there lately)` : ''}.` });
      }
    } else if (owed.has(name) && player?.mains.includes(role)) {
      const last = justOut.has(name) ? 'in the last game they played' : 'last game';
      firstInLine.push({ kind: 'owed', text: `${name} was off main ${last}, so was first in line: back on ${roleWord(role)}.` });
    }
  }

  const out: TeamNote[] = [];
  if (game.out.length) {
    out.push({
      kind: 'out',
      text:
        `${andList(game.out)} ${game.out.length === 1 ? 'sits' : 'sit'} out this game. That was drawn before the teams were made: ` +
        `fewest sit-outs first, then a fair draw.${gameIndex > 0 ? ' Nobody sits out twice before everyone has once.' : ''}`,
    });
  }
  return [...out, ...requests, ...firstInLine, ...off];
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
