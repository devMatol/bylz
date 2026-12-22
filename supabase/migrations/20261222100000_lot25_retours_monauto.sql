-- Lot 25 : Retours MON AUTO (deux notes, rubriques section/commentaire,
-- coordonnées bancaires IBAN/BIC/titulaire, snapshot et portail public).
-- Migration purement additive : aucune donnée existante modifiée.

-- ============================================================================
-- 1. Note de bas de document sur quotes & invoices
-- ============================================================================
ALTER TABLE public.quotes
  ADD COLUMN IF NOT EXISTS footer_note text;

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS footer_note text;

-- ============================================================================
-- 2. Coordonnées bancaires vendeur sur companies
-- ============================================================================
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS iban text,
  ADD COLUMN IF NOT EXISTS bic text,
  ADD COLUMN IF NOT EXISTS bank_account_holder text;

-- ============================================================================
-- 3. Rubriques (titre de section / commentaire) sur quote_lines & invoice_lines
-- ============================================================================
ALTER TABLE public.quote_lines
  ADD COLUMN IF NOT EXISTS line_type text NOT NULL DEFAULT 'item';

ALTER TABLE public.invoice_lines
  ADD COLUMN IF NOT EXISTS line_type text NOT NULL DEFAULT 'item';

-- Remplacer explicitement les contraintes CHECK de quantité et prix sur quote_lines et invoice_lines
-- afin de permettre aux rubriques ('section', 'comment') de ne porter ni quantité ni prix,
-- tout en conservant exactement les règles existantes pour les lignes 'item' (avoirs négatifs inclus).
ALTER TABLE public.quote_lines
  DROP CONSTRAINT IF EXISTS quote_lines_quantity_check,
  DROP CONSTRAINT IF EXISTS quote_lines_unit_price_check;

ALTER TABLE public.quote_lines
  DROP CONSTRAINT IF EXISTS quote_lines_line_type_check,
  ADD CONSTRAINT quote_lines_line_type_check
    CHECK (line_type IN ('item', 'section', 'comment')),
  ADD CONSTRAINT quote_lines_quantity_check
    CHECK ((line_type IN ('section', 'comment') AND quantity >= 0) OR (line_type = 'item' AND quantity > 0)),
  ADD CONSTRAINT quote_lines_unit_price_check
    CHECK ((line_type IN ('section', 'comment') AND unit_price = 0) OR (line_type = 'item' AND unit_price >= 0));

ALTER TABLE public.invoice_lines
  DROP CONSTRAINT IF EXISTS invoice_lines_quantity_check,
  DROP CONSTRAINT IF EXISTS invoice_lines_unit_price_check;

ALTER TABLE public.invoice_lines
  DROP CONSTRAINT IF EXISTS invoice_lines_line_type_check,
  ADD CONSTRAINT invoice_lines_line_type_check
    CHECK (line_type IN ('item', 'section', 'comment')),
  ADD CONSTRAINT invoice_lines_quantity_check
    CHECK ((line_type IN ('section', 'comment') AND quantity >= 0) OR (line_type = 'item' AND quantity > 0)),
  ADD CONSTRAINT invoice_lines_unit_price_check
    CHECK ((line_type IN ('section', 'comment') AND unit_price = 0) OR (line_type = 'item' AND unit_price >= (-999999.99)::numeric));

