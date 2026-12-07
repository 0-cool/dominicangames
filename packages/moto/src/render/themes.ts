import type { ThemeId } from '../sim/levels.ts';

export type PropKind = 'palm' | 'pine' | 'lamp' | 'house' | 'cactus' | 'rock' | 'fence' | 'bush' | 'tower';

export interface Theme {
  sky: [string, string, string];
  sun: { color: string; x: number; y: number; r: number; glow: string };
  /** Far silhouette (mountains / skyline / dunes) and its parallax style. */
  far: { color: string; kind: 'mountains' | 'skyline' | 'dunes' | 'peaks'; height: number };
  mid: { color: string; kind: 'hills' | 'sea' | 'forest' | 'dunes' | 'fields' | 'city' | 'cliffs'; height: number };
  /** Sea band drawn at the horizon (null = no sea). */
  sea: string | null;
  ground: { top: string; topWidth: number; fill: string; deep: string; stripe: string | null };
  props: { kind: PropKind; every: number; jitter: number }[];
  dust: string;
  fog: string | null;
  clouds: number;
}

export const THEMES: Record<ThemeId, Theme> = {
  malecon: {
    sky: ['#4f8fe0', '#9cc8f0', '#ffd9a8'],
    sun: { color: '#fff2c4', x: 0.78, y: 0.22, r: 46, glow: 'rgba(255,214,140,0.45)' },
    far: { color: '#7f9cc4', kind: 'skyline', height: 0.26 },
    mid: { color: '#2b8fb8', kind: 'sea', height: 0.12 },
    sea: '#2794bf',
    ground: { top: '#6e737d', topWidth: 0.35, fill: '#4a4e58', deep: '#2f323a', stripe: '#f3d36b' },
    props: [
      { kind: 'palm', every: 14, jitter: 6 },
      { kind: 'lamp', every: 22, jitter: 0 },
    ],
    dust: 'rgba(200,200,205,0.6)',
    fog: null,
    clouds: 5,
  },
  jarabacoa: {
    sky: ['#3f86d6', '#8cc3ef', '#d6f0ff'],
    sun: { color: '#fffbe0', x: 0.2, y: 0.18, r: 38, glow: 'rgba(255,250,210,0.4)' },
    far: { color: '#5f8fa8', kind: 'mountains', height: 0.42 },
    mid: { color: '#2f6b48', kind: 'forest', height: 0.24 },
    sea: null,
    ground: { top: '#5aa83c', topWidth: 0.4, fill: '#7a5534', deep: '#4c3320', stripe: null },
    props: [
      { kind: 'pine', every: 9, jitter: 5 },
      { kind: 'fence', every: 30, jitter: 8 },
    ],
    dust: 'rgba(150,115,80,0.6)',
    fog: null,
    clouds: 6,
  },
  samana: {
    sky: ['#2fa3e6', '#7fd3f5', '#e6fbff'],
    sun: { color: '#fffde8', x: 0.65, y: 0.14, r: 44, glow: 'rgba(255,255,220,0.5)' },
    far: { color: '#3d8f7a', kind: 'mountains', height: 0.2 },
    mid: { color: '#1fb3c4', kind: 'sea', height: 0.14 },
    sea: '#22c2cf',
    ground: { top: '#f4dca2', topWidth: 0.45, fill: '#e0c07f', deep: '#c49e5e', stripe: null },
    props: [
      { kind: 'palm', every: 9, jitter: 5 },
      { kind: 'bush', every: 17, jitter: 6 },
    ],
    dust: 'rgba(240,215,160,0.7)',
    fog: null,
    clouds: 3,
  },
  bani: {
    sky: ['#e8823a', '#ffc27a', '#ffe8c2'],
    sun: { color: '#fff0c2', x: 0.75, y: 0.3, r: 58, glow: 'rgba(255,180,90,0.5)' },
    far: { color: '#d99a5c', kind: 'dunes', height: 0.22 },
    mid: { color: '#e9b273', kind: 'dunes', height: 0.16 },
    sea: '#3a9fc0',
    ground: { top: '#f2c98a', topWidth: 0.5, fill: '#e3b06c', deep: '#c48c4c', stripe: null },
    props: [
      { kind: 'cactus', every: 16, jitter: 8 },
      { kind: 'bush', every: 23, jitter: 9 },
    ],
    dust: 'rgba(240,200,140,0.75)',
    fog: null,
    clouds: 1,
  },
  constanza: {
    sky: ['#7da6c9', '#bcd3e3', '#eef3f5'],
    sun: { color: '#ffffff', x: 0.3, y: 0.2, r: 34, glow: 'rgba(255,255,255,0.35)' },
    far: { color: '#6d8a99', kind: 'peaks', height: 0.55 },
    mid: { color: '#557a52', kind: 'fields', height: 0.3 },
    sea: null,
    ground: { top: '#4d9a43', topWidth: 0.35, fill: '#5a3d28', deep: '#3a2718', stripe: null },
    props: [
      { kind: 'pine', every: 7, jitter: 4 },
      { kind: 'fence', every: 18, jitter: 4 },
    ],
    dust: 'rgba(120,95,70,0.6)',
    fog: 'rgba(235,242,247,0.35)',
    clouds: 8,
  },
  santiago: {
    sky: ['#3a3f8f', '#d9708a', '#ffc58a'],
    sun: { color: '#ffd08a', x: 0.82, y: 0.4, r: 52, glow: 'rgba(255,150,110,0.45)' },
    far: { color: '#5a4f7d', kind: 'skyline', height: 0.3 },
    mid: { color: '#7c5f7a', kind: 'city', height: 0.22 },
    sea: null,
    ground: { top: '#5e6168', topWidth: 0.3, fill: '#a09a90', deep: '#6d675d', stripe: '#f0f0f0' },
    props: [
      { kind: 'house', every: 11, jitter: 3 },
      { kind: 'lamp', every: 16, jitter: 0 },
      { kind: 'tower', every: 220, jitter: 0 },
    ],
    dust: 'rgba(190,185,175,0.6)',
    fog: null,
    clouds: 4,
  },
  barahona: {
    sky: ['#1d5fbf', '#5fa8e8', '#c6e6ff'],
    sun: { color: '#fffbe6', x: 0.5, y: 0.12, r: 40, glow: 'rgba(255,255,230,0.4)' },
    far: { color: '#3b6f8f', kind: 'mountains', height: 0.32 },
    mid: { color: '#0d6fa8', kind: 'sea', height: 0.2 },
    sea: '#0f7fc2',
    ground: { top: '#c9774a', topWidth: 0.3, fill: '#9e5634', deep: '#6b3820', stripe: null },
    props: [
      { kind: 'palm', every: 18, jitter: 8 },
      { kind: 'rock', every: 11, jitter: 6 },
    ],
    dust: 'rgba(190,120,80,0.6)',
    fog: null,
    clouds: 4,
  },
  pico: {
    sky: ['#2d2a6b', '#8a6fb5', '#f5c7b0'],
    sun: { color: '#ffe3c2', x: 0.15, y: 0.42, r: 42, glow: 'rgba(255,190,160,0.45)' },
    far: { color: '#4b4a7a', kind: 'peaks', height: 0.6 },
    mid: { color: '#3f5a54', kind: 'forest', height: 0.3 },
    sea: null,
    ground: { top: '#7b8a6b', topWidth: 0.25, fill: '#6a5f55', deep: '#433c36', stripe: null },
    props: [
      { kind: 'rock', every: 8, jitter: 5 },
      { kind: 'pine', every: 13, jitter: 6 },
    ],
    dust: 'rgba(160,150,140,0.6)',
    fog: 'rgba(240,220,230,0.25)',
    clouds: 7,
  },
};
