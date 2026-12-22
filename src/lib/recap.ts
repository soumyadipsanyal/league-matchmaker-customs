/**
 * A night's recap as plain text, ready to paste into the group chat: who won
 * each game, and a few bests of the night. It never mentions ratings or
 * performance scores.
 */
import { andList } from './format.ts';
import { nightLabel } from './history.ts';
import type { ScoredLine } from './performance.ts';
import type { StatGame, StatLine, StatNight } from './stats.ts';

const kdaLine = (l: StatLine): string => `${l.k}/${l.d}/${l.a}`;
const kills = (team: readonly StatLine[]): number => team.reduce((s, l) => s + l.k, 0);

/** One game: the result and the winners. */
function gameBlock(g: StatGame): string {
  const winners = g[g.winner];
  const losers = g[g.winner === 'blue' ? 'red' : 'blue'];
  return [
    // Each total is named: the winners don't always have the most kills.
    `Game ${g.game}: ${g.winner === 'blue' ? 'Blue' : 'Red'} side won in ${g.duration.trim()} (kills: ${g.winner === 'blue' ? 'Blue' : 'Red'} ${kills(winners)}, ${g.winner === 'blue' ? 'Red' : 'Blue'} ${kills(losers)})`,
    `Winners: ${andList(winners.map((l) => l.player))}`,
  ].join('\n');
}

/**
 * Players who won all their games that night, two at least. Those who played
 * the same number share a bracket, most games first: "Ann and Bo (3 of 3),
 * Cy (2 of 2)". Null when nobody did.
 */
function wonEveryGame(lines: readonly ScoredLine[]): string | null {
  const played = new Map<string, { games: number; wins: number }>();
  for (const l of lines) {
    const p = played.get(l.line.player) ?? { games: 0, wins: 0 };
    played.set(l.line.player, { games: p.games + 1, wins: p.wins + (l.won ? 1 : 0) });
  }
  const byGames = new Map<number, string[]>();
  for (const [player, p] of played) {
    if (p.games >= 2 && p.wins === p.games) byGames.set(p.games, [...(byGames.get(p.games) ?? []), player]);
  }
  if (!byGames.size) return null;
  return [...byGames]
    .sort((a, b) => b[0] - a[0])
    .map(([n, players]) => `${andList(players)} (${n} of ${n})`)
    .join(', ');
}

/**
 * Whoever had the night's highest value. When tied, everyone is listed in
 * full, in game order (blue before red): "Ann, 9 (Ahri, game 1) and Bo, 9
 * (Vi, game 2)"; a player who did it twice is listed twice. Only true ties
 * count, not numbers that merely round the same. Null when nobody has a value
 * above 0.
 */
function bestOf(lines: readonly ScoredLine[], value: (l: ScoredLine) => number | null | undefined, text: (l: ScoredLine, v: number) => string): string | null {
  const known = lines.map((l) => ({ l, v: value(l) ?? 0 }));
  const best = Math.max(0, ...known.map((x) => x.v));
  if (best === 0) return null;
  return andList(known.filter((x) => x.v >= best - 1e-9).map((x) => text(x.l, x.v)));
}

/** Plain text about one night for the group chat: each game's result and a few bests of the night. No ratings, no scores. */
export function nightRecap(night: StatNight, lines: readonly ScoredLine[]): string {
  const own = lines.filter((l) => l.date === night.date);
  const blocks = [`Thursday Customs: ${nightLabel(night.date)}`];
  for (const g of [...night.games].sort((a, b) => a.game - b.game)) blocks.push(gameBlock(g));

  const bests = [
    ['Won every game', wonEveryGame(own)],
    ['Most kills in a game', bestOf(own, (l) => l.line.k, (l, v) => `${l.line.player}, ${v} (${l.line.champ}, game ${l.game})`)],
    ['Best KDA in a game', bestOf(own, (l) => l.values.kda, (l, v) => `${l.line.player}, ${v.toFixed(1)} (${l.line.champ}, ${kdaLine(l.line)}, game ${l.game})`)],
    ['Most damage to champions in a game', bestOf(own, (l) => l.line.dmg, (l, v) => `${l.line.player}, ${v.toLocaleString('en-GB')} (${l.line.champ}, game ${l.game})`)],
  ].flatMap(([label, text]) => (text ? [`${label}: ${text}`] : []));
  if (bests.length) blocks.push(['Bests of the night', ...bests].join('\n'));
  return blocks.join('\n\n');
}
