import { Fragment, useState } from 'react';
import manifest, { historyNights } from 'virtual:asset-manifest';
import statsData from '../data/match-stats.json';
import { BoxScore, BoxScoreKey } from '../components/BoxScore.tsx';
import { PlayerLink } from '../components/PlayerLink.tsx';
import { assetUrl } from '../lib/assets.ts';
import { copyText } from '../lib/clipboard.ts';
import { plural } from '../lib/format.ts';
import { nightLabel, shotsFor } from '../lib/history.ts';
import { scoreLines } from '../lib/performance.ts';
import { nightRecap } from '../lib/recap.ts';
import type { StatGame, StatNight, StatsFile } from '../lib/stats.ts';
import type { RecordGame, RecordsFile } from '../lib/records.ts';
import { ROLES, ROLE_NAME } from '../lib/roles.ts';

const STATS = statsData as StatsFile;
/** Every recorded line, scored once for the whole screen: each game is compared with all the others. */
const LINES = scoreLines(STATS.nights);

/** Who sat a game out; nothing when nobody did. */
function SatOut({ names }: { names: string[] }) {
  if (names.length === 0) return null;
  return (
    <p className="note">
      Sat out:{' '}
      {names.map((n, i) => (
        <Fragment key={n}>
          {i > 0 && ', '}
          <PlayerLink name={n} />
        </Fragment>
      ))}
    </p>
  );
}

/** The saved teams, for a game whose scoreboard isn't in the stats file yet. */
function Lineup({ g }: { g: RecordGame }) {
  return (
    <div className="lineup">
      <table>
        <thead>
          <tr>
            <th scope="col" className="b">
              Blue side
            </th>
            <th scope="col" className="rlh">
              <span className="sr">Role</span>
            </th>
            <th scope="col" className="r">
              Red side
            </th>
          </tr>
        </thead>
        <tbody>
          {ROLES.map((r, k) => (
            <tr key={r}>
              <td className="b">{g.blue[k] && <PlayerLink name={g.blue[k].name} />}</td>
              <td className="rlh">{ROLE_NAME[r]}</td>
              <td className="r">{g.red[k] && <PlayerLink name={g.red[k].name} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <SatOut names={g.out} />
    </div>
  );
}

function Shots({ paths, label }: { paths: string[]; label: string }) {
  return (
    <div className="shots">
      {paths.map((p, i) => {
        const url = assetUrl(p);
        if (!url) return null;
        return (
          <a key={p} href={url} target="_blank" rel="noopener" title="Open full size">
            <img src={url} loading="lazy" decoding="async" alt={`${label} screenshot${paths.length > 1 ? ` ${i + 1}` : ''}`} />
          </a>
        );
      })}
    </div>
  );
}

/** Copies the night's results as plain text for the group chat (no ratings, no scores). */
function CopyRecap({ night }: { night: StatNight }) {
  const [copied, setCopied] = useState<'' | 'ok' | 'fail'>('');

  async function copy() {
    const ok = await copyText(nightRecap(night, LINES));
    setCopied(ok ? 'ok' : 'fail');
    window.setTimeout(() => setCopied(''), 2500);
  }

  return (
    <div className="act bx-recap">
      <button type="button" className="btn ghost sm" onClick={copy}>
        {copied === 'ok' ? 'Copied' : copied === 'fail' ? "Couldn't copy" : 'Copy recap'}
      </button>
      <p className="note">Copies the results and bests of the night as plain text for the group chat.</p>
    </div>
  );
}

function Night({ date, saved, done, showScores }: { date: string; saved: RecordGame[]; done: boolean; showScores: boolean }) {
  const [open, setOpen] = useState(false);
  const shots = shotsFor(date, manifest);
  const statNight = STATS.nights.find((n) => n.date === date);
  const recorded = statNight?.games ?? [];
  const games = [...new Set([...shots.games.keys(), ...recorded.map((g) => g.game), ...saved.map((_, i) => i + 1)])].sort((a, b) => a - b);
  const shotCount = [...shots.games.values()].reduce((s, l) => s + l.length, 0) + shots.other.length;
  const result = (g: StatGame | undefined) =>
    g ? <span className={`res ${g.winner}`}>{g.winner === 'blue' ? 'Blue' : 'Red'} side won · {g.duration}</span> : null;

  return (
    <details className="night" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span className="nt">{nightLabel(date)}</span>
        <span className="nmeta">
          {games.length ? plural(games.length, 'game') : 'No games yet'}
          {shotCount > 0 && ` · ${plural(shotCount, 'screenshot')}`}
          {done && ' · All matches done'}
        </span>
        <svg className="gl chev" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </summary>
      {open && (
        <div className="nbody">
          {statNight && recorded.length > 0 && <CopyRecap night={statNight} />}
          {done && recorded.length === 0 && <p className="note">All matches done. The screenshots and stats will be up soon.</p>}
          {games.length === 0 && shots.other.length === 0 && <p className="note">No screenshots for this night yet.</p>}
          {games.map((n) => {
            const paths = shots.games.get(n) ?? [];
            const played = recorded.find((g) => g.game === n);
            return (
              <section className="hgame" key={n}>
                <h3>
                  Game {n} {result(played)}
                </h3>
                {played ? (
                  <>
                    <BoxScore game={played} lines={LINES.filter((l) => l.date === date && l.game === n)} showScores={showScores} />
                    {saved[n - 1] && <SatOut names={saved[n - 1].out} />}
                  </>
                ) : (
                  saved[n - 1] && <Lineup g={saved[n - 1]} />
                )}
                {paths.length ? <Shots paths={paths} label={`Game ${n}`} /> : <p className="note">No screenshot for this game yet.</p>}
              </section>
            );
          })}
          {showScores && recorded.length > 0 && <BoxScoreKey />}
          {shots.other.length > 0 && (
            <section className="hgame">
              <h3>More from the night</h3>
              <Shots paths={shots.other} label={nightLabel(date)} />
            </section>
          )}
        </div>
      )}
    </details>
  );
}

/** `showScores` adds the performance scores: for the organiser only. */
export function HistoryScreen({ records, showScores }: { records: RecordsFile; showScores: boolean }) {
  /** Nights with a screenshot folder, recorded stats or saved games, newest first. */
  const NIGHTS = [...new Set([...historyNights, ...STATS.nights.map((n) => n.date), ...records.nights.map((n) => n.date)])].sort().reverse();
  return (
    <section className="band">
      <div className="wrap">
        <div className="sec-head">
          <h1>Match history</h1>
          <p className="sub">
            Every Thursday: each game's scoreboard and screenshots. Tap a night to open it, a name for that player's page, and a screenshot to see it
            full size.
          </p>
        </div>
        {NIGHTS.length === 0 ? (
          <p className="note">No nights yet.</p>
        ) : (
          <div className="nights">
            {NIGHTS.map((d) => (
              <Night
                key={d}
                date={d}
                saved={records.nights.find((n) => n.date === d)?.games ?? []}
                done={records.nights.find((n) => n.date === d)?.done === true}
                showScores={showScores}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
