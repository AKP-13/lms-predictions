import { sql } from '@vercel/postgres';
import { USER_LEAGUE_ID_SQL } from './leagues';
import {
  CurrentGameId,
  CurrentGameResults,
  LeagueHeading,
  Results,
  RoundList,
  RoundListPick
} from './definitions';

export async function fetchResultsData({
  userId
}: {
  userId?: string | undefined;
}) {
  try {
    const data = await sql.query<Results>(
      `
    SELECT
        game_id
        , round_number
        , team_selected
        , team_opposing
        , team_selected_location
        , result_selected
        , correct
        , fpl_gw
        , team_selected_score
        , team_opposing_score
    FROM results
    WHERE user_id = ($1)
    ORDER BY game_id, round_number ASC;
    `,
      [userId]
    );

    const groupedData: Record<number, Results[]> = data.rows.reduce(
      (acc, current) => {
        const { game_id } = current;
        if (!acc[game_id]) {
          acc[game_id] = [];
        }
        acc[game_id].push(current);
        return acc;
      },
      {} as Record<number, Results[]>
    );

    return groupedData;
  } catch (error) {
    console.error('Database Error:', error);
    throw new Error('Failed to fetch results.');
  }
}

export async function fetchCurrentGameData({
  userId
}: {
  userId?: string | undefined;
}) {
  try {
    const leagueIdQuery = await sql.query<{ league_id: number | undefined }>(
      `SELECT ${USER_LEAGUE_ID_SQL} AS league_id;`,
      [userId]
    );

    const leagueId = leagueIdQuery?.rows?.[0]?.league_id;

    if (leagueId == null) {
      return {
        latestGameResults: [],
        latestGameId: null
      };
    }

    const queryResult = await sql.query<CurrentGameId>(
      `
      SELECT
        MAX(id) AS current_game_id
      FROM games
      WHERE league_id = ($1);
    `,
      [leagueId]
    );

    if (
      !queryResult.rows.length ||
      queryResult.rows[0].current_game_id == null
    ) {
      return {
        latestGameResults: [],
        latestGameId: null
      };
    }

    const latestGameId = queryResult.rows[0].current_game_id;

    const currentGameResults = await sql.query<CurrentGameResults>(
      `
        SELECT
            team_selected
            , team_opposing
            , team_selected_location
            , result_selected
            , correct
            , fpl_gw
            , round_number
            , team_selected_score
            , team_opposing_score
        FROM results
        WHERE game_id = ($2)
            AND user_id = ($1)
            AND league_id = ($3)
        ORDER BY round_number ASC;
    `,
      [userId, latestGameId, leagueId]
    );

    return {
      latestGameResults: currentGameResults.rows,
      latestGameId
    };
  } catch (error) {
    console.error('Database Error:', error);
    throw new Error('Failed to fetch current game results.');
  }
}

