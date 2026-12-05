BEGIN;

-- A reviewed version mismatch is final for that version. A serialization
-- SQLSTATE makes hosted requests retry the same rejected operation.
DO $migration$
DECLARE
  definition text := pg_get_functiondef('public.mutate_platform_user(text,uuid,bigint,jsonb)'::regprocedure);
  stale_error constant text := 'RAISE EXCEPTION ''PUM_STALE'' USING ERRCODE=''40001'';';
  conflict_error constant text := 'RAISE EXCEPTION ''PUM_STALE'' USING ERRCODE=''PT409'';';
  updated text := replace(definition, stale_error, conflict_error);
BEGIN
  IF length(updated) - length(replace(updated, conflict_error, '')) <> length(conflict_error)
    OR updated = definition THEN
    RAISE EXCEPTION 'Platform user stale-version contract changed';
  END IF;
  EXECUTE updated;
END;
$migration$;

COMMIT;
