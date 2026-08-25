-- Trigger helpers are internal implementation details and must not be callable
-- through PostgREST or directly by application roles.

REVOKE EXECUTE ON FUNCTION public.record_day_task_assignment()
  FROM PUBLIC, anon, authenticated;
