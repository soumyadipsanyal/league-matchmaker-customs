/// <reference path="../src/vite-env.d.ts" />
/**
 * The performance scores and the Rankings tab are for the organiser only:
 * unlocking with the normal password shows the ratings, never the scores.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import statsData from '../src/data/match-stats.json';
import type { Player } from '../src/lib/roster.ts';
import type { StatsFile } from '../src/lib/stats.ts';
import { PlayerScreen } from '../src/screens/PlayerScreen.tsx';
import { StatsScreen } from '../src/screens/StatsScreen.tsx';
import { player } from './helpers.ts';

const lines = (statsData as StatsFile).nights.flatMap((n) => n.games.flatMap((g) => [...g.blue, ...g.red]));
/** Everyone who has played, all with the same made-up rating. */
const everyone: Player[] = [...new Set(lines.map((l) => l.player))].map((name) => player(name, 5, { top: 0 }));
const ROSTER = new Map(everyone.map((p) => [p.name, p]));

/** What each level of unlocking gives the screens. */
const LEVELS = {
  locked: { rated: null, showScores: false },
  'normal password': { rated: ROSTER, showScores: false },
  organiser: { rated: ROSTER, showScores: true },
};
type Level = keyof typeof LEVELS;

const statsTab = (level: Level) => renderToStaticMarkup(createElement(StatsScreen, { ...LEVELS[level], drop: 0.15 }));
const page = (name: string, level: Level) =>
  renderToStaticMarkup(createElement(PlayerScreen, { ...LEVELS[level], name, players: everyone, drop: 0.15, records: { nights: [] } }));

/** The words that go with a score: its headings, its tile and the rank under it. */
const SCORE = />(Score|Avg score)<|\branked\b/;

describe('who sees the scores', () => {
  it.each(['locked', 'normal password'] as const)('hides them everywhere: %s', (level) => {
    expect(statsTab(level)).not.toContain('Rankings');
    for (const p of everyone) expect(page(p.name, level)).not.toMatch(SCORE);
  });

  it('still shows the ratings with the normal password', () => {
    const { name } = everyone[0];
    expect(page(name, 'normal password')).toContain('>Rating<');
    expect(page(name, 'normal password')).toContain('>Main rating<');
    expect(page(name, 'locked')).not.toMatch(/>(Main rating|Rating)</);
  });

  it('shows them to the organiser', () => {
    expect(statsTab('organiser')).toContain('Rankings');
    for (const p of everyone) {
      const html = page(p.name, 'organiser');
      // The tile, then a column in Stats by role and in Games, then the average in Champions.
      expect(html.match(/>Score</g)).toHaveLength(3);
      expect(html.match(/>Avg score</g)).toHaveLength(1);
    }
  });
});
