-- T10.5 · Migración 046: un nombre sin caracteres que lo falseen, se escriba por donde se escriba (ADR 0096).
--
-- El nombre y el del negocio los ve gente que aún no conoce a esa persona: quien escribe un código de invitación lee quién le invita antes de
-- aceptar. El alta (`complete_onboarding`, 007) ya rechaza los caracteres de control y los que cambian el sentido de la lectura (U+202E hace que
-- «Ana» se pinte al revés, o esconde parte del texto), pero un `PATCH` a `profiles` los volvía a meter y el del negocio no los miraba nadie.
-- La lista es la misma del alta.
alter table public.profiles
  add constraint profiles_full_name_no_control
  check (full_name !~ '[[:cntrl:]\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]');
alter table public.professional_profiles
  add constraint professional_profiles_business_name_no_control
  check (business_name !~ '[[:cntrl:]\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]');
