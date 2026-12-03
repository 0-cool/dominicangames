# ¿Qué tan dominicano eres?

Tercer juego de DominicanGames: trivia de supervivencia sobre República Dominicana. Cuatro opciones por pregunta,
una sola correcta; una respuesta incorrecta termina la partida. Ruta: `/juegos/que-tan-dominicano/jugar`
(se juega sin cuenta). Catálogo: migraciones `0003_que_tan_dominicano` y `0004_que_tan_dominicano_farandula`.

## 1. Reglas (packages/shared/src/trivia.ts → `TRIVIA_CONFIG`)

| Dificultad | Probabilidad | Puntos |
|---|---|---|
| Fácil | 35 % | 100 |
| Intermedio | 40 % | 200 |
| Experto | 25 % | 350 |

- Las probabilidades se renormalizan entre las dificultades que aún tienen preguntas disponibles.
- Bonos por racha, una sola vez por partida: 3 → +50, 5 → +100, 10 → +250, 20 → +500, 30 → +1.000.
- Nunca se repite una pregunta en la misma partida. Las preguntas de las 2 últimas partidas del jugador (cuenta, o
  invitado por IP con hash) solo se reutilizan cuando no queda ninguna otra. Se evita repetir la categoría anterior.
- Si se acaban las preguntas, la partida termina («¡Respondiste todas las preguntas disponibles!») y se guarda.
- «Terminar partida» cierra la partida y cuenta los puntos que lleva (la pregunta en pantalla se descarta).
- Clasificación por aciertos: 0–2 Turista perdido · 3–5 Dominicano en práctica · 6–10 Dominicano de corazón ·
  11–20 Dominicano auténtico · 21–30 Dominicano de pura cepa · 31–50 Leyenda dominicana · 51+ Patrimonio nacional.
- Ranking: mejor partida de cada jugador; empate → más aciertos → mejor racha → quien llegó primero.
  Periodos: global, últimos 7 días, hoy (hora de Santo Domingo). Las partidas sin puntos no entran.

Para cambiar probabilidades o puntos, edita `TRIVIA_CONFIG` (servidor y cliente leen el mismo valor) y corre las
pruebas.

## 2. Seguridad: el servidor es la autoridad

- El servidor elige cada pregunta, baraja las opciones (`crypto.randomInt`) y guarda la permutación en
  `arcade_runs.state`. El cliente recibe solo texto y opciones: nunca la respuesta, la explicación ni la fuente
  antes de responder.
- Cada partida tiene un secreto (solo se guarda su SHA-256). Cada respuesta indica el número de pregunta
  (`seq`) y su id; la fila se bloquea (`SELECT … FOR UPDATE`), así que doble clic, reintentos y respuestas viejas no
  cambian nada (el mismo envío devuelve la misma respuesta; otro distinto → 409).
- Partidas de cuenta: solo su dueño puede jugarlas. Límites por IP (inicio 30/min y 200/h, respuestas 120/min…).
- Los puntos, logros y rankings salen solo de partidas terminadas en el servidor (`status = 'verified'`).
- Recargar la página retoma la partida (`POST …/runs/:id/resume`, misma pregunta y mismo orden de opciones).

## 3. API

| Método | Ruta | |
|---|---|---|
| POST | `/api/arcade/que-tan-dominicano/runs` | nueva partida → `runId`, `secret`, primera pregunta |
| POST | `/api/arcade/que-tan-dominicano/runs/:id/answer` | `{secret, seq, questionId, choice}` |
| POST | `/api/arcade/que-tan-dominicano/runs/:id/resume` | `{secret}` |
| POST | `/api/arcade/que-tan-dominicano/runs/:id/end` | `{secret}` terminar partida |
| POST | `/api/arcade/que-tan-dominicano/runs/:id/name` | `{secret, guestName}` apodo de invitado (una vez) |
| GET | `/api/arcade/que-tan-dominicano/leaderboard?period=all\|week\|day` | |
| GET | `/api/arcade/que-tan-dominicano/me` | estadísticas del jugador con cuenta |
| GET/POST/PATCH | `/api/admin/trivia/questions[/:id]` | banco de preguntas (solo admin, auditado) |
| GET/PATCH | `/api/admin/trivia/runs[/:id]` | ocultar entradas del ranking (solo admin, auditado) |

