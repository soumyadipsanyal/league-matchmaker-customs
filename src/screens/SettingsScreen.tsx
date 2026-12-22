import '../styles/extras.css';
import { useState } from 'react';
import { AssetImg, RoleGlyph, monogram, useBrokenImages } from '../components/Icons.tsx';
import statsData from '../data/match-stats.json';
import { DEFAULT_STEP_DROP, STEP_DROP_MAX, STEP_DROP_MIN } from '../engine/constants.ts';
import { assetState, backgroundFiles, backgroundLabel, imageSpecs } from '../lib/assets.ts';
import { fmt, plural } from '../lib/format.ts';
import { nightLabel } from '../lib/history.ts';
import { ROLES, ROLE_FILE } from '../lib/roles.ts';
import type { PublicPlayer } from '../lib/roster.ts';
import type { StatsFile } from '../lib/stats.ts';
import { clearSaved } from '../lib/storage.ts';

/** Nights with at least one game recorded for Stats, oldest first. */
const STAT_NIGHTS = (statsData as StatsFile).nights.filter((n) => n.games.length > 0).sort((a, b) => a.date.localeCompare(b.date));
const STAT_GAMES = STAT_NIGHTS.reduce((sum, n) => sum + n.games.length, 0);
const LATEST_NIGHT = STAT_NIGHTS.at(-1);

/** Clears this device's saved choices and starts the page afresh, once the user has agreed. */
function forgetEverything() {
  if (!window.confirm("Forget everything the site has saved on this device? This can't be undone.")) return;
  clearSaved();
  window.location.reload();
}

interface Props {
  players: PublicPlayer[];
  drop: number;
  onDrop: (d: number) => void;
  /** 'random', 'none' or a background file path. */
  background: string;
  onBackground: (b: string) => void;
}

function Placeholder({ path }: { path: string }) {
  const role = ROLES.find((r) => path.endsWith(`/${ROLE_FILE[r]}.png`) && path.includes('/roles/'));
  if (role) return <RoleGlyph role={role} className="gl big" />;
  if (path.includes('/champions/')) {
    const key = path.split('/').pop()!.replace(/\.png$/, '');
    return (
      <span className="hx big">
        <span className="mono">{monogram(key.replace(/([a-z])([A-Z])/g, '$1 $2'))}</span>
      </span>
    );
  }
  return <span className="mapph" />;
}

