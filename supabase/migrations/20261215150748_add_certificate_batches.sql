-- Certificates module (CRM): batches, locked certificate numbers, pass rule.
--
-- Builds on the existing cert_* schema (cert_courses, cert_intakes = batches,
-- cert_students, cert_enrollments, cert_enrollment_grades, cert_issues ...).
-- Everything here is additive; no existing student or enrollment row is changed.
--
-- Rules enforced in the database:
--   * A student joining a batch gets a certificate number at once, rendered
--     from the course's number_pattern, e.g. {COURSE}-{BATCH}-{ID}-{SEQ:2}
--     -> DCG-40-S1234567A-01. SEQ counts up per batch.
--   * Once set, the number never changes and the enrollment cannot move batch.
--   * A certificate can only be issued to an enrollment whose result is 'pass',
--     and it must carry the enrollment's locked number.

-- ---------------------------------------------------------------------------
-- 1. FIN (work permit) as an ID type. The number is kept in the nric column,
--    which shares its format and its unique index.
-- ---------------------------------------------------------------------------
ALTER TABLE public.cert_students DROP CONSTRAINT IF EXISTS cert_students_print_id_type_check;
ALTER TABLE public.cert_students ADD CONSTRAINT cert_students_print_id_type_check
  CHECK (print_id_type = ANY (ARRAY['nric', 'fin', 'passport', 'none']));

-- ---------------------------------------------------------------------------
-- 2. Locked certificate number on each enrollment.
-- ---------------------------------------------------------------------------
ALTER TABLE public.cert_enrollments
  ADD COLUMN IF NOT EXISTS certificate_no text,
  ADD COLUMN IF NOT EXISTS certificate_seq integer,
  ADD COLUMN IF NOT EXISTS certificate_no_locked_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS cert_enrollments_certificate_no_key
  ON public.cert_enrollments (upper(btrim(certificate_no)))
  WHERE certificate_no IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS cert_enrollments_intake_seq_key
  ON public.cert_enrollments (intake_id, certificate_seq)
  WHERE certificate_seq IS NOT NULL;

-- New courses use the CRM format; existing courses still on the old untouched
-- default move to it. Custom patterns (e.g. CBA) are left alone.
ALTER TABLE public.cert_courses
  ALTER COLUMN number_pattern SET DEFAULT '{COURSE}-{BATCH}-{ID}-{SEQ:2}';
UPDATE public.cert_courses
   SET number_pattern = '{COURSE}-{BATCH}-{ID}-{SEQ:2}'
 WHERE number_pattern = '{COURSE}/{YEAR}/{INTAKE}/{SEQ:4}';

-- The ID printed on the certificate and used in the number.
CREATE OR REPLACE FUNCTION public.cert_student_printed_id(p_student public.cert_students)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT nullif(upper(regexp_replace(
    CASE p_student.print_id_type
      WHEN 'passport' THEN coalesce(p_student.passport_no, '')
      WHEN 'nric' THEN coalesce(p_student.nric, '')
      WHEN 'fin' THEN coalesce(p_student.nric, '')
      ELSE coalesce(p_student.passport_no, p_student.nric, '')
    END, '\s+', '', 'g')), '');
$$;

-- Renders {COURSE} {BATCH} {INTAKE} {ID} {YEAR} {SEQ} {SEQ:n}.
CREATE OR REPLACE FUNCTION public.cert_render_number(
  p_pattern text, p_course text, p_batch text, p_id text, p_year integer, p_seq integer
)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v text := p_pattern;
  v_width integer;
BEGIN
  v := replace(v, '{COURSE}', upper(btrim(p_course)));
  v := replace(v, '{BATCH}', upper(btrim(p_batch)));
  v := replace(v, '{INTAKE}', upper(btrim(p_batch)));
  v := replace(v, '{ID}', coalesce(p_id, ''));
  v := replace(v, '{YEAR}', p_year::text);
  WHILE v ~ '\{SEQ:\d+\}' LOOP
    v_width := substring(v FROM '\{SEQ:(\d+)\}')::integer;
    v := regexp_replace(v, '\{SEQ:\d+\}', lpad(p_seq::text, v_width, '0'));
  END LOOP;
  v := replace(v, '{SEQ}', p_seq::text);
  RETURN v;
