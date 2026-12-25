import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addGame, championSpellings, extraFields, formatStats, gameProblems, main, matchEndings, sideTotals, totalsText, type Known } from '../scripts/add-game.ts';
import { sidesSwapped } from '../src/lib/history.ts';
import type { RecordsFile } from '../src/lib/records.ts';
import { ROLES } from '../src/lib/roles.ts';
import type { StatGame, StatLine, StatsFile } from '../src/lib/stats.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const REAL_FILE = path.join(ROOT, 'src', 'data', 'match-stats.json');
const shipped = fs.readFileSync(REAL_FILE, 'utf8');

const CHAMPS = ['Garen', 'Lee Sin', 'Ahri', 'Jhin', 'Thresh'];
const side = (names: string[]): StatLine[] =>
  names.map((player, i) => ({ player, champ: CHAMPS[i], role: ROLES[i], k: i, d: 2, a: 2, cs: 100, gold: 10_000, dmg: 1_000 * i, vision: 20, turrets: 0, taken: 5_000, multi: 1, firstBlood: false }));
const BLUE = ['Ann', 'Bo', 'Cy', 'Di', 'Ed'];
const RED = ['Fi', 'Gu', 'Hal', 'Ivy', 'Jo'];
const game = (n: number, over: Partial<StatGame> = {}): StatGame => ({ game: n, duration: '30:00', winner: 'blue', blue: side(BLUE), red: side(RED), ...over });
const numbers = (f: StatsFile) => f.nights.map((n) => [n.date, n.games.map((g) => g.game)]);

describe('the stats file layout', () => {
  it('gives the shipped file back byte for byte', () => {
    expect(matchEndings(formatStats(JSON.parse(shipped)), shipped)).toBe(shipped);
    // Whatever line endings Git checked it out with, the layout itself is the same.
    expect(formatStats(JSON.parse(shipped))).toBe(shipped.replace(/\r\n/g, '\n'));
  });

  it('keeps the line endings and last line break of the file it replaces', () => {
    expect(matchEndings('a\nb\n', 'x\r\ny\r\n')).toBe('a\r\nb\r\n');
    expect(matchEndings('a\nb\n', 'x\ny')).toBe('a\nb');
    expect(matchEndings('a\nb\n', 'x\r\ny')).toBe('a\r\nb');
  });

  it("puts a player's fields in the usual order and drops none", () => {
    const { player, ...rest } = side(BLUE)[0];
    const odd = { ...rest, dmg: null, extra: 1, player } as StatLine;
    const file = { nights: [{ date: '2026-11-26', games: [game(1, { blue: [odd, ...side(BLUE).slice(1)] })] }] };
    const text = formatStats(file);
    expect(text).toContain('            { "player": "Ann", "champ": "Garen", "role": "top", "k": 0,');
    expect(text).toContain('"dmg": null,');
    expect(JSON.parse(text)).toEqual(file);
    expect(JSON.parse(formatStats({ nights: [] }))).toEqual({ nights: [] });
  });

  it('names the fields it would lose, at the top level and on a night', () => {
    expect(extraFields(JSON.parse(shipped))).toEqual([]);
    const night = { date: '2026-11-26', games: [game(1)], host: 'Ann' };
    const file = { note: 'hi', nights: [night] } as StatsFile;
    expect(extraFields(file)).toEqual([expect.stringMatching(/^Top level: has a field "note"/), expect.stringMatching(/^Night 2026-11-26: has a field "host"/)]);
  });
});

