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
    <div className="mx-auto max-w-2xl px-4 py-8">
      <div className="mb-8">
        <h1 className="text-3xl font-semibold text-[var(--foreground)]">
          New habit
        </h1>
        <p className="mt-1 text-[var(--muted-foreground)]">
          Set up a new habit to track your progress.
        </p>
      </div>

      <HabitForm categories={categories || []} />
    </div>
  );
}