export async function fetchTileData({
  userId
}: {
  userId?: string | undefined;
}) {
  try {
    const gamesPlayedQuery = sql.query(
      `
        SELECT 
            CAST(COUNT(DISTINCT game_id) AS INT) AS games_played
            , MAX(round_number) AS furthest_round
        FROM results
        WHERE user_id = ($1);
    `,
      [userId]
    );
    const mostSelectedQuery = sql.query(
      `
        SELECT
            team_selected,
            CAST(COUNT(team_selected) AS INT) AS selection_count
        FROM results
        WHERE user_id = ($1)
        GROUP BY team_selected
        HAVING COUNT(team_selected) = (
            SELECT MAX(selection_count)
            FROM (
                SELECT 
                    COUNT(team_selected) AS selection_count
                FROM results
                WHERE user_id = ($1)
                GROUP BY team_selected
            )
        )
        ORDER BY selection_count DESC;
    `,
      [userId]
    );
    const teamSuccessRatesSql = sql.query(
      `
        WITH results AS (
            SELECT
                r.team_selected
                , CAST(count(r.team_selected) AS NUMERIC) AS times_selected
                , CAST(SUM(CASE WHEN r.correct IS TRUE THEN 1 ELSE 0 END) AS NUMERIC) AS times_correct
                , CAST(SUM(CASE WHEN r.correct IS FALSE THEN 1 ELSE 0 END) AS NUMERIC) AS times_incorrect
            FROM results r
            WHERE user_id = ($1)
                AND correct IS NOT NULL
            GROUP BY 1
            ORDER BY team_selected
        )

        SELECT 
        *
        , ROUND(times_correct / NULLIF(times_selected, 0) * 100, 0) AS perc_correct
        FROM results
        WHERE times_selected >= 3
        ORDER BY perc_correct DESC;
    `,
      [userId]
    );
    const bogeyTeamSql = sql.query(
      `
        WITH loss_counts AS (
            SELECT
                team_opposing
                , COUNT(team_opposing) AS loss_count
            FROM results
            WHERE user_id = ($1)
                AND correct = FALSE
            GROUP BY team_opposing
        )

        SELECT 
            team_opposing
            , loss_count
        FROM loss_counts
        WHERE loss_count = (
            SELECT 
                MAX(loss_count) 
            FROM loss_counts
        );
    `,
      [userId]
    );
    const homeAndAwaySuccessSql = sql.query(
      `
        SELECT 
            team_selected_location,
            SUM(CASE WHEN correct = TRUE THEN 1 ELSE 0 END) AS correct_count,
            COUNT(*) AS total_count,
            100 * SUM(CASE WHEN correct = TRUE THEN 1 ELSE 0 END) / COUNT(*) AS success_percentage
        FROM results
        WHERE user_id = ($1)
            AND correct IS NOT NULL
        GROUP BY team_selected_location;
    `,
      [userId]
    );
    const bogeyRoundNumberSql = sql.query(
      `
        WITH knocked_out_counts AS (
            SELECT
                DISTINCT round_number
                , COUNT(*) AS times_knocked_out
            FROM results
            WHERE user_id = ($1)
                AND correct = FALSE
            GROUP BY round_number
        )

        SELECT 
            round_number
            , times_knocked_out  
        FROM knocked_out_counts
        WHERE times_knocked_out = (
            SELECT
                MAX(times_knocked_out)
            FROM knocked_out_counts
        );
    `,
      [userId]
    );

    const data = await Promise.all([
      gamesPlayedQuery,
      mostSelectedQuery,
      teamSuccessRatesSql,
      bogeyTeamSql,
      homeAndAwaySuccessSql,
      bogeyRoundNumberSql
    ]);

    const gamesPlayed = {
      value: data[0].rows.length > 0 ? data[0].rows[0].games_played : 0,
      caption:
        data[0].rows.length > 0
          ? `Furthest round: ${data[0].rows[0].furthest_round}`
          : 'Join a league to start playing!'
    };

    const mostSelected = {
      value: data[1].rows.length > 0 ? data[1].rows[0].team_selected : 'N/A',
      caption:
        data[1].rows.length > 0
          ? `${data[1].rows[0].selection_count} time${data[1].rows[0].selection_count > 1 ? 's' : ''}`
          : 'N/A'
    };

    const mostSuccessful = {
      value: data[2].rows.length > 0 ? data[2].rows[0].team_selected : 'N/A',
      caption:
        data[2].rows.length > 0
          ? `${data[2].rows[0].perc_correct}% success rate`
          : 'More data required'
    };

    const leastSuccessful = {
      value:
        data[2].rows.length > 0
          ? data[2].rows[data[2].rows.length - 1].team_selected
          : 'N/A',
      caption:
        data[2].rows.length > 0
          ? `${data[2].rows[data[2].rows.length - 1].perc_correct}% success rate`
          : 'More data required'
    };

    const bogeyTeam = {
      value: data[3].rows.length > 0 ? data[3].rows[0].team_opposing : 'N/A',
      caption:
        data[3].rows.length > 0
          ? `${data[3].rows[0].loss_count} times`
          : 'Yet to be knocked out!'
    };

    const homeObjIdx = data[4].rows.findIndex(
      (obj) => obj.team_selected_location === 'Home'
    );

    const awayObjIdx = data[4].rows.findIndex(
      (obj) => obj.team_selected_location === 'Away'
    );

    const homeSuccess = {
      value:
        data[4].rows.length > 0 && homeObjIdx > -1
          ? `${data[4].rows[homeObjIdx]?.success_percentage}%`
          : 'N/A',
      caption:
        data[4].rows.length > 0 && homeObjIdx > -1
          ? `${data[4].rows[homeObjIdx].correct_count} / ${data[4].rows[homeObjIdx].total_count} picks`
          : 'No successful home picks'
    };

    const awaySuccess = {
      value:
        data[4].rows.length > 0 && awayObjIdx > -1
          ? `${data[4].rows[awayObjIdx]?.success_percentage}%`
          : 'N/A',
      caption:
        data[4].rows.length > 0 && awayObjIdx > -1
          ? `${data[4].rows[awayObjIdx].correct_count} / ${data[4].rows[awayObjIdx].total_count} picks`
          : 'No successful away picks'
    };

    const bogeyRoundNumber = {
      value:
        data[5].rows.length > 0
          ? `Round${data[5].rows.length > 1 ? 's' : ''} ${data[5].rows.map(({ round_number }) => round_number).join(', ')}`
          : 'N/A',
      caption:
        data[5].rows.length > 0
          ? `${data[5].rows[0].times_knocked_out ?? 0} times`
          : 'Yet to be knocked out!'
    };

    return {
      gamesPlayed,
      bogeyRoundNumber,
      mostSelected,
      mostSuccessful,
      leastSuccessful,
      bogeyTeam,
      homeSuccess,
      awaySuccess
    };
  } catch (error) {
    console.error('Database Error:', error);
    throw new Error('Failed to fetch card data.');
  }
}

