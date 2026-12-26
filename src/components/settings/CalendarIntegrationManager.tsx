'use client';

import { Select } from '@/components/ui/Select';

import { useState, useTransition } from 'react';
import {
  disconnectCalendarConnection,
  loadCalendarIntegrationSettings,
  syncCalendarConnection,
  updateExternalCalendar,
} from '@/actions/calendar-integrations';
import { Button, Card } from '@/components/ui';
import type {
  CalendarIntegrationProvider,
  PlannerColorToken,
  PlannerExternalCalendar,
  PlannerExternalConnectionSummary,
  PlannerIntegrationSettings,
} from '@/types/planner';

const providers: Array<{ id: CalendarIntegrationProvider; label: string; description: string; required: string }> = [
  { id: 'google', label: 'Google Calendar', description: 'Read calendars and expanded event occurrences from a Google account.', required: 'GOOGLE_CALENDAR_CLIENT_ID and GOOGLE_CALENDAR_CLIENT_SECRET' },
  { id: 'microsoft', label: 'Microsoft Outlook', description: 'Read Outlook calendars from personal, work, or school Microsoft accounts.', required: 'MICROSOFT_CALENDAR_CLIENT_ID and MICROSOFT_CALENDAR_CLIENT_SECRET' },
];
const colors: Array<{ value: PlannerColorToken; label: string }> = [
  { value: 'sage', label: 'Sage' }, { value: 'forest', label: 'Forest' }, { value: 'sky', label: 'Sky' },
  { value: 'blue', label: 'Blue' }, { value: 'violet', label: 'Violet' }, { value: 'rose', label: 'Rose' },
  { value: 'amber', label: 'Amber' }, { value: 'clay', label: 'Clay' },
];

function formatSyncTime(value: string | null) {
  if (!value) return 'Not synced yet';
  return `Last synced ${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC', timeZoneName: 'short' }).format(new Date(value))}`;
}

function oauthNotice(status?: string, provider?: string, error?: string) {
  const label = provider === 'microsoft' ? 'Microsoft Outlook' : 'Google Calendar';
  if (status === 'connected') return { kind: 'success' as const, text: `${label} connected and its visible calendars were refreshed.` };
  if (!error) return null;
  const messages: Record<string, string> = {
    consent_denied: `${label} connection was cancelled. Nothing was stored.`,
    invalid_state: `The ${label} connection expired or could not be verified. Start the connection again.`,
    connection_failed: `${label} could not be connected. Check the provider setup, redirect URI, and account permissions, then retry.`,
    google_not_configured: 'Google Calendar needs OAuth credentials and a token-encryption key before accounts can connect.',
    microsoft_not_configured: 'Microsoft Outlook needs OAuth credentials and a token-encryption key before accounts can connect.',
  };
  return { kind: 'error' as const, text: messages[error] ?? 'The calendar connection could not be completed. Please retry.' };
}

