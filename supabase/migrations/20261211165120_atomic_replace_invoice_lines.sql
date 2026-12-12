CREATE OR REPLACE FUNCTION public.replace_invoice_lines(
  p_invoice_id uuid,
  p_lines jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_status public.invoice_status;
BEGIN
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' THEN
    RAISE EXCEPTION 'p_lines must be a JSON array' USING ERRCODE = '22023';
  END IF;

  -- Verrouille la facture brouillon (RLS garantit que l'appelant en est propriétaire)
  SELECT status
  INTO v_status
  FROM public.invoices
  WHERE id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;

  IF v_status <> 'draft' THEN
    RAISE EXCEPTION 'Inaltérabilité fiscale : impossible de modifier les lignes d''une facture non brouillon.'
      USING ERRCODE = '42501';
  END IF;

  -- Suppression + réinsertion atomiques : tout échec annule aussi le DELETE
  DELETE FROM public.invoice_lines
  WHERE invoice_id = p_invoice_id;

  IF jsonb_array_length(p_lines) > 0 THEN
    INSERT INTO public.invoice_lines (
      invoice_id,
      catalog_item_id,
      description,
      quantity,
      unit_price,
      nature,
      position,
      vat_rate
    )
    SELECT
      p_invoice_id,
      CASE
        WHEN NULLIF(elem->>'catalog_item_id', '') IS NOT NULL
         AND EXISTS (
           SELECT 1 FROM public.catalog_items ci
           WHERE ci.id = (elem->>'catalog_item_id')::uuid
         )
        THEN (elem->>'catalog_item_id')::uuid
        ELSE NULL
      END,
      elem->>'description',
      (elem->>'quantity')::numeric,
      (elem->>'unit_price')::numeric,
      (elem->>'nature')::public.item_nature,
      COALESCE((elem->>'position')::integer, (ord - 1)::integer),
      COALESCE((elem->>'vat_rate')::numeric, 0)
    FROM jsonb_array_elements(p_lines) WITH ORDINALITY AS t(elem, ord);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_invoice_lines(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.replace_invoice_lines(uuid, jsonb) TO authenticated;
