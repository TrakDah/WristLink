# Third-party notices

WristLink itself is under GPL-3.0-or-later, see `LICENSE.txt`.

`WristLink.exe` is a copy of the Node.js runtime with WristLink's own code and the libraries below inside.

| Component | Version | Origin | License | License text |
|---|---|---|---|---|
| Node.js runtime | __NODE_VERSION__ | https://nodejs.org | MIT, plus the licenses of its bundled libraries | `licenses/node.LICENSE.txt` |
| node-simconnect | 4.2.1 | https://github.com/EvenAR/node-simconnect | LGPL-3.0-or-later | `licenses/node-simconnect.LICENSE.txt`, `licenses/GPL-3.0.txt` |
| debug | 4.4.3 | https://github.com/debug-js/debug | MIT | `licenses/debug.LICENSE.txt` |
| ms | 2.1.3 | https://github.com/vercel/ms | MIT | `licenses/ms.LICENSE.txt` |
| ini | 2.0.0 | https://github.com/isaacs/ini | ISC | `licenses/ini.LICENSE.txt` |
| esbuild runtime helpers | 0.28.2 | https://github.com/evanw/esbuild | MIT | `licenses/esbuild.LICENSE.txt` |

node-simconnect is under the LGPL: whoever receives `WristLink.exe` must be able to run it with a modified version of
that library. Publish WristLink's source with each release. To use a modified library: run `npm ci`, replace
`node_modules/node-simconnect` and run `npm run build`.