export function CalendarIntegrationManager({
  initialSettings,
  oauthStatus,
  oauthProvider,
  oauthError,
}: {
  initialSettings: PlannerIntegrationSettings;
  oauthStatus?: string;
  oauthProvider?: string;
  oauthError?: string;
}) {
  const [connections, setConnections] = useState(initialSettings.connections);
  const [calendars, setCalendars] = useState(initialSettings.calendars);
  const [message, setMessage] = useState(oauthNotice(oauthStatus, oauthProvider, oauthError));
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // A refresh can add, rename or remove calendars, even one that fails while reading events.
  const reloadCalendars = async (connectionId: string) => {
    try {
      const fresh = await loadCalendarIntegrationSettings();
      setCalendars((items) => [...items.filter((item) => item.connection_id !== connectionId), ...fresh.calendars.filter((item) => item.connection_id === connectionId)]);
    } catch {
      setMessage({ kind: 'error', text: 'The calendar list could not be reloaded. Reload this page to see changes.' });
    }
  };

  const runSync = (connection: PlannerExternalConnectionSummary) => {
    setPendingId(connection.id); setMessage(null);
    startTransition(async () => {
      const result = await syncCalendarConnection(connection.id);
      if (result.error || !result.data) setMessage({ kind: 'error', text: `${result.error ?? 'Sync failed.'} You can retry or reconnect this account.` });
      else {
        setConnections((items) => items.map((item) => item.id === connection.id ? { ...item, status: 'active', last_sync_at: result.data!.lastSyncAt, last_error: null } : item));
        setMessage({ kind: 'success', text: `Calendar refresh complete. ${result.data.visibleCalendars} visible calendar${result.data.visibleCalendars === 1 ? '' : 's'} updated.` });
      }
      await reloadCalendars(connection.id);
      setPendingId(null);
    });
  };

  const disconnect = (connection: PlannerExternalConnectionSummary) => {
    const name = connection.account_email ?? connection.account_name ?? 'this account';
    if (!window.confirm(`Disconnect ${name}? Its cached external calendars and events will be removed from Planner.`)) return;
    setPendingId(connection.id); setMessage(null);
    startTransition(async () => {
      const result = await disconnectCalendarConnection(connection.id);
      if (result.error) setMessage({ kind: 'error', text: result.error });
      else {
        setConnections((items) => items.filter((item) => item.id !== connection.id));
        setCalendars((items) => items.filter((item) => item.connection_id !== connection.id));
        setMessage({ kind: 'success', text: 'Calendar account disconnected and its local cache removed.' });
      }
      setPendingId(null);
    });
  };

  const changeCalendar = (calendar: PlannerExternalCalendar, patch: Partial<Pick<PlannerExternalCalendar, 'is_visible' | 'is_private' | 'color_token'>>) => {
    const next = { ...calendar, ...patch };
    setCalendars((items) => items.map((item) => item.id === calendar.id ? next : item));
    setPendingId(calendar.id); setMessage(null);
    startTransition(async () => {
      const result = await updateExternalCalendar(calendar.id, { isVisible: next.is_visible, isPrivate: next.is_private, colorToken: next.color_token });
      if (result.error || !result.data) {
        setCalendars((items) => items.map((item) => item.id === calendar.id ? calendar : item));
        setMessage({ kind: 'error', text: result.error ?? 'Calendar preference could not be saved. Please retry.' });
      } else {
        setCalendars((items) => items.map((item) => item.id === calendar.id ? result.data! : item));
        setMessage({ kind: 'success', text: `${calendar.name} preferences saved.` });
      }
      setPendingId(null);
    });
  };

  return <section aria-labelledby="calendar-connections-heading" className="space-y-4">
    <div>
      <h2 className="text-base font-semibold">External calendars</h2>
      <h2 id="calendar-connections-heading" className="mt-1 text-2xl font-semibold">Connected accounts</h2>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted-foreground)]">External events are pulled into Planner as read-only items. re;my never changes or deletes events in Google or Microsoft.</p>
    </div>
    {message && <div role={message.kind === 'error' ? 'alert' : 'status'} className={`rounded-xl border p-3 text-sm ${message.kind === 'error' ? 'border-[var(--danger)] text-[var(--danger)]' : 'border-[var(--success)] text-[var(--success)]'}`}>{message.text}</div>}
    <div className="grid gap-4 lg:grid-cols-2">
      {providers.map((provider) => {
        const providerConnections = connections.filter((item) => item.provider === provider.id);
        const configured = initialSettings.configuredProviders[provider.id];
        return <Card key={provider.id} padding="lg" className="flex flex-col">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0"><h3 className="text-lg font-semibold">{provider.label}</h3><p className="mt-1 text-sm leading-6 text-[var(--muted-foreground)]">{provider.description}</p></div>
            <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${configured ? 'border-[var(--success)] text-[var(--success)]' : 'border-[var(--border)] text-[var(--muted-foreground)]'}`}>{configured ? 'Ready to connect' : 'Setup required'}</span>
          </div>
          {!configured && <div className="mt-4 rounded-xl bg-[var(--secondary)] p-3 text-sm"><p className="font-semibold">Server setup needed</p><p className="mt-1 break-words text-[var(--muted-foreground)]">Add {provider.required}, CALENDAR_TOKEN_ENCRYPTION_KEY, and the callback URL described below.</p></div>}
          <div className="mt-4 space-y-4">
            {providerConnections.map((connection) => <Connection key={connection.id} connection={connection} calendars={calendars.filter((item) => item.connection_id === connection.id)} pending={pending && pendingId !== null} pendingId={pendingId} onSync={() => runSync(connection)} onDisconnect={() => disconnect(connection)} onChangeCalendar={changeCalendar} />)}
            {!providerConnections.length && configured && <p className="rounded-xl border border-dashed border-[var(--border)] p-4 text-sm text-[var(--muted-foreground)]">No {provider.label} account connected yet.</p>}
          </div>
          {configured && <a href={`/api/calendar-integrations/${provider.id}/authorize`} className="mt-4 inline-flex min-h-11 items-center justify-center rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)] shadow-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring)]">{providerConnections.length ? 'Connect another account' : `Connect ${provider.label}`}</a>}
        </Card>;
      })}
    </div>
    <Card padding="md" className="text-sm leading-6 text-[var(--muted-foreground)]">
      <p className="font-semibold text-[var(--foreground)]">OAuth callback URLs</p>
      <p className="mt-1">Register <code className="break-all">{'{NEXT_PUBLIC_SITE_URL}'}/api/calendar-integrations/google/callback</code> in Google Cloud and <code className="break-all">{'{NEXT_PUBLIC_SITE_URL}'}/api/calendar-integrations/microsoft/callback</code> in Microsoft Entra. Generate the shared encryption key with <code>openssl rand -base64 32</code>.</p>
    </Card>
  </section>;
}

function Connection({ connection, calendars, pending, pendingId, onSync, onDisconnect, onChangeCalendar }: {
  connection: PlannerExternalConnectionSummary;
  calendars: PlannerExternalCalendar[];
  pending: boolean;
  pendingId: string | null;
  onSync: () => void;
  onDisconnect: () => void;
  onChangeCalendar: (calendar: PlannerExternalCalendar, patch: Partial<Pick<PlannerExternalCalendar, 'is_visible' | 'is_private' | 'color_token'>>) => void;
}) {
  const busy = pendingId === connection.id;
  return <section className="rounded-xl border border-[var(--border)] p-3" aria-label={`${connection.account_email ?? connection.account_name ?? 'Connected account'} calendar connection`}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0"><p className="break-words font-semibold">{connection.account_name ?? connection.account_email ?? 'Connected account'}</p>{connection.account_email && connection.account_name && <p className="break-all text-xs text-[var(--muted-foreground)]">{connection.account_email}</p>}<p className="mt-1 text-xs text-[var(--muted-foreground)]">{formatSyncTime(connection.last_sync_at)}</p></div>
      <span className={`rounded-full px-2 py-1 text-xs font-semibold ${connection.status === 'active' ? 'bg-[var(--primary-soft)] text-[var(--primary)]' : 'bg-[var(--secondary)] text-[var(--danger)]'}`}>{connection.status === 'active' ? 'Connected' : 'Needs attention'}</span>
    </div>
    {connection.last_error && <p role="alert" className="mt-2 rounded-lg bg-[var(--secondary)] p-2 text-xs text-[var(--danger)]">{connection.last_error} Retry the refresh or reconnect the account.</p>}
    <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" variant="secondary" isLoading={busy} disabled={pending && !busy} onClick={onSync}>Refresh now</Button><Button size="sm" variant="ghost" disabled={pending} onClick={onDisconnect}>Disconnect</Button></div>
    <div className="mt-4 border-t border-[var(--border)] pt-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Calendars</p>
      <div className="mt-2 space-y-2">{calendars.length ? calendars.map((calendar) => <div key={calendar.id} className="rounded-lg bg-[var(--secondary)] p-2.5">
        <div className="flex min-w-0 items-center gap-2"><span aria-hidden="true" data-color={calendar.color_token} className="h-3 w-3 shrink-0 rounded-full" style={{ background: 'var(--planner-color)' }} /><span className="min-w-0 flex-1 break-words text-sm font-semibold">{calendar.name}</span>{calendar.is_primary && <span className="text-xs text-[var(--muted-foreground)]">Primary</span>}</div>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <label className="flex min-h-11 items-center gap-2 text-xs font-medium"><input type="checkbox" checked={calendar.is_visible} disabled={pendingId === calendar.id} onChange={(event) => onChangeCalendar(calendar, { is_visible: event.target.checked })} /> Show</label>
          <label className="flex min-h-11 items-center gap-2 text-xs font-medium"><input type="checkbox" checked={calendar.is_private} disabled={pendingId === calendar.id} onChange={(event) => onChangeCalendar(calendar, { is_private: event.target.checked })} /> Private</label>
          <label className="text-xs font-medium">Color<Select aria-label={`${calendar.name} color`} className="planner-input mt-1" value={calendar.color_token} disabled={pendingId === calendar.id} onChange={(event) => onChangeCalendar(calendar, { color_token: event.target.value as PlannerColorToken })}>{colors.map((color) => <option key={color.value} value={color.value}>{color.label}</option>)}</Select></label>
        </div>
      </div>) : <p className="text-xs text-[var(--muted-foreground)]">Refresh this account to discover calendars.</p>}</div>
    </div>
  </section>;
}
