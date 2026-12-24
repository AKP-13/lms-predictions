// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { db, sql } from '@vercel/postgres';
import { afterAll, describe, expect, it } from 'vitest';
import { FixturesData, TeamsArr } from './definitions';
import { FplPickData, PickRequest } from './pick-rules';
import { savePick } from './picks';

// Needs a real database. vitest.config.ts loads the URLs from .env and .env.local.
const hasDatabase = Boolean(
  process.env.POSTGRES_URL && process.env.DATABASE_URL
);

const HOUR_MS = 60 * 60 * 1000;

const teams: TeamsArr = [
  { id: 1, name: 'Arsenal', short_name: 'ARS' },
  { id: 2, name: 'Brighton', short_name: 'BHA' },
  { id: 3, name: 'Chelsea', short_name: 'CHE' },
  { id: 4, name: 'Everton', short_name: 'EVE' }
];

function fplData(gameweek: number, hoursToKickoff = 24): FplPickData {
  const kickoff_time = new Date(
    Date.now() + hoursToKickoff * HOUR_MS
  ).toISOString();
  return {
    events: [{ id: gameweek, is_current: false, is_next: true }],
    teams,
    fixtures: [
      { event: gameweek, kickoff_time, team_h: 1, team_a: 2 },
      { event: gameweek, kickoff_time, team_h: 3, team_a: 4 }
    ] as FixturesData[]
  };
}

const request = (
  team: string,
  gameweek: number,
  outcome = 'Win'
): PickRequest => ({ team, gameweek, outcome });

