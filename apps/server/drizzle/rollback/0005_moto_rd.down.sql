-- Rollback of 0005_moto_rd (npm run db:rollback -- 0005_moto_rd). A JSON backup is written first.
-- Removes the garages, Moto RD runs, sessions and achievements, and puts the catalog entry back to "Próximamente".
DELETE FROM "user_achievements" WHERE "game_id" = 'moto-rd';
DELETE FROM "game_sessions" WHERE "game_id" = 'moto-rd';
DELETE FROM "arcade_runs" WHERE "game_id" = 'moto-rd';
DROP TABLE IF EXISTS "moto_garages";
UPDATE "games" SET
  "tagline" = 'Carreras y retos en motor.',
  "description" = 'Concepto en desarrollo: carreras de motor, acrobacias y retos de habilidad inspirados en la cultura motorizada dominicana.',
  "status" = 'coming_soon',
  "sort_order" = 10,
  "categories" = '["Carreras", "Motociclismo", "Retos"]'::jsonb,
  "platforms" = '[]'::jsonb,
  "release_label" = 'Próximamente',
  "launch_path" = NULL,
  "cover_image" = NULL,
  "hero_image" = NULL,
  "screenshots" = '[]'::jsonb,
  "guest_play" = false,
  "updated_at" = now()
WHERE "id" = 'moto-rd';
