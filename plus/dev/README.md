# Tests for the plus build

A copy of the original repository's `dev/`, with the tests brought in line with
what plus changed. Nothing in here is packed into the game.

Run from the folder above this one:

    node --test "dev/test/**/*.test.mjs"
    node dev/node_modules/typescript/bin/tsc -p dev/tsconfig.json

- `node_modules` is a link to `C:\pokemon-destop-companion\node_modules`. If that
  repository moves, the link has to be made again.
- `vendor` holds the source sprites (`data/vendor` in the original repository).
  It lives here because `data` is a link into the installed game.
- Do not run `tools/assets.mjs` here: `data` and `assets` are links into the
  installed game, so it would overwrite plus's own data with the original's.
