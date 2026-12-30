# Changelog

All notable changes to DAWcord are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Each version's section is its release notes. The release workflow puts that text on the GitHub
release and in the update manifest, so the app shows the same notes as the website.

## [Unreleased]

### Added

- A once-a-day check-in, so that installations can be counted. About thirty seconds after launch,
  and then every twenty-four hours while DAWcord runs, it tells the DAWcord website that this
  installation is running. It sends a random ID, the version number and whether this is the
  portable build, nothing else. The switch is under Settings → Installation count; switching it
  off also asks the website to forget the installation.

## [2.2.1] - 2026-12-29

### Added

- A "Hide project name" switch on the Presence screen. With it on, the card carries nothing about
  the project: `{project}` and `{file}` come out empty in every template, so the file name cannot
  slip through, and it wins over a custom name. While it is on, the two tokens are struck through
  in the token list and the other name settings are dimmed.

### Security

- `zbus`, part of Tauri's Linux stack and never compiled on Windows, where DAWcord runs, moves to
  5.19.1, the release that fixes RUSTSEC-2026-0724. The Windows build is unchanged.

## [2.2.0] - 2026-12-16

### Changed

- A large cleanup under the hood: the unreachable `update_stats` command, three dependencies
  no line referenced (`regex`, `once_cell`, `thiserror`), unused types and fields, and helpers
  that were written two or three times now written once.
- CI now checks the dependencies of both halves against known security advisories (RustSec for
  the core, npm for the interface), and the GitHub actions run pinned to exact commits.

### Fixed

- The card's title line names the DAW actually running. Discord reads that line from the
  application itself, and DAWcord's application is called "FL Studio", so an Ableton session
  showed the right picture under the wrong name whatever it played. The name now rides along
  with every card DAWcord sends for its own application: Ableton Live reads "Ableton Live"
  and Pro Tools reads "Pro Tools", without an application of one's own. An application of
  your own still carries the name it was registered with — that is what it was for. The card
  preview shows the title line too.

- Changing the Discord application from Settings no longer leaves a stray thread behind,
  and neither does any other disconnect. The reader that listens to Discord now stops when
  its pipe is let go; before, it kept polling a pipe it no longer owned for as long as
  Discord kept that pipe open, one thread per disconnect.
- The tray and the window no longer overwrite each other. A change made from the tray is
  announced to the interface, so a page that was already open puts the new value on screen
  instead of putting its own old value back with the next save.
- A settings file written by a newer DAWcord is read but never written: every value this
  version understands is used, nothing is saved, and changes are refused with a clear
  message until DAWcord is updated. Before, an older version would have rewritten the file
  down to its own format and dropped what it did not know.
- A settings file that cannot be read is only set aside if moving it actually works. When
  the file cannot be moved, it is left exactly as it is and nothing is saved this session,
  instead of being overwritten with defaults a moment later.
- A failed save from the tray is recorded in the log instead of vanishing.
- Importing a statistics backup is refused before the file is read when it is larger than
  64 MB, and a row with an absurdly long DAW or project name is clipped to what a window
  title could hold, so one row cannot bloat the database.
- A CSV export keeps formula-looking names as text: a spreadsheet runs a cell that starts
  with `=`, `+`, `-` or `@` as a formula, and project names come from window titles.
- Clearing the statistics now really clears them: the freed pages are overwritten with
  zeros and the database's journal is emptied, instead of leaving the sessions recoverable
  from the file.
- Artwork keys are kept only for the DAWs this build knows, and the template fields stop at
  the same length the engine keeps, instead of accepting more and cutting in silence.
- The log-detail hint no longer claims that Debug records every detection step; it records
  a timing for each engine tick.
- The app opens only `https` links, plain `http` included: every address it opens was https
  already, and so are the links in the release notes.
- DAWcord starts even when no log file can be opened anywhere: it tries the temporary folder
  next and, failing that, runs without a log. The About page and the log commands follow the
  file wherever it is.
- The window and file dialogs behind exporting, importing and saving the share card run on a
  worker thread, so they can no longer hold up anything else the app is doing.