END;
$$;

-- Assigns the next number in the batch. Caller must hold the intake row lock.
CREATE OR REPLACE FUNCTION public.cert_assign_enrollment_number(p_enrollment public.cert_enrollments)
RETURNS public.cert_enrollments
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
DECLARE
  v_course public.cert_courses;
  v_intake public.cert_intakes;
  v_student public.cert_students;
  v_id text;
  v_seq integer;
BEGIN
  SELECT * INTO v_intake FROM public.cert_intakes WHERE id = p_enrollment.intake_id FOR UPDATE;
  SELECT * INTO v_course FROM public.cert_courses WHERE id = v_intake.course_id;
  SELECT * INTO v_student FROM public.cert_students WHERE id = p_enrollment.student_id;

  v_id := public.cert_student_printed_id(v_student);
  IF v_id IS NULL AND v_course.number_pattern LIKE '%{ID}%' THEN
    RAISE EXCEPTION 'Add a passport, NRIC or FIN number for % before adding them to a batch',
      v_student.full_name USING ERRCODE = 'check_violation';
  END IF;

  SELECT coalesce(max(certificate_seq), 0) + 1 INTO v_seq
    FROM public.cert_enrollments WHERE intake_id = p_enrollment.intake_id;

  p_enrollment.certificate_seq := v_seq;
  p_enrollment.certificate_no := public.cert_render_number(
    v_course.number_pattern, v_course.code, v_intake.code, v_id,
    extract(year FROM coalesce(v_intake.start_date, current_date))::integer, v_seq);
  p_enrollment.certificate_no_locked_at := now();
  RETURN p_enrollment;
END;
$$;

-- SECURITY DEFINER so any user allowed to add a student can lock the batch
-- row and read the course pattern, whatever their batch permissions.
CREATE OR REPLACE FUNCTION public.cert_enrollments_reserve_number()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Numbers are always generated here; a client-supplied value is ignored.
    NEW.certificate_no := NULL;
    NEW.certificate_seq := NULL;
    RETURN public.cert_assign_enrollment_number(NEW);
  END IF;

  IF OLD.certificate_no IS NOT NULL THEN
    IF NEW.certificate_no IS DISTINCT FROM OLD.certificate_no
       OR NEW.certificate_seq IS DISTINCT FROM OLD.certificate_seq
       OR NEW.certificate_no_locked_at IS DISTINCT FROM OLD.certificate_no_locked_at THEN
      RAISE EXCEPTION 'Certificate number % is locked', OLD.certificate_no
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.intake_id IS DISTINCT FROM OLD.intake_id THEN
      RAISE EXCEPTION 'A student with a locked certificate number cannot move to another batch'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Only reachable through the trigger.
REVOKE EXECUTE ON FUNCTION public.cert_assign_enrollment_number(public.cert_enrollments)
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS cert_enrollments_reserve_number ON public.cert_enrollments;
CREATE TRIGGER cert_enrollments_reserve_number
  BEFORE INSERT OR UPDATE ON public.cert_enrollments
  FOR EACH ROW EXECUTE FUNCTION public.cert_enrollments_reserve_number();

