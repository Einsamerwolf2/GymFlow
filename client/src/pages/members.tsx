import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  cancelMembership,
  createMember,
  fetchMembers,
  updateMember,
  type Member,
  type MemberFilter,
} from '@/features/reception/api';
import MembershipStatusBadge from '@/features/reception/membership-status';
import useUser from '@/features/auth/useUser';

function MemberRow({
  member,
  canEdit,
  canCancel,
  onEdit,
  onCancel,
}: {
  member: Member;
  canEdit: boolean;
  canCancel: boolean;
  onEdit: (member: Member) => void;
  onCancel: (membershipId: number) => void;
}) {
  const membership = member.membership;
  return (
    <article className="flex flex-col gap-3 border-b py-4 last:border-b-0 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold">{member.name}</h3>
          <span className="text-muted-foreground text-sm">{member.memberCode}</span>
        </div>
        <p className="text-muted-foreground text-sm">
          {member.phone || 'No phone'}{member.email ? ` · ${member.email}` : ''}
        </p>
      </div>
      <div className="flex flex-col items-start gap-1 sm:items-end">
        {membership ? (
          <>
            <MembershipStatusBadge status={membership.status} />
            {membership.isPromotional && (
              <span className="text-primary text-xs font-semibold">
                Promotional plan
              </span>
            )}
            <span className="text-muted-foreground text-xs">
              Ends on {membership.endDate}
            </span>
            {canCancel &&
              !['CANCELLED', 'EXPIRED'].includes(membership.status) && (
                <Button
                  onClick={() => onCancel(membership.id)}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Cancel membership
                </Button>
              )}
          </>
        ) : (
          <span className="text-muted-foreground text-sm">No membership</span>
        )}
        {canEdit && (
          <Button
            onClick={() => onEdit(member)}
            size="sm"
            type="button"
            variant="outline"
          >
            Edit details
          </Button>
        )}
      </div>
    </article>
  );
}