export function SettingsScreen({ players, drop, onDrop, background, onBackground }: Props) {
  const broken = useBrokenImages();
  const pct = Math.round(drop * 100);
  const groups = imageSpecs(players);
  const all = groups.flatMap((g) => g.items);
  const found = all.filter((i) => assetState(i.path).kind === 'found' && !broken.has(i.path)).length;
  // Open while an image is missing or won't load, until the user opens or closes it themselves.
  const [imagesOpen, setImagesOpen] = useState<boolean | null>(null);

  return (
    <section className="band">
      <div className="wrap settings">
        <div className="sec-head">
          <h1>Settings</h1>
          <p className="sub">Saved on this device.</p>
        </div>

        <div className="card">
          <h2>Drop per step</h2>
          <p className="sub">
            Each step down a player's list of roles takes this much off their main rating. A 10 one step off main counts as {fmt(10 * (1 - drop))}; two
            steps off, {fmt(Math.max(0, 10 * (1 - 2 * drop)))}.
          </p>
          <div className="range">
            <input
              type="range"
              min={STEP_DROP_MIN * 100}
              max={STEP_DROP_MAX * 100}
              step={1}
              value={pct}
              onChange={(e) => onDrop(Number(e.target.value) / 100)}
              aria-label="Drop per step, in per cent"
            />
            <output className="big-n">{pct}%</output>
            <button type="button" className="btn ghost sm" onClick={() => onDrop(DEFAULT_STEP_DROP)} disabled={pct === Math.round(DEFAULT_STEP_DROP * 100)}>
              Reset to {Math.round(DEFAULT_STEP_DROP * 100)}%
            </button>
          </div>
          <p className="note">Changing this re-rates everyone straight away, including teams already on the board. Press Make teams again to rebalance.</p>
        </div>

        <div className="card">
          <h2>Background</h2>
          <p className="sub">
            Champion splash art behind the page, darkened so everything stays readable. Add JPG or PNG files to <code>public/assets/backgrounds</code>{' '}
            (any file names).
          </p>
          {backgroundFiles.length === 0 ? (
            <p className="note">No backgrounds added yet, so the page is plain navy.</p>
          ) : (
            <div className="bgpick" role="group" aria-label="Background">
              <button type="button" className="bgtile" aria-pressed={background === 'random'} onClick={() => onBackground('random')}>
                <span className="bgthumb word">Random</span>
                <span>A different one each visit</span>
              </button>
              <button type="button" className="bgtile" aria-pressed={background === 'none'} onClick={() => onBackground('none')}>
                <span className="bgthumb word">None</span>
                <span>Plain navy</span>
              </button>
              {backgroundFiles.map((f) => (
                <button key={f} type="button" className="bgtile" aria-pressed={background === f} onClick={() => onBackground(f)}>
                  <span className="bgthumb">
                    <AssetImg path={f} fallback={<span className="word">?</span>} />
                  </span>
                  <span>{backgroundLabel(f)}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <h2>What's loaded</h2>
          <ul className="ex-facts">
            <li>{plural(players.length, 'player')} on the roster</li>
            <li>
              {plural(STAT_GAMES, 'game')} recorded for Stats, over {plural(STAT_NIGHTS.length, 'night')}
            </li>
            {LATEST_NIGHT && <li>Latest night in Stats: {nightLabel(LATEST_NIGHT.date)}</li>}
          </ul>
        </div>

        <details className="night ex-fold" open={imagesOpen ?? found < all.length} onToggle={(e) => setImagesOpen(e.currentTarget.open)}>
          <summary>
            <h2>Images</h2>
            <span className="nmeta">
              {found} of {all.length} found
            </span>
            <svg className="gl chev" viewBox="0 0 24 24" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </summary>
          <div className="nbody">
            <p className="sub">
              {found} of {all.length} found. Drop official PNGs into <code>public/assets</code> using the exact file names below (letter case matters on
              GitHub Pages). Anything missing uses the drawn placeholder.
            </p>
            {groups.map((g) => (
              <div key={g.group} className="imgs">
                <h3>{g.group}</h3>
                <ul>
                  {g.items.map((i) => {
                    const st = assetState(i.path);
                    const isBroken = st.kind === 'found' && broken.has(i.path);
                    return (
                      <li key={i.path} className={st.kind === 'found' && !isBroken ? 'ok' : 'miss'}>
                        <span className="thumb">
                          <AssetImg path={i.path} fallback={<Placeholder path={i.path} />} />
                        </span>
                        <span className="iinfo">
                          <b>{i.what}</b>
                          <code>public/{i.path}</code>
                        </span>
                        <span className="istate">
                          {isBroken
                            ? "Found, but it won't load"
                            : st.kind === 'found'
                              ? 'Found'
                              : st.kind === 'wrong-case'
                                ? `Rename ${st.actual.split('/').pop()} to ${i.path.split('/').pop()}`
                                : 'Missing'}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            <p className="note">After adding files, refresh this page (or run the build again for the deployed site).</p>
          </div>
        </details>

        <div className="card">
          <h2>This device</h2>
          <p className="sub">
            The site keeps a few things on this device so they're still here next time: who's selected, tonight's adjustments and role requests, the
            teams on the board, these settings and a copy of the saved games. Never the password or any rating.
          </p>
          <button type="button" className="btn ghost sm ex-forget" onClick={forgetEverything}>
            Forget everything saved on this device
          </button>
        </div>
      </div>
    </section>
  );
}
