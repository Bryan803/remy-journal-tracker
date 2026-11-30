import { timeServerStage, timingFetch } from '@/lib/server-timing'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import type { Database } from '@/types/database'
import { cache } from 'react'

/**
 * Creates a Supabase client for server-side use (Server Components, Route Handlers).
 * Manages sessions via Next.js cookies API.
 * 
 * Shares a client only within a React server render pass. Actions and route
 * handlers create their own client; this is not a persistent session cache.
 * Use in Server Components, Server Actions, and Route Handlers only.
 */
export const createClient = cache(async function createClient() {
  const cookieStore = await cookies()

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      ...(process.env.REMY_SERVER_TIMING === '1' ? { global: { fetch: timingFetch } } : {}),
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, options)
            })
          } catch {
            // setAll called from Server Component - mutations ignored
            // This is expected behavior - session refresh happens in middleware
          }
        },
      },
    }
  )
  const getClaims = supabase.auth.getClaims.bind(supabase.auth)
  supabase.auth.getClaims = cache((...args: Parameters<typeof getClaims>) =>
    process.env.REMY_SERVER_TIMING === '1'
      ? timeServerStage('auth:getClaims', () => getClaims(...args))
      : getClaims(...args))
  return supabase
})
