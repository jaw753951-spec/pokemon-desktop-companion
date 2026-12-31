# The move animations as they were made, with their own sounds

The move animations from before they were given Emerald's battle effects
(plus build commit 7086c59, 2026-12-24). Nothing here ships with the game.

- `move-animations.json`: the animation data of 836 moves as converted from The
  Gen 9 Move Animation Project, each still pointing at the sound it came with.
- `move-animations/`: those sounds (`s*.wav`, `.ogg`, `.mp3`), from the same
  project. The game does not use them.

`dev/tools/move-sounds.mjs` reads `move-animations.json` here by default and
places the Emerald sounds at the moments these ones played.

It is older than the game's animations: commit fcecfd5 later reworked 94
moves' pictures and timing and added Vise Grip, so the tool's output from this
file matches what ships for 742 of its 836 moves (checked 2026-12-31). The
shipped data is `data/vendor/plus/generated/move-animations.json`, which the
asset build lays over its own: a rerun only takes effect once copied there,
and would undo those reworks unless they are carried over.

Credits: `dev/build/extra/Move Animation Credits.txt`.
