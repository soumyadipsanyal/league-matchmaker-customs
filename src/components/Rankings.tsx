import '../styles/rankings.css';
import { useMemo, useState, type ReactNode } from 'react';
import { ChampIcon } from './Icons.tsx';
import { PlayerLink } from './PlayerLink.tsx';
import { fmt, plural } from '../lib/format.ts';
import { gameDate } from '../lib/history.ts';
import { minGamesForStars } from '../lib/medals.ts';
import { rankPlayers, scoreLines, scoreText, type ScorePart, type ScoreRow } from '../lib/performance.ts';
import { biggestLane, checkRanks, checkText, fairnessText, shownRating, type CheckedRow } from '../lib/rankcheck.ts';
import { fairness, laneEdges, rateGames, type RatedGame } from '../lib/ratingcheck.ts';
import { ROLE_NAME, roleWord, type Role } from '../lib/roles.ts';
import type { Player } from '../lib/roster.ts';
import { int, thou } from '../lib/statformat.ts';
import { champKey, type StatNight } from '../lib/stats.ts';

interface Row extends CheckedRow<ScoreRow> {
  minGames: number;
  /** Average rating edge over their lane opponents, to one decimal as shown; null when none of their games could be rated. */
  edge: number | null;
}

interface Col {
  key: string;
  label: string;
  title: string;
  /** What the column sorts by; null sorts last. */
  value: (r: Row) => number | string | null;
  cell: (r: Row) => ReactNode;
  cellTitle?: (r: Row) => string | undefined;
  className?: string;
  /** Sorts lowest first on the first tap: names, and ranks, where 1 is best. */
  lowFirst?: boolean;
}

const DASH = '–';
const signed = (v: number, text: string) => (v > 0 ? `+${text}` : v < 0 ? `\u2212${text}` : text);

function bestTitle({ best }: ScoreRow): string {
  const { champ, k, d, a } = best.line;
  return `${champ}, ${k}/${d}/${a}, game ${best.game}, ${gameDate(best.date)}`;
}

function edgeTitle(edge: number): string {
  if (edge === 0) return 'On average rated level with the player opposite them in lane';
  return `On average rated ${Math.abs(edge).toFixed(1)} ${edge > 0 ? 'higher' : 'lower'} than the player opposite them in lane`;
}

function Difference({ by }: { by: number }) {
  if (by === 0) return <>=</>;
  return by > 0 ? <span className="rk-up">▲ {by}</span> : <span className="rk-down">▼ {-by}</span>;
}

const standing = (part: ScorePart, label: string, title: string): Col => {
  const value = (r: Row) => {
    const v = r.row.parts[part];
    return v === undefined ? null : v * 100;
  };
  return { key: part, label, title, value, cell: (r) => int(value(r)) };
};

const RESULT_COLS: Col[] = [
  {
    key: 'rank',
    label: '#',
    title: 'Rank by score, among players with enough games',
    value: (r) => r.rank,
    cell: (r) => r.rank ?? DASH,
    cellTitle: (r) => (r.rank === null ? `Needs ${plural(r.minGames - r.row.games, 'more game')} to be ranked (${r.minGames} in all)` : undefined),
    lowFirst: true,
  },
  { key: 'player', label: 'Player', title: 'Player', value: (r) => r.row.player, cell: (r) => <PlayerLink name={r.row.player} />, lowFirst: true },
  {
    key: 'score',
    label: 'Score',
    title: 'Average game score, pulled towards 50 for few games. 50 is an average game in the role',
    value: (r) => r.row.score,
    cell: (r) => (
      <>
        {scoreText(r.row.score)}
        <span className="rk-bar" aria-hidden="true">
          <i style={{ width: `${r.row.score}%` }} />
        </span>
      </>
    ),
    className: 'rk-score',
  },
  { key: 'games', label: 'Games', title: 'Games with a score', value: (r) => r.row.games, cell: (r) => r.row.games },
  {
    key: 'average',
    label: 'Average',
    title: 'Plain average of their game scores, before it is pulled towards 50 for few games',
    value: (r) => r.row.average,
    cell: (r) => scoreText(r.row.average),
  },
  {
    key: 'best',
    label: 'Best',
    title: 'Their best game: the champion and its score',
    value: (r) => r.row.best.score,
    cell: ({ row: { best } }) => (
      <span className="rk-best">
        <ChampIcon champ={best.line.champ} champKey={champKey(best.line.champ)} />
        {best.score === null ? DASH : scoreText(best.score)}
      </span>
    ),
    cellTitle: (r) => bestTitle(r.row),
  },
  { key: 'record', label: 'W–L', title: 'Games won and lost; sorts by share won', value: (r) => r.row.wins / r.row.games, cell: (r) => `${r.row.wins}–${r.row.games - r.row.wins}` },
];

