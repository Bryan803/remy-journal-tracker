import { createHash, randomBytes } from 'node:crypto';
import { addCalendarDays } from '@/lib/calendar-date';
import { calendarTokenEncryptionConfigured } from '@/lib/planner/integrations/crypto';
import type { CalendarIntegrationProvider, PlannerColorToken } from '@/types/planner';

const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
const MAX_PROVIDER_PAGES = 10;

export interface ProviderCalendar {
  providerCalendarId: string;
  name: string;
  providerColor: string | null;
  timeZone: string | null;
  isPrimary: boolean;
  isVisible: boolean;
}

export interface ProviderEvent {
  providerEventId: string;
  title: string;
  isAllDay: boolean;
  startAt: string | null;
  endAt: string | null;
  startDate: string | null;
  endDate: string | null;
  location: string | null;
  notes: string | null;
  webUrl: string | null;
  isPrivate: boolean;
  providerUpdatedAt: string | null;
}

export interface ProviderIdentity {
  id: string;
  email: string | null;
  name: string | null;
}

export interface ProviderTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: string | null;
  scopes: string[];
}

interface ProviderConfig {
  clientId: string;
  clientSecret: string;
  authorizeUrl: string;
  tokenUrl: string;
  scopes: string[];
}

export const providerLabels: Record<CalendarIntegrationProvider, string> = {
  google: 'Google Calendar',
  microsoft: 'Microsoft Outlook',
};

export function isCalendarProvider(value: string): value is CalendarIntegrationProvider {
  return value === 'google' || value === 'microsoft';
}

export function calendarProviderConfigured(provider: CalendarIntegrationProvider) {
  try { return Boolean(getProviderConfig(provider) && calendarTokenEncryptionConfigured()); } catch { return false; }
}

function getProviderConfig(provider: CalendarIntegrationProvider): ProviderConfig {
  if (provider === 'google') {
    const clientId = process.env.GOOGLE_CALENDAR_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CALENDAR_CLIENT_SECRET;
    if (!clientId || !clientSecret) throw new Error('Google Calendar OAuth is not configured.');
    return {
      clientId, clientSecret,
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      scopes: ['openid', 'email', 'profile', GOOGLE_SCOPE],
    };
  }
  const clientId = process.env.MICROSOFT_CALENDAR_CLIENT_ID;
  const clientSecret = process.env.MICROSOFT_CALENDAR_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error('Microsoft Outlook OAuth is not configured.');
  const tenant = process.env.MICROSOFT_CALENDAR_TENANT?.trim() || 'common';
  if (!/^[a-zA-Z0-9.-]+$/.test(tenant)) throw new Error('Microsoft calendar tenant is invalid.');
  return {
    clientId, clientSecret,
    authorizeUrl: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`,
    tokenUrl: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
    scopes: ['openid', 'profile', 'email', 'offline_access', 'User.Read', 'Calendars.Read'],
  };
}

export function calendarRedirectUri(provider: CalendarIntegrationProvider, requestOrigin?: string) {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, '');
  const base = configured || requestOrigin;
  if (!base) throw new Error('NEXT_PUBLIC_SITE_URL is required for calendar OAuth.');
  return `${base}/api/calendar-integrations/${provider}/callback`;
}

export function createPkcePair() {
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

export function createOAuthState() {
  return randomBytes(32).toString('base64url');
}

export function buildProviderAuthorizationUrl(provider: CalendarIntegrationProvider, redirectUri: string, state: string, challenge: string) {
  const config = getProviderConfig(provider);
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: config.scopes.join(' '),
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  if (provider === 'google') {
    params.set('access_type', 'offline');
    params.set('include_granted_scopes', 'true');
    params.set('prompt', 'consent select_account');
  } else {
    params.set('response_mode', 'query');
    params.set('prompt', 'select_account');
  }
  return `${config.authorizeUrl}?${params.toString()}`;
}

function tokenResult(value: Record<string, unknown>, fallbackScopes: string[]): ProviderTokens {
  if (typeof value.access_token !== 'string') throw new Error('The calendar provider did not return an access token.');
  const expiresIn = Number(value.expires_in);
  return {
    accessToken: value.access_token,
    refreshToken: typeof value.refresh_token === 'string' ? value.refresh_token : null,
    expiresAt: Number.isFinite(expiresIn) ? new Date(Date.now() + expiresIn * 1000).toISOString() : null,
    scopes: typeof value.scope === 'string' ? value.scope.split(/\s+/).filter(Boolean) : fallbackScopes,
  };
}

async function tokenRequest(provider: CalendarIntegrationProvider, body: URLSearchParams) {
  const config = getProviderConfig(provider);
  body.set('client_id', config.clientId);
  body.set('client_secret', config.clientSecret);
  const response = await fetch(config.tokenUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, cache: 'no-store' });
  const value = await response.json() as Record<string, unknown>;
  if (!response.ok) throw new Error(typeof value.error_description === 'string' ? value.error_description : 'The calendar provider rejected the token request.');
  return tokenResult(value, config.scopes);
}

export function exchangeProviderCode(provider: CalendarIntegrationProvider, code: string, redirectUri: string, verifier: string) {
  return tokenRequest(provider, new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier }));
}

export function refreshProviderToken(provider: CalendarIntegrationProvider, refreshToken: string) {
  const config = getProviderConfig(provider);
  const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken });
  if (provider === 'microsoft') body.set('scope', config.scopes.join(' '));
  return tokenRequest(provider, body);
}

async function providerJson<T>(url: string, accessToken: string, headers?: HeadersInit): Promise<T> {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}`, ...headers }, cache: 'no-store' });
  if (!response.ok) {
    const body = await response.text();
    if (response.status === 401) throw new Error('Calendar access expired or was revoked. Reconnect the account.');
    throw new Error(`Calendar provider request failed (${response.status})${body ? `: ${body.slice(0, 300)}` : '.'}`);
  }
  return response.json() as Promise<T>;
}

