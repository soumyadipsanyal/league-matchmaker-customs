import '../styles/organiser.css';
import { teamNotes } from '../lib/teamnotes.ts';
import type { PublicPlayer } from '../lib/roster.ts';
import type { Teams } from '../lib/teams.ts';

/** "Why these teams": the reasons behind the game on screen, for answering the group chat. No ratings, locked or not. */
export function TeamNotes({ teams, gameIndex, pub }: { teams: Teams; gameIndex: number; pub: ReadonlyMap<string, PublicPlayer> }) {
  const notes = teamNotes(teams, gameIndex, pub);
  if (notes.length === 0) return null;
  return (
    <div className="og-why">
      <h3>Why these teams</h3>
      <ul className="note">
        {notes.map((n) => (
          <li key={n.text}>{n.text}</li>
        ))}
      </ul>
    </div>
  );
}
