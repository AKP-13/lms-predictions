import { describe, expect, it } from 'vitest';
import { FixturesData, TeamsArr } from './definitions';
import { decidePick, FplPickData, GamePick, PickRequest } from './pick-rules';

const teams: TeamsArr = [
  { id: 1, name: 'Arsenal', short_name: 'ARS' },
  { id: 2, name: 'Brighton', short_name: 'BHA' },
  { id: 3, name: 'Chelsea', short_name: 'CHE' },
  { id: 4, name: 'Everton', short_name: 'EVE' },
  { id: 5, name: 'Leeds', short_name: 'LEE' }
];

function fixture(overrides: Partial<FixturesData>): FixturesData {
  return {
    code: 1,
    event: 21,
    finished: false,
    finished_provisional: false,
    id: 1,
    kickoff_time: '2027-01-16T15:00:00Z',
    minutes: 0,
    provisional_start_time: false,
    started: false,
    team_a: 2,
    team_a_score: 0,
    team_h: 1,
    team_h_score: 0,
    stats: [],
    team_h_difficulty: 3,
    team_a_difficulty: 3,
    pulse_id: 1,
    ...overrides
  };
}

// Gameweek 21 starts on 16 January at 12:30, so picks lock at 10:30.
// The earliest kickoff is not the first in the list. Leeds have no match.
const fpl: FplPickData = {
  events: [
    { id: 20, is_current: true, is_next: false },
    { id: 21, is_current: false, is_next: true },
    { id: 22, is_current: false, is_next: false }
  ],
  teams,
  fixtures: [
    fixture({ id: 9, event: 20, kickoff_time: '2027-01-09T15:00:00Z' }),
    fixture({ id: 1, team_h: 1, team_a: 2 }),
    fixture({
      id: 2,
      team_h: 3,
      team_a: 4,
      kickoff_time: '2027-01-16T12:30:00Z'
    }),
    fixture({ id: 8, event: 22, kickoff_time: '2027-01-23T15:00:00Z' })
  ]
};

const beforeDeadline = new Date('2027-01-16T10:00:00Z').getTime();
const deadline = new Date('2027-01-16T10:30:00Z').getTime();

const arsenalToWin: PickRequest = {
  team: 'Arsenal',
  outcome: 'Win',
  gameweek: 21
};

const own = (
  fpl_gw: number,
  team_selected: string,
  correct: boolean | null = true
): GamePick => ({ is_own: true, fpl_gw, team_selected, correct });

const other = (
  fpl_gw: number,
  team_selected = 'Everton',
  correct: boolean | null = true
): GamePick => ({ is_own: false, fpl_gw, team_selected, correct });

function decide(overrides: Partial<Parameters<typeof decidePick>[0]> = {}) {
  return decidePick({
    request: arsenalToWin,
    fpl,
    gamePicks: [],
    now: beforeDeadline,
    ...overrides
  });
}

describe('decidePick accepts', () => {
  it('a round 1 pick from any member, and works out the match itself', () => {
    expect(decide()).toEqual({
      ok: true,
      pick: {
        team: 'Arsenal',
        opponent: 'Brighton',
        location: 'Home',
        outcome: 'Win',
        gameweek: 21,
        round: 1
      }
    });
  });

  it('a round 1 pick after other players made their round 1 picks', () => {
    expect(decide({ gamePicks: [other(21), other(21)] })).toMatchObject({
      ok: true,
      pick: { round: 1 }
    });
  });

  it('a Draw for an away team', () => {
    expect(
      decide({ request: { team: 'Everton', outcome: 'Draw', gameweek: 21 } })
    ).toMatchObject({
      ok: true,
      pick: {
        team: 'Everton',
        opponent: 'Chelsea',
        location: 'Away',
        outcome: 'Draw'
      }
    });
  });

  it('a later pick from a player with only correct picks, in the round of the game', () => {
    expect(
      decide({
        gamePicks: [
          own(18, 'Chelsea'),
          other(18),
          own(20, 'Everton'),
          other(20, 'Leeds', false)
        ]
      })
    ).toMatchObject({ ok: true, pick: { round: 3 } });
  });

  it('a team that only another player used', () => {
    expect(
      decide({ gamePicks: [own(20, 'Chelsea'), other(20, 'Arsenal')] })
    ).toMatchObject({ ok: true });
  });

  it('a pick at the exact deadline', () => {
    expect(decide({ now: deadline })).toMatchObject({ ok: true });
  });
});

