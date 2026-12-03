-- Rollback of 0003_que_tan_dominicano (run with: npm run db:rollback -- 0003_que_tan_dominicano). A JSON backup is
-- written first. Removes the trivia game from the catalog with its runs, sessions, achievements and question bank,
-- and the arcade_runs.state column. El Tapón runs are not touched.
UPDATE "announcements" SET "game_id" = NULL WHERE "game_id" = 'que-tan-dominicano';
DELETE FROM "user_achievements" WHERE "game_id" = 'que-tan-dominicano';
DELETE FROM "game_sessions" WHERE "game_id" = 'que-tan-dominicano';
DELETE FROM "arcade_runs" WHERE "game_id" = 'que-tan-dominicano';
DROP TABLE IF EXISTS "trivia_questions";
ALTER TABLE "arcade_runs" DROP COLUMN IF EXISTS "state";
DELETE FROM "games" WHERE "id" = 'que-tan-dominicano';