## 4. Logros (suman Puntos DominicanGames; no hay un sistema de XP aparte)

Primer intento (10) · Calentando motores, 5 seguidas (15) · Buen dominicano, 10 seguidas (25) · De pura cepa,
20 seguidas (40) · Cerebro dominicano, 30 seguidas (60) · Experto en cultura, 10 de nivel Experto en total (30) ·
Sazón dominicano, 20 de Gastronomía en total (25) · Historia viva, 20 de Historia en total (25) · Melómano, 20 de
Música en total (25) · Farandulero, 20 de Farándula en total (25) · El que más sabe, superar tu propio récord (20).

## 5. Banco de preguntas

Archivo semilla: `apps/server/src/games/que-tan-dominicano/questions.json` (generado y revisado a mano). Al
arrancar, el servidor inserta las preguntas cuyo id no existe (`ON CONFLICT DO NOTHING`): las ediciones hechas en
Admin → Trivia se conservan. Las preguntas no se borran: se desactivan.

**324 preguntas verificadas** — fácil 57, intermedio 165, experto 102.

| Categoría | Preguntas |
|---|---|
| Gastronomía | 27 |
| Expresiones dominicanas | 46 |
| Música | 30 |
| Deportes | 37 |
| Geografía | 28 |
| Tradiciones | 27 |
| Vida cotidiana | 30 |
| Historia | 31 |
| Farándula | 68 |

La categoría **Farándula** (migración `0004_que_tan_dominicano_farandula`) cubre apodos, Premios Soberano, cine,
Miss Universo, realities y estrellas dominicanas. Solo usa hechos públicos y documentados: no incluye rumores ni
asuntos privados o judiciales de nadie.

Cada pregunta lleva explicación y una fuente pública real. Solo se escribieron preguntas sobre datos leídos en esas
páginas durante la investigación; lo que no se pudo confirmar se dejó fuera. Hay pocas fáciles (57): cuando se
agotan en una partida larga, el juego sigue con intermedias y expertas.

### Fuentes

