import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { aggregate, champKey, gamesBehind, minutesOf, records, validateStats, type StatGame, type StatLine } from '../src/lib/stats.ts';
import { nightLabel, shotsFor, sidesSwapped } from '../src/lib/history.ts';

const line = (player: string, champ: string, k: number, d: number, a: number, cs: number, gold: number, dmg: number | null = null, vision: number | null = null): StatLine => ({
  player,
  champ,
  k,
  d,
  a,
  cs,
  gold,
  dmg,
  vision,
});

// One 30-minute game, made-up numbers. Blue: 20 kills, 50,000 gold, 100,000 damage.
const game: StatGame = {
  game: 1,
  duration: '30:00',
  winner: 'blue',
  blue: [
    line('Ann', 'Ahri', 5, 2, 7, 240, 12_000, 30_000, 30),
    line('Bo', 'Lee Sin', 4, 3, 10, 150, 10_000, 15_000, 45),
    line('Cy', 'Darius', 6, 4, 3, 210, 11_000, 25_000, 15),
    line('Di', 'Jhin', 4, 1, 6, 260, 11_000, 22_000, 20),
    line('Ed', 'Thresh', 1, 5, 14, 30, 6_000, 8_000, 80),
  ],
  red: [
    line('Fi', 'Viktor', 3, 4, 5, 230, 10_500, 21_000, null),
    line('Gu', 'Udyr', 2, 5, 6, 160, 9_000, 14_000, null),
    line('Hal', 'Shen', 4, 6, 2, 190, 9_500, 16_000, null),
    line('Ivy', "Kai'Sa", 3, 3, 4, 250, 10_000, 20_000, null),
    line('Jo', 'Rell', 0, 2, 9, 25, 5_500, 6_000, null),
  ],
};

describe('stats maths (gol.gg style)', () => {
  it('reads mm:ss durations', () => {
    expect(minutesOf('31:24')).toBeCloseTo(31.4, 10);
    expect(minutesOf('31:75')).toBeNaN();
  });

  it('works out a player row by hand', () => {
    const { players, games } = aggregate([{ date: '2026-11-26', games: [game] }]);
    expect(games).toBe(1);
    const ann = players.find((p) => p.player === 'Ann')!;
    expect(ann).toMatchObject({ games: 1, wins: 1, losses: 0, winRate: 1 });
    expect(ann.kda).toBeCloseTo((5 + 7) / 2, 10);
    expect(ann.csm).toBeCloseTo(240 / 30, 10);
    expect(ann.gpm).toBeCloseTo(12_000 / 30, 10);
    expect(ann.kp).toBeCloseTo((5 + 7) / 20, 10);
    expect(ann.dmgShare).toBeCloseTo(30_000 / 100_000, 10);
    expect(ann.goldShare).toBeCloseTo(12_000 / 50_000, 10);
    expect(ann.dpm).toBeCloseTo(1_000, 10);
    expect(ann.vspm).toBeCloseTo(1, 10);
    expect(ann.champs).toEqual([['Ahri', 1]]);
  });

  it('shows unknowns as null rather than guessing', () => {
    const { players } = aggregate([{ date: '2026-11-26', games: [game] }]);
    const fi = players.find((p) => p.player === 'Fi')!;
    expect(fi.vspm).toBeNull();
    expect(fi.winRate).toBe(0);
    expect(fi.kda).toBeCloseTo((3 + 5) / 4, 10);
  });

  it('adds up across games and builds champion rows', () => {
    const second: StatGame = { ...game, game: 2, winner: 'red', duration: '20:00' };
    const { players, champs } = aggregate([{ date: '2026-11-26', games: [game, second] }]);
    const ann = players.find((p) => p.player === 'Ann')!;
    expect(ann).toMatchObject({ games: 2, wins: 1, losses: 1, winRate: 0.5 });
    expect(ann.csm).toBeCloseTo(480 / 50, 10);
    const ahri = champs.find((c) => c.champ === 'Ahri')!;
    expect(ahri).toMatchObject({ games: 2, wins: 1 });
    expect(ahri.players).toEqual([['Ann', 2]]);
  });

  it('validates the stats file and explains problems', () => {
    expect(validateStats({ nights: [{ date: '2026-11-26', games: [game] }] })).toEqual([]);
    const broken = { nights: [{ date: '26/11/2026', games: [{ ...game, duration: '30', winner: 'green', red: game.red.slice(0, 4) }] }] };
    const errs = validateStats(broken).join('\n');
    expect(errs).toMatch(/"date" must look like/);
    expect(errs).toMatch(/"duration" must look like/);
    expect(errs).toMatch(/"winner" must be/);
    expect(errs).toMatch(/red needs exactly 5 players/);
  });

  it('the shipped stats file is valid', () => {
    const data = JSON.parse(fs.readFileSync(new URL('../src/data/match-stats.json', import.meta.url), 'utf8'));
    expect(validateStats(data)).toEqual([]);
  });

  it("turns champion names into Data Dragon icon names", () => {
    expect(champKey('Master Yi')).toBe('MasterYi');
    expect(champKey("Kai'Sa")).toBe('Kaisa');
    expect(champKey("Rek'Sai")).toBe('RekSai');
    expect(champKey('Dr. Mundo')).toBe('DrMundo');
    expect(champKey('Wukong')).toBe('MonkeyKing');
    expect(champKey('Jarvan IV')).toBe('JarvanIV');
  });
});

