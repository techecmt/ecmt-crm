-- Editable recording folders. Google Cloud Storage object names stay put;
-- the CRM stores the folder tree, names, and soft deletes.
-- Public share links store only a hash of the token.

CREATE TABLE IF NOT EXISTS public.recording_nodes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id uuid REFERENCES public.recording_nodes(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('folder', 'file')),
  name text NOT NULL,
  sync_key text UNIQUE,
  source_code text,
  gcs_object text UNIQUE,
  size_bytes bigint,
  deleted_at timestamptz,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT recording_nodes_name_nonempty CHECK (char_length(btrim(name)) > 0),
  CONSTRAINT recording_nodes_file_has_object CHECK (
    (kind = 'file' AND gcs_object IS NOT NULL AND sync_key IS NULL)
    OR (kind = 'folder' AND gcs_object IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS recording_nodes_live_sibling_name_uidx
  ON public.recording_nodes (COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS recording_nodes_parent_idx
  ON public.recording_nodes (parent_id);

CREATE TABLE IF NOT EXISTS public.recording_share_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  node_id uuid NOT NULL REFERENCES public.recording_nodes(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  token_hint text,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS recording_share_links_node_idx
  ON public.recording_share_links (node_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.recording_share_views (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  share_link_id uuid NOT NULL REFERENCES public.recording_share_links(id) ON DELETE CASCADE,
  node_id uuid REFERENCES public.recording_nodes(id) ON DELETE SET NULL,
  viewed_at timestamptz NOT NULL DEFAULT now(),
  ip text,
  user_agent text
);

CREATE INDEX IF NOT EXISTS recording_share_views_link_idx
  ON public.recording_share_views (share_link_id, viewed_at DESC);

ALTER TABLE public.recording_nodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recording_share_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recording_share_views ENABLE ROW LEVEL SECURITY;
