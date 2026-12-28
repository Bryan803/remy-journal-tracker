import { createClient } from '@/lib/supabase/server';
import { loadCalendarRangeForUser } from '@/lib/calendar-loader';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const headers = { 'Cache-Control': 'private, no-store' };
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getClaims();
    const userId = data?.claims.sub;
    if (!userId) return Response.json({ error: 'Unauthorized' }, { status: 401, headers });
    const params = new URL(request.url).searchParams;
    const range = await loadCalendarRangeForUser({ supabase, userId, startDateKey: params.get('start') ?? '', endDateKey: params.get('end') ?? '' });
    return Response.json(range, { headers });
  } catch {
    return Response.json({ error: 'Could not load calendar.' }, { status: 500, headers });
  }
}
