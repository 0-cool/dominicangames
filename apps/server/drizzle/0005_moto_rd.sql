-- DominicanGames 0005: Moto RD goes live (fourth title, 2D motorbike physics). Adds each account's garage and
-- publishes the catalog entry (it was a "Próximamente" concept). Runs use arcade_runs (state.levelId / config).
-- Reversible: drizzle/rollback/0005_moto_rd.down.sql (a JSON backup is written before migrating).
CREATE TABLE "moto_garages" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"coins" integer DEFAULT 0 NOT NULL,
	"earned" integer DEFAULT 0 NOT NULL,
	"bike" varchar(20) DEFAULT 'pasola' NOT NULL,
	"bikes" jsonb DEFAULT '["pasola"]'::jsonb NOT NULL,
	"upgrades" jsonb DEFAULT '{"motor":0,"suspension":0,"gomas":0}'::jsonb NOT NULL,
	"paint" varchar(20) DEFAULT 'rojo' NOT NULL,
	"paints" jsonb DEFAULT '["rojo","azul"]'::jsonb NOT NULL,
	"first_upgrade_at" timestamp with time zone,
	"maxed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "moto_garages" ADD CONSTRAINT "moto_garages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
UPDATE "games" SET
  "tagline" = 'Acrobacias, lomas y contrarreloj en motor por toda la República Dominicana.',
  "description" = 'Súbete a tu pasola y recorre el país en 2D con física de verdad: el Malecón, las lomas de Jarabacoa, las playas de Samaná, las dunas de Baní, Constanza, las calles de Santiago, la costa de Barahona y la subida al Pico Duarte. Acelera, inclínate, haz mortales y caballitos, recoge monedas, gana estrellas y mejora tu motor en el taller. Contrarreloj con ranking por ruta. Juega gratis en PC, con o sin cuenta.',
  "status" = 'published',
  "sort_order" = 4,
  "categories" = '["Carreras","Motociclismo","Acrobacias","Física"]'::jsonb,
  "platforms" = '["PC · Navegador web"]'::jsonb,
  "release_label" = 'Gratis · Nuevo',
  "launch_path" = '/juegos/moto-rd/jugar',
  "cover_image" = '/img/games/moto-rd/cover.jpg',
  "hero_image" = '/img/games/moto-rd/hero.jpg',
  "screenshots" = '[{"src": "/img/games/moto-rd/shot-malecon.jpg", "alt": "El Malecón de Santo Domingo"}, {"src": "/img/games/moto-rd/shot-jarabacoa.jpg", "alt": "Lomas de Jarabacoa"}, {"src": "/img/games/moto-rd/shot-mortal.jpg", "alt": "Un mortal en las dunas de Baní"}, {"src": "/img/games/moto-rd/shot-santiago.jpg", "alt": "Calles de Santiago"}, {"src": "/img/games/moto-rd/shot-taller.jpg", "alt": "El taller"}, {"src": "/img/games/moto-rd/shot-niveles.jpg", "alt": "Las ocho rutas"}]'::jsonb,
  "guest_play" = true,
  "updated_at" = now()
WHERE "id" = 'moto-rd' AND "status" = 'coming_soon';