describe('match history', () => {
  it('labels nights in British style', () => {
    expect(nightLabel('2026-11-26')).toBe('Thursday 26 November 2026');
  });

  it('groups a night\'s screenshots by game', () => {
    const files = [
      'assets/history/2026-11-26/game-1.png',
      'assets/history/2026-11-26/Game 2.jpg',
      'assets/history/2026-11-26/game-2-b.png',
      'assets/history/2026-11-26/game-10.png',
      'assets/history/2026-11-26/team-photo.jpg',
      'assets/history/2026-11-26/sub/game-3.png',
      'assets/history/2026-12-03/game-1.png',
    ];
    const s = shotsFor('2026-11-26', files);
    expect([...s.games.keys()].sort((a, b) => a - b)).toEqual([1, 2, 10]);
    expect(s.games.get(2)).toEqual(['assets/history/2026-11-26/Game 2.jpg', 'assets/history/2026-11-26/game-2-b.png']);
    expect(s.other).toEqual(['assets/history/2026-11-26/team-photo.jpg']);
  });

  it('notices when the lobby put the saved teams on the other sides', () => {
    const names = (side: StatLine[]) => side.map((l) => ({ name: l.player }));
    expect(sidesSwapped({ blue: names(game.blue) }, game)).toBe(false);
    expect(sidesSwapped({ blue: names(game.red) }, game)).toBe(true);
  });
});

describe('turret damage and the role filter', () => {
  // Made-up numbers: Ann plays mid in game 1 and jungle in game 2.
  const withRoles = (g: StatGame, roles: string[], turrets: (number | null)[]): StatGame => ({
    ...g,
    blue: g.blue.map((l, i) => ({ ...l, role: roles[i] as StatLine['role'], turrets: turrets[i] })),
    red: g.red.map((l, i) => ({ ...l, role: (['top', 'jg', 'mid', 'adc', 'sp'] as const)[i] })),
  });
  const g1 = withRoles(game, ['mid', 'jg', 'top', 'adc', 'sp'], [3000, 1000, 5000, 4000, 0]);
  const g2 = withRoles({ ...game, game: 2, winner: 'red', duration: '20:00' }, ['jg', 'mid', 'top', 'adc', 'sp'], [6000, 2000, null, 1000, 500]);
  const night = [{ date: '2026-11-26', games: [g1, g2] }];

  it('averages turret damage over the games that recorded it', () => {
    const { players } = aggregate(night);
    expect(players.find((p) => p.player === 'Ann')!.turretDmg).toBeCloseTo((3000 + 6000) / 2, 10);
    expect(players.find((p) => p.player === 'Cy')!.turretDmg).toBeCloseTo(5000, 10);
    expect(players.find((p) => p.player === 'Fi')!.turretDmg).toBeNull();
  });

  it('keeps only the games each player spent in the chosen role', () => {
    const jungle = aggregate(night, 'jg');
    const ann = jungle.players.find((p) => p.player === 'Ann')!;
    expect(ann).toMatchObject({ games: 1, wins: 0, losses: 1, champs: [['Ahri', 1]] });
    expect(ann.turretDmg).toBeCloseTo(6000, 10);
    // KP% still compares with the whole team in that game.
    expect(ann.kp).toBeCloseTo((5 + 7) / 20, 10);
    expect(jungle.players.map((p) => p.player).sort()).toEqual(['Ann', 'Bo', 'Gu']);
    expect(jungle.champs.map((c) => c.champ).sort()).toEqual(['Ahri', 'Lee Sin', 'Udyr']);
    // All roles together still adds up to every game.
    expect(aggregate(night).players.find((p) => p.player === 'Ann')!.games).toBe(2);
  });

  it('rejects a bad turret number', () => {
    const bad = { nights: [{ date: '2026-11-26', games: [{ ...g1, blue: [{ ...g1.blue[0], turrets: -5 }, ...g1.blue.slice(1)] }] }] };
    expect(validateStats(bad).join(' ')).toMatch(/"turrets" must be a number or null/);
  });
});

