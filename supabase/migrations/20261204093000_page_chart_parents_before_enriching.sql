BEGIN;

CREATE OR REPLACE FUNCTION public.read_my_chart_parent_page(
  p_account_type text,
  p_exclude_id uuid DEFAULT NULL,
  p_search text DEFAULT '',
  p_page integer DEFAULT 1,
  p_page_size integer DEFAULT 25
)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  tenant uuid := accounting_master_private.require_caller('read');
  term text;
  result jsonb;
BEGIN
  IF p_account_type IS NULL OR p_account_type NOT IN ('asset', 'liability', 'equity', 'income', 'expense')
     OR p_search IS NULL OR length(p_search) > 200
     OR p_page IS NULL OR p_page NOT BETWEEN 1 AND 1000000
     OR p_page_size IS NULL OR p_page_size NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'MASTER_INVALID: invalid parent page request' USING ERRCODE = '22023';
  END IF;

  PERFORM accounting_master_private.lock_catalog(tenant);
  IF p_exclude_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.chart_of_accounts
    WHERE tenant_id = tenant AND id = p_exclude_id AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'MASTER_NOT_FOUND: account not found';
  END IF;
  term := lower(btrim(p_search));

  WITH RECURSIVE descendants(id) AS (
    SELECT p_exclude_id WHERE p_exclude_id IS NOT NULL
    UNION
    SELECT c.id
    FROM public.chart_of_accounts c
    JOIN descendants d ON c.parent_id = d.id
    WHERE c.tenant_id = tenant
  ), candidates AS MATERIALIZED (
    SELECT c.id, c.account_code
    FROM public.chart_of_accounts c
    WHERE c.tenant_id = tenant AND c.deleted_at IS NULL AND c.is_active
      AND c.account_type = p_account_type::public.account_type
      AND NOT EXISTS (SELECT 1 FROM descendants d WHERE d.id = c.id)
      AND strpos(lower(concat_ws(' ', c.account_code, c.name_ar, c.name_en)), term) > 0
  ), page_accounts AS MATERIALIZED (
    SELECT id
    FROM candidates
    ORDER BY account_code, id
    LIMIT p_page_size OFFSET (p_page::bigint - 1) * p_page_size
  ), response AS (
    SELECT c.id, c.account_code, c.name_ar, c.name_en, c.account_type, c.normal_balance,
           c.parent_id, c.is_contra, c.is_active, c.description, c.updated_at,
           p.account_code AS parent_code, p.name_ar AS parent_name_ar, p.name_en AS parent_name_en,
           accounting_master_private.is_canonical(c.account_code) AS is_canonical,
           accounting_master_private.can_archive(tenant, c.id, c.account_code) AS can_archive
    FROM page_accounts a
    JOIN public.chart_of_accounts c ON c.id = a.id AND c.tenant_id = tenant
    LEFT JOIN public.chart_of_accounts p ON p.id = c.parent_id AND p.tenant_id = tenant
  )
  SELECT jsonb_build_object(
    'rows', coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.account_code, r.id), '[]'::jsonb),
    'total', (SELECT count(*) FROM candidates),
    'page', p_page, 'page_size', p_page_size, 'summary', NULL
  )
  INTO result
  FROM response r;

  RETURN result;
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