-- ---------------------------------------------------------------------------
-- 3. Pass rule.
--    Graded course: every active subject has a grade and all are pass grades.
--    Ungraded course: the enrollment is marked completed.
--    Returns pass | fail | pending | withdrawn.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cert_enrollment_result(p_enrollment_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path TO 'public'
AS $$
DECLARE
  v_status text;
  v_course public.cert_courses;
  v_college uuid;
  v_pass text[];
  v_subjects integer;
  v_graded integer;
  v_failed integer;
BEGIN
  SELECT e.status, s.college_id INTO v_status, v_college
    FROM cert_enrollments e JOIN cert_students s ON s.id = e.student_id
   WHERE e.id = p_enrollment_id;
  IF v_status IS NULL THEN RETURN NULL; END IF;
  IF v_status = 'withdrawn' THEN RETURN 'withdrawn'; END IF;

  SELECT c.* INTO v_course
    FROM cert_enrollments e
    JOIN cert_intakes k ON k.id = e.intake_id
    JOIN cert_courses c ON c.id = k.course_id
   WHERE e.id = p_enrollment_id;

  IF NOT v_course.is_graded THEN
    RETURN CASE WHEN v_status = 'completed' THEN 'pass' ELSE 'pending' END;
  END IF;

  SELECT gs.pass_grades INTO v_pass FROM cert_grade_scales gs
   WHERE gs.id = v_course.grade_scale_id;
  IF v_pass IS NULL THEN
    SELECT gs.pass_grades INTO v_pass FROM cert_grade_scales gs
     WHERE gs.is_default AND (gs.college_id = v_college OR gs.college_id IS NULL)
     ORDER BY (gs.college_id IS NULL) LIMIT 1;
  END IF;

  SELECT count(*) INTO v_subjects FROM cert_subjects
   WHERE course_id = v_course.id AND is_active;
  SELECT count(*), count(*) FILTER (WHERE NOT (upper(g.grade) = ANY (
           SELECT upper(x) FROM unnest(coalesce(v_pass, ARRAY[]::text[])) x)))
    INTO v_graded, v_failed
    FROM cert_enrollment_grades g
    JOIN cert_subjects sub ON sub.id = g.subject_id AND sub.is_active
   WHERE g.enrollment_id = p_enrollment_id;

  IF v_failed > 0 THEN RETURN 'fail'; END IF;
  IF v_subjects = 0 OR v_graded < v_subjects THEN RETURN 'pending'; END IF;
  RETURN 'pass';
END;
$$;

CREATE OR REPLACE FUNCTION public.cert_issues_require_pass()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
DECLARE
  v_locked text;
BEGIN
  IF NEW.enrollment_id IS NULL THEN RETURN NEW; END IF;
  IF coalesce(cert_enrollment_result(NEW.enrollment_id), '') <> 'pass' THEN
    RAISE EXCEPTION 'Only students who passed can be issued a certificate'
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT certificate_no INTO v_locked FROM cert_enrollments WHERE id = NEW.enrollment_id;
  IF v_locked IS NOT NULL AND upper(btrim(v_locked)) <> upper(btrim(NEW.certificate_no)) THEN
    RAISE EXCEPTION 'Certificate number must be the locked number %', v_locked
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS cert_issues_require_pass ON public.cert_issues;
CREATE TRIGGER cert_issues_require_pass
  BEFORE INSERT ON public.cert_issues
  FOR EACH ROW EXECUTE FUNCTION public.cert_issues_require_pass();

CREATE UNIQUE INDEX IF NOT EXISTS cert_issues_enrollment_key
  ON public.cert_issues (enrollment_id) WHERE enrollment_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. Batch roster view (RLS of the underlying tables applies).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.cert_batch_roster
WITH (security_invoker = true) AS
SELECT
  e.id AS enrollment_id,
  e.intake_id,
  e.student_id,
  e.status AS enrollment_status,
  e.certificate_no AS locked_certificate_no,
  e.certificate_seq,
  e.created_at AS enrolled_at,
  s.college_id,
  s.full_name,
  s.name_on_certificate,
  s.print_id_type,
  public.cert_student_printed_id(s) AS printed_id,
  k.course_id,
  ( SELECT count(*) FROM public.cert_subjects sub
     WHERE sub.course_id = k.course_id AND sub.is_active ) AS subject_count,
  ( SELECT count(*) FROM public.cert_enrollment_grades g
      JOIN public.cert_subjects sub ON sub.id = g.subject_id AND sub.is_active
     WHERE g.enrollment_id = e.id ) AS graded_count,
  public.cert_enrollment_result(e.id) AS result,
  iss.id AS issue_id,
  iss.certificate_no AS issued_certificate_no,
  iss.status AS issue_status,
  iss.issued_at
FROM public.cert_enrollments e
JOIN public.cert_students s ON s.id = e.student_id
JOIN public.cert_intakes k ON k.id = e.intake_id
LEFT JOIN public.cert_issues iss ON iss.enrollment_id = e.id;

GRANT SELECT ON public.cert_batch_roster TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Academic manager role: creates batches, adds students, enters grades,
--    generates certificates. Admins also get batches.manage.
-- ---------------------------------------------------------------------------
INSERT INTO public.cert_roles (key, name, description, permissions, is_system, sort_order)
VALUES (
  'cert_academic_manager',
  'Academic manager',
  'Creates batches, adds students, enters grades and generates certificates.',
  ARRAY['students.read', 'students.write', 'courses.read', 'batches.manage',
        'grades.read', 'grades.write', 'templates.read', 'issue.read', 'issue.create'],
  true,
  15
)
ON CONFLICT (key) DO NOTHING;

UPDATE public.cert_roles
   SET permissions = array_append(permissions, 'batches.manage')
 WHERE key = 'cert_admin' AND NOT ('batches.manage' = ANY (permissions));

DROP POLICY IF EXISTS cert_intakes_insert ON public.cert_intakes;
CREATE POLICY cert_intakes_insert ON public.cert_intakes FOR INSERT
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.cert_courses c
     WHERE c.id = cert_intakes.course_id
       AND (public.cert_can('courses.manage', c.college_id)
            OR public.cert_can('batches.manage', c.college_id))));

