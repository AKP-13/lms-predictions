import 'server-only';

import { db } from '@vercel/postgres';
import { FPL_BOOTSTRAP_URL, FPL_FIXTURES_URL } from './constants';
import { USER_LEAGUE_ID_SQL } from './leagues';
import {
  AcceptedPick,
  FplPickData,
  GamePick,
  PickRefusal,
  PickRequest,
  decidePick
} from './pick-rules';

export type SavedPick =
  | { ok: true; pick: AcceptedPick; gameNumber: number }
  | PickRefusal;

async function fetchFplJson(url: string) {
  const res = await fetch(url, {
    cache: 'no-store',
    signal: AbortSignal.timeout(5000)
  });
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return res.json();
}

// Never throws. It gives null when FPL does not answer, and then no pick is saved.
export async function fetchFplPickData(): Promise<FplPickData | null> {
  try {
    const [{ events, teams }, fixtures] = await Promise.all([
      fetchFplJson(FPL_BOOTSTRAP_URL),
      fetchFplJson(FPL_FIXTURES_URL)
    ]);
    if (![events, teams, fixtures].every(Array.isArray)) {
      throw new Error('FPL sent data in an unknown shape');
    }
    return { events, teams, fixtures };
  } catch (error) {
    console.error('Failed to fetch the FPL data for a pick:', error);
    return null;
  }
}

// Saves the pick in the current game of the user's league, or says why not.
export async function savePick({
  userId,
  request,
  fpl
}: {
  userId: string;
  request: PickRequest;
  fpl: FplPickData | null;
}): Promise<SavedPick> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const { rows: games } = await client.query<{
      id: number;
      league_id: number;
      game_number: number;
    }>(
      `SELECT id, league_id, (COUNT(*) OVER ())::int AS game_number
       FROM games
       WHERE league_id = ${USER_LEAGUE_ID_SQL}
       ORDER BY id DESC
       LIMIT 1`,
      [userId]
    );
    const game = games[0];

    let gamePicks: GamePick[] | null = null;
    if (game) {
      // Two requests of one player go one after the other, so the second one
      // reads the pick of the first. The lock ends with the transaction.
      await client.query('SELECT pg_advisory_xact_lock($1::int, $2::int)', [
        game.id,
        userId
      ]);
      const { rows } = await client.query<GamePick>(
        `SELECT user_id = $2 AS is_own, fpl_gw, team_selected, correct
         FROM results
         WHERE game_id = $1`,
        [game.id, userId]
      );
      gamePicks = rows;
    }

    const now = Date.now();
    const decision = decidePick({ request, fpl, gamePicks, now });
    if (!decision.ok) {
      await client.query('ROLLBACK');
      return decision;
    }

    const { pick } = decision;
    await client.query(
      `INSERT INTO results (
         user_id, game_id, league_id, team_selected, team_opposing,
         team_selected_location, result_selected, fpl_gw, round_number,
         prediction_submitted_time
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        userId,
        game.id,
        game.league_id,
        pick.team,
        pick.opponent,
        pick.location,
        pick.outcome,
        pick.gameweek,
        pick.round,
        new Date(now).toISOString()
      ]
    );
    await client.query('COMMIT');
    return { ok: true, pick, gameNumber: game.game_number };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
