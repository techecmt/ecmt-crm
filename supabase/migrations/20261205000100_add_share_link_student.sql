-- Share links name the student they were made for, and keep their full token
-- so staff can copy the link again later. The hash stays the lookup key.
-- Links made before this change have no token and cannot be copied again.

ALTER TABLE public.recording_share_links
  ADD COLUMN IF NOT EXISTS student_name text,
  ADD COLUMN IF NOT EXISTS token text;

ALTER TABLE public.recording_share_links
  DROP CONSTRAINT IF EXISTS recording_share_links_student_name_length;
ALTER TABLE public.recording_share_links
  ADD CONSTRAINT recording_share_links_student_name_length
  CHECK (student_name IS NULL OR char_length(btrim(student_name)) BETWEEN 1 AND 120);

CREATE INDEX IF NOT EXISTS recording_share_links_student_idx
  ON public.recording_share_links (lower(student_name));
