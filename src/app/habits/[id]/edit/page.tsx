import { getCurrentProfile, getCurrentUserClaims } from '@/lib/auth/current';
import { dateKeyFromDate } from '@/lib/calendar-date';
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { getHabitById } from '@/actions/habits';
import { getCategories } from '@/actions/categories';
import { HabitForm, ArchiveHabitButton } from '@/components/habits';
import { buttonClass } from '@/components/ui';
import type { Habit } from '@/types/database';
import { isPrivacyUnlocked } from '@/lib/privacy';

interface EditHabitPageProps {
  params: Promise<{ id: string }>;
}

export default async function EditHabitPage({ params }: EditHabitPageProps) {
  const { id } = await params;
  const { data: claims } = await getCurrentUserClaims();

  if (!claims?.claims.sub) redirect('/login');

  const [{ data: habit, error }, { data: categories }, { data: profile }] = await Promise.all([
    getHabitById(id),
    getCategories(),
    getCurrentProfile(),
  ]);

  const habitData = habit as Habit | null;

  if (error || !habitData) notFound();
  if (habitData.is_private && !(await isPrivacyUnlocked())) redirect('/private');

  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <Link href={`/habits/${id}`} className={buttonClass('ghost', 'sm')}>
        <span aria-hidden="true">←</span> Back to habit
      </Link>
      <div className="mb-8 mt-4">
        <h1 className="text-3xl font-semibold text-[var(--foreground)]">
          Edit habit
        </h1>
        <p className="mt-1 text-[var(--muted-foreground)]">
          Update the details and schedule for {habitData.name}.
        </p>
      </div>
      <HabitForm
        habit={habitData}
        categories={categories || []}
        today={dateKeyFromDate(new Date(), profile?.timezone ?? 'UTC')}
        archiveAction={<ArchiveHabitButton habitId={habitData.id} habitName={habitData.name} archived={!habitData.is_active} />}
      />
    </div>
  );
}
