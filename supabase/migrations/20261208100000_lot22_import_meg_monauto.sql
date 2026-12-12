-- Reconstituée depuis l'état du schéma de prod (statements = NULL dans supabase_migrations.schema_migrations)
-- Lot 22 : colonne source_pdf_path sur public.invoices pour l'import MEG MON AUTO.

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS source_pdf_path text;
