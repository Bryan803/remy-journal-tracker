'use server';

import { createClient } from '@/lib/supabase/server';
import { DEFAULT_CATEGORIES } from '@/lib/categories';

interface CreateCategoryParams {
  name: string;
  color: string;
}

export async function createCategory(params: CreateCategoryParams) {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { data: null, error: new Error('Unauthorized') };
  }

  const { data, error } = await (supabase as any)
    .from('categories')
    .insert({
      user_id: user.id,
      name: params.name,
      color: params.color,
    })
    .select()
    .single();

  return { data, error };
}

export async function updateCategory(
  id: string,
  params: Partial<CreateCategoryParams>
) {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { data: null, error: new Error('Unauthorized') };
  }

  const { data, error } = await (supabase as any)
    .from('categories')
    .update({
      name: params.name,
      color: params.color,
    })
    .eq('id', id)
    .eq('user_id', user.id)
    .select()
    .single();

  return { data, error };
}

export async function deleteCategory(id: string) {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { error: new Error('Unauthorized') };
  }

  await (supabase as any)
    .from('habits')
    .update({ category_id: null })
    .eq('category_id', id);

  const { error } = await supabase
    .from('categories')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id);

  return { error };
}

export async function getCategories() {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { data: null, error: new Error('Unauthorized') };
  }

  const { data, error } = await supabase
    .from('categories')
    .select('*')
    .eq('user_id', user.id)
    .order('name');

  return { data, error };
}

export async function getCategoryById(id: string) {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { data: null, error: new Error('Unauthorized') };
  }

  const { data, error } = await supabase
    .from('categories')
    .select('*')
    .eq('id', id)
    .eq('user_id', user.id)
    .single();

  return { data, error };
}

export async function getCategoryWithHabits(id: string) {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { data: null, error: new Error('Unauthorized') };
  }

  const { data, error } = await supabase
    .from('categories')
    .select(
      `
      *,
      habits (*)
    `
    )
    .eq('id', id)
    .eq('user_id', user.id)
    .single();

  return { data, error };
}

export async function createDefaultCategories() {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { error: new Error('Unauthorized') };
  }

  const { data: existingCategories } = await supabase
    .from('categories')
    .select('id')
    .eq('user_id', user.id)
    .limit(1);

  if (existingCategories && existingCategories.length > 0) {
    return { error: null };
  }

  const categoriesWithUserId = DEFAULT_CATEGORIES.map((cat) => ({
    ...cat,
    user_id: user.id,
  }));

  const { error } = await (supabase as any)
    .from('categories')
    .insert(categoriesWithUserId);

  return { error };
}
