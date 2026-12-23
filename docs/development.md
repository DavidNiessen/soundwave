# Development

Setup and checks are in the [README](../README.md#build-it-or-build-on-it) and [CONTRIBUTING.md](../CONTRIBUTING.md).

## Layout

The repository is one pnpm workspace. An app may use packages, a package may use other packages, and nothing imports from an app.

| Folder              | What it is                                                                                                                       |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`          | The game (`@soundwave/web`): everything on screen, played in the browser and inside the desktop app                              |
| `apps/desktop`      | The desktop app (`@soundwave/desktop`): the Tauri shell in `apps/desktop/src-tauri/`, with native sound, haptics and analysis    |
| `apps/server`       | The Soundwave server (`@soundwave/server`), run by Node as it is                                                                 |
| `packages/core`     | What the game and the server share: charts, judging and scoring, replays, their messages, the `.soundwave` file                  |
| `packages/analysis` | From sound to charts: beats, drums, pitch lines, harmony, and the charts made from them. No browser needed                       |
| `packages/client`   | The connection to a server: signing in, the player's identity, the socket and the clock                                          |
| `packages/brand`    | The typeface and the band pictures the game and the server's invite page show                                                    |
| `tools`             | What makes the committed assets (stage, players, audio, icons, models) and tunes the charts (`tools/charts`, `pnpm dev:analyze`) |
| `models`            | The models the game downloads or the tools read                                                                                  |
| `docs`              | The guides                                                                                                                       |

Packages are used as their TypeScript source, without a build step: `import { GameSession } from '@soundwave/core/game/GameSession'` is `packages/core/src/game/GameSession.ts`. Node runs `packages/core` directly (the server does), so it has no enums or parameter properties, and imports inside the packages end in `.ts`. Versions that several packages use are in the `catalog` of `pnpm-workspace.yaml`. The commands below run from the repository's root.

## Desktop app

The desktop app needs the [Tauri prerequisites](https://tauri.app/start/prerequisites/): Rust (rustup), the MSVC C++ build tools and WebView2 (on Windows).

```bash
pnpm tauri dev      # run the desktop app
pnpm tauri build    # build an installer (NSIS/MSI on Windows)
```

The installers are not signed with a Windows or Apple developer certificate yet: Windows asks to confirm the first start (More info, Run anyway), and macOS wants the app opened once with a right-click and Open.

## Production web build

```bash
pnpm build          # outputs static files to apps/web/dist/
pnpm preview
```

The analysis runs its model on several threads, which needs the page to be served with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. A host that cannot send them (GitHub Pages) gets them from a small service worker, `apps/web/public/coi-sw.js`, which the page registers by itself. Set `BASE_PATH` when the site is not served from the root (`BASE_PATH=/soundwave/ pnpm build`).

## Tests

```bash
pnpm test                                    # everything
pnpm exec vitest run --project '@soundwave/analysis'   # one app or package
```

Unit tests cover:

- tempo, beat and drum timing on synthetic audio;
- the beat model's spectrogram, its windows and its peak picking;
- HPSS;
- bass and lead pitch extraction;
- chart invariants: lanes, gaps, chords, sustains, determinism, density by difficulty;
- judging, scoring and overdrive;
- the track editor: beat grids and snapping, finding a tempo and the sounds of a song by listening, every edit and its undo, the tools, easier charts written from harder ones, edited charts in storage, in song files and in play.
