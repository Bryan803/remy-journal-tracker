import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getHabitById } from '@/actions/habits';
import { getCategories } from '@/actions/categories';
import { HabitForm } from '@/components/habits';
import type { Habit } from '@/types/database';
import { isPrivacyUnlocked } from '@/lib/privacy';

interface EditHabitPageProps {
  params: Promise<{ id: string }>;
}

export default async function EditHabitPage({ params }: EditHabitPageProps) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();

  if (!claims?.claims.sub) redirect('/login');

  const [{ data: habit, error }, { data: categories }] = await Promise.all([
    getHabitById(id),
    getCategories(),
  ]);

  const habitData = habit as Habit | null;

  if (error || !habitData) notFound();
  if (habitData.is_private && !(await isPrivacyUnlocked())) redirect('/private');

  return (
    <div className="cozy-form max-w-2xl mx-auto px-4 py-8">
      <Link
        href={`/habits/${id}`}
        className="inline-flex min-h-11 items-center text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
      >
        ← Back to habit
      </Link>
      <div className="mt-4 mb-8">
        <h1 className="text-3xl font-semibold text-[var(--foreground)]">
          Edit Habit
        </h1>
        <p className="mt-1 text-[var(--muted-foreground)]">
          Update the details and schedule for {habitData.name}
        </p>
      </div>
      <div className="rounded-3xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-[0_16px_42px_rgb(48_61_52_/_0.08)] sm:p-6">
        <HabitForm habit={habitData} categories={categories || []} />
      </div>
    </div>
  );
}
