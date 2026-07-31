import { readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

const ORDER = [
  'js/canvas.js',
  'js/camera.js',
  'js/utils.js',
  'js/state.js',
  'js/audio.js',
  'data/lore.js',
  'data/enemies.js',
  'data/characters.js',
  'data/keys.js',
  'js/effects.js',
  'js/hazards.js',
  'js/powerups.js',
  'js/enemy-utils.js',
  'js/enemy.js',
  'js/enemy-projectile.js',
  'js/boss.js',
  'js/katana-player.js',
  'js/player.js',
  'js/wave.js',
  'js/ui.js',
  'js/main.js'
];

let output = '// NULL — The Number Zero (built deployment bundle)\n';
output += '// All game logic in a single file for file:// protocol compatibility\n\n';

for (const rel of ORDER) {
  let code = '';
  try {
    code = readFileSync(join(__dirname, rel), 'utf-8');
  } catch (e) {
    console.error(`Build failed: could not read ${rel}:`, e.message);
    process.exit(1);
  }
  const stripped = code
    .split('\n')
    .filter(l => !l.trim().startsWith('import ') && !l.trim().startsWith('export {'))
    .map(l => l.replace(/^export (function|class|const|let) /, '$1 '))
    .join('\n');
  if (/(^|\n)\s*(import|export)\s/.test(stripped)) {
    const leaked = stripped.split('\n').find(l => /^\s*(import|export)\s/.test(l));
    console.error(`Build failed: ${rel} still contains '${leaked.trim()}' after stripping — resolve the leak, do not silence it`);
    process.exit(1);
  }
  output += `// === ${rel} ===\n${stripped}\n\n`;
}

try {
  writeFileSync(join(__dirname, 'js', 'game.js'), output);
} catch (e) {
  console.error(`Build failed: could not write js/game.js:`, e.message);
  process.exit(1);
}
console.log('Built js/game.js successfully');
