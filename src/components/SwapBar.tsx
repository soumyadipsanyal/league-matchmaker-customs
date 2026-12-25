import '../styles/organiser.css';
import { andList, fmt } from '../lib/format.ts';
import type { PublicPlayer } from '../lib/roster.ts';
import { swapWarnings } from '../lib/teamnotes.ts';
import type { GameView, Teams } from '../lib/teams.ts';

interface Props {
  teams: Teams;
  gameIndex: number;
  pub: ReadonlyMap<string, PublicPlayer>;
  /** On: names can be tapped. */
  swapping: boolean;
  /** The first of the two, once tapped. */
  picked: string | null;
  /** The game's numbers now, and as the team maker made it. Only while unlocked. */
  now: GameView | null;
  before: GameView | null;
  disabled: boolean;
  onUndo: () => void;
}

/** Under the teams while swapping by hand, and for as long as the game has swaps: what was swapped, what it did to the balance, and Undo. */
export function SwapBar({ teams, gameIndex, pub, swapping, picked, now, before, disabled, onUndo }: Props) {
  const { swaps = [], out } = teams.games[gameIndex];
  if (!swapping && swaps.length === 0) return null;
  const warnings = swapWarnings(teams, gameIndex, pub, now !== null);
  return (
    <div className="sw-bar">
      <div className="sw-text" role="status">
        {swapping && (
          <p>
            {picked
              ? `Now tap who ${picked} trades places with, or ${picked} again to cancel.`
              : `Tap two players and they trade places.${out.length ? ' Anyone sitting out can come in too.' : ''}`}
          </p>
        )}
        {swaps.length > 0 && <p>Swapped by hand: {swaps.map((pair) => andList(pair)).join('; ')}.</p>}
        {swaps.length > 0 && now && before && (
          <p className="note">
            Gap {fmt(now.numbers.teamGap)}, was {fmt(before.numbers.teamGap)}. Balance score {fmt(now.numbers.score)}, was {fmt(before.numbers.score)} (lower is
            fairer).
          </p>
        )}
        {warnings.length > 0 && <p className="flagnote">{warnings.join(' ')}</p>}
      </div>
      {swaps.length > 0 && (
        <button type="button" className="btn ghost sm" onClick={onUndo} disabled={disabled}>
          {swaps.length > 1 ? 'Undo last' : 'Undo'}
        </button>
      )}
    </div>
  );
}
