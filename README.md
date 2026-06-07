# AMXX Bot Takeover

An **AMX Mod X** plugin for **Counter-Strike 1.6** that mirrors the CS:GO mechanic: when a
player dies, they press a key to **take over a teammate bot** and keep playing. Works with
any bot the server recognizes as a `BOT` (YAPB, ZBot, POD-bot, etc.).

## What this builds

- The plugin is written in **Pawn** (`src/scripts/takeover.sma`) and compiled to AMXX
  bytecode (`takeover.amxx`). AMXX plugins cannot be written in TypeScript — there is no
  TS→Pawn transpiler.
- The **tooling layer** is pnpm + TypeScript: [AMXXPack](https://github.com/Hedgefog/node-amxxpack)
  drives the Pawn compile, and `tools/package-release.ts` assembles an install-ready release.

## How the takeover works

On death → short death-cam delay → a `Press [key] to take over a bot` hint. On the keypress
the plugin snapshots a live teammate bot (position, health, armor, weapons, ammo), kicks the
bot, and force-respawns the dead player into that exact state. Bot detection is generic
(`is_user_bot`), so it works with any fake-client bot — there is no bot-framework dependency.

## Prerequisites

- **Node.js ≥ 20** and **pnpm** (`corepack enable`).
- A **Counter-Strike 1.6 server** with **AMX Mod X 1.10** and a bot framework installed
  (**YAPB**, **ZBot**, **POD-bot**, etc. — anything the server flags as a `BOT`).
- **i386 multiarch libraries** — `amxxpc` is a 32-bit binary. On WSL2 / 64-bit Linux, run
  once:

  ```sh
  sudo dpkg --add-architecture i386
  sudo apt update
  sudo apt install libc6:i386 lib32gcc-s1 lib32stdc++6
  ```

  Without this, `pnpm build` fails when AMXXPack tries to run `amxxpc`
  (`cannot execute binary file` / `No such file or directory`).

## Setup

```sh
pnpm install     # install AMXXPack + TypeScript tooling
pnpm bootstrap   # download the AMXX 1.10 compiler + cstrike includes into .compiler/
```

## Build

```sh
pnpm build       # compile the .sma and mirror assets/ -> dist/
pnpm watch       # recompile + re-copy assets on every save (primary dev loop)
pnpm rebuild     # clean + build
```

`pnpm build` produces a drop-in server tree under `dist/addons/amxmodx/`: the compiled
`plugins/takeover.amxx`, plus the default `configs/takeover.cfg` (the cvar config) and
`data/lang/takeover.txt`. AMXXPack copies anything under `assets/` into `dist/` verbatim —
`assets/` mirrors the server `addons/` tree, so just edit the cfg/lang there. Copy the
resulting `addons/` folder straight onto a server, or run `pnpm package` to get a versioned
`.zip` with an INSTALL.txt.

Install the recommended VS Code extension (`KliPPy.amxxpawn-language`) for inline syntax
checking and autocompletion.

## Package a release

```sh
pnpm package     # build, then stage release/amxx-bot-takeover-plugin-v<version>/
                 # and emit a .zip, a .tar.gz, and SHA256SUMS
```

Verify a downloaded archive with `sha256sum -c SHA256SUMS`.

## Releasing (CI)

Releases are built and published by GitHub Actions (`.github/workflows/`):

- **build** — on every PR and push to `main`, compiles the `.sma` (the Pawn compile is
  the test, since there's no test suite) and uploads the resulting `.amxx` as a build
  artifact.
- **release** — when you **publish a GitHub Release**, it runs `pnpm package` and attaches
  the `.zip`, `.tar.gz`, and `SHA256SUMS` to that release.

`package.json` is the source of truth for the version: the release job fails if the
release tag doesn't match `v<package.json version>`, so **bump `package.json` before
tagging**. Both workflows share `.github/actions/setup` (i386 multiarch for the 32-bit
`amxxpc`, Node/pnpm, and a cached compiler download).

## Install on your server

1. Copy these files into your server, preserving paths:
   - `addons/amxmodx/plugins/takeover.amxx`
   - `addons/amxmodx/configs/takeover.cfg`
   - `addons/amxmodx/data/lang/takeover.txt`
2. Add `takeover.amxx` to `addons/amxmodx/configs/plugins.ini`.
3. Restart the server or change the map.
4. Verify in the server console: `amxx plugins` should list `takeover.amxx` as `running`.

## Configuration

All behaviour is cvar-driven; see `assets/addons/amxmodx/configs/takeover.cfg` for the full
list with comments (delay, confirm key, repeat policy, bot-selection mode, etc.).

## Project layout

```
src/scripts/takeover.sma                       the plugin (Pawn source)
assets/addons/amxmodx/configs/takeover.cfg     cvar config (mirrors the server tree)
assets/addons/amxmodx/data/lang/takeover.txt   message dictionary (mirrors the server tree)
tools/package-release.ts                       release packager (TypeScript)
.amxxpack.json                                 AMXXPack build configuration
dist/                                          compiled plugin + copied assets (gitignored)
release/                                        packaged releases (gitignored)
```

Everything under `assets/` is copied into `dist/` as-is on build, so it's laid out exactly
like the server's `addons/` directory.

## Troubleshooting

- **`amxxpc` won't run** → install the i386 libraries (see Prerequisites).
- **`pnpm bootstrap` can't download the compiler** → it fetches the AMXX 1.10 compiler from
  `amxmodx.org/amxxdrop/1.10/` via a `latest` meta file, so it auto-tracks the newest build.
  If the host is unreachable, download `amxmodx-1.10.0-*-base-linux.tar.gz` and
  `-cstrike-linux.tar.gz` from there manually and extract them so that `.compiler/` contains
  `amxxpc`, `amxxpc32.so` and `include/`.
- **"unable to load plugin"** → the compiler version must match the server's AMX Mod X
  version (keep both on 1.10).
- **Plugin not listed by `amxx plugins`** → check the `plugins.ini` line and that
  `takeover.amxx` is in `addons/amxmodx/plugins/`.
