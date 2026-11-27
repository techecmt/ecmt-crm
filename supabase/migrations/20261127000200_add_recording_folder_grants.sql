-- Which course folders a staff member can open in Class recordings.
-- Admins see every folder. Other staff see only the courses listed here.
-- Service role writes from the CRM API. No browser policies.

CREATE TABLE IF NOT EXISTS public.recording_folder_grants (
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_code text NOT NULL,
  granted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, course_code),
  CONSTRAINT recording_folder_grants_code_check
    CHECK (course_code ~ '^[A-Z][A-Z0-9]{1,7}$' OR course_code = 'Other')
);

ALTER TABLE public.recording_folder_grants ENABLE ROW LEVEL SECURITY;
