-- Barridos reanudables. Una reserva caduca aunque la función serverless se interrumpa.
CREATE INDEX messages_history_idx ON public.messages(thread_id, created_at DESC, id DESC);
ALTER TABLE public.qss_connections
  ADD COLUMN poll_cursor text NOT NULL DEFAULT '',
  ADD COLUMN poll_token uuid,
  ADD COLUMN poll_until timestamptz;
CREATE FUNCTION public.qss_reset_cursor() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  NEW.poll_cursor := ''; NEW.poll_token := NULL; NEW.poll_until := NULL;
  RETURN NEW;
END $$;
CREATE TRIGGER reset_poll BEFORE UPDATE OF api_key_enc, base_url ON public.qss_connections
  FOR EACH ROW EXECUTE FUNCTION public.qss_reset_cursor();

CREATE FUNCTION public.qss_begin_poll(p_tenant uuid, p_key text, p_url text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE public.qss_connections SET poll_token = gen_random_uuid(), poll_until = now() + interval '1 minute'
  WHERE tenant_id = p_tenant AND status <> 'paused' AND api_key_enc = p_key AND base_url = p_url
    AND (poll_until IS NULL OR poll_until < now())
  RETURNING jsonb_build_object('cursor', poll_cursor, 'token', poll_token)
$$;

CREATE FUNCTION public.qss_apply_page(p_tenant uuid, p_token uuid, p_cursor text, p_next text, p_orders jsonb)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE item jsonb; n int := 0;
BEGIN
  UPDATE public.qss_connections SET poll_cursor = p_next,
    poll_token = CASE WHEN p_next <> '' THEN p_token END,
    poll_until = CASE WHEN p_next <> '' THEN poll_until END
  WHERE tenant_id = p_tenant AND poll_token = p_token AND poll_cursor = p_cursor
    AND poll_until > now() AND status <> 'paused';
  IF NOT FOUND THEN RAISE EXCEPTION 'Reserva de QSS inválida'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_orders) LOOP
    IF public.qss_ingest(p_tenant, 'poll:' || (item->>'orderId'), 'work_order.sync', item) = 'applied' THEN
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END $$;

ALTER TABLE public.notifications ADD COLUMN push_retries int NOT NULL DEFAULT 0,
  ADD COLUMN push_done uuid[] NOT NULL DEFAULT '{}';
CREATE OR REPLACE FUNCTION public.push_claim(p_limit int)
RETURNS TABLE (notification_id uuid, title text, target text, sub_id uuid, endpoint text, p256dh text, auth text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE public.notifications n SET push_state = 'skipped' WHERE n.push_state IN ('pending', 'sending') AND n.created_at < now() - interval '1 hour';
  RETURN QUERY
  WITH picked AS (
    SELECT n.id FROM public.notifications n
    WHERE n.push_state = 'pending' OR (n.push_state = 'sending' AND n.push_claimed_at < now() - interval '5 minutes')
    ORDER BY n.created_at LIMIT greatest(1, least(p_limit, 100)) FOR UPDATE SKIP LOCKED
  ), marked AS (
    UPDATE public.notifications n SET push_state = 'sending', push_claimed_at = now() FROM picked WHERE n.id = picked.id RETURNING n.id, n.user_id, n.title, n.target, n.push_done
  )
  SELECT m.id, m.title, m.target, s.id, s.endpoint, s.p256dh, s.auth
  FROM marked m LEFT JOIN public.push_subscriptions s ON s.user_id = m.user_id AND NOT (s.id = ANY(m.push_done));
END;
$$;

CREATE FUNCTION public.push_finish(p_id uuid, p_done uuid[], p_retry boolean)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE public.notifications SET
    push_state = CASE WHEN p_retry AND push_retries < 4 THEN 'pending'
                      WHEN p_retry THEN 'failed'
                      WHEN cardinality(push_done || p_done) > 0 THEN 'sent' ELSE 'failed' END,
    push_retries = push_retries + p_retry::int, push_done = push_done || p_done, push_claimed_at = NULL
  WHERE id = p_id AND push_state = 'sending'
$$;

CREATE FUNCTION public.operations_ready() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT position('v_previous_state' in pg_get_functiondef('public.qss_ingest(uuid,text,text,jsonb)'::regprocedure)) > 0
    AND (SELECT count(*) FROM storage.buckets WHERE NOT public AND id IN ('documents','avatars','evidence','attachments')) = 4
    AND NOT EXISTS (SELECT FROM pg_tables WHERE schemaname='public' AND NOT rowsecurity)
    AND EXISTS (SELECT FROM pg_roles WHERE rolname='authenticator' AND 'pgrst.db_pre_request=public.enforce_mfa'=ANY(rolconfig))
$$;
REVOKE ALL ON FUNCTION public.qss_reset_cursor(), public.qss_begin_poll(uuid,text,text),
 public.qss_apply_page(uuid,uuid,text,text,jsonb), public.push_finish(uuid,uuid[],boolean),
 public.operations_ready() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.qss_begin_poll(uuid,text,text), public.qss_apply_page(uuid,uuid,text,text,jsonb),
 public.push_finish(uuid,uuid[],boolean), public.operations_ready() TO service_role;
NOTIFY pgrst, 'reload schema';
