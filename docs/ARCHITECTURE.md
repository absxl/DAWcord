# Architecture

DAWcord is a Tauri 2 application: a Rust core that does all the work, and a React interface
that shows what the core is doing. The interface can be closed at any time. Detection, the
Discord connection and the statistics keep running without it.

```
  Windows                      the engine thread                        Discord
 ┌───────────────┐    ┌─────────────────────────────────────┐    ┌──────────────┐
 │ DAW windows   │ ─► │ detect the DAW, read the project    │ ─► │ local pipe   │
 │ DAW audio     │ ─► │ measure the output level            │    │ Rich Presence│
 │ settings.json │ ◄─ │ build the activity, write it         │    └──────────────┘
 │ stats.db      │ ◄─ │ record the session                   │
 └───────────────┘    └──────────────────┬──────────────────┘
                                         │ a snapshot every 500 ms
                         ┌───────────────▼────────────────┐
                         │ Tauri commands and events      │
                         └───────────────┬────────────────┘
                                         │
                         ┌───────────────▼────────────────┐
                         │ React interface (WebView2)     │  released after 20 s hidden
                         └────────────────────────────────┘
```

## The core

Everything under `src-tauri/src/`, in small modules, each with one job.

| Module | Responsibility |
| --- | --- |
| `app.rs` | Start-up: data folders, settings, statistics, the engine, the tray, side effects of settings. The exit rules. |
| `engine.rs` | The loop: detect, measure, build the presence, publish a snapshot, record statistics. |
| `daw/` | The registry of DAWs (`registry.rs`) and detection from windows (`mod.rs`). |
| `platform/` | Windows specifics: windows and processes, the audio meter, the startup entry, the light-or-dark setting, registry helpers. |
| `presence.rs` | Turns settings, project and transport into the activity Discord receives. Templates and tokens. |
| `discord/` | The Rich Presence protocol over the local pipe (`ipc.rs`) and the connection state machine (`manager.rs`). |
| `config/` | The settings model with defaults and limits (`model.rs`), saving (`store.rs`), and the import from FL Discord RPC (`legacy.rs`). |
| `stats/` | Sessions in SQLite: totals per day, hour and week, per project and DAW, the period before for comparison, streaks, a search over every session, CSV export. |
| `commands.rs` | The commands the interface calls. |
| `tray.rs`, `window.rs`, `hotkey.rs` | The tray icon and its menu, the main window, the global shortcut. |
| `updater.rs` | Update checks, signed installs, the Stable and Beta channels, the failure watchdog. |
| `logging.rs`, `paths.rs`, `links.rs` | The rotating log, where files live, the addresses the app opens. |

### The engine loop

The engine is one thread with a loop. Every 500 ms it runs a tick: find the DAW and project,
compute the presence, send it to Discord if it changed, and publish a snapshot to the interface.
In between ticks it samples the DAW's audio every 50 ms, which drives Auto mode and the level
meter.

- **Auto mode.** Sound above a low threshold counts as playing; after four seconds without
  sound, the transport goes idle. The meter comes from Windows' per-process audio session, so
  a DAW on an exclusive or native ASIO driver has none: Auto is then unavailable and says so.
- **Statistics.** The session in progress is written to SQLite every ten seconds and whenever
  the project or DAW changes. The updater asks for a save before the installer replaces the
  program. A summary spreads every session over the days and hours of the range, then over the
  range before it, so each figure can be compared. Streaks are read from every day that has a
  session, whatever the range. A summary can be narrowed to one DAW, and still lists every DAW.
- **A pinned DAW always wins.** Otherwise, when several DAWs run, the one in the foreground is
  shown, and failing that the one shown before.

### Detecting a DAW

A `DawDef` in `daw/registry.rs` describes one program: executable names or prefixes, window
classes, a marker that must appear in the window title, the project extensions, the Discord
artwork key, and its theme. A window counts only when the executable, the class and the title
all agree, so a browser tab named after a project does not.

To add a DAW:

1. Add a `DawDef` and a `DawTheme` to `daw/registry.rs`. The unit test there checks that the
   entry is complete.
2. Add its colours to `src/styles/tokens.css`, under `data-accent="<id>"`, for the dark and the
   light mode.
3. Add its logo to `design/daw-sources/` and to `scripts/build-daw-art.mjs`. The script writes
   the artwork the interface shows and a copy for the Discord Developer Portal into
   `docs/discord-assets/`.
4. Upload that copy in the Discord Developer Portal under **Rich Presence → Art Assets**, with
   the name in `discord_asset`.
5. Check the window title on a real machine, with **About → Detection diagnostics**.

### Discord Rich Presence

The app talks to the Discord client on the same machine through a named pipe, with a small
framed protocol: an eight-byte header, then JSON. Three details are worth knowing:

- The reader never blocks on the pipe. A synchronous Windows pipe handle serves one operation
  at a time, so a read that waits would hold the pipe and stall the next write. The reader
  peeks for a whole frame every 40 ms instead.
- Discord answers a ping; the reader replies with a pong on the writer's lock, so frames never
  interleave.
- There is no "clear" command that Discord accepts. Activity is cleared by setting an empty
  activity.

Reconnection backs off from two seconds to thirty, and looks again for Discord every three
seconds while it is not running.

### Settings

Settings are one JSON file with a schema version, `%APPDATA%\DAWcord\settings.json`. Every field
has a default, values are clamped and trimmed on load, and the file is always written whole, to
a temporary file that then replaces it. A file that cannot be parsed is moved aside, never
overwritten.