export async function fetchProviderIdentity(provider: CalendarIntegrationProvider, accessToken: string): Promise<ProviderIdentity> {
  if (provider === 'google') {
    const value = await providerJson<{ id: string; email?: string; name?: string }>('https://www.googleapis.com/oauth2/v2/userinfo', accessToken);
    return { id: value.id, email: value.email ?? null, name: value.name ?? null };
  }
  const value = await providerJson<{ id: string; displayName?: string; mail?: string; userPrincipalName?: string }>('https://graph.microsoft.com/v1.0/me?$select=id,displayName,mail,userPrincipalName', accessToken);
  return { id: value.id, email: value.mail ?? value.userPrincipalName ?? null, name: value.displayName ?? null };
}

export async function fetchProviderCalendars(provider: CalendarIntegrationProvider, accessToken: string): Promise<ProviderCalendar[]> {
  const output: ProviderCalendar[] = [];
  let nextUrl: string | null = provider === 'google'
    ? 'https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=250'
    : 'https://graph.microsoft.com/v1.0/me/calendars?$select=id,name,color,hexColor,isDefaultCalendar,canEdit,canShare,owner&$top=100';
  for (let page = 0; nextUrl && page < MAX_PROVIDER_PAGES; page += 1) {
    if (provider === 'google') {
      const value: { items?: Array<{ id: string; summary?: string; backgroundColor?: string; timeZone?: string; primary?: boolean; selected?: boolean }>; nextPageToken?: string } = await providerJson(nextUrl, accessToken);
      output.push(...(value.items ?? []).map((item) => ({ providerCalendarId: item.id, name: item.summary || 'Untitled calendar', providerColor: item.backgroundColor ?? null, timeZone: item.timeZone ?? null, isPrimary: Boolean(item.primary), isVisible: item.selected !== false })));
      nextUrl = value.nextPageToken ? `https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=250&pageToken=${encodeURIComponent(value.nextPageToken)}` : null;
    } else {
      const value: { value?: Array<{ id: string; name?: string; color?: string; hexColor?: string; isDefaultCalendar?: boolean }>; '@odata.nextLink'?: string } = await providerJson(nextUrl, accessToken);
      output.push(...(value.value ?? []).map((item) => ({ providerCalendarId: item.id, name: item.name || 'Untitled calendar', providerColor: item.hexColor ?? item.color ?? null, timeZone: null, isPrimary: Boolean(item.isDefaultCalendar), isVisible: true })));
      nextUrl = safeMicrosoftNextLink(value['@odata.nextLink']);
    }
  }
  if (nextUrl) throw new Error('Calendar account exceeds the supported pagination limit. Reduce the number of calendars and retry.');
  return output;
}

function safeMicrosoftNextLink(value: string | undefined) {
  if (!value) return null;
  const url = new URL(value);
  if (url.origin !== 'https://graph.microsoft.com') throw new Error('Microsoft returned an invalid pagination URL.');
  return url.toString();
}

