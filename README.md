![WristLink: control Microsoft Flight Simulator 2024 from your Apple Watch](docs/wristlink.jpg)

ATC wants an answer and your hands are on the yoke. Tap your wrist.

WristLink runs quietly on your Windows PC and lets Apple Shortcuts on your watch and iPhone talk to MSFS 2024 over your home network. There is no App Store app to install, no account and no cloud.

**[Download the latest version](https://github.com/TrakDah/WristLink/releases)** · Beta · Windows x64, MSFS 2024, iPhone, Apple Watch

## What you can do

| Shortcut | Tap it to |
|:--|:--|
| **ACK** | Choose option 1 in the ATC menu, usually the acknowledgement |
| **PAUSE** | Pause the simulator. Tap again to resume |
| **STATUS** | Read altitude, ground speed, heading, sim rate, fuel and autopilot |
| **RESUME** | Always resume, whatever the state. Optional |

Put them on your watch face as complications and they are one tap away. They work from the iPhone too.

## Get started

1. **Start it.** Download `WristLink-<version>.zip` from [Releases](https://github.com/TrakDah/WristLink/releases), extract it to a permanent folder and open `WristLink.exe`. If Windows Firewall asks, choose Allow.
2. **Pair your iPhone.** Choose *Open iPhone / Watch setup* and scan the QR code. The guide on the phone takes you through the five shortcuts.
3. **Move to your wrist.** Turn on *Show on Apple Watch* for all five shortcuts and try STATUS.

![The WristLink window with its connection status, and the pairing page with a QR code](docs/windows.jpg)

WristLink can start together with MSFS, and it reconnects by itself. The complete instructions are in [README.txt](README.txt).

<details>
<summary><b>Windows says it protected my PC</b></summary>

WristLink is not code-signed yet, so SmartScreen does not recognize it. Download it only from this page. Each release is built by GitHub from the source code here, and `SHA256SUMS.txt` lets you check your download. If you trust it, choose *More info* and then *Run anyway*.
</details>

<details>
<summary><b>The phone cannot connect</b></summary>

Check that the phone is on the same network, with VPN off. Then choose *Configure Windows Firewall* in the WristLink window. If it says that Windows treats the network as public and you are at home, change it to a private network in Windows settings.
</details>

<details>
<summary><b>Does it need SimConnect.dll, the MSFS SDK or Python?</b></summary>

No. WristLink speaks to the simulator directly through [node-simconnect](https://github.com/EvenAR/node-simconnect).
</details>

## Good to know

- "Command sent" means that MSFS received it, not that MSFS carried it out. ACK does not know what ATC said.
- Without a connection to MSFS a command is refused. It is never saved and sent later.
- For a trusted home network only. Every request needs the secret key from pairing, but the traffic is not encrypted. Never forward the port or share your pairing address or QR code.

## Build it yourself

On Windows x64 with Node.js 22:

```
npm ci
npm test
npm run build
```

The result is in `dist`. The tests use a simulated MSFS and also run on Linux.

## License

Copyright (C) 2026 TrakDah. Free software under [GPL 3 or later](LICENSE.txt), without any warranty. Included components are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

WristLink is not affiliated with Microsoft, Asobo Studio or Apple.