export async function fetchLeagueInfo({
  userId
}: {
  userId?: string | undefined;
}) {
  try {
    const leagueIdQuery = await sql.query<{ league_name: string | undefined }>(
      `
        SELECT
            league_name
        FROM leagues
        WHERE id = ${USER_LEAGUE_ID_SQL};
      `,
      [userId]
    );

    const leagueName = leagueIdQuery?.rows?.[0]?.league_name;

    return leagueName;
  } catch (error) {
    console.error('Database Error:', error);
    throw new Error('Failed to fetch league info.');
  }
}

// The round is the game's round, the same for every player:
// the gameweeks of the latest game with picks before the pick week, plus one.
export async function fetchLeagueHeading({
  userId,
  gameweek
}: {
  userId: string;
  gameweek: number | null;
}): Promise<LeagueHeading | null> {
  try {
    const headingQuery = await sql.query<{
      league_name: string | null;
      round: number | null;
    }>(
      `
        WITH user_league AS (
            SELECT ${USER_LEAGUE_ID_SQL} AS league_id
        ), latest_game AS (
            SELECT
                MAX(id) AS id
            FROM games
            WHERE league_id = (SELECT league_id FROM user_league)
        )
        SELECT
            leagues.league_name
            , CASE WHEN latest_game.id IS NULL THEN NULL ELSE (
                SELECT
                    COUNT(DISTINCT fpl_gw)::int + 1
                FROM results
                WHERE game_id = latest_game.id
                    AND fpl_gw < ($2)
            ) END AS round
        FROM user_league
        JOIN leagues ON leagues.id = user_league.league_id
        CROSS JOIN latest_game;
      `,
      [userId, gameweek]
    );

    const row = headingQuery.rows[0];
    if (!row?.league_name) return null;

    return {
      leagueName: row.league_name,
      week:
        gameweek === null || row.round === null
          ? null
          : { round: row.round, gameweek }
    };
  } catch (error) {
    console.error('Database Error:', error);
    throw new Error('Failed to fetch the league heading.');
  }
}

