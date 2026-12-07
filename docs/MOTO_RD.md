# Moto RD

Juego de motos en 2D con física, para PC. Ocho rutas por la República Dominicana, estrellas por tiempo, acrobacias
con combos, ranking contrarreloj por ruta y un taller con monedas **solo del juego** (no se compran con dinero real).
Catálogo: `/juegos/moto-rd` · juego: `/juegos/moto-rd/jugar` (se puede jugar sin cuenta).

## Piezas

| Dónde | Qué |
|---|---|
| `packages/moto/src/sim` | Simulación determinista: matemática propia (`math.ts`), terreno (`terrain.ts`), rutas (`levels.ts`), motores y mejoras (`garage.ts`), física (`world.ts`), grabación y repetición (`replay.ts`) |
| `packages/moto/src/render` | Canvas 2D: cielo, paralaje, decorados por tema, terreno, moto y piloto, partículas, HUD |
| `packages/moto/src/Game.ts` | Bucle de ticks fijos, teclado, grabación de controles, audio procedural (`audio.ts`) |
| `packages/shared/src/moto.ts` | Contratos de la API (zod) |
| `apps/server/src/games/moto-rd` | API: tickets de partida, verificación, rankings, progreso, taller, moderación; logros |
| `apps/web/src/games/moto-rd` | Pantalla del juego (rutas, taller, pausa, resultados) y secciones del catálogo |
| `apps/web/src/pages/admin/MotoAdmin.tsx` | Admin → Moto RD: partidas recientes, ocultar / mostrar |

## Física (determinista)

* Tick fijo de 1/120 s con 2 subpasos. Solo se usan `+ − × ÷`, `Math.sqrt/floor/round/imul` y seno/arcotangente
  propios (polinomios): el mismo código da el mismo resultado bit a bit en el navegador y en Node.
* Cuadro rígido + dos ruedas unidas con resortes (más rígidos a lo largo de la moto) y topes de recorrido.
* Contacto rueda–terreno (polilínea), fricción ligada al giro de la rueda y limitada por agarre × carga.
* El motor empuja la rueda trasera y produce par de reacción (caballito). Inclinación con A/D en tierra y en el aire.
* Si la cabeza o el cuello tocan el suelo, te caíste. La partida termina al cruzar la meta, al caerte o a los 5 min.

## Acrobacias, monedas y estrellas

* Mortal: giro completo en el aire (tolerancia ±0,55 rad). Se paga 0,25 s después de aterrizar; si te caes antes, no cuenta.
* ¡Vuelo! (≥ 1,2 s en el aire) y Caballito (≥ 1 s en una goma). Encadenarlas en 4 s sube el combo hasta ×5.
* Estrellas: 1 por llegar, 2 bajo el tiempo de plata y 3 bajo el de oro (los tiempos salen de recorridos de prueba
  con la pasola de fábrica: oro ≈ el tiempo del piloto automático, plata ≈ 1,3 ×).
* Monedas por partida (cuentas): monedas recogidas + acrobacias ÷ 100 + 10 × estrellas si llegaste (máx. 400).

## Taller (solo cuentas, guardado en `moto_garages`)

* Motores: Pasola (inicial), Motor 150 (600 monedas, 6 ★), Motocross (1600 monedas, 14 ★).
* Mejoras motor / suspensión / gomas, niveles 0–5 (80 · 180 · 320 · 520 · 800 monedas). Valen para todos los motores.
* Pinturas: rojo y azul gratis; las demás 100–400 monedas.
* Las compras son transacciones con `SELECT … FOR UPDATE`: no se puede gastar dos veces la misma moneda.
* Los invitados juegan con la pasola de fábrica y sus estrellas se guardan en el navegador.

## Verificación de partidas

1. `POST /api/arcade/moto-rd/runs {levelId}` registra la partida y devuelve `runId`, `secret` y la configuración de
   moto que el servidor usará (la del taller de la cuenta; la de fábrica para invitados). Las rutas cerradas por
   estrellas se rechazan para cuentas.
2. El navegador graba los cambios de controles (`dt × 16 + bits`) y al terminar envía
   `POST …/runs/:id/finish {secret, ticks, stats, inputs, simVersion}`.
3. El servidor comprueba el tiempo real transcurrido (≥ 90 % del tiempo jugado), vuelve a correr la simulación con
   esos controles y esa moto, y exige el mismo resultado exacto (ticks y todas las estadísticas). Si no coincide,
   la partida queda `rejected` y no cuenta.
4. Solo las partidas verificadas suman estrellas, monedas, logros y ranking. Un ticket solo lo puede cerrar su dueño
   y solo una vez.
5. Invitados: `POST …/runs/:id/name {secret, guestName}` pone el apodo (filtro de apodos, no puede ser un usuario).

Rankings: `GET …/leaderboard?level=&period=all|week|day` (mejor tiempo por jugador; semana y día en hora de Santo
Domingo; cache de 5 s). Progreso: `GET …/me`. Taller: `POST …/garage/upgrade|bike|paint`.
Admin: `GET /api/admin/moto/runs`, `PATCH /api/admin/moto/runs/:id {hidden}` (autorizado en el servidor y auditado).

## Logros (Puntos DominicanGames)

Primera ruta (10), Tres estrellas (20), ¡Mortal! (15), Doble mortal (30), Caballito de 5 s (20), Vuelo de 3 s (20),
Coleccionista: 12 ★ (30), Todas las rutas (50), Mecánico: primera mejora (10), A todo motor: una mejora al máximo (40).

## Migración

`0005_moto_rd` publica el juego (antes “Próximamente”) y crea `moto_garages`. Reversible con
`npm run db:rollback -- 0005_moto_rd` (respaldo automático; vuelve la ficha original del catálogo y borra
taller, partidas y logros de Moto RD).

## Pruebas

* `packages/moto/test/sim.test.ts`: precisión matemática, todas las rutas se pueden terminar con la pasola de
  fábrica bajo el tiempo de plata, mejoras más rápidas, mortales, repetición bit a bit, detección de trampas.
* `apps/server/test/moto.test.ts`: invitado verificado + apodo, trampas rechazadas, choque sin tiempo, desbloqueos,
  monedas y taller, ticket robado, orden del ranking, moderación.
* `e2e/moto.spec.ts`: ficha del catálogo, invitado termina El Malecón y entra al ranking, cuenta gana monedas y
  compra en el taller, ventana pequeña. El piloto automático de pruebas solo existe en builds de desarrollo/E2E
  (`window.__MOTO__.driver`).

## Arte

Todo el arte se dibuja con código (Canvas 2D) en `packages/moto/src/render`: original, sin marcas ni material de
terceros. Las imágenes del catálogo (`apps/web/public/img/games/moto-rd/`) son capturas del propio juego hechas con
el arnés de desarrollo (`apps/web/moto-harness.html?level=…&hud=0&auto=1`).
