import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import type {
  AppointmentBody,
  CreateInvitationBody,
  FollowUpBody,
  FormBody,
  LeadStatus,
  Locale,
  LocationBody,
  Overview,
  Report,
  SaleImportBody,
  StaffLeadBody,
  UpdateAppointmentBody,
  UpdateFollowUpBody,
  UpdateLeadBody,
  UpdateProfileBody,
  WebhookBody,
  RescheduleBody,
} from '@showflow/shared';

import { downloadFile } from '../lib/download';
import { api, isApiError } from './client';
import { meKey } from './queryClient';
import type {
  AckSummary,
  AppointmentLink,
  CalendarAppointment,
  FollowUpList,
  LeadBoard,
  LeadDetail,
  LeadsPage,
  SaleImport,
  SaleImportResult,
  SaleReview,
  AuditPage,
  FormNotifications,
  FormsResponse,
  Invitation,
  InvitationPreview,
  Location,
  Me,
  Member,
  MemberOption,
  PreviewData,
  Role,
  Webhook,
  WebhookDelivery,
} from './types';

export const keys = {
  me: meKey,
  locations: ['locations'] as const,
  forms: ['forms'] as const,
  previewData: (locale: string) => ['forms', 'preview-data', locale] as const,
  formNotifications: (formId: string) => ['form-notifications', formId] as const,
  formCode: (formId: string) => ['form-code', formId] as const,
  webhooks: (formId: string) => ['webhooks', formId] as const,
  deliveries: (webhookId: string) => ['webhook-deliveries', webhookId] as const,
  members: ['members'] as const,
  memberOptions: ['members', 'options'] as const,
  invitations: ['invitations'] as const,
  roles: ['roles'] as const,
  audit: ['audit-log'] as const,
  sales: ['sales'] as const,
  overview: ['overview'] as const,
  reports: ['reports'] as const,
  invitation: (token: string) => ['invitation', token] as const,
  leads: ['leads'] as const,
  lead: (id: string) => ['leads', 'detail', id] as const,
  appointments: ['appointments'] as const,
  followUps: ['follow-ups'] as const,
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

/** `search`: filters as a query string, see leadsSearch. */
export function useAuditLog(search: string) {
  return useInfiniteQuery({
    queryKey: [...keys.audit, search],
    initialPageParam: null as number | null,
    queryFn: ({ pageParam, signal }) =>
      api<AuditPage>(
        `/audit-log?limit=${AUDIT_PAGE_SIZE}${pageParam ? `&before=${pageParam}` : ''}${search && `&${search}`}`,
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
    mutationFn: ({ id, body }: { id?: string; body: Partial<FormBody> & { custom?: true } }) =>
      id
        ? api<FormsResponse>(`/forms/${id}`, { method: 'PATCH', body })
        : api<FormsResponse>('/forms', { method: 'POST', body }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.forms }),
  });
}

export function useCopyForm() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<FormsResponse>(`/forms/${id}/copy`, { method: 'POST' }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.forms }),
  });
}

/** Branches, consent texts and dates for the form preview. */
export function usePreviewData(locale: Locale) {
  return useQuery({
    queryKey: keys.previewData(locale),
    queryFn: () => api<PreviewData>(`/forms/preview-data?lang=${locale}`),
  });
}

export function useDeleteForm() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/forms/${id}`, { method: 'DELETE' }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.forms }),
  });
}

/** Not cached beyond the editor: contacts and roles change on other screens. */
export function useFormNotifications(formId: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.formNotifications(formId),
    queryFn: () => api<FormNotifications>(`/forms/${formId}/notifications`),
    enabled,
    staleTime: 0,
    gcTime: 0,
  });
}

export function useSaveFormRecipients(formId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (membershipIds: string[]) =>
      api<FormNotifications>(`/forms/${formId}/recipients`, {
        method: 'PUT',
        body: { membershipIds },
      }),
    onSuccess: (data) => client.setQueryData(keys.formNotifications(formId), data),
    // Someone on the list may have lost access meanwhile.
    onError: () => client.invalidateQueries({ queryKey: keys.formNotifications(formId) }),
  });
}

/** For the draft of the editor, like the recipients: loaded once, never kept. */
export function useFormCode(formId: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.formCode(formId),
    queryFn: async () => (await api<{ code: string }>(`/forms/${formId}/code`)).code,
    enabled,
    staleTime: 0,
    gcTime: 0,
  });
}

export function useSaveFormCode(formId: string) {
  return useMutation({
    mutationFn: async (code: string) =>
      (await api<{ code: string }>(`/forms/${formId}/code`, { method: 'PUT', body: { code } }))
        .code,
  });
}

export function useWebhooks(formId: string) {
  return useQuery({
    queryKey: keys.webhooks(formId),
    queryFn: async () => (await api<{ webhooks: Webhook[] }>(`/forms/${formId}/webhooks`)).webhooks,
    // While a first attempt is running, so that "sending" does not stay on the screen.
    // Not longer than a minute: then the worker is not running and polling does not help.
    refetchInterval: ({ state }) =>
      state.data?.some(
        ({ lastDelivery: d }) =>
          d?.status === 'queued' && !d.lastError && Date.parse(d.createdAt) > Date.now() - 60_000,
      )
        ? 2000
        : false,
  });
}

export function useSaveWebhook(formId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, body }: { id?: string; body: Partial<WebhookBody> }) =>
      (
        await (id
          ? api<{ webhook: Webhook }>(`/webhooks/${id}`, { method: 'PATCH', body })
          : api<{ webhook: Webhook }>(`/forms/${formId}/webhooks`, { method: 'POST', body }))
      ).webhook,
    // Awaited: the drawer goes on with the webhook from the list.
    onSuccess: () => client.invalidateQueries({ queryKey: keys.webhooks(formId) }),
  });
}

export function useDeleteWebhook(formId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/webhooks/${id}`, { method: 'DELETE' }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.webhooks(formId) }),
  });
}

