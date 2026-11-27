-- Class recordings: Zoom cloud recordings copied to Google Cloud Storage,
-- mapped to the existing course/batch model, and shared via expiring links.
--
-- Fits the existing schema:
--   * colleges            -> owning college
--   * cert_courses        -> canonical course (has code e.g. DCE, ADME)
--   * cert_intakes        -> batch/intake (e.g. ADME-06)
--   * profiles            -> CRM staff who map recordings / create links
--   * leads, cert_students-> optional share-link recipients
--
-- Write paths:
--   * Zoom webhook (server, service role) inserts zoom_webhook_events + class_recordings
--   * Worker (service role) claims jobs via claim_class_recording_job() and updates status
--   * CRM staff (authenticated) map course/intake and create/revoke share links
--   * Public /watch/[token] route (server, service role) validates token and logs views

-- ---------------------------------------------------------------------------
-- 1. Raw webhook log (audit + replay). Service role only.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.zoom_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL,
  event_ts bigint,
  zoom_meeting_uuid text,
  payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  process_error text
);

CREATE INDEX IF NOT EXISTS zoom_webhook_events_meeting_idx
  ON public.zoom_webhook_events (zoom_meeting_uuid, received_at DESC);

CREATE INDEX IF NOT EXISTS zoom_webhook_events_unprocessed_idx
  ON public.zoom_webhook_events (received_at)
  WHERE processed_at IS NULL;

ALTER TABLE public.zoom_webhook_events ENABLE ROW LEVEL SECURITY;
-- No policies: only the service role (webhook route / worker) can read or write.

