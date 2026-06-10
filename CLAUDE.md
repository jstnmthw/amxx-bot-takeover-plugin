# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

An **AMX Mod X** plugin for **Counter-Strike 1.6** that lets a dead player press a key to
**take over a teammate bot** (CS:GO-style). Two distinct layers live in one repo:

- **The plugin** — `src/scripts/takeover.sma`, written in **Pawn**, compiled to AMXX bytecode
  (`takeover.amxx`). This is the actual product. Pawn cannot be written in TypeScript and
  there is no TS→Pawn transpiler; the `.sma` is the only source of plugin behavior.
- **The tooling** — pnpm + TypeScript. [AMXXPack](https://github.com/Hedgefog/node-amxxpack)
  drives the Pawn compile (config in `.amxxpack.json`); `tools/package-release.ts` assembles
  a release zip. TypeScript here only builds/packages — it never runs on the game server.

## Commands

```sh
pnpm install     # install AMXXPack + TS tooling
pnpm bootstrap   # one-time: download AMXX 1.10 compiler + cstrike includes into .compiler/
pnpm build       # compile the .sma + mirror assets/ -> dist/
pnpm watch       # recompile + re-copy on save — the primary dev loop
pnpm rebuild     # clean + build
pnpm package     # build, then stage release/<name>-v<version>/ + a .zip (runs package-release.ts)
pnpm clean       # remove dist/ and release/
pnpm clean:all   # also remove the downloaded compiler (.compiler/, .thirdparty/, cache)
```

There is **no test suite and no lint step** — don't invent `pnpm test`/`pnpm lint`. Validation
is: it compiles, then it runs on a server. The TS tooling is type-checked only via `tsconfig.json`
(`noEmit`), scoped to `tools/**`.

### Compiler prerequisite (easy to miss)

`amxxpc` is a **32-bit binary**. On 64-bit Linux / WSL2, builds fail with
`cannot execute binary file` until i386 multiarch libs are installed once:

```sh
sudo dpkg --add-architecture i386 && sudo apt update
sudo apt install libc6:i386 lib32gcc-s1 lib32stdc++6
```

`.compiler/` (the compiler, `amxxpc32.so`, and `include/` with the AMXX/cstrike headers) is
gitignored and fetched by `pnpm bootstrap`. If a build can't find includes, run bootstrap.

## Architecture

### Build/output flow

`.amxxpack.json` defines: input `src/scripts/*.sma` → output `dist/addons/amxmodx/plugins/*.amxx`,
and **everything under `assets/` is copied into `dist/` verbatim**. `assets/` is laid out exactly
like a server's `addons/` tree, so the runtime config and language files are edited *in place*
there — not generated:

- `assets/addons/amxmodx/configs/takeover.cfg` — all behavior is cvar-driven; this is the
  authoritative cvar reference. The plugin `exec`s it from `plugin_cfg()`.
- `assets/addons/amxmodx/data/lang/takeover.txt` — the `%L`-referenced message dictionary.
  Every user-facing string in the `.sma` is a key here (e.g. `TAKEOVER_HINT`), not a literal.

`pnpm build` yields a drop-in server tree under `dist/addons/amxmodx/`. `package-release.ts`
restages those three files (plugin + cfg + lang) into `release/` with an INSTALL.txt and emits
a `.zip`, a `.tar.gz`, and a `SHA256SUMS`.

CI lives in `.github/`: `workflows/build.yml` compiles on every PR/push (the Pawn compile is
the de-facto test); `workflows/release.yml` runs `pnpm package` and attaches the archives when
a GitHub **Release is published**. Both share the `.github/actions/setup` composite (i386
multiarch for the 32-bit `amxxpc`, Node/pnpm, cached compiler download). `package.json` is the
version source of truth — the release job fails if the tag ≠ `v<package.json version>`.

### The plugin (`takeover.sma`)

A single file driven by a **per-player state machine**:
`STATE_NONE → STATE_DEATHCAM → STATE_OFFER → STATE_SWAPPING → STATE_NONE`.

The flow, with the indirection that matters:

1. `Ham_Killed` on a real player (`fwHamKilled`) → schedule `taskStartOffer` after the death-cam
   delay → state `DEATHCAM`.
2. `taskStartOffer` shows the hint, opens the offer → state `OFFER`. A repeating `taskHint`
   re-sends the fading hint.
3. **Keypress capture uses `FM_CmdStart` (`fwCmdStart`)**, not a `+command` bind — dead players
   are observers but the engine still runs their usercmds, so their buttons are read every frame.
   The configured key (`takeover_key`) is resolved to a button bit (`g_iKeyBit`) and re-resolved
   on cvar change.
4. On keypress → `tryTakeover` → state `SWAPPING` → defer `taskDoTakeover` one beat (so the swap
   runs after the input frame).
5. `taskDoTakeover` is the core: `selectBot` (same-team only — this is the *sole* enemy-takeover
   guard) → `snapshotBot` (read pos/health/armor/weapons/ammo **before** removing the bot) →
   `Ham_CS_RoundRespawn` the dead player **first** (so the team is never empty when the bot
   leaves — taking over the team's last bot would otherwise eliminate the team and end the
   round) → remove the bot (silent kill, or `kick #userid` in mode 1) → `applySnapshot` onto the
   now-alive body → `taskFixupSpawn` re-asserts HUD/angle quirks a beat later.

   The silent kill (`takeover_bot_mode 0`) is made *truly* silent: the bot's weapons are
   stripped before the kill (no dropped weapon box), its death sounds are muted via an
   `FM_EmitSound` hook (`fwEmitSound`, gated by `g_iSilenceBot`), and its dead body is hidden
   with `EF_NODRAW` (cleared automatically when the bot respawns next round). So there is no
   corpse, death animation, or sound where the player lands.

Cross-cutting rules to preserve when editing:

- **Tasks are keyed `TASKID_<PHASE> + player_index`** (bases 1000/2000/…). Player index ≤ 32, so
  ranges never collide. Always `remove_task` the matching id before re-setting, and `clearPlayer`
  cancels all of a player's tasks.
- **The player keeps their own money**, not the bot's — it's saved before the respawn and
  restored after (`g_savedMoney`). Only the bot's *body/weapons* are adopted.
- **Economic fairness:** taking over still counts as a death. If `takeover_strip_on_survive` is on
  and a player survives the round in a borrowed body, `taskStripGear` resets them to a default
  loadout next round so the bot kit doesn't carry over.
- **Bot detection is generic** (`is_user_bot`) — no dependency on a specific bot framework (YAPB,
  ZBot, POD-bot all work). Don't add framework-specific calls.
- The weapon tables `g_szWeaponNames[]` / `g_bWeaponHasClip[]` are indexed by CSW id; keep them
  aligned when touching weapon handling.

When changing plugin behavior, update the matching cvar doc in `takeover.cfg` and any new strings
in `takeover.txt` in the same change — they're part of the contract, not afterthoughts.
