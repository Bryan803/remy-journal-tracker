-- Defaults preserve timed/repeating blocks and writes from older clients.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.planner_blocks
  ADD COLUMN is_all_day BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN is_one_off BOOLEAN NOT NULL DEFAULT FALSE,
  ADD CONSTRAINT planner_blocks_all_day_shape CHECK (
    NOT is_all_day OR (start_time = TIME '00:00' AND duration_minutes = 1440)
  ) NOT VALID,
  ADD CONSTRAINT planner_blocks_one_off_source CHECK (
    NOT is_one_off OR source_type = 'habit'
  ) NOT VALID;

COMMIT;

-- Validate separately so the scan does not hold the column-addition lock.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.planner_blocks
  VALIDATE CONSTRAINT planner_blocks_all_day_shape,
  VALIDATE CONSTRAINT planner_blocks_one_off_source;

COMMIT;