function isoTimestamp(value: string | undefined) {
  if (!value) return null;
  const normalized = /(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : `${value}Z`;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export async function fetchProviderEvents(provider: CalendarIntegrationProvider, accessToken: string, calendarId: string, rangeStartIso: string, rangeEndIso: string): Promise<ProviderEvent[]> {
  const output: ProviderEvent[] = [];
  let nextUrl: string | null = provider === 'google'
    ? `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?singleEvents=true&showDeleted=false&maxResults=2500&timeMin=${encodeURIComponent(rangeStartIso)}&timeMax=${encodeURIComponent(rangeEndIso)}`
    : `https://graph.microsoft.com/v1.0/me/calendars/${encodeURIComponent(calendarId)}/calendarView?startDateTime=${encodeURIComponent(rangeStartIso)}&endDateTime=${encodeURIComponent(rangeEndIso)}&$select=id,subject,isAllDay,start,end,location,bodyPreview,webLink,sensitivity,lastModifiedDateTime,isCancelled&$top=500`;
  for (let page = 0; nextUrl && page < MAX_PROVIDER_PAGES; page += 1) {
    if (provider === 'google') {
      const value: { items?: GoogleEvent[]; nextPageToken?: string } = await providerJson(nextUrl, accessToken);
      output.push(...(value.items ?? []).flatMap(mapGoogleEvent));
      nextUrl = value.nextPageToken ? `${nextUrl.split('&pageToken=')[0]}&pageToken=${encodeURIComponent(value.nextPageToken)}` : null;
    } else {
      const value: { value?: MicrosoftEvent[]; '@odata.nextLink'?: string } = await providerJson(nextUrl, accessToken, { Prefer: 'outlook.timezone="UTC"' });
      output.push(...(value.value ?? []).flatMap(mapMicrosoftEvent));
      nextUrl = safeMicrosoftNextLink(value['@odata.nextLink']);
    }
  }
  if (nextUrl) throw new Error('Calendar event range exceeds the supported pagination limit. Narrow the connected calendars and retry.');
  return output;
}

interface GoogleEvent {
  id: string; status?: string; summary?: string; description?: string; location?: string; htmlLink?: string;
  visibility?: string; updated?: string; start?: { date?: string; dateTime?: string }; end?: { date?: string; dateTime?: string };
}

export function mapGoogleEvent(item: GoogleEvent): ProviderEvent[] {
  if (item.status === 'cancelled' || !item.id || !item.start || !item.end) return [];
  if (item.start.date && item.end.date) return [{
    providerEventId: item.id, title: item.summary || 'Untitled event', isAllDay: true,
    startAt: null, endAt: null, startDate: item.start.date, endDate: addCalendarDays(item.end.date, -1),
    location: item.location ?? null, notes: item.description ?? null, webUrl: item.htmlLink ?? null,
    isPrivate: item.visibility === 'private' || item.visibility === 'confidential', providerUpdatedAt: isoTimestamp(item.updated),
  }];
  const startAt = isoTimestamp(item.start.dateTime); const endAt = isoTimestamp(item.end.dateTime);
  if (!startAt || !endAt || endAt <= startAt) return [];
  return [{ providerEventId: item.id, title: item.summary || 'Untitled event', isAllDay: false, startAt, endAt, startDate: null, endDate: null, location: item.location ?? null, notes: item.description ?? null, webUrl: item.htmlLink ?? null, isPrivate: item.visibility === 'private' || item.visibility === 'confidential', providerUpdatedAt: isoTimestamp(item.updated) }];
}

interface MicrosoftEvent {
  id: string; subject?: string; isCancelled?: boolean; isAllDay?: boolean; bodyPreview?: string; webLink?: string;
  sensitivity?: string; lastModifiedDateTime?: string; start?: { dateTime?: string }; end?: { dateTime?: string };
  location?: { displayName?: string };
}

export function mapMicrosoftEvent(item: MicrosoftEvent): ProviderEvent[] {
  if (item.isCancelled || !item.id || !item.start?.dateTime || !item.end?.dateTime) return [];
  const privateEvent = item.sensitivity === 'private' || item.sensitivity === 'confidential';
  if (item.isAllDay) return [{ providerEventId: item.id, title: item.subject || 'Untitled event', isAllDay: true, startAt: null, endAt: null, startDate: item.start.dateTime.slice(0, 10), endDate: addCalendarDays(item.end.dateTime.slice(0, 10), -1), location: item.location?.displayName ?? null, notes: item.bodyPreview ?? null, webUrl: item.webLink ?? null, isPrivate: privateEvent, providerUpdatedAt: isoTimestamp(item.lastModifiedDateTime) }];
  const startAt = isoTimestamp(item.start.dateTime); const endAt = isoTimestamp(item.end.dateTime);
  if (!startAt || !endAt || endAt <= startAt) return [];
  return [{ providerEventId: item.id, title: item.subject || 'Untitled event', isAllDay: false, startAt, endAt, startDate: null, endDate: null, location: item.location?.displayName ?? null, notes: item.bodyPreview ?? null, webUrl: item.webLink ?? null, isPrivate: privateEvent, providerUpdatedAt: isoTimestamp(item.lastModifiedDateTime) }];
}

export function providerCalendarColor(provider: CalendarIntegrationProvider, index: number): PlannerColorToken {
  const google: PlannerColorToken[] = ['sky', 'rose', 'amber', 'forest', 'violet', 'blue'];
  const microsoft: PlannerColorToken[] = ['blue', 'violet', 'sky', 'clay', 'forest', 'rose'];
  const palette = provider === 'google' ? google : microsoft;
  return palette[index % palette.length];
}