const STANDING_COLS: Col[] = [
  standing('kda', 'KDA', 'Standing in KDA'),
  standing('kp', 'KP', 'Standing in kill participation'),
  standing('dmgShare', 'DMG%', "Standing in share of the team's damage (not counted for supports)"),
  standing('goldShare', 'Gold%', "Standing in share of the team's gold (not counted for supports)"),
  standing('csm', 'CSM', 'Standing in creep score per minute (not counted for supports)'),
  standing('deaths', 'Deaths', 'Standing in deaths a minute: higher means fewer deaths a minute than others in the role'),
  standing('vspm', 'Vision', 'Standing in vision score per minute (only counted for supports)'),
];

const GOLD_COL: Col = {
  key: 'goldDiff',
  label: 'GD',
  title: 'Average gold lead over their lane opponent at the end of the game',
  value: (r) => r.row.goldDiff,
  cell: ({ row: { goldDiff } }) => {
    if (goldDiff === null) return DASH;
    const gold = Math.round(goldDiff);
    return signed(gold, thou(Math.abs(gold)));
  },
};

/** The comparison with the ratings, set apart on the right. */
const ratingCols = (role: Role | null): Col[] => [
  {
    key: 'rating',
    label: 'Rating',
    title: role ? `Their rating at ${roleWord(role)} (one-tricks not counted)` : 'Their main rating',
    value: (r) => r.rating,
    cell: (r) => (r.rating === null ? DASH : fmt(r.rating)),
    className: 'rk-edge',
  },
  {
    key: 'ratingRank',
    label: 'Rating rank',
    title: 'Rank by that rating, among the ranked players',
    value: (r) => r.check?.ratingRank ?? null,
    cell: (r) => r.check?.ratingRank ?? DASH,
    lowFirst: true,
  },
  {
    key: 'difference',
    label: 'Difference',
    title: 'Rating rank minus score rank: up means the stats place them higher than their rating does',
    value: (r) => r.check?.difference ?? null,
    cell: (r) => (r.check ? <Difference by={r.check.difference} /> : DASH),
    cellTitle: (r) => (r.check ? checkText(r.check, r.rank) : undefined),
  },
  {
    key: 'edge',
    label: 'Lane edge',
    title: 'How much higher or lower they were rated than the player opposite them, on average, in the roles and on the champions played',
    value: (r) => r.edge,
    cell: (r) => (r.edge === null ? DASH : signed(r.edge, Math.abs(r.edge).toFixed(1))),
    cellTitle: (r) => (r.edge === null ? undefined : edgeTitle(r.edge)),
  },
];

