import '../styles/extras.css';
import { SHUFFLE_TOLERANCE, WEIGHTS } from '../engine/constants.ts';
import { RECENT_NIGHTS } from '../lib/records.ts';

/** What adds to a game's score, in the order the list explains it. */
const SCORE: [what: string, cost: string][] = [
  ['Gap between the two team totals', `× ${WEIGHTS.teamGap}`],
  ['Biggest lane gap (ADC and support count together as bot lane)', `× ${WEIGHTS.maxLane}`],
  ['Average lane gap', `× ${WEIGHTS.avgLane}`],
  ['Each player off their main role', `+ ${WEIGHTS.offMain}`],
  ['and for each step down their list of roles', `+ ${WEIGHTS.steps}`],
  ['and if they were also off main in the last game they played', `+ ${WEIGHTS.offRoleAgain}`],
  ["and for each recent time in that same off-role (secondary roles don't count)", `+ ${WEIGHTS.sameOffRole}`],
  ['and for each recent game off main in any role', `+ ${WEIGHTS.offMainRecent}`],
  ["A role that isn't on their list at all", `+ ${WEIGHTS.unlisted}`],
];

/** The team maker's rules in the order it applies them. The numbers come from the code, so they can't fall out of date. */
function StepByStep({ drop }: { drop: number }) {
  return (
    <details className="ex-steps">
      <summary>Step by step</summary>
      <ol>
        <li>
          <b>Who's in, and what has happened.</b> Tonight's players, allowed one-tricks, "Adjust for tonight" and role requests; and each player's
          own history: their last game (however many they've missed since), how often they've been moved off their main role over the last{' '}
          {RECENT_NIGHTS} nights, and their sit-outs on earlier nights. Saved games count, and so do nights only typed in for Stats. Tonight's saved
          games count only with "Use today's match record" on.
        </li>
        <li>
          <b>Who sits out, before any teams exist.</b> In this order: anyone who sat out their own last game plays; then whoever has sat out least
          tonight goes first; then whoever has sat out least on earlier nights; then a fair draw among those still level. Ratings play no part.
        </li>
        <li>
          <b>Everyone's rating in each role.</b> Their main rating, less {Math.round(drop * 100)}% for each step down their list of roles, unless the
          roster sets an exact rating for that role. An allowed one-trick counts at its own rating if that is higher, only in the role or roles it is
          listed for. "Adjust for tonight" lowers every number that player has. A role they don't list counts one step below their lowest.
        </li>
        <li>
          <b>Role requests come first.</b> Anyone with a request plays that role in every game they're in: at most two per role, one on each team.
        </li>
        <li>
          <b>Top lane stays in its pool.</b> The two top laners always come from the same top-lane pool, unless a role request makes that impossible.
        </li>
        <li>
          <b>Each game is balanced, in order.</b> Every way of splitting the ten and handing out the roles that keeps steps 4 and 5 is scored, and
          the lowest score wins. What adds to the score:
          <table className="ex-score">
            <tbody>
              {SCORE.map(([what, cost]) => (
                <tr key={what}>
                  <th scope="row">{what}</th>
                  <td>{cost}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </li>
        <li>
          <b>Game by game.</b> After each game, whoever was off their main role is first in line for it in the next, and their counts go up: game 2 is
          made knowing game 1, and game 3 knowing both.
        </li>
        <li>
          <b>Shuffle</b> keeps the same sit-outs and requests and picks a different lineup within {SHUFFLE_TOLERANCE} of the best score.
        </li>
      </ol>
    </details>
  );
}

/** `drop` is the "drop per step" setting, as a fraction. */
export function Footer({ drop }: { drop: number }) {
  return (
    <footer className="band foot">
      <div className="wrap fgrid">
        <div>
          <h2>How teams are made</h2>
          <p>
            With more than ten, who sits out is drawn first: whoever has sat out least on earlier nights goes first, and everyone else level on that
            has an equal chance. Nobody sits out twice before everyone has sat out once, and anyone who sits out a game plays the next. Then each
            game's ten is split into two teams with totals as close as possible and lanes as even as they can be, preferring main roles. Nobody is off
            their main role two games running or keeps getting the same off-role (secondary roles can repeat), "last game" always means that
            player's own last game, and top laners always come from the same top-lane pool.
          </p>
          <StepByStep drop={drop} />
        </div>
        <div>
          <p>Made for our Thursday group. Not a Riot Games product.</p>
          <p className="fine">
            Thursday Customs was created under Riot Games' "Legal Jibber Jabber" policy using assets owned by Riot Games. Riot Games does not
            endorse or sponsor this project.
          </p>
        </div>
      </div>
    </footer>
  );
}
