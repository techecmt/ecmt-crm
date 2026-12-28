-- Approval step for certificates, per student.
--
--   draft -> submitted -> approved -> certificate generated
--                 \-> returned (with a reason) -> submitted again
--
-- Uploaders add data and submit; approvers approve or send back, and generate.
-- Enforced here, not only in the app: once a student is submitted their
-- details, grades and batch dates are locked, and a certificate can only be
-- issued to an approved student. Approvers may correct a student's name, which
-- regenerating a certificate needs.

ALTER TABLE public.cert_enrollments
  ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'draft'
    CONSTRAINT cert_enrollments_approval_status_check
    CHECK (approval_status IN ('draft', 'submitted', 'approved', 'returned')),
  ADD COLUMN IF NOT EXISTS submitted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS review_note text;

CREATE INDEX IF NOT EXISTS cert_enrollments_approval_idx
  ON public.cert_enrollments (approval_status) WHERE approval_status IN ('submitted', 'returned');

-- ---------------------------------------------------------------------------
-- Roles
-- ---------------------------------------------------------------------------
INSERT INTO public.cert_roles (key, name, description, permissions, is_system, sort_order) VALUES
  ('cert_uploader', 'Uploader',
   'Creates batches, adds students, enters grades and submits them for approval. Downloads certificates and lists once approved.',
   ARRAY['students.read', 'students.write', 'courses.read', 'batches.manage',
         'grades.read', 'grades.write', 'templates.read', 'issue.read'], true, 11),
  ('cert_approver', 'Approver',
   'Approves students or sends them back, then generates certificates and lists.',
   ARRAY['students.read', 'students.write', 'courses.read', 'grades.read', 'templates.read',
         'issue.read', 'issue.create', 'issue.approve'], true, 12)
ON CONFLICT (key) DO NOTHING;

UPDATE public.cert_roles
   SET permissions = array_append(permissions, 'issue.approve')
 WHERE key = 'cert_admin' AND NOT ('issue.approve' = ANY (permissions));

-- ---------------------------------------------------------------------------
-- Locks. These triggers run as the caller: changes made inside the SECURITY
-- DEFINER function below run as its owner and pass; app users do not.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cert_enrollments_guard_approval()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.approval_status := 'draft';
    NEW.submitted_by := NULL;
    NEW.submitted_at := NULL;
    NEW.reviewed_by := NULL;
    NEW.reviewed_at := NULL;
    NEW.review_note := NULL;
    RETURN NEW;
  END IF;

  IF OLD.approval_status IN ('submitted', 'approved') THEN
    RAISE EXCEPTION 'This student is locked because they were submitted for approval. An approver can send them back'
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;

  IF (NEW.approval_status, NEW.submitted_by, NEW.submitted_at, NEW.reviewed_by, NEW.reviewed_at, NEW.review_note)
     IS DISTINCT FROM
     (OLD.approval_status, OLD.submitted_by, OLD.submitted_at, OLD.reviewed_by, OLD.reviewed_at, OLD.review_note) THEN
    RAISE EXCEPTION 'Use submit, approve or send back to change the approval' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS cert_enrollments_guard_approval ON public.cert_enrollments;
CREATE TRIGGER cert_enrollments_guard_approval
  BEFORE INSERT OR UPDATE OR DELETE ON public.cert_enrollments
  FOR EACH ROW EXECUTE FUNCTION public.cert_enrollments_guard_approval();

CREATE OR REPLACE FUNCTION public.cert_grades_guard_approval()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') AND EXISTS (
    SELECT 1 FROM cert_enrollments e
     WHERE e.approval_status IN ('submitted', 'approved')
       AND ((TG_OP <> 'INSERT' AND e.id = OLD.enrollment_id)
         OR (TG_OP <> 'DELETE' AND e.id = NEW.enrollment_id))
  ) THEN
    RAISE EXCEPTION 'Grades are locked because the student was submitted for approval. An approver can send them back'
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS cert_grades_guard_approval ON public.cert_enrollment_grades;
CREATE TRIGGER cert_grades_guard_approval
  BEFORE INSERT OR UPDATE OR DELETE ON public.cert_enrollment_grades
  FOR EACH ROW EXECUTE FUNCTION public.cert_grades_guard_approval();

