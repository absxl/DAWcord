# Releasing DAWcord

Pushing a tag named `v<version>` builds, signs and publishes a release. This page explains how
that works, where the signing key lives, and how to test an update before anyone receives it.

## In short

1. Move the notes from `## [Unreleased]` in `CHANGELOG.md` into a new `## [2.0.1] - 2026-12-01`
   section, and add the link reference at the bottom.
2. Set the new version in three places: `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`
   and `package.json`.
3. Check that everything agrees:

   ```powershell
   node scripts/release.mjs check v2.0.1
   ```

4. Commit, push to `main`, then push the tag:

   ```powershell
   git tag v2.0.1
   git push origin v2.0.1
   ```

5. Watch **Actions → Release**. When it is green, the release is on GitHub with the installer,
   the portable build, the signed update package and `latest.json`.

If anything in step 3 or in the workflow disagrees, the workflow fails before publishing, and
nothing reaches users.

## What a release contains

| File | Who uses it |
| --- | --- |
| `DAWcord_<version>_x64-setup.exe` | The installer, for people and for the updater |
| `DAWcord_<version>_x64-setup.exe.sig` | Its signature, for the updater |
| `DAWcord_<version>_x64-portable.exe` | The program on its own, without installing |
| `latest.json` | The updater's manifest: version, date, download address, signature, notes |

The updater downloads the installer, checks it against the signature with a public key that is
compiled into the app, and only then runs it. Nothing unsigned can be installed, whatever a
manifest says.

The workflow is `.github/workflows/release.yml`. It builds with `npm run tauri build`, which
also signs the update package when the two secrets below are set.

## Stable and Beta channels

Users pick a channel in Settings.

- **Stable** reads `latest.json` from the latest normal release.
- **Beta** reads it from the newest pre-release, by version number.

A tag with a pre-release part, such as `v2.1.0-beta.1`, is published as a GitHub pre-release, so
it only reaches the Beta channel. Beta users fall back to the latest Stable release while no
pre-release exists. Switching from Beta back to Stable does not downgrade: the user stays on
their version until the next Stable release is newer.

## The signing key

Updates are signed with a minisign key pair, generated once for the project:

```powershell
npm run tauri signer generate -w C:\Users\you\.tauri\dawcord-updater.key
```

- **Public key**: `dawcord-updater.key.pub`. It is in `src-tauri/tauri.conf.json`, under
  `plugins.updater.pubkey`, and it ships with every build.
- **Private key**: `dawcord-updater.key`, with its password. These never enter the repository
  (`.gitignore` excludes `*.key`).

> **Back up the private key and its password somewhere safe.** They are the only way to publish
> an update that existing installs will accept. If they are lost, a new key pair means every
> user has to download and install the new version by hand, once.

The author's key pair lives outside the repository, in `C:\Users\<you>\.tauri\`. To use it for a
local build:

```powershell
# `.Trim()` matters: a newline at the end of the password would keep the key from opening.
$env:TAURI_SIGNING_PRIVATE_KEY = (Get-Content C:\Users\<you>\.tauri\dawcord-updater.key -Raw).Trim()
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = (Get-Content C:\Users\<you>\.tauri\dawcord-updater.password -Raw).Trim()
npm run tauri build
```

### The two repository secrets

GitHub Actions needs the key to sign on its runners. Both are under **Settings → Secrets and
variables → Actions**:

| Secret | Content |
| --- | --- |
| `TAURI_SIGNING_PRIVATE_KEY` | The whole `.key` file: one base64 line, exactly as it is, without a final newline |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | The password that protects it, also without a final newline |

Without them the workflow stops at the build step: `tauri build` refuses to produce updater
artifacts it cannot sign.

The signature also records the version it was made for, and the app insists on that match
(`requireSignedVersion`). A manifest therefore cannot pass an older signed package off as a
newer version.

## Testing an update before it is published

An update can be tried end to end on one machine before the tag is pushed. Two settings make
that possible without touching real settings or GitHub:

- `DAWCORD_DATA_DIR` keeps everything in another folder. Nothing is imported from the old app.
- `DAWCORD_UPDATE_MANIFEST` points the app at another manifest: an `https` address, or the path
  of a `latest.json` file.

1. Build and sign the current version, then the next one, and keep both bundles.
2. Install the current version.
3. Serve the next version's installer locally, for example:

   ```powershell
   python -m http.server 8797 --directory path\to\next-bundle
   ```

4. Write a manifest for the next version whose `url` points at that server. The repository
   helper does it, with the signature from the bundle:

   ```powershell
   node scripts/release.mjs manifest 2.0.1 path\to\next-bundle > next.json
   ```

   Then replace the `url` in `next.json` with `http://127.0.0.1:8797/DAWcord_2.0.1_x64-setup.exe`.
5. Start the installed app with both settings:

   ```powershell
   $env:DAWCORD_DATA_DIR = "$env:TEMP\dawcord-update-test"
   $env:DAWCORD_UPDATE_MANIFEST = "C:\path\next.json"
   & "$env:LOCALAPPDATA\DAWcord\dawcord.exe"
   ```

6. **About → Install**. The app downloads, verifies, restarts as the new version, and lists the
   update under **Installed updates**.

To try going back the same way, stage a marker for an update that "did not finish": write
`pending.json` into `<data folder>\updates` with the older version and a manifest pointing at
its package, then start the app and press **Try again**.

## When an update fails

Right before the installer runs, the app writes `updates\pending.json`. On the next start:

- The running version is the one that was installed: the update is recorded in the history.
- It is not: the update failed. The app keeps working, **About** says so, and offers **Try
  again** and **Dismiss**.

Going back to an earlier version uses that version's own `latest.json` on GitHub, through the
same signed path. **Keep the assets of earlier releases**, or at least of the versions you would
want to go back to: without them, "Go back" has nothing to install.

## The website

The site in `site/` is served as static files by a Cloudflare Worker named `dawcord-site`
(`wrangler.jsonc`). Every push to `main` that changes it publishes it
(`.github/workflows/deploy-site.yml`). Once, in the repository:

1. Add two secrets under **Settings → Secrets and variables → Actions**:
   `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The token needs permission to deploy
   Workers.
2. In the Cloudflare dashboard, give the Worker `dawcord-site` the custom domain
   `dawcord.carletti.work`.

To publish by hand instead, `npx wrangler login` once, then `npm run deploy:site`.

The Worker also answers two addresses that always lead to the newest release, whatever its
version: `dawcord.carletti.work/download/installer` and `/download/portable`. It asks the
GitHub API where the files are (remembered for ten minutes) and redirects; with no release
yet, or if GitHub cannot be asked, it falls back to the releases page. This is why the
release workflow must keep the asset names `DAWcord_<version>_x64-setup.exe` and
`DAWcord_<version>_x64-portable.exe`: the routes find the files by those shapes.

After a change to the app's colours, fonts or screenshots, run these before committing, so the
site keeps up:

```powershell
npm run brand   # the logo and the feature icons
npm run site    # tokens, fonts and pictures into site/
```

## Windows SmartScreen

The updater's signature is independent of Windows code signing. Without an Authenticode
certificate, SmartScreen shows "Windows protected your PC" the first time someone runs the
installer, and they have to click **More info → Run anyway**. That is the only effect: the app
and its updates work without it.

To remove the warning, buy a code-signing certificate and sign the installer in the workflow,
after the build. Tauri runs `bundle.windows.signCommand` from `tauri.conf.json` for that, and
the certificate would be two more repository secrets. It can be added at any time; existing
installs accept a signed build the same way, because the updater's own signature is unchanged.
