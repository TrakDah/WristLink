# WristLink

Control Microsoft Flight Simulator 2024 from your iPhone or Apple Watch: acknowledge ATC, pause and resume, and read flight data.

WristLink is a small Windows program. Apple Shortcuts on the phone and watch talk to it over your own network, and it talks to MSFS. No SimConnect.dll, no SDK and no Python are needed.

**Status: beta.** See [README.txt](README.txt) for installation, pairing, security and troubleshooting.

| Shortcut | What it does |
|---|---|
| ACK | Selects ATC menu option 1 |
| PAUSE | Pauses, and resumes when tapped again |
| RESUME | Always resumes (optional) |
| STATUS | Altitude, speed, heading, sim rate, fuel and autopilot |

## Security

For a trusted home network only. Requests need a secret key in the address, but HTTP is not encrypted. Never forward the port or share the pairing address.

## Build

Windows x64 with Node.js 22:

```
npm ci
npm test
npm run build
```

The result is in `dist`. The tests run against a simulated MSFS and also work on Linux.

## License

Copyright (C) 2026 TrakDah. [GPL-3.0-or-later](LICENSE.txt). Other components: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

Not affiliated with Microsoft, Asobo Studio or Apple.
