-- Activar una sola vez después de configurar el motor y el cron scan-attachments.
-- La política restrictiva también retiene los objetos anteriores hasta analizarlos.
BEGIN;
CREATE SCHEMA qssc_scan;
REVOKE ALL ON SCHEMA qssc_scan FROM PUBLIC, anon, authenticated;
CREATE TABLE qssc_scan.results (
  object_id uuid PRIMARY KEY,
  clean boolean NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION public.attachment_clean(p_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (SELECT FROM qssc_scan.results WHERE object_id=p_id AND clean)
$$;
CREATE POLICY attachments_quarantine ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
  USING (bucket_id <> 'attachments' OR public.attachment_clean(id));
CREATE FUNCTION public.scan_pending() RETURNS TABLE(id uuid, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT o.id, o.name FROM storage.objects o
  WHERE o.bucket_id='attachments' AND NOT EXISTS (SELECT FROM qssc_scan.results r WHERE r.object_id=o.id)
  ORDER BY o.created_at, o.id LIMIT 25
$$;
CREATE FUNCTION public.scan_finish(p_id uuid, p_name text, p_clean boolean) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  INSERT INTO qssc_scan.results(object_id,clean)
  SELECT id,p_clean FROM storage.objects WHERE id=p_id AND bucket_id='attachments' AND name=p_name
  ON CONFLICT DO NOTHING
$$;
REVOKE ALL ON FUNCTION public.attachment_clean(uuid), public.scan_pending(), public.scan_finish(uuid,text,boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.attachment_clean(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.scan_pending(), public.scan_finish(uuid,text,boolean) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
