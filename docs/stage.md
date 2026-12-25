# The 3D stage

The stage is built in Blender and drawn by the game's own renderer (`apps/web/src/render/aurora`, the players by `apps/web/src/render/players`). Three scripts regenerate everything the repository ships in `apps/web/public/stage/aurora`, and a fourth the players in `apps/web/public/players`:

```
blender -b --factory-startup -P tools/stage/aurora/build_venue.py -- --out apps/web/public/stage/aurora
blender -b --factory-startup -P tools/stage/aurora/build_scenery.py -- --out apps/web/public/stage/aurora
blender -b --factory-startup -P tools/stage/aurora/build_cast.py -- --out apps/web/public/stage/aurora
blender -b --factory-startup -P tools/stage/players/build_players.py -- --out apps/web/public/players
```

`build_venue.py` makes the stage geometry, its baked contact shading and the positions the game needs (cameras, fixtures, band marks, pyro); add `--save some.blend` to open the result in Blender. `build_scenery.py` makes the land, the lake and the festival grounds around it.

`build_cast.py` makes the crowd. The people are public-domain (CC0) characters by [Quaternius](https://quaternius.com/), brought onto one small skeleton, reduced for the crowd and baked together with their animation loops. One crowd loop, the dance, comes from Quaternius's animation library; the others are written as motion in the script, timed to the beat. The script reads the packs from `local-audio/open-characters/`, which is not part of the repository; to rebuild the crowd, download these three from quaternius.com and unpack each into a folder of its own there:

- Ultimate Modular Men, as `modular-men`
- Ultimate Modular Women, as `modular-women`
- Universal Animation Library (the free standard version), as `ual1`

## The players

`build_players.py` makes the 24 characters a player can be, each on all four parts (name some to build only those: `-- gus blaze:drums`). They are modelled in code beside it, as comic figures: `cast.py` and `goofy.py` say who they are, `people.py` puts a person together, `hands.py` and `gear.py` make their hands and instruments, and `kit.py` has the shapes all of it is made of. A character is modelled in the pose they play in, with the fingers on the strings or round the stick, and that pose is what the loops start from: each loop is a function of the beat in `build_players.py`, which moves the joints and solves the arms and legs onto their targets. `STYLE` there gives each character their own way of moving.

It writes one file per character and part, `<id>-<part>.figure`, some 200 KB: the mesh, its colours as a palette, and the loop as one matrix per joint and frame. The game fetches the ones it needs (`apps/web/src/render/players/figure.ts`) and draws each twice (`players.ts`): filled in two tones with dots between them, and a little larger, inside out, as the ink line. A player's own colours change the palette, so nothing is built again for them.

Stickers a player wears are printed on that mesh. After building figures, run `node tools/stage/players/find_spots.mjs` (about a minute): it looks for four places on each that are flat, large and in sight, and writes them to `apps/web/src/render/players/spots.json` as a triangle, a point on it and a size. The game unrolls the surface round such a point (`wrap.ts`) and draws the triangles it finds once more with the sticker on them, on the same joints, so it bends as the cloth does.

To add a character: describe them in `cast.py` or `goofy.py`, build them, add their id to `CHARACTERS` in `packages/core/src/net/protocol.ts` and a portrait to `apps/web/src/ui/players/`. A character for one server only needs none of this: `template.py` and `export_figure.py` beside it make one from any Blender file ([guide](server-characters.md)). Both ways write the file with `figure_file.py`.

The menus' pictures of the band, still and moving, are taken from the same figures by `tools/stage/players/pictures.py` (it says how). A player in a look of their own is pictured by the game itself, when needed.

## Drawing it

The game draws the stage in a worker of its own (`apps/web/src/render/stage/StageView.ts`): the page hands the canvas over (`OffscreenCanvas`) and only tells the stage what the music is doing, so however long a stage frame takes, the menus, the highway and the input never wait for it. Where a worker cannot draw with WebGL, the same code runs on the page instead. Its shaders are compiled in parallel before its first frame, and only the few people close to the camera are drawn with the detailed figure.

During development, `/#stage?preset=high&shot=hero&level=0.9` shows the stage alone with a simulated song (`&who=gus,pixel,rook,nova` puts characters on lead, bass, drums and vocals, `&ring=8` shows a Showdown's ring; drawn on the page, so `window.__stage` can be reached from the console).

## Optional: downloaded characters

The game can use other rigged characters with motion-captured animation in place of its own crowd. They are not part of this repository, because their licence allows shipping them inside a game but not passing them on. To use them on your machine:

1. Download the files named at the top of `tools/stage/aurora/build_people.py` from [Mixamo](https://www.mixamo.com/) as FBX into `local-audio/mixamo/`: the characters in T-pose, the animations without skin.
2. Run `blender -b --factory-startup -P tools/stage/aurora/build_people.py`.

The script reduces the crowd characters to a few hundred triangles, bakes their textures into vertex colours, retargets the crowd animations onto each of them and writes the result to `apps/web/public/stage/aurora/local/`, which git ignores. When that folder exists the game loads it instead of the default crowd, in development and in builds made from that checkout. Check the characters' current terms before you distribute such a build.

Both scripts write the same format: plain meshes whose vertices carry up to four joints and weights, and a small texture of joint matrices per animation frame, which the game uses to animate thousands of instances in a vertex shader.
