// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { sql } from '@vercel/postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fetchRoundList } from './data';

// Needs a real database. vitest.config.ts loads the URLs from .env and .env.local.
const hasDatabase = Boolean(
  process.env.POSTGRES_URL && process.env.DATABASE_URL
);

describe.runIf(hasDatabase)('fetchRoundList against the database', () => {
  const tag = randomUUID();
  const userIds: string[] = [];
  const leagueIds: number[] = [];

  const email = (name: string) => `round-list-${name}-${tag}@example.com`;
  const arsenalHome = {
    team_selected: 'Arsenal',
    team_opposing: 'Chelsea',
    team_selected_location: 'Home',
    result_selected: 'Win'
  };

  // The first league is in round 1 of its second game.
  const firstRoundLeague = `Round list test league one ${tag}`;
  let ann: string;
  let bob: string;
  let noName: string;

  // The second league is in round 2. `loser` is out and `late` has no round 1 pick.
  const laterRoundLeague = `Round list test league two ${tag}`;
  const emptyLeague = `Round list test league three ${tag}`;
  let picked: string;
  let notYet: string;
  let loser: string;
  let late: string;
  let noGame: string;
  let noLeague: string;

  beforeAll(async () => {
    [ann, bob, noName] = await Promise.all([
      createUser('ann', 'Ann'),
      createUser('bob', 'Bob'),
      createUser('no-name', null)
    ]);

    const league = await createLeague(firstRoundLeague);
    for (const userId of [ann, bob, noName]) await enrol(userId, league);
    const oldGame = await createGame(league);
    await pick(bob, league, oldGame, 5, true);
    const game = await createGame(league);
    await pick(ann, league, game, 10, null);
    await pick(noName, league, game, 10, null);

    [picked, notYet, loser, late, noGame, noLeague] = await Promise.all([
      createUser('picked', 'Dee'),
      createUser('not-yet', 'Eve'),
      createUser('loser', 'Fay'),
      createUser('late', 'Gus'),
      createUser('no-game', 'Hal'),
      createUser('no-league', 'Ivy')
    ]);

    const laterLeague = await createLeague(laterRoundLeague);
    for (const userId of [picked, notYet, loser, late]) {
      await enrol(userId, laterLeague);
    }
    const laterGame = await createGame(laterLeague);
    await pick(picked, laterLeague, laterGame, 10, true);
    await pick(notYet, laterLeague, laterGame, 10, true);
    await pick(loser, laterLeague, laterGame, 10, false);
    await pick(picked, laterLeague, laterGame, 11, null);

    await enrol(noGame, await createLeague(emptyLeague));
  });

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

  it('lists each member of the league in round 1', async () => {
    expect(await fetchRoundList({ userId: ann, gameweek: 10 })).toEqual({
      leagueName: firstRoundLeague,
      game: {
        gameNumber: 2,
        round: 1,
        gameweek: 10,
        pot: 20,
        currency: 'GBP',
        outCount: 0,
        players: [
          {
            userId: ann,
            name: 'Ann',
            email: email('ann'),
            pick: { ...arsenalHome, correct: null }
          },
          { userId: bob, name: 'Bob', email: email('bob'), pick: null },
          {
            userId: noName,
            name: null,
            email: email('no-name'),
            pick: { ...arsenalHome, correct: null }
          }
        ]
      }
    });
  });

  const laterRound = () => ({
    leagueName: laterRoundLeague,
    game: {
      gameNumber: 1,
      round: 2,
      gameweek: 11,
      pot: 30,
      currency: 'GBP',
      outCount: 1,
      players: [
        {
          userId: picked,
          name: 'Dee',
          email: email('picked'),
          pick: { ...arsenalHome, correct: null }
        },
        { userId: notYet, name: 'Eve', email: email('not-yet'), pick: null }
      ]
    }
  });

  it('lists only the players who are in the game in a later round', async () => {
    expect(await fetchRoundList({ userId: picked, gameweek: 11 })).toEqual(
      laterRound()
    );
  });

  it('keeps the round after the deadline while a pick is pending', async () => {
    expect(await fetchRoundList({ userId: picked, gameweek: 12 })).toEqual(
      laterRound()
    );
  });

  it('keeps that round when the pick week is unknown', async () => {
    expect(await fetchRoundList({ userId: picked, gameweek: null })).toEqual(
      laterRound()
    );
  });

  it('gives no round when the pick week is unknown and no pick is pending', async () => {
    await sql.query(
      'UPDATE results SET correct = TRUE WHERE user_id = $1 AND fpl_gw = 11',
      [picked]
    );
    try {
      expect(
        await fetchRoundList({ userId: picked, gameweek: null })
      ).toEqual({
        leagueName: laterRoundLeague,
        game: { ...laterRound().game, round: null, gameweek: null, players: [] }
      });
    } finally {
      await sql.query(
        'UPDATE results SET correct = NULL WHERE user_id = $1 AND fpl_gw = 11',
        [picked]
      );
    }
  });

  it('gives no game when the league has no game', async () => {
    expect(await fetchRoundList({ userId: noGame, gameweek: 11 })).toEqual({
      leagueName: emptyLeague,
      game: null
    });
  });

  it('gives nothing to a user with no league', async () => {
    expect(await fetchRoundList({ userId: noLeague, gameweek: 11 })).toBeNull();
  });

  async function createUser(slug: string, name: string | null) {
    const { rows } = await sql.query<{ id: number }>(
      'INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id',
      [email(slug), name]
    );
    const id = String(rows[0].id);
    userIds.push(id);
    return id;
  }

  async function createLeague(name: string) {
    const { rows } = await sql.query<{ id: number }>(
      'INSERT INTO leagues (league_name) VALUES ($1) RETURNING id',
      [name]
    );
    leagueIds.push(rows[0].id);
    return rows[0].id;
  }

  async function enrol(userId: string, leagueId: number) {
    await sql.query(
      'INSERT INTO user_leagues (user_id, league_id) VALUES ($1, $2)',
      [userId, leagueId]
    );
  }

  async function createGame(leagueId: number) {
    const { rows } = await sql.query<{ id: number }>(
      `INSERT INTO games (start_date, entry_cost, currency, league_id)
       VALUES ('2026-01-01', 10, 'GBP', $1) RETURNING id`,
      [leagueId]
    );
    return rows[0].id;
  }

  async function pick(
    userId: string,
    leagueId: number,
    gameId: number,
    gameweek: number,
    correct: boolean | null
  ) {
    await sql.query(
      `INSERT INTO results (user_id, league_id, game_id, fpl_gw, team_selected,
         team_opposing, team_selected_location, result_selected, correct)
       VALUES ($1, $2, $3, $4, 'Arsenal', 'Chelsea', 'Home', 'Win', $5)`,
      [userId, leagueId, gameId, gameweek, correct]
    );
  }
});
