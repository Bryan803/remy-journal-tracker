import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getHabitById } from '@/actions/habits';
import { getCategories } from '@/actions/categories';
import { HabitForm } from '@/components/habits';
import type { Habit } from '@/types/database';

interface EditHabitPageProps {
  params: Promise<{ id: string }>;
}

export default async function EditHabitPage({ params }: EditHabitPageProps) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect('/login');

  const [{ data: habit, error }, { data: categories }] = await Promise.all([
    getHabitById(id),
    getCategories(),
  ]);

  const habitData = habit as Habit | null;

  if (error || !habitData) notFound();

  return (
    <div className="max-w-2xl mx-auto px-4 py-8">
      <Link
        href={`/habits/${id}`}
        className="inline-flex min-h-11 items-center text-sm text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white"
      >
        ← Back to habit
      </Link>
      <div className="mt-4 mb-8">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
          Edit Habit
        </h1>
        <p className="text-gray-500 dark:text-gray-400 mt-1">
          Update the details and schedule for {habitData.name}
        </p>
      </div>
      <div className="bg-white dark:bg-gray-800 rounded-xl p-4 sm:p-6 shadow-sm border border-gray-200 dark:border-gray-700">
        <HabitForm habit={habitData} categories={categories || []} />
      </div>
    </div>
  );
}