// Each test has its own league, so the tests can run at the same time.
describe.runIf(hasDatabase).concurrent('savePick against the database', () => {
  const userIds: string[] = [];
  const leagueIds: number[] = [];

  afterAll(async () => {
    await sql.query('DELETE FROM results WHERE league_id = ANY($1)', [
      leagueIds
    ]);
    await sql.query('DELETE FROM user_leagues WHERE user_id = ANY($1)', [
      userIds
    ]);
    await sql.query('DELETE FROM games WHERE league_id = ANY($1)', [leagueIds]);
    await sql.query('DELETE FROM leagues WHERE id = ANY($1)', [leagueIds]);
    await sql.query('DELETE FROM users WHERE id = ANY($1)', [userIds]);
  });

  it('saves a round 1 pick in the latest game, with the match from FPL', async () => {
    const { leagueId, gameId: oldGame } = await createStartedGame();
    const userId = await createPlayer(leagueId);
    // A team from an old game is free again.
    await addPick(userId, oldGame, 20, 'Brighton', false);
    await createGame(leagueId);

    const saved = await savePick({
      userId,
      request: request('Brighton', 21, 'Draw'),
      fpl: fplData(21)
    });

    expect(saved).toEqual({
      ok: true,
      gameNumber: 2,
      pick: {
        team: 'Brighton',
        opponent: 'Arsenal',
        location: 'Away',
        outcome: 'Draw',
        gameweek: 21,
        round: 1
      }
    });
    const [, row, ...rest] = await picksOf(userId);
    expect(rest).toEqual([]);
    expect(row).toMatchObject({
      league_id: leagueId,
      team_selected: 'Brighton',
      team_opposing: 'Arsenal',
      team_selected_location: 'Away',
      result_selected: 'Draw',
      fpl_gw: 21,
      round_number: 1,
      correct: null,
      team_selected_score: null,
      team_opposing_score: null
    });
    const age = Date.now() - row.prediction_submitted_time.getTime();
    expect(Math.abs(age)).toBeLessThan(60_000);
  });

  it('saves a round 2 pick of a player who is in the game', async () => {
    const { leagueId, gameId } = await createStartedGame();
    const userId = await createPlayer(leagueId);
    await addPick(userId, gameId, 20, 'Chelsea', true);

    expect(
      await savePick({
        userId,
        request: request('Arsenal', 21),
        fpl: fplData(21)
      })
    ).toMatchObject({ ok: true, pick: { round: 2 } });
    expect(await picksOf(userId)).toHaveLength(2);
  });

  it('refuses a second pick for the round', async () => {
    const userId = await createPlayer(await createLeagueWithGame());
    await savePick({
      userId,
      request: request('Arsenal', 20),
      fpl: fplData(20)
    });

    expect(
      await savePick({
        userId,
        request: request('Chelsea', 20),
        fpl: fplData(20)
      })
    ).toMatchObject({ ok: false, status: 409 });
    expect(await picksOf(userId)).toMatchObject([{ team_selected: 'Arsenal' }]);
  });

  it('saves only one of the picks that arrive together', async () => {
    const userId = await createPlayer(await createLeagueWithGame());
    const picks = ['Arsenal', 'Brighton', 'Chelsea', 'Everton'];
    // Without open connections, the first pick ends before the others start.
    const connections = await Promise.all(picks.map(() => db.connect()));
    connections.forEach((connection) => connection.release());

    const outcomes = await Promise.all(
      picks.map((team) =>
        savePick({ userId, request: request(team, 20), fpl: fplData(20) })
      )
    );

    expect(outcomes.filter(({ ok }) => ok)).toHaveLength(1);
    expect(await picksOf(userId)).toHaveLength(1);
  });

  it('refuses a player who is out', async () => {
    const { leagueId, gameId } = await createStartedGame();
    const userId = await createPlayer(leagueId);
    await addPick(userId, gameId, 20, 'Chelsea', false);
    await expectRefused(userId, 'Arsenal', /out of this game/);
  });

  it('refuses a player who joins after round 1', async () => {
    const { leagueId } = await createStartedGame();
    await expectRefused(
      await createPlayer(leagueId),
      'Arsenal',
      /already started/
    );
  });

  it('refuses a team that the player used in this game', async () => {
    const { leagueId, gameId } = await createStartedGame();
    const userId = await createPlayer(leagueId);
    await addPick(userId, gameId, 20, 'Arsenal', true);
    await expectRefused(userId, 'Arsenal', /already used Arsenal/);
  });

  it('refuses a pick after the deadline', async () => {
    const userId = await createPlayer(await createLeagueWithGame());
    expect(
      await savePick({
        userId,
        request: request('Arsenal', 20),
        fpl: fplData(20, 1)
      })
    ).toMatchObject({ ok: false, status: 403 });
    expect(await picksOf(userId)).toEqual([]);
  });

  it('refuses a pick when the FPL data is missing', async () => {
    const userId = await createPlayer(await createLeagueWithGame());
    expect(
      await savePick({ userId, request: request('Arsenal', 20), fpl: null })
    ).toMatchObject({ ok: false, status: 503 });
    expect(await picksOf(userId)).toEqual([]);
  });

  it('refuses a user with no league', async () => {
    const userId = await createUser();
    expect(
      await savePick({
        userId,
        request: request('Arsenal', 20),
        fpl: fplData(20)
      })
    ).toMatchObject({ ok: false, status: 409 });
    expect(await picksOf(userId)).toEqual([]);
  });

  async function expectRefused(userId: string, team: string, reason: RegExp) {
    const before = await picksOf(userId);
    expect(
      await savePick({ userId, request: request(team, 21), fpl: fplData(21) })
    ).toMatchObject({ ok: false, reason: expect.stringMatching(reason) });
    expect(await picksOf(userId)).toEqual(before);
  }

  async function picksOf(userId: string) {
    const { rows } = await sql.query(
      'SELECT * FROM results WHERE user_id = $1 ORDER BY fpl_gw',
      [userId]
    );
    return rows;
  }

  async function createUser() {
    const { rows } = await sql.query<{ id: number }>(
      'INSERT INTO users (email) VALUES ($1) RETURNING id',
      [`pick-${randomUUID()}@example.com`]
    );
    const id = String(rows[0].id);
    userIds.push(id);
    return id;
  }

  async function createLeagueWithGame() {
    const leagueId = await createLeague();
    await createGame(leagueId);
    return leagueId;
  }

  // Gameweek 20 is round 1, and another player has a pick in it.
  async function createStartedGame() {
    const leagueId = await createLeague();
    const gameId = await createGame(leagueId);
    const otherPlayer = await createPlayer(leagueId);
    await addPick(otherPlayer, gameId, 20, 'Everton', true);
    return { leagueId, gameId };
  }

  async function createPlayer(leagueId: number) {
    const userId = await createUser();
    await sql.query(
      'INSERT INTO user_leagues (user_id, league_id) VALUES ($1, $2)',
      [userId, leagueId]
    );
    return userId;
  }

  async function createLeague() {
    const { rows } = await sql.query<{ id: number }>(
      'INSERT INTO leagues (league_name) VALUES ($1) RETURNING id',
      [`Pick test league ${randomUUID()}`]
    );
    leagueIds.push(rows[0].id);
    return rows[0].id;
  }

  async function createGame(leagueId: number) {
    const { rows } = await sql.query<{ id: number }>(
      `INSERT INTO games (start_date, entry_cost, league_id)
       VALUES ('2026-01-01', 0, $1) RETURNING id`,
      [leagueId]
    );
    return rows[0].id;
  }

  async function addPick(
    userId: string,
    gameId: number,
    gameweek: number,
    team: string,
    correct: boolean
  ) {
    await sql.query(
      `INSERT INTO results (user_id, league_id, game_id, fpl_gw, round_number,
         team_selected, team_opposing, team_selected_location, result_selected,
         correct)
       SELECT $1, league_id, id, $3, 1, $4, 'Leeds', 'Home', 'Win', $5
       FROM games WHERE id = $2`,
      [userId, gameId, gameweek, team, correct]
    );
  }
});
