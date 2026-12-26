'use server';
import { cookies } from 'next/headers';
import { actionError } from '@/lib/action-error';
import { getCurrentUserClaims } from '@/lib/auth/current';
import { getUserClient } from '@/lib/auth/server-client';
import { privacyUnlockCookie } from '@/lib/privacy';
import { revalidateApp } from '@/lib/revalidate-views';

type PrivacyRow = { pin_hash: string | null; unlock_duration_minutes: number };
type RpcClient = { rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: boolean | null; error: unknown }> };
async function rememberUnlock(userId: string, duration: number) { const until = Date.now() + duration * 60_000; (await cookies()).set(privacyUnlockCookie(userId), String(until), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', expires: new Date(until), path: '/' }); }
async function getPrivacySettings() { const { supabase, user } = await getUserClient(); if (!user) return { data: null, error: new Error('Unauthorized') }; const result = await supabase.from('privacy_settings').select('pin_hash, unlock_duration_minutes').eq('user_id', user.id).maybeSingle(); const data = result.data as unknown as PrivacyRow | null; return { data: data ? { hasPin: Boolean(data.pin_hash), duration: data.unlock_duration_minutes } : { hasPin: false, duration: 15 }, error: result.error }; }
export async function setPrivacyPin(pin: string, duration = 15) { const { supabase, user } = await getUserClient(); if (!user) return { error: actionError('Unable to update privacy settings') }; const result = await (supabase as unknown as RpcClient).rpc('set_privacy_pin', { p_pin: pin, p_duration: duration }); if (result.error) return { error: actionError('Unable to update privacy settings') }; await rememberUnlock(user.id, duration); revalidateApp(); return { error: null }; }
export async function unlockPrivate(pin: string) { const { supabase, user } = await getUserClient(); if (!user) return { error: actionError('Unable to unlock private items') }; const verification = await (supabase as unknown as RpcClient).rpc('verify_privacy_pin', { p_pin: pin }); if (verification.error || !verification.data) return { error: actionError('Unable to unlock private items') }; const settings = await getPrivacySettings(); await rememberUnlock(user.id, settings.data?.duration ?? 15); revalidateApp(); return { error: null }; }
export async function lockPrivate() { const userId = (await getCurrentUserClaims()).data?.claims.sub; if (userId) (await cookies()).delete(privacyUnlockCookie(userId)); revalidateApp(); }
export async function removePrivacyPin(pin: string) { const { supabase, user } = await getUserClient(); if (!user) return { error: actionError('Unable to update privacy settings') }; const result = await (supabase as unknown as RpcClient).rpc('remove_privacy_pin', { p_pin: pin }); if (result.error || !result.data) return { error: actionError('Unable to update privacy settings') }; await lockPrivate(); return { error: null }; }
