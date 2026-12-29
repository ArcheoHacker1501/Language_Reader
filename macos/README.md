# Language Reader for macOS

The same Electron shell as `../windows`, packaged as a disk image for Apple silicon and Intel Macs.

**Experimental.** The disk images are built by the GitHub workflow on a Mac runner, but the app had
never been started on a Mac when this was written — there was no Mac at hand. Please report what happens.

## Install

Open the `.dmg` from the Releases page (`…-mac-arm64.dmg` for Apple silicon, `…-mac-x64.dmg` for
Intel Macs) and drag *Language Reader* to *Applications*.

The app is not notarised by Apple. The first time, macOS refuses to open it: go to
*System Settings → Privacy & Security*, scroll down and press **Open Anyway**.

## Build (on a Mac)

Needs [Node.js](https://nodejs.org/) 20 or newer.

```
cd macos
npm install
npm start          # run from source
npm run dist       # writes dist/Language-Reader-<version>-mac-arm64.dmg and …-x64.dmg
```

`main.js` and `preload.js` are the same files as in `../windows`; change both together.
