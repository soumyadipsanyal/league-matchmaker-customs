import { describe, expect, it } from 'vitest';
import { ROLES } from '../src/lib/roles.ts';
import type { PublicPlayer } from '../src/lib/roster.ts';
import { teamsToText, type Teams, type TeamsGame } from '../src/lib/teams.ts';

// Made-up players throughout.
const byName = new Map<string, PublicPlayer>([['B', { name: 'B', roles: ['jg'], mains: ['jg'], ot: [{ champ: 'Master Yi', key: 'MasterYi', role: 'jg' }] }]]);

/** Each side is five names in role order; "B:MasterYi" is B on a one-trick. */
const game = (blue: string, red: string, out: string[] = []): TeamsGame => {
  const side = (s: string) =>
    s.split(' ').map((x, k) => {
      const [name, champ = null] = x.split(':');
      return { name, role: ROLES[k], champ };
    });
  return { blue: side(blue), red: side(red), out };
};
const teams = (games: TeamsGame[]): Teams => ({ games, players: [], allowed: [], adjust: {}, priority: [], seq: 1 });

const ONE = game('A B:MasterYi C D E', 'F G H I J', ['K', 'L']);
const TWO = game('K B C D E', 'L G H I J', ['A', 'F']);
const THREE = game('A B C D E', 'F G H I J');

const ALL_TEXT = `Thursday Customs: 3 games

Game 1: Blue v Red
Top: A v F
Jungle: B (Master Yi) v G
Mid: C v H
ADC: D v I
Support: E v J
Sitting out: K and L

Game 2: Blue v Red
Top: K v L
Jungle: B v G
Mid: C v H
ADC: D v I
Support: E v J
Sitting out: A and F

Game 3: Blue v Red
Top: A v F
Jungle: B v G
Mid: C v H
ADC: D v I
Support: E v J`;

const SINGLE_TEXT = `Thursday Customs: 1 game

Blue v Red
Top: A v F
Jungle: B (Master Yi) v G
Mid: C v H
ADC: D v I
Support: E v J
Sitting out: K and L`;

describe('teams as text', () => {
  it('holds every game', () => {
    expect(teamsToText(teams([ONE, TWO, THREE]), byName)).toBe(ALL_TEXT);
  });

  it('holds just the game asked for', () => {
    const t = teams([ONE, TWO, THREE]);
    expect(teamsToText(t, byName, 1)).toBe(`Thursday Customs: game 2 of 3

Blue v Red
Top: K v L
Jungle: B v G
Mid: C v H
ADC: D v I
Support: E v J
Sitting out: A and F`);
    // The first game too (index 0), with the one-trick in brackets.
    expect(teamsToText(t, byName, 0)).toBe(SINGLE_TEXT.replace('1 game', 'game 1 of 3'));
    // Nobody sits out: no line for it.
    expect(teamsToText(t, byName, 2)).not.toContain('Sitting out');
  });

  it('is the same either way when there is only one game', () => {
    expect(teamsToText(teams([ONE]), byName)).toBe(SINGLE_TEXT);
    expect(teamsToText(teams([ONE]), byName, 0)).toBe(SINGLE_TEXT);
  });
});
