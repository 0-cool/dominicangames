# ¿Qué tan dominicano eres?

Tercer juego de DominicanGames: trivia de supervivencia sobre República Dominicana. Cuatro opciones por pregunta,
una sola correcta; una respuesta incorrecta termina la partida. Ruta: `/juegos/que-tan-dominicano/jugar`
(se juega sin cuenta). Catálogo: migración `0003_que_tan_dominicano`.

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
Música en total (25) · El que más sabe, superar tu propio récord (20).

## 5. Banco de preguntas

Archivo semilla: `apps/server/src/games/que-tan-dominicano/questions.json` (generado y revisado a mano). Al
arrancar, el servidor inserta las preguntas cuyo id no existe (`ON CONFLICT DO NOTHING`): las ediciones hechas en
Admin → Trivia se conservan. Las preguntas no se borran: se desactivan.

**225 preguntas verificadas** — fácil 45, intermedio 113, experto 67.

| Categoría | Preguntas |
|---|---|
| Gastronomía | 27 |
| Expresiones dominicanas | 26 |
| Música | 30 |
| Deportes | 30 |
| Geografía | 28 |
| Tradiciones | 27 |
| Vida cotidiana | 26 |
| Historia | 31 |

Cada pregunta lleva explicación y una fuente pública real. Solo se escribieron preguntas sobre datos leídos en esas
páginas durante la investigación; lo que no se pudo confirmar se dejó fuera. Hay pocas fáciles (45): cuando se
agotan en una partida larga, el juego sigue con intermedias y expertas.

### Fuentes

- [Wikipedia — Dominican Spanish](https://en.wikipedia.org/wiki/Dominican_Spanish) — 48 preguntas
- [Wikipedia — Dominican Republic cuisine](https://en.wikipedia.org/wiki/Dominican_Republic_cuisine) — 27 preguntas
- [Wikipedia — Geography of the Dominican Republic](https://en.wikipedia.org/wiki/Geography_of_the_Dominican_Republic) — 20 preguntas
- [Wikipedia — Merengue music](https://en.wikipedia.org/wiki/Merengue_music) — 16 preguntas
- [Wikipedia — Baseball in the Dominican Republic](https://en.wikipedia.org/wiki/Baseball_in_Dominican_Republic) — 10 preguntas
- [Wikipedia — Bachata (music)](https://en.wikipedia.org/wiki/Bachata_(music)) — 9 preguntas
- [Wikipedia — Dominican Professional Baseball League](https://en.wikipedia.org/wiki/Dominican_Professional_Baseball_League) — 9 preguntas
- [Wikipedia — Carnival in the Dominican Republic](https://en.wikipedia.org/wiki/Carnival_in_the_Dominican_Republic) — 9 preguntas
- [Wikipedia — Dominican Restoration War](https://en.wikipedia.org/wiki/Dominican_Restoration_War) — 5 preguntas
- [Acento — ¿Por qué se celebra el Día de la Altagracia?](https://acento.com.do/actualidad/por-que-se-celebra-el-dia-de-la-altagracia-si-no-es-la-patrona-oficial-del-pais-9605790.html) — 4 preguntas
- [Wikipedia — Juan Pablo Duarte](https://en.wikipedia.org/wiki/Juan_Pablo_Duarte) — 4 preguntas
- [Wikipedia — Dominican War of Independence](https://en.wikipedia.org/wiki/Dominican_War_of_Independence) — 4 preguntas
- [MLB.com — Hall of Famers born outside the United States](https://www.mlb.com/news/mlb-hall-of-famers-born-outside-the-united-states) — 3 preguntas
- [Wikipedia — Félix Sánchez (hurdler)](https://en.wikipedia.org/wiki/F%C3%A9lix_S%C3%A1nchez_(hurdler)) — 3 preguntas
- [Presidencia RD — Día Nacional del Larimar](https://presidencia.gob.do/noticias/gobierno-combina-la-cultura-y-el-arte-para-promover-la-piedra-de-larimar) — 3 preguntas
- [Acento — Nuestros símbolos nacionales](https://acento.com.do/cultura/nuestros-simbolos-nacionales-9385657.html) — 3 preguntas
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
- [Wikipedia — Mangú](https://en.wikipedia.org/wiki/Mang%C3%BA) — 1 pregunta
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
- [El Caribe — 159 aniversario de la Restauración](https://www.elcaribe.com.do/panorama/pais/hoy-se-cumple-el-159-aniversario-de-la-restauracion/) — 1 pregunta
- [History.com — How the Mirabal Sisters Helped Topple a Dictator](https://www.history.com/news/mirabal-sisters-trujillo-dictator) — 1 pregunta
- [Wikipedia — María Teresa Mirabal](https://en.wikipedia.org/wiki/Mar%C3%ADa_Teresa_Mirabal) — 1 pregunta
- [Wikipedia — La Isabela](https://en.wikipedia.org/wiki/La_Isabela) — 1 pregunta
- [UNESCO — Colonial City of Santo Domingo](https://whc.unesco.org/ru/list/526) — 1 pregunta
- [Wikipedia — Alcázar de Colón](https://en.wikipedia.org/wiki/Alc%C3%A1zar_de_Col%C3%B3n) — 1 pregunta
- [Wikipedia — World Heritage Sites in the Dominican Republic](https://en.wikipedia.org/wiki/List_of_World_Heritage_Sites_in_Dominican_Republic) — 1 pregunta
- [CIA World Factbook — Dominican Republic (imágenes, 2024)](https://www.cia.gov/the-world-factbook/about/archives/2024/countries/dominican-republic/images) — 1 pregunta
- [OEA — Himno Nacional de la República Dominicana](https://www.oas.org/sap/peacefund/virtuallibrary/nationalanthems/dominicanrepublic.pdf) — 1 pregunta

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