function MemberEditor({
  member,
  isSaving,
  onSave,
  onCancel,
}: {
  member: Member;
  isSaving: boolean;
  onSave: (id: number, fields: Partial<Member>) => void;
  onCancel: () => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    onSave(member.id, {
      name: String(values.get('name') ?? ''),
      gender: String(values.get('gender')) === 'FEMALE' ? 'FEMALE' : 'MALE',
      email: String(values.get('email') ?? ''),
      phone: String(values.get('phone') ?? ''),
      birthDate: String(values.get('birthDate') ?? ''),
      address: String(values.get('address') ?? ''),
      emergencyContact: String(values.get('emergencyContact') ?? ''),
      emergencyPhone: String(values.get('emergencyPhone') ?? ''),
    });
  }

  return (
    <Card className="h-fit">
      <CardHeader>
        <CardTitle>Edit {member.name}</CardTitle>
        <CardDescription>
          Update contact and emergency information for {member.memberCode}.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="grid gap-3" onSubmit={submit}>
          <label className="grid gap-1 text-sm font-medium" htmlFor="edit-member-name">
            Full name
            <Input
              defaultValue={member.name}
              id="edit-member-name"
              maxLength={120}
              name="name"
              required
            />
          </label>
          <label className="grid gap-1 text-sm font-medium" htmlFor="edit-member-gender">
            Gender
            <select
              className="border-input bg-background h-9 rounded-md border px-3 text-sm"
              defaultValue={member.gender}
              id="edit-member-gender"
              name="gender"
              required
            >
              <option value="MALE">Male</option>
              <option value="FEMALE">Female</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm font-medium" htmlFor="edit-member-phone">
            Phone
            <Input
              defaultValue={member.phone ?? ''}
              id="edit-member-phone"
              maxLength={32}
              name="phone"
              type="tel"
            />
          </label>
          <label className="grid gap-1 text-sm font-medium" htmlFor="edit-member-email">
            Email
            <Input
              defaultValue={member.email ?? ''}
              id="edit-member-email"
              maxLength={254}
              name="email"
              type="email"
            />
          </label>
          <label className="grid gap-1 text-sm font-medium" htmlFor="edit-member-birth-date">
            Date of birth
            <Input
              defaultValue={member.birthDate?.slice(0, 10) ?? ''}
              id="edit-member-birth-date"
              name="birthDate"
              type="date"
            />
          </label>
          <label className="grid gap-1 text-sm font-medium" htmlFor="edit-member-address">
            Address
            <Input
              defaultValue={member.address ?? ''}
              id="edit-member-address"
              maxLength={500}
              name="address"
            />
          </label>
          <label className="grid gap-1 text-sm font-medium" htmlFor="edit-emergency-contact">
            Emergency contact
            <Input
              defaultValue={member.emergencyContact ?? ''}
              id="edit-emergency-contact"
              maxLength={120}
              name="emergencyContact"
            />
          </label>
          <label className="grid gap-1 text-sm font-medium" htmlFor="edit-emergency-phone">
            Emergency phone
            <Input
              defaultValue={member.emergencyPhone ?? ''}
              id="edit-emergency-phone"
              maxLength={32}
              name="emergencyPhone"
              type="tel"
            />
          </label>
          <div className="flex gap-2">
            <Button disabled={isSaving} type="submit">
              {isSaving ? 'Saving...' : 'Save changes'}
            </Button>
            <Button onClick={onCancel} type="button" variant="outline">
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export default function Members() {
  const [search, setSearch] = useState('');
  const [membershipStatus, setMembershipStatus] =
    useState<MemberFilter>('ALL');
  const [page, setPage] = useState(1);
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const user = useUser();
  const canWriteMembers =
    !!user && ['SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST'].includes(user.role);
  const queryClient = useQueryClient();
  const membersQuery = useQuery({
    queryKey: ['members', search, membershipStatus, page],
    queryFn: () => fetchMembers(search, page, membershipStatus),
  });
  const createMutation = useMutation({
    mutationFn: createMember,
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ['members'] });
      toast.success(`Member registered: ${result.member.memberCode}`);
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : 'Unable to register member.');
    },
  });
  const cancelMutation = useMutation({
    mutationFn: cancelMembership,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['members'] }),
        queryClient.invalidateQueries({ queryKey: ['reception-dashboard'] }),
      ]);
      toast.success('Membership cancelled. No refund was recorded.');
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : 'Unable to cancel membership.');
    },
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, fields }: { id: number; fields: Partial<Member> }) =>
      updateMember(id, fields),
    onSuccess: async () => {
      setEditingMember(null);
      await queryClient.invalidateQueries({ queryKey: ['members'] });
      toast.success('Member details updated.');
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : 'Unable to update member.');
    },
  });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const genderValue = String(values.get('gender') ?? '');
    createMutation.mutate(
      {
        name: String(values.get('name') ?? ''),
        gender: genderValue === 'FEMALE' ? 'FEMALE' : 'MALE',
        email: String(values.get('email') ?? ''),
        phone: String(values.get('phone') ?? ''),
        birthDate: String(values.get('birthDate') ?? ''),
        address: String(values.get('address') ?? ''),
        emergencyContact: String(values.get('emergencyContact') ?? ''),
        emergencyPhone: String(values.get('emergencyPhone') ?? ''),
        privacyConsent: true,
      },
      { onSuccess: () => form.reset() },
    );
  }

  return (
    <div className="grid gap-6 px-4 lg:px-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(20rem,0.8fr)]">
      <section>
        <div className="mb-5">
          <h1 className="text-3xl font-bold tracking-tight">Members</h1>
          <p className="text-muted-foreground">
            Register members and check their current membership status.
          </p>
        </div>
        <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem]">
          <Input
            aria-label="Search members"
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Search name, phone, email, or member code"
            value={search}
          />
          <label className="grid gap-1 text-sm font-medium">
            Membership filter
            <select
              aria-label="Filter members by membership status"
              className="border-input bg-background h-9 rounded-md border px-3 text-sm"
              onChange={(event) => {
                setMembershipStatus(event.target.value as MemberFilter);
                setPage(1);
              }}
              value={membershipStatus}
            >
              <option value="ALL">All membership states</option>
              <option value="PAID">Paid membership</option>
              <option value="UNPAID">Unpaid membership</option>
              <option value="GRACE">Grace period</option>
              <option value="EXPIRING">Expiring soon</option>
              <option value="ACTIVE">Active</option>
              <option value="UPCOMING">Upcoming</option>
              <option value="EXPIRED">Expired</option>
              <option value="CANCELLED">Cancelled</option>
              <option value="SUSPENDED">Suspended</option>
              <option value="NO_MEMBERSHIP">No membership</option>
              <option value="PROMOTIONAL">Promotional plan customers</option>
            </select>
          </label>
        </div>
        <Card>
          <CardHeader>
            <CardTitle>Member list</CardTitle>
            <CardDescription>
              {membersQuery.data
                ? `${membersQuery.data.total} matching member(s)`
                : 'Member directory'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {membersQuery.isPending && <p>Loading members...</p>}
            {membersQuery.isError && (
              <p className="text-destructive">
                {membersQuery.error instanceof Error
                  ? membersQuery.error.message
                  : 'Unable to load members.'}
              </p>
            )}
            {membersQuery.data?.members.length === 0 && (
              <p className="text-muted-foreground">No members found.</p>
            )}
            {membersQuery.data?.members.map((member) => (
              <MemberRow
                canEdit={canWriteMembers}
                canCancel={
                  !!user && ['SUPER_ADMIN', 'ADMIN', 'MANAGER'].includes(user.role)
                }
                key={member.id}
                member={member}
                onEdit={setEditingMember}
                onCancel={(id) => {
                  if (
                    window.confirm(
                      'Cancel this membership and block future check-ins? This does not issue a refund.',
                    )
                  ) {
                    cancelMutation.mutate(id);
                  }
                }}
              />
            ))}
            {membersQuery.data && membersQuery.data.total > 50 && (
              <div className="mt-4 flex items-center justify-between">
                <span className="text-muted-foreground text-sm">
                  Page {page} of {Math.ceil(membersQuery.data.total / 50)}
                </span>
                <div className="flex gap-2">
                  <Button
                    disabled={page === 1}
                    onClick={() => setPage((current) => current - 1)}
                    type="button"
                    variant="outline"
                  >
                    Previous
                  </Button>
                  <Button
                    disabled={page >= Math.ceil(membersQuery.data.total / 50)}
                    onClick={() => setPage((current) => current + 1)}
                    type="button"
                    variant="outline"
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </section>

      {canWriteMembers && editingMember && (
        <MemberEditor
          isSaving={updateMutation.isPending}
          member={editingMember}
          onCancel={() => setEditingMember(null)}
          onSave={(id, fields) => updateMutation.mutate({ id, fields })}
        />
      )}
      {canWriteMembers && !editingMember && (
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Register a member</CardTitle>
            <CardDescription>
              Membership and payment can be recorded after registration.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form className="grid gap-3" onSubmit={onSubmit}>
            <label className="grid gap-1 text-sm font-medium" htmlFor="member-name">
              Full name
              <Input id="member-name" name="name" maxLength={120} required />
            </label>
            <label className="grid gap-1 text-sm font-medium" htmlFor="member-gender">
              Gender
              <select
                className="border-input bg-background h-9 rounded-md border px-3 text-sm"
                id="member-gender"
                name="gender"
                required
              >
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm font-medium" htmlFor="member-phone">
              Phone
              <Input id="member-phone" name="phone" maxLength={32} type="tel" />
            </label>
            <label className="grid gap-1 text-sm font-medium" htmlFor="member-email">
              Email
              <Input id="member-email" name="email" maxLength={254} type="email" />
            </label>
            <label className="grid gap-1 text-sm font-medium" htmlFor="member-birth-date">
              Date of birth
              <Input id="member-birth-date" name="birthDate" type="date" />
            </label>
            <label className="grid gap-1 text-sm font-medium" htmlFor="member-address">
              Address
              <Input id="member-address" name="address" maxLength={500} />
            </label>
            <label className="grid gap-1 text-sm font-medium" htmlFor="emergency-contact">
              Emergency contact
              <Input id="emergency-contact" name="emergencyContact" maxLength={120} />
            </label>
            <label className="grid gap-1 text-sm font-medium" htmlFor="emergency-phone">
              Emergency phone
              <Input id="emergency-phone" name="emergencyPhone" maxLength={32} type="tel" />
            </label>
            <label className="flex items-start gap-2 text-sm" htmlFor="member-consent">
              <input className="mt-1" id="member-consent" required type="checkbox" />
              <span>
                O membro foi informado e aceita o tratamento dos seus dados
                (política de privacidade do ginásio). *
              </span>
            </label>
            <Button disabled={createMutation.isPending} type="submit">
              {createMutation.isPending ? 'Registering...' : 'Register member'}
            </Button>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
