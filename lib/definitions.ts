export type TeamLocation = 'Home' | 'Away';

// Every team that has appeared in our data, not just the current season's 20.
// Stored results name the teams that were in the league when they were played,
// so names are only ever added here - never removed when a team is relegated.
export type FPLTeamName =
  | 'Arsenal'
  | 'Aston Villa'
  | 'Bournemouth'
  | 'Brentford'
  | 'Brighton'
  | 'Burnley'
  | 'Chelsea'
  | 'Coventry City'
  | 'Crystal Palace'
  | 'Everton'
  | 'Fulham'
  | 'Hull City'
  | 'Ipswich Town'
  | 'Leeds'
  | 'Liverpool'
  | 'Man City'
  | 'Man Utd'
  | 'Newcastle'
  | "Nott'm Forest"
  | 'Spurs'
  | 'Sunderland'
  | 'West Ham'
  | 'Wolves';

export type Results = {
  id: number;
  user_id: string;
  game_id: number;
  team_selected: FPLTeamName;
  team_opposing: FPLTeamName;
  team_selected_location: TeamLocation;
  result_selected: 'Win' | 'Draw';
  correct: boolean;
  fpl_gw: number | null;
  round_number: number;
  team_selected_score: number;
  team_opposing_score: number;
};

export type CurrentGameResults = {
  id: number;
  user_id: string;
  team_selected: FPLTeamName;
  team_opposing: FPLTeamName;
  team_selected_location: TeamLocation;
  result_selected: 'Win' | 'Draw';
  correct: boolean;
  fpl_gw: number | null;
  round_number: number;
  team_selected_score: number;
  team_opposing_score: number;
};

export type CurrentGameId = {
  current_game_id: number;
};

export type StatsObj = {
  value: number;
  element: number;
};

export type FixturesData = {
  code: number;
  event: number;
  finished: boolean;
  finished_provisional: boolean;
  id: number;
  kickoff_time: string;
  minutes: number;
  provisional_start_time: boolean;
  started: boolean;
  team_a: number;
  team_a_score: number;
  team_h: number;
  team_h_score: number;
  stats: {
    identifier:
      | 'goals_scored'
      | 'assists'
      | 'own_goals'
      | 'penalties_saved'
      | 'penalties_missed'
      | 'yellow_cards'
      | 'red_cards'
      | 'saves'
      | 'bonus'
      | 'bps';
    a: StatsObj[];
    h: StatsObj[];
  }[];
  team_h_difficulty: number;
  team_a_difficulty: number;
  pulse_id: number;
};

export type Injury = {
  web_name: string;
  chance_of_playing_next_round: number | null;
  news: string;
  team_name: FPLTeamName | null;
};

export type TeamsArr = {
  id: number;
  name: FPLTeamName;
  short_name: string;
}[];

// `week` is null when the pick week or the league's game is unknown.
export type LeagueHeading = {
  leagueName: string;
  week: { round: number; gameweek: number } | null;
};

export type RoundListPick = Pick<
  Results,
  | 'team_selected'
  | 'team_opposing'
  | 'team_selected_location'
  | 'result_selected'
> & { correct: boolean | null };

export type RoundListPlayer = {
  userId: string;
  name: string | null;
  email: string;
  pick: RoundListPick | null;
};

// `round` and `gameweek` are null when the pick week is unknown.
export type RoundListGame = {
  gameNumber: number;
  round: number | null;
  gameweek: number | null;
  pot: number;
  currency: string;
  outCount: number;
  players: RoundListPlayer[];
};

// `game` is null when the league has no game.
export type RoundList = {
  leagueName: string;
  game: RoundListGame | null;
};
