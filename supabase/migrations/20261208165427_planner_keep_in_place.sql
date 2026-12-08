-- Planner: a "keep in place" pin on one block occurrence, so auto-resolve never moves it.
-- Additive. The constant default makes ADD COLUMN a catalog-only change and every existing exception is unpinned.
-- The shape check gains "OR keep_in_place", so a row that only pins (not skipped, not moved, no overrides) is valid;
-- every row valid under the old check stays valid. ADD CONSTRAINT re-validates existing rows.
-- Grants on planner_block_exceptions are table-level and RLS is row-level (owner-only), so the new column needs no
-- grant or policy change.

ALTER TABLE public.planner_block_exceptions
  ADD COLUMN keep_in_place BOOLEAN NOT NULL DEFAULT FALSE,
  DROP CONSTRAINT planner_block_exceptions_override,
  ADD CONSTRAINT planner_block_exceptions_override CHECK (
    is_skipped OR moved_date IS NOT NULL OR start_time IS NOT NULL OR duration_minutes IS NOT NULL OR keep_in_place
  );

COMMENT ON COLUMN public.planner_block_exceptions.keep_in_place IS
'When true, Planner auto-resolve never moves this occurrence (set by Undo of an auto-move or a manual placement into a clash).';

NOTIFY pgrst, 'reload schema';
