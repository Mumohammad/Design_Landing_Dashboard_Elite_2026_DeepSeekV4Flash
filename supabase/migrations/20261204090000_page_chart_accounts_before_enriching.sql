BEGIN;

CREATE OR REPLACE FUNCTION public.read_my_accounting_master_page(
  p_kind text,
  p_search text DEFAULT '',
  p_page integer DEFAULT 1,
  p_page_size integer DEFAULT 25,
  p_export boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  tenant uuid := accounting_master_private.require_caller('read');
  query text;
  result_rows jsonb;
  match_count bigint;
  summary jsonb;
  term text;
  event_action text;
  page_offset bigint;
  code_column text;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('customers', 'suppliers', 'accounts')
     OR p_search IS NULL OR length(p_search) > 200
     OR p_page IS NULL OR p_page NOT BETWEEN 1 AND 1000000
     OR p_page_size IS NULL OR p_page_size NOT BETWEEN 1 AND 100 OR p_export IS NULL THEN
    RAISE EXCEPTION 'MASTER_INVALID: invalid page request' USING ERRCODE = '22023';
  END IF;
  IF p_export THEN
    PERFORM accounting_master_private.require_caller('export');
  END IF;

  PERFORM accounting_master_private.lock_catalog(tenant);
  term := lower(btrim(p_search));
  page_offset := CASE WHEN p_export THEN 0 ELSE (p_page::bigint - 1) * p_page_size END;

  IF p_kind = 'accounts' THEN
    SELECT count(*) FILTER (
             WHERE strpos(lower(concat_ws(' ', account_code, name_ar, name_en, description)), term) > 0
           ),
           jsonb_build_object(
             'total', count(*),
             'active', count(*) FILTER (WHERE is_active),
             'assets', count(*) FILTER (WHERE account_type = 'asset'),
             'income_expense', count(*) FILTER (WHERE account_type IN ('income', 'expense'))
           )
    INTO match_count, summary
    FROM public.chart_of_accounts
    WHERE tenant_id = tenant AND deleted_at IS NULL;

    IF p_export AND match_count > 10000 THEN
      RAISE EXCEPTION 'MASTER_EXPORT_LIMIT: narrow the export search' USING ERRCODE = '54000';
    END IF;

    -- Only accounts in the response need parent details and archive eligibility.
    WITH page_accounts AS MATERIALIZED (
      SELECT id, account_code, name_ar, name_en, account_type, normal_balance,
             parent_id, is_contra, is_active, description, updated_at
      FROM public.chart_of_accounts
      WHERE tenant_id = tenant AND deleted_at IS NULL
        AND strpos(lower(concat_ws(' ', account_code, name_ar, name_en, description)), term) > 0
      ORDER BY account_code, id
      LIMIT CASE WHEN p_export THEN match_count ELSE p_page_size END
      OFFSET page_offset
    ), response AS (
      SELECT c.*, p.account_code AS parent_code, p.name_ar AS parent_name_ar,
             p.name_en AS parent_name_en,
             accounting_master_private.is_canonical(c.account_code) AS is_canonical,
             accounting_master_private.can_archive(tenant, c.id, c.account_code) AS can_archive
      FROM page_accounts c
      LEFT JOIN public.chart_of_accounts p ON p.id = c.parent_id AND p.tenant_id = tenant
    )
    SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.account_code, r.id), '[]'::jsonb)
    INTO result_rows
    FROM response r;
  ELSE
    code_column := CASE p_kind WHEN 'customers' THEN 'customer_code' ELSE 'supplier_code' END;
    query := format(
      'SELECT id,%I AS code,name_ar,name_en,phone,email,tax_number,address,city,district,building_number,additional_number,postal_code,country_code,credit_limit::text,is_active,updated_at FROM public.%I WHERE tenant_id=$1 AND deleted_at IS NULL AND strpos(lower(concat_ws('' '',%I,name_ar,name_en,phone,email,tax_number,address,city,district,building_number,additional_number,postal_code,country_code)),$2)>0',
      code_column, p_kind, code_column
    );
    EXECUTE format(
      'SELECT jsonb_build_object(''total'',count(*),''active'',count(*) FILTER(WHERE is_active),''tax_registered'',count(*) FILTER(WHERE tax_number IS NOT NULL AND tax_number<>''''),''avg_credit_limit'',round(coalesce(avg(credit_limit),0),2)::text) FROM public.%I WHERE tenant_id=$1 AND deleted_at IS NULL',
      p_kind
    ) INTO summary USING tenant;
    EXECUTE 'SELECT count(*) FROM (' || query || ') r' INTO match_count USING tenant, term;

    IF p_export AND match_count > 10000 THEN
      RAISE EXCEPTION 'MASTER_EXPORT_LIMIT: narrow the export search' USING ERRCODE = '54000';
    END IF;

    EXECUTE 'SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY code,id),''[]''::jsonb) FROM ('
         || query || ' ORDER BY code,id LIMIT $3 OFFSET $4) r'
    INTO result_rows USING tenant, term, CASE WHEN p_export THEN match_count ELSE p_page_size END, page_offset;
  END IF;

  IF p_export THEN
    event_action := CASE p_kind
      WHEN 'accounts' THEN 'chart_of_accounts_exported'
      WHEN 'customers' THEN 'customer_list_exported'
      ELSE 'supplier_list_exported'
    END;
    INSERT INTO public.audit_log(tenant_id, actor_id, module, entity_type, action, new_values)
    VALUES (tenant, auth.uid(), 'accounting', CASE WHEN p_kind = 'accounts' THEN 'chart_of_accounts' ELSE p_kind END,
            event_action, jsonb_build_object('rows', match_count, 'filtered', term <> ''));
  END IF;

  RETURN jsonb_build_object('rows', result_rows, 'total', match_count, 'page', p_page,
                            'page_size', p_page_size, 'summary', summary);
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
