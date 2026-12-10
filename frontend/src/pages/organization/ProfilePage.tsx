import { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, UserCircle } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { candidatesApi } from '@/api/candidates';
import { ApiError } from '@/api/client';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorAlert } from '@/components/common/ErrorAlert';
import { Skeleton } from '@/components/common/Skeleton';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/context/ToastContext';
import { useAuth } from '@/hooks/useAuth';
import { useOrganization } from '@/hooks/useOrganization';

/** Bounds match Phase3Dtos.CandidateProfileRequest */
const profileSchema = z.object({
  studentName: z.string().trim().min(1, 'Name is required').max(255),
  email: z.string().trim().email('Valid email is required').max(320),
  registrationNumber: z.string().trim().max(100).optional(),
  phone: z.string().trim().max(50).optional(),
  department: z.string().trim().max(255).optional(),
  graduationYear: z.string().optional(),
  cgpa: z.string().optional(),
  resumeReference: z.string().trim().max(1000).optional(),
  skills: z.string().trim().max(10000).optional(),
});

type ProfileFormValues = z.infer<typeof profileSchema>;

export function ProfilePage() {
  const { user } = useAuth();
  const { selectedOrganizationId, activeOrganization } = useOrganization();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);

  const profileKey = ['organizations', selectedOrganizationId, 'profile', 'me'];

  const {
    data: profile,
    isLoading,
    error: fetchError,
  } = useQuery({
    queryKey: profileKey,
    queryFn: () => candidatesApi.getMyProfile(selectedOrganizationId!),
    enabled: selectedOrganizationId !== null,
  });

  const isNotFound = fetchError instanceof ApiError && fetchError.status === 404;

  const form = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      studentName: user?.displayName ?? '',
      email: user?.email ?? '',
      registrationNumber: '',
      phone: '',
      department: '',
      graduationYear: '',
      cgpa: '',
      resumeReference: '',
      skills: '',
    },
  });

  useEffect(() => {
    if (profile) {
      form.reset({
        studentName: profile.studentName,
        email: profile.email,
        registrationNumber: profile.registrationNumber ?? '',
        phone: profile.phone ?? '',
        department: profile.department ?? '',
        graduationYear:
          profile.graduationYear !== null ? String(profile.graduationYear) : '',
        cgpa: profile.cgpa !== null ? String(profile.cgpa) : '',
        resumeReference: profile.resumeReference ?? '',
        skills: profile.skills ?? '',
      });
    }
  }, [profile, form]);

  const saveMutation = useMutation({
    mutationFn: (v: ProfileFormValues) => {
      const gradYear =
        v.graduationYear && v.graduationYear.trim() !== ''
          ? Number(v.graduationYear)
          : null;
      const cgpaNum =
        v.cgpa && v.cgpa.trim() !== '' ? Number(v.cgpa) : null;

      if (gradYear !== null && (Number.isNaN(gradYear) || gradYear < 1900)) {
        throw new ApiError('Graduation year must be 1900 or later', 400);
      }
      if (
        cgpaNum !== null &&
        (Number.isNaN(cgpaNum) || cgpaNum < 0 || cgpaNum > 10)
      ) {
        throw new ApiError('CGPA must be between 0.0 and 10.0', 400);
      }

      const payload = {
        studentName: v.studentName,
        email: v.email,
        registrationNumber: v.registrationNumber || null,
        phone: v.phone || null,
        department: v.department || null,
        graduationYear: gradYear,
        cgpa: cgpaNum,
        resumeReference: v.resumeReference || null,
        skills: v.skills || null,
      };

      return profile
        ? candidatesApi.updateProfile(
            selectedOrganizationId!,
            profile.id,
            payload,
          )
        : candidatesApi.createProfile(selectedOrganizationId!, payload);
    },
    onSuccess: (saved) => {
      setFormError(null);
      queryClient.setQueryData(profileKey, saved);
      addToast({
        title: profile ? 'Profile updated' : 'Profile created',
        description: `Candidate profile #${saved.id} saved.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setFormError(
        err instanceof ApiError ? err.message : 'Failed to save profile.',
      );
    },
  });

  if (selectedOrganizationId === null) {
    return (
      <EmptyState
        title="No organization selected"
        description="Select an organization first to manage your candidate profile."
      />
    );
  }

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          My Candidate Profile
        </h1>
        <p className="text-sm text-muted-foreground">
          Candidate profile for{' '}
          <span className="font-medium text-foreground">
            {activeOrganization?.name ??
              `Organization #${selectedOrganizationId}`}
          </span>
          . Required before applying to placement drives.
        </p>
      </div>

      {fetchError && !isNotFound ? (
        <ErrorAlert
          title="Could not load candidate profile"
          message={
            fetchError instanceof ApiError
              ? fetchError.message
              : 'Failed to load profile'
          }
        />
      ) : null}

      {isLoading ? (
        <Skeleton className="h-72 w-full" />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <UserCircle className="h-5 w-5 text-primary" />
              {profile
                ? `Profile #${profile.id}`
                : 'Create Your Candidate Profile'}
            </CardTitle>
            <CardDescription>
              {profile
                ? 'Update your academic and contact details.'
                : 'Complete this form once to apply to placement drives in this organization.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={form.handleSubmit((v) => saveMutation.mutate(v))}
              className="space-y-4"
              noValidate
            >
              {formError ? (
                <ErrorAlert title="Save failed" message={formError} />
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="prof-name">Full Name</Label>
                  <Input
                    id="prof-name"
                    {...form.register('studentName')}
                  />
                  {form.formState.errors.studentName ? (
                    <p className="text-xs text-destructive">
                      {form.formState.errors.studentName.message}
                    </p>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prof-email">Email</Label>
                  <Input
                    id="prof-email"
                    type="email"
                    {...form.register('email')}
                  />
                  {form.formState.errors.email ? (
                    <p className="text-xs text-destructive">
                      {form.formState.errors.email.message}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="prof-reg">Registration No.</Label>
                  <Input
                    id="prof-reg"
                    {...form.register('registrationNumber')}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prof-phone">Phone</Label>
                  <Input id="prof-phone" {...form.register('phone')} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prof-dept">Department</Label>
                  <Input id="prof-dept" {...form.register('department')} />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="prof-year">Graduation Year</Label>
                  <Input
                    id="prof-year"
                    type="number"
                    min={1900}
                    placeholder="2026"
                    {...form.register('graduationYear')}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prof-cgpa">CGPA (0.0 – 10.0)</Label>
                  <Input
                    id="prof-cgpa"
                    type="number"
                    step="0.01"
                    min={0}
                    max={10}
                    placeholder="8.50"
                    {...form.register('cgpa')}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prof-resume">Resume Reference / URL</Label>
                <Input
                  id="prof-resume"
                  placeholder="https://…"
                  {...form.register('resumeReference')}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prof-skills">Skills</Label>
                <Input
                  id="prof-skills"
                  placeholder="Java, TypeScript, SQL"
                  {...form.register('skills')}
                />
              </div>

              <Button type="submit" disabled={saveMutation.isPending}>
                {saveMutation.isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Saving…
                  </>
                ) : profile ? (
                  'Save Profile'
                ) : (
                  'Create Profile'
                )}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
