import { state } from './state.js';
import { rand, randInt } from './utils.js';
import { ENEMY_TYPES } from '../data/enemies.js';

export const SCALING = {
  KILLS_PER_TIER: 10,
  HP_GROWTH_BASE: 1.15,
  DAMAGE_EXPONENT: 0.4,
};

export const INFINITY_MAX_GENERATIONS = 2;
export const MAX_ENEMIES_HARD_CAP = 80;

export function getClass(typeId) {
  const def = ENEMY_TYPES.find(t => t.id === typeId);
  return def ? def.class : 'standard';
}

export function getHpMult() {
  return Math.pow(1.15, state.kills / 10);
}

export function getDamageMult() {
  return Math.pow(getHpMult(), 0.4);
}

export function pickEnemyType(wave) {
  const types = ['normal'];
  if (wave >= 1) types.push('fast', 'tank', 'shooter', 'splitter', 'kMelee', 'kRanged');
  if (wave >= 3) types.push('shield', 'explosive');
  if (wave >= 5) { types.push('fraction', 'dasher', 'elite'); }
  if (wave >= 6) types.push('bomber');
  if (wave >= 8) types.push('negative', 'voidcaller');
  if (wave >= 10) types.push('imaginary');
  if (wave >= 12) types.push('prime');
  if (wave >= 15) types.push('exponent');
  if (wave >= 20) types.push('infinity');

  const tier = Math.floor(state.kills / 10);
  if (tier > 0 && tier % 3 === 0 && state.wave >= 5 && Math.random() < 0.5) {
    return 'elite';
  }
  const weights = {
    normal: 30, fast: 15, tank: 15, shooter: 10, splitter: 8,
    shield: 8, explosive: 6, dasher: 6, bomber: 5, negative: 5,
    imaginary: 5, prime: 5, exponent: 3, infinity: 1, fraction: 3, elite: 2,
    voidcaller: 4, kMelee: 14, kRanged: 12,
  };
  const pool = types.filter(t => weights[t]);
  const total = pool.reduce((s, t) => s + weights[t], 0);
  let r = rand(0, total);
  for (const t of pool) {
    r -= weights[t];
    if (r <= 0) return t;
  }
  return 'normal';
}
