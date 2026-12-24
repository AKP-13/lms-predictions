import 'server-only';

import { fetchRoundList } from './data';
import { FixturesData, RoundList } from './definitions';
import { returnSubmissionDeadline } from './gameweek';
import { fetchPickWeek } from './league-heading';

const FPL_FIXTURES_URL = 'https://fantasy.premierleague.com/api/fixtures/';

// Never throws. A failure gives null, and the page shows "Not known".
async function fetchDeadline(gameweek: number): Promise<number | null> {
  try {
    const res = await fetch(`${FPL_FIXTURES_URL}?event=${gameweek}`, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(3000)
    });
    if (!res.ok) throw new Error(`FPL fixtures returned ${res.status}`);
    const fixtures: FixturesData[] = await res.json();

    return returnSubmissionDeadline({
      predictionWeekFixtures: fixtures
        .filter((fixture) => fixture.kickoff_time)
        .sort((a, b) => a.kickoff_time.localeCompare(b.kickoff_time))
    });
  } catch (error) {
    console.error('Failed to fetch the deadline:', error);
    return null;
  }
}

// The round list of the league of the user, with the deadline of its gameweek.
export async function roundListFor(
  userId: string
): Promise<{ roundList: RoundList | null; deadline: number | null }> {
  const pickWeek = await fetchPickWeek().catch((error) => {
    console.error('Failed to fetch the pick week:', error);
    return null;
  });

  const roundList = await fetchRoundList({ userId, gameweek: pickWeek });
  const gameweek = roundList?.game?.gameweek ?? null;

  return {
    roundList,
    deadline: gameweek === null ? null : await fetchDeadline(gameweek)
  };
}
