import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { RoundList, RoundListPlayer } from '@/lib/definitions';
import { RoundListCard } from './round-list';

function player(
  name: string | null,
  pick: Partial<NonNullable<RoundListPlayer['pick']>> | null
): RoundListPlayer {
  return {
    userId: name ?? 'no-name',
    name,
    email: `${name ?? 'no-name'}@example.com`,
    pick: pick && {
      team_selected: 'Arsenal',
      team_opposing: 'Spurs',
      team_selected_location: 'Home',
      result_selected: 'Win',
      correct: null,
      ...pick
    }
  };
}

const laterRound: RoundList = {
  leagueName: 'The Local',
  game: {
    gameNumber: 12,
    round: 2,
    gameweek: 11,
    pot: 60,
    currency: 'GBP',
    outCount: 3,
    players: [
      player('Ann', { correct: true }),
      player('Bob', {
        team_selected: 'Chelsea',
        team_opposing: 'Brighton',
        team_selected_location: 'Away',
        result_selected: 'Draw',
        correct: false
      }),
      player('Cat', { team_selected: 'Newcastle', team_opposing: 'Everton' }),
      player(null, null)
    ]
  }
};

// 18:00 in the UK on Friday 14 August 2026, in summer time.
const deadline = Date.UTC(2026, 7, 14, 17, 0);

const rowOf = (name: string) =>
  within(screen.getByText(name).closest('li') as HTMLElement);

// The value of a fact in the heading, found by its label.
const fact = (label: string) =>
  screen.getByText(label).nextElementSibling as HTMLElement;

afterEach(cleanup);

describe('Round list', () => {
  it('shows the game, the round, the gameweek, the deadline and the pot', () => {
    render(<RoundListCard roundList={laterRound} deadline={deadline} />);

    expect(
      screen.getByRole('heading', { name: 'Game 12 · Round 2' })
    ).toBeInTheDocument();
    expect(screen.getByText('The Local')).toBeInTheDocument();
    expect(fact('Gameweek')).toHaveTextContent('11');
    expect(fact('Deadline (UK time)')).toHaveTextContent('Fri 14 Aug, 18:00');
    expect(fact('Pot')).toHaveTextContent('£60');
  });

  it('shows the pence of a pot that is not a whole number of pounds', () => {
    const game = { ...laterRound.game!, pot: 31.5 };
    render(
      <RoundListCard roundList={{ ...laterRound, game }} deadline={deadline} />
    );
    expect(fact('Pot')).toHaveTextContent('£31.50');
  });

  it('shows the count of picks against the players in a later round', () => {
    render(<RoundListCard roundList={laterRound} deadline={deadline} />);
    expect(screen.getByText('3 of 4 picks are in')).toBeInTheDocument();
  });

  it('shows only the count of picks in round 1', () => {
    const game = { ...laterRound.game!, round: 1, outCount: 0 };
    render(
      <RoundListCard roundList={{ ...laterRound, game }} deadline={deadline} />
    );
    expect(screen.getByText('3 picks are in')).toBeInTheDocument();
  });

  it('shows a pick with the team, the outcome, the opponent and the location', () => {
    render(<RoundListCard roundList={laterRound} deadline={deadline} />);
    const bob = rowOf('Bob');
    expect(bob.getByText('Chelsea')).toBeInTheDocument();
    expect(bob.getByText('Draw v Brighton (Away)')).toBeInTheDocument();
  });

  it('shows Safe, Out or Pending for each pick', () => {
    render(<RoundListCard roundList={laterRound} deadline={deadline} />);
    expect(rowOf('Ann').getByText('Safe')).toBeInTheDocument();
    expect(rowOf('Bob').getByText('Out')).toBeInTheDocument();
    expect(rowOf('Cat').getByText('Pending')).toBeInTheDocument();
  });

  it('shows the email address and "No pick yet" for a player with no name and no pick', () => {
    render(<RoundListCard roundList={laterRound} deadline={deadline} />);
    const row = rowOf('no-name@example.com');
    expect(row.getByText('No pick yet')).toBeInTheDocument();
    expect(row.queryByText(/Safe|Out|Pending/)).not.toBeInTheDocument();
  });

  it('gives the number of players who are out below the list', () => {
    render(<RoundListCard roundList={laterRound} deadline={deadline} />);
    expect(screen.getByText('3 players are out.')).toBeInTheDocument();
  });

  it('shows a message and no list when the league has no game', () => {
    render(
      <RoundListCard
        roundList={{ leagueName: 'The Local', game: null }}
        deadline={null}
      />
    );
    expect(screen.getByText('The Local has no game.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });
});
