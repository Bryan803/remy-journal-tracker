import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { calendarTokenEncryptionConfigured } from '@/lib/planner/integrations/crypto';
import {
  calendarRedirectUri,
  exchangeProviderCode,
  fetchProviderIdentity,
  isCalendarProvider,
} from '@/lib/planner/integrations/providers';
import { saveCalendarConnection, syncCalendarConnectionData } from '@/lib/planner/integrations/service';

function equalState(left: string, right: string) {
  const a = Buffer.from(left); const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function callbackResponse(request: NextRequest, provider: string, status: 'connected' | 'error', code?: string) {
  const target = new URL('/settings/planner', request.url);
  target.searchParams.set('calendar', status);
  target.searchParams.set('provider', provider);
  if (code) target.searchParams.set('calendar_error', code);
  const response = NextResponse.redirect(target);
  const expired = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, maxAge: 0, path: `/api/calendar-integrations/${provider}` };
  response.cookies.set(`remy_calendar_${provider}_state`, '', expired);
  response.cookies.set(`remy_calendar_${provider}_verifier`, '', expired);
  return response;
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider: value } = await params;
  if (!isCalendarProvider(value)) return NextResponse.redirect(new URL('/settings/planner', request.url));
  if (request.nextUrl.searchParams.get('error')) return callbackResponse(request, value, 'error', 'consent_denied');
  const code = request.nextUrl.searchParams.get('code');
  const state = request.nextUrl.searchParams.get('state');
  const storedState = request.cookies.get(`remy_calendar_${value}_state`)?.value;
  const verifier = request.cookies.get(`remy_calendar_${value}_verifier`)?.value;
  if (!code || !state || !storedState || !verifier || !equalState(state, storedState)) {
    return callbackResponse(request, value, 'error', 'invalid_state');
  }
  try {
    if (!calendarTokenEncryptionConfigured()) throw new Error('Calendar token encryption is not configured.');
    const supabase = await createClient();
    const { data: claims } = await supabase.auth.getClaims();
    const userId = claims?.claims.sub;
    if (!userId) return NextResponse.redirect(new URL('/login', request.url));
    const tokens = await exchangeProviderCode(value, code, calendarRedirectUri(value, request.nextUrl.origin), verifier);
    const identity = await fetchProviderIdentity(value, tokens.accessToken);
    const connection = await saveCalendarConnection(supabase, userId, value, identity, tokens);
    await syncCalendarConnectionData(supabase, userId, connection.id);
    return callbackResponse(request, value, 'connected');
  } catch (error) {
    console.error(`Calendar OAuth callback failed for ${value}:`, error instanceof Error ? error.message : 'Unknown error');
    return callbackResponse(request, value, 'error', 'connection_failed');
  }
}
