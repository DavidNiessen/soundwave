# Releases

How Soundwave is versioned, built and published. To get the game, use the [latest release](https://github.com/DavidNiessen/soundwave/releases/latest) or [play in the browser](https://soundwave.niessen.dev).

Every push to `main` is checked, and the desktop app is built for Windows, macOS and Linux and published as a **pre-release** (version: the next patch with the run number, such as `0.1.1-42`, or a version raised ahead of its release, such as `1.0.0-42`) for trying the newest work. Only the newest three are kept. Installed apps never update to a pre-release.

A **full release** is started by hand: Actions › **Release** › Run workflow, choosing which part of the version to raise (or an exact version). It checks `main`, commits the version and tags it, builds and signs the app for all three systems, publishes the release with the updater's `latest.json`, and deploys the website to GitHub Pages. The website is only ever deployed from a full release.

The desktop app looks for a new full release when it starts (Settings → Library and updates; it can be switched off) and shows an **Update** button on the main menu when there is one. Installing downloads the release, checks its signature against the public key in `apps/desktop/src-tauri/tauri.conf.json`, installs it and starts again. The matching private key is the repository secret `TAURI_SIGNING_PRIVATE_KEY`; without it a release cannot be built, and if it is lost, installed apps can no longer update themselves, so keep a copy somewhere safe.

The workflows are in `.github/workflows`: `ci.yml` (checks, also on pull requests), `prerelease.yml` and `release.yml`.
