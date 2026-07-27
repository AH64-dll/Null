import { W, H } from './canvas.js';
import { rand, randInt, rng } from './utils.js';
import { FloatingText } from './effects.js';
import { Enemy } from './enemy.js';
import { Boss, BOSS_IDENTITIES } from './boss.js';
import { playWave, playBossAppear, playMilestone, playWaveComplete } from './audio.js';
import { state } from './state.js';
import { Pickup } from './powerups.js';
import { BOSS_ENCOUNTER_LINES } from '../data/lore.js';
import { showBossNameplate } from './ui.js';

export function spawnEnemy() {
  const baseValue = Math.floor(state.difficulty);
  const spread = Math.floor(state.difficulty * 0.5);
  const value = Math.max(1, baseValue + randInt(-spread, spread));

  let x, y;
  const side = randInt(0, 3);
  switch (side) {
    case 0: x = rand(-30, -10); y = rand(0, H); break;
    case 1: x = W + rand(10, 30); y = rand(0, H); break;
    case 2: x = rand(0, W); y = rand(-30, -10); break;
    case 3: x = rand(0, W); y = H + rand(10, 30); break;
  }

  const enemy = new Enemy(value, x, y);
  state.enemies.push(enemy);
}

export function spawnBoss() {
  const bossValue = 50 + state.wave * 10;
  const bossWave = state.wave - (state.wave % 5) || 5;
  const ident = BOSS_IDENTITIES[bossWave] || BOSS_IDENTITIES[5];
  let x, y;
  const side = randInt(0, 3);
  switch (side) {
    case 0: x = W / 2; y = -40; break;
    case 1: x = W / 2; y = H + 40; break;
    case 2: x = -40; y = H / 2; break;
    case 3: x = W + 40; y = H / 2; break;
  }

  const boss = new Boss(bossValue, x, y, state.wave);
  state.enemies.push(boss);
  state.bossActive = true;
  state.waveSpawnCount = 999;
  state.screenShake = 8;
  state.flashAlpha = 0.4;
  state.cameraZoom = 1;
  playBossAppear();

  showBossNameplate(ident.symbol, ident.name);

  const encLine = BOSS_ENCOUNTER_LINES[state.wave] || 'you do not belong in this column.';
  state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, encLine, '#777', 3.0, null, 16));
}

export function startWave() {
  state.wave++;
  state.waveTimer = 0;

  /*
  if (state.player && state.player.hasRelic && state.player.hasRelic('emptySet')) {
    state.player.shieldHp = Math.max(0, Math.floor(state.player.value * 0.1));
  }
  */

  state.waveState = 'active';
  state.waveSpawnCount = 0;
  playWave();
  state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, `WAVE ${state.wave}`, '#111', 1.5, null, 36));
  state.difficulty = 1 + state.wave * 1.5;

  if (state.wave % 5 === 0) {
    spawnBoss();
  }

  /*
  if (state.wave === 3 && state.player && !state.player.operators.includes('multiply')) {
    state.player.operators.push('multiply');
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 80, '× MULTIPLIER UNLOCKED', '#111', 2.5, null, 32));
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 40, 'Press Q to swap', '#888', 2.0, null, 18));
    playMilestone();
  }
  if (state.wave === 6 && state.player && !state.player.operators.includes('subtract')) {
    state.player.operators.push('subtract');
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 80, '− SUBTRACTOR UNLOCKED', '#111', 2.5, null, 32));
    playMilestone();
  }
  if (state.wave === 9 && state.player && !state.player.operators.includes('divide')) {
    state.player.operators.push('divide');
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 80, '÷ DIVIDER UNLOCKED', '#111', 2.5, null, 32));
    playMilestone();
  }
  if (state.wave === 12 && state.player && !state.player.operators.includes('equals')) {
    state.player.operators.push('equals');
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 80, '= EQUALIZER UNLOCKED', '#111', 2.5, null, 32));
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 40, 'Timed parry — click as enemy hits', '#888', 2.5, null, 16));
    playMilestone();
  }
  */

  state.spawnTimer = 0.5;
}

export function endWave() {
  state.waveState = 'rest';
  state.waveTimer = 0;
  playWaveComplete();
  for (let i = 0; i < 3; i++) {
    state.pickups.push(new Pickup(rand(100, W - 100), rand(100, H - 100), rng() < 0.5 ? 'hp' : 'value'));
  }
  if (state.wave > 1 && state.wave % 5 !== 0) {
    const evt = new CustomEvent('show-choice');
    document.dispatchEvent(evt);
  }
}
