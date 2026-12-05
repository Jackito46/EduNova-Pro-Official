-- Fix: Scope the staff_assignments teacher schedule overlap trigger to the same academic_year_id.
-- Previously, a legacy trigger checked overlaps across ALL rows in public.staff_assignments
-- regardless of academic_year_id, blocking reconduction of courses into a new academic year (P0001).

DO $recond_fix$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT t.tgname
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE n.nspname = 'public'
      AND c.relname = 'staff_assignments'
      AND NOT t.tgisinternal
      AND (
        t.tgname = 'trg_check_staff_assignment_overlap_by_year'
        OR pg_get_functiondef(p.oid) ILIKE '%déjà un cours prévu%'
        OR pg_get_functiondef(p.oid) ILIKE '%Cet enseignant%'
        OR (
          pg_get_functiondef(p.oid) ILIKE '%staff_id%'
          AND (
            pg_get_functiondef(p.oid) ILIKE '%créneau%'
            OR pg_get_functiondef(p.oid) ILIKE '%overlap%'
            OR pg_get_functiondef(p.oid) ILIKE '%chevauche%'
          )
        )
      )
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.staff_assignments', r.tgname);
  END LOOP;

  EXECUTE $ddl$
    CREATE OR REPLACE FUNCTION public.check_staff_assignment_overlap_by_year()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    AS $fn$
    BEGIN
      IF NEW.staff_id IS NOT NULL
         AND NEW.day_of_week IS NOT NULL
         AND NEW.start_time IS NOT NULL
         AND NEW.end_time IS NOT NULL
         AND EXISTS (
           SELECT 1
           FROM public.staff_assignments sa
           WHERE sa.staff_id = NEW.staff_id
             AND LOWER(TRIM(COALESCE(sa.day_of_week, ''))) = LOWER(TRIM(COALESCE(NEW.day_of_week, '')))
             AND sa.id IS DISTINCT FROM NEW.id
             AND sa.academic_year_id IS NOT DISTINCT FROM NEW.academic_year_id
             AND sa.start_time IS NOT NULL
             AND sa.end_time IS NOT NULL
             AND (NEW.start_time < sa.end_time AND sa.start_time < NEW.end_time)
         ) THEN
        RAISE EXCEPTION 'Cet enseignant a déjà un cours prévu sur ce créneau horaire.' USING ERRCODE = 'P0001';
      END IF;
      RETURN NEW;
    END;
    $fn$;
  $ddl$;

  EXECUTE $ddl$
    CREATE TRIGGER trg_check_staff_assignment_overlap_by_year
    BEFORE INSERT OR UPDATE ON public.staff_assignments
    FOR EACH ROW
    EXECUTE FUNCTION public.check_staff_assignment_overlap_by_year();
  $ddl$;
END
$recond_fix$;
