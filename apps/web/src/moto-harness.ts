// Development harness for Moto RD (not part of production builds).
// ?level=<id>&bike=<id>&paint=<id>&color=<hex>&up=<0-5>&hud=0&auto=1&flip=1&ax=0.38
import '@fontsource-variable/inter';
import '@fontsource/anton';
import { MotoGame, type BikeId } from '@sd/moto';
import { autopilot } from '@sd/moto/sim';
const q = new URLSearchParams(location.search);
const canvas = document.getElementById('c') as HTMLCanvasElement;
const game = new MotoGame({ canvas, debug: true, onEvent: (e) => console.log('[moto]', JSON.stringify(e).slice(0, 300)) });
const fit = () => game.resize(innerWidth, innerHeight, devicePixelRatio || 1);
addEventListener('resize', fit);
fit();
const up = Number(q.get('up') ?? 0);
if (q.get('hud') === '0') game.renderer.showHud = false;
if (q.get('ax')) game.renderer.anchorX = Number(q.get('ax'));
if (q.get('auto') === '1') {
  const flip = q.get('flip') === '1';
  game.driver = (w) => autopilot(w, { flip });
}
game.load({ levelId: q.get('level') ?? 'malecon', config: { bike: (q.get('bike') as BikeId) ?? 'pasola', upgrades: { motor: up, suspension: up, gomas: up } }, paint: { id: q.get('paint') ?? 'rojo', color: q.get('color') ?? '#e8364f' } });
(window as unknown as { __game: MotoGame }).__game = game;
document.title = 'ready';
