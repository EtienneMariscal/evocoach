-- Lo que enseñan las pantallas en la revisión de accesibilidad (T10.1): el profesional `pro-e` y su cliente `cli-e` de la semilla, con datos en todo y con
-- nombres largos, que son los que rompen una pantalla con la letra grande. `audit.ts` lo ejecuta detrás de `harness.psql` y `pair_data.psql`, en una sola
-- transacción y solo contra la base local del CI.
-- El check-in por responder de la semilla pasa a ser el de ayer: solo cabe uno por día y `seed_pair` trae el de hoy.
with seeded as (delete from public.checkins where id = 'e3000000-0000-4000-8000-000000000001' returning *)
insert into public.checkins (id, client_id, professional_id, template_id, due_on)
select id, client_id, professional_id, template_id, due_on - 1 from seeded;
select pg_temp.seed_pair(1, '14141414-1414-4414-8414-141414141414', '41414141-4141-4141-8141-414141414141');

update public.profiles set full_name = 'María del Carmen Fernández-Villaverde' where id = '41414141-4141-4141-8141-414141414141';
update public.foods set name = 'Yogur griego natural desnatado sin azúcares añadidos' where id = pg_temp.id('a1', 1);
update public.exercises set name = 'Peso muerto rumano con mancuernas' where id = pg_temp.id('a2', 1);
update public.plans set name = 'Volumen de invierno, segunda fase', kcal_target = 2400, protein_target_g = 160, carbs_target_g = 280, fat_target_g = 70
where id = pg_temp.id('31', 1);
insert into public.diet_meal_items (meal_id, position, food_id, quantity_g) values (pg_temp.id('51', 1), 1, pg_temp.id('a1', 1), 125.5);

-- El entreno en curso empezó hace más de 24 h, que es donde se para su reloj (ADR 0110): si cambia cada segundo, Android no llega a dar el árbol de la pantalla.
update public.workout_logs set started_at = now() - interval '25 hours' where id = pg_temp.id('b3', 1);

-- Una invitación por usar, un recordatorio de id conocido y otra foto para comparar.
insert into public.invitations (professional_id, code) values ('14141414-1414-4414-8414-141414141414', 'JKMN6789');
insert into public.reminders (id, user_id, kind, local_time, weekdays)
values (pg_temp.id('d1', 1), '41414141-4141-4141-8141-414141414141', 'workout', '19:30', array[1, 3, 5]::smallint[]);

select pg_temp.act_as('41414141-4141-4141-8141-414141414141');
insert into public.progress_photos (id, client_id, local_date, pose, storage_path, width, height, size_bytes)
values (pg_temp.id('c2', 1), '41414141-4141-4141-8141-414141414141', current_date - 30, 'front', '41414141-4141-4141-8141-414141414141/' || pg_temp.id('c2', 1) || '.jpg', 1200, 1600, 1000);
insert into public.body_measurements (id, client_id, local_date, type, value, client_updated_at)
select gen_random_uuid(), '41414141-4141-4141-8141-414141414141', current_date - n * 3, 'weight', 74.35 + n * 0.4, now() from generate_series(1, 12) as n;
insert into public.body_measurements (id, client_id, local_date, type, value, client_updated_at)
select gen_random_uuid(), '41414141-4141-4141-8141-414141414141', current_date - n * 7, 'waist', 82 + n, now() from generate_series(0, 3) as n;
-- Un entreno terminado la semana pasada: el historial y la «última vez».
insert into public.workout_logs (id, client_id, plan_id, plan_day_id, local_date, started_at, finished_at, status, client_updated_at)
values (pg_temp.id('b6', 1), '41414141-4141-4141-8141-414141414141', pg_temp.id('32', 1), pg_temp.id('42', 1), current_date - 7, now() - interval '7 days 1 hour', now() - interval '7 days', 'completed', now());
insert into public.workout_set_logs (id, workout_log_id, client_id, routine_exercise_id, set_index, reps, weight_kg, client_updated_at)
select gen_random_uuid(), pg_temp.id('b6', 1), '41414141-4141-4141-8141-414141414141', pg_temp.id('61', 1), n, 10, 57.5, now() from generate_series(1, 3) as n;
select pg_temp.act_reset();

-- Un aviso para todas las cuentas, arriba de «Hoy» y del panel (ADR 0115).
select private.announce('Cambian los términos de uso desde el 1 de marzo', E'Hemos aclarado qué pasa con tus datos si tu profesional deja de usar la app.\n\nSi no estás de acuerdo, puedes borrar tu cuenta.', 'terms');

-- `pro-c`: una cuenta que se está borrando, para la única pantalla que le queda.
update public.profiles set role = 'professional', full_name = 'Nuria Salas', onboarding_completed_at = now() where id = '12121212-1212-4212-8212-121212121212';
insert into public.professional_profiles (user_id, specialties) values ('12121212-1212-4212-8212-121212121212', array['nutrition']::public.specialty[]);
insert into public.deletion_requests (user_id) values ('12121212-1212-4212-8212-121212121212');

select private.run_client_activity_job();
