// Brings the new plus build's move animations into our battle scene, and
// nothing else from that file (the medicine limit stays out).
// node anim-port.mjs <scenes/battle.mjs>
import { readFileSync, writeFileSync } from 'node:fs';
const file = process.argv[2];
let s = readFileSync(file, 'utf8');
const rep = (a, b) => {
  const n = s.split(a).length - 1;
  if (n !== 1) throw Error(`expected one match (${n}): ${a.slice(0, 80)}`);
  s = s.replace(a, b);
};

rep(`import { inFieldSpace } from '../render/field.mjs';`,
  `import { inFieldSpace } from '../render/field.mjs';
import { MoveAnimation, preloadMoveAnimations } from '../render/move-animation.mjs';`);

rep(`  /** What was playing before the fight, for an evolution after it to go back to. */
  let musicBefore`, `  /** The move being played out on the field, if it has an animation. */
  let moveAnimation = null;
  /** What was playing before the fight, for an evolution after it to go back to. */
  let musicBefore`);

rep(`      loadBattler('player', session.active);
      loadFoeSprite();
      if (backdrop)`, `      loadBattler('player', session.active);
      loadFoeSprite();
      // Every move either side can use, so its art and sound are there when it is.
      preloadMoveAnimations(friendly ? friendlyTeams.flat() : [session.active, ...foes], app.audio);
      if (backdrop)`);

rep(`      screenRoot.style.visibility = 'hidden';
      return screenRoot;
    },
`, `      screenRoot.style.visibility = 'hidden';
      return screenRoot;
    },

    unmount() { moveAnimation?.stop(); },
`);

rep(`      playerBattler?.update(deltaMs);
      foeBattler?.update(deltaMs);
      updateTosses(deltaMs, app);`, `      moveAnimation?.update(deltaMs);
      playerBattler?.update(deltaMs);
      foeBattler?.update(deltaMs);
      updateTosses(deltaMs, app);`);

rep(`      if (beat > 0) return;

      if (queue.length === 0) {`, `      if (beat > 0) return;
      moveAnimation?.stop();
      moveAnimation = null;

      if (queue.length === 0) {`);

rep(`        if (backdropImage) drawBackdrop(field, backdropImage);
        drawLeader(field);
        foeBattler?.draw(field);
        playerBattler?.draw(field);
        drawTosses(field);`, `        if (backdropImage) drawBackdrop(field, backdropImage);
        moveAnimation?.drawLayer(field, 0);
        moveAnimation?.drawCells(field, true);
        drawLeader(field);
        if (moveAnimation) {
          moveAnimation.drawActor(field, foeBattler);
          moveAnimation.drawActor(field, playerBattler);
          moveAnimation.drawCells(field, false);
          moveAnimation.drawLayer(field, 1);
        } else {
          foeBattler?.draw(field);
          playerBattler?.draw(field);
        }
        drawTosses(field);`);

// A friend battle's log is already turned to this window's side (see
// friendlyView), so "player" is always the Pokémon in front here and the
// animation runs from the right one to the right one in both windows.
rep(`        if (entry.data?.reveal) battlerFor(entry.side)?.comeBack();
        // Named on the turn it charges too, but nothing is thrown yet.
        if (!entry.data?.charging) battlerFor(entry.side)?.setPose('attack');
        break;`, `        if (entry.data?.reveal) battlerFor(entry.side)?.comeBack();
        if (move) {
          moveAnimation = MoveAnimation.start(entry.data.move, entry.side, Boolean(entry.data.charging),
            playerBattler, foeBattler, PLAYER_SPOT, FOE_SPOT, app.audio, move.target === 'user');
          if (moveAnimation) return Math.max(BEAT_MS.default, moveAnimation.duration);
        }
        // A move with no animation keeps the attack pose; named on the turn
        // it charges too, but nothing is thrown yet.
        if (!entry.data?.charging) battlerFor(entry.side)?.setPose('attack');
        break;`);

writeFileSync(file, s);
console.log('ported');