CREATE OR REPLACE FUNCTION public.cert_students_guard_approval()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon')
     AND (NEW.full_name, NEW.name_on_certificate, NEW.nric, NEW.passport_no, NEW.print_id_type, NEW.college_id)
         IS DISTINCT FROM
         (OLD.full_name, OLD.name_on_certificate, OLD.nric, OLD.passport_no, OLD.print_id_type, OLD.college_id)
     AND EXISTS (SELECT 1 FROM cert_enrollments e
                  WHERE e.student_id = OLD.id AND e.approval_status IN ('submitted', 'approved'))
     AND NOT cert_can('issue.approve', OLD.college_id) THEN
    RAISE EXCEPTION 'This student is locked because they were submitted for approval. An approver can send them back'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS cert_students_guard_approval ON public.cert_students;
CREATE TRIGGER cert_students_guard_approval
  BEFORE UPDATE ON public.cert_students
  FOR EACH ROW EXECUTE FUNCTION public.cert_students_guard_approval();

CREATE OR REPLACE FUNCTION public.cert_intakes_guard_approval()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon')
     AND (NEW.course_id, NEW.code, NEW.start_date, NEW.end_date)
         IS DISTINCT FROM (OLD.course_id, OLD.code, OLD.start_date, OLD.end_date)
     AND EXISTS (SELECT 1 FROM cert_enrollments e
                  WHERE e.intake_id = OLD.id AND e.approval_status IN ('submitted', 'approved')) THEN
    RAISE EXCEPTION 'Batch details are locked because students in it were submitted for approval'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS cert_intakes_guard_approval ON public.cert_intakes;
CREATE TRIGGER cert_intakes_guard_approval
  BEFORE UPDATE ON public.cert_intakes
  FOR EACH ROW EXECUTE FUNCTION public.cert_intakes_guard_approval();

-- A certificate needs a pass, an approval and the locked number.
CREATE OR REPLACE FUNCTION public.cert_issues_require_pass()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_locked text;
  v_approval text;
