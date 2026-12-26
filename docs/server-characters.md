# Characters of your own for your server

A server can add characters to the game for everyone who plays on it. Players signed in there find them in the character picker of the **You** tab, after the game's own and under the server's name, and everyone in a party sees them on stage. The files stay on the server: the game downloads a character when someone who plays as it is first seen, and keeps it for replays opened later. Players who want none of it switch off Settings → Online → **The server's own characters**.

**You answer for what your server hands out.** Add only characters you made yourself or have the right to pass on. A figure from another game, a film or a brand is not yours to share, whatever file it came in, and neither is one whose licence lets you use it but not give it to others.

## Adding one

Admins do this in the game: Online → **Run the server** → **Characters** (`8`) → **Add a character** (`A`). Choose their `.figure` files, one for each part they play, give them a name, and they are there for everyone at once. A character need not play every part: on the others the band's own member stands in. **Rename** and **Remove** are beside each one; whoever plays as a removed character is the band's own again, on every screen, at once. Moderators see the list and cannot change it.

What a server takes:

|                                    | At most                                          |
| ---------------------------------- | ------------------------------------------------ |
| A `.figure` file                   | 1 MB                                             |
| Vertices, triangles                | 40,000 and 60,000 (the game's own have half)     |
| Joints                             | 32                                               |
| Colours                            | 48                                               |
| The loop                           | 16 beats, 192 frames                             |
| Characters on the server           | 50 (`SOUNDWAVE_CONTENT_ITEMS`; `0` switches off) |
| What they take on its disk, in all | 100 MB (`SOUNDWAVE_CONTENT_MB`)                  |

A figure is numbers and colours only. The game looks at a file before it is sent, the server when it arrives, and every player's game again before it is drawn; nothing in it is ever run.

## Making one

You need [Blender](https://www.blender.org/) 5, [Node.js](https://nodejs.org/) 24.7 or newer, and a copy of this repository (**Code** → **Download ZIP** on GitHub, or `git clone`). Run the commands in its folder.

1. **Make a file to start from.** It holds a simple figure at each part, with bones, a loop and an instrument:

   ```bash
   blender -b --factory-startup -P tools/stage/players/template.py -- zed.blend
   ```

2. **Make it yours** in Blender. There is one scene for each part: `vocals`, `lead`, `bass` and `drums`. Delete the scenes of parts your character does not play.
   - Change the meshes, or put your own on the bones: weight them to the armature, or parent them to a bone. Keep the figure facing the front view, feet on the floor, about 1.8 m tall.
   - Keep the names of the bones: they are how the game finds the head for the picture, and the places for stickers. You may add up to 12.
   - To move the figure, move its hips, chest and head, and the bones the hands and feet are pulled to: `grip_l`, `grip_r`, `step_l`, `step_r`. Only bones may move. The scene's frames are the loop, four beats long (eight for vocals; the scene's custom property `beats`), and it runs round without a stop, so the frame after the last one has to look like the first.
   - A material is one plain colour, its Base Color. Pictures and nodes are not used. A word in brackets in its name says what it is:

     | In the name    | What it is                                                     |
     | -------------- | -------------------------------------------------------------- |
     | `[top]`        | Clothes the player's own colour for the top replaces           |
     | `[bottom]`     | The same for the bottom                                        |
     | `[finish]`     | The instrument's paint, which the player's own colour replaces |
     | `[instrument]` | Anything else of the instrument                                |
     | `[skin]`       | Skin                                                           |
     | `[flat]`       | A drawing, such as eyes and a mouth: no shading and no outline |
     | none of these  | Anything else that is worn: shoes, a hat, hair                 |

     The material's custom property `outline` sets how thick its ink line is, in millimetres.

3. **Write the figure files.** They land beside the `.blend`: `zed-lead.figure` and so on. Whatever is wrong with a scene is said in a sentence.

   ```bash
   blender -b zed.blend -P tools/stage/players/export_figure.py
   ```

4. **Find the places for stickers** (optional). Without this, players cannot see their stickers on the character:

   ```bash
   node tools/stage/players/find_spots.mjs --into zed-vocals.figure zed-lead.figure zed-bass.figure zed-drums.figure
   ```

5. **Add them** on the Admin page, as above.

How the figures are drawn is in [The 3D stage](stage.md#the-players); the file is read by `packages/core/src/players/figure.ts`.

## Optional realistic materials (experimental)

Under **Settings → Online → From the server**, Classic keeps the existing look and
does not request materials. Auto samples 120 live stage frames and requires a
95th percentile frame interval of at most 16.7 ms. It keeps monitoring after an
upgrade and drops back on a slow window. High requests the authored resolution
up to 1024 px. Soundwave shading adds comic shadows, dots, rim and outlines locally.
The toggle affects enhanced fills only. Stickers retain their existing shader and
placement. Neither preference travels with an avatar or replay.

### Authoring

Finish the v1 files, including sticker placement, before preparing the companion.
Use Blender's Python console with the repository's tools/stage/players directory
on sys.path. Import export_material, then call obj = export_material.reference(path)
for each final file. The mesh uses game coordinates and original triangle order.
Unwrap the Atlas layer in the unit square without editing topology or moving
vertices. Pad islands and bake without scene lighting. Keep the UV layer active.
Use a shared atlas for every role. Save your authoring scene separately.

Call export_material.export(output, roles, base, normal, surface) in object mode.
Each roles entry is a tuple of final path, reference object and a list of integer
material types in v1 palette order. The indices are 0 cloth, 1 leather, 2 hair,
3 eye, 4 skin, 5 paint and 6 metal. Supply three square NumPy uint8 arrays with
four channels and the top row first at either 512 or 1024 px.

- Base RGB is sRGB. Alpha 0 keeps literal colour for logos. Alpha 255 multiplies
  linear RGB by the swatch including the player's dye. Use white for full palette
  colour and greys for weave. Intermediate alpha blends the two.
- Normal RG is linear tangent XY remapped from −1…1 to 0…255, positive Y up.
  Bake with MikkTSpace. Blue and alpha are unused.
- Surface RGBA is linear roughness, metalness, occlusion and skin or eye mask.
  Author the roughness and grain for each surface in these maps.

The exporter calculates Mikk tangents and writes a little-endian uint32 JSON
length, up to 16 KiB UTF-8 JSON, then three PNG chunks and one corner chunk per
bound role. Offsets start after JSON. Maps use one IDAT, RGBA8 and filter zero.
Each corner stores two little-endian UNORM16 UVs and four SNORM8 tangent components
including handedness. The reader splits seams up to 65,535 render vertices per
role. Every chunk and final v1 file is SHA-256 bound. Total maximum is 8 MiB.

### Check and compare

From the repository root with Node 24 and workspace dependencies installed, run

```sh
node tools/stage/players/check_material.mjs band.swmat lead.figure bass.figure drums.figure vocals.figure
node apps/web/scripts/material-review.mjs lead.figure band.swmat
```

Pass all bound figures to the first command. The second generates a private HTML
file under test-results containing one figure and its maps. Open it locally and
move the beat slider. All three views use Studio framing, distance 9, yaw and
phase zero, spot 1 and identical lights. Keep the generated page private.

An admin can select the companion alongside the figures when adding a character.
Older servers receive only the v1 files and picture. On upgraded servers, signed-in
clients discover support at GET /materials and obtain size and digest at
GET /materials/{id}/{part}. Append /{digest} for that part and the shared maps.
The legacy file list excludes the companion. Its storage counts toward quota.

### Review scope

The initial proof uses procedural test textures and a projected UV layout. It
does not establish authored material quality. One resolution ships per bundle.
Repeated roles share uploaded textures within a Players instance, but separate
role downloads include the maps again. CPU decoding on the client occurs in
the calling context. The stage worker handles its own decoding. Distance-based
selection, separate high and low downloads, a global memory budget across
contexts, and optional higher precision normals remain future work.

Before release, check silhouettes, sticker anchors and print across eight beats
and three distances for every role. Measure warmed frame times on physical
desktop and phone GPUs, cold joins, eviction and mixed-version multiplayer,
including Showdown, removal and offline replay. The offline proof measures
neither GPU time nor network behavior.
