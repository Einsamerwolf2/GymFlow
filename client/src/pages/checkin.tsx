import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  checkIn,
  checkOut,
  fetchOpenAttendance,
  type OpenAttendance,
} from '@/features/reception/api';

function localTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    timeZone: 'Africa/Maputo',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function OpenVisit({
  attendance,
  onCheckOut,
  isCheckingOut,
}: {
  attendance: OpenAttendance;
  onCheckOut: (attendanceId: number) => void;
  isCheckingOut: boolean;
}) {
  return (
    <article className="flex flex-col gap-3 border-b py-4 last:border-b-0 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="font-semibold">{attendance.member.name}</p>
        <p className="text-muted-foreground text-sm">
          {attendance.member.member?.memberCode ?? 'No member code'} · Checked in{' '}
          {localTime(attendance.checkIn)}
        </p>
      </div>
      <Button
        disabled={isCheckingOut}
        onClick={() => onCheckOut(attendance.id)}
        type="button"
        variant="outline"
      >
        Check out
      </Button>
    </article>
  );
}

export default function Checkin() {
  const [memberCode, setMemberCode] = useState('');
  const [search, setSearch] = useState('');
  const queryClient = useQueryClient();
  const visitsQuery = useQuery({
    queryKey: ['open-attendance', search],
    queryFn: () => fetchOpenAttendance(search),
    refetchInterval: 15_000,
  });
  const checkInMutation = useMutation({
    mutationFn: checkIn,
    onSuccess: async (result) => {
      setMemberCode('');
      toast.success(
        `${result.attendance.member.name} checked in (${result.attendance.member.memberCode}).`,
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['open-attendance'] }),
        queryClient.invalidateQueries({ queryKey: ['reception-dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['members'] }),
      ]);
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : 'Unable to check in member.');
    },
  });
  const checkOutMutation = useMutation({
    mutationFn: checkOut,
    onSuccess: async (result) => {
      toast.success(`Check-out completed. Visit duration: ${result.attendance.durationMinutes} min.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['open-attendance'] }),
        queryClient.invalidateQueries({ queryKey: ['reception-dashboard'] }),
      ]);
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : 'Unable to check out member.');
    },
  });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    checkInMutation.mutate(memberCode);
  }

  return (
    <div className="grid gap-6 px-4 lg:px-6 xl:grid-cols-[minmax(20rem,0.7fr)_minmax(0,1.3fr)]">
      <section>
        <div className="mb-5">
          <h1 className="text-3xl font-bold tracking-tight">Check-in</h1>
          <p className="text-muted-foreground">
            A paid active membership is required. Grace-period visits are allowed for five days.
          </p>
        </div>
        <Card>
          <CardHeader>
            <CardTitle>Member entry</CardTitle>
            <CardDescription>
              Enter the code printed on the member card.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form className="grid gap-3" onSubmit={onSubmit}>
              <label className="grid gap-1 text-sm font-medium" htmlFor="check-in-code">
                Member code
                <Input
                  autoCapitalize="characters"
                  autoComplete="off"
                  autoFocus
                  id="check-in-code"
                  maxLength={32}
                  onChange={(event) => setMemberCode(event.target.value)}
                  placeholder="MEM-2026-000001"
                  required
                  value={memberCode}
                />
              </label>
              <Button disabled={checkInMutation.isPending} type="submit">
                {checkInMutation.isPending ? 'Checking...' : 'Check in'}
              </Button>
            </form>
          </CardContent>
        </Card>
      </section>

      <Card className="h-fit">
        <CardHeader>
          <CardTitle>Currently in the gym</CardTitle>
          <CardDescription>
            Open visits refresh automatically every 15 seconds.
          </CardDescription>
          <Input
            aria-label="Search current visits"
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search name, phone, or member code"
            value={search}
          />
        </CardHeader>
        <CardContent>
          {visitsQuery.isPending && <p>Loading current visits...</p>}
          {visitsQuery.isError && (
            <p className="text-destructive">
              {visitsQuery.error instanceof Error
                ? visitsQuery.error.message
                : 'Unable to load current visits.'}
            </p>
          )}
          {visitsQuery.data?.length === 0 && (
            <p className="text-muted-foreground">No open visits.</p>
          )}
          {visitsQuery.data?.map((attendance) => (
            <OpenVisit
              attendance={attendance}
              isCheckingOut={checkOutMutation.isPending}
              key={attendance.id}
              onCheckOut={(id) => checkOutMutation.mutate(id)}
            />
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
