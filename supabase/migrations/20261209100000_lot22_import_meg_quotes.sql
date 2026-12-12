-- Reconstituée depuis l'état du schéma de prod (statements = NULL dans supabase_migrations.schema_migrations)
-- Lot 22 : colonne source_pdf_path sur public.quotes pour l'import des devis MEG.

ALTER TABLE public.quotes
  ADD COLUMN IF NOT EXISTS source_pdf_path text;
