WRISTLINK - MSFS 2024 - v0.8.0 Beta
Windows receiver + iPhone and Apple Watch shortcuts

WHAT IS NEW IN 0.8.0
First public version, under GPL 3 or later.

NEW IN 0.7.2
Configure Windows Firewall asks before it turns off a rule that blocks
WristLink, and says so when something failed. exe.xml is only changed when it
is correct XML. The complete source is in the source folder.

NEW IN 0.7.1
Fixes after code review: exe.xml, first start, firewall and version changes.
An older WristLink.exe no longer replaces a newer one that is running.

NEW IN 0.7.0
Stop and Start are one button, and the window stays open. Quit WristLink ends
the program. Configure Windows Firewall lets the phone in when Windows blocks
it, and the window shows when a phone was last seen.

NEW IN 0.6.1
PAUSE is one button for both: it pauses, and resumes when MSFS is paused. No
change is needed on the iPhone. RESUME still works and always resumes.

NEW IN 0.6.0
WristLink has its own small window with the connection status and Stop at the
top. On the PC, pairing shows only the QR code; the guide opens on the iPhone.
Start with MSFS 2024 can be changed while MSFS is running.
Existing shortcuts and pairing keep working.

START
1. Extract the ZIP to a permanent folder, for example D:\WristLink.
2. Open WristLink.exe. You can close its window: WristLink keeps running in
   the background. Open WristLink.exe again at any time to see the window.
   If Windows Firewall asks, choose Allow. If the phone cannot connect, choose
   Configure Windows Firewall in the window and answer Yes to Windows.
3. Choose Open iPhone / Watch setup and follow the steps below. If you have
   already paired an earlier version, there is nothing more to do.
4. To start WristLink together with MSFS, choose Turn on under Start with
   MSFS 2024. It applies from the next time MSFS starts.

UPGRADE FROM AN EARLIER VERSION
Choose Quit WristLink (Stop in 0.6), then extract the new files over the old
ones. In the same folder, the firewall and Start with MSFS settings are kept.
Opening WristLink.exe stops an earlier version and takes over its settings
and pairing token from %LOCALAPPDATA%\WristLink. If automatic launch was on,
choose Use this copy in the window. The old folder can then be deleted.

PAIR IPHONE AND WATCH
1. Choose the real home network address on the pairing page (not VPN). Scan
   the QR code with the iPhone camera on the same local network.
2. On the iPhone page, copy the connection URL including its final slash.
3. Download WristLink Connection first. If it is saved to Downloads, open it
   in Files and follow the import prompts. Paste the URL when asked. If no
   question appears, edit its single Text action.
4. Download and import ACK, PAUSE, RESUME and STATUS. Keep the name WristLink
   Connection. If a command cannot find it, select it again in that command's
   Run Shortcut action.
5. Test STATUS on the iPhone. Enable Show on Apple Watch for all five
   shortcuts, wait for the sync and test STATUS on the Watch. Then test PAUSE
   twice in a safe situation: it pauses and then resumes. RESUME is optional.

GOOD TO KNOW
ACK selects ATC menu option 1; it does not know what ATC said. "Command sent"
means sent to MSFS, not that MSFS carried it out. Without a connection to MSFS
a command is refused, never saved and sent later. STATUS shows values that are
at most 5 seconds old; after a hard pause they may be missing until MSFS sends
new ones. Some aircraft report misleading autopilot or fuel values.
WristLink keeps running when MSFS closes and reconnects by itself. Stop in the
window refuses commands until Start; Quit WristLink ends the program.

SECURITY
For a trusted private network only. HTTP is not encrypted. Never forward the
port or share the pairing URL: it contains the secret token. The window
with its settings only opens on the PC that runs WristLink.

PROBLEMS
Settings and log folder in the window shows receiver.log. In
config.json there you can change port and lan_ip (the address shown first).
Open WristLink.exe again after a change, once you have stopped it.

STATUS OF THIS BETA
The window is shown by Microsoft Edge. Without Edge, the default browser is
used instead.
The connection to MSFS uses the node-simconnect library over a format that is
not officially documented by Microsoft. A simulator update may require an
update of WristLink. Licenses: see THIRD-PARTY-NOTICES.md.

LICENSE
Copyright (C) 2026 TrakDah. WristLink is free software under the GNU General
Public License, version 3 or later, and comes without any warranty. See
LICENSE.txt. The complete source is in the source folder.