describe('adding a game', () => {
  const file: StatsFile = {
    nights: [
      { date: '2026-11-26', games: [game(1), game(3)] },
      { date: '2026-12-10', games: [game(1)] },
    ],
  };

  it('starts a new night in date order', () => {
    expect(numbers(addGame(file, '2026-12-03', game(1)))).toEqual([
      ['2026-11-26', [1, 3]],
      ['2026-12-03', [1]],
      ['2026-12-10', [1]],
    ]);
  });

  it('adds to a night in game order, leaving the file passed in alone', () => {
    const before = structuredClone(file);
    expect(numbers(addGame(file, '2026-11-26', game(2)))[0]).toEqual(['2026-11-26', [1, 2, 3]]);
    expect(file).toEqual(before);
  });

  it('refuses a game that is already there unless replacing', () => {
    const again = game(1, { winner: 'red' });
    expect(() => addGame(file, '2026-11-26', again)).toThrow(/2026-11-26 already has a game 1.*--replace/);
    const replaced = addGame(file, '2026-11-26', again, { replace: true });
    expect(numbers(replaced)).toEqual(numbers(file));
    expect(replaced.nights[0].games[0].winner).toBe('red');
  });

  it('refuses to replace a game that is not there', () => {
    expect(() => addGame(file, '2026-12-17', game(5), { replace: true })).toThrow(/2026-12-17 has no game 5 to replace/);
    expect(() => addGame(file, '2026-12-10', game(2), { replace: true })).toThrow(/2026-12-10 has no game 2 to replace/);
  });

  it("only takes the night's next number", () => {
    expect(numbers(addGame(file, '2026-12-10', game(2)))[1]).toEqual(['2026-12-10', [1, 2]]);
    expect(() => addGame(file, '2026-12-10', game(3))).toThrow(/next game for 2026-12-10 is game 2.*not 3/);
    expect(() => addGame(file, '2026-12-17', game(2))).toThrow(/next game for 2026-12-17 is game 1.*not 2/);
    // A gap already in the file is filled first.
    expect(() => addGame(file, '2026-11-26', game(4))).toThrow(/is game 2.*not 4/);
  });

  it('refuses a date that is not a date', () => {
    for (const bad of ['26/11/2026', '2026-13-01', '2026-02-30']) expect(() => addGame(file, bad, game(1))).toThrow(/real date/);
  });
});

describe('checking a game', () => {
  const known: Known = { players: new Set([...BLUE, ...RED]), icons: new Set(['Garen', 'LeeSin', 'Ahri', 'Jhin', 'Thresh', 'MasterYi', 'Olaf']), spellings: new Map([['MasterYi', 'Master Yi'], ['Garen', 'Garen']]) };
  const withFirst = (over: Partial<StatLine>) => game(1, { blue: [{ ...side(BLUE)[0], ...over }, ...side(BLUE).slice(1)] });

  it('passes a good one', () => {
    expect(gameProblems(game(1), known)).toEqual([]);
  });

  it('names an unknown player, one listed twice and an unknown champion', () => {
    expect(gameProblems(withFirst({ player: 'Anne' }), known)).toEqual(["blue, Anne: isn't on the roster."]);
    expect(gameProblems(withFirst({ player: 'Fi' }), known)).toEqual(['red, Fi: is in the game twice.']);
    expect(gameProblems(withFirst({ champ: 'Garren' }), known).join()).toMatch(/blue, Ann: no champion called "Garren"/);
    // Capitals matter on the live site.
    expect(gameProblems(withFirst({ champ: 'LeeSIn' }), known).join()).toMatch(/no champion called "LeeSIn"/);
  });

  it('wants a champion spelt as it is elsewhere in the file', () => {
    expect(gameProblems(withFirst({ champ: 'Master Yi' }), known)).toEqual([]);
    for (const champ of ['MasterYi', 'master Yi', 'Master  Yi', 'Master Yi ']) {
      expect(gameProblems(withFirst({ champ }), known), champ).toEqual([expect.stringContaining('write it as "Master Yi", as elsewhere in the file')]);
    }
  });

  it('wants a champion new to the file to have a capital and no stray spaces', () => {
    expect(gameProblems(withFirst({ champ: 'Olaf' }), known)).toEqual([]);
    expect(gameProblems(withFirst({ champ: 'olaf' }), known)).toEqual(['blue, Ann: "olaf" must start with a capital letter.']);
    for (const champ of ['Olaf ', ' Olaf']) expect(gameProblems(withFirst({ champ }), known)).toEqual([`blue, Ann: "${champ}" has stray spaces: write it as "Olaf".`]);
    const red = side(RED).map((l) => (l.champ === 'Lee Sin' ? { ...l, champ: 'Lee  Sin' } : l));
    expect(gameProblems(game(1, { red }), known)).toEqual(['red, Gu: "Lee  Sin" has stray spaces: write it as "Lee Sin".']);
  });

  it('collects the spellings in a file, leaving out a game being replaced', () => {
    const file = { nights: [{ date: '2026-11-26', games: [game(1), withFirst({ champ: 'olaf' })].map((g, i) => ({ ...g, game: i + 1 })) }] };
    expect(championSpellings(file).get('Olaf')).toBe('olaf');
    const rest = championSpellings(file, { date: '2026-11-26', game: 2 });
    expect(rest.has('Olaf')).toBe(false);
    expect(rest.get('LeeSin')).toBe('Lee Sin');
  });

  it("refuses more kills than the other side's deaths", () => {
    // Each side has 10 kills and 10 deaths.
    expect(gameProblems(withFirst({ k: 1 }), known)).toEqual(['blue: has 11 kills in total, but red has only 10 deaths. Check both against the scoreboard.']);
    expect(gameProblems(withFirst({ d: 1 }), known)).toEqual(['red: has 10 kills in total, but blue has only 9 deaths. Check both against the scoreboard.']);
    // An execution: a death nobody gets a kill for.
    expect(gameProblems(withFirst({ d: 3 }), known)).toEqual([]);
  });

  it('wants each role once on each side', () => {
    expect(gameProblems(withFirst({ role: 'jg' }), known)).toEqual(['blue: needs one Top ("top"), not 0.', 'blue: needs one Jungle ("jg"), not 2.']);
    expect(gameProblems(withFirst({ role: undefined }), known).join('\n')).toMatch(/blue, Ann: needs a "role"/);
  });

  it('points out a mistyped field', () => {
    expect(gameProblems(withFirst({ visoin: 3 } as Partial<StatLine>), known)).toEqual(['blue, Ann: unknown field "visoin".']);
  });
});

