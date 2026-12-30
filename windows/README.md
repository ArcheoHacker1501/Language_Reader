# Language Reader for Windows

A desktop window around the shared reader in `../core/www`, built with [Electron](https://www.electronjs.org/).

## Install

Run `Language-Reader-Setup-<version>.exe` (from the Releases page, or from `release/` here if you
built it). It installs for the current user only and needs no administrator rights.

The installer is not signed with a paid certificate, so Windows SmartScreen shows
*"Windows protected your PC"* the first time: press **More info**, then **Run anyway**.

Books and notes are kept in `%APPDATA%\Language Reader`; uninstalling the app leaves them there.

**Updates (from 4.0).** *Settings → About → Check for updates*: the program downloads the new installer
from the project's releases, checks it against the checksum GitHub publishes for the file and starts it.
The new version is put over the old one and opens again; books and notes stay. See `updater.js`.

**Better voices.** The app reads with the voices installed in Windows. To add one for the language
you are learning: *Settings → Time & language → Speech → Add voices*. Without a matching voice the
app falls back to a basic built-in one.

## Build

Needs [Node.js](https://nodejs.org/) 20 or newer.

```
cd windows
npm install
npm start          # run from source
npm run dist       # on Windows: writes dist\Language-Reader-Setup-<version>.exe
```

On Linux or macOS `npm run dist` needs Wine. Without Wine use `npm run dist:nowine`
(see `build-without-wine.js`).

`main.js` and `preload.js` are the same files as in `../macos`; change both together.