-- ============================================================================
-- 4. Mise à jour des RPCs replace_invoice_lines & replace_quote_lines (support line_type)
-- ============================================================================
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

  DELETE FROM public.invoice_lines
  WHERE invoice_id = p_invoice_id;

  IF jsonb_array_length(p_lines) > 0 THEN
    INSERT INTO public.invoice_lines (
      invoice_id,
      catalog_item_id,
      line_type,
      description,
      quantity,
      unit_price,
      nature,
      position,
      vat_rate,
      discount_type,
      discount_value
    )
    SELECT
      p_invoice_id,
      CASE
        WHEN COALESCE(elem->>'line_type', 'item') IN ('section', 'comment') THEN NULL
        WHEN NULLIF(elem->>'catalog_item_id', '') IS NOT NULL
         AND EXISTS (
           SELECT 1 FROM public.catalog_items ci
           WHERE ci.id = (elem->>'catalog_item_id')::uuid
         )
        THEN (elem->>'catalog_item_id')::uuid
        ELSE NULL
      END,
      CASE
        WHEN elem->>'line_type' IN ('section', 'comment') THEN elem->>'line_type'
        ELSE 'item'
      END,
      COALESCE(elem->>'description', ''),
      CASE
        WHEN COALESCE(elem->>'line_type', 'item') IN ('section', 'comment') THEN 0
        ELSE (elem->>'quantity')::numeric
      END,
      CASE
        WHEN COALESCE(elem->>'line_type', 'item') IN ('section', 'comment') THEN 0
        ELSE (elem->>'unit_price')::numeric
      END,
      CASE
        WHEN COALESCE(elem->>'line_type', 'item') IN ('section', 'comment') THEN 'service'::public.item_nature
        ELSE COALESCE(NULLIF(elem->>'nature', ''), 'service')::public.item_nature
      END,
      COALESCE((elem->>'position')::integer, (ord - 1)::integer),
      CASE
        WHEN COALESCE(elem->>'line_type', 'item') IN ('section', 'comment') THEN 0
        ELSE COALESCE(NULLIF(elem->>'vat_rate', '')::numeric, 0)
      END,
      CASE
        WHEN COALESCE(elem->>'line_type', 'item') IN ('section', 'comment') THEN NULL
        WHEN elem->>'discount_type' IN ('percent', 'amount') THEN elem->>'discount_type'
        ELSE NULL
      END,
      CASE
        WHEN COALESCE(elem->>'line_type', 'item') IN ('section', 'comment') THEN 0
        ELSE GREATEST(0, COALESCE((elem->>'discount_value')::numeric, 0))
      END
    FROM jsonb_array_elements(p_lines) WITH ORDINALITY AS t(elem, ord);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_invoice_lines(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replace_invoice_lines(uuid, jsonb) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.replace_quote_lines(
  p_quote_id uuid,
  p_lines jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_status public.quote_status;
BEGIN
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' THEN
    RAISE EXCEPTION 'p_lines must be a JSON array' USING ERRCODE = '22023';
  END IF;

  SELECT status
  INTO v_status
  FROM public.quotes
  WHERE id = p_quote_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.quote_lines
  WHERE quote_id = p_quote_id;

  IF jsonb_array_length(p_lines) > 0 THEN
    INSERT INTO public.quote_lines (
      quote_id,
      catalog_item_id,
      line_type,
      description,
      quantity,
      unit_price,
      nature,
      position,
      vat_rate,
      discount_type,
      discount_value
    )
    SELECT
      p_quote_id,
      CASE
        WHEN COALESCE(elem->>'line_type', 'item') IN ('section', 'comment') THEN NULL
        WHEN NULLIF(elem->>'catalog_item_id', '') IS NOT NULL
         AND EXISTS (
           SELECT 1 FROM public.catalog_items ci
           WHERE ci.id = (elem->>'catalog_item_id')::uuid
         )
        THEN (elem->>'catalog_item_id')::uuid
        ELSE NULL
      END,
      CASE
        WHEN elem->>'line_type' IN ('section', 'comment') THEN elem->>'line_type'
        ELSE 'item'
      END,
      COALESCE(elem->>'description', ''),
      CASE
        WHEN COALESCE(elem->>'line_type', 'item') IN ('section', 'comment') THEN 0
        ELSE (elem->>'quantity')::numeric
      END,
      CASE
        WHEN COALESCE(elem->>'line_type', 'item') IN ('section', 'comment') THEN 0
        ELSE (elem->>'unit_price')::numeric
      END,
      CASE
        WHEN COALESCE(elem->>'line_type', 'item') IN ('section', 'comment') THEN 'service'::public.item_nature
        ELSE COALESCE(NULLIF(elem->>'nature', ''), 'service')::public.item_nature
      END,
      COALESCE((elem->>'position')::integer, (ord - 1)::integer),
      CASE
        WHEN COALESCE(elem->>'line_type', 'item') IN ('section', 'comment') THEN NULL
        ELSE NULLIF(elem->>'vat_rate', '')::numeric
      END,
      CASE
        WHEN COALESCE(elem->>'line_type', 'item') IN ('section', 'comment') THEN NULL
        WHEN elem->>'discount_type' IN ('percent', 'amount') THEN elem->>'discount_type'
        ELSE NULL
      END,
      CASE
        WHEN COALESCE(elem->>'line_type', 'item') IN ('section', 'comment') THEN 0
        ELSE GREATEST(0, COALESCE((elem->>'discount_value')::numeric, 0))
      END
    FROM jsonb_array_elements(p_lines) WITH ORDINALITY AS t(elem, ord);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_quote_lines(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replace_quote_lines(uuid, jsonb) TO authenticated, service_role;

-- ============================================================================
-- 5. Exclusion des rubriques ('section', 'comment') dans compute_invoice_totals_server()
-- ============================================================================
CREATE OR REPLACE FUNCTION public.compute_invoice_totals_server(p_invoice_id uuid)
RETURNS TABLE (
  gross_ht numeric,
  line_discounts_ht numeric,
  subtotal_ht_before_global_discount numeric,
  global_discount_ht numeric,
  total_ht numeric,
  total_vat numeric,
  total_ttc numeric
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_inv public.invoices%ROWTYPE;
  v_comp public.companies%ROWTYPE;
  v_gross numeric := 0;
  v_line_disc numeric := 0;
  v_sub numeric := 0;
  v_doc_sign numeric := 1;
  v_abs_sub numeric := 0;
  v_global_disc_abs numeric := 0;
  v_global_disc numeric := 0;
  v_total_ht numeric := 0;
  v_total_vat numeric := 0;
  v_alloc_sum numeric := 0;
  v_largest_rate numeric := NULL;
  v_largest_abs numeric := -1;
  v_residual numeric := 0;
  r record;
BEGIN
  SELECT * INTO v_inv FROM public.invoices WHERE id = p_invoice_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  SELECT * INTO v_comp FROM public.companies WHERE id = v_inv.company_id;

  -- Calcul par ligne (uniquement les lignes 'item', rubriques exclues)
  WITH calc_lines AS (
    SELECT
      round(il.quantity * il.unit_price, 2) AS g_ht,
      CASE WHEN round(il.quantity * il.unit_price, 2) < 0 THEN -1 ELSE 1 END AS sgn,
      abs(round(il.quantity * il.unit_price, 2)) AS abs_g,
      il.discount_type,
      GREATEST(0, COALESCE(il.discount_value, 0)) AS disc_val
    FROM public.invoice_lines il
    WHERE il.invoice_id = p_invoice_id
      AND COALESCE(il.line_type, 'item') = 'item'
  ),
  with_disc AS (
    SELECT
      g_ht,
      round(
        sgn * CASE
          WHEN discount_type = 'percent' AND disc_val > 0 THEN round(abs_g * LEAST(100, disc_val) / 100.0, 2)
          WHEN discount_type = 'amount' AND disc_val > 0 THEN LEAST(abs_g, round(disc_val, 2))
          ELSE 0
        END,
        2
      ) AS d_ht
    FROM calc_lines
  )
  SELECT
    COALESCE(round(SUM(g_ht), 2), 0),
    COALESCE(round(SUM(d_ht), 2), 0),
    COALESCE(round(SUM(g_ht - d_ht), 2), 0)
  INTO v_gross, v_line_disc, v_sub
  FROM with_disc;

  v_doc_sign := CASE WHEN v_sub < 0 THEN -1 ELSE 1 END;
  v_abs_sub := abs(v_sub);

  IF v_inv.discount_type = 'percent' AND COALESCE(v_inv.discount_value, 0) > 0 THEN
    v_global_disc_abs := round(v_abs_sub * LEAST(100, v_inv.discount_value) / 100.0, 2);
  ELSIF v_inv.discount_type = 'amount' AND COALESCE(v_inv.discount_value, 0) > 0 THEN
    v_global_disc_abs := LEAST(v_abs_sub, round(v_inv.discount_value, 2));
  ELSE
    v_global_disc_abs := 0;
  END IF;

  v_global_disc := round(v_doc_sign * v_global_disc_abs, 2);
  v_total_ht := round(v_sub - v_global_disc, 2);

  IF v_comp.vat_regime = 'franchise' THEN
    v_total_vat := 0;
  ELSE
    -- Répartition proportionnelle de la remise globale par taux de TVA (EN 16931)
    FOR r IN
      WITH calc_lines AS (
        SELECT
          COALESCE(il.vat_rate, 20) AS rate,
          round(il.quantity * il.unit_price, 2) AS g_ht,
          CASE WHEN round(il.quantity * il.unit_price, 2) < 0 THEN -1 ELSE 1 END AS sgn,
          abs(round(il.quantity * il.unit_price, 2)) AS abs_g,
          il.discount_type,
          GREATEST(0, COALESCE(il.discount_value, 0)) AS disc_val
        FROM public.invoice_lines il
        WHERE il.invoice_id = p_invoice_id
          AND COALESCE(il.line_type, 'item') = 'item'
      ),
      net_lines AS (
        SELECT
          rate,
          round(
            g_ht - round(
              sgn * CASE
                WHEN discount_type = 'percent' AND disc_val > 0 THEN round(abs_g * LEAST(100, disc_val) / 100.0, 2)
                WHEN discount_type = 'amount' AND disc_val > 0 THEN LEAST(abs_g, round(disc_val, 2))
                ELSE 0
              END,
              2
            ),
            2
          ) AS net_ht
        FROM calc_lines
      )
      SELECT rate, round(SUM(net_ht), 2) AS bucket_base
      FROM net_lines
      GROUP BY rate
      ORDER BY rate DESC
    LOOP
      IF abs(r.bucket_base) > v_largest_abs THEN
        v_largest_abs := abs(r.bucket_base);
        v_largest_rate := r.rate;
      END IF;
      IF v_abs_sub > 0 AND v_global_disc <> 0 THEN
        v_alloc_sum := round(v_alloc_sum + round(v_global_disc * abs(r.bucket_base) / v_abs_sub, 2), 2);
      END IF;
    END LOOP;

    v_residual := CASE WHEN v_global_disc <> 0 THEN round(v_global_disc - v_alloc_sum, 2) ELSE 0 END;

    FOR r IN
      WITH calc_lines AS (
        SELECT
          COALESCE(il.vat_rate, 20) AS rate,
          round(il.quantity * il.unit_price, 2) AS g_ht,
          CASE WHEN round(il.quantity * il.unit_price, 2) < 0 THEN -1 ELSE 1 END AS sgn,
          abs(round(il.quantity * il.unit_price, 2)) AS abs_g,
          il.discount_type,
          GREATEST(0, COALESCE(il.discount_value, 0)) AS disc_val
        FROM public.invoice_lines il
        WHERE il.invoice_id = p_invoice_id
          AND COALESCE(il.line_type, 'item') = 'item'
      ),
      net_lines AS (
        SELECT
          rate,
          round(
            g_ht - round(
              sgn * CASE
                WHEN discount_type = 'percent' AND disc_val > 0 THEN round(abs_g * LEAST(100, disc_val) / 100.0, 2)
                WHEN discount_type = 'amount' AND disc_val > 0 THEN LEAST(abs_g, round(disc_val, 2))
                ELSE 0
              END,
              2
            ),
            2
          ) AS net_ht
        FROM calc_lines
      )
      SELECT rate, round(SUM(net_ht), 2) AS bucket_base
      FROM net_lines
      GROUP BY rate
      ORDER BY rate DESC
    LOOP
      DECLARE
        v_alloc numeric := 0;
        v_taxable numeric := 0;
      BEGIN
        IF v_abs_sub > 0 AND v_global_disc <> 0 THEN
          v_alloc := round(v_global_disc * abs(r.bucket_base) / v_abs_sub, 2);
          IF r.rate = v_largest_rate THEN
            v_alloc := round(v_alloc + v_residual, 2);
          END IF;
        END IF;
        v_taxable := round(r.bucket_base - v_alloc, 2);
        v_total_vat := round(v_total_vat + round(v_taxable * r.rate / 100.0, 2), 2);
      END;
    END LOOP;
  END IF;

  RETURN QUERY SELECT
    v_gross,
    v_line_disc,
    v_sub,
    v_global_disc,
    v_total_ht,
    v_total_vat,
    round(v_total_ht + v_total_vat, 2);
END;
$$;

REVOKE ALL ON FUNCTION public.compute_invoice_totals_server(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_invoice_totals_server(uuid) TO authenticated, service_role;

-- ============================================================================
-- 6. Snapshot légal enrichi (line_type, footer_note, iban/bic/bank_account_holder)
--    + protection d'inaltérabilité sur footer_note
-- ============================================================================
CREATE OR REPLACE FUNCTION public.freeze_invoice_legal_snapshot()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_comp record;
  v_client record;
  v_lines jsonb;
  v_totals record;
BEGIN
  IF NEW.type::text = 'purchase' THEN
    RETURN NEW;
  END IF;

  IF NEW.status <> 'draft' AND (OLD IS NULL OR OLD.status = 'draft' OR NEW.legal_snapshot IS NULL) THEN
    SELECT * INTO v_comp FROM public.companies WHERE id = NEW.company_id;
    SELECT * INTO v_client FROM public.clients WHERE id = NEW.client_id;
    SELECT * INTO v_totals FROM public.compute_invoice_totals_server(NEW.id);

    SELECT COALESCE(jsonb_agg(
      jsonb_build_object(
        'id', t.id,
        'line_type', t.line_type,
        'description', t.description,
        'quantity', t.quantity,
        'unit_price', t.unit_price,
        'nature', t.nature,
        'position', t.position,
        'vat_rate', t.vat_rate,
        'discount_type', t.discount_type,
        'discount_value', t.discount_value,
        'gross_ht', t.gross_ht,
        'discount_ht', t.discount_ht,
        'total_ht', t.net_ht,
        'total_vat', CASE WHEN t.line_type = 'item' THEN round(t.net_ht * t.vat_rate / 100.0, 2) ELSE 0 END,
        'total_ttc', CASE WHEN t.line_type = 'item' THEN round(t.net_ht * (1 + t.vat_rate / 100.0), 2) ELSE 0 END
      ) ORDER BY t.position
    ), '[]'::jsonb)
    INTO v_lines
    FROM (
      SELECT
        il.id,
        COALESCE(il.line_type, 'item') AS line_type,
        il.description,
        CASE WHEN COALESCE(il.line_type, 'item') = 'item' THEN il.quantity ELSE 0 END AS quantity,
        CASE WHEN COALESCE(il.line_type, 'item') = 'item' THEN il.unit_price ELSE 0 END AS unit_price,
        il.nature,
        il.position,
        CASE
          WHEN COALESCE(il.line_type, 'item') <> 'item' THEN 0
          WHEN v_comp.vat_regime = 'franchise' THEN 0
          ELSE COALESCE(il.vat_rate, 20)
        END AS vat_rate,
        CASE WHEN COALESCE(il.line_type, 'item') = 'item' THEN il.discount_type ELSE NULL END AS discount_type,
        CASE WHEN COALESCE(il.line_type, 'item') = 'item' THEN GREATEST(0, COALESCE(il.discount_value, 0)) ELSE 0 END AS discount_value,
        CASE WHEN COALESCE(il.line_type, 'item') = 'item' THEN round(il.quantity * il.unit_price, 2) ELSE 0 END AS gross_ht,
        CASE
          WHEN COALESCE(il.line_type, 'item') <> 'item' THEN 0
          ELSE round(
            (CASE WHEN round(il.quantity * il.unit_price, 2) < 0 THEN -1 ELSE 1 END) *
            CASE
              WHEN il.discount_type = 'percent' AND COALESCE(il.discount_value, 0) > 0
                THEN round(abs(round(il.quantity * il.unit_price, 2)) * LEAST(100, il.discount_value) / 100.0, 2)
              WHEN il.discount_type = 'amount' AND COALESCE(il.discount_value, 0) > 0
                THEN LEAST(abs(round(il.quantity * il.unit_price, 2)), round(il.discount_value, 2))
              ELSE 0
            END,
            2
          )
        END AS discount_ht,
        CASE
          WHEN COALESCE(il.line_type, 'item') <> 'item' THEN 0
          ELSE round(
            round(il.quantity * il.unit_price, 2) -
            round(
              (CASE WHEN round(il.quantity * il.unit_price, 2) < 0 THEN -1 ELSE 1 END) *
              CASE
                WHEN il.discount_type = 'percent' AND COALESCE(il.discount_value, 0) > 0
                  THEN round(abs(round(il.quantity * il.unit_price, 2)) * LEAST(100, il.discount_value) / 100.0, 2)
                WHEN il.discount_type = 'amount' AND COALESCE(il.discount_value, 0) > 0
                  THEN LEAST(abs(round(il.quantity * il.unit_price, 2)), round(il.discount_value, 2))
                ELSE 0
              END,
              2
            ),
            2
          )
        END AS net_ht
      FROM public.invoice_lines il
      WHERE il.invoice_id = NEW.id
    ) t;

    NEW.legal_snapshot := jsonb_build_object(
      'frozen_at', clock_timestamp(),
      'invoice_number', NEW.number,
      'issue_date', NEW.issue_date,
      'due_date', NEW.due_date,
      'payment_terms', NEW.payment_terms,
      'footer_note', NEW.footer_note,
      'discount', jsonb_build_object(
        'type', NEW.discount_type,
        'value', COALESCE(NEW.discount_value, 0),
        'amount_ht', COALESCE(v_totals.global_discount_ht, 0)
      ),
      'seller', jsonb_build_object(
        'id', v_comp.id,
        'legal_name', v_comp.legal_name,
        'commercial_name', v_comp.commercial_name,
        'siret', v_comp.siret,
        'siren', v_comp.siren,
        'vat_number', CASE
          WHEN v_comp.vat_regime = 'vat' THEN NULLIF(btrim(v_comp.vat_number), '')
          ELSE NULL
        END,
        'address', v_comp.address,
        'postal_code', v_comp.postal_code,
        'city', v_comp.city,
        'structure', v_comp.structure,
        'vat_regime', v_comp.vat_regime,
        'activity_type', v_comp.activity_type,
        'logo_url', v_comp.logo_url,
        'accent_color', v_comp.accent_color,
        'invoice_footer', v_comp.invoice_footer,
        'iban', NULLIF(btrim(v_comp.iban), ''),
        'bic', NULLIF(btrim(v_comp.bic), ''),
        'bank_account_holder', NULLIF(btrim(v_comp.bank_account_holder), ''),
        'penalty_mention', 'Pénalités de retard : trois fois le taux d''intérêt légal. Indemnité forfaitaire de recouvrement : 40 €.',
        'vat_mention', CASE
          WHEN v_comp.vat_regime = 'franchise' THEN 'TVA non applicable, art. 293 B du CGI'
          WHEN v_comp.vat_regime = 'vat' AND v_comp.vat_option = 'debits' THEN 'Option pour le paiement de la taxe d''après les débits'
          ELSE NULL
        END,
        'payment_terms', NEW.payment_terms
      ),
      'buyer', jsonb_build_object(
        'id', v_client.id,
        'name', v_client.name,
        'type', v_client.type,
        'siren', v_client.siren,
        'siret', v_client.siret,
        'vat_number', v_client.vat_number,
        'address', v_client.address,
        'postal_code', v_client.postal_code,
        'city', v_client.city
      ),
      'lines', v_lines,
      'totals', jsonb_build_object(
        'gross_ht', COALESCE(v_totals.gross_ht, NEW.total_ht),
        'line_discounts_ht', COALESCE(v_totals.line_discounts_ht, 0),
        'subtotal_ht_before_global_discount', COALESCE(v_totals.subtotal_ht_before_global_discount, NEW.total_ht),
        'global_discount_ht', COALESCE(v_totals.global_discount_ht, 0),
        'total_ht', NEW.total_ht,
        'total_vat', NEW.total_vat,
        'total_ttc', NEW.total_ttc
      )
    );
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.check_invoice_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('app.bypass_invoice_lock', true) = 'on' THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'draft' AND NEW.status <> 'draft'
     AND COALESCE(current_setting('app.emitting_invoice', true), '') <> 'on' THEN
    RAISE EXCEPTION 'L''émission d''une facture doit obligatoirement passer par la fonction emit_invoice.'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.status <> 'draft' THEN
    IF NEW.status = 'draft' THEN
      RAISE EXCEPTION 'Inaltérabilité fiscale : une facture émise ne peut pas redevenir un brouillon.'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.company_id IS DISTINCT FROM OLD.company_id
       OR NEW.client_id IS DISTINCT FROM OLD.client_id
       OR NEW.quote_id IS DISTINCT FROM OLD.quote_id
       OR NEW.number IS DISTINCT FROM OLD.number
       OR NEW.type IS DISTINCT FROM OLD.type
       OR NEW.issue_date IS DISTINCT FROM OLD.issue_date
       OR NEW.due_date IS DISTINCT FROM OLD.due_date
       OR NEW.payment_terms IS DISTINCT FROM OLD.payment_terms
       OR NEW.total_ht IS DISTINCT FROM OLD.total_ht
       OR NEW.total_vat IS DISTINCT FROM OLD.total_vat
       OR NEW.total_ttc IS DISTINCT FROM OLD.total_ttc
       OR NEW.note IS DISTINCT FROM OLD.note
       OR NEW.footer_note IS DISTINCT FROM OLD.footer_note
       OR NEW.credited_invoice_id IS DISTINCT FROM OLD.credited_invoice_id
       OR NEW.public_token IS DISTINCT FROM OLD.public_token
       OR NEW.legal_snapshot IS DISTINCT FROM OLD.legal_snapshot
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NEW.pa_submission_choice IS DISTINCT FROM OLD.pa_submission_choice
       OR (OLD.signature_data IS NOT NULL AND NEW.signature_data IS DISTINCT FROM OLD.signature_data)
    THEN
      RAISE EXCEPTION 'Inaltérabilité fiscale : modification interdite sur une facture émise en dehors des colonnes autorisées en liste blanche.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- ============================================================================
-- 7. Mise à jour de get_public_document (footer_note, line_type, RIB)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_public_document(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uuid uuid;
  v_result jsonb;
BEGIN
  BEGIN
    v_uuid := p_token::uuid;
  EXCEPTION WHEN others THEN
    RETURN NULL;
  END;

  SELECT jsonb_build_object(
    'type', 'quote',
    'id', q.id,
    'number', q.number,
    'status', q.status,
    'issue_date', q.issue_date,
    'due_or_validity_date', q.validity_date,
    'payment_terms', q.payment_terms,
    'discount_type', q.discount_type,
    'discount_value', COALESCE(q.discount_value, 0),
    'total_ht', q.total_ht,
    'total_vat', q.total_vat,
    'total_ttc', q.total_ttc,
    'note', q.note,
    'footer_note', q.footer_note,
    'stripe_payment_link', NULL,
    'signature_data', q.signature_data,
    'company', jsonb_build_object(
      'legal_name', co.legal_name,
      'commercial_name', co.commercial_name,
      'siret', co.siret,
      'address', co.address,
      'postal_code', co.postal_code,
      'city', co.city,
      'vat_number', co.vat_number,
      'logo_url', co.logo_url,
      'invoice_footer', co.invoice_footer,
      'accent_color', co.accent_color,
      'vat_regime', co.vat_regime,
      'iban', co.iban,
      'bic', co.bic,
      'bank_account_holder', co.bank_account_holder,
      'user_id', co.user_id,
      'stripe_connect_account_id', co.stripe_connect_account_id,
      'plan', COALESCE(pr.plan::text, 'starter')
    ),
    'client', jsonb_build_object(
      'name', cl.name,
      'email', cl.email,
      'address', cl.address,
      'postal_code', cl.postal_code,
      'city', cl.city,
      'siret', cl.siret
    ),
    'lines', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'line_type', COALESCE(l.line_type, 'item'),
        'description', l.description,
        'quantity', l.quantity,
        'unit_price', l.unit_price,
        'vat_rate', l.vat_rate,
        'discount_type', l.discount_type,
        'discount_value', COALESCE(l.discount_value, 0),
        'nature', l.nature
      ) ORDER BY l.position)
      FROM public.quote_lines l WHERE l.quote_id = q.id
    ), '[]'::jsonb)
  )
  INTO v_result
  FROM public.quotes q
  JOIN public.companies co ON co.id = q.company_id
  LEFT JOIN public.clients cl ON cl.id = q.client_id
  LEFT JOIN public.profiles pr ON pr.id = co.user_id
  WHERE q.public_token = v_uuid OR q.id = v_uuid
  LIMIT 1;

  IF v_result IS NOT NULL THEN
    RETURN v_result;
  END IF;

  SELECT jsonb_build_object(
    'type', 'invoice',
    'id', i.id,
    'number', i.number,
    'status', i.status,
    'issue_date', i.issue_date,
    'due_or_validity_date', i.due_date,
    'payment_terms', i.payment_terms,
    'discount_type', i.discount_type,
    'discount_value', COALESCE(i.discount_value, 0),
    'total_ht', i.total_ht,
    'total_vat', i.total_vat,
    'total_ttc', i.total_ttc,
    'note', i.note,
    'footer_note', i.footer_note,
    'stripe_payment_link', i.stripe_payment_link,
    'signature_data', i.signature_data,
    'company', jsonb_build_object(
      'legal_name', COALESCE(i.legal_snapshot->'seller'->>'legal_name', co.legal_name),
      'commercial_name', COALESCE(i.legal_snapshot->'seller'->>'commercial_name', co.commercial_name),
      'siret', COALESCE(i.legal_snapshot->'seller'->>'siret', co.siret),
      'address', COALESCE(i.legal_snapshot->'seller'->>'address', co.address),
      'postal_code', COALESCE(i.legal_snapshot->'seller'->>'postal_code', co.postal_code),
      'city', COALESCE(i.legal_snapshot->'seller'->>'city', co.city),
      'vat_number', COALESCE(i.legal_snapshot->'seller'->>'vat_number', co.vat_number),
      'logo_url', COALESCE(i.legal_snapshot->'seller'->>'logo_url', co.logo_url),
      'invoice_footer', COALESCE(i.legal_snapshot->'seller'->>'invoice_footer', co.invoice_footer),
      'accent_color', COALESCE(i.legal_snapshot->'seller'->>'accent_color', co.accent_color),
      'vat_regime', COALESCE(i.legal_snapshot->'seller'->>'vat_regime', co.vat_regime::text),
      'iban', COALESCE(i.legal_snapshot->'seller'->>'iban', co.iban),
      'bic', COALESCE(i.legal_snapshot->'seller'->>'bic', co.bic),
      'bank_account_holder', COALESCE(i.legal_snapshot->'seller'->>'bank_account_holder', co.bank_account_holder),
      'user_id', co.user_id,
      'stripe_connect_account_id', co.stripe_connect_account_id,
      'plan', COALESCE(pr.plan::text, 'starter')
    ),
    'client', jsonb_build_object(
      'name', cl.name,
      'email', cl.email,
      'address', cl.address,
      'postal_code', cl.postal_code,
      'city', cl.city,
      'siret', cl.siret
    ),
    'lines', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'line_type', COALESCE(l.line_type, 'item'),
        'description', l.description,
        'quantity', l.quantity,
        'unit_price', l.unit_price,
        'vat_rate', l.vat_rate,
        'discount_type', l.discount_type,
        'discount_value', COALESCE(l.discount_value, 0),
        'nature', l.nature
      ) ORDER BY l.position)
      FROM public.invoice_lines l WHERE l.invoice_id = i.id
    ), '[]'::jsonb)
  )
  INTO v_result
  FROM public.invoices i
  JOIN public.companies co ON co.id = i.company_id
  LEFT JOIN public.clients cl ON cl.id = i.client_id
  LEFT JOIN public.profiles pr ON pr.id = co.user_id
  WHERE i.public_token = v_uuid OR i.id = v_uuid
  LIMIT 1;

  RETURN v_result;
END;
$function$;
