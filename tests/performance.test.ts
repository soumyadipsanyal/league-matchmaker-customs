import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ROLE_PARTS, SCORE_PARTS, rankPlayers, scoreLines, scoreText, steadied, type ScoredLine } from '../src/lib/performance.ts';
import { ROLES, type Role } from '../src/lib/roles.ts';
import type { StatGame, StatLine, StatsFile } from '../src/lib/stats.ts';

const line = (player: string, role: Role | undefined, k: number, d: number, a: number, cs: number, gold: number, dmg: number | null, vision: number | null): StatLine => ({
  player,
  champ: 'Ahri',
  role,
  k,
  d,
  a,
  cs,
  gold,
  dmg,
  vision,
});

// One 30-minute game, made-up numbers.
// Blue: 20 kills, 50,000 gold, 100,000 damage. Red: 12 kills, 45,000 gold, 80,000 damage.
const g1: StatGame = {
  game: 1,
  duration: '30:00',
  winner: 'blue',
  blue: [
    line('Ann', 'top', 5, 2, 5, 210, 12_000, 20_000, 30),
    line('Bo', 'jg', 4, 3, 10, 150, 10_000, 15_000, 45),
    line('Cy', 'mid', 6, 4, 4, 240, 11_000, 25_000, 20),
    line('Di', 'adc', 4, 1, 6, 270, 11_000, 30_000, 15),
    line('Ed', 'sp', 1, 5, 15, 30, 6_000, 10_000, 90),
  ],
  red: [
    line('Fi', 'top', 3, 5, 4, 180, 10_000, 18_000, 25),
    line('Gu', 'jg', 2, 4, 6, 140, 9_000, 12_000, 40),
    line('Hal', 'mid', 4, 4, 2, 220, 10_000, 20_000, 20),
    line('Ivy', 'adc', 3, 3, 4, 250, 11_000, 24_000, 15),
    line('Jo', 'sp', 0, 4, 9, 25, 5_000, 6_000, 60),
  ],
};
const night = (date: string, ...games: StatGame[]) => ({ date, games });
const one = scoreLines([night('2026-11-26', g1)]);
const of = (lines: ScoredLine[], player: string, game = 1) => lines.find((l) => l.line.player === player && l.game === game)!;
/** The same game with one player's line changed. */
const change = (g: StatGame, player: string, patch: Partial<StatLine>): StatGame => {
  const swap = (team: StatLine[]) => team.map((l) => (l.player === player ? { ...l, ...patch } : l));
  return { ...g, blue: swap(g.blue), red: swap(g.red) };
};

describe('raw values', () => {
  it('works them out by hand, for every part whatever the role', () => {
    const v = of(one, 'Ann').values;
    expect(v.kda).toBeCloseTo((5 + 5) / 2, 10);
    expect(v.kp).toBeCloseTo((5 + 5) / 20, 10);
    expect(v.dmgShare).toBeCloseTo(20_000 / 100_000, 10);
    expect(v.goldShare).toBeCloseTo(12_000 / 50_000, 10);
    expect(v.csm).toBeCloseTo(210 / 30, 10);
    expect(v.deaths).toBeCloseTo(2 / 30, 10);
    expect(v.vspm).toBeCloseTo(30 / 30, 10);
  });

  it('counts no deaths as one for KDA', () => {
    const [ann] = scoreLines([night('2026-11-26', change(g1, 'Ann', { d: 0 }))]);
    expect(ann.values).toMatchObject({ kda: 10, deaths: 0 });
  });

  it('leaves unknowns as null rather than guessing', () => {
    const noKills: StatGame = { ...g1, duration: 'about half an hour', blue: g1.blue.map((l) => ({ ...l, k: 0, gold: 0, dmg: 0 })) };
    const [ann] = scoreLines([night('2026-11-26', noKills)]);
    expect(ann.values).toEqual({ kda: 2.5, kp: null, dmgShare: null, goldShare: null, csm: null, deaths: null, vspm: null });
    expect(Object.keys(ann.parts)).toEqual(['kda']);
  });
});