- The tray icon starts on the right glyph for the taskbar in front of it: on a light taskbar
  it no longer begins with a white icon until the first change.

### Security

- The website sends a strict Content-Security-Policy (nothing third-party loads, so nothing
  changes for visitors), with HSTS, `X-Frame-Options: DENY` and a permissions policy beside
  it. The app's own interface gains the same policy's hard parts: `object-src`, `base-uri`
  and `form-action` are all refused.
- The update installer is signed in a build step where no website or interface code runs.

### Removed

- The website stops shipping what nothing asked for: 14 pictures no page ever requested, five
  screenshots nothing showed, and a deploy workflow that never once worked (the site is
  published by Cloudflare Workers Builds, which is unchanged).
- The documents now match reality: the release workflow instead of a runbook that left the
  repository, the Settings page shows the data folder instead of moving it, and the formatting
  and lint checks CI runs are written down.

## [2.2.0-beta.1] - 2026-12-09

### Changed

- A large cleanup under the hood: the unreachable `update_stats` command, three dependencies
  no line referenced (`regex`, `once_cell`, `thiserror`), unused types and fields, and helpers
  that were written two or three times now written once.
- CI now checks the dependencies of both halves against known security advisories (RustSec for
  the core, npm for the interface), and the GitHub actions run pinned to exact commits.

### Fixed

- Changing the Discord application from Settings no longer leaves a stray thread behind,
  and neither does any other disconnect. The reader that listens to Discord now stops when
  its pipe is let go; before, it kept polling a pipe it no longer owned for as long as
  Discord kept that pipe open, one thread per disconnect.
- The tray and the window no longer overwrite each other. A change made from the tray is
  announced to the interface, so a page that was already open puts the new value on screen
  instead of putting its own old value back with the next save.
- A settings file written by a newer DAWcord is read but never written: every value this
  version understands is used, nothing is saved, and changes are refused with a clear
  message until DAWcord is updated. Before, an older version would have rewritten the file
  down to its own format and dropped what it did not know.
- A settings file that cannot be read is only set aside if moving it actually works. When
  the file cannot be moved, it is left exactly as it is and nothing is saved this session,
  instead of being overwritten with defaults a moment later.
- A failed save from the tray is recorded in the log instead of vanishing.
- Importing a statistics backup is refused before the file is read when it is larger than
  64 MB, and a row with an absurdly long DAW or project name is clipped to what a window
  title could hold, so one row cannot bloat the database.
- A CSV export keeps formula-looking names as text: a spreadsheet runs a cell that starts
  with `=`, `+`, `-` or `@` as a formula, and project names come from window titles.
- Clearing the statistics now really clears them: the freed pages are overwritten with
  zeros and the database's journal is emptied, instead of leaving the sessions recoverable
  from the file.
- Artwork keys are kept only for the DAWs this build knows, and the template fields stop at
  the same length the engine keeps, instead of accepting more and cutting in silence.
- The log-detail hint no longer claims that Debug records every detection step; it records
  a timing for each engine tick.
- The app opens only `https` links, plain `http` included: every address it opens was https
  already, and so are the links in the release notes.
- DAWcord starts even when no log file can be opened anywhere: it tries the temporary folder
  next and, failing that, runs without a log. The About page and the log commands follow the
  file wherever it is.
- The window and file dialogs behind exporting, importing and saving the share card run on a
  worker thread, so they can no longer hold up anything else the app is doing.
- The tray icon starts on the right glyph for the taskbar in front of it: on a light taskbar
  it no longer begins with a white icon until the first change.

### Security

- The website sends a strict Content-Security-Policy (nothing third-party loads, so nothing
  changes for visitors), with HSTS, `X-Frame-Options: DENY` and a permissions policy beside
  it. The app's own interface gains the same policy's hard parts: `object-src`, `base-uri`
  and `form-action` are all refused.
- The update installer is signed in a build step where no website or interface code runs.

### Removed

