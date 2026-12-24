/// <reference path="../src/vite-env.d.ts" />
/**
 * The organiser had drakes, void grubs, heralds, barons and Elder dragons
 * taken off the site. The stats file still has them, so check that they stay off.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BoxScore } from '../src/components/BoxScore.tsx';
import statsData from '../src/data/match-stats.json';
import { scoreLines } from '../src/lib/performance.ts';
import { PLAYER_COLS } from '../src/lib/statformat.ts';
import type { StatGame, StatsFile } from '../src/lib/stats.ts';
import { PlayerScreen } from '../src/screens/PlayerScreen.tsx';
import { player } from './helpers.ts';

const { nights } = statsData as StatsFile;
const LINES = scoreLines(nights);
const games = nights.flatMap((n) => n.games.map((g) => ({ date: n.date, g })));

const scoreboard = (date: string, g: StatGame) =>
  renderToStaticMarkup(createElement(BoxScore, { game: g, lines: LINES.filter((l) => l.date === date && l.game === g.game), showScores: true }));
/** What a reader sees, without the tags. */
const words = (html: string) => html.replace(/<[^>]+>/g, '');

const TAKEN_OFF = /\b(drake|dragon|grub|herald|baron|elder)s?\b/i;

describe('team objectives on the site', () => {
  it("shows only the towers and inhibitors under a game's scoreboard", () => {
    const withObjectives = games.filter(({ g }) => g.objectives);
    expect(withObjectives.length).toBeGreaterThan(0);
    for (const { date, g } of withObjectives) {
      const { blue, red } = g.objectives!;
      const html = scoreboard(date, g);
      expect(words(html)).toContain(`Towers ${blue.towers}–${red.towers} · Inhibitors ${blue.inhibitors}–${red.inhibitors}`);
      expect(html).not.toMatch(TAKEN_OFF);
    }
  });

  it('has none of the others in the stats columns or on a player page', () => {
    for (const c of PLAYER_COLS) expect(`${c.label} ${c.title}`).not.toMatch(TAKEN_OFF);
    const everyone = [...new Set(LINES.map((l) => l.line.player))].map((name) => player(name, 5, { jg: 0 }));
    const rated = new Map(everyone.map((p) => [p.name, p]));
    for (const { name } of everyone) {
      const html = renderToStaticMarkup(createElement(PlayerScreen, { name, players: everyone, rated, drop: 0.15, records: { nights: [] }, showScores: true }));
      expect(html).toContain('Stats by role');
      expect(html).not.toMatch(TAKEN_OFF);
    }
  });
});
