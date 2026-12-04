-- ---------------------------------------------------------------------------
-- Rediseño premium de la tarjeta pública (dic 2026): acentos de las variantes
-- base. Solo cambia un theme si todavía tiene el color de fábrica, para no
-- pisar ajustes hechos desde apps/admin. Dark (#22D3EE) y Corporate (#2563EB)
-- ya coinciden con la nueva paleta.
-- Aplicar a mano en Supabase (deploy/update.sh no corre migraciones).
-- ---------------------------------------------------------------------------
update themes set config = config || '{"accent_color":"#6C5CE7"}'::jsonb
  where slug = 'minimal' and config->>'accent_color' = '#4F46E5';

update themes set config = config || '{"accent_color":"#B45309"}'::jsonb
  where slug = 'real_estate' and config->>'accent_color' = '#D4A373';
