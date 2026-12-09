---
sidebar_position: 1
---

# Control Interface

TallyArbiter runs an HTTP server listening on port `4455`. If this port is in use and cannot be opened, you will receive an error.
To get to the web interface, open your browser to http://127.0.0.1:4455 if you're on the same machine where you're running the software. If not, just replace `127.0.0.1` with the IP of that machine.

If you're running the Desktop App, you get a window showing the GUI. However, the web interface is also available at the url described above.

## The home page

The page you land on is built for the job you are usually doing at that moment: getting a phone or a tablet onto a tally light.

![The Tally Arbiter home page, with a QR code, an address picker, and links to the Producer, Settings and documentation pages](/img/ui/home.png)

Scan the QR code with a phone and it opens the [tally view](sections/listener-clients.md#using-a-web-page-for-tally-output) on that device, where the operator picks which Device to follow. The **Address** list underneath is how you make that QR code useful: Tally Arbiter does not know which of the machine's network interfaces a phone can actually reach, so it offers all of them and lets you choose. `localhost` is only ever right on the machine running the server — pick the address that is on the same network as the phone, and the QR code is regenerated for it.

The rest of the interface is reachable from the navigation bar at the top on every page:

| Page       | What it's for                                                                        |
| ---------- | ------------------------------------------------------------------------------------ |
| Tally View | A full-screen tally light for one Device. This is what you put on a phone or tablet. |
| Producer   | Every Device's state at a glance, plus chat with connected clients.                  |
| Settings   | Sources, Devices, listeners, cloud, users, logs and configuration.                   |
| About      | Version information and the update check.                                            |

Each page also has a light / auto / dark theme switch; **Auto** follows the operating system, which is usually what you want on a device that is in a dark control room at night and a bright one in the morning.

## Signing in

The settings page is available at `/settings`: http://127.0.0.1:4455/settings

**This page is restricted by a username and password. On a new installation the username is `admin` and the password is `12345`, but that password only works for your very first sign-in: Tally Arbiter immediately asks you to choose your own, and the rest of the interface stays locked until you do.**

![The change-password screen shown at first sign-in, explaining that the account is still on the default password and that the rest of the application is locked until it is changed](/img/ui/first-login-password-change.png)

Pick something you'll remember: there is no password reset link. If you do get locked out, close Tally Arbiter, set `"users": []` in the `config.json` described below, and start it again — the `admin` and `producer` accounts come back at `12345` and the rest of your configuration is left alone.

If you're upgrading an existing installation, your current passwords keep working. If any account is still on `12345`, Tally Arbiter says so at startup and on the Users tab of the settings page; change it under **Settings > Users**.

### Users and roles

**Settings > Users** is where accounts are added, renamed and removed.

![The Users tab of the settings page, listing the producer and admin accounts with their roles](/img/ui/settings-users.png)

Two roles exist. `admin` can reach everything, including the settings page. `producer` can reach the [Producer page](sections/listener-clients.md#viewing-all-tally-data) and chat, but not the settings. A fresh installation ships with one of each.

The last remaining `admin` account cannot be deleted — if it could, nobody would be able to get back into the settings page.

## Configuration

All the changes you make in the settings page are saved to a `config.json` file. This file should also be backed up frequently to prevent data loss when updating. Its path is different depending on the OS that you're running:

- Windows: `C:\Users\YourUsername\AppData\Roaming\TallyArbiter\config.json` or `%APPDATA%\TallyArbiter\config.json`
- MacOS: `~/Library/Preferences/TallyArbiter/config.json`
- Linux: `~/.local/share/TallyArbiter/config.json` or `/root/.local/share/TallyArbiter/config.json` (when using sudo)

You can also manually edit that file.

**Make sure that TallyArbiter is closed while making changes, because otherwise they will be overwritten!**

### The Config tab

**Settings > Config** covers the parts of the configuration that are not Sources, Devices or listeners.

![The Config tab, showing the bus options table, the import and export buttons, and a config warnings panel](/img/ui/settings-config.png)

**Bus Options** are the busses Tally Arbiter arbitrates across, and the colour each one shows as in the tally view and on the Producer page. Preview and Program are the two every installation has; the Aux busses are there for switchers that report aux routing, and for Device Actions that should fire on something other than the main busses. Editing a bus changes its label and colour everywhere at once.

**Import** and **Export** read and write the whole `config.json` as a file. Exporting before an upgrade is the quickest backup there is, and importing is how you move a configuration onto a new machine or restore it after a reinstall.

**Config Warnings** appear when the configuration file is missing something Tally Arbiter expects — usually after an upgrade that added a new property, or after the file has been hand-edited. Each warning names the property and the default that will be used instead, and **Fix** writes that default into the file so the warning goes away. Nothing is changed until you ask for it.

Below those, a config editor lets you edit the configuration in place, as a tree or as raw JSON, without stopping the server. It is there for the cases the settings pages don't cover; the warning above it — that editing it by hand shouldn't be necessary — is worth taking seriously.

## HTTP endpoints

Two plain HTTP endpoints are served alongside the web interface, for monitoring and for container health checks:

- `GET /health` returns `ok` with a `200` as long as the server is up.
- `GET /version` returns the running version, and what the [update check](sections/updates.md) last found:

  ```json
  {
  	"version": "3.4.1",
  	"latestVersion": "3.4.1",
  	"updateAvailable": false
  }
  ```

Everything else the interface does runs over socket.io rather than HTTP; see [the developers section](../developers/03-rest-api.md).