On first start, the settings of FL Discord RPC are imported from
`%APPDATA%\FLDiscordRPC\config.json`: statuses, custom name, theme, the startup preference. The
old file is copied to `backups\`, and the old startup entry, which pointed at a temporary
folder, is taken over.

The `discord` section names the application the card comes from. An empty `clientId` means
DAWcord's own: every save normalizes it to `DEFAULT_DISCORD_CLIENT_ID`, so the engine never holds
an empty one. `assets` maps a DAW id to the key the user's own application uses for that DAW's
artwork. Those keys are only sent to the user's own application; while DAWcord's is in use,
`large_image` in `engine.rs` sends the DAW's own key, because the artwork of DAWcord's application
is fixed. The interface asks before it changes the application id, because Discord reconnects.

### The window and the tray

The main window is created on demand and hidden rather than closed. After twenty seconds hidden
it is closed for real, which releases the browser process and leaves only the small core
running; it comes back with the tray icon, the shortcut, or a second launch of the app. Closing
the last window does not end the app: only an explicit quit does.

The tray menu is built once. Each tick updates only the items whose state changed, because every
tray call waits for the window thread.

The window's size and place are kept in `window.json` whenever it is hidden and at exit, in
logical pixels, and the next window opens there. A maximized window keeps the place it had
before, to come back to. A place on a display that is no longer connected is centered again.
Maximizing shows a window, so it waits until the interface is ready.

Shortcuts inside the window live in `features/Shortcuts.tsx`: `Esc` hides, `Ctrl+,` opens
Settings and `Ctrl+1` to `5` switch pages. They stay silent while typing, while a dialog is
open, and while the shortcut capture is listening.

## The interface

Everything under `src/`: React 19 and TypeScript, with plain CSS.

| Part | Responsibility |
| --- | --- |
| `lib/store.tsx` | One store: the bootstrap, the newest snapshot, settings actions, toasts, update state. |
| `lib/api.ts`, `lib/updater.ts` | Typed wrappers over the commands. |
| `lib/types.ts` | Mirrors of the Rust types. |
| `lib/i18n.ts`, `i18n/` | English and Italian. `TKey` is derived from `en.json`, so a missing key does not compile. |
| `lib/markdown.tsx` | Release notes as elements. It builds React nodes, so notes never carry markup. |
| `lib/shareCard.ts` | The statistics share card, drawn on a canvas in the colours of a chosen background: the DAW in use, another, or a picture of the user's own. The same figures as text. |
| `features/` | One file per screen: Dashboard, Presence, Stats, Settings, About, plus the window shell, sharing and updates. |
| `components/` | The rack panels, LEDs, step pads, switches, the knob, the Discord card, dialogs. |
| `styles/` | `tokens.css` holds every colour, size and duration. Components only use tokens. |

Two conventions matter when changing things:

- **Command names are the Rust function names** in snake case, and **arguments are camel case**
  on the wire. `tauri::generate_handler!` does not rename, so `set_transport` and `{ mode }`.
- **Colours come from the DAW.** The engine publishes the theme of the DAW in use; the root
  element gets `data-accent` and `data-mode`, and `tokens.css` switches every variable. The
  interface shows nothing with made-up default values: the first frame already shows real state.

## Updates

Signed packages from GitHub, two channels, a changelog before installing, and a watchdog for
installs that did not finish. The release workflow, `.github/workflows/release.yml`, builds,
signs and publishes a version from its `v` tag, and is the documented path for releasing.

The marker written before an install carries the release notes. On the next launch, if the
running version is the one that was installed, those notes open once in a dialog; if a new
release is already waiting, its popup waits for that dialog to close.

## The website

`site/` is two static pages, the home page and the custom artwork guide (`guide.html`), served
by a Cloudflare Worker (`wrangler.jsonc`) on `dawcord.carletti.work`. It loads nothing from third
parties: the fonts, the scroll library and every picture are its own. `site/index.html`,
`site.css` and `site.js` are written by hand, and so is `site/guide.html`, which needs no script.
`npm run site` gathers the rest from the app: `tokens.css` from `src/styles/`, the fonts and
the scroll library from `node_modules`, the screenshots from `docs/screenshots/`, the artwork to
upload from `docs/discord-assets/`, and writes the `_headers` file with the cache rules.
`npm run brand` draws the logo and the icons from the brand mark and `design/icons.json`.

## Settings for testing

Two environment variables keep a test away from real data:

- `DAWCORD_DATA_DIR`: keeps everything in another folder. Nothing is imported from the old app.
- `DAWCORD_UPDATE_MANIFEST`: reads releases from another manifest, an `https` address or the
  path of a `latest.json`. The signature check is unchanged.

## Tests

```powershell
cargo test --manifest-path src-tauri/Cargo.toml   # the core: detection, templates, settings, statistics, updates
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo fmt --manifest-path src-tauri/Cargo.toml --check
npm test                                          # the interface: release notes as markdown, the share text
```

CI runs all four: a pull request that fails formatting or linting fails there, so run them
locally first.

Detection and the Discord protocol also have live checks that need a DAW: `cargo test -- --ignored`.

To drive the real application, start it with
`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222` and connect to
`http://127.0.0.1:9222` with a browser automation client. Commands can then be called through
`window.__TAURI_INTERNALS__.invoke("command_name", { argument })`. Every screen of the app was
verified this way during development.

Only one copy of DAWcord runs at a time. To test a build next to one that is already running,
give it another identifier: `npm run tauri build -- --config '{"identifier":"com.absxl.dawcord.dev"}'`.

## Limits worth knowing

- The project name comes from the window title, so a DAW update that changes the title format
  breaks detection for that DAW until the marker is adjusted. Diagnostics shows the real titles.
- Auto mode needs a Windows audio session. Exclusive mode and most native ASIO drivers bypass it.
- DAWcord is Windows only.
