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
  createMembershipPlan,
  fetchMembershipPlans,
  updateMembershipPlan,
  type MembershipPlan,
} from '@/features/reception/api';

export default function Settings() {
  const [editingPlanId, setEditingPlanId] = useState<number | null>(null);
  const queryClient = useQueryClient();
  const plansQuery = useQuery({
    queryKey: ['membership-plans'],
    queryFn: fetchMembershipPlans,
  });
  const createMutation = useMutation({
    mutationFn: createMembershipPlan,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['membership-plans'] });
      toast.success('Membership plan created.');
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : 'Unable to create plan.');
    },
  });
  const updateMutation = useMutation({
    mutationFn: ({
      id,
      fields,
    }: {
      id: number;
      fields: Partial<
        Pick<
          MembershipPlan,
          'name' | 'months' | 'price' | 'isActive' | 'isPromotional'
        >
      >;
    }) => updateMembershipPlan(id, fields),
    onSuccess: async () => {
      setEditingPlanId(null);
      await queryClient.invalidateQueries({ queryKey: ['membership-plans'] });
      toast.success('Membership plan updated.');
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : 'Unable to update plan.');
    },
  });

  function createPlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    createMutation.mutate(
      {
        name: String(values.get('name') ?? ''),
        months: Number(values.get('months')),
        price: String(values.get('price') ?? ''),
        isPromotional: values.get('isPromotional') === 'on',
      },
      { onSuccess: () => form.reset() },
    );
  }

  function editPlan(event: FormEvent<HTMLFormElement>, plan: MembershipPlan) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    updateMutation.mutate({
      id: plan.id,
      fields: {
        name: String(values.get('name') ?? ''),
        months: Number(values.get('months')),
        price: String(values.get('price') ?? ''),
        isPromotional: values.get('isPromotional') === 'on',
      },
    });
  }

  return (
    <div className="grid gap-6 px-4 lg:px-6 xl:grid-cols-[minmax(20rem,0.8fr)_minmax(0,1.2fr)]">
      <section>
        <div className="mb-5">
          <h1 className="text-3xl font-bold tracking-tight">Membership plans</h1>
          <p className="text-muted-foreground">
            Set the prices and durations available to reception staff.
          </p>
        </div>
        <Card>
          <CardHeader>
            <CardTitle>Create a plan</CardTitle>
            <CardDescription>
              Changes apply to future sales. Existing memberships keep their original price and duration.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form className="grid gap-3" onSubmit={createPlan}>
              <label className="grid gap-1 text-sm font-medium" htmlFor="plan-name">
                Plan name
                <Input id="plan-name" maxLength={100} name="name" required />
              </label>
              <label className="flex items-center gap-2 text-sm font-medium">
                <input name="isPromotional" type="checkbox" />
                Promotional membership package
              </label>
              <label className="grid gap-1 text-sm font-medium" htmlFor="plan-months">
                Duration (months)
                <Input
                  id="plan-months"
                  max={36}
                  min={1}
                  name="months"
                  required
                  type="number"
                />
              </label>
              <label className="grid gap-1 text-sm font-medium" htmlFor="plan-price">
                Price (MZN)
                <Input
                  id="plan-price"
                  max="99999999.99"
                  min="0.01"
                  name="price"
                  required
                  step="0.01"
                  type="number"
                />
              </label>
              <Button disabled={createMutation.isPending} type="submit">
                {createMutation.isPending ? 'Creating...' : 'Create plan'}
              </Button>
            </form>
          </CardContent>
        </Card>
      </section>

      <Card className="h-fit">
        <CardHeader>
          <CardTitle>Available plans</CardTitle>
          <CardDescription>
            Inactive plans are not offered at reception but remain in sales history.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {plansQuery.isPending && <p>Loading plans...</p>}
          {plansQuery.isError && (
            <p className="text-destructive">
              {plansQuery.error instanceof Error
                ? plansQuery.error.message
                : 'Unable to load membership plans.'}
            </p>
          )}
          {plansQuery.data?.length === 0 && (
            <p className="text-muted-foreground">No plans have been configured.</p>
          )}
          <div className="grid gap-3">
            {plansQuery.data?.map((plan) => (
              <article className="rounded-md border p-3" key={plan.id}>
                {editingPlanId === plan.id ? (
                  <form className="grid gap-3" onSubmit={(event) => editPlan(event, plan)}>
                    <label className="grid gap-1 text-sm font-medium" htmlFor={`plan-name-${plan.id}`}>
                      Plan name
                      <Input
                        defaultValue={plan.name}
                        id={`plan-name-${plan.id}`}
                        maxLength={100}
                        name="name"
                        required
                      />
                    </label>
                    <label className="grid gap-1 text-sm font-medium" htmlFor={`plan-months-${plan.id}`}>
                      Duration (months)
                      <Input
                        defaultValue={plan.months}
                        id={`plan-months-${plan.id}`}
                        max={36}
                        min={1}
                        name="months"
                        required
                        type="number"
                      />
                    </label>
                    <label className="grid gap-1 text-sm font-medium" htmlFor={`plan-price-${plan.id}`}>
                      Price (MZN)
                      <Input
                        defaultValue={plan.price}
                        id={`plan-price-${plan.id}`}
                        max="99999999.99"
                        min="0.01"
                        name="price"
                        required
                        step="0.01"
                        type="number"
                      />
                    </label>
                    <label className="flex items-center gap-2 text-sm font-medium">
                      <input
                        defaultChecked={plan.isPromotional}
                        name="isPromotional"
                        type="checkbox"
                      />
                      Promotional membership package
                    </label>
                    <div className="flex gap-2">
                      <Button disabled={updateMutation.isPending} type="submit">
                        Save changes
                      </Button>
                      <Button
                        onClick={() => setEditingPlanId(null)}
                        type="button"
                        variant="outline"
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-semibold">{plan.name}</p>
                      <p className="text-muted-foreground text-sm">
                        {plan.months} month(s) · {plan.price} MZN ·{' '}
                        {plan.isActive ? 'Active' : 'Inactive'}
                        {plan.isPromotional ? ' · Promotional package' : ''}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        onClick={() => setEditingPlanId(plan.id)}
                        type="button"
                        variant="outline"
                      >
                        Edit
                      </Button>
                      <Button
                        disabled={updateMutation.isPending}
                        onClick={() =>
                          updateMutation.mutate({
                            id: plan.id,
                            fields: { isActive: !plan.isActive },
                          })
                        }
                        type="button"
                        variant="outline"
                      >
                        {plan.isActive ? 'Deactivate' : 'Activate'}
                      </Button>
                    </div>
                  </div>
                )}
              </article>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