DROP POLICY IF EXISTS cert_intakes_update ON public.cert_intakes;
CREATE POLICY cert_intakes_update ON public.cert_intakes FOR UPDATE
  USING (EXISTS (
    SELECT 1 FROM public.cert_courses c
     WHERE c.id = cert_intakes.course_id
       AND (public.cert_can('courses.manage', c.college_id)
            OR public.cert_can('batches.manage', c.college_id))))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.cert_courses c
     WHERE c.id = cert_intakes.course_id
       AND (public.cert_can('courses.manage', c.college_id)
            OR public.cert_can('batches.manage', c.college_id))));

-- ---------------------------------------------------------------------------
-- 6. Record an issued certificate in one transaction: the issue, its first
--    version (snapshot) and its files. Runs with the caller's rights, so the
--    existing RLS policies and the pass trigger above apply.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cert_record_issue(
  p_issue jsonb, p_snapshot jsonb, p_template_ids jsonb, p_files jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'public'
AS $$
DECLARE
  v_issue_id uuid := (p_issue->>'id')::uuid;
  v_version_id uuid;
  f jsonb;
BEGIN
  INSERT INTO cert_issues (
    id, college_id, student_id, course_id, intake_id, enrollment_id,
    certificate_no, verification_code, status, current_version, issued_at, issued_by)
  VALUES (
    v_issue_id,
    (p_issue->>'college_id')::uuid,
    (p_issue->>'student_id')::uuid,
    (p_issue->>'course_id')::uuid,
    (p_issue->>'intake_id')::uuid,
    (p_issue->>'enrollment_id')::uuid,
    p_issue->>'certificate_no',
    p_issue->>'verification_code',
    'issued', 1,
    (p_issue->>'issued_at')::timestamptz,
    auth.uid());

  INSERT INTO cert_issue_versions (issue_id, version, snapshot, template_ids, created_by)
  VALUES (v_issue_id, 1, p_snapshot, coalesce(p_template_ids, '{}'::jsonb), auth.uid())
  RETURNING id INTO v_version_id;

  FOR f IN SELECT * FROM jsonb_array_elements(coalesce(p_files, '[]'::jsonb)) LOOP
    INSERT INTO cert_issue_files (version_id, kind, format, storage_path, file_name, byte_size, sha256, created_by)
    VALUES (v_version_id, f->>'kind', f->>'format', f->>'storage_path', f->>'file_name',
            (f->>'byte_size')::integer, f->>'sha256', auth.uid());
  END LOOP;

  INSERT INTO cert_audit_log (actor_id, college_id, action, entity, entity_id, detail)
  VALUES (auth.uid(), (p_issue->>'college_id')::uuid, 'issue.created', 'cert_issue', v_issue_id,
          jsonb_build_object('certificate_no', p_issue->>'certificate_no', 'source', 'crm'));

  RETURN v_issue_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.cert_record_issue(jsonb, jsonb, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cert_record_issue(jsonb, jsonb, jsonb, jsonb) TO authenticated;

-- Existing enrollments are deliberately not backfilled: they keep no number
-- until someone decides to lock numbers for them.
