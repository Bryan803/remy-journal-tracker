-- Evaluate auth.uid() once per query instead of once per scanned row.

drop policy if exists "Users can view their own profile" on public.profiles;
drop policy if exists "Users can update their own profile" on public.profiles;
drop policy if exists "Users can insert their own profile" on public.profiles;
create policy "Users can view their own profile" on public.profiles for select using ((select auth.uid()) = id);
create policy "Users can update their own profile" on public.profiles for update using ((select auth.uid()) = id);
create policy "Users can insert their own profile" on public.profiles for insert with check ((select auth.uid()) = id);

drop policy if exists "Users can view their own categories" on public.categories;
drop policy if exists "Users can create their own categories" on public.categories;
drop policy if exists "Users can update their own categories" on public.categories;
drop policy if exists "Users can delete their own categories" on public.categories;
create policy "Users can view their own categories" on public.categories for select using ((select auth.uid()) = user_id);
create policy "Users can create their own categories" on public.categories for insert with check ((select auth.uid()) = user_id);
create policy "Users can update their own categories" on public.categories for update using ((select auth.uid()) = user_id);
create policy "Users can delete their own categories" on public.categories for delete using ((select auth.uid()) = user_id);

drop policy if exists "Users can view their own habits" on public.habits;
drop policy if exists "Users can create their own habits" on public.habits;
drop policy if exists "Users can update their own habits" on public.habits;
drop policy if exists "Users can delete their own habits" on public.habits;
create policy "Users can view their own habits" on public.habits for select using ((select auth.uid()) = user_id);
create policy "Users can create their own habits" on public.habits for insert with check ((select auth.uid()) = user_id);
create policy "Users can update their own habits" on public.habits for update using ((select auth.uid()) = user_id);
create policy "Users can delete their own habits" on public.habits for delete using ((select auth.uid()) = user_id);

drop policy if exists "Users can view completions for their own habits" on public.habit_completions;
drop policy if exists "Users can create completions for their own habits" on public.habit_completions;
drop policy if exists "Users can update completions for their own habits" on public.habit_completions;
drop policy if exists "Users can delete completions for their own habits" on public.habit_completions;
create policy "Users can view completions for their own habits" on public.habit_completions for select using (exists (select 1 from public.habits where habits.id = habit_completions.habit_id and habits.user_id = (select auth.uid())));
create policy "Users can create completions for their own habits" on public.habit_completions for insert with check (exists (select 1 from public.habits where habits.id = habit_completions.habit_id and habits.user_id = (select auth.uid())));
create policy "Users can update completions for their own habits" on public.habit_completions for update using (exists (select 1 from public.habits where habits.id = habit_completions.habit_id and habits.user_id = (select auth.uid())));
create policy "Users can delete completions for their own habits" on public.habit_completions for delete using (exists (select 1 from public.habits where habits.id = habit_completions.habit_id and habits.user_id = (select auth.uid())));

drop policy if exists "Users can view their own journal entries" on public.journal_entries;
drop policy if exists "Users can create their own journal entries" on public.journal_entries;
drop policy if exists "Users can update their own journal entries" on public.journal_entries;
drop policy if exists "Users can delete their own journal entries" on public.journal_entries;
create policy "Users can view their own journal entries" on public.journal_entries for select using ((select auth.uid()) = user_id);
create policy "Users can create their own journal entries" on public.journal_entries for insert with check ((select auth.uid()) = user_id);
create policy "Users can update their own journal entries" on public.journal_entries for update using ((select auth.uid()) = user_id);
create policy "Users can delete their own journal entries" on public.journal_entries for delete using ((select auth.uid()) = user_id);

drop policy if exists "Users can view attachments for their own journal entries" on public.journal_attachments;
drop policy if exists "Users can create attachments for their own journal entries" on public.journal_attachments;
drop policy if exists "Users can update attachments for their own journal entries" on public.journal_attachments;
drop policy if exists "Users can delete attachments for their own journal entries" on public.journal_attachments;
create policy "Users can view attachments for their own journal entries" on public.journal_attachments for select using (exists (select 1 from public.journal_entries where journal_entries.id = journal_attachments.entry_id and journal_entries.user_id = (select auth.uid())));
create policy "Users can create attachments for their own journal entries" on public.journal_attachments for insert with check (exists (select 1 from public.journal_entries where journal_entries.id = journal_attachments.entry_id and journal_entries.user_id = (select auth.uid())));
create policy "Users can update attachments for their own journal entries" on public.journal_attachments for update using (exists (select 1 from public.journal_entries where journal_entries.id = journal_attachments.entry_id and journal_entries.user_id = (select auth.uid())));
create policy "Users can delete attachments for their own journal entries" on public.journal_attachments for delete using (exists (select 1 from public.journal_entries where journal_entries.id = journal_attachments.entry_id and journal_entries.user_id = (select auth.uid())));