export function useRotateWebhookSecret(formId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/webhooks/${id}/rotate-secret`, { method: 'POST' }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.webhooks(formId) }),
  });
}

export function useTestWebhook({ id, formId }: Webhook) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>(`/webhooks/${id}/test`, { method: 'POST' }),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.deliveries(id) }),
        client.invalidateQueries({ queryKey: keys.webhooks(formId) }),
      ]),
  });
}

/**
 * Refreshes while a delivery is about to be sent; later retries take minutes to hours, and
 * one that is a minute late waits for a worker that is not running.
 */
export function useWebhookDeliveries(webhookId: string) {
  return useQuery({
    queryKey: keys.deliveries(webhookId),
    queryFn: async () =>
      (await api<{ deliveries: WebhookDelivery[] }>(`/webhooks/${webhookId}/deliveries`))
        .deliveries,
    refetchInterval: ({ state }) => {
      const dueSoon = state.data?.some((d) => {
        const wait = Date.parse(d.nextAttemptAt) - Date.now();
        return d.status === 'queued' && wait > -60_000 && wait < 130_000;
      });
      return dueSoon ? 2000 : false;
    },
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

/** Appointment behind the link in a customer email. */
export function useAppointmentLink(token: string) {
  return useQuery({
    queryKey: ['appointment-link', token],
    queryFn: () =>
      api<AppointmentLink>('/appointment-link/lookup', { method: 'POST', body: { token } }),
    enabled: token.length > 0,
    retry: false,
  });
}

/** Cancels the appointment, or asks for another time when there is a wish. */
export function useAnswerAppointment(token: string) {
  const client = useQueryClient();
  const key = ['appointment-link', token];
  return useMutation({
    mutationFn: ({
      startsAt,
      wish,
    }: {
      startsAt: string;
      wish?: Omit<RescheduleBody, 'token' | 'startsAt'>;
    }) =>
      api<AppointmentLink>(`/appointment-link/${wish ? 'reschedule' : 'cancel'}`, {
        method: 'POST',
        body: { token, startsAt, ...wish },
      }),
    onSuccess: (link) => client.setQueryData(key, link),
    // The branch moved or cancelled the appointment meanwhile, or it is over.
    onError: () => client.invalidateQueries({ queryKey: key }),
  });
}

// --- Leads and appointments --------------------------------------------------------------

/** Query string for the leads API; empty values are left out. */
export function leadsSearch(query: Record<string, string | number | string[] | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length > 0) params.set(key, value.join(','));
    } else {
      params.set(key, String(value));
    }
  }
  return params.toString();
}

/** New requests arrive all the time; lists refresh every 30 seconds. */
const LIVE = 30_000;

export function useLeads(search: string, enabled = true) {
  return useQuery({
    enabled,
    queryKey: [...keys.leads, 'list', search],
    queryFn: ({ signal }) => api<LeadsPage>(`/leads?${search}`, { signal }),
    placeholderData: keepPreviousData,
    refetchInterval: LIVE,
  });
}

export function useLeadBoard(search: string, enabled = true) {
  return useQuery({
    queryKey: [...keys.leads, 'board', search],
    queryFn: ({ signal }) => api<LeadBoard>(`/leads/board?${search}`, { signal }),
    placeholderData: keepPreviousData,
    refetchInterval: LIVE,
    enabled,
  });
}

export function useLead(id: string | null) {
  return useQuery({
    queryKey: keys.lead(id ?? ''),
    queryFn: ({ signal }) => api<LeadDetail>(`/leads/${id}`, { signal }),
    enabled: Boolean(id),
  });
}

/** Writes the fresh detail into the cache and refreshes lists and the calendar. */
function useLeadMutation<V>(id: string, fn: (vars: V) => Promise<LeadDetail>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (detail) => {
      client.setQueryData(keys.lead(id), detail);
      void client.invalidateQueries({
        queryKey: keys.leads,
        predicate: (q) => q.queryKey[1] !== 'detail',
      });
      void client.invalidateQueries({ queryKey: keys.appointments });
      void client.invalidateQueries({ queryKey: keys.followUps });
    },
  });
}

export function useCreateLead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: StaffLeadBody) => api<LeadDetail>('/leads', { method: 'POST', body }),
    onSuccess: (detail) => {
      client.setQueryData(keys.lead(detail.lead.id), detail);
      void client.invalidateQueries({
        queryKey: keys.leads,
        predicate: (q) => q.queryKey[1] !== 'detail',
      });
      void client.invalidateQueries({ queryKey: keys.overview });
      void client.invalidateQueries({ queryKey: keys.reports });
    },
  });
}

export function useUpdateLead(id: string) {
  return useLeadMutation(id, (body: UpdateLeadBody) =>
    api<LeadDetail>(`/leads/${id}`, { method: 'PATCH', body }),
  );
}

export function useAddNote(id: string) {
  return useLeadMutation(id, (text: string) =>
    api<LeadDetail>(`/leads/${id}/notes`, { method: 'POST', body: { text } }),
  );
}

export function useAcknowledgeLead(id: string) {
  return useLeadMutation(id, () => api<LeadDetail>(`/leads/${id}/acknowledge`, { method: 'POST' }));
}

/** Optimistic status change from the board; rolled back if the API refuses. */
export function useMoveLead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: LeadStatus }) =>
      api<LeadDetail>(`/leads/${id}`, { method: 'PATCH', body: { status } }),
    onMutate: async ({ id, status }) => {
      await client.cancelQueries({ queryKey: [...keys.leads, 'board'] });
      const boards = client.getQueriesData<LeadBoard>({ queryKey: [...keys.leads, 'board'] });
      for (const [key, board] of boards) {
        if (!board) continue;
        const lead = board.columns.flatMap((c) => c.leads).find((l) => l.id === id);
        if (!lead) continue;
        client.setQueryData<LeadBoard>(key, {
          columns: board.columns.map((column) => {
            const without = column.leads.filter((l) => l.id !== id);
            const had = without.length !== column.leads.length;
            if (column.status === status) {
              return {
                ...column,
                total: column.total + 1,
                leads: [{ ...lead, status }, ...without],
              };
            }
            return had ? { ...column, total: column.total - 1, leads: without } : column;
          }),
        });
      }
      return { boards };
    },
    onError: (_err, _vars, context) => {
      for (const [key, board] of context?.boards ?? []) client.setQueryData(key, board);
    },
    onSettled: (detail, _err, { id }) => {
      if (detail) client.setQueryData(keys.lead(id), detail);
      void client.invalidateQueries({ queryKey: keys.leads });
      void client.invalidateQueries({ queryKey: keys.followUps });
    },
  });
}

export function useDeleteLead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/leads/${id}`, { method: 'DELETE' }),
    onSuccess: (_data, id) => {
      client.removeQueries({ queryKey: keys.lead(id) });
      void client.invalidateQueries({ queryKey: keys.leads });
      void client.invalidateQueries({ queryKey: keys.appointments });
      void client.invalidateQueries({ queryKey: keys.followUps });
    },
  });
}