BEGIN
  IF NEW.enrollment_id IS NULL THEN RETURN NEW; END IF;
  IF coalesce(cert_enrollment_result(NEW.enrollment_id), '') <> 'pass' THEN
    RAISE EXCEPTION 'Only students who passed can be issued a certificate'
      USING ERRCODE = 'check_violation';
  END IF;
  -- The row lock makes issuing and sending back wait for each other.
  SELECT certificate_no, approval_status INTO v_locked, v_approval
    FROM cert_enrollments WHERE id = NEW.enrollment_id FOR SHARE;
  IF v_approval IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'An approver must approve this student first' USING ERRCODE = 'check_violation';
  END IF;
  IF v_locked IS NOT NULL AND upper(btrim(v_locked)) <> upper(btrim(NEW.certificate_no)) THEN
    RAISE EXCEPTION 'Certificate number must be the locked number %', v_locked
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- Submit, approve or send back. All the students change, or none do.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cert_set_approval(
  p_enrollment_ids uuid[], p_action text, p_note text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_note text := nullif(btrim(left(p_note, 500)), '');
  v_count integer := 0;
  r record;
BEGIN
  IF p_action NOT IN ('submit', 'approve', 'return') THEN
    RAISE EXCEPTION 'Unknown action' USING ERRCODE = 'check_violation';
  END IF;
  IF p_action = 'return' AND v_note IS NULL THEN
    RAISE EXCEPTION 'Say what needs fixing' USING ERRCODE = 'check_violation';
  END IF;

  FOR r IN
    SELECT e.id, e.approval_status, e.certificate_no, s.full_name, s.college_id
      FROM cert_enrollments e JOIN cert_students s ON s.id = e.student_id
     WHERE e.id = ANY (p_enrollment_ids)
     ORDER BY e.id
       FOR UPDATE OF e
  LOOP
    IF NOT cert_can(CASE WHEN p_action = 'submit' THEN 'students.write' ELSE 'issue.approve' END, r.college_id) THEN
      RAISE EXCEPTION 'You do not have permission to % students', CASE p_action WHEN 'return' THEN 'send back' ELSE p_action END
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    -- Checked after the row is locked, so a certificate made meanwhile is seen.
    IF EXISTS (SELECT 1 FROM cert_issues i WHERE i.enrollment_id = r.id) THEN
      RAISE EXCEPTION '% already has a certificate. Regenerate it instead', r.full_name USING ERRCODE = 'check_violation';
    END IF;
    IF p_action <> 'return' AND cert_enrollment_result(r.id) IS DISTINCT FROM 'pass' THEN
      RAISE EXCEPTION '% has not passed', r.full_name USING ERRCODE = 'check_violation';
    END IF;
    IF NOT (CASE p_action
              WHEN 'submit' THEN r.approval_status IN ('draft', 'returned')
              WHEN 'approve' THEN r.approval_status = 'submitted'
              ELSE r.approval_status IN ('submitted', 'approved') END) THEN
      RAISE EXCEPTION 'The status of % has changed. Refresh and try again', r.full_name USING ERRCODE = 'check_violation';
    END IF;

    IF p_action = 'submit' THEN
      UPDATE cert_enrollments
         SET approval_status = 'submitted', submitted_by = auth.uid(), submitted_at = now(),
             reviewed_by = NULL, reviewed_at = NULL, review_note = NULL
       WHERE id = r.id;
    ELSE
      UPDATE cert_enrollments
         SET approval_status = CASE p_action WHEN 'approve' THEN 'approved' ELSE 'returned' END,
             reviewed_by = auth.uid(), reviewed_at = now(), review_note = v_note
       WHERE id = r.id;
    END IF;

    INSERT INTO cert_audit_log (actor_id, college_id, action, entity, entity_id, detail)
    VALUES (auth.uid(), r.college_id,
            CASE p_action WHEN 'submit' THEN 'student.submitted' WHEN 'approve' THEN 'student.approved' ELSE 'student.returned' END,
            'cert_enrollment', r.id,
            jsonb_build_object('certificate_no', r.certificate_no, 'note', v_note, 'source', 'crm'));
    v_count := v_count + 1;
  END LOOP;

  IF v_count = 0 OR v_count <> (SELECT count(DISTINCT x) FROM unnest(p_enrollment_ids) x) THEN
    RAISE EXCEPTION 'Student not found' USING ERRCODE = 'no_data_found';
  END IF;
  RETURN v_count;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.cert_set_approval(uuid[], text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cert_set_approval(uuid[], text, text) TO authenticated;

-- Name of a colleague, for "submitted by" and "approved by". Staff only.
CREATE OR REPLACE FUNCTION public.cert_staff_name(p_user uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT coalesce(nullif(btrim(p.full_name), ''), p.email) FROM profiles p
   WHERE p.id = p_user AND cert_is_active_staff();
$$;

REVOKE EXECUTE ON FUNCTION public.cert_staff_name(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cert_staff_name(uuid) TO authenticated;

-- New columns go last, as CREATE OR REPLACE VIEW requires.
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
  iss.issued_at,
  e.approval_status,
  e.submitted_at,
  public.cert_staff_name(e.submitted_by) AS submitted_by_name,
  e.reviewed_at,
  public.cert_staff_name(e.reviewed_by) AS reviewed_by_name,
  e.review_note
FROM public.cert_enrollments e
JOIN public.cert_students s ON s.id = e.student_id
JOIN public.cert_intakes k ON k.id = e.intake_id
LEFT JOIN public.cert_issues iss ON iss.enrollment_id = e.id;
