# Tally Arbiter Relay Listener

Tally Arbiter Relay Listener was written by Joseph Adams and is distributed under the MIT License.

Tally Arbiter Relay Listener is an accessory program that allows you to connect to a Tally Arbiter server and control USB relays based on the incoming tally information.

To learn more about the Tally Arbiter project, [click here](http://github.com/josephdadams/tallyarbiter).

It is not sold, authorized, or associated with any other company or product.

You can buy a USB relay here:
[2 Channel](https://www.amazon.com/NOYITO-2-Channel-Computer-Drive-free-Controller/dp/B07CFQMDJ3/),
[4 Channel](https://www.amazon.com/Diyeeni-4-Channel-Controller-Expansion-Automation/dp/B084TNPG8T/), or
[8 Channel](https://www.amazon.com/Zer-one-8-Channel-Computer-Intelligent/dp/B07XPFK1ZM/).

To [report a bug](https://github.com/josephdadams/TallyArbiter/issues/new?assignees=JTF4&labels=bug&template=bug.yaml&title=%5BBug%5D%3A+) or open a [feature request](https://github.com/josephdadams/TallyArbiter/issues/new?assignees=JTF4&labels=feature&template=feature.yaml&title=%5BFeature+Request%5D%3A+), please go to our [issues](https://github.com/josephdadams/TallyArbiter/issues/new/choose) page.
If you would like to see more of @josephdadams's projects or send a word of encouragement his way, please visit [techministry.blog](https://techministry.blog/).

# Running the software

The software is written in Node.js and is therefore cross-platform and can be run on MacOS, Linux, or Windows.

**RUNNING DIRECTLY WITHIN NODE:**

1. Install Node.js if not already installed. <https://nodejs.org/en/download/> If installing on a Windows PC, ensure that the option to install Tools for Native Modules is selected otherwise the installation of Tally Arbiter Relay Listener will fail.
1. If installing on a Pi, run `sudo apt install libusb-1.0-0`: this shared library is necessary to communicate with the USB relay. `node-hid` ships prebuilt binaries for 64-bit ARM, so no compiler is needed.
1. Download the Tally Arbiter source code.
1. Open a terminal window and change directory to the folder where you placed the source code.
1. Type `npm install` to install all necessary libraries.
1. Type `node index.js` within the this folder. If you receive a permissions error, you may need to run the software as root, with `sudo node index.js`.
1. If this folder does not contain the `config_relays.json` file, an error will occur. Run `npm run setup` to build one interactively (see [Setup wizard](#setup-wizard)), or copy and edit the sample configuration file that is provided.

**RUNNING AS A SERVICE (Raspberry Pi / Linux, with `systemd`):**

Use a 64-bit OS. Node.js 24 no longer publishes official 32-bit ARM (`armv7l`) builds, so on a 32-bit install you are capped at Node 22. The original Pi Zero and Zero W (armv6) can no longer run a supported version of Node at all -- the Pi Zero 2 W is the drop-in replacement.

First install Node.js 22 LTS or newer, plus the shared library used to talk to the relay:

```bash
sudo apt update
sudo apt install -y git libusb-1.0-0
```

Note the package name carefully: `libusb-1.0-0` ends in a dash and a zero, not `libusb-1.0.0`. It is often installed already, in which case `apt` will say so and do nothing.

(`libudev1` is also required, but it ships with `systemd` and is always present. `node-hid` bundles prebuilt binaries for 64-bit ARM inside its npm package, so no compiler is needed. Only if your platform has no matching prebuild and `npm install` falls back to building from source do you also need `sudo apt install libudev-dev libusb-1.0-0-dev build-essential`.)

Now get the code onto the Pi. The relay listener is one folder inside the main Tally Arbiter repository, so clone the repository, move that one folder to `/opt/tallyarbiter-relay`, and delete the rest:

```bash
git clone --depth 1 https://github.com/josephdadams/TallyArbiter.git ~/tallyarbiter-src
sudo mv ~/tallyarbiter-src/listener_clients/relay-listener /opt/tallyarbiter-relay
rm -rf ~/tallyarbiter-src
```

Then install the libraries it needs and run the setup wizard:

```bash
cd /opt/tallyarbiter-relay
sudo npm ci
npm run setup
```

The wizard detects your relay boards, asks for your Tally Arbiter server, reads the Device list back from it so you pick devices by name, and writes `config_relays.json` for you. It can also install the `udev` rule and the `systemd` service described below, in which case you can skip the rest of this section. See [Setup wizard](#setup-wizard).

Next, add a `udev` rule so the service can reach the relay without running as `root`:

```bash
sudo tee /etc/udev/rules.d/99-usbrelay.rules >/dev/null <<'EOF'
SUBSYSTEM=="usb", ATTRS{idVendor}=="16c0", ATTRS{idProduct}=="05df", MODE="0660", GROUP="plugdev"
KERNEL=="hidraw*", ATTRS{idVendor}=="16c0", ATTRS{idProduct}=="05df", MODE="0660", GROUP="plugdev"
EOF
sudo udevadm control --reload-rules && sudo udevadm trigger
```

Both lines are intentional. `node-hid` can be backed by either `libusb` or `hidraw`, and on Linux it defaults to `hidraw` -- so the `hidraw` rule is the one that does the work on a Pi, and the `usb` rule covers the other backend. Confirm your board's vendor and product IDs with `lsusb` -- the common dcttech/NOYITO boards report `16c0:05df`.

Create a user for the service and give it ownership of the folder:

```bash
sudo useradd --system --no-create-home --shell /usr/sbin/nologin tally
sudo usermod -aG plugdev tally
sudo chown -R tally:tally /opt/tallyarbiter-relay
```

Then create `/etc/systemd/system/tallyarbiter-relay.service`:

```ini
[Unit]
Description=Tally Arbiter Relay Listener
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=tally
Group=tally
SupplementaryGroups=plugdev
WorkingDirectory=/opt/tallyarbiter-relay
ExecStart=/usr/bin/node index.js
Restart=always
RestartSec=5
TimeoutStopSec=10
StandardOutput=journal
StandardError=journal
NoNewPrivileges=true
ProtectSystem=full
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

`WorkingDirectory` is required, not optional: the program reads `./config_relays.json` relative to the current directory, and writes a generated `clientUUID` back to it on first run. That folder must be writable by the service user, which is why `ProtectSystem` is set to `full` rather than `strict`.

Finally, enable and start it:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now tallyarbiter-relay
```

To view the console output, type `journalctl -u tallyarbiter-relay -f`.

On `systemctl stop` or `systemctl restart`, the listener turns off the relays it manages before exiting, so a tally light is never left lit by a restart.

Upon startup, the program will enumerate through the `config_relays.json` file and attempt to connect to the specified Tally Arbiter server.

# Updating

The install above moves `listener_clients/relay-listener` out of the clone and deletes the rest, so `/opt/tallyarbiter-relay` is not a git checkout and `git pull` will not work there. Check which you have:

```bash
ls /opt/tallyarbiter-relay/.git >/dev/null 2>&1 && echo "git checkout" || echo "plain folder"
```

If it is a plain folder -- the normal case -- update it by cloning again and copying over the top. Stop the service first; it turns off the relays it manages before exiting, so nothing is left lit while you work. `config_relays.json` is in `.gitignore`, so it is not in the clone and the copy cannot overwrite it, but take a backup anyway: it holds the `clientUUID` the server uses to recognise this listener.

```bash
sudo systemctl stop tallyarbiter-relay
sudo cp /opt/tallyarbiter-relay/config_relays.json ~/config_relays.json.bak
```

Then fetch the new code and copy it in, which leaves `config_relays.json` and `node_modules` in place:

```bash
git clone --depth 1 https://github.com/josephdadams/TallyArbiter.git ~/ta-update
sudo cp -r ~/ta-update/listener_clients/relay-listener/. /opt/tallyarbiter-relay/
rm -rf ~/ta-update
```

Refresh the libraries, then hand the folder back to the service user. Both steps matter: dependency versions move between releases, and `sudo cp` and `sudo npm ci` leave root-owned files behind that `tally` cannot write -- and the listener writes its `clientUUID` back into `config_relays.json`.

```bash
cd /opt/tallyarbiter-relay
sudo npm ci
sudo chown -R tally:tally /opt/tallyarbiter-relay
```

Start it again and watch the log:

```bash
sudo systemctl start tallyarbiter-relay
journalctl -u tallyarbiter-relay -f
```

If `/opt/tallyarbiter-relay` is a git checkout rather than a plain folder, replace the clone-and-copy step with `sudo git pull` in that folder and keep everything else.

Updating does not touch your configuration, so there is no need to re-run the setup wizard. To confirm the new code is running, open the [web interface](#web-interface): it is enabled by default, so if the page answers on port 5555 you are on a build that has it. If tally arrives but the relays behave oddly afterwards, [`npm run test-relays`](#checking-the-relays) is the next check.

# Web interface

The listener serves a small web page so a headless Pi can be checked and configured from a browser instead of an SSH session. With the listener running, open:

```
http://<the-pi>:5555
```

It shows every detected board and the live state of each relay, read back from the board itself, so what you see is the hardware's own report rather than what the listener believes it set. Tally changes appear as they arrive. The address in the header is a link to the Tally Arbiter server's own web interface, so you can get from a relay that is misbehaving to the Device driving it without retyping the address. Clicking a relay pulses it for 1.5 seconds and reports whether the board confirmed the switch, which is the same check `npm run test-relays` performs, and **All off** drops every relay on every board if one is stuck lit. Each relay is labelled with the Device and bus it is mapped to, or `not mapped` if no relay group claims it, which is usually the quickest way to spot a mapping mistake. A board listed as simulated means no hardware was found at all -- almost always the permissions problem the `udev` rule above fixes. Relay groups and the server address can be edited and saved from the page; saving rewrites `config_relays.json`, re-registers with Tally Arbiter, and reconnects if the server address changed, so nothing needs a restart. Device names come from the server, so a group whose Device is shown as a bare id is pointing at a Device the server no longer has -- after a server reinstall, say -- and the page says so above the table when the server has no devices at all.

Configure it in `config_relays.json`:

```javascript
"web_ui": {
	"enabled": true,
	"port": 5555,
	"bind": "0.0.0.0"
}
```

- `enabled`: set to `false` to turn the web interface off entirely. Defaults to on.
- `port`: defaults to `5555`.
- `bind`: defaults to `0.0.0.0`, so the page is reachable from other machines on the network. Set it to `127.0.0.1` to allow only local connections.

**There is no password on this page.** Anyone who can reach the port can switch your relays and change the configuration, so treat it like the rest of a production network: keep it on a trusted VLAN, or set `bind` to `127.0.0.1` and reach it through an SSH tunnel:

```bash
ssh -L 5555:localhost:5555 technician@the-pi
```

# Checking the relays

If you are not standing next to the hardware, you cannot hear the relays click -- so the diagnostics read each relay's state back off the board's own state register instead of assuming a write worked:

```bash
npm run test-relays
```

This cycles every relay on every board and reports each one as `confirmed` or `NOT CONFIRMED`. A relay that will not confirm accepted the write but did not change state, which is almost always a permissions problem (try `sudo node test-relays.js`; if that works, install the `udev` rule). If every relay confirms, the hardware is fine and any remaining problem is above the relay layer -- the Device assignment, the bus type, or the relay mapping in `config_relays.json`.

If the hardware is fine but relays flicker or switch each other off, the layer above is the tally logic, which has its own tests and needs neither hardware nor a server:

```bash
npm run test-tally
```

These cover how a `device_states` update becomes relay states. The case worth knowing about is a payload carrying a single Device: Tally Arbiter pushes tally per Device, so a listener with several relay groups is sent one update per Device, and anything that rewrote every relay on each update would switch the other Devices' tally off as it went.

To test one relay instead of all of them:

```bash
node test-relays.js --board BITFT --relay 3
```

To watch tally changes arrive, run this **while the service is running** and trigger a tally:

```bash
node test-relays.js --watch
```

It polls the boards directly and prints a timestamped line whenever a relay changes, so you can see whether tally data is reaching the hardware:

```
[2:52:00 PM] BITFT relay 1: off -> ON
[2:52:02 PM] BITFT relay 1: ON  -> off
```

Nothing printing while a tally is active means the states are not reaching the relays; the listener's own log (`journalctl -u tallyarbiter-relay -f`) is the next place to look.

# Relay Hardware

Tally Arbiter Relay Listener supports USB relays with up to 8 separate relays. If you need more relays, run the program on more devices. It is designed to run on a Raspberry Pi Zero 2 W for a low cost of entry.

The USB library is designed to work with these types of relays:
![picture alt](https://github.com/josephdadams/USBRelay/raw/master/usbrelay.jpg 'USB Relay')

# Setup wizard

Rather than writing `config_relays.json` by hand, run:

```bash
npm run setup
```

The wizard walks through four steps:

1. **Detects your relay boards.** It reads the serial number and channel count of each connected board -- the boards report their size in the product string, so a `USBRelay2` is offered 2 relays and a `USBRelay8` is offered 8.
1. **Finds your Tally Arbiter server.** Either by searching the network with mDNS, or by asking for an IP address or hostname. It then connects and reads back the list of Devices and bus types the server actually has.
1. **Builds the relay groups.** Because it has the server's Device list, you pick devices by name instead of copying id strings out of the web interface, and bus types come from the server too, so `aux` busses appear if you have them. When adding a relay it offers to pulse that relay so you can confirm which physical channel you are wiring, which is usually faster than counting terminals on the board.
1. **Optionally installs the service.** On Linux it offers to write the `udev` rule and the `systemd` unit, add your user to `plugdev`, and enable the service. It generates the `udev` rule from the vendor and product ids of the hardware it actually detected, and prints every file and command for you to approve before anything runs. It needs `sudo` for this step and will prompt for your password.

An existing `config_relays.json` is backed up before being replaced, and your `clientUUID` is preserved so the server keeps recognising the listener. If the server cannot be reached, the wizard says so and falls back to asking for Device ids by hand.

Re-run it any time to reconfigure. If you would rather write the file yourself, the format is below.

# Configuration

The `config_relays.json` file contains two sections:

- `server_config`: The IP and Port of the Tally Arbiter server.

```javascript
 "server_config":
 {
	"ip": "192.168.11.141",
	"port": 4455
 }
```

- `relay_groups`: The groupings of relays that you want to control. Each Relay Group can be associated with one Tally Arbiter Device.

Example `relay_group` entry:

```javascript
{
	"id": 1,
	"relays": [
		{
			"relaySerial": "123456",
			"relayNumber": 1,
			"busType": "preview",
		},
		{
			"relaySerial": "123456",
			"relayNumber": 2,
			"busType": "program"
		}
	],
	"deviceId": "ed34bacd"
}
```

- `id`: A unique identifier.
- `relays`: The array of relays assciated in this group. It has the following properties:
  - `relaySerial`: The serial number of the relay board. This is required in case multiple boards are in use on the same device.
  - `relayNumber`: The actual relay number on the relay board. (1-8)
  - `busType`: Either `preview` or `program`.
- `deviceId`: If configured, the Tally Arbiter Device Id. If this Device Id is invalid or the property does not exist in your config file, Tally Arbiter will automatically reassign this relay group to the first Device on the server. You can reassign it to a new Device using the Tally Arbiter interface.

Each Relay Group will be represented as a listener client on the Tally Arbiter server.

Once your configuration file is created and you've made the physical connections to your contact closure devices, start up the Tally Arbiter Relay Listener and it will attempt to connect to the Tally Arbiter Server.

# Improvements and Suggestions

We are welcome to improvements and suggestions.
Feel free to contact us on Github Discussions or open a PR.