describe('standings', () => {
  it('compares each part with the same role only, deaths flipped', () => {
    // Against Fi, Ann is ahead on everything but kill participation (50% v 58%) and damage share (20% v 22.5%).
    const ann = of(one, 'Ann');
    expect(ann.parts).toEqual({ kda: 0.75, kp: 0.25, dmgShare: 0.25, goldShare: 0.75, csm: 0.75, deaths: 0.75 });
    expect(ann.score).toBeCloseTo((100 * (0.75 * 4 + 0.25 * 2)) / 6, 10);
  });

  it('gives ties the middle standing they share', () => {
    expect(of(one, 'Cy').parts.deaths).toBe(0.5);
    expect(of(one, 'Hal').parts.deaths).toBe(0.5);
    // Four tops with 2, 5, 2 and 5 deaths: the pairs share 0.75 and 0.25.
    const twice = scoreLines([night('2026-11-26', g1, { ...g1, game: 2 })]);
    expect(twice.filter((l) => l.line.role === 'top').map((l) => l.parts.deaths)).toEqual([0.75, 0.25, 0.75, 0.25]);
  });

  it('gives a line alone in its pool 0.5 in everything', () => {
    // Ann is the only top: Fi is typed in as a second mid.
    const lines = scoreLines([night('2026-11-26', change(g1, 'Fi', { role: 'mid' }))]);
    const ann = of(lines, 'Ann');
    expect(Object.values(ann.parts)).toEqual([0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
    expect(ann.score).toBe(50);
  });

  it('averages 0.5 over any pool', () => {
    const g2: StatGame = { ...change(change(g1, 'Ann', { k: 11, d: 7 }), 'Jo', { vision: 110, a: 3 }), game: 2, duration: '41:10', winner: 'red' };
    const g3: StatGame = { ...change(g1, 'Fi', { d: 0, cs: 300 }), game: 1, duration: '22:45' };
    const lines = scoreLines([night('2026-11-26', g1, g2), night('2026-12-03', g3)]);
    for (const role of ROLES) {
      const pool = lines.filter((l) => l.line.role === role);
      expect(pool).toHaveLength(6);
      for (const part of ROLE_PARTS[role]) {
        expect(pool.reduce((s, l) => s + l.parts[part]!, 0) / pool.length).toBeCloseTo(0.5, 10);
      }
    }
  });
});

describe('which parts count', () => {
  it('scores supports on KDA, kill participation, vision and deaths only', () => {
    const ed = of(one, 'Ed');
    expect(ed.parts).toEqual({ kda: 0.75, kp: 0.75, vspm: 0.75, deaths: 0.25 });
    expect(ed.score).toBeCloseTo(62.5, 10);
    // The raw values are there all the same.
    expect(ed.values.csm).toBeCloseTo(1, 10);
  });

  it('scores everyone else on the six carry parts, never on vision', () => {
    for (const l of one.filter((x) => x.line.role !== 'sp')) {
      expect(Object.keys(l.parts).sort()).toEqual(['csm', 'deaths', 'dmgShare', 'goldShare', 'kda', 'kp']);
    }
  });

  it('drops just the part that is missing', () => {
    // Without Bo's damage, no share of blue's damage can be known; without Ed's vision, only Ed's vision is unknown.
    const lines = scoreLines([night('2026-11-26', change(change(g1, 'Bo', { dmg: null }), 'Ed', { vision: undefined }))]);
    const ann = of(lines, 'Ann');
    expect(ann.values.dmgShare).toBeNull();
    expect(ann.parts).toEqual({ kda: 0.75, kp: 0.25, goldShare: 0.75, csm: 0.75, deaths: 0.75 });
    expect(ann.score).toBeCloseTo((100 * 3.25) / 5, 10);
    // Fi's damage share is now alone in its pool.
    expect(of(lines, 'Fi').parts.dmgShare).toBe(0.5);
    expect(of(lines, 'Ed').parts).toEqual({ kda: 0.75, kp: 0.75, deaths: 0.25 });
    expect(of(lines, 'Jo').parts.vspm).toBe(0.5);
  });
});

describe('the lane opponent', () => {
  it('is the other team\'s player in the same role, with the leads at the end', () => {
    const ann = of(one, 'Ann');
    expect(ann.opponent?.player).toBe('Fi');
    expect(ann).toMatchObject({ goldDiff: 2_000, csDiff: 30, dmgDiff: 2_000 });
    expect(of(one, 'Fi')).toMatchObject({ goldDiff: -2_000, csDiff: -30, dmgDiff: -2_000 });
  });

  it('has no damage lead unless both are recorded', () => {
    const lines = scoreLines([night('2026-11-26', change(g1, 'Fi', { dmg: null }))]);
    expect(of(lines, 'Ann')).toMatchObject({ goldDiff: 2_000, csDiff: 30, dmgDiff: null });
  });

  it('is nobody when the other team has none, or two, in that role', () => {
    const lines = scoreLines([night('2026-11-26', change(g1, 'Fi', { role: 'mid' }))]);
    for (const name of ['Ann', 'Cy']) {
      expect(of(lines, name)).toMatchObject({ opponent: null, goldDiff: null, csDiff: null, dmgDiff: null });
    }
  });
});

describe('lines without a role', () => {
  it('get raw values but no parts, score or opponent', () => {
    const bare: StatGame = { ...g1, blue: g1.blue.map((l) => ({ ...l, role: undefined })), red: g1.red.map((l) => ({ ...l, role: undefined })) };
    const lines = scoreLines([night('2026-11-26', bare)]);
    expect(lines).toHaveLength(10);
    for (const l of lines) expect(l).toMatchObject({ parts: {}, score: null, opponent: null, goldDiff: null });
    expect(lines[0].values.kda).toBe(5);
    expect(rankPlayers(lines)).toEqual([]);
  });
});

describe('order of the lines', () => {
  it('is oldest first, blue before red, file order within a team', () => {
    const g2 = { ...g1, game: 2 };
    const lines = scoreLines([night('2026-12-03', g1), night('2026-11-26', g2, g1)]);
    expect(lines.filter((_, i) => i % 10 === 0).map((l) => `${l.date} g${l.game}`)).toEqual(['2026-11-26 g1', '2026-11-26 g2', '2026-12-03 g1']);
    expect(lines.slice(0, 10).map((l) => l.line.player)).toEqual(['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Fi', 'Gu', 'Hal', 'Ivy', 'Jo']);
  });
});

describe('ranking players', () => {
  /** A ready-scored line, to test the ranking on its own. */
  const scored = (player: string, score: number | null, more: Partial<ScoredLine> = {}): ScoredLine => ({ ...one[0], line: { ...one[0].line, player }, score, won: false, goldDiff: null, parts: {}, ...more });

  it('pulls an average towards 50 while games are few', () => {
    expect(steadied(80, 0)).toBe(50);
    expect(steadied(80, 1)).toBeCloseTo(60, 10);
    expect(steadied(80, 2)).toBeCloseTo(65, 10);
    expect(steadied(20, 2)).toBeCloseTo(35, 10);
    expect(steadied(50, 7)).toBe(50);
  });

  it('puts steady form over one great game', () => {
    const rows = rankPlayers([scored('Ann', 80), ...[75, 70, 65, 70].map((s) => scored('Bo', s))]);
    expect(rows.map((r) => [r.player, r.rank])).toEqual([['Bo', 1], ['Ann', 2]]);
    expect(rows[0].average).toBeCloseTo(70, 10);
    expect(rows[0].score).toBeCloseTo(50 + (20 * 4) / 6, 10);
  });

  it('shares a rank when scores show the same, and skips the next', () => {
    // Shown as 60.0, 54.0, 54.0 and 50.0.
    const rows = rankPlayers([scored('Di', 50), scored('Bo', 62), scored('Cy', 62.1), scored('Ann', 80)]);
    expect(rows.map((r) => scoreText(r.score))).toEqual(['60.0', '54.0', '54.0', '50.0']);
    expect(rows.map((r) => [r.player, r.rank])).toEqual([['Ann', 1], ['Cy', 2], ['Bo', 2], ['Di', 4]]);
  });

  it('settles equal scores by average, then games, then name', () => {
    // Ann and Bo: one game at 80 and two at 70 both come to 60. Everyone else is at 50.
    const rows = rankPlayers([scored('Ed', 50), scored('Cy', 50), scored('Di', 50), scored('Di', 50), scored('Bo', 70), scored('Bo', 70), scored('Ann', 80)]);
    expect(rows.map((r) => r.player)).toEqual(['Ann', 'Bo', 'Di', 'Cy', 'Ed']);
    expect(rows.map((r) => r.rank)).toEqual([1, 1, 3, 3, 3]);
  });

  it('adds up wins, bests, parts and gold leads', () => {
    const lines = [
      scored('Ann', 70, { game: 1, won: true, goldDiff: 1_000, parts: { kda: 0.8, csm: 0.6 } }),
      scored('Ann', 30, { game: 2, goldDiff: null, parts: { kda: 0.4, vspm: 0.2 } }),
      scored('Ann', 70, { game: 3, won: true, goldDiff: -400, parts: { kda: 0.6 } }),
      scored('Ann', 30, { game: 4 }),
      scored('Ann', null, { game: 5, won: true }),
    ];
    const [ann] = rankPlayers(lines);
    expect(ann).toMatchObject({ games: 4, wins: 2, average: 50, goldDiff: 300 });
    // The earliest of the tied games.
    expect(ann.best.game).toBe(1);
    expect(ann.worst.game).toBe(2);
    expect(Object.keys(ann.parts)).toEqual(['kda', 'csm', 'vspm']);
    expect(ann.parts.kda).toBeCloseTo(0.6, 10);
    expect(ann.parts.csm).toBeCloseTo(0.6, 10);
    expect(ann.parts.vspm).toBeCloseTo(0.2, 10);
    expect(rankPlayers([scored('Bo', 50)])[0].goldDiff).toBeNull();
  });

  it('follows the role and night filters without changing any game\'s score', () => {
    // On the second night Ann and Bo swap roles.
    const g2 = change(change(g1, 'Ann', { role: 'jg' }), 'Bo', { role: 'top' });
    const lines = scoreLines([night('2026-11-26', g1), night('2026-12-03', g2)]);
    const row = (player: string, filter?: Parameters<typeof rankPlayers>[1]) => rankPlayers(lines, filter).find((r) => r.player === player);
    expect(row('Ann')!.games).toBe(2);
    expect(row('Ann', { role: null, dates: null })!.games).toBe(2);
    expect(rankPlayers(lines, { role: 'top' }).map((r) => r.player).sort()).toEqual(['Ann', 'Bo', 'Fi']);
    expect(row('Ann', { role: 'top' })!.best).toBe(lines[0]);
    expect(row('Ann', { dates: new Set(['2026-12-03']) })!.average).toBe(lines[10].score);
    expect(row('Ann', { role: 'top', dates: new Set(['2026-12-03']) })).toBeUndefined();
    expect(rankPlayers(lines, { dates: new Set() })).toEqual([]);
  });
});

describe('the shipped stats file', () => {
  const data = JSON.parse(fs.readFileSync(new URL('../src/data/match-stats.json', import.meta.url), 'utf8')) as StatsFile;
  const lines = scoreLines(data.nights);

  it('scores every line within 0–100', () => {
    expect(lines).toHaveLength(data.nights.reduce((s, n) => s + n.games.length, 0) * 10);
    for (const l of lines.filter((x) => x.line.role)) {
      expect(l.score).toBeGreaterThanOrEqual(0);
      expect(l.score).toBeLessThanOrEqual(100);
      for (const part of SCORE_PARTS) expect(l.parts[part] ?? 0.5).toBeGreaterThan(0);
    }
  });

  it('ranks each player once', () => {
    const names = rankPlayers(lines).map((r) => r.player);
    expect([...names].sort()).toEqual([...new Set(lines.map((l) => l.line.player))].sort());
  });
});
