import { state } from './state.js';
import { rand, randInt, rng } from './utils.js';
import { ENEMY_TYPES, ENEMY_UNLOCK_WAVE } from '../data/enemies.js';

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
  for (const [id, unlockWave] of Object.entries(ENEMY_UNLOCK_WAVE)) {
    if (wave >= unlockWave) types.push(id);
  }
  if (wave >= 5) types.push('elite');

  const tier = Math.floor(state.kills / 10);
  if (tier > 0 && tier % 3 === 0 && state.wave >= 5 && rng() < 0.5) {
    return 'elite';
  }
  const pool = types
    .map(id => ENEMY_TYPES.find(t => t.id === id))
    .filter(t => t && t.weight > 0);
  const total = pool.reduce((s, t) => s + t.weight, 0);
  let r = rand(0, total);
  for (const t of pool) {
    r -= t.weight;
    if (r <= 0) return t.id;
  }
  return 'normal';
}
