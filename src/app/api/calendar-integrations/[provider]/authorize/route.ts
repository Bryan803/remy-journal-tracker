import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import {
  buildProviderAuthorizationUrl,
  calendarProviderConfigured,
  calendarRedirectUri,
  createOAuthState,
  createPkcePair,
  isCalendarProvider,
} from '@/lib/planner/integrations/providers';

export async function GET(request: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider: value } = await params;
  const settingsUrl = new URL('/settings/planner', request.url);
  if (!isCalendarProvider(value)) return NextResponse.redirect(settingsUrl);
  if (!calendarProviderConfigured(value)) {
    settingsUrl.searchParams.set('calendar_error', `${value}_not_configured`);
    return NextResponse.redirect(settingsUrl);
  }
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims.sub) return NextResponse.redirect(new URL('/login', request.url));
  const state = createOAuthState();
  const { verifier, challenge } = createPkcePair();
  const redirectUri = calendarRedirectUri(value, request.nextUrl.origin);
  const response = NextResponse.redirect(buildProviderAuthorizationUrl(value, redirectUri, state, challenge));
  const cookieOptions = {
    httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const,
    maxAge: 10 * 60, path: `/api/calendar-integrations/${value}`,
  };
  response.cookies.set(`remy_calendar_${value}_state`, state, cookieOptions);
  response.cookies.set(`remy_calendar_${value}_verifier`, verifier, cookieOptions);
  return response;
}
