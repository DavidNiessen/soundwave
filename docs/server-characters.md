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
