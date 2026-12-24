import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from '@/components/ui/card';
import { RoundList, RoundListPick, RoundListPlayer } from '@/lib/definitions';
import { formatDeadline } from '@/lib/gameweek';
import { cn } from '@/lib/utils';
import { PICK_RESULTS } from '../results-table';

const MESSAGE_CLASSES =
  'text-[0.9375rem] font-semibold leading-[1.375rem] text-muted-foreground';

function ResultBadge({ correct }: { correct: boolean | null }) {
  if (correct === null) {
    return (
      <Badge variant="secondary" className="shrink-0">
        Pending
      </Badge>
    );
  }

  const result = correct ? PICK_RESULTS.safe : PICK_RESULTS.out;
  return (
    <Badge variant={result.badge} className="shrink-0">
      <result.Icon className="size-3" strokeWidth={3} aria-hidden />
      {result.label}
    </Badge>
  );
}

function PickLines({ pick }: { pick: RoundListPick }) {
  return (
    <p className="mt-0.5 text-[0.8125rem] font-semibold leading-[1.125rem] text-muted-foreground">
      <strong className="font-extrabold text-foreground">
        {pick.team_selected}
      </strong>{' '}
      <span>{`${pick.result_selected} v ${pick.team_opposing} (${pick.team_selected_location})`}</span>
    </p>
  );
}

function PlayerRow({ player }: { player: RoundListPlayer }) {
  return (
    <li className="flex items-center gap-3 border-t py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[0.9375rem] font-extrabold leading-5">
          {player.name || player.email}
        </p>
        {player.pick ? (
          <PickLines pick={player.pick} />
        ) : (
          <p className="mt-0.5 text-[0.8125rem] font-semibold leading-[1.125rem] text-muted-foreground">
            No pick yet
          </p>
        )}
      </div>
      {player.pick && <ResultBadge correct={player.pick.correct} />}
    </li>
  );
}

function Fact({
  label,
  value,
  className
}: {
  label: string;
  value: string;
  className?: string;
}) {
  return (
    <div className={cn('min-w-0 rounded-2xl bg-chip px-3.5 py-2.5', className)}>
      <dt className="text-xs font-semibold leading-4 text-muted-foreground">
        {label}
      </dt>
      <dd className="text-[0.9375rem] font-extrabold leading-5">{value}</dd>
    </div>
  );
}

const picksCount = (round: number, players: RoundListPlayer[]) => {
  const picks = players.filter((player) => player.pick).length;
  // In round 1 each member can still join, so the list has no total.
  const count = round === 1 ? `${picks}` : `${picks} of ${players.length}`;
  return `${count} ${picks === 1 && round === 1 ? 'pick is' : 'picks are'} in`;
};

const outLine = (outCount: number) =>
  outCount === 0
    ? 'No player is out.'
    : outCount === 1
      ? '1 player is out.'
      : `${outCount} players are out.`;

// `deadline` is null when the fixtures of the gameweek are unknown.
export function RoundListCard({
  roundList,
  deadline
}: {
  roundList: RoundList | null;
  deadline: number | null;
}) {
  if (!roundList?.game) {
    return (
      <Card>
        <CardContent className="p-5 md:p-7">
          <p className={MESSAGE_CLASSES}>
            {roundList
              ? `${roundList.leagueName} has no game.`
              : 'You are not in a league.'}
          </p>
        </CardContent>
      </Card>
    );
  }

  const { leagueName, game } = roundList;
  const pot = new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: game.currency,
    trailingZeroDisplay: 'stripIfInteger'
  }).format(game.pot);

  return (
    <Card>
      <CardHeader className="space-y-1 p-5 pb-3 md:p-7 md:pb-3">
        <CardTitle>
          {game.round === null
            ? `Game ${game.gameNumber}`
            : `Game ${game.gameNumber} · Round ${game.round}`}
        </CardTitle>
        <CardDescription>{leagueName}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col p-5 pt-0 md:p-7 md:pt-0">
        {game.round === null || game.gameweek === null ? (
          <p className={MESSAGE_CLASSES}>
            The gameweek is not available. Try again in a few minutes.
          </p>
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_2fr]">
              <Fact label="Gameweek" value={String(game.gameweek)} />
              <Fact label="Pot" value={pot} />
              <Fact
                className="max-sm:col-span-2"
                label="Deadline (UK time)"
                value={deadline === null ? 'Not known' : formatDeadline(deadline)}
              />
            </dl>
            <p className="mb-1 mt-4 text-[0.9375rem] font-extrabold leading-5">
              {picksCount(game.round, game.players)}
            </p>
            <ul className="flex flex-col border-b">
              {game.players.map((player) => (
                <PlayerRow key={player.userId} player={player} />
              ))}
            </ul>
            <p className="pt-3.5 text-[0.8125rem] font-semibold leading-[1.125rem] text-muted-foreground">
              {outLine(game.outCount)}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