function RankTable({ rows, role }: { rows: Row[]; role: Role | null }) {
  const [sort, setSort] = useState<{ key: string; desc: boolean }>({ key: 'rank', desc: false });
  const against = ratingCols(role);
  const cols = [...RESULT_COLS, ...STANDING_COLS, GOLD_COL, ...against];
  const col = cols.find((c) => c.key === sort.key) ?? cols[0];
  // The sort is stable, so ties and unknowns keep the order the rows come in: by rank, then the unranked by score.
  const sorted = [...rows].sort((a, b) => {
    const va = col.value(a);
    const vb = col.value(b);
    // Unknowns ("–") go to the bottom whichever way the column is sorted.
    if (va === null || vb === null) return Number(va === null) - Number(vb === null);
    const d = typeof va === 'string' || typeof vb === 'string' ? String(va).localeCompare(String(vb)) : va - vb;
    return sort.desc ? -d : d;
  });
  const click = (c: Col) => setSort((s) => (s.key === c.key ? { key: c.key, desc: !s.desc } : { key: c.key, desc: !c.lowFirst }));
  return (
    <div className="scroll sscroll">
      <table className="rt st rankt">
        <thead>
          <tr>
            <td colSpan={RESULT_COLS.length} />
            <th scope="colgroup" colSpan={STANDING_COLS.length} className="rk-group" title="Where their games stand among all recorded games in the same role: 100 is the best, 50 the middle">
              Standings, 0 to 100
            </th>
            <td />
            <th scope="colgroup" colSpan={against.length} className="rk-group rk-edge">
              Against the ratings
            </th>
          </tr>
          <tr>
            {cols.map((c) => (
              <th
                scope="col"
                key={c.key}
                className={c.key === 'player' ? 'sticky' : c.className}
                aria-sort={sort.key === c.key ? (sort.desc ? 'descending' : 'ascending') : 'none'}
                title={c.title}
              >
                <button type="button" onClick={() => click(c)}>
                  {c.label}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.row.player} className={r.rank === null ? 'unranked' : undefined}>
              {cols.map((c) =>
                c.key === 'player' ? (
                  <th scope="row" key={c.key} className="sticky">
                    {c.cell(r)}
                  </th>
                ) : (
                  <td key={c.key} className={c.className ? `snum ${c.className}` : 'snum'} title={c.cellTitle?.(r)}>
                    {c.cell(r)}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const Side = ({ side }: { side: 'blue' | 'red' }) => <span className={`rk-${side}`}>{side === 'blue' ? 'Blue' : 'Red'}</span>;

function LaneGap({ g }: { g: RatedGame }) {
  const role = biggestLane(g);
  if (!role) return <>All lanes level</>;
  const lane = g.lanes[role];
  return (
    <>
      {ROLE_NAME[role]}:{' '}
      <span className="rk-blue">
        <PlayerLink name={lane.bluePlayer} />
      </span>{' '}
      {fmt(lane.blue)} v{' '}
      <span className="rk-red">
        <PlayerLink name={lane.redPlayer} />
      </span>{' '}
      {fmt(lane.red)}
    </>
  );
}

/** How even the teams were by today's ratings, and whether the favourite won. */
function Fairness({ games, skipped }: { games: RatedGame[]; skipped: number }) {
  const newest = [...games].reverse();
  return (
    <section className="card rk-fair" aria-labelledby="fair-h">
      <h2 id="fair-h">Were the teams fair?</h2>
      <p>{fairnessText(fairness(games))}</p>
      {newest.length > 0 && (
        <div className="scroll sscroll">
          <table className="rt st rankt">
            <thead>
              <tr>
                {['Game', 'Blue', 'Red', 'Gap', 'Favourite', 'Winner', 'Verdict', 'Biggest lane gap'].map((h, i, all) => (
                  <th scope="col" key={h} className={i === 0 ? 'sticky' : i === all.length - 1 ? 'xcol' : undefined}>
                    <span className="thl">{h}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {newest.map((g) => (
                <tr key={`${g.date}-${g.game}`}>
                  <th scope="row" className="sticky rk-when">
                    {/* Non-breaking spaces: on a phone it may only wrap between the night and the game. */}
                    {`${gameDate(g.date).replace(/ /g, '\u00a0')}\u00a0· Game\u00a0${g.game}`}
                  </th>
                  <td className="snum">{fmt(g.blue)}</td>
                  <td className="snum">{fmt(g.red)}</td>
                  <td className="snum">{fmt(g.gap)}</td>
                  <td className="snum">{g.favourite ? <Side side={g.favourite} /> : DASH}</td>
                  <td className="snum">
                    <Side side={g.winner} />
                  </td>
                  <td className="snum">{g.favouriteWon === null ? 'Too close to call' : g.favouriteWon ? 'Favourite won' : <span className="rk-down">Upset</span>}</td>
                  <td className="xcol">
                    <LaneGap g={g} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="note">
        Uses today's ratings in the roles and on the champions actually played (a one-trick counts when they played it in its role), not the ratings on the night,
        and ignores any Adjust for tonight.
        {skipped > 0 && ` ${plural(skipped, 'game')} couldn't be rated, because a player isn't in the roster or a role wasn't recorded.`}
      </p>
    </section>
  );
}

/**
 * Who the stats say is best, beside what the ratings say. For the organiser
 * only: it must never be rendered for anyone else.
 */
export function Rankings({ allNights, nights, role, rated, drop }: {
  /** Every recorded night: a game's score compares with all of them, whatever is picked. */
  allNights: StatNight[];
  /** The nights picked. */
  nights: StatNight[];
  role: Role | null;
  rated: Map<string, Player>;
  drop: number;
}) {
  const lines = useMemo(() => scoreLines(allNights), [allNights]);
  const { games, skipped } = useMemo(() => rateGames(nights, rated, drop), [nights, rated, drop]);
  const minGames = minGamesForStars(role ?? 'all');
  const rows = useMemo(() => {
    const scored = rankPlayers(lines, { role, dates: new Set(nights.map((n) => n.date)) });
    const edges = laneEdges(games, role);
    return checkRanks(scored, minGames, (name) => shownRating(rated.get(name), role, drop)).map((r): Row => {
      const edge = edges.get(r.row.player)?.edge;
      // Rounded here, so a hair either side of level shows and sorts as 0.0 (never −0.0).
      return { ...r, minGames, edge: edge === undefined ? null : Math.round(edge * 10) / 10 || 0 };
    });
  }, [lines, nights, role, games, rated, drop, minGames]);
  const at = role ? ` at ${roleWord(role)}` : '';

  return (
    <>
      <p className="note rk-note">
        Score: every game is compared with all the other recorded games in the same role, on KDA, kill participation, damage share, gold share, CS a minute and deaths
        a minute (for supports: KDA, kill participation, vision a minute and deaths a minute). 50 is an average game in that role. A player's score is their average,
        pulled towards 50 while they have few games. It only knows what the scoreboard shows.
      </p>
      <p className="note rk-note">
        Only shown when unlocked with the master password. A player needs {plural(minGames, 'game')}
        {at} to be ranked.
      </p>
      {rows.length === 0 ? <p className="note">Nobody has a scored game{at} in these games yet.</p> : <RankTable rows={rows} role={role} />}
      <Fairness games={games} skipped={skipped} />
    </>
  );
}
