-- ---------------------------------------------------------------------------
-- Plantilla personalizada de Taller Wolf (dic 2026).
-- 1) Íconos nuevos para links: calendario y documento (espejo de
--    packages/lib/src/link-icons.ts).
-- 2) Theme «Taller Wolf» (layout 'wolf'): solo lo usan los perfiles a los que
--    se les asigne; las demás plantillas no cambian.
-- Aplicar a mano en Supabase (deploy/update.sh no corre migraciones).
-- ---------------------------------------------------------------------------

alter table profile_links drop constraint if exists profile_links_icon_check;
alter table profile_links add constraint profile_links_icon_check check (
  icon is null or icon in (
    'instagram', 'facebook', 'tiktok', 'youtube', 'linkedin', 'whatsapp',
    'reviews', 'phone', 'email', 'maps', 'mercadolibre', 'shopping',
    'calendar', 'document'
  )
);

insert into themes (slug, name, config)
select 'taller_wolf', 'Taller Wolf',
  '{"layout":"wolf","background":"dark","primary_color":"#FFFFFF","accent_color":"#E11D2E","font":"inter","border_radius":"md"}'::jsonb
where not exists (select 1 from themes where slug = 'taller_wolf');
