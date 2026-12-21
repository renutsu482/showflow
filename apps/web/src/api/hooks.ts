import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import type {
  CreateInvitationBody,
  FormBody,
  LocationBody,
  UpdateProfileBody,
} from '@showflow/shared';

import { api, isApiError } from './client';
import { meKey } from './queryClient';
import type {
  AckSummary,
  AuditPage,
  FormsResponse,
  Invitation,
  InvitationPreview,
  Location,
  Me,
  Member,
  MemberOption,
  Role,
} from './types';

export const keys = {
  me: meKey,
  locations: ['locations'] as const,
  forms: ['forms'] as const,
  members: ['members'] as const,
  memberOptions: ['members', 'options'] as const,
  invitations: ['invitations'] as const,
  roles: ['roles'] as const,
  audit: ['audit-log'] as const,
  invitation: (token: string) => ['invitation', token] as const,
};

// --- Session -------------------------------------------------------------------

/** The signed-in user, or null. */
export function useMe() {
  return useQuery({
    queryKey: keys.me,
    queryFn: async () => {
      try {
        return await api<Me>('/auth/me');
      } catch (err) {
        if (isApiError(err, 401)) return null;
        throw err;
      }
    },
    staleTime: 5 * 60_000,
  });
}

/** After login, accepting an invitation or switching: start from a clean cache. */
/**
 * Replaces the session and drops every other cached query. The session query itself is
 * updated in place, not removed: components subscribed to it must never see it empty while
 * RequireAuth has not redirected yet.
 */
function resetSession(client: QueryClient, me: Me | null) {
  client.setQueryData(keys.me, me);
  client.removeQueries({ predicate: (query) => query.queryKey[0] !== keys.me[0] });
}

export function startSession(client: QueryClient, me: Me) {
  resetSession(client, me);
}

export function useLogin() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { email: string; password: string }) =>
      api<Me>('/auth/login', { method: 'POST', body }),
    onSuccess: (me) => startSession(client, me),
  });
}

export function useLogout() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('/auth/logout', { method: 'POST' }),
    onSettled: () => resetSession(client, null),
  });
}

export function useSwitchTenant() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (tenantId: string) =>
      api<Me>('/auth/switch-tenant', { method: 'POST', body: { tenantId } }),
    onSuccess: (me) => startSession(client, me),
  });
}

export function useForgotPassword() {
  return useMutation({
    mutationFn: (email: string) =>
      api<void>('/auth/password/forgot', { method: 'POST', body: { email } }),
  });
}

export function useResetPassword() {
  return useMutation({
    mutationFn: (body: { token: string; password: string }) =>
      api<void>('/auth/password/reset', { method: 'POST', body }),
  });
}

export function useInvitationPreview(token: string) {
  return useQuery({
    queryKey: keys.invitation(token),
    queryFn: () => api<InvitationPreview>(`/invitations/token/${encodeURIComponent(token)}`),
    enabled: token.length > 0,
    retry: false,
  });
}

export function useAcceptInvitation(token: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { name?: string; password: string }) =>
      api<Me>(`/invitations/token/${encodeURIComponent(token)}/accept`, {
        method: 'POST',
        body,
      }),
    onSuccess: (me) => startSession(client, me),
  });
}

// --- Locations -------------------------------------------------------------------

export function useLocations() {
  return useQuery({
    queryKey: keys.locations,
    queryFn: async () => (await api<{ locations: Location[] }>('/locations')).locations,
  });
}

export function useSaveLocation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: LocationBody }) =>
      id
        ? api<{ location: Location }>(`/locations/${id}`, { method: 'PATCH', body })
        : api<{ location: Location }>('/locations', { method: 'POST', body }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.locations }),
  });
}

export function useDeleteLocation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/locations/${id}`, { method: 'DELETE' }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.locations }),
  });
}

// --- Members, invitations, roles -----------------------------------------------------

export function useMembers(enabled = true) {
  return useQuery({
    queryKey: keys.members,
    queryFn: async () => (await api<{ members: Member[] }>('/members')).members,
    enabled,
  });
}

export function useMemberOptions(enabled = true) {
  return useQuery({
    queryKey: keys.memberOptions,
    queryFn: async () => (await api<{ members: MemberOption[] }>('/members/options')).members,
    enabled,
  });
}

export function useUpdateMember() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: { roleId?: string; locationIds?: string[] } }) =>
      api<void>(`/members/${id}`, { method: 'PATCH', body }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.members }),
  });
}

export function useRemoveMember() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/members/${id}`, { method: 'DELETE' }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.members }),
  });
}

export function useInvitations(enabled = true) {
  return useQuery({
    queryKey: keys.invitations,
    queryFn: async () => (await api<{ invitations: Invitation[] }>('/invitations')).invitations,
    enabled,
  });
}

export function useCreateInvitation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateInvitationBody) =>
      api<{ invitation: Invitation }>('/invitations', { method: 'POST', body }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.invitations }),
  });
}

export function useRevokeInvitation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/invitations/${id}`, { method: 'DELETE' }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.invitations }),
  });
}

export function useRoles(enabled = true) {
  return useQuery({
    queryKey: keys.roles,
    queryFn: async () => (await api<{ roles: Role[] }>('/roles')).roles,
    enabled,
  });
}

// --- Audit log -------------------------------------------------------------------

const AUDIT_PAGE_SIZE = 50;

export function useAuditLog() {
  return useInfiniteQuery({
    queryKey: keys.audit,
    initialPageParam: null as number | null,
    queryFn: ({ pageParam, signal }) =>
      api<AuditPage>(
        `/audit-log?limit=${AUDIT_PAGE_SIZE}${pageParam ? `&before=${pageParam}` : ''}`,
        { signal },
      ),
    getNextPageParam: (page) => page.nextBefore,
  });
}

// --- Widget forms ------------------------------------------------------------------------

export function useForms() {
  return useQuery({
    queryKey: keys.forms,
    queryFn: () => api<FormsResponse>('/forms'),
  });
}

export function useSaveForm() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: FormBody }) =>
      id
        ? api<FormsResponse>(`/forms/${id}`, { method: 'PATCH', body })
        : api<FormsResponse>('/forms', { method: 'POST', body }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.forms }),
  });
}

// --- Profile and acknowledgements ------------------------------------------------------

export function useUpdateProfile() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateProfileBody) => api<Me>('/auth/me', { method: 'PATCH', body }),
    onSuccess: (me) => {
      client.setQueryData(keys.me, me);
      void client.invalidateQueries({ queryKey: keys.members });
    },
  });
}

/** Looks up an acknowledge link. A POST keeps the token out of URLs and logs. */
export function useAckSummary(token: string) {
  return useQuery({
    queryKey: ['ack', token],
    queryFn: () => api<AckSummary>('/ack/lookup', { method: 'POST', body: { token } }),
    enabled: token.length > 0,
    retry: false,
    staleTime: Infinity,
  });
}

export function useAcknowledge(token: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api<AckSummary>('/ack', { method: 'POST', body: { token } }),
    onSuccess: (summary) => client.setQueryData(['ack', token], summary),
  });
}
