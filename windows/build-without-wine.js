/*
 * Language Reader — builds the Windows installer on Linux or macOS when Wine is not available.
 *
 *   npm run dist:nowine
 *
 * On Windows (and in the GitHub workflow) use "npm run dist" instead.
 *
 * electron-builder makes the uninstaller by running a small helper program, which outside Windows
 * needs Wine. It also contains a reader that takes the uninstaller out of that helper without
 * running it; it uses the reader only on recent macOS, where 32-bit Wine does not exist.
 * This script switches the reader on everywhere. Nothing else about the build changes.
 */
'use strict';

const macosVersion = require('app-builder-lib/out/util/macosVersion');
macosVersion.isMacOsCatalina = () => true;

const builder = require('electron-builder');

builder.build({
  targets: builder.Platform.WINDOWS.createTarget(['nsis'], builder.Arch.x64),
  publish: 'never'
}).then((files) => {
  for (const f of files) console.log('built', f);
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