- [Wikipedia — Dominican Spanish](https://en.wikipedia.org/wiki/Dominican_Spanish) — 48 preguntas
- [Wikipedia — Dominican Republic cuisine](https://en.wikipedia.org/wiki/Dominican_Republic_cuisine) — 27 preguntas
- [Wikipedia — Geography of the Dominican Republic](https://en.wikipedia.org/wiki/Geography_of_the_Dominican_Republic) — 20 preguntas
- [Wikipedia — Merengue music](https://en.wikipedia.org/wiki/Merengue_music) — 16 preguntas
- [El Nuevo Diario — ¿Cuáles son sus apodos?](https://elnuevodiario.com.do/presidentes-y-politicos-cuales-son-sus-apodos-ii/) — 13 preguntas
- [Wikipedia — Baseball in the Dominican Republic](https://en.wikipedia.org/wiki/Baseball_in_Dominican_Republic) — 10 preguntas
- [Wikipedia — Bachata (music)](https://en.wikipedia.org/wiki/Bachata_(music)) — 9 preguntas
- [Wikipedia — Dominican Professional Baseball League](https://en.wikipedia.org/wiki/Dominican_Professional_Baseball_League) — 9 preguntas
- [Wikipedia — Carnival in the Dominican Republic](https://en.wikipedia.org/wiki/Carnival_in_the_Dominican_Republic) — 9 preguntas
- [Diario Libre — Expresiones aplatanadas que solo entendemos los dominicanos](https://www.diariolibre.com/estilos/buena-vida/expresiones-aplatanadas-que-solo-entendemos-los-dominicanos-BH12153354) — 8 preguntas
- [Semana — El particular léxico en República Dominicana](https://www.semana.com/turismo/articulo/tips-para-viajeros-el-particular-lexico-en-republica-dominicana/202437/) — 7 preguntas
- [Revista Mercado — Las 10 películas dominicanas más taquilleras](https://revistamercado.do/actualidad/las-10-peliculas-dominicanas-que-mas-gente-llevaron-al-cine-el-ranking-de-perico-ripiao-a-lotoman/) — 7 preguntas
- [Wikipedia — Dominican Restoration War](https://en.wikipedia.org/wiki/Dominican_Restoration_War) — 5 preguntas
- [El Caribe — La peculiar jerga criolla](https://www.elcaribe.com.do/opiniones/la-peculiar-jerga-criolla-y-2/) — 4 preguntas
- [Acento — ¿Por qué se celebra el Día de la Altagracia?](https://acento.com.do/actualidad/por-que-se-celebra-el-dia-de-la-altagracia-si-no-es-la-patrona-oficial-del-pais-9605790.html) — 4 preguntas
- [Wikipedia — Juan Pablo Duarte](https://en.wikipedia.org/wiki/Juan_Pablo_Duarte) — 4 preguntas
- [Wikipedia — Dominican War of Independence](https://en.wikipedia.org/wiki/Dominican_War_of_Independence) — 4 preguntas
- [El Día — Historia de los Premios Soberano](https://eldia.com.do/historia-de-los-premios-soberano/) — 4 preguntas
- [Wikipedia — Amelia Vega](https://en.wikipedia.org/wiki/Amelia_Vega) — 4 preguntas
- [MLB.com — Hall of Famers born outside the United States](https://www.mlb.com/news/mlb-hall-of-famers-born-outside-the-united-states) — 3 preguntas
- [Wikipedia — Félix Sánchez (hurdler)](https://en.wikipedia.org/wiki/F%C3%A9lix_S%C3%A1nchez_(hurdler)) — 3 preguntas
- [Presidencia RD — Día Nacional del Larimar](https://presidencia.gob.do/noticias/gobierno-combina-la-cultura-y-el-arte-para-promover-la-piedra-de-larimar) — 3 preguntas
- [Acento — Nuestros símbolos nacionales](https://acento.com.do/cultura/nuestros-simbolos-nacionales-9385657.html) — 3 preguntas
- [El Caribe — El peculiar léxico que identifica a los dominicanos](https://www.elcaribe.com.do/opiniones/el-peculiar-lexico-que-identifica-los-dominicanos-2/) — 3 preguntas
- [Wikipedia — National Anthem of the Dominican Republic](https://en.wikipedia.org/wiki/National_Anthem_of_the_Dominican_Republic) — 3 preguntas
- [Wikipedia — Dominican dembow](https://en.wikipedia.org/wiki/Dominican_dembow) — 2 preguntas
- [MLB.com — Latino players in the Hall of Fame](https://www.mlb.com/news/latino-players-in-baseball-hall-of-fame) — 2 preguntas
- [World Athletics — Paris 2024 women's 400m report](https://worldathletics.org/competitions/olympic-games/27th-olympic-games-6951910/news/article/paris-2024-olympics-report-women-400m) — 2 preguntas
- [ESPN Deportes — Todas las medallas olímpicas de República Dominicana](https://espndeportes.espn.com/olimpicos/nota/_/id/13995410/juegos-olimpicos-todas-las-medallas-de-republica-dominicana-lista) — 2 preguntas
- [Wikipedia — Pico Duarte](https://en.wikipedia.org/wiki/Pico_Duarte) — 2 preguntas
- [Wikipedia — Santo Domingo](https://en.wikipedia.org/wiki/Santo_Domingo) — 2 preguntas
- [El Caribe — 10 recomendaciones para disfrutar del carnaval](https://www.elcaribe.com.do/gente/estilo/10-recomendaciones-para-disfrutar-del-carnaval/) — 2 preguntas
- [UNESCO — Cocolo dance drama tradition](https://ich.unesco.org/en/RL/cocolo-dance-drama-tradition-00104) — 2 preguntas
- [Wikipedia — La Trinitaria](https://en.wikipedia.org/wiki/La_Trinitaria_(Dominican_Republic)) — 2 preguntas
- [Wikipedia — Dominican Republic](https://en.wikipedia.org/wiki/Dominican_Republic) — 2 preguntas
- [Wikipedia — Mirabal sisters](https://en.wikipedia.org/wiki/Mirabal_sisters) — 2 preguntas
- [Wikipedia — Enriquillo](https://en.wikipedia.org/wiki/Enriquillo) — 2 preguntas
- [MLB.com — Los Yankees recibirán al bachatero Romeo Santos](https://www.mlb.com/es/yankees/news/los-yankees-recibiran-al-bachatero-romeo-santos/c-82536012) — 2 preguntas
- [Wikipedia — Soberano Awards](https://en.wikipedia.org/wiki/Soberano_Awards) — 2 preguntas
- [AP — Zoe Saldaña’s Oscar reminds Dominicans of Miss Universe](https://www.yahoo.com/news/zoe-salda-oscar-reminds-dominicans-231919982.html) — 2 preguntas
- [Wikipedia — Johnny Ventura](https://en.wikipedia.org/wiki/Johnny_Ventura) — 2 preguntas
- [Wikipedia — Freddy Beras-Goico](https://en.wikipedia.org/wiki/Freddy_Beras-Goico) — 2 preguntas
- [El Caribe — Los padres de la risa](https://www.elcaribe.com.do/sin-categoria/los-padres-risa/) — 2 preguntas
- [Hello Music Theory — Famous Dominican singers](https://hellomusictheory.com/?p=2533993) — 2 preguntas
- [Wikipedia — El Alfa](https://en.wikipedia.org/wiki/El_Alfa) — 2 preguntas
- [Wikipedia — Martha Heredia](https://en.wikipedia.org/wiki/Martha_Heredia) — 2 preguntas
- [¡Hola! USA — La Casa de Alofoke](https://www.hola.com/us/entertainment/20250819850809/la-casa-de-alofoke-dominican-reality-show/) — 2 preguntas
- [En Segundos — La Casa de Alofoke 2 concluye con récords](https://ensegundos.do/2025/11/28/la-casa-de-alofoke-2-concluye-con-records-de-audiencia-y-la-victoria-de-la-fruta) — 2 preguntas
- [HITS Daily Double — Juan Luis Guerra leads Latin Grammy winners](https://hitsdailydouble.com/news&id=343679) — 2 preguntas
- [Wikipedia — Mangú](https://en.wikipedia.org/wiki/Mang%C3%BA) — 1 pregunta
- [Academia Peruana de la Lengua — Presentación del Diccionario del español dominicano](https://revistas.apl.org.pe/index.php/boletinapl/article/download/140/101) — 1 pregunta
- [UNESCO — Music and dance of Dominican bachata](https://ich.unesco.org/en/RL/bachata-music-and-dance-01514) — 1 pregunta
- [UNESCO — Music and dance of the merengue in the Dominican Republic](https://ich.unesco.org/en/RL/music-and-dance-of-the-dominican-merengue-01162) — 1 pregunta
- [Wikipedia — Music of the Dominican Republic](https://en.wikipedia.org/wiki/Music_of_the_Dominican_Republic) — 1 pregunta
- [Wikipedia — Cordillera Central (Dominican Republic)](https://en.wikipedia.org/wiki/Cordillera_Central,_Dominican_Republic) — 1 pregunta
- [UNESCO — Colonial City of Santo Domingo (documento del sitio)](https://whc.unesco.org/document/216880) — 1 pregunta
- [elDinero — RD establece Día Nacional del Larimar](https://eldinero.com.do/61796/republica-dominicana-establece-dia-nacional-del-larimar/) — 1 pregunta
- [Wikipedia — Hispaniola](https://en.wikipedia.org/wiki/Hispaniola) — 1 pregunta
- [Presidencia RD — Proyecto para salvaguardar Los Congos y Los Guloyas](https://presidencia.gob.do/noticias/minc-consigue-aprobacion-de-unos-rd-55-millones-para-proyecto-que-salvaguardara-tradiciones-de-los-congos-y-los-guloyas) — 1 pregunta
- [ACI Prensa — Nuestra Señora de Altagracia](https://www.aciprensa.com/recurso/2426/nuestra-senora-de-altagracia) — 1 pregunta
- [El Caribe — Museo del Larimar](https://www.elcaribe.com.do/gente/cultura/museo-del-larimar/) — 1 pregunta
- [Acento — Tatica: identidad nacional y religiosidad popular](https://acento.com.do/cultura/tatica-identidad-nacional-y-religiosidad-popular-9294629.html) — 1 pregunta
- [Listen & Learn — Dominican slang](https://www.listenandlearn.org/blog/?p=4493) — 1 pregunta
- [El Caribe — 159 aniversario de la Restauración](https://www.elcaribe.com.do/panorama/pais/hoy-se-cumple-el-159-aniversario-de-la-restauracion/) — 1 pregunta
- [History.com — How the Mirabal Sisters Helped Topple a Dictator](https://www.history.com/news/mirabal-sisters-trujillo-dictator) — 1 pregunta
- [Wikipedia — María Teresa Mirabal](https://en.wikipedia.org/wiki/Mar%C3%ADa_Teresa_Mirabal) — 1 pregunta
- [Wikipedia — La Isabela](https://en.wikipedia.org/wiki/La_Isabela) — 1 pregunta
- [UNESCO — Colonial City of Santo Domingo](https://whc.unesco.org/ru/list/526) — 1 pregunta
- [Wikipedia — Alcázar de Colón](https://en.wikipedia.org/wiki/Alc%C3%A1zar_de_Col%C3%B3n) — 1 pregunta
- [Wikipedia — World Heritage Sites in the Dominican Republic](https://en.wikipedia.org/wiki/List_of_World_Heritage_Sites_in_Dominican_Republic) — 1 pregunta
- [CIA World Factbook — Dominican Republic (imágenes, 2024)](https://www.cia.gov/the-world-factbook/about/archives/2024/countries/dominican-republic/images) — 1 pregunta
- [OEA — Himno Nacional de la República Dominicana](https://www.oas.org/sap/peacefund/virtuallibrary/nationalanthems/dominicanrepublic.pdf) — 1 pregunta
- [CNN — Romeo Santos makes history at MetLife Stadium](https://amp.cnn.com/cnn/2019/09/22/entertainment/romeo-santos-metlife-stadium-trnd) — 1 pregunta
- [El Caribe — Historia de los ganadores del Gran Soberano](https://www.elcaribe.com.do/gente/tbtcaribe/tbtcaribe-un-recorrido-por-la-historia-de-los-ganadores-del-gran-soberano/) — 1 pregunta
- [El Caribe — Juan Luis Guerra y 4-40 en los Casandra 1991](https://www.elcaribe.com.do/gente/cultura/zona-retro/juan-luis-guerra-y-4-40-se-alzaron-como-los-grandes-ganadores-en-los-premios-casandra-en-1991/) — 1 pregunta
- [El Día — Zoe Saldaña en su gran noche de Premios Soberano](https://eldia.com.do/zoe-saldana-vistio-de-dominicano-en-premios-soberano/) — 1 pregunta
- [BlackPast — Zoë Saldaña (1978- )](https://blackpast.org/african-american-history/zoe-saldana-1978) — 1 pregunta
- [El Universo (AP) — Amelia Vega se casó en secreto con un astro de la NBA](https://www.eluniverso.com/2011/12/25/1/1379/amelia-vega-caso-secreto-un-astro-nba.html) — 1 pregunta
- [¡Hola! — Amelia Vega y Al Horford llenan de orgullo a RD](https://www.hola.com/us-es/celebrities/20240625701528/amelia-vega-al-horford-orgullo-republica-dominicana-triunfos/) — 1 pregunta
- [Diario Digital — Lotoman](https://www.diariodigital.com.do/2011/08/23/teleantillas-concluye-su-ciclo-de-cine-dominicano-con-lotoman.html) — 1 pregunta
- [Rolling Stone — Johnny Ventura](https://www.rollingstone.com/music/music-latin/johnny-ventura-dead-obit-1203832/) — 1 pregunta
- [Wikipedia — Fernando Villalona](https://en.wikipedia.org/wiki/Fernando_Villalona) — 1 pregunta
- [El Día — Artistas dominicanos que han cantado a la patria](https://eldia.com.do/artistas-dominicanos-que-han-cantado-a-la-patria/) — 1 pregunta
- [Wikipedia — Milly Quezada](https://en.wikipedia.org/wiki/Milly_Quezada) — 1 pregunta
- [Revista Mercado — 10 orquestas que formaron estrellas del merengue](https://revistamercado.do/lifestyle/experiencias/las-10-orquestas-dominicanas-que-lanzaron-a-los-cantantes-mas-famosos-de-la-musica-tropical/) — 1 pregunta
- [Wikipedia — Frank Reyes](https://en.wikipedia.org/wiki/Frank_Reyes) — 1 pregunta
- [Shazam — Frank Reyes (biografía)](https://shazam.com/en-us/artist/frank-reyes/303334) — 1 pregunta
- [Apple TV — Oscar de la Renta (biografía)](https://tv.apple.com/gb/person/oscar-de-la-renta/umc.cpc.5kewq8ek4ofgz7153bexzi6wb) — 1 pregunta
- [Jamaicans.com — Oscar de la Renta](https://jamaicans.com/?p=158766) — 1 pregunta
- [Wikipedia — Prince Royce (álbum)](https://en.wikipedia.org/wiki/Prince_Royce_(album)) — 1 pregunta
- [Wikipedia — Prince Royce](https://en.wikipedia.org/wiki/Prince_Royce) — 1 pregunta
- [BuenaMusica — ¿Quién es Cardi B?](https://buenamusica.com/cardi-b/biografia) — 1 pregunta
- [Britannica — Cardi B](https://www.britannica.com/biography/Cardi-B) — 1 pregunta
- [TIDAL — The Rise of Dominican Dembow](https://tidal.com/magazine/article/the-rise-of-dominican-dembow) — 1 pregunta
- [De Último Minuto — La Casa de Alofoke alcanza el millón](https://deultimominuto.net/entretenimiento/la-casa-de-alofoke/la-casa-de-alofoke-un-millon/) — 1 pregunta

### Añadir preguntas

Admin → Trivia → «Nueva pregunta» (URL de fuente `https` obligatoria, cuatro opciones distintas), o añade al JSON
con un id nuevo (`gas-028`, …) y despliega. `packages/shared/test/trivia.test.ts` valida todo el banco.

## 6. Arte y sonido

Ilustración vectorial original (`apps/web/src/games/que-tan-dominicano/art.tsx`): calle colonial, palma, güira,
tambora y un signo de interrogación con los colores de la bandera; iconos de categoría propios. Efectos de sonido
sintetizados con WebAudio (`audio.ts`), sin grabaciones ni música con derechos; solo suenan después de pulsar un
botón y tienen botón de silencio. Imágenes del catálogo: capturas del propio juego en
`apps/web/public/img/games/que-tan-dominicano/`.

## 7. Pruebas

- `packages/shared/test/trivia.test.ts`: distribución de dificultad, selección sin repetir, preguntas recientes,
  barajado, puntos y bonos, clasificación, validación y banco completo.
- `apps/server/test/trivia.test.ts`: flujo de invitado, respuesta oculta, doble envío, respuestas inválidas o ajenas,
  retomar, sin repeticiones, banco agotado, sin preguntas (503), récords y logros, orden del ranking, apodos,
  terminar partida, admin.
- `apps/server/test/migration.test.ts`: 0003 sube, baja (sin tocar El Tapón) y vuelve a subir.
- `e2e/trivia.spec.ts`: página del juego, partida de invitado con apodo, recarga, teclado, conexión perdida, celular.
