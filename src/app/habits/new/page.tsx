import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getCategories } from '@/actions/categories';
import { HabitForm } from '@/components/habits';

export default async function NewHabitPage() {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();

  if (!claims?.claims.sub) {
    redirect('/login');
  }

  const { data: categories } = await getCategories();

  return (
    <div className="cozy-form max-w-2xl mx-auto px-4 py-8">
      <div className="mb-8">
        <h1 className="text-3xl font-semibold text-[var(--foreground)]">
          Create New Habit
        </h1>
        <p className="mt-1 text-[var(--muted-foreground)]">
          Set up a new habit to track your progress
        </p>
      </div>

      <div className="rounded-3xl border border-[var(--border)] bg-[var(--card)] p-6 shadow-[0_16px_42px_rgb(48_61_52_/_0.08)]">
        <HabitForm categories={categories || []} />
      </div>
    </div>
  );
}
