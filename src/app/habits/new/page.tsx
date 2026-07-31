import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getCategories } from '@/actions/categories';
import { HabitForm } from '@/components/habits';

export default async function NewHabitPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const { data: categories } = await getCategories();

  return (
    <div className="max-w-2xl mx-auto px-4 py-8">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
          Create New Habit
        </h1>
        <p className="text-gray-500 dark:text-gray-400 mt-1">
          Set up a new habit to track your progress
        </p>
      </div>

      <div className="bg-white dark:bg-gray-800 rounded-xl p-6 shadow-sm border border-gray-200 dark:border-gray-700">
        <HabitForm categories={categories || []} />
      </div>
    </div>
  );
}