-- ---------------------------------------------------------------------------
-- 2. One row per Zoom MP4 file. Also acts as the worker's job queue.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.class_recordings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  -- Zoom identity (zoom_recording_file_id is the idempotency key)
  zoom_meeting_uuid text NOT NULL,
  zoom_meeting_id bigint,
  zoom_recording_file_id text NOT NULL UNIQUE,
  zoom_host_id text,
  zoom_host_email text,
  zoom_topic text,
  zoom_recording_type text,            -- e.g. shared_screen_with_speaker_view
  zoom_file_size_bytes bigint,
  recording_start timestamptz,
  recording_end timestamptz,
  duration_seconds integer,

  -- Course mapping (nullable until auto-matched or mapped by staff)
  college_id uuid REFERENCES public.colleges(id) ON DELETE SET NULL,
  cert_course_id uuid REFERENCES public.cert_courses(id) ON DELETE SET NULL,
  cert_intake_id uuid REFERENCES public.cert_intakes(id) ON DELETE SET NULL,
  title text,                          -- display title for students, e.g. "Class 3 – Site Surveying"
  class_number integer,
  mapped_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  mapped_at timestamptz,

  -- Transfer pipeline
  status text NOT NULL DEFAULT 'pending' CHECK (status IN (
    'pending',       -- webhook received, waiting for worker
    'transferring',  -- worker streaming Zoom -> GCS
    'verifying',     -- uploaded, checking size/checksum
    'ready',         -- in GCS and verified, playable
    'failed',        -- retries exhausted; needs attention
    'archived'       -- hidden from CRM lists, file kept
  )),
  attempt_count integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 5,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  locked_by text,
  last_error text,

  -- Storage (GCS) — never exposed to the browser directly.
  -- Object names are permanent: the upload account cannot delete or overwrite.
  -- Course mapping happens later in this table, so the path does not include
  -- college or intake. Layout (Asia/Singapore year and month of recording_start):
  --   recordings/{yyyy}/{mm}/{meeting_uuid}/{recording_file_id}.mp4
  -- Bucket: edusphere-class-recordings in asia-southeast1.
  gcs_bucket text,
  gcs_object text,
  gcs_size_bytes bigint,
  gcs_crc32c text,
  gcs_md5 text,
  mime_type text NOT NULL DEFAULT 'video/mp4',
  uploaded_at timestamptz,
  verified_at timestamptz,

  -- Rule 3: Zoom originals are only deleted after upload AND playback are verified
  playback_verified_at timestamptz,
  playback_verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  zoom_deleted_at timestamptz,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT class_recordings_gcs_object_when_ready
    CHECK (status <> 'ready' OR (gcs_bucket IS NOT NULL AND gcs_object IS NOT NULL AND verified_at IS NOT NULL)),
  CONSTRAINT class_recordings_zoom_delete_requires_verification
    CHECK (zoom_deleted_at IS NULL OR (verified_at IS NOT NULL AND playback_verified_at IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS class_recordings_gcs_object_uidx
  ON public.class_recordings (gcs_bucket, gcs_object)
  WHERE gcs_object IS NOT NULL;

CREATE INDEX IF NOT EXISTS class_recordings_job_queue_idx
  ON public.class_recordings (next_attempt_at)
  WHERE status IN ('pending', 'transferring', 'verifying');

CREATE INDEX IF NOT EXISTS class_recordings_course_intake_idx
  ON public.class_recordings (cert_course_id, cert_intake_id, recording_start DESC);

CREATE INDEX IF NOT EXISTS class_recordings_college_start_idx
  ON public.class_recordings (college_id, recording_start DESC);

CREATE INDEX IF NOT EXISTS class_recordings_meeting_idx
  ON public.class_recordings (zoom_meeting_uuid);

CREATE OR REPLACE FUNCTION public.set_class_recording_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS class_recordings_set_updated_at ON public.class_recordings;
CREATE TRIGGER class_recordings_set_updated_at
  BEFORE UPDATE ON public.class_recordings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_class_recording_updated_at();

ALTER TABLE public.class_recordings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS class_recordings_select_authenticated ON public.class_recordings;
CREATE POLICY class_recordings_select_authenticated
  ON public.class_recordings FOR SELECT
  TO authenticated
  USING (true);

-- Staff may update mapping/title/archive fields; pipeline columns are
-- written by the worker with the service role. Enforce column-level limits
-- in the CRM server action rather than exposing the table to the browser.
DROP POLICY IF EXISTS class_recordings_update_authenticated ON public.class_recordings;
CREATE POLICY class_recordings_update_authenticated
  ON public.class_recordings FOR UPDATE
  TO authenticated
  USING (true)
  WITH CHECK (true);
-- No INSERT/DELETE policies: rows come only from the Zoom webhook (service role).

-- Worker job claim: atomically lease the next due job (safe with multiple workers).
CREATE OR REPLACE FUNCTION public.claim_class_recording_job(
  p_worker_id text,
  p_lease_seconds integer DEFAULT 1800
)
RETURNS SETOF public.class_recordings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  UPDATE public.class_recordings r
  SET status = 'transferring',
      locked_at = now(),
      locked_by = p_worker_id,
      attempt_count = r.attempt_count + 1
  WHERE r.id = (
    SELECT c.id
    FROM public.class_recordings c
    WHERE c.next_attempt_at <= now()
      AND c.attempt_count < c.max_attempts
      AND (
        c.status = 'pending'
        -- reclaim jobs whose worker died mid-transfer
        OR (c.status IN ('transferring', 'verifying')
            AND c.locked_at < now() - make_interval(secs => p_lease_seconds))
      )
    ORDER BY c.next_attempt_at
    FOR UPDATE SKIP LOCKED
    LIMIT 1
  )
  RETURNING r.*;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_class_recording_job(text, integer) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Share links (30-day default, no student login).
--    Only the SHA-256 hash of the token is stored; the raw token lives in the URL.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.recording_share_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recording_id uuid NOT NULL REFERENCES public.class_recordings(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  token_hint text,                     -- last 4 chars, for staff to recognise a link
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,

  -- Optional recipient context
  lead_id uuid REFERENCES public.leads(id) ON DELETE SET NULL,
  cert_student_id uuid REFERENCES public.cert_students(id) ON DELETE SET NULL,
  recipient_label text,                -- e.g. "ADME-06 batch WhatsApp group"
  max_views integer,                   -- NULL = unlimited

  view_count integer NOT NULL DEFAULT 0,
  last_viewed_at timestamptz,

  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT recording_share_links_expiry_after_create CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS recording_share_links_recording_idx
  ON public.recording_share_links (recording_id, created_at DESC);

ALTER TABLE public.recording_share_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS recording_share_links_select_authenticated ON public.recording_share_links;
CREATE POLICY recording_share_links_select_authenticated
  ON public.recording_share_links FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS recording_share_links_insert_authenticated ON public.recording_share_links;
CREATE POLICY recording_share_links_insert_authenticated
  ON public.recording_share_links FOR INSERT
  TO authenticated
  WITH CHECK (created_by = auth.uid());

DROP POLICY IF EXISTS recording_share_links_update_authenticated ON public.recording_share_links;
CREATE POLICY recording_share_links_update_authenticated
  ON public.recording_share_links FOR UPDATE
  TO authenticated
  USING (true)
  WITH CHECK (true);
-- anon has no access; the public player validates tokens server-side.

-- ---------------------------------------------------------------------------
-- 4. View log (spot leaked links, show "watched" in CRM). Service role writes.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.recording_views (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  share_link_id uuid NOT NULL REFERENCES public.recording_share_links(id) ON DELETE CASCADE,
  recording_id uuid NOT NULL REFERENCES public.class_recordings(id) ON DELETE CASCADE,
  viewed_at timestamptz NOT NULL DEFAULT now(),
  ip_hash text,
  user_agent text
);

CREATE INDEX IF NOT EXISTS recording_views_link_idx
  ON public.recording_views (share_link_id, viewed_at DESC);

ALTER TABLE public.recording_views ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS recording_views_select_authenticated ON public.recording_views;
CREATE POLICY recording_views_select_authenticated
  ON public.recording_views FOR SELECT
  TO authenticated
  USING (true);