describe('team objectives', () => {
  // Made-up numbers. Game 1: blue takes 3 drakes; game 2: blue takes 5 dragons, one of them Elder.
  const obj = (towers: number, barons: number, dragons: number, elders: number, heralds: number, grubs: number) => ({ towers, inhibitors: 0, barons, dragons, elders, heralds, grubs });
  const g1: StatGame = { ...game, objectives: { blue: obj(8, 1, 3, 0, 1, 3), red: obj(2, 0, 1, 0, 0, 0) } };
  const g2: StatGame = { ...game, game: 2, objectives: { blue: obj(9, 2, 5, 1, 0, 1), red: obj(3, 0, 0, 0, 1, 2) } };

  it("averages the player's team's objectives per game, Elder kept apart from drakes", () => {
    const { players } = aggregate([{ date: '2026-11-26', games: [g1, g2] }]);
    const bo = players.find((p) => p.player === 'Bo')!;
    expect(bo.drakesPg).toBeCloseTo((3 + 4) / 2, 10);
    expect(bo.eldersPg).toBeCloseTo(0.5, 10);
    expect(bo.baronsPg).toBeCloseTo(1.5, 10);
    expect(bo.heraldsPg).toBeCloseTo(0.5, 10);
    expect(bo.grubsPg).toBeCloseTo(2, 10);
    const gu = players.find((p) => p.player === 'Gu')!;
    expect(gu.grubsPg).toBeCloseTo(1, 10);
  });

  it('shows objectives as unknown for games without them', () => {
    const { players } = aggregate([{ date: '2026-11-26', games: [game] }]);
    expect(players[0].drakesPg).toBeNull();
  });

  it('rejects impossible objective numbers', () => {
    const bad = { nights: [{ date: '2026-11-26', games: [{ ...g1, objectives: { blue: obj(8, 1, 1, 2, 1, 3), red: { ...obj(2, 0, 1, 0, 0, 0), grubs: -1 } } }] }] };
    const msg = validateStats(bad).join(' ');
    expect(msg).toMatch(/more Elder dragons than dragons/);
    expect(msg).toMatch(/red objectives "grubs" must be a whole number/);
  });
});

describe('damage taken, first blood and multi-kills', () => {
  // Made-up numbers. Blue takes 100,000 damage in total; Ann takes 25,000 of it.
  const taken = [25_000, 30_000, 20_000, 10_000, 15_000];
  const mark = (g: StatGame, fb: string, multi: Record<string, number>): StatGame => ({
    ...g,
    blue: g.blue.map((l, i) => ({ ...l, taken: taken[i], multi: multi[l.player] ?? 1, firstBlood: l.player === fb })),
    red: g.red.map((l) => ({ ...l, taken: 10_000, multi: multi[l.player] ?? 1, firstBlood: l.player === fb })),
  });
  const g1 = mark(game, 'Ann', { Ann: 4 });
  const g2 = mark({ ...game, game: 2 }, 'Fi', { Ann: 5, Cy: 4 });
  const night = [{ date: '2026-11-26', games: [g1, g2] }];

  it("works out the share of the team's damage taken", () => {
    const ann = aggregate(night).players.find((p) => p.player === 'Ann')!;
    expect(ann.dtShare).toBeCloseTo(25_000 / 100_000, 10);
  });

  it('counts first bloods over the games that recorded them', () => {
    const { players } = aggregate(night);
    expect(players.find((p) => p.player === 'Ann')!.firstBloods).toBe(1);
    expect(players.find((p) => p.player === 'Fi')!.firstBloods).toBe(1);
    expect(players.find((p) => p.player === 'Bo')!.firstBloods).toBe(0);
    expect(aggregate([{ date: '2026-11-26', games: [game] }]).players[0].firstBloods).toBeNull();
  });

  it('counts quadras and pentas from the largest multi-kill', () => {
    const { players } = aggregate(night);
    expect(players.find((p) => p.player === 'Ann')).toMatchObject({ quadras: 1, pentas: 1 });
    expect(players.find((p) => p.player === 'Cy')).toMatchObject({ quadras: 1, pentas: 0 });
    expect(players.find((p) => p.player === 'Bo')).toMatchObject({ quadras: 0, pentas: 0 });
    expect(aggregate([{ date: '2026-11-26', games: [game] }]).players[0].quadras).toBeNull();
  });

  it('rejects two first bloods or an impossible multi-kill', () => {
    const bad = { nights: [{ date: '2026-11-26', games: [{ ...g1, red: [{ ...g1.red[0], firstBlood: true, multi: 6 }, ...g1.red.slice(1)] }] }] };
    const msg = validateStats(bad).join(' ');
    expect(msg).toMatch(/only one player can have first blood/);
    expect(msg).toMatch(/"multi" must be a whole number from 0 to 5/);
  });
});

