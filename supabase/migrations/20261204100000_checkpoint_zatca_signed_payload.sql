BEGIN;

ALTER TABLE zatca_submission_private.claims ADD COLUMN signed_xml text;

CREATE FUNCTION public.checkpoint_zatca_signed_payload(
  p_tenant uuid, p_actor uuid, p_issuance uuid, p_token uuid, p_signed_xml text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_signed_xml text;
BEGIN
  IF NOT public.zatca_operator_authorized(p_tenant, p_actor) THEN
    RAISE EXCEPTION 'ZTC_ACTOR: active tenant operator required' USING ERRCODE = '42501';
  END IF;
  IF p_signed_xml IS NULL OR octet_length(p_signed_xml) NOT BETWEEN 1 AND 2097152 THEN
    RAISE EXCEPTION 'ZTC_PAYLOAD: invalid signed payload' USING ERRCODE = '22023';
  END IF;

  -- Lock in the same order as claim and finish. An expired lease must be
  -- renewed by claiming again, which preserves this column on the same row.
  PERFORM 1 FROM public.zatca_document_issuances
  WHERE id = p_issuance AND tenant_id = p_tenant AND environment IN ('sandbox', 'simulation')
  FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ZTC_CLAIM: submission claim is no longer current' USING ERRCODE = '42501';
  END IF;

  UPDATE zatca_submission_private.claims AS claim
  SET signed_xml = coalesce(claim.signed_xml, p_signed_xml)
  WHERE claim.issuance_id = p_issuance AND claim.actor_id = p_actor
    AND claim.token = p_token AND claim.expires_at > clock_timestamp()
  RETURNING claim.signed_xml INTO v_signed_xml;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ZTC_CLAIM: submission claim is no longer current' USING ERRCODE = '42501';
  END IF;
  RETURN v_signed_xml;
END $$;

REVOKE ALL ON FUNCTION public.checkpoint_zatca_signed_payload(uuid, uuid, uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.checkpoint_zatca_signed_payload(uuid, uuid, uuid, uuid, text)
  TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
