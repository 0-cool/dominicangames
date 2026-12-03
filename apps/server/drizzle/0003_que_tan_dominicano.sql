-- DominicanGames 0003: ¿Qué tan dominicano eres? (third title, survival trivia). Adds the question bank, a state
-- column for turn-based arcade runs and the catalog entry. Questions are seeded by the server at start-up from
-- games/que-tan-dominicano/questions.json (new ids only, admin edits are kept). Reversible:
-- drizzle/rollback/0003_que_tan_dominicano.down.sql (a JSON backup is written before migrating).
CREATE TABLE "trivia_questions" (
	"id" varchar(40) PRIMARY KEY NOT NULL,
	"category" varchar(24) NOT NULL,
	"difficulty" varchar(12) NOT NULL,
	"question" text NOT NULL,
	"options" jsonb NOT NULL,
	"answer_index" integer NOT NULL,
	"explanation" text NOT NULL,
	"source_url" varchar(500) NOT NULL,
	"source_title" varchar(200) NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "arcade_runs" ADD COLUMN "state" jsonb;--> statement-breakpoint
CREATE INDEX "trivia_questions_active_idx" ON "trivia_questions" USING btree ("active","difficulty");
--> statement-breakpoint
INSERT INTO "games" ("id","title","tagline","description","status","featured","sort_order","categories","platforms","developer","publisher","release_label","launch_path","cover_image","hero_image","screenshots","theme","guest_play") VALUES
('que-tan-dominicano','¿Qué tan dominicano eres?','Una respuesta incorrecta y termina tu partida.',
 'Demuestra cuánto sabes de República Dominicana. Responde correctamente, supera tus propios récords y demuestra que eres un verdadero dominicano. Gastronomía, expresiones, música, deportes, geografía, tradiciones, vida cotidiana e historia: más de 200 preguntas con su explicación y su fuente. Juega gratis, con o sin cuenta.',
 'published',false,3,'["Trivia","Cultura","Educativo"]'::jsonb,'["PC · Navegador web","Móvil · Navegador web"]'::jsonb,'DominicanGames','DominicanGames',
 'Gratis · Nuevo','/juegos/que-tan-dominicano/jugar','/img/games/que-tan-dominicano/cover.jpg','/img/games/que-tan-dominicano/hero.jpg',
 '[{"src": "/img/games/que-tan-dominicano/shot-intro.jpg", "alt": "Pantalla de inicio"}, {"src": "/img/games/que-tan-dominicano/shot-pregunta.jpg", "alt": "Una pregunta de gastronomía"}, {"src": "/img/games/que-tan-dominicano/shot-correcta.jpg", "alt": "Respuesta correcta con su explicación"}, {"src": "/img/games/que-tan-dominicano/shot-resultado.jpg", "alt": "Resultado de la partida"}]'::jsonb,
 '{"accent":"#e8364f","accent2":"#2f6fde","art":"trivia"}'::jsonb,true)
ON CONFLICT ("id") DO NOTHING;