- The website stops shipping what nothing asked for: 14 pictures no page ever requested, five
  screenshots nothing showed, and a deploy workflow that never once worked (the site is
  published by Cloudflare Workers Builds, which is unchanged).
- The documents now match reality: the release workflow instead of a runbook that left the
  repository, the Settings page shows the data folder instead of moving it, and the formatting
  and lint checks CI runs are written down.

## [2.1.1] - 2026-12-05

### Added

- The share card can wear another background. A row of choices above the card, **Background**,
  offers FL Studio, DAWcord, Ableton Live and Pro Tools, each with its own colours and picture,
  and **Custom…** takes a picture of your own: a PNG, JPEG, WebP, GIF or BMP. The card starts in
  the colours of the DAW in use, as before.

### Fixed

- The release notes read as they were written. Each entry of the changelog is wrapped over
  several lines, and the What's New window ended an entry at the first of them: the rest fell
  out of its bullet, on short rows of its own, with its asterisks and backticks showing. An
  entry is one entry again, its lines flow as one sentence, and its sections stand apart.

## [2.1.0] - 2026-12-05

### Added

- **Your own Discord application.** A new section in Settings, **Discord application**, lets the
  card come from an application of your own, so it carries your name and your pictures. Paste its
  Application ID and confirm: nothing changes until you do, and an empty field means DAWcord's own
  application, as before. Each DAW's picture can be given the key your application uses, a button
  takes you back, and a wrong number is easy to spot: the field says what Discord answered.
- A guide to custom artwork, with every step, picture and key. It opens from **Settings → Discord
  application** and from the About page, and lives at `dawcord.carletti.work/guide`.
- The two small corner icons, `icon_play` and `icon_pause`, ship in `docs/discord-assets`, so an
  application of your own can carry the whole set of pictures.

### Changed

- Stats now comes before Presence in the sidebar, and the `Ctrl+1` to `5` shortcuts follow the
  new order: `Ctrl+2` opens Stats and `Ctrl+3` opens Presence.
- The Buttons section says that Discord hides a card's buttons on your own profile. Your friends
  still see them.

### Fixed

- A Discord status again for anyone whose Details template is blank. Discord refuses the whole
  activity when `details` arrives empty, so DAWcord connected, was refused and reconnected in a
  loop while the status light read "Discord is not running". Blank text is no longer sent, and a
  single character is followed by a space, because Discord refuses the activity over either. The
  same goes for the status and artwork text, blank artwork and icon keys, and text that is only
  too long in Discord's way of counting.
- An activity Discord does refuse no longer makes DAWcord drop the connection and reconnect.
  Discord answers new handshakes slowly, or not at all, for a while after a client has
  reconnected a few times in quick succession, so each retry kept DAWcord disconnected longer.
  The light now reads "Discord refused the activity", and the reason is in its tooltip and in the
  log.
- DAWcord gives a handshake 75 seconds instead of three. After a client has reconnected a few
  times in quick succession, Discord keeps a new handshake waiting for as much as a minute and
  then answers it on the same connection. DAWcord used to drop it after three seconds and open
  another, which went to the back of the queue again.
- The status lights say what is wrong ("Connecting to Discord…", "Discord is not connected")
  instead of "Discord is not running" for every state, and the log records every attempt to
  reach Discord. A `{time}` token no longer writes a log line every second.

## [2.0.3] - 2026-12-01

### Fixed

- The session clock on the Dashboard now sits at `0:00` when DAWcord opens with no DAW running,
  and stops back at `0:00` once the DAW closes. Previously, an unset timer origin made it count
  from 1970 (almost 500,000 hours) until a project was detected, and kept ticking after a DAW
  closed.

## [2.0.2] - 2026-11-30

### Added

- **Install updates automatically.** While the DAWcord window is open, a found update
  downloads, installs and restarts on its own: no prompt, and no installer window. An update
  found while the app sits in the tray waits for the next start. The setting is off by default,
  next to "Check automatically" in Settings.
- Updates install fully silently now, also when started by hand from the About screen: the app
  shows its own progress and reopens with the release notes.

