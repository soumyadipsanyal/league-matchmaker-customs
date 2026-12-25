/**
 * Checks on the data the site ships. Most of it is typed in by hand each week,
 * so these catch the usual slips: a misspelt name or champion, a doubled role,
 * a missing screenshot, numbers that can't be right.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { shotsFor } from '../src/lib/history.ts';
import { validateRecords, validateSitOutHistory, type RecordsFile } from '../src/lib/records.ts';
import { ROLES } from '../src/lib/roles.ts';
import type { PublicPlayer } from '../src/lib/roster.ts';
import { champKey, validateStats, type StatGame, type StatLine, type StatsFile } from '../src/lib/stats.ts';

const root = new URL('../', import.meta.url);
const readJson = (file: string): unknown => JSON.parse(fs.readFileSync(new URL(file, root), 'utf8'));
/** File names in a folder, exactly as spelt: Windows ignores capitals but the live site doesn't. */
const filesIn = (dir: string): string[] => {
  const url = new URL(dir, root);
  return fs.existsSync(url) ? fs.readdirSync(url) : [];
};

const stats = readJson('src/data/match-stats.json') as StatsFile;
const saved = readJson('src/data/match-records.json') as RecordsFile;
const sitOuts = readJson('src/data/sitout-history.json');
// Only the public list: the ratings in this file stay locked.
const { players } = readJson('src/data/roster.locked.json') as { players: PublicPlayer[] };
const names = new Set(players.map((p) => p.name));

const games = stats.nights.flatMap((n) => n.games.map((g) => ({ date: n.date, g, at: `${n.date} game ${g.game}` })));
const lines = (g: StatGame): StatLine[] => [...g.blue, ...g.red];
const total = (team: StatLine[], key: 'k' | 'd') => team.reduce((sum, l) => sum + l[key], 0);

// Each check lists what's wrong, so a failure says which game to fix.
describe('the shipped data', () => {
  it('passes its own validators', () => {
    expect(validateStats(stats)).toEqual([]);
    expect(validateRecords(saved)).toEqual([]);
    expect(validateSitOutHistory(sitOuts, names)).toEqual([]);
  });

  it('only names players on the roster', () => {
    const inStats = games.flatMap(({ g, at }) => lines(g).map((l) => ({ at, name: l.player })));
    const inRecords = saved.nights.flatMap((n) =>
      n.games.flatMap((g, i) => [...g.blue.map((p) => p.name), ...g.red.map((p) => p.name), ...g.out].map((name) => ({ at: `${n.date} saved game ${i + 1}`, name }))),
    );
    expect([...inStats, ...inRecords].filter((x) => !names.has(x.name))).toEqual([]);
  });

  it('has the five roles once on each side of every game', () => {
    for (const { g, at } of games) {
      for (const side of ['blue', 'red'] as const) {
        expect(g[side].map((l) => l.role ?? 'none').sort(), `${at}, ${side}`).toEqual([...ROLES].sort());
      }
    }
  });

  it('has nights in date order, each once, with games numbered 1, 2, 3…', () => {
    const dates = stats.nights.map((n) => n.date);
    expect(dates).toEqual([...new Set(dates)].sort());
    for (const n of stats.nights) expect(n.games.map((g) => g.game), n.date).toEqual(n.games.map((_, i) => i + 1));
  });

  it('has an icon for every champion', () => {
    const icons = new Set(filesIn('public/assets/champions/'));
    const missing = games.flatMap(({ g, at }) => lines(g).filter((l) => !icons.has(`${champKey(l.champ)}.png`)).map((l) => `${at}: ${l.champ}`));
    expect(missing).toEqual([]);
  });

  it('spells each champion one way, with no stray spaces', () => {
    // Stats groups by the exact text, so a second spelling would split a champion in two.
    const champs = [...new Set(games.flatMap(({ g }) => lines(g).map((l) => l.champ)))];
    expect(champs.filter((c) => champs.some((other) => other !== c && champKey(other) === champKey(c)))).toEqual([]);
    expect(champs.filter((c) => c !== c.trim().replace(/\s+/g, ' '))).toEqual([]);
  });

  it('has a screenshot for every game', () => {
    const missing = games.filter(({ date, g }) => {
      const files = filesIn(`public/assets/history/${date}/`).map((f) => `assets/history/${date}/${f}`);
      return !shotsFor(date, files).games.has(g.game);
    });
    expect(missing.map((x) => x.at)).toEqual([]);
  });

  it("never has more kills than the other side's deaths", () => {
    const wrong = games.filter(({ g }) => total(g.blue, 'k') > total(g.red, 'd') || total(g.red, 'k') > total(g.blue, 'd'));
    expect(wrong.map((x) => x.at)).toEqual([]);
  });

  it('has the same ten players in a game that was both saved and typed in', () => {
    for (const { date, g, at } of games) {
      const s = saved.nights.find((n) => n.date === date)?.games[g.game - 1];
      if (!s) continue;
      // Sides and roles may differ: the lobby can be set up the other way round, and players sometimes trade roles in it.
      expect(lines(g).map((l) => l.player).sort(), at).toEqual([...s.blue, ...s.red].map((p) => p.name).sort());
    }
  });

  it('has at most one first blood per game and multi-kills from 0 to 5', () => {
    for (const { g, at } of games) {
      expect(lines(g).filter((l) => l.firstBlood).length, at).toBeLessThanOrEqual(1);
      expect(lines(g).filter((l) => typeof l.multi === 'number' && (l.multi < 0 || l.multi > 5)), at).toEqual([]);
    }
  });
});