describe('All roles: support games kept apart', () => {
  // Made-up numbers. Game 1 (30 min, blue wins): Ann mid on Ahri, Ed support.
  // Game 2 (20 min, red wins): Ann support on Thresh (first blood, a quadra), Ed mid on Lux.
  const ROLES5 = ['top', 'jg', 'mid', 'adc', 'sp'] as const;
  const g1: StatGame = {
    ...game,
    blue: game.blue.map((l, i) => ({ ...l, role: (['mid', 'jg', 'top', 'adc', 'sp'] as const)[i], turrets: l.player === 'Ann' ? 3000 : 1000, firstBlood: false, multi: 1 })),
    red: game.red.map((l, i) => ({ ...l, role: ROLES5[i], vision: 20, turrets: 1000, firstBlood: false, multi: 1 })),
  };
  const annSupport: StatLine = { player: 'Ann', champ: 'Thresh', role: 'sp', k: 1, d: 4, a: 12, cs: 20, gold: 5_000, dmg: 6_000, vision: 60, turrets: 500, firstBlood: true, multi: 4 };
  const g2: StatGame = {
    ...g1,
    game: 2,
    duration: '20:00',
    winner: 'red',
    blue: g1.blue.map((l) => (l.player === 'Ann' ? annSupport : l.player === 'Ed' ? { ...l, champ: 'Lux', role: 'mid' } : l)),
  };
  const night = [{ date: '2026-12-10', games: [g1, g2] }];
  const all = aggregate(night);
  const row = (name: string, rows = all.players) => rows.find((p) => p.player === name)!;

  it('counts every game for games, win rate, first bloods, quadras and pentas', () => {
    expect(row('Ann')).toMatchObject({ games: 2, wins: 1, losses: 1, winRate: 0.5, firstBloods: 1, quadras: 1, pentas: 0 });
  });

  it('leaves support games out of everything else', () => {
    const ann = row('Ann');
    expect(ann.kda).toBeCloseTo((5 + 7) / 2, 10);
    expect(ann.avgK).toBeCloseTo(5, 10);
    expect(ann.csm).toBeCloseTo(240 / 30, 10);
    expect(ann.gpm).toBeCloseTo(12_000 / 30, 10);
    expect(ann.kp).toBeCloseTo((5 + 7) / 20, 10);
    expect(ann.dpm).toBeCloseTo(30_000 / 30, 10);
    expect(ann.turretDmg).toBeCloseTo(3000, 10);
  });

  it('counts only support games for VSPM', () => {
    expect(row('Ann').vspm).toBeCloseTo(60 / 20, 10);
    expect(row('Ed').vspm).toBeCloseTo(80 / 30, 10);
    // Never played support: no VSPM under All roles.
    expect(row('Bo').vspm).toBeNull();
  });

  it('shows "–" for the rest when every game was at support', () => {
    expect(row('Jo')).toMatchObject({ games: 2, kda: null, avgK: null, csm: null, gpm: null, kp: null, dpm: null, turretDmg: null });
    expect(row('Jo').vspm).toBeCloseTo((20 + 20) / 50, 10);
  });

  it('says how many games stand behind each number, for stars', () => {
    const ann = row('Ann');
    expect(ann).toMatchObject({ games: 2, coreGames: 1, visionGames: 1 });
    expect(['games', 'winRate', 'firstBloods', 'quadras', 'pentas'].map((k) => gamesBehind(ann, k))).toEqual([2, 2, 2, 2, 2]);
    expect(['kda', 'avgA', 'csm', 'kp', 'dpm', 'turretDmg'].map((k) => gamesBehind(ann, k))).toEqual([1, 1, 1, 1, 1, 1]);
    expect(gamesBehind(ann, 'vspm')).toBe(1);
    expect(row('Jo')).toMatchObject({ coreGames: 0, visionGames: 2 });
    expect(gamesBehind(row('Bo'), 'vspm')).toBe(0);
  });

  it('leaves each role on its own, and champion rows, unchanged', () => {
    const mid = row('Ann', aggregate(night, 'mid').players);
    expect(mid).toMatchObject({ games: 1 });
    expect(mid.vspm).toBeCloseTo(30 / 30, 10);
    const sp = row('Ann', aggregate(night, 'sp').players);
    expect(sp.kda).toBeCloseTo((1 + 12) / 4, 10);
    expect(sp.csm).toBeCloseTo(20 / 20, 10);
    const thresh = all.champs.find((c) => c.champ === 'Thresh')!;
    expect(thresh.games).toBe(2);
    expect(thresh.csm).toBeCloseTo((30 + 20) / 50, 10);
    expect(thresh.vspm).toBeCloseTo((80 + 60) / 50, 10);
  });
});

