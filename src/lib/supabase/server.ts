import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import type { Database } from '@/types/database'

/**
 * Creates a Supabase client for server-side use (Server Components, Route Handlers).
 * Manages sessions via Next.js cookies API.
 * 
 * This creates a NEW client instance per call.
 * Use in Server Components, Server Actions, and Route Handlers only.
 */
export async function createClient() {
  const cookieStore = await cookies()

  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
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
}
