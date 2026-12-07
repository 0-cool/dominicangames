import type { BikeId } from '../sim/garage.ts';
import { DX, type Terrain } from '../sim/terrain.ts';
import { IN_LEAN_BACK, IN_LEAN_FWD, IN_THROTTLE, type World } from '../sim/world.ts';
import { THEMES, type PropKind, type Theme } from './themes.ts';
import type { ThemeId } from '../sim/levels.ts';

export const FONT_NUM = "'Anton', Impact, 'Arial Narrow', sans-serif";
export const FONT_TXT = "'Inter Variable', 'Segoe UI', system-ui, sans-serif";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
}

interface Popup {
  text: string;
  sub: string;
  t: number;
  color: string;
}

export interface HudInfo {
  levelName: string;
  timeMs: number;
  bestMs: number | null;
  coins: number;
  coinsTotal: number;
  trickPoints: number;
  combo: number;
  progress: number;
  speed: number;
  countdown: number | null;
  muted: boolean;
  paused: boolean;
}

const hash = (n: number) => {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
};

export const fmtTime = (ms: number) => {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const cs = Math.floor((ms % 1000) / 10);
  return `${m}:${String(s % 60).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
};

/**
 * Canvas 2D renderer of Moto RD: parallax Dominican landscapes, the terrain, coins, signs, the bike and its rider,
 * particles and the HUD. Everything is drawn with vector shapes (original art, no images).
 */
export class Renderer {
  private ctx: CanvasRenderingContext2D;
  W = 1280;
  H = 720;
  dpr = 1;
  camX = 0;
  camY = 0;
  scale = 52;
  private particles: Particle[] = [];
  private popups: Popup[] = [];
  private time = 0;
  theme: Theme = THEMES.malecon;
  paint = '#e8364f';
  paintId = 'rojo';
  bike: BikeId = 'pasola';

  constructor(readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D no disponible');
    this.ctx = ctx;
  }

  setTheme(id: ThemeId) {
    this.theme = THEMES[id];
  }

  resize(w: number, h: number, dpr: number) {
    this.W = w;
    this.H = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.scale = h / 11.5;
  }

  /** Puts the camera on the bike (smoothly), looking ahead in the direction of travel. */
  follow(world: World, dt: number, snap = false) {
    const ahead = Math.max(-2, Math.min(6, world.vx * 0.35));
    const tx = world.x + ahead;
    const ty = world.y + 1.2;
    const k = snap ? 1 : 1 - Math.exp(-dt * 6);
    this.camX += (tx - this.camX) * k;
    this.camY += (ty - this.camY) * k;
    const targetScale = (this.H / 11.5) * (1 - Math.min(0.22, world.speed / 120));
    this.scale += (targetScale - this.scale) * (snap ? 1 : 1 - Math.exp(-dt * 2));
  }

  sx(x: number) {
    return (x - this.camX) * this.scale + this.W * this.anchorX;
  }
  sy(y: number) {
    return this.H * 0.58 - (y - this.camY) * this.scale;
  }

  // ───────────── effects ─────────────

  dust(x: number, y: number, n: number, color = this.theme.dust, power = 1) {
    for (let i = 0; i < n; i++) {
      this.particles.push({ x, y, vx: -1 - Math.random() * 3 * power, vy: 0.5 + Math.random() * 2 * power, life: 0, max: 0.5 + Math.random() * 0.6, size: 0.08 + Math.random() * 0.16, color });
    }
  }
  sparkle(x: number, y: number) {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      this.particles.push({ x, y, vx: Math.cos(a) * 3, vy: Math.sin(a) * 3, life: 0, max: 0.35, size: 0.07, color: '#ffe27a' });
    }
  }
  popup(text: string, sub = '', color = '#ffffff') {
    this.popups.push({ text, sub, t: 0, color });
    if (this.popups.length > 3) this.popups.shift();
  }
  clearEffects() {
    this.particles = [];
    this.popups = [];
  }

  // ───────────── frame ─────────────

  /** Off only for catalog captures (dev harness). */
  showHud = true;
  /** Where the camera target sits across the screen (0–1); changed only for catalog captures. */
  anchorX = 0.38;

  draw(world: World, terrain: Terrain, hud: HudInfo, dt: number) {
    this.time += dt;
    const c = this.ctx;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawSky();
    this.drawFar();
    this.drawMid();
    this.drawProps(terrain);
    this.drawTerrain(terrain);
    this.drawSigns(terrain);
    this.drawCoins(world, terrain);
    this.drawBike(world);
    this.drawParticles(dt);
    if (this.theme.fog) {
      c.fillStyle = this.theme.fog;
      c.fillRect(0, 0, this.W, this.H);
    }
    if (this.showHud) this.drawHud(hud, dt);
  }

  private drawSky() {
    const c = this.ctx;
    const t = this.theme;
    const g = c.createLinearGradient(0, 0, 0, this.H);
    g.addColorStop(0, t.sky[0]);
    g.addColorStop(0.55, t.sky[1]);
    g.addColorStop(1, t.sky[2]);
    c.fillStyle = g;
    c.fillRect(0, 0, this.W, this.H);
    // sun with glow
    const sx = t.sun.x * this.W;
    const sy = t.sun.y * this.H;
    const glow = c.createRadialGradient(sx, sy, t.sun.r * 0.5, sx, sy, t.sun.r * 4);
    glow.addColorStop(0, t.sun.glow);
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = glow;
    c.fillRect(0, 0, this.W, this.H);
    c.fillStyle = t.sun.color;
    c.beginPath();
    c.arc(sx, sy, t.sun.r, 0, Math.PI * 2);
    c.fill();
    // clouds (slow parallax)
    c.fillStyle = 'rgba(255,255,255,0.75)';
    for (let i = 0; i < t.clouds; i++) {
      const span = this.W + 400;
      const x = ((hash(i + 11) * span - this.camX * 2 - this.time * 6 * (0.5 + hash(i))) % span + span) % span - 200;
      const y = this.H * (0.08 + hash(i + 3) * 0.25);
      const s = 0.6 + hash(i + 7);
      for (let k = 0; k < 4; k++) {
        c.beginPath();
        c.ellipse(x + k * 26 * s, y + (k % 2) * 6 * s, 34 * s, 16 * s, 0, 0, Math.PI * 2);
        c.fill();
      }
    }
  }

  /** A silhouette from summed waves, with parallax factor f. */
  private ridge(f: number, base: number, amp: number, seed: number, color: string, sharp = false) {
    const c = this.ctx;
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(0, this.H);
    const off = this.camX * this.scale * f;
    for (let x = 0; x <= this.W + 8; x += 8) {
      const u = (x + off) / 260;
      let h = Math.sin(u + seed) * 0.5 + Math.sin(u * 2.3 + seed * 2) * 0.25 + Math.sin(u * 5.1 + seed * 3) * 0.12;
      if (sharp) h = 1 - Math.abs(Math.sin(u * 0.9 + seed)) * 0.9 + Math.sin(u * 4 + seed) * 0.08;
      c.lineTo(x, base - (h + 1) * amp);
    }
    c.lineTo(this.W, this.H);
    c.closePath();
    c.fill();
  }

  private drawFar() {
    const t = this.theme;
    const c = this.ctx;
    const horizon = this.H * 0.62 + (this.camY - 3) * this.scale * 0.08;
    if (t.sea) {
      c.fillStyle = t.sea;
      c.fillRect(0, horizon, this.W, this.H - horizon);
    }
    const base = horizon;
    const amp = this.H * t.far.height * 0.5;
    if (t.far.kind === 'skyline') {
      c.fillStyle = t.far.color;
      const off = this.camX * this.scale * 0.08;
      for (let i = -1; i < this.W / 34 + 2; i++) {
        const slot = Math.floor(off / 34) + i;
        const x = slot * 34 - off;
        const h = (0.3 + hash(slot) * 0.7) * amp * 1.4;
        c.fillRect(x, base - h, 30, h);
        // windows
        c.fillStyle = 'rgba(255,240,200,0.25)';
        for (let wy = base - h + 8; wy < base - 8; wy += 12) for (let wx = x + 5; wx < x + 26; wx += 8) if (hash(slot * 97 + wy + wx) > 0.55) c.fillRect(wx, wy, 3, 5);
        c.fillStyle = t.far.color;
      }
    } else {
      this.ridge(0.06, base, amp, 1.3, t.far.color, t.far.kind === 'peaks');
    }
  }

  private drawMid() {
    const t = this.theme;
    const c = this.ctx;
    const horizon = this.H * 0.66 + (this.camY - 3) * this.scale * 0.18;
    const amp = this.H * t.mid.height * 0.5;
    switch (t.mid.kind) {
      case 'sea': {
        c.fillStyle = t.mid.color;
        c.fillRect(0, horizon, this.W, this.H - horizon);
        c.strokeStyle = 'rgba(255,255,255,0.35)';
        c.lineWidth = 2;
        const off = this.camX * this.scale * 0.2;
        for (let r = 0; r < 5; r++) {
          const y = horizon + 10 + r * 16;
          c.beginPath();
          for (let x = -40; x < this.W + 40; x += 60) {
            const xx = x - (off % 60) + Math.sin(this.time * 1.5 + r) * 6;
            c.moveTo(xx, y);
            c.lineTo(xx + 22, y);
          }
          c.stroke();
        }
        break;
      }
      case 'forest': {
        this.ridge(0.2, horizon, amp * 0.6, 4.2, t.mid.color);
        c.fillStyle = shade(t.mid.color, -0.15);
        const off = this.camX * this.scale * 0.22;
        for (let i = -1; i < this.W / 22 + 2; i++) {
          const slot = Math.floor(off / 22) + i;
          const x = slot * 22 - off;
          const h = 30 + hash(slot + 5) * 40;
          const y = horizon - amp * 0.3 + hash(slot) * 20;
          c.beginPath();
          c.moveTo(x, y - h);
          c.lineTo(x + 11, y);
          c.lineTo(x - 11, y);
          c.fill();
        }
        break;
      }
      case 'fields': {
        this.ridge(0.2, horizon, amp, 2.2, t.mid.color);
        c.strokeStyle = 'rgba(255,255,255,0.12)';
        c.lineWidth = 3;
        for (let r = 0; r < 6; r++) {
          c.beginPath();
          c.moveTo(0, horizon - amp + 30 + r * 18);
          c.lineTo(this.W, horizon - amp + 40 + r * 18);
          c.stroke();
        }
        break;
      }
      case 'city': {
        c.fillStyle = t.mid.color;
        const off = this.camX * this.scale * 0.2;
        for (let i = -1; i < this.W / 46 + 2; i++) {
          const slot = Math.floor(off / 46) + i;
          const x = slot * 46 - off;
          const h = 40 + hash(slot + 9) * amp * 1.5;
          c.fillRect(x, horizon - h, 42, h + this.H);
        }
        break;
      }
      case 'cliffs':
      case 'dunes':
      case 'hills':
        this.ridge(0.22, horizon, amp, 2.7, t.mid.color);
        break;
    }
  }

  private drawProps(terrain: Terrain) {
    const c = this.ctx;
    const x0 = this.camX - (this.W * this.anchorX) / this.scale - 6;
    const x1 = this.camX + this.W / this.scale;
    for (const [pi, p] of this.theme.props.entries()) {
      const first = Math.floor(x0 / p.every);
      for (let slot = first; slot * p.every < x1; slot++) {
        if (slot < 0) continue;
        const x = slot * p.every + (hash(slot * 31 + pi) - 0.5) * p.jitter;
        if (x > terrain.finishX + 20) continue;
        const y = terrain.heightAt(x);
        const s = 0.85 + hash(slot * 7 + pi) * 0.4;
        this.prop(p.kind, this.sx(x), this.sy(y), this.scale * s, hash(slot + pi * 3));
      }
    }
    c.globalAlpha = 1;
  }

  private prop(kind: PropKind, x: number, y: number, s: number, r: number) {
    const c = this.ctx;
    c.save();
    c.translate(x, y);
    switch (kind) {
      case 'palm': {
        c.strokeStyle = '#7a5434';
        c.lineWidth = 0.22 * s;
        c.beginPath();
        c.moveTo(0, 0);
        c.quadraticCurveTo(0.6 * s, -2.5 * s, 0.3 * s, -5 * s);
        c.stroke();
        c.fillStyle = '#2f8f4a';
        for (let i = 0; i < 6; i++) {
          const a = -Math.PI / 2 + (i - 2.5) * 0.55 + Math.sin(this.time + r * 9) * 0.05;
          c.save();
          c.translate(0.3 * s, -5 * s);
          c.rotate(a);
          c.beginPath();
          c.ellipse(1.1 * s, 0, 1.3 * s, 0.22 * s, 0.35, 0, Math.PI * 2);
          c.fill();
          c.restore();
        }
        c.fillStyle = '#6b4a2a';
        c.beginPath();
        c.arc(0.35 * s, -4.8 * s, 0.22 * s, 0, Math.PI * 2);
        c.fill();
        break;
      }
      case 'pine': {
        c.fillStyle = '#5a3d26';
        c.fillRect(-0.12 * s, -1 * s, 0.24 * s, 1 * s);
        c.fillStyle = r > 0.5 ? '#1f5e3a' : '#2a6e44';
        for (let i = 0; i < 3; i++) {
          c.beginPath();
          c.moveTo(0, -(4.6 - i * 1.1) * s);
          c.lineTo((1.1 + i * 0.35) * s, -(1.6 - i * 0.2 + (2 - i) * 0.9) * s);
          c.lineTo(-(1.1 + i * 0.35) * s, -(1.6 - i * 0.2 + (2 - i) * 0.9) * s);
          c.fill();
        }
        break;
      }
      case 'lamp': {
        c.strokeStyle = '#3b3f4a';
        c.lineWidth = 0.12 * s;
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(0, -4 * s);
        c.lineTo(0.7 * s, -4.1 * s);
        c.stroke();
        c.fillStyle = '#ffe9a8';
        c.beginPath();
        c.ellipse(0.75 * s, -3.95 * s, 0.25 * s, 0.12 * s, 0, 0, Math.PI * 2);
        c.fill();
        break;
      }
      case 'house': {
        const cols = ['#f2a65a', '#6cc3c8', '#f07f9a', '#9bd16b', '#f4d35e', '#8fa7ff'];
        const w = (2.6 + r * 1.5) * s;
        const h = (2.4 + r * 1.6) * s;
        c.fillStyle = cols[Math.floor(r * cols.length)];
        c.fillRect(-w / 2, -h, w, h + 0.4 * s);
        c.fillStyle = 'rgba(0,0,0,0.25)';
        c.fillRect(-w / 2, -h - 0.2 * s, w, 0.25 * s);
        c.fillStyle = '#3b2b22';
        c.fillRect(-0.35 * s, -1.3 * s, 0.7 * s, 1.3 * s);
        c.fillStyle = '#d8eef7';
        c.fillRect(-w / 2 + 0.3 * s, -h + 0.5 * s, 0.6 * s, 0.6 * s);
        c.fillRect(w / 2 - 0.9 * s, -h + 0.5 * s, 0.6 * s, 0.6 * s);
        break;
      }
      case 'tower': {
        // a tall stone monument on a hill (generic obelisk-like tower)
        c.fillStyle = '#e9e3d6';
        c.fillRect(-1.2 * s, -1 * s, 2.4 * s, 1 * s);
        c.beginPath();
        c.moveTo(-0.8 * s, -1 * s);
        c.lineTo(-0.45 * s, -11 * s);
        c.lineTo(0.45 * s, -11 * s);
        c.lineTo(0.8 * s, -1 * s);
        c.fill();
        c.fillStyle = '#c9c1b0';
        c.fillRect(-0.55 * s, -11.6 * s, 1.1 * s, 0.6 * s);
        break;
      }
      case 'cactus': {
        c.fillStyle = '#4f8a4a';
        c.fillRect(-0.18 * s, -2.2 * s, 0.36 * s, 2.2 * s);
        c.fillRect(-0.7 * s, -1.5 * s, 0.25 * s, 0.8 * s);
        c.fillRect(-0.7 * s, -0.9 * s, 0.55 * s, 0.22 * s);
        c.fillRect(0.45 * s, -1.8 * s, 0.25 * s, 0.9 * s);
        c.fillRect(0.15 * s, -1.1 * s, 0.55 * s, 0.22 * s);
        break;
      }
      case 'rock': {
        c.fillStyle = r > 0.5 ? '#7c7268' : '#8d8379';
        c.beginPath();
        c.moveTo(-1 * s, 0.2 * s);
        c.lineTo(-0.7 * s, -0.6 * s);
        c.lineTo(0.1 * s, -0.9 * s);
        c.lineTo(0.9 * s, -0.4 * s);
        c.lineTo(1.1 * s, 0.2 * s);
        c.fill();
        break;
      }
      case 'bush': {
        c.fillStyle = '#3f8f4f';
        for (let i = 0; i < 3; i++) {
          c.beginPath();
          c.arc((i - 1) * 0.45 * s, -0.35 * s, 0.45 * s, 0, Math.PI * 2);
          c.fill();
        }
        break;
      }
      case 'fence': {
        c.strokeStyle = '#8a6a48';
        c.lineWidth = 0.1 * s;
        for (let i = 0; i < 4; i++) {
          c.beginPath();
          c.moveTo(i * 1.2 * s, 0);
          c.lineTo(i * 1.2 * s, -1.1 * s);
          c.stroke();
        }
        c.beginPath();
        c.moveTo(0, -0.8 * s);
        c.lineTo(3.6 * s, -0.8 * s);
        c.moveTo(0, -0.4 * s);
        c.lineTo(3.6 * s, -0.4 * s);
        c.stroke();
        break;
      }
    }
    c.restore();
  }

  private drawTerrain(t: Terrain) {
    const c = this.ctx;
    const g = this.theme.ground;
    const x0 = Math.max(0, this.camX - (this.W * this.anchorX) / this.scale - 1);
    const x1 = Math.min(t.length, this.camX + (this.W * (1 - this.anchorX)) / this.scale + 1);
    const i0 = Math.floor(x0 / DX);
    const i1 = Math.ceil(x1 / DX);
    const path = () => {
      c.beginPath();
      c.moveTo(this.sx(i0 * DX), this.H + 10);
      for (let i = i0; i <= i1; i++) c.lineTo(this.sx(i * DX), this.sy(t.ys[i]));
      c.lineTo(this.sx(i1 * DX), this.H + 10);
      c.closePath();
    };
    // body with a vertical gradient
    const grad = c.createLinearGradient(0, this.sy(this.camY), 0, this.H);
    grad.addColorStop(0, g.fill);
    grad.addColorStop(1, g.deep);
    c.fillStyle = grad;
    path();
    c.fill();
    // texture specks
    c.fillStyle = 'rgba(0,0,0,0.08)';
    for (let i = i0; i <= i1; i += 2) {
      const hx = hash(i);
      c.fillRect(this.sx(i * DX + hx * DX), this.sy(t.ys[i]) + 12 + hash(i + 1) * 60, 3, 3);
    }
    // top layer
    c.strokeStyle = g.top;
    c.lineWidth = g.topWidth * this.scale;
    c.lineJoin = 'round';
    c.beginPath();
    for (let i = i0; i <= i1; i++) {
      const X = this.sx(i * DX);
      const Y = this.sy(t.ys[i]) + (g.topWidth * this.scale) / 2;
      if (i === i0) c.moveTo(X, Y);
      else c.lineTo(X, Y);
    }
    c.stroke();
    if (g.stripe) {
      c.strokeStyle = g.stripe;
      c.lineWidth = 2;
      c.setLineDash([14, 16]);
      c.beginPath();
      for (let i = i0; i <= i1; i++) {
        const X = this.sx(i * DX);
        const Y = this.sy(t.ys[i]) + g.topWidth * this.scale * 0.55;
        if (i === i0) c.moveTo(X, Y);
        else c.lineTo(X, Y);
      }
      c.stroke();
      c.setLineDash([]);
    }
  }

  private drawSigns(t: Terrain) {
    const c = this.ctx;
    for (const s of t.signs) {
      const X = this.sx(s.x);
      if (X < -200 || X > this.W + 200) continue;
      const Y = this.sy(t.heightAt(s.x));
      const k = this.scale;
      c.fillStyle = '#5b4632';
      c.fillRect(X - 0.06 * k, Y - 2.4 * k, 0.12 * k, 2.4 * k);
      c.font = `700 ${Math.round(0.42 * k)}px ${FONT_TXT}`;
      const w = c.measureText(s.text).width + 0.6 * k;
      c.fillStyle = '#1f4fb4';
      c.fillRect(X - w / 2, Y - 3.4 * k, w, 1 * k);
      c.strokeStyle = '#ffffff';
      c.lineWidth = 2;
      c.strokeRect(X - w / 2 + 3, Y - 3.4 * k + 3, w - 6, 1 * k - 6);
      c.fillStyle = '#ffffff';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(s.text, X, Y - 2.9 * k);
    }
    // finish arch
    const fx = this.sx(t.finishX);
    if (fx > -200 && fx < this.W + 200) {
      const k = this.scale;
      const y = this.sy(t.heightAt(t.finishX));
      c.fillStyle = '#e8364f';
      c.fillRect(fx - 2.6 * k, y - 4.6 * k, 0.3 * k, 4.6 * k);
      c.fillStyle = '#1f4fb4';
      c.fillRect(fx + 2.3 * k, y - 4.6 * k, 0.3 * k, 4.6 * k);
      const cell = 0.35 * k;
      for (let i = 0; i < 15; i++)
        for (let j = 0; j < 2; j++) {
          c.fillStyle = (i + j) % 2 ? '#111' : '#fff';
          c.fillRect(fx - 2.6 * k + i * cell, y - 5.3 * k + j * cell, cell, cell);
        }
      // the line on the ground
      for (let j = 0; j < 4; j++) {
        c.fillStyle = j % 2 ? '#111' : '#fff';
        c.fillRect(fx - 0.15 * k, y + j * 0.1 * k, 0.3 * k, 0.1 * k);
      }
    }
  }

  private drawCoins(world: World, t: Terrain) {
    const c = this.ctx;
    const k = this.scale;
    for (let i = 0; i < t.coins.length; i++) {
      if (world.collected[i]) continue;
      const cn = t.coins[i];
      const X = this.sx(cn.x);
      if (X < -40 || X > this.W + 40) continue;
      const Y = this.sy(cn.y) + Math.sin(this.time * 3 + i) * 0.08 * k;
      const sq = Math.abs(Math.cos(this.time * 2.5 + i * 0.7));
      c.fillStyle = '#c98a14';
      c.beginPath();
      c.ellipse(X, Y, 0.34 * k * Math.max(0.15, sq), 0.34 * k, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#ffd34d';
      c.beginPath();
      c.ellipse(X, Y, 0.27 * k * Math.max(0.12, sq), 0.27 * k, 0, 0, Math.PI * 2);
      c.fill();
      if (sq > 0.5) {
        c.fillStyle = '#c98a14';
        c.font = `800 ${Math.round(0.3 * k)}px ${FONT_TXT}`;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText('$', X, Y + 1);
      }
    }
  }

  // ───────────── bike and rider ─────────────

  private drawBike(w: World) {
    const c = this.ctx;
    const k = this.scale;
    const st = w.stats;
    const r = st.wheelR;
    // wheels (world space)
    for (const wh of [w.rear, w.front]) {
      const X = this.sx(wh.x);
      const Y = this.sy(wh.y);
      c.fillStyle = '#16171b';
      c.beginPath();
      c.arc(X, Y, r * k, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#2b2d33';
      c.beginPath();
      c.arc(X, Y, r * k * 0.78, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = '#c9ced8';
      c.lineWidth = Math.max(1, 0.04 * k);
      c.beginPath();
      c.arc(X, Y, r * k * 0.62, 0, Math.PI * 2);
      c.stroke();
      for (let i = 0; i < 4; i++) {
        const a = -wh.angle + (i * Math.PI) / 4;
        c.beginPath();
        c.moveTo(X + Math.cos(a) * r * k * 0.6, Y + Math.sin(a) * r * k * 0.6);
        c.lineTo(X - Math.cos(a) * r * k * 0.6, Y - Math.sin(a) * r * k * 0.6);
        c.stroke();
      }
      c.fillStyle = '#9aa1ad';
      c.beginPath();
      c.arc(X, Y, r * k * 0.14, 0, Math.PI * 2);
      c.fill();
    }
    // frame transform: local metres, y up
    c.save();
    c.translate(this.sx(w.x), this.sy(w.y));
    c.rotate(-w.angle);
    c.scale(k, -k);
    const sa = Math.sin(w.angle);
    const ca = Math.cos(w.angle);
    // forks / swingarm: from the anchors to the wheel centres (in local coordinates)
    const toLocal = (px: number, py: number) => {
      const dx = px - w.x;
      const dy = py - w.y;
      return { x: dx * ca + dy * sa, y: -dx * sa + dy * ca };
    };
    const rl = toLocal(w.rear.x, w.rear.y);
    const fl = toLocal(w.front.x, w.front.y);
    c.lineCap = 'round';
    c.strokeStyle = '#3a3d46';
    c.lineWidth = 0.09;
    c.beginPath();
    c.moveTo(-0.05, -0.15);
    c.lineTo(rl.x, rl.y);
    c.stroke();
    c.strokeStyle = '#b8bec9';
    c.lineWidth = 0.07;
    c.beginPath();
    c.moveTo(st.halfBase - 0.12, 0.45);
    c.lineTo(fl.x, fl.y);
    c.stroke();
    this.bikeBody(st.halfBase);
    this.rider(w);
    c.restore();
  }

  private paintFill(): string | CanvasGradient {
    if (this.paintId !== 'bandera') return this.paint;
    const g = this.ctx.createLinearGradient(-0.6, 0, 0.6, 0);
    g.addColorStop(0, '#1f4fb4');
    g.addColorStop(0.47, '#1f4fb4');
    g.addColorStop(0.47, '#ffffff');
    g.addColorStop(0.53, '#ffffff');
    g.addColorStop(0.53, '#e8364f');
    g.addColorStop(1, '#e8364f');
    return g;
  }

  private bikeBody(hb: number) {
    const c = this.ctx;
    const fill = this.paintFill();
    c.lineJoin = 'round';
    if (this.bike === 'pasola') {
      // scooter: low step-through body, front shield, round rear
      c.fillStyle = fill;
      c.beginPath();
      c.moveTo(-hb - 0.05, 0.05);
      c.quadraticCurveTo(-hb - 0.1, 0.42, -0.35, 0.42);
      c.lineTo(-0.05, 0.42);
      c.lineTo(0.05, 0.08);
      c.lineTo(hb - 0.28, 0.08);
      c.lineTo(hb - 0.05, 0.75);
      c.lineTo(hb - 0.18, 0.78);
      c.lineTo(hb - 0.45, 0.12);
      c.lineTo(-0.1, 0.12);
      c.lineTo(-0.2, -0.08);
      c.closePath();
      c.fill();
      c.fillStyle = '#1b1c21';
      c.fillRect(-0.55, 0.42, 0.5, 0.08);
      // headlight + handlebar
      c.fillStyle = '#fff6c9';
      c.beginPath();
      c.arc(hb - 0.08, 0.7, 0.06, 0, Math.PI * 2);
      c.fill();
    } else {
      // motor 150 / motocross: tank, seat, engine block
      c.fillStyle = '#2b2d33';
      c.fillRect(-0.25, -0.12, 0.45, 0.3);
      c.fillStyle = '#5b5f6b';
      c.beginPath();
      c.moveTo(-0.3, -0.1);
      c.lineTo(-hb - 0.15, 0.02);
      c.lineTo(-hb - 0.1, 0.08);
      c.lineTo(-0.3, 0.02);
      c.fill();
      c.fillStyle = fill;
      c.beginPath();
      c.moveTo(-0.05, 0.28);
      c.quadraticCurveTo(0.15, 0.6, 0.45, 0.5);
      c.lineTo(hb - 0.18, 0.42);
      c.lineTo(0.25, 0.2);
      c.closePath();
      c.fill();
      // seat and tail
      c.fillStyle = '#1b1c21';
      c.beginPath();
      c.moveTo(-0.6, 0.38);
      c.lineTo(0, 0.46);
      c.lineTo(0, 0.38);
      c.lineTo(-0.6, 0.3);
      c.fill();
      c.fillStyle = fill;
      c.beginPath();
      c.moveTo(-0.55, 0.3);
      c.lineTo(-hb - 0.25, this.bike === 'cross' ? 0.6 : 0.42);
      c.lineTo(-hb - 0.2, this.bike === 'cross' ? 0.52 : 0.34);
      c.lineTo(-0.45, 0.22);
      c.fill();
      if (this.bike === 'cross') {
        // high front fender and number plate
        c.beginPath();
        c.moveTo(hb - 0.2, 0.55);
        c.lineTo(hb + 0.25, 0.58);
        c.lineTo(hb + 0.2, 0.5);
        c.lineTo(hb - 0.15, 0.46);
        c.fill();
        c.fillStyle = '#ffffff';
        c.fillRect(hb - 0.2, 0.55, 0.16, 0.18);
      } else {
        c.fillStyle = '#fff6c9';
        c.beginPath();
        c.arc(hb - 0.1, 0.55, 0.07, 0, Math.PI * 2);
        c.fill();
      }
    }
    c.strokeStyle = '#1b1c21';
    c.lineWidth = 0.05;
    c.beginPath();
    c.moveTo(hb - 0.12, 0.72);
    c.lineTo(hb - 0.3, 0.78);
    c.stroke();
  }

  private rider(w: World) {
    const c = this.ctx;
    const lean = (w.input & IN_LEAN_FWD ? 1 : 0) - (w.input & IN_LEAN_BACK ? 1 : 0);
    const sh = { x: -0.02 + lean * 0.12, y: 0.82 - Math.abs(lean) * 0.04 };
    const hip = { x: -0.22, y: 0.45 };
    const hand = { x: w.stats.halfBase - 0.28, y: 0.76 };
    // legs
    c.strokeStyle = '#2b3a67';
    c.lineWidth = 0.16;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(hip.x, hip.y);
    c.lineTo(0.12, 0.3);
    c.lineTo(0.02, 0.05);
    c.stroke();
    c.fillStyle = '#111';
    c.fillRect(-0.04, 0, 0.16, 0.07);
    // torso (jersey in the paint colour's complement)
    c.strokeStyle = '#f2f2f2';
    c.lineWidth = 0.27;
    c.beginPath();
    c.moveTo(hip.x, hip.y);
    c.lineTo(sh.x, sh.y);
    c.stroke();
    c.strokeStyle = this.paintId === 'blanco' ? '#2f6fde' : this.paint;
    c.lineWidth = 0.07;
    c.beginPath();
    c.moveTo(hip.x + 0.02, hip.y + 0.12);
    c.lineTo(sh.x, sh.y - 0.05);
    c.stroke();
    // arms
    c.strokeStyle = '#f2f2f2';
    c.lineWidth = 0.11;
    c.beginPath();
    c.moveTo(sh.x, sh.y);
    c.lineTo((sh.x + hand.x) / 2, (sh.y + hand.y) / 2 - 0.05);
    c.lineTo(hand.x, hand.y);
    c.stroke();
    c.fillStyle = '#1b1c21';
    c.beginPath();
    c.arc(hand.x, hand.y, 0.05, 0, Math.PI * 2);
    c.fill();
    // helmet
    const hx = -0.08 + lean * 0.12;
    const hy = 1.05 - Math.abs(lean) * 0.04;
    c.fillStyle = this.paintId === 'blanco' ? '#2f6fde' : '#f7f7f7';
    c.beginPath();
    c.arc(hx, hy, 0.22, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = this.paint;
    c.beginPath();
    c.arc(hx, hy, 0.22, Math.PI * 0.55, Math.PI * 1.1);
    c.lineTo(hx, hy);
    c.fill();
    c.fillStyle = '#1c2a44';
    c.beginPath();
    c.moveTo(hx + 0.05, hy + 0.05);
    c.lineTo(hx + 0.2, hy + 0.03);
    c.lineTo(hx + 0.19, hy - 0.08);
    c.lineTo(hx + 0.05, hy - 0.06);
    c.fill();
  }

  private drawParticles(dt: number) {
    const c = this.ctx;
    const k = this.scale;
    this.particles = this.particles.filter((p) => (p.life += dt) < p.max);
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy -= 3 * dt;
      c.globalAlpha = 1 - p.life / p.max;
      c.fillStyle = p.color;
      c.beginPath();
      c.arc(this.sx(p.x), this.sy(p.y), p.size * k * (1 + p.life), 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
  }

  // ───────────── HUD ─────────────

  private drawHud(h: HudInfo, dt: number) {
    const c = this.ctx;
    const pad = 22;
    c.textBaseline = 'alphabetic';
    // time
    c.textAlign = 'left';
    c.fillStyle = 'rgba(8,10,18,0.55)';
    roundRect(c, pad, pad, 240, 78, 16);
    c.fill();
    c.fillStyle = '#ffffff';
    c.font = `44px ${FONT_NUM}`;
    c.fillText(fmtTime(h.timeMs), pad + 16, pad + 50);
    c.font = `600 13px ${FONT_TXT}`;
    c.fillStyle = 'rgba(255,255,255,0.75)';
    c.fillText(h.bestMs !== null ? `Récord ${fmtTime(h.bestMs)}` : h.levelName, pad + 18, pad + 68);
    // coins + tricks
    c.textAlign = 'right';
    c.fillStyle = 'rgba(8,10,18,0.55)';
    roundRect(c, this.W - pad - 220, pad, 220, 78, 16);
    c.fill();
    c.fillStyle = '#ffd34d';
    c.beginPath();
    c.arc(this.W - pad - 190, pad + 34, 13, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#ffffff';
    c.font = `34px ${FONT_NUM}`;
    c.fillText(`${h.coins}/${h.coinsTotal}`, this.W - pad - 16, pad + 46);
    c.font = `600 13px ${FONT_TXT}`;
    c.fillStyle = 'rgba(255,255,255,0.75)';
    c.fillText(`Acrobacias ${h.trickPoints.toLocaleString('es-DO')}${h.combo > 1 ? ` · combo ×${h.combo}` : ''}`, this.W - pad - 16, pad + 68);
    // progress bar
    const bw = Math.min(440, this.W * 0.34);
    const bx = this.W / 2 - bw / 2;
    c.fillStyle = 'rgba(8,10,18,0.5)';
    roundRect(c, bx, pad + 6, bw, 12, 6);
    c.fill();
    c.fillStyle = '#ffb020';
    roundRect(c, bx, pad + 6, Math.max(12, bw * Math.min(1, h.progress)), 12, 6);
    c.fill();
    c.textAlign = 'center';
    c.font = `700 12px ${FONT_TXT}`;
    c.fillStyle = '#ffffff';
    c.fillText(h.levelName, this.W / 2, pad + 40);
    // speed
    c.textAlign = 'left';
    c.font = `28px ${FONT_NUM}`;
    c.fillStyle = 'rgba(255,255,255,0.9)';
    c.fillText(`${Math.round(h.speed * 3.6)} km/h`, pad + 4, this.H - pad);
    c.font = `600 12px ${FONT_TXT}`;
    c.textAlign = 'right';
    c.fillStyle = 'rgba(255,255,255,0.7)';
    c.fillText(`↑ acelerar · ↓ frenar · ← → inclinarte · R reiniciar · Esc pausa · M ${h.muted ? 'sonido' : 'silencio'}`, this.W - pad, this.H - pad);
    // trick popups
    this.popups = this.popups.filter((p) => (p.t += dt) < 2);
    this.popups.forEach((p, i) => {
      const a = p.t < 0.15 ? p.t / 0.15 : p.t > 1.6 ? 1 - (p.t - 1.6) / 0.4 : 1;
      c.globalAlpha = Math.max(0, a);
      c.textAlign = 'center';
      const y = this.H * 0.26 + i * 64 - p.t * 14;
      c.font = `${40 + (p.t < 0.15 ? (0.15 - p.t) * 120 : 0)}px ${FONT_NUM}`;
      c.lineWidth = 6;
      c.strokeStyle = 'rgba(10,12,20,0.6)';
      c.strokeText(p.text, this.W / 2, y);
      c.fillStyle = p.color;
      c.fillText(p.text, this.W / 2, y);
      if (p.sub) {
        c.font = `700 18px ${FONT_TXT}`;
        c.fillStyle = '#ffffff';
        c.fillText(p.sub, this.W / 2, y + 26);
      }
    });
    c.globalAlpha = 1;
    // countdown
    if (h.countdown !== null) {
      const n = Math.ceil(h.countdown);
      const f = h.countdown - Math.floor(h.countdown);
      c.textAlign = 'center';
      c.font = `${110 + f * 40}px ${FONT_NUM}`;
      c.lineWidth = 10;
      c.strokeStyle = 'rgba(10,12,20,0.55)';
      const txt = n > 0 ? String(n) : '¡DALE!';
      c.strokeText(txt, this.W / 2, this.H * 0.42);
      c.fillStyle = n > 0 ? '#ffffff' : '#ffb020';
      c.fillText(txt, this.W / 2, this.H * 0.42);
    }
  }
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

/** Lightens (amount > 0) or darkens a #rrggbb colour. */
export function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(amount < 0 ? v * (1 + amount) : v + (255 - v) * amount)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

export { IN_THROTTLE };
