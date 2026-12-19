-- Cor dos botões da área de membros, escolhida pelo criador. Nula = amarelo
-- padrão da Vippin. Só `#rrggbb` minúsculo (o app normaliza antes de salvar).
alter table public.member_areas
  add column if not exists button_color text;

alter table public.member_areas
  drop constraint if exists member_areas_button_color_format;
alter table public.member_areas
  add constraint member_areas_button_color_format
  check (button_color is null or button_color ~ '^#[0-9a-f]{6}$');