/** Downloads the DSGVO export as a JSON file. */
export async function downloadLeadExport(id: string) {
  const data = await api<unknown>(`/leads/${id}/export`);
  downloadFile(`anfrage-${id}.json`, 'application/json', JSON.stringify(data, null, 2));
}

export function useAppointments(
  range: { from: string; to: string; locationId?: string },
  enabled = true,
) {
  const search = leadsSearch(range);
  return useQuery({
    queryKey: [...keys.appointments, search],
    enabled,
    queryFn: ({ signal }) =>
      api<{ appointments: CalendarAppointment[] }>(`/appointments?${search}`, { signal }),
    placeholderData: keepPreviousData,
    refetchInterval: LIVE,
  });
}

function useAppointmentMutation<V>(fn: (vars: V) => Promise<unknown>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // After a refusal too: somebody else changed the appointment.
    onSettled: () => {
      void client.invalidateQueries({ queryKey: keys.appointments });
      void client.invalidateQueries({ queryKey: keys.leads });
    },
  });
}

export function useCreateAppointment() {
  return useAppointmentMutation((body: AppointmentBody) =>
    api('/appointments', { method: 'POST', body }),
  );
}

export function useUpdateAppointment() {
  return useAppointmentMutation(({ id, ...body }: UpdateAppointmentBody & { id: string }) =>
    api(`/appointments/${id}`, { method: 'PATCH', body }),
  );
}