## [2.0.1] - 2026-11-30

### Added

- A default button on the Discord card, linking to the DAWcord website. Existing installations
  get it once on this update; deleting it keeps it deleted.
- Statistics can be imported again: **Export backup** writes every session as a JSON backup,
  and **Import backup** adds what the database does not have yet. Importing the same file
  twice adds nothing, and a backup from another computer merges into yours.

### Fixed

- The window moves again by dragging the top bar, anywhere on it. The drag permission was
  missing from 2.0.0, so the title bar only looked like one. Double-clicking the bar now
  maximizes and restores the window, as it should.

## [2.0.0] - 2026-11-29

DAWcord is the successor of FL Discord RPC, rewritten as a native Windows application.

### Added

- The interface takes the colours of the DAW in use: FL Studio, Ableton Live and Pro Tools each
  bring their own theme, and more can follow.
- Ableton Live and Pro Tools are detected next to FL Studio.
- A live preview of the Discord card, exactly as friends see it.
- Details and state templates, with `{project}`, `{status}` and `{time}` tokens.
- Up to two buttons on the card, and custom artwork per DAW.
- Auto mode, which follows the sound the DAW outputs and goes idle after a quiet spell.
- Session statistics: time per project, per day and per week, with CSV and JSON export.
  Everything stays on the computer.
- A statistics page with charts, a twelve-week heatmap and recent sessions.
- Detection diagnostics on the About page, ready to paste into a GitHub issue.
- Stable and Beta update channels, with signed updates, release notes before installing, and
  going back to an earlier version.
- An OLED theme, pure black, next to Dark, Light and Windows.
- Statistics compare every figure with the period before, keep records (streaks, longest day
  and session, busiest hour), show the hours of the day, break time down per DAW with a filter,
  and list every session, searchable and sortable.
- A share card and a text recap of a period, made on the computer. Nothing is uploaded.
- The release notes of a new version open once after an update installs.
- The window remembers its size, place and maximized state between launches.
- Shortcuts inside the window: `Esc` hides it, `Ctrl+,` opens Settings, `Ctrl+1` to `5` switch
  pages.
- Support on Ko-fi, in the sidebar, the tray menu and the About page.
- A website at dawcord.carletti.work, served by Cloudflare Workers.
- English and Italian interface.
- A portable build next to the installer.
- One instance, however many times the app is started.
- Settings and the startup entry are imported from FL Discord RPC.

### Changed

- Detection and presence are written in Rust, and keep running while the window is closed.
- Closing the window hides it to the tray. After twenty seconds the interface is released, and
  it comes back with a click on the tray icon or the shortcut.
- Logs rotate at 1 MB, with five files kept.

### Fixed

- The startup entry pointed at a temporary folder that Windows deletes.
- The session timer restarted with every launch.
- Settings are written atomically and as UTF-8, and a damaged file is never overwritten.
- A project was detected from any window whose title merely contained its name.

### Removed

- The global keyboard hook and the silent package install on first run.

[Unreleased]: https://github.com/absxl/DAWcord/compare/v2.2.1...HEAD
[2.2.1]: https://github.com/absxl/DAWcord/compare/v2.2.0...v2.2.1
[2.2.0]: https://github.com/absxl/DAWcord/compare/v2.2.0-beta.1...v2.2.0
[2.2.0-beta.1]: https://github.com/absxl/DAWcord/compare/v2.1.1...v2.2.0-beta.1
[2.1.1]: https://github.com/absxl/DAWcord/compare/v2.1.0...v2.1.1
[2.1.0]: https://github.com/absxl/DAWcord/compare/v2.0.3...v2.1.0
[2.0.3]: https://github.com/absxl/DAWcord/compare/v2.0.2...v2.0.3
[2.0.2]: https://github.com/absxl/DAWcord/compare/v2.0.1...v2.0.2
[2.0.1]: https://github.com/absxl/DAWcord/compare/v2.0.0...v2.0.1
[2.0.0]: https://github.com/absxl/DAWcord/releases/tag/v2.0.0