describe('totals', () => {
  it('adds up a side', () => {
    expect(sideTotals(side(BLUE))).toEqual({ k: 10, d: 10, a: 10, gold: 50_000, dmg: 10_000 });
    expect(sideTotals(side(BLUE).map((l, i) => (i ? l : { ...l, dmg: null }))).dmg).toBeNull();
    expect(totalsText('2026-11-26', game(1))).toContain('blue  10/10/10 (K/D/A), 50,000 gold, 10,000 damage to champions');
  });
});

describe('the command', () => {
  // Real names from the shipped file, since the command checks against the real roster.
  const first = (JSON.parse(shipped) as StatsFile).nights[0].games[0];
  let dir: string;
  let stats: string;
  let typed: string;
  let printed: string;
  let errors: string;
  const type = (date: string, g: unknown) => fs.writeFileSync(typed, JSON.stringify({ date, game: g }));
  const read = () => fs.readFileSync(stats, 'utf8');

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'add-game-'));
    stats = path.join(dir, 'stats.json');
    typed = path.join(dir, 'game.json');
  });
  beforeEach(() => {
    fs.writeFileSync(stats, shipped);
    printed = '';
    errors = '';
    vi.spyOn(console, 'log').mockImplementation((s: string) => void (printed += `${s}\n`));
    vi.spyOn(console, 'error').mockImplementation((s: string) => void (errors += `${s}\n`));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    // Whatever a test did, the real file is as it was.
    expect(fs.readFileSync(REAL_FILE, 'utf8')).toBe(shipped);
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('works from the command line, on the file it is given', () => {
    type('2020-01-02', first);
    const run = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/add-game.ts', typed, '--file', stats], { cwd: ROOT, encoding: 'utf8' });
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
    expect(run.stdout).toMatch(/2020-01-02, game 1[\s\S]*blue .*K\/D\/A[\s\S]*Wrote/);
    const after = JSON.parse(read()) as StatsFile;
    expect(after.nights[0]).toEqual({ date: '2020-01-02', games: [first] });
    expect({ nights: after.nights.slice(1) }).toEqual(JSON.parse(shipped));
    // The rest of the file hasn't moved: taking the night out again gives the original.
    expect(matchEndings(formatStats({ nights: after.nights.slice(1) }), read())).toBe(shipped);
  });

  it('exits with 1 from the command line when something is wrong', () => {
    type('2020-01-02', { ...first, winner: 'green' });
    const run = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/add-game.ts', typed, '--file', stats], { cwd: ROOT, encoding: 'utf8' });
    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/"winner" must be/);
    expect(read()).toBe(shipped);
  });

  it('refuses a duplicate, and replaces it when told to', () => {
    const { date } = (JSON.parse(shipped) as StatsFile).nights[0];
    type(date, { ...first, duration: '99:59' });
    expect(main([typed, '--file', stats])).toBe(1);
    expect(errors).toMatch(/already has a game 1/);
    expect(read()).toBe(shipped);
    expect(main([typed, '--file', stats, '--replace'])).toBe(0);
    expect(read()).toBe(shipped.replace(first.duration, '99:59'));
  });

  it('writes nothing for an unknown player, an unknown champion or a doubled role', () => {
    const [top, ...others] = first.blue;
    const bad: [Partial<StatLine>, RegExp][] = [
      [{ player: 'Nobody' }, /Nobody: isn't on the roster/],
      [{ champ: 'Warwik' }, /no champion called "Warwik"/],
      [{ role: 'sp' }, /blue: needs one Support \("sp"\), not 2/],
    ];
    for (const [over, message] of bad) {
      errors = '';
      type('2020-01-02', { ...first, blue: [{ ...top, ...over }, ...others] });
      expect(main([typed, '--file', stats])).toBe(1);
      expect(errors).toMatch(message);
      expect(read()).toBe(shipped);
    }
  });

  it('corrects a misspelling that only the replaced game has', () => {
    const [top, ...others] = first.blue;
    const date = '2020-01-02';
    const wrong = { nights: [{ date, games: [{ ...first, blue: [{ ...top, champ: top.champ.toLowerCase() }, ...others] }] }] };
    fs.writeFileSync(stats, formatStats(wrong));
    type(date, first);
    expect(main([typed, '--file', stats, '--replace'])).toBe(0);
    expect(JSON.parse(read())).toEqual({ nights: [{ date, games: [first] }] });
  });

  it('writes nothing when there is no such game to replace or a number is skipped', () => {
    type('2020-01-02', first);
    expect(main([typed, '--file', stats, '--replace'])).toBe(1);
    expect(errors).toMatch(/2020-01-02 has no game 1 to replace/);
    type('2020-01-02', { ...first, game: 2 });
    expect(main([typed, '--file', stats])).toBe(1);
    expect(errors).toMatch(/"game" must be 1, not 2/);
    expect(read()).toBe(shipped);
  });

  it('refuses a stats file with a field it would lose, on a dry run too', () => {
    type('2020-01-02', first);
    const { nights } = JSON.parse(shipped) as StatsFile;
    const files: [object, RegExp][] = [
      [{ note: 'hi', nights }, /Top level: has a field "note"/],
      [{ nights: [{ ...nights[0], note: 'hi' }, ...nights.slice(1)] }, new RegExp(`Night ${nights[0].date}: has a field "note"`)],
    ];
    for (const [file, message] of files) {
      const text = JSON.stringify(file);
      fs.writeFileSync(stats, text);
      for (const more of [[], ['--dry-run']]) {
        errors = '';
        expect(main([typed, '--file', stats, ...more])).toBe(1);
        expect(errors).toMatch(message);
        expect(read()).toBe(text);
      }
    }
  });

  it('only checks on a dry run, and only prints for --totals', () => {
    type('2020-01-02', first);
    expect(main([typed, '--file', stats, '--dry-run'])).toBe(0);
    expect(printed).toMatch(/2020-01-02, game 1[\s\S]*nothing was written/);
    const night = (JSON.parse(shipped) as StatsFile).nights[0];
    printed = '';
    expect(main(['--totals', night.date, '--file', stats])).toBe(0);
    expect(printed.match(/K\/D\/A/g)).toHaveLength(night.games.length * 2);
    expect(main(['--totals', '2020-01-02', '--file', stats])).toBe(1);
    expect(read()).toBe(shipped);
  });

  it('points out sides that are the other way round from the saved lineup, but still takes them', () => {
    // A game that was both saved and typed in, as shipped and with its sides swapped.
    const records = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'data', 'match-records.json'), 'utf8')) as RecordsFile;
    const night = (JSON.parse(shipped) as StatsFile).nights.find((n) => records.nights.some((r) => r.date === n.date))!;
    const lineup = records.nights.find((r) => r.date === night.date)!.games[0];
    const typedIn = night.games.find((g) => g.game === 1)!;
    const flipped = { ...typedIn, blue: typedIn.red, red: typedIn.blue, winner: typedIn.winner === 'blue' ? 'red' : 'blue' };
    const [right, wrong] = sidesSwapped(lineup, typedIn) ? [flipped, typedIn] : [typedIn, flipped];
    type(night.date, right);
    expect(main([typed, '--file', stats, '--replace', '--dry-run'])).toBe(0);
    expect(printed).not.toMatch(/Check the sides/);
    type(night.date, wrong);
    expect(main([typed, '--file', stats, '--replace'])).toBe(0);
    expect(printed).toMatch(/Check the sides: .*the other way round[\s\S]*Wrote/);
    expect(errors).toBe('');
  });

  it('explains bad input instead of crashing', () => {
    expect(main([])).toBe(1);
    expect(errors).toMatch(/Usage/);
    expect(main([path.join(dir, 'missing.json'), '--file', stats])).toBe(1);
    expect(main([typed, '--nonsense'])).toBe(1);
    for (const text of ['{', 'null', '{ "date": "2020-01-02", "game": {} }', '{ "date": "2020-01-02", "game": { "game": 1, "blue": [null] } }']) {
      fs.writeFileSync(typed, text);
      expect(main([typed, '--file', stats]), text).toBe(1);
    }
    expect(read()).toBe(shipped);
  });
});
