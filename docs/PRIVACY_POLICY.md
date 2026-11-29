# Privacy Policy

**Last updated: November 29, 2026**

This Privacy Policy explains how **DAWcord** (the "App") handles information. The App is a
Windows desktop program that shows which project is open in your digital audio workstation (FL
Studio, Ableton Live or Pro Tools) as Discord Rich Presence, and keeps statistics of your
sessions on your own computer.

The App has no telemetry, no analytics and no user accounts. Almost everything it does happens
on your computer.

## 1. Who operates the App

The App is operated by **Marcello Carletti / absxl** ("we," "us," or "our").

Contact: **marcello@carletti.work**

## 2. Information the App handles

### Information read from your computer

While it runs, the App:

- looks at the windows that are open to find a DAW, and reads the project name from the DAW's
  window title;
- reads the output level of the DAW's audio as a single number between 0 and 1, to switch
  between playing and idle in Auto mode. It never records the sound itself; and
- reads the Windows setting for light or dark apps, when the theme is set to follow Windows.

For the optional shortcut, Windows itself registers the key combination and tells the App when
it is pressed. The App has no keyboard hook and never sees which other keys you type.

The App does not read the contents of your projects, your audio or MIDI, Discord messages, or
files outside the locations described below.

### Information stored locally

The App keeps everything in `%APPDATA%\DAWcord\`:

- `settings.json`: your preferences, statuses, templates, Discord artwork and window options;
- `stats.db`: session statistics. For every session, the DAW, the project name, when it started
  and how long it lasted, including the time spent playing;
- `logs\dawcord.log`: a diagnostic log, in files of up to 1 MB, five kept;
- `backups\`: copies of files that were imported or replaced, such as the settings of
  FL Discord RPC; and
- `updates\`: the history of installed updates;
- `window.json`: the size and place of the window, so it opens where you left it.

The log can contain timestamps, project names, detection steps, connection status and error
messages. If you set a custom project name, it is stored here and shown instead of the real one.

The interface is drawn by Microsoft Edge WebView2, which keeps its own browser cache for the App
in `%LOCALAPPDATA%\com.absxl.dawcord`. It holds the App's own interface files only. The
uninstaller leaves that folder and the settings folder in place.

### Information sent to third parties

**Discord.** While activity is switched on and Discord is running, the App hands your Rich
Presence to the Discord app on your computer, through its local interface: the project name (or
your custom name), the status, whether you are playing or idle, the elapsed time, the buttons
you configured and the artwork. Discord then shows that information to the people who can see
your activity, under Discord's own privacy policy.

**GitHub.** The App asks GitHub whether a new version exists: on launch and every four hours
while automatic checks are on, and whenever you press "Check for updates". Those requests carry
nothing but the request itself. GitHub sees the address they come from, as with any website.
New versions are downloaded from GitHub as well. The App never sends your settings, project
names, statistics or logs anywhere.

**Links.** "Join Discord server" and "Support on Ko-fi" open a Discord invite and a Ko-fi page
in your browser. Those services have their own privacy policies. We do not receive your payment
details through the App.

**Website.** dawcord.carletti.work is a static page served by Cloudflare. It sets no cookies,
loads nothing from third parties and has no analytics. The server hosting it asks GitHub for
the address of the newest download when you click a download link; nothing about you is sent
with that question.

**Sharing.** The share card and text on the Statistics page are made on your computer, from the
figures you see, only when you ask for one. Where you post them is up to you.

**Diagnostics.** The detection diagnostics on the About page list the windows on your computer
that match a search. The search runs on your computer only. A report leaves it only when you
copy it into a GitHub issue yourself, so read it before you post it.

## 3. What we do not do

The App has no user accounts, advertising, analytics, tracking, cookies or hosted database of
ours. We do not sell the information described in this policy, and we do not collect it on our
servers.

## 4. Why the App handles information

Where data-protection law requires a legal basis, we process information to provide the
features you ask for, following your settings, and to keep the App working and to diagnose
errors. Local settings, statistics and logs serve only to run the App for you.

## 5. Retention and deletion

Information the App stores stays on your computer until you remove it. To delete all of it,
close the App and delete the `%APPDATA%\DAWcord` folder, and the WebView2 folder named above.
The uninstaller leaves both in place, so that a new installation finds your settings.

Inside the App, you can clear the statistics on the Statistics page and the log in Settings.
You can also switch activity off, switch automatic update checks off, or stop using the App.

Discord, GitHub and Ko-fi control what they keep. Contact them for anything that concerns
their services.

## 6. Your rights

Depending on where you live, you may have the right to access, correct, delete, restrict or
object to the processing of personal information, and to lodge a complaint with a
data-protection authority. Because the App stores information locally and we keep no account
database, most requests are fulfilled by deleting the local folder described above.

For questions about information we control, contact **marcello@carletti.work**.

## 7. Children

The App is not directed to children under **13**. We do not knowingly collect personal
information from children.

## 8. Security

Updates are signed, and the App checks every package against a public key built into it before
anything is installed. No method of storage or transmission is completely secure, and security
also depends on your Windows account, your device, Discord and the other services you use.

## 9. Changes

We may update this Privacy Policy when the App or its data practices change. The "Last updated"
date identifies the latest version. Continued use of the App after an update means the revised
policy applies to future use.

## 10. Contact

For privacy questions, contact:

**Marcello Carletti / absxl**

**marcello@carletti.work**