// The round list of the latest game in the league of the user.
// The round stays at the gameweek of a pending pick. Without one, it is the pick week.
export async function fetchRoundList({
  userId,
  gameweek
}: {
  userId: string;
  gameweek: number | null;
}): Promise<RoundList | null> {
  try {
    const gameQuery = await sql.query<{
      league_id: number;
      league_name: string | null;
      game_id: number | null;
      game_number: number | null;
      entry_cost: number | null;
      currency: string | null;
      gameweek: number | null;
    }>(
      `
        WITH user_league AS (
            SELECT ${USER_LEAGUE_ID_SQL} AS league_id
        ), games_numbered AS (
            SELECT
                id
                , entry_cost
                , currency
                , ROW_NUMBER() OVER (ORDER BY id)::int AS game_number
            FROM games
            WHERE league_id = (SELECT league_id FROM user_league)
        ), latest_game AS (
            SELECT *
            FROM games_numbered
            ORDER BY id DESC
            LIMIT 1
        )
        SELECT
            user_league.league_id
            , leagues.league_name
            , latest_game.id AS game_id
            , latest_game.game_number
            , latest_game.entry_cost::float AS entry_cost
            , latest_game.currency
            , COALESCE((
                SELECT
                    MIN(fpl_gw)
                FROM results
                WHERE game_id = latest_game.id
                    AND correct IS NULL
            ), ($2)::int) AS gameweek
        FROM user_league
        JOIN leagues ON leagues.id = user_league.league_id
        LEFT JOIN latest_game ON TRUE;
      `,
      [userId, gameweek]
    );

    const game = gameQuery.rows[0];
    if (!game?.league_name) return null;
    if (game.game_id === null || game.game_number === null) {
      return { leagueName: game.league_name, game: null };
    }

    const totalsQuery = await sql.query<{
      round: number;
      round_1_picks: number;
      out_count: number;
    }>(
      `
        SELECT
            (COUNT(DISTINCT fpl_gw) FILTER (WHERE fpl_gw < ($2)))::int + 1 AS round
            , (COUNT(DISTINCT user_id) FILTER (WHERE fpl_gw = (
                SELECT
                    MIN(fpl_gw)
                FROM results
                WHERE game_id = ($1)
            )))::int AS round_1_picks
            , (COUNT(DISTINCT user_id) FILTER (WHERE correct IS FALSE))::int AS out_count
        FROM results
        WHERE game_id = ($1);
      `,
      [game.game_id, game.gameweek]
    );
    const totals = totalsQuery.rows[0];

    const summary = {
      gameNumber: game.game_number,
      pot: (game.entry_cost ?? 0) * totals.round_1_picks,
      currency: game.currency ?? 'GBP',
      outCount: totals.out_count
    };
    if (game.gameweek === null) {
      return {
        leagueName: game.league_name,
        game: { ...summary, round: null, gameweek: null, players: [] }
      };
    }

    // In round 1 the list has each member. Later, it has each player in the game.
    const playersQuery = await sql.query<
      { id: number; name: string | null; email: string } & {
        [K in keyof RoundListPick]: RoundListPick[K] | null;
      }
    >(
      `
        WITH picks AS (
            SELECT *
            FROM results
            WHERE game_id = ($1)
        ), in_the_game AS (
            SELECT
                user_id
            FROM picks
            WHERE fpl_gw < ($2)
            GROUP BY user_id
            HAVING BOOL_AND(correct IS TRUE)
                AND MIN(fpl_gw) = (SELECT MIN(fpl_gw) FROM picks)
        )
        SELECT
            users.id
            , users.name
            , users.email
            , picks.team_selected
            , picks.team_opposing
            , picks.team_selected_location
            , picks.result_selected
            , picks.correct
        FROM users
        LEFT JOIN picks ON picks.user_id = users.id
            AND picks.fpl_gw = ($2)
        WHERE CASE WHEN ($4)::int = 1
            THEN users.id IN (SELECT user_id FROM user_leagues WHERE league_id = ($3))
            ELSE users.id IN (SELECT user_id FROM in_the_game)
        END
        ORDER BY LOWER(COALESCE(users.name, users.email)), users.id;
      `,
      [game.game_id, game.gameweek, game.league_id, totals.round]
    );

    return {
      leagueName: game.league_name,
      game: {
        ...summary,
        round: totals.round,
        gameweek: game.gameweek,
        players: playersQuery.rows.map(({ id, name, email, ...pick }) => ({
          userId: String(id),
          name,
          email,
          pick:
            pick.team_selected === null ? null : (pick as RoundListPick)
        }))
      }
    };
  } catch (error) {
    console.error('Database Error:', error);
    throw new Error('Failed to fetch the round list.');
  }
}
