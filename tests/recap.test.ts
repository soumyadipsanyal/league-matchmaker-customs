import { describe, expect, it } from 'vitest';
import { scoreLines } from '../src/lib/performance.ts';
import { nightRecap } from '../src/lib/recap.ts';
import { ROLES } from '../src/lib/roles.ts';
import type { StatGame, StatLine, StatNight } from '../src/lib/stats.ts';

/** A made-up line, "Name Champion k/d/a", plus CS, gold, damage and vision. */
const line = (player: string, champ: string, kda: string, cs: number, gold: number, dmg: number, vision: number): StatLine => {
  const [k, d, a] = kda.split('/').map(Number);
  return { player, champ, k, d, a, cs, gold, dmg, vision };
};
/** Teams are typed in role order: top, jungle, mid, ADC, support. */
const team = (...lines: StatLine[]): StatLine[] => lines.map((l, i) => ({ ...l, role: ROLES[i] }));

const g1: StatGame = {
  game: 1,
  duration: '40:05',
  winner: 'red',
  blue: team(
    line('Ann', 'Darius', '3/6/2', 210, 12_000, 18_000, 20),
    line('Bo', 'Lee Sin', '2/7/5', 150, 10_000, 14_000, 40),
    line('Cy', 'Ahri', '9/3/4', 310, 17_000, 41_000, 25),
    line('Di', 'Jhin', '4/5/5', 250, 13_000, 22_000, 20),
    line('Ed', 'Thresh', '0/6/9', 30, 7_000, 6_000, 80),
  ),
  red: team(
    line('Fi', 'Shen', '4/3/10', 220, 13_000, 19_000, 25),
    line('Gu', 'Udyr', '5/3/9', 190, 13_500, 20_000, 45),
    line('Hal', 'Viktor', '6/5/7', 260, 14_000, 28_000, 20),
    line('Ivy', "Kai'Sa", '14/2/6', 340, 19_500, 45_210, 25),
    line('Jo', 'Rell', '1/5/17', 35, 8_000, 9_000, 95),
  ),
};
const g2: StatGame = {
  game: 2,
  duration: '25:30',
  winner: 'blue',
  blue: team(
    line('Ann', 'Garen', '5/2/6', 160, 9_500, 14_000, 15),
    line('Gu', 'Sejuani', '3/2/12', 130, 8_500, 9_000, 30),
    line('Cy', 'Syndra', '11/1/7', 220, 13_000, 32_000, 20),
    line('Ivy', 'Jinx', '7/3/8', 200, 11_000, 21_000, 12),
    line('Ed', 'Nami', '0/2/20', 20, 6_500, 8_000, 60),
  ),
  red: team(
    line('Fi', 'Ornn', '2/5/3', 140, 7_500, 12_000, 14),
    line('Bo', 'Vi', '4/6/4', 120, 8_000, 13_000, 22),
    line('Hal', 'Orianna', '3/6/3', 170, 8_500, 15_000, 15),
    line('Di', 'Ashe', '5/5/2', 190, 9_500, 18_000, 14),
    line('Jo', 'Leona', '0/4/8', 18, 5_000, 4_000, 45),
  ),
};
// The games are the wrong way round in the file on purpose.
const night: StatNight = { date: '2026-12-10', games: [g2, g1] };
const recap = (n: StatNight, all: StatNight[] = [n]) => nightRecap(n, scoreLines(all));
const bestLine = (text: string, label: string) => text.split('\n').find((l) => l.startsWith(`${label}: `));
/** The night with every line changed the same way. */
const mapLines = (n: StatNight, f: (l: StatLine) => StatLine): StatNight => ({ ...n, games: n.games.map((g) => ({ ...g, blue: g.blue.map(f), red: g.red.map(f) })) });

describe("a night's recap", () => {
  it('reads as plain text for the group chat', () => {
    expect(recap(night)).toBe(`Thursday Customs: Thursday 10 December 2026

Game 1: Red side won in 40:05 (kills: Red 30, Blue 18)
Winners: Fi, Gu, Hal, Ivy and Jo

Game 2: Blue side won in 25:30 (kills: Blue 26, Red 14)
Winners: Ann, Gu, Cy, Ivy and Ed

Bests of the night
Won every game: Gu and Ivy (2 of 2)
Most kills in a game: Ivy, 14 (Kai'Sa, game 1)
Best KDA in a game: Cy, 18.0 (Syndra, 11/1/7, game 2)
Most damage to champions in a game: Ivy, 45,210 (Kai'Sa, game 1)`);
  });

  it("keeps other nights' games out", () => {
    const other: StatNight = { date: '2026-12-03', games: [{ ...g1, blue: g1.blue.map((l) => ({ ...l, k: 40, dmg: 90_000 })) }] };
    const text = recap(night, [other, night]);
    expect(text).not.toContain('90,000');
    expect(bestLine(text, 'Most kills in a game')).toBe("Most kills in a game: Ivy, 14 (Kai'Sa, game 1)");
  });

  it('reads the same when roles were not recorded', () => {
    expect(recap(mapLines(night, (l) => ({ ...l, role: undefined })))).toBe(recap(night));
  });

  it('leaves out "Won every game" when nobody did, or after a single game', () => {
    // The same two teams, with a win each.
    const split = recap({ ...night, games: [g1, { ...g1, game: 2, winner: 'blue' }] });
    expect(bestLine(split, 'Won every game')).toBeUndefined();
    const single = recap({ ...night, games: [g1] });
    expect(bestLine(single, 'Won every game')).toBeUndefined();
    expect(bestLine(single, 'Most kills in a game')).toBeDefined();
  });

  it('groups "Won every game" by how many they played', () => {
    // Ann only plays games 1 and 2; Bo to Ed win all three.
    const blueWins: StatGame = { ...g1, winner: 'blue' };
    const third: StatGame = { ...blueWins, game: 3, blue: blueWins.blue.map((l) => (l.player === 'Ann' ? { ...l, player: 'Kit' } : l)) };
    const text = recap({ ...night, games: [blueWins, { ...blueWins, game: 2 }, third] });
    expect(bestLine(text, 'Won every game')).toBe('Won every game: Bo, Cy, Di and Ed (3 of 3), Ann (2 of 2)');
  });

  it('lists everyone tied for a best', () => {
    const tied = mapLines(night, (l) => (l.champ === 'Syndra' ? { ...l, k: 14 } : l));
    expect(bestLine(recap(tied), 'Most kills in a game')).toBe("Most kills in a game: Ivy, 14 (Kai'Sa, game 1) and Cy, 14 (Syndra, game 2)");
  });

  it('leaves out the damage line when no damage was recorded', () => {
    const text = recap(mapLines(night, (l) => ({ ...l, dmg: null })));
    expect(text).not.toContain('damage');
    expect(text).toContain('Best KDA in a game');
  });

  it('is just the heading for a night with no games', () => {
    expect(recap({ date: '2026-12-17', games: [] }, [night])).toBe('Thursday Customs: Thursday 17 December 2026');
  });
});
