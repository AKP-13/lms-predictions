import { FixturesData, TeamLocation, TeamsArr } from './definitions';
import {
  GameweekEvent,
  resolvePredictionGameweek,
  returnSubmissionDeadline
} from './gameweek';

export type FplPickData = {
  events: GameweekEvent[];
  teams: TeamsArr;
  fixtures: FixturesData[];
};

// What the browser sends. `gameweek` is the one that the player saw.
export type PickRequest = {
  team?: unknown;
  outcome?: unknown;
  gameweek?: unknown;
};

export type GamePick = {
  is_own: boolean;
  fpl_gw: number;
  team_selected: string;
  correct: boolean | null;
};

export type AcceptedPick = {
  team: string;
  opponent: string;
  location: TeamLocation;
  outcome: 'Win' | 'Draw';
  gameweek: number;
  round: number;
};

export type PickRefusal = { ok: false; status: number; reason: string };

export type PickDecision = { ok: true; pick: AcceptedPick } | PickRefusal;

const refuse = (status: number, reason: string): PickRefusal => ({
  ok: false,
  status,
  reason
});

const refuseWithoutFplData = () =>
  refuse(
    503,
    'Predictions are unavailable right now. Please try again shortly.'
  );

function resolvePickWeek(fpl: FplPickData | null) {
  const gameweek = resolvePredictionGameweek(fpl?.events);
  if (!fpl || gameweek === null) return null;

  const fixtures = fpl.fixtures.filter(({ event }) => event === gameweek);
  const kickoff = ({ kickoff_time }: FixturesData) =>
    kickoff_time ? new Date(kickoff_time).getTime() : NaN;
  const deadline = returnSubmissionDeadline({
    predictionWeekFixtures: fixtures
      .filter((fixture) => !Number.isNaN(kickoff(fixture)))
      .sort((a, b) => kickoff(a) - kickoff(b))
  });

  return deadline === null ? null : { gameweek, fixtures, deadline };
}

// Decides if the server accepts a pick. `gamePicks` holds the picks of all
// players in the current game, or null when the player has no game to join.
export function decidePick({
  request,
  fpl,
  gamePicks,
  now
}: {
  request: PickRequest;
  fpl: FplPickData | null;
  gamePicks: GamePick[] | null;
  now: number;
}): PickDecision {
  const week = resolvePickWeek(fpl);
  if (!fpl || !week) return refuseWithoutFplData();
  const { gameweek, fixtures, deadline } = week;

  // A game does not cross two seasons, so a pick for a later gameweek means
  // that the latest game is from last season.
  if (!gamePicks || gamePicks.some(({ fpl_gw }) => fpl_gw > gameweek)) {
    return refuse(409, 'There is no game for you to join right now.');
  }

  const earlierPicks = gamePicks.filter(({ fpl_gw }) => fpl_gw < gameweek);
  const earlierGameweeks = new Set(earlierPicks.map(({ fpl_gw }) => fpl_gw));
  const round = earlierGameweeks.size + 1;
  const ownEarlierPicks = earlierPicks.filter(({ is_own }) => is_own);

  if (round > 1) {
    const firstGameweek = Math.min(...earlierGameweeks);
    if (!ownEarlierPicks.some(({ fpl_gw }) => fpl_gw === firstGameweek)) {
      return refuse(
        403,
        'This game has already started. You can join the next game.'
      );
    }
    if (ownEarlierPicks.some(({ correct }) => correct === false)) {
      return refuse(
        403,
        'You are out of this game. You can join the next game.'
      );
    }
    if (ownEarlierPicks.some(({ correct }) => correct !== true)) {
      return refuse(
        409,
        'Your last pick has no result yet. You can pick again when it is marked correct.'
      );
    }
  }

  if (gamePicks.some((pick) => pick.is_own && pick.fpl_gw === gameweek)) {
    return refuse(
      409,
      `You have already made a pick for Gameweek ${gameweek}.`
    );
  }

  // FPL can move to the next gameweek after the page loads. Without this check,
  // the server saves the pick for a match that the player did not see.
  if (request.gameweek !== gameweek) {
    return refuse(
      409,
      'The gameweek changed while this page was open. Refresh the page and pick again.'
    );
  }

  if (now > deadline) {
    return refuse(403, `The deadline for Gameweek ${gameweek} has passed.`);
  }

  const { outcome } = request;
  if (outcome !== 'Win' && outcome !== 'Draw') {
    return refuse(400, 'Choose Win or Draw.');
  }

  const team = fpl.teams.find(({ name }) => name === request.team);
  if (!team) {
    return refuse(400, 'Choose a team from the list.');
  }

  if (ownEarlierPicks.some((pick) => pick.team_selected === team.name)) {
    return refuse(
      409,
      `You have already used ${team.name} in this game. Choose another team.`
    );
  }

  const fixture = fixtures.find(
    ({ team_h, team_a }) => team_h === team.id || team_a === team.id
  );
  if (!fixture) {
    return refuse(
      400,
      `${team.name} have no match in Gameweek ${gameweek}. Choose another team.`
    );
  }

  const isHome = fixture.team_h === team.id;
  const opponentId = isHome ? fixture.team_a : fixture.team_h;
  const opponent = fpl.teams.find(({ id }) => id === opponentId);
  if (!opponent) return refuseWithoutFplData();

  return {
    ok: true,
    pick: {
      team: team.name,
      opponent: opponent.name,
      location: isHome ? 'Home' : 'Away',
      outcome,
      gameweek,
      round
    }
  };
}
