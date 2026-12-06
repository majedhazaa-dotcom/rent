-- Align properties_source_type_check with UI & SQLite valid source_type values

ALTER TABLE public.properties DROP CONSTRAINT IF EXISTS properties_source_type_check;
ALTER TABLE public.properties
  ADD CONSTRAINT properties_source_type_check
  CHECK (source_type IN ('direct_office', 'direct_owner', 'cooperating_office', 'external_broker'));