// --- Follow-ups --------------------------------------------------------------------------

export function useFollowUps(search: string, enabled = true) {
  return useQuery({
    enabled,
    queryKey: [...keys.followUps, 'list', search],
    queryFn: ({ signal }) => api<FollowUpList>(`/follow-ups?${search}`, { signal }),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}

/** Due for the signed-in user or for nobody in particular; shown in the navigation. */
export function useDueFollowUps(enabled: boolean) {
  return useQuery({
    queryKey: [...keys.followUps, 'due'],
    queryFn: async () => (await api<{ due: number }>('/follow-ups/due')).due,
    refetchInterval: 60_000,
    enabled,
  });
}

/** Members who may be responsible for this request's follow-up. */
export function useFollowUpAssignees(leadId: string) {
  return useQuery({
    queryKey: [...keys.followUps, 'assignees', leadId],
    queryFn: async () =>
      (
        await api<{ assignees: Array<{ id: string; name: string }> }>(
          `/follow-ups/assignees?leadId=${leadId}`,
        )
      ).assignees,
  });
}

export function useCreateFollowUp(leadId: string) {
  return useLeadMutation(leadId, (body: Omit<FollowUpBody, 'leadId'>) =>
    api<LeadDetail>('/follow-ups', { method: 'POST', body: { leadId, ...body } }),
  );
}

export function useUpdateFollowUp(leadId: string) {
  return useLeadMutation(leadId, ({ id, ...body }: UpdateFollowUpBody & { id: string }) =>
    api<LeadDetail>(`/follow-ups/${id}`, { method: 'PATCH', body }),
  );
}

/** Overview dashboard for the filters in `search`. */
export function useOverview(search: string) {
  return useQuery({
    queryKey: [...keys.overview, search],
    queryFn: ({ signal }) => api<Overview>(`/overview${search ? `?${search}` : ''}`, { signal }),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}

/** Report for the filters in `search`. Not polled: nobody watches it all day. */
export function useReport(search: string) {
  return useQuery({
    queryKey: [...keys.reports, search],
    queryFn: ({ signal }) => api<Report>(`/reports?${search}`, { signal }),
    placeholderData: keepPreviousData,
  });
}

// --- Sales -------------------------------------------------------------------------------

export function useSaleImports() {
  return useQuery({
    queryKey: [...keys.sales, 'imports'],
    queryFn: async () => (await api<{ imports: SaleImport[] }>('/sales/imports')).imports,
  });
}

export function useSaleReviews() {
  return useQuery({
    queryKey: [...keys.sales, 'review'],
    queryFn: () => api<{ total: number; sales: SaleReview[] }>('/sales/review'),
  });
}

export function useSalesWebhook() {
  return useQuery({
    queryKey: [...keys.sales, 'webhook'],
    queryFn: () => api<{ url: string; keyCreatedAt: string | null }>('/sales/webhook'),
  });
}

export function useCreateSalesKey() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ key: string }>('/sales/webhook/key', { method: 'POST' }),
    onSuccess: () => client.invalidateQueries({ queryKey: [...keys.sales, 'webhook'] }),
  });
}

/** Imported sales change the status of requests, so every view of them is loaded again. */
function useSalesMutation<TInput, TResult>(mutationFn: (input: TInput) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () =>
      Promise.all(
        [keys.sales, keys.leads, keys.overview, keys.reports, keys.followUps].map((queryKey) =>
          client.invalidateQueries({ queryKey }),
        ),
      ),
  });
}

export const useImportSales = () =>
  useSalesMutation(
    async (body: SaleImportBody) =>
      (await api<{ import: SaleImportResult }>('/sales/imports', { method: 'POST', body })).import,
  );

export const useUndoImport = () =>
  useSalesMutation((id: string) => api<void>(`/sales/imports/${id}/undo`, { method: 'POST' }));

export const useReviewSale = () =>
  useSalesMutation(({ id, leadId }: { id: string; leadId: string | null }) =>
    api<void>(`/sales/${id}/match`, { method: 'POST', body: { leadId } }),
  );
