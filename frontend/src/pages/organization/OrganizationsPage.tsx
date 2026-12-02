import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Building2, CheckCircle2, Loader2, Plus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { ApiError } from '@/api/client';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorAlert } from '@/components/common/ErrorAlert';
import { Skeleton } from '@/components/common/Skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/hooks/useAuth';
import { useOrganization } from '@/hooks/useOrganization';
import { ORGANIZATION_TYPE_SUGGESTIONS, ROUTES } from '@/lib/constants';
import { formatDateTime, formatRoleBadge } from '@/lib/format';

/** Bounds match QmsDtos.CreateOrganizationRequest exactly */
const createOrgSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Organization name must be at least 2 characters')
    .max(160, 'Organization name must be at most 160 characters'),
  organizationType: z
    .string()
    .trim()
    .min(1, 'Organization type is required')
    .max(60, 'Organization type must be at most 60 characters'),
});

type CreateOrgFormValues = z.infer<typeof createOrgSchema>;

export function OrganizationsPage() {
  const { user } = useAuth();
  const {
    memberships,
    organizationsById,
    selectedOrganizationId,
    isLoadingMemberships,
    membershipsError,
    selectOrganization,
    refreshMemberships,
    createOrganization,
  } = useOrganization();
  const navigate = useNavigate();
  const [createError, setCreateError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateOrgFormValues>({
    resolver: zodResolver(createOrgSchema),
    defaultValues: { name: '', organizationType: 'UNIVERSITY' },
  });

  const handleSelect = (orgId: number) => {
    selectOrganization(orgId);
    navigate(ROUTES.DASHBOARD);
  };

  const onCreateSubmit = async (values: CreateOrgFormValues) => {
    setCreateError(null);
    try {
      await createOrganization(values);
      reset();
      navigate(ROUTES.DASHBOARD);
    } catch (err) {
      setCreateError(
        err instanceof ApiError
          ? err.message
          : 'Unable to create organization.',
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Organizations</h1>
          <p className="text-sm text-muted-foreground">
            Select an active organization or create a new one. Your user ID is{' '}
            <span className="font-mono font-semibold text-foreground">
              {user?.id ?? '—'}
            </span>{' '}
            (share this with an organization admin to be added to an existing
            organization).
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void refreshMemberships()}
          disabled={isLoadingMemberships}
        >
          Refresh memberships
        </Button>
      </div>

      {membershipsError ? (
        <ErrorAlert
          title="Could not load organization memberships"
          message={membershipsError}
          onRetry={() => void refreshMemberships()}
        />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-4">
          <h2 className="text-base font-semibold">Your Memberships</h2>
          {isLoadingMemberships ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Skeleton className="h-44 w-full" />
              <Skeleton className="h-44 w-full" />
            </div>
          ) : memberships.length === 0 ? (
            <EmptyState
              icon={<Building2 className="h-6 w-6" />}
              title="No active organization memberships"
              description="Create a new organization using the form, or share your numeric user ID with an organization administrator so they can add you."
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {memberships.map((m) => {
                const org = organizationsById[m.organizationId];
                const isSelected = selectedOrganizationId === m.organizationId;
                return (
                  <Card
                    key={m.id}
                    className={
                      isSelected ? 'border-primary ring-1 ring-primary' : ''
                    }
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <CardTitle className="text-base">
                            {org ? org.name : `Organization #${m.organizationId}`}
                          </CardTitle>
                          <CardDescription>
                            {org ? org.organizationType : `Org ID ${m.organizationId}`}
                          </CardDescription>
                        </div>
                        <Badge
                          variant={
                            m.status === 'ACTIVE' ? 'success' : 'secondary'
                          }
                        >
                          {m.status}
                        </Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-2 pb-3">
                      <div className="flex flex-wrap gap-1.5">
                        {m.roles.map((role) => (
                          <Badge key={role} variant="outline">
                            {formatRoleBadge(role)}
                          </Badge>
                        ))}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Joined {formatDateTime(m.createdAt)}
                      </p>
                    </CardContent>
                    <CardFooter>
                      <Button
                        type="button"
                        variant={isSelected ? 'secondary' : 'default'}
                        className="w-full"
                        onClick={() => handleSelect(m.organizationId)}
                      >
                        {isSelected ? (
                          <>
                            <CheckCircle2 className="h-4 w-4" />
                            Active Organization
                          </>
                        ) : (
                          'Switch to Organization'
                        )}
                      </Button>
                    </CardFooter>
                  </Card>
                );
              })}
            </div>
          )}
        </div>

        <div>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Plus className="h-4 w-4" />
                Create Organization
              </CardTitle>
              <CardDescription>
                Creators are automatically assigned the Organization Admin
                role.
              </CardDescription>
            </CardHeader>
            <form onSubmit={handleSubmit(onCreateSubmit)} noValidate>
              <CardContent className="space-y-4">
                {createError ? (
                  <ErrorAlert
                    title="Creation failed"
                    message={createError}
                  />
                ) : null}

                <div className="space-y-1.5">
                  <Label htmlFor="org-name">Organization name</Label>
                  <Input
                    id="org-name"
                    placeholder="Acme Placement Cell"
                    {...register('name')}
                  />
                  {errors.name ? (
                    <p className="text-xs text-destructive">
                      {errors.name.message}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="org-type">Organization type</Label>
                  <Input
                    id="org-type"
                    list="org-type-suggestions"
                    placeholder="UNIVERSITY"
                    {...register('organizationType')}
                  />
                  <datalist id="org-type-suggestions">
                    {ORGANIZATION_TYPE_SUGGESTIONS.map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                  {errors.organizationType ? (
                    <p className="text-xs text-destructive">
                      {errors.organizationType.message}
                    </p>
                  ) : null}
                </div>
              </CardContent>
              <CardFooter>
                <Button
                  type="submit"
                  className="w-full"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Creating…
                    </>
                  ) : (
                    'Create & Enter Organization'
                  )}
                </Button>
              </CardFooter>
            </form>
          </Card>
        </div>
      </div>
    </div>
  );
}
