import { getCurrentProfile, getCurrentUserClaims } from '@/lib/auth/current';
import { dateKeyFromDate } from '@/lib/calendar-date';
import { redirect } from 'next/navigation';
import { getCategories } from '@/actions/categories';
import { HabitForm } from '@/components/habits';

export default async function NewHabitPage() {
  const { data: claims } = await getCurrentUserClaims();

  if (!claims?.claims.sub) {
    redirect('/login');
  }

  const [{ data: categories }, { data: profile }] = await Promise.all([getCategories(), getCurrentProfile()]);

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

      <HabitForm categories={categories || []} today={dateKeyFromDate(new Date(), profile?.timezone ?? 'UTC')} />
    </div>
  );
}