describe('decidePick refuses', () => {
  it('a pick after the deadline of the earliest kickoff', () => {
    expect(decide({ now: deadline + 1 })).toEqual({
      ok: false,
      status: 403,
      reason: 'The deadline for Gameweek 21 has passed.'
    });
  });

  it('a second pick for the same round', () => {
    expect(decide({ gamePicks: [own(21, 'Chelsea', null)] })).toEqual({
      ok: false,
      status: 409,
      reason: 'You have already made a pick for Gameweek 21.'
    });
  });

  it('a player who is out', () => {
    expect(
      decide({ gamePicks: [own(19, 'Chelsea', false), other(19), other(20)] })
    ).toEqual({
      ok: false,
      status: 403,
      reason: 'You are out of this game. You can join the next game.'
    });
  });

  it('a player with no pick once round 1 is closed', () => {
    expect(decide({ gamePicks: [other(20)] })).toEqual({
      ok: false,
      status: 403,
      reason: 'This game has already started. You can join the next game.'
    });
  });

  it('a player whose only pick came after round 1', () => {
    expect(
      decide({ gamePicks: [other(19), other(20), own(20, 'Chelsea')] })
    ).toMatchObject({
      ok: false,
      status: 403,
      reason: expect.stringMatching(/already started/)
    });
  });

  it('a player whose last pick has no result yet', () => {
    expect(decide({ gamePicks: [own(20, 'Chelsea', null)] })).toEqual({
      ok: false,
      status: 409,
      reason:
        'Your last pick has no result yet. You can pick again when it is marked correct.'
    });
  });

  it('a team that the player already used in this game', () => {
    expect(decide({ gamePicks: [own(20, 'Arsenal')] })).toEqual({
      ok: false,
      status: 409,
      reason: 'You have already used Arsenal in this game. Choose another team.'
    });
  });

  it.each(['Leicester', 'arsenal', 'Select', '', undefined, null, 1, {}])(
    'the unknown team %j',
    (team) => {
      expect(decide({ request: { ...arsenalToWin, team } })).toEqual({
        ok: false,
        status: 400,
        reason: 'Choose a team from the list.'
      });
    }
  );

  it('a team with no match in the gameweek', () => {
    expect(decide({ request: { ...arsenalToWin, team: 'Leeds' } })).toEqual({
      ok: false,
      status: 400,
      reason: 'Leeds have no match in Gameweek 21. Choose another team.'
    });
  });

  it.each(['Lose', 'win', 'Select', '', undefined, null, true])(
    'the outcome %j',
    (outcome) => {
      expect(decide({ request: { ...arsenalToWin, outcome } })).toEqual({
        ok: false,
        status: 400,
        reason: 'Choose Win or Draw.'
      });
    }
  );

  it.each([20, 22, '21', undefined])(
    'a pick that the player made for gameweek %j',
    (gameweek) => {
      expect(decide({ request: { ...arsenalToWin, gameweek } })).toEqual({
        ok: false,
        status: 409,
        reason:
          'The gameweek changed while this page was open. Refresh the page and pick again.'
      });
    }
  );

  it('a player with no game to join', () => {
    expect(decide({ gamePicks: null })).toEqual({
      ok: false,
      status: 409,
      reason: 'There is no game for you to join right now.'
    });
  });

  // The gameweek numbers of last season's game are higher than the pick week.
  it.each([
    ['a player who is still in', [own(36, 'Chelsea'), own(37, 'Everton')]],
    ['a new player', [other(36), other(37)]]
  ])('%s in a game from last season', (_, gamePicks) => {
    expect(decide({ gamePicks })).toEqual({
      ok: false,
      status: 409,
      reason: 'There is no game for you to join right now.'
    });
  });
});

describe('decidePick fails closed', () => {
  const withKickoff = (kickoff_time: string): FplPickData => ({
    ...fpl,
    fixtures: [fixture({ kickoff_time })]
  });

  it.each<[string, FplPickData | null]>([
    ['the FPL data is missing', null],
    ['no gameweek is current or next', { ...fpl, events: [] }],
    ['the gameweek has no fixtures', { ...fpl, fixtures: [] }],
    ['no kickoff time is known', withKickoff(null as unknown as string)],
    ['no kickoff time is valid', withKickoff('not a date')]
  ])('when %s', (_, data) => {
    expect(decide({ fpl: data })).toEqual({
      ok: false,
      status: 503,
      reason: 'Predictions are unavailable right now. Please try again shortly.'
    });
  });

  it('ignores an unknown kickoff when another kickoff gives the deadline', () => {
    const fixtures = [
      fixture({ kickoff_time: null as unknown as string }),
      ...fpl.fixtures
    ];
    expect(
      decide({ fpl: { ...fpl, fixtures }, now: deadline + 1 })
    ).toMatchObject({
      ok: false,
      status: 403,
      reason: expect.stringMatching(/deadline/)
    });
    expect(decide({ fpl: { ...fpl, fixtures } })).toMatchObject({ ok: true });
  });
});
