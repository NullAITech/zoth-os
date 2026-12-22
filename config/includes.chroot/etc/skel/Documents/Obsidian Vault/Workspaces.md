# Workspaces

Eight named Plasma desktops. External monitor is its own screen.

`zoth-workspaces apply` restores this if a clone comes back.

## Layout

| Screen | Connector | Position |
|---|---|---|
| Laptop | `eDP-1` | `0,0` 1920×1080 |
| External Monitor | `DP-3` | `1920,0` 1920×1080 |

If the External monitor sits to the **left** of the laptop, drag it in System Settings → Display.

## Desktops

| Shortcut | Name | Use |
|---|---|---|
| Ctrl+F1 | [[Room Forge]] | Editors, agents |
| Ctrl+F2 | [[Room Studio]] | Catalog `:3000` |
| Ctrl+F3 | [[Room WebGen]] | Foundry `:5173` |
| Ctrl+F4 | [[Room Memory]] | Daemon `:8094` |
| Ctrl+F5 | [[Room Agents]] | AGY, Hermes, Grok |
| Ctrl+F6 | [[Room Comms]] | Signal, browser |
| Ctrl+F7 | [[Room Ops]] | Terminals, monitors |
| Ctrl+F8 | [[Room Sanctum]] | This vault, focus |

Meta+Ctrl+Arrows walk the 2×4 grid. Meta+Alt+1 laptop. Meta+Alt+2 external monitor. Meta+Shift+F1…F8 send the active window.

## Overseer

`zoth-workspaces gui` opens a loopback board. From there you can create a workspace, jump to it, and put local accounts on its allow list.

Save look stores an interactive background, bottom-bar pins, and apps that leave that desktop. Gold, Ghost, Matrix, Incognito, and the eight hermetic rooms are the backgrounds. Pins use desktop file names such as `org.kde.dolphin.desktop`, or `preferred://browser`. Hidden apps are taken off the bar and off that desktop, including windows already open. The pager applies the same look while the board is open.

A locked workspace has a private folder under `~/.local/share/zothos/workspaces/<name>/`. Leaving it seals that folder with AES-256-GCM. The vault file is mode 0600. The seal passphrase and other passwords for that desk can be stored in Zoth Vault (`zoth-vault`, loopback `127.0.0.1:8787`). Unlock the vault with `zoth-vault unlock` before the board can save them. EnvGuard checks env files in the open folder and reports the kind of secret, not the secret itself. Projects and media outside that folder stay where they are. A program running as you can read the folder while it is open.

## Related

- [[Zoth OS]]
- [[00 Home]]
