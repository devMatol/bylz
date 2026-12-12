-- Reconstituée depuis l'état du schéma de prod (statements = NULL dans supabase_migrations.schema_migrations)
-- Lot 22 : colonne vat_number sur public.companies et inclusion dans freeze_invoice_legal_snapshot().

ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS vat_number text;

CREATE OR REPLACE FUNCTION public.freeze_invoice_legal_snapshot()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_comp record;
  v_client record;
  v_lines jsonb;
BEGIN
  -- Une facture fournisseur reçue (type = 'purchase') porte déjà les mentions légales du fournisseur.
  IF NEW.type::text = 'purchase' THEN
    RETURN NEW;
  END IF;

  IF NEW.status <> 'draft' AND (OLD IS NULL OR OLD.status = 'draft' OR NEW.legal_snapshot IS NULL) THEN
    SELECT * INTO v_comp FROM public.companies WHERE id = NEW.company_id;
    SELECT * INTO v_client FROM public.clients WHERE id = NEW.client_id;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', il.id,
      'description', il.description,
      'quantity', il.quantity,
      'unit_price', il.unit_price,
      'nature', il.nature,
      'position', il.position,
      'vat_rate', COALESCE(il.vat_rate, 0),
      'total_ht', round(il.quantity * il.unit_price, 2),
      'total_vat', round(round(il.quantity * il.unit_price, 2) * COALESCE(il.vat_rate, 0) / 100.0, 2),
      'total_ttc', round(round(il.quantity * il.unit_price, 2) * (1 + COALESCE(il.vat_rate, 0) / 100.0), 2)
    ) ORDER BY il.position), '[]'::jsonb)
    INTO v_lines
    FROM public.invoice_lines il
    WHERE il.invoice_id = NEW.id;

    NEW.legal_snapshot := jsonb_build_object(
      'frozen_at', clock_timestamp(),
      'invoice_number', NEW.number,
      'issue_date', NEW.issue_date,
      'due_date', NEW.due_date,
      'payment_terms', NEW.payment_terms,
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
        'address', v_client.address
      ),
      'lines', v_lines,
      'totals', jsonb_build_object(
        'total_ht', NEW.total_ht,
        'total_vat', NEW.total_vat,
        'total_ttc', NEW.total_ttc
      )
    );
  END IF;

  RETURN NEW;
END;
$function$;
