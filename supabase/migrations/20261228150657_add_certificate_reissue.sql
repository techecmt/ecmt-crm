-- Regenerates an issued certificate as a new version.
--
-- The certificate number, verification code and earlier versions never change.
-- Everything is saved in one transaction, and runs as the caller, so the
-- cert_* RLS policies decide who may do it (issue.create; students.write as
-- well when the printed name changes).
CREATE OR REPLACE FUNCTION public.cert_record_reissue(
  p_issue_id uuid,
  p_expected_version integer,
  p_issued_at timestamptz,
  p_snapshot jsonb,
  p_template_ids jsonb,
  p_files jsonb,
  p_note text DEFAULT NULL
) RETURNS integer
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
DECLARE
  v_issue public.cert_issues;
  v_version integer;
  v_version_id uuid;
  v_name text := nullif(btrim(p_snapshot->>'name_on_certificate'), '');
  v_old_name text;
  f jsonb;
BEGIN
  SELECT * INTO v_issue FROM cert_issues WHERE id = p_issue_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'You cannot regenerate this certificate' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT cert_can('issue.create', v_issue.college_id) THEN
    RAISE EXCEPTION 'You cannot regenerate certificates' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_issue.status <> 'issued' THEN
    RAISE EXCEPTION 'A revoked certificate cannot be regenerated' USING ERRCODE = 'check_violation';
  END IF;
  IF v_issue.current_version <> p_expected_version THEN
    RAISE EXCEPTION 'Someone else just regenerated this certificate. Refresh and check it first'
      USING ERRCODE = 'serialization_failure';
  END IF;
  IF v_issue.enrollment_id IS NOT NULL
     AND coalesce(cert_enrollment_result(v_issue.enrollment_id), '') <> 'pass' THEN
    RAISE EXCEPTION 'Only students who passed can have a certificate' USING ERRCODE = 'check_violation';
  END IF;
  IF (p_snapshot->'issue'->>'certificateNo') IS DISTINCT FROM v_issue.certificate_no THEN
    RAISE EXCEPTION 'The certificate number cannot change' USING ERRCODE = 'check_violation';
  END IF;
  IF v_name IS NULL OR jsonb_array_length(coalesce(p_files, '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'The new version is incomplete' USING ERRCODE = 'check_violation';
  END IF;

  SELECT coalesce(nullif(btrim(name_on_certificate), ''), full_name) INTO v_old_name
    FROM cert_students WHERE id = v_issue.student_id;
  IF v_name IS DISTINCT FROM v_old_name THEN
    UPDATE cert_students SET name_on_certificate = v_name, updated_by = auth.uid()
     WHERE id = v_issue.student_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'You cannot change the name on a certificate' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  v_version := v_issue.current_version + 1;
  UPDATE cert_issue_versions SET superseded_at = now()
   WHERE issue_id = p_issue_id AND version = v_issue.current_version;

  INSERT INTO cert_issue_versions (issue_id, version, snapshot, template_ids, note, created_by)
  VALUES (p_issue_id, v_version, p_snapshot, coalesce(p_template_ids, '{}'::jsonb), nullif(btrim(p_note), ''), auth.uid())
  RETURNING id INTO v_version_id;

  FOR f IN SELECT * FROM jsonb_array_elements(p_files) LOOP
    INSERT INTO cert_issue_files (version_id, kind, format, storage_path, file_name, byte_size, sha256, created_by)
    VALUES (v_version_id, f->>'kind', f->>'format', f->>'storage_path', f->>'file_name',
            (f->>'byte_size')::integer, f->>'sha256', auth.uid());
  END LOOP;

  UPDATE cert_issues SET current_version = v_version, issued_at = p_issued_at WHERE id = p_issue_id;

  INSERT INTO cert_audit_log (actor_id, college_id, action, entity, entity_id, detail)
  VALUES (auth.uid(), v_issue.college_id, 'issue.regenerated', 'cert_issue', p_issue_id,
          jsonb_build_object('certificate_no', v_issue.certificate_no, 'version', v_version,
                             'note', nullif(btrim(p_note), ''), 'old_name', v_old_name, 'new_name', v_name,
                             'old_issued_at', v_issue.issued_at, 'new_issued_at', p_issued_at));
  RETURN v_version;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.cert_record_reissue(uuid, integer, timestamptz, jsonb, jsonb, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cert_record_reissue(uuid, integer, timestamptz, jsonb, jsonb, jsonb, text) TO authenticated;
