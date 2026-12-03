-- DominicanGames 0004: ¿Qué tan dominicano eres? gains the Farándula category (the questions themselves are seeded by
-- the server from games/que-tan-dominicano/questions.json). Only updates the catalog text, and only if an
-- administrator has not edited it. Reversible: drizzle/rollback/0004_que_tan_dominicano_farandula.down.sql.
UPDATE "games" SET "description" = 'Demuestra cuánto sabes de República Dominicana. Responde correctamente, supera tus propios récords y demuestra que eres un verdadero dominicano. Gastronomía, expresiones, música, deportes, geografía, tradiciones, vida cotidiana, historia y farándula: más de 300 preguntas con su explicación y su fuente. Juega gratis, con o sin cuenta.', "updated_at" = now()
WHERE "id" = 'que-tan-dominicano' AND "description" = 'Demuestra cuánto sabes de República Dominicana. Responde correctamente, supera tus propios récords y demuestra que eres un verdadero dominicano. Gastronomía, expresiones, música, deportes, geografía, tradiciones, vida cotidiana e historia: más de 200 preguntas con su explicación y su fuente. Juega gratis, con o sin cuenta.';
--> statement-breakpoint
-- Re-applying after a rollback brings the seed questions of the category back.
UPDATE "trivia_questions" SET "active" = true WHERE "category" = 'farandula' AND "id" LIKE 'far-%';
