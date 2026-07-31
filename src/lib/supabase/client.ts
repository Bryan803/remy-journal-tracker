import { createBrowserClient } from '@supabase/ssr'
import type { Database } from '@/types/database'

/**
 * Creates a Supabase client for client-side use (browser).
 * Automatically manages sessions via browser cookies.
 * 
 * This is a singleton - same instance returned on subsequent calls.
 * Use in Client Components, event handlers, and browser-side logic.
 */
export function createClient() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
}
