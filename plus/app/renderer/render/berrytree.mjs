/**
 * A berry tree with its fruit picked off it.
 *
 * Emerald never drew one: there a picked tree is gone, back to bare earth.
 * Its sheets hold the tree grown, in flower and in fruit, and the grown one —
 * the only one with nothing on it — is a younger tree, shorter and with less
 * of a trunk, so a tree shown as that shrank the moment it was picked. The
 * tree in flower and the tree in fruit are the same drawing with different
 * things hung on it, though, so what the two agree on is the tree itself.
 */

/** One frame of a berry sheet, and the two frames of each stage, in pixels. */
export const TREE_WIDTH = 16;
export const TREE_HEIGHT = 32;

/**
 * The tree's two sway frames with nothing on it, side by side.
 *
 * @param {Uint8ClampedArray|Uint8Array} sheet RGBA, six frames in a row:
 *   grown, in flower, in fruit, two of each
 * @param {number} [sheetWidth]
 * @returns {Uint8ClampedArray} RGBA, `TREE_WIDTH * 2` by `TREE_HEIGHT`
 */
export function pickedTree(sheet, sheetWidth = TREE_WIDTH * 6) {
  /** A pixel as one number, or -1 where there is nothing. */
  const at = (frame, x, y) => {
    const from = (y * sheetWidth + frame * TREE_WIDTH + x) * 4;
    return sheet[from + 3] ? (sheet[from] << 16) | (sheet[from + 1] << 8) | sheet[from + 2] : -1;
  };

  // The colours of the tree before anything grew on it.
  const own = new Set();
  for (let frame = 0; frame < 2; frame++) {
    for (let y = 0; y < TREE_HEIGHT; y++) for (let x = 0; x < TREE_WIDTH; x++) own.add(at(frame, x, y));
  }

  const out = new Uint8ClampedArray(TREE_WIDTH * 2 * TREE_HEIGHT * 4);
  for (let sway = 0; sway < 2; sway++) {
    /** @type {Map<number, number|null>} each pixel of the tree; null where something hung in front of it */
    const tree = new Map();
    for (let y = 0; y < TREE_HEIGHT; y++) {
      for (let x = 0; x < TREE_WIDTH; x++) {
        const flower = at(2 + sway, x, y);
        const fruit = at(4 + sway, x, y);
        // Only on one of the two: a petal or a berry past the leaves' edge.
        if (flower < 0 || fruit < 0) continue;
        let color = null;
        if (flower === fruit || own.has(flower)) color = flower;
        else if (own.has(fruit)) color = fruit;
        tree.set(y * TREE_WIDTH + x, color);
      }
    }
    fillIn(tree);
    for (const [spot, color] of tree) {
      if (color === null) continue;
      const to = (Math.floor(spot / TREE_WIDTH) * TREE_WIDTH * 2 + sway * TREE_WIDTH + (spot % TREE_WIDTH)) * 4;
      out.set([color >> 16, (color >> 8) & 255, color & 255, 255], to);
    }
  }
  return out;
}

/**
 * Give the hidden pixels the colour most of their neighbours have, from the
 * edges of each gap inwards.
 *
 * @param {Map<number, number|null>} tree
 */
function fillIn(tree) {
  const around = [-1, 1, -TREE_WIDTH, TREE_WIDTH, -TREE_WIDTH - 1, -TREE_WIDTH + 1, TREE_WIDTH - 1, TREE_WIDTH + 1];
  for (;;) {
    /** @type {Array<[number, number]>} */
    const found = [];
    for (const [spot, color] of tree) {
      if (color !== null) continue;
      const counts = new Map();
      for (const step of around) {
        const beside = spot + step;
        if (Math.abs((beside % TREE_WIDTH) - (spot % TREE_WIDTH)) > 1) continue;
        const known = tree.get(beside);
        if (known != null) counts.set(known, (counts.get(known) ?? 0) + 1);
      }
      if (counts.size) found.push([spot, [...counts].sort((a, b) => b[1] - a[1])[0][0]]);
    }
    if (!found.length) return;
    for (const [spot, color] of found) tree.set(spot, color);
  }
}
