'use server';
import { cookies } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { PRIVACY_UNLOCK_COOKIE } from '@/lib/privacy';
import { revalidateApp } from '@/lib/revalidate-views';

async function userClient() { const supabase = await createClient(); const { data: { user }, error } = await supabase.auth.getUser(); return { supabase, user, error }; }
type PrivacyRow = { pin_hash: string | null; unlock_duration_minutes: number };
type RpcClient = { rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: boolean | null; error: unknown }> };
async function rememberUnlock(duration: number) { const until = Date.now() + duration * 60_000; (await cookies()).set(PRIVACY_UNLOCK_COOKIE, String(until), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', expires: new Date(until), path: '/' }); }
export async function getPrivacySettings() { const { supabase, user, error } = await userClient(); if (error || !user) return { data: null, error: new Error('Unauthorized') }; const result = await supabase.from('privacy_settings').select('pin_hash, unlock_duration_minutes').eq('user_id', user.id).maybeSingle(); const data = result.data as unknown as PrivacyRow | null; return { data: data ? { hasPin: Boolean(data.pin_hash), duration: data.unlock_duration_minutes } : { hasPin: false, duration: 15 }, error: result.error }; }
export async function setPrivacyPin(pin: string, duration = 15) { const { supabase, user, error } = await userClient(); if (error || !user) return { error: new Error('Unable to update privacy settings') }; const result = await (supabase as unknown as RpcClient).rpc('set_privacy_pin', { p_pin: pin, p_duration: duration }); if (result.error) return { error: new Error('Unable to update privacy settings') }; await rememberUnlock(duration); revalidateApp(); return { error: null }; }
export async function unlockPrivate(pin: string) { const { supabase, user, error } = await userClient(); if (error || !user) return { error: new Error('Unable to unlock private items') }; const verification = await (supabase as unknown as RpcClient).rpc('verify_privacy_pin', { p_pin: pin }); if (verification.error || !verification.data) return { error: new Error('Unable to unlock private items') }; const settings = await getPrivacySettings(); await rememberUnlock(settings.data?.duration ?? 15); revalidateApp(); return { error: null }; }
export async function lockPrivate() { (await cookies()).delete(PRIVACY_UNLOCK_COOKIE); revalidateApp(); }
export async function removePrivacyPin(pin: string) { const { supabase, user, error } = await userClient(); if (error || !user) return { error: new Error('Unable to update privacy settings') }; const result = await (supabase as unknown as RpcClient).rpc('remove_privacy_pin', { p_pin: pin }); if (result.error || !result.data) return { error: new Error('Unable to update privacy settings') }; await lockPrivate(); return { error: null }; }
