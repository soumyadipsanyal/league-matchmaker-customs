import { describe, expect, it } from 'vitest';
import { biggestLane, checkRanks, checkText, fairnessText, ordinal, shownRating } from '../src/lib/rankcheck.ts';
import type { RatedGame } from '../src/lib/ratingcheck.ts';
import { player } from './helpers.ts';

/** Made-up rows: [player, games, score]. */
const rows = (...list: [string, number, number][]) => list.map(([name, games, score]) => ({ player: name, games, score }));
const from = (ratings: Record<string, number>) => (name: string) => ratings[name] ?? null;
const ranks = (list: ReturnType<typeof checkRanks>) => list.map((r) => [r.row.player, r.rank]);

describe('ranking by score', () => {
  it('numbers players with enough games, then lists the rest unranked by score', () => {
    const got = checkRanks(rows(['Ann', 1, 90], ['Bo', 3, 70], ['Cy', 2, 95], ['Di', 4, 60]), 3, from({}));
    expect(ranks(got)).toEqual([
      ['Bo', 1],
      ['Di', 2],
      ['Cy', null],
      ['Ann', null],
    ]);
  });

  it('shares a rank when the scores read the same, and skips the next', () => {
    const got = checkRanks(rows(['Ann', 3, 70], ['Bo', 3, 60.04], ['Cy', 3, 59.96], ['Di', 3, 59.94]), 3, from({}));
    expect(got.map((r) => r.rank)).toEqual([1, 2, 2, 4]);
  });

  it('ignores the order the rows come in, and copes with none', () => {
    expect(ranks(checkRanks(rows(['Ann', 3, 40], ['Bo', 3, 80]), 3, from({})))).toEqual([
      ['Bo', 1],
      ['Ann', 2],
    ]);
    expect(checkRanks([], 3, from({}))).toEqual([]);
  });
});

describe('against the ratings', () => {
  it('compares the two places: positive when the stats place someone higher', () => {
    const got = checkRanks(rows(['Ann', 3, 80], ['Bo', 3, 70], ['Cy', 3, 60]), 3, from({ Ann: 4, Bo: 6, Cy: 8 }));
    expect(got.map((r) => r.check)).toEqual([
      { ratingRank: 3, scoreRank: 1, of: 3, difference: 2 },
      { ratingRank: 2, scoreRank: 2, of: 3, difference: 0 },
      { ratingRank: 1, scoreRank: 3, of: 3, difference: -2 },
    ]);
  });

  it('shares a place between equal ratings, rounding noise included', () => {
    const got = checkRanks(rows(['Ann', 3, 80], ['Bo', 3, 70], ['Cy', 3, 60], ['Di', 3, 50]), 3, from({ Ann: 0.3, Bo: 0.1 + 0.2, Cy: 5, Di: 0.2 }));
    expect(got.map((r) => r.check?.ratingRank)).toEqual([2, 2, 1, 4]);
  });

  it('keeps unranked players out of the rating ranks, but still gives their rating', () => {
    const got = checkRanks(rows(['Ann', 3, 80], ['Bo', 1, 70]), 3, from({ Ann: 4, Bo: 9 }));
    expect(got[0].check).toEqual({ ratingRank: 1, scoreRank: 1, of: 1, difference: 0 });
    expect(got[1]).toMatchObject({ rank: null, rating: 9, check: null });
  });

  it("doesn't let a ranked guest with no rating shift everyone else", () => {
    const got = checkRanks(rows(['Guest', 3, 90], ['Ann', 3, 80], ['Bo', 3, 70]), 3, from({ Ann: 7, Bo: 6 }));
    expect(got.map((r) => r.rank)).toEqual([1, 2, 3]);
    expect(got.map((r) => r.check?.difference ?? null)).toEqual([null, 0, 0]);
    expect(checkText(got[1].check!, got[1].rank)).toBe('Rated 1st of 2, 1st on score (counting only ranked players with a rating)');
  });

  it('puts the comparison in words', () => {
    expect(checkText({ ratingRank: 6, scoreRank: 3, of: 14, difference: 3 }, 3)).toBe('Rated 6th of 14, 3rd on score');
    expect([1, 2, 3, 4, 10, 11, 12, 13, 20, 21, 22, 23, 111].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '10th', '11th', '12th', '13th', '20th', '21st', '22nd', '23rd', '111th']);
  });
});

describe('the rating shown', () => {
  const ann = player('Ann', 8, { mid: 0, top: 2 }, [{ key: 'Ahri', role: 'top', rating: 9.5 }]);

  it('is the main rating under All roles, and the rating in the role otherwise', () => {
    expect(shownRating(ann, null, 0.1)).toBe(8);
    expect(shownRating(ann, 'mid', 0.1)).toBe(8);
    // One-tricks aren't counted.
    expect(shownRating(ann, 'top', 0.1)).toBeCloseTo(6.4);
    expect(shownRating({ ...ann, roleRatings: { top: 5 } }, 'top', 0.1)).toBe(5);
  });

  it("is unknown for a guest or a role they don't list", () => {
    expect(shownRating(undefined, null, 0.1)).toBeNull();
    expect(shownRating(ann, 'sp', 0.1)).toBeNull();
  });

  it('is one step off main in any role while no roles are set', () => {
    expect(shownRating(player('Bo', 5, {}), 'adc', 0.1)).toBeCloseTo(4.5);
  });
});

describe('the fairness card', () => {
  const lane = (blue: number, red: number) => ({ bluePlayer: 'Ann', blue, redPlayer: 'Bo', red });
  const lanes = (mid: [number, number], sp: [number, number]): Pick<RatedGame, 'lanes'> => ({
    lanes: { top: lane(5, 5), jg: lane(5, 5), mid: lane(...mid), adc: lane(5, 5), sp: lane(...sp) },
  });

  it('finds the most lopsided lane, whichever side it favours', () => {
    expect(biggestLane(lanes([5, 6], [3, 7]))).toBe('sp');
    expect(biggestLane(lanes([9, 6], [3, 5]))).toBe('mid');
    expect(biggestLane(lanes([4, 6], [6, 4]))).toBe('mid');
    expect(biggestLane(lanes([5, 5], [5, 5]))).toBeNull();
  });

  it('sums the games up in words', () => {
    expect(fairnessText({ games: 7, called: 5, favouriteWon: 3, averageGap: 1.25 })).toBe(
      "By today's ratings the higher-rated side won 3 of the 5 games that had a favourite. 2 were within 0.5 and too close to call. Average gap: 1.25.",
    );
    expect(fairnessText({ games: 2, called: 1, favouriteWon: 0, averageGap: 1 })).toBe(
      "By today's ratings the higher-rated side lost the only game that had a favourite. 1 was within 0.5 and too close to call. Average gap: 1.",
    );
    expect(fairnessText({ games: 2, called: 2, favouriteWon: 2, averageGap: 1 })).toContain('No game was within 0.5.');
    expect(fairnessText({ games: 3, called: 0, favouriteWon: 0, averageGap: 0.2 })).toContain('all 3 games were within 0.5');
    expect(fairnessText({ games: 1, called: 0, favouriteWon: 0, averageGap: 0.2 })).toContain('the only game was within 0.5');
    expect(fairnessText({ games: 0, called: 0, favouriteWon: 0, averageGap: 0 })).toBe('None of these games could be rated.');
  });
});