describe('single-game records', () => {
  // Made-up numbers. Game 1 is the base game; in game 2 Ann (jungle this time) goes 9/0/3 on Lee Sin.
  const roles = ['mid', 'jg', 'top', 'adc', 'sp'] as const;
  const withRoles = (g: StatGame, blueRoles: readonly StatLine['role'][]): StatGame => ({
    ...g,
    blue: g.blue.map((l, i) => ({ ...l, role: blueRoles[i], multi: 1, firstBlood: false })),
    red: g.red.map((l, i) => ({ ...l, role: roles[i], multi: 1, firstBlood: false })),
  });
  const g1 = withRoles(game, roles);
  const g2base = withRoles({ ...game, game: 2, duration: '20:00' }, ['jg', 'mid', 'top', 'adc', 'sp']);
  const g2: StatGame = {
    ...g2base,
    blue: g2base.blue.map((l) => (l.player === 'Ann' ? { ...l, champ: 'Lee Sin', k: 9, d: 0, a: 3, multi: 4, firstBlood: true } : l)),
    objectives: {
      blue: { towers: 9, inhibitors: 1, barons: 1, dragons: 3, elders: 0, heralds: 1, grubs: 3 },
      red: { towers: 2, inhibitors: 0, barons: 0, dragons: 1, elders: 0, heralds: 0, grubs: 0 },
    },
  };
  const night = [{ date: '2026-11-26', games: [g1, g2] }];
  const rec = (key: string, role: Parameters<typeof records>[1] = null) => records(night, role).find((r) => r.key === key)!;

  it('finds the best single game, with who and on what', () => {
    const kda = rec('kda');
    expect(kda.value).toBeCloseTo(12, 10); // 9 kills + 3 assists, no deaths
    expect(kda.holders).toEqual([{ player: 'Ann', champ: 'Lee Sin', date: '2026-11-26', game: 2 }]);
    expect(rec('deaths').value).toBe(6); // Hal, both games: a tie
    expect(rec('deaths').holders.map((h) => `${h.player} g${h.game}`)).toEqual(['Hal g1', 'Hal g2']);
  });

  it('has no first blood or quadra records, and nobody holds the penta record yet', () => {
    const keys = records(night).map((r) => r.key as string);
    expect(keys).not.toContain('firstBlood');
    expect(keys).not.toContain('quadra');
    const penta = rec('penta');
    expect(penta.flag).toBe(true);
    expect(penta.holders).toEqual([]);
  });

  it('follows the role filter', () => {
    // Ann played mid in game 1 only, so her 9/0/3 jungle game isn't a mid record.
    expect(rec('kda', 'mid').holders[0]).toMatchObject({ player: 'Ann', game: 1 });
    expect(rec('turretDmg').value).toBeNull();
  });

  it('has no team-objective records, even for junglers', () => {
    // Game 2 has objectives typed in, but drakes, grubs and so on aren't single-game records.
    const keys = records(night, 'jg').map((r) => r.key as string);
    for (const k of ['drakes', 'grubs', 'heralds', 'barons', 'elders']) expect(keys).not.toContain(k);
  });
});
