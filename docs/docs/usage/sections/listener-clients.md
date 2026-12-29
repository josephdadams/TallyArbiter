---
sidebar_position: 3
---

# Remote Tally Viewing (Listener Clients)

In addition to the multiple output action types that can be used to trigger any number of remote devices for a tally state, Tally Arbiter also supports "listener clients": devices and software that open websocket connections to the Tally Arbiter server and can receive data in real time to utilize tally information.

All connected listener clients are tracked and listed on **Settings > Listeners**.

![The Listeners tab of the settings page, showing the Enable Chat switch, three connected web listeners with Flash buttons and device pickers, and the TSL Clients section](/img/ui/settings-listeners.png)

You can "flash" a particular listener by clicking the Flash button next to it in the list. This is useful if you need to get the operator's attention or determine which listener is which. The **Device** column is a drop-down, so you can reassign a listener to a different Device at any time without touching the device itself — handy when a camera is swapped mid-show and the tally light has to follow.

## Listener IDs

Other software can refer to a listener by its ID; a Companion button that flashes one particular tally light is an example. The ESP32, M5 and TTGO listeners send the server their MAC address when they connect, so they keep the same ID when they are power cycled, get a new IP address or are assigned to another Device. This needs up-to-date firmware on the listener. The relay and GPO listeners keep theirs too. A listener that does not identify itself this way keeps its ID only if it comes back within an hour with the same Device, type and IP address.

- After a power cut, a listener can appear twice for about 10 seconds while the server checks that its old connection is dead. It then goes back to its old ID.
- IDs are not saved, so restarting the Tally Arbiter server gives every listener a new one.
- Two listeners that identify themselves identically, such as two Raspberry Pis made from the same SD card image, are listed separately while both are connected, but can swap IDs when they reconnect. Give each its own `clientUUID` to avoid that.
- Listeners are not authenticated. A client on your network that copies a listener's identity cannot take the ID of one that is connected, but it can take over the ID of one that is offline.

## Turning off the reassign animation

ESP32, M5 and TTGO listeners flash when they are reassigned to another Device. If you reassign listeners during a show, switch off **Animate Listeners When Reassigned** under **Settings > Listeners**. The change applies immediately to every connected listener whose firmware supports the setting; older firmware keeps animating, and so do the blink(1) and Blinkt! listeners. The **Flash** button works either way.

This is stored in `config.json` as `reassign_animation_enabled`. A config file without it is treated as on.

## Using a web page for tally output

Navigate to `/tally` on the Tally Arbiter server in your browser and select a Device from the list.

![The tally view's device picker, listing the five configured devices as cards with a chat toggle underneath](/img/ui/tally-device-list.png)

As long as the page remains connected to the system, it will display tally data (Preview, Program, Preview+Program, Clear) in real time, filling the whole screen in that bus's colour so it reads from across a studio.

![A web tally page in Program, filling the screen in red with the device name and description, and the chat panel below](/img/ui/tally-program.png)

![The same page in Preview, filling the screen in green](/img/ui/tally-preview.png)

Web clients can also send/receive messages with the Producer, like a chat room; that is the panel at the bottom of each shot above.

**You can also go to `/#/tally/9fe2efd9a` (replace `9fe2efd9a` with your actual DeviceId) and auto load the page to that Device without having to choose it from the list.**

If you include `?chat=false` to the request, you can turn off the Messaging/Chat functions for that page only.

## Turning chat off for the whole server

Chat is on by default. To turn it off for everyone, go to **Settings > Listeners** and switch off **Enable Chat**. This is stored in `config.json` as `chat_enabled` and survives a restart; a config file that predates this option has no such key and is treated as enabled, so nothing changes for existing installations.

While chat is off, the chat box is hidden on the `/tally` and `/producer` pages, connected clients are told chat is unavailable, and the server rejects any messages sent to it — including messages sent straight to an individual listener client or relayed in from a cloud connection. Turning it back on takes effect immediately; clients do not need to reconnect.

Connect/disconnect and test mode notices are not chat, so they are still delivered to the pages that show them.

The per-page `?chat=false` described above still works as a local override: it hides chat on that one page even when chat is enabled server-wide. It cannot re-enable chat when the server has it switched off.

## Viewing all tally data

Navigate to `/producer` on the Tally Arbiter server in your browser to view all Devices and their current states. This information is also available in the Settings GUI but is displayed in a minimal fashion here for in-service viewing.

![The Producer page, with a card per device showing its current bus, a list of connected clients with Flash buttons, and the chat panel](/img/ui/producer.png)

Each Device gets a card showing the bus it is currently on, and a badge counting the listener clients watching it — so a camera whose tally light has dropped off the network is visible here before the operator notices. The **Clients** table below lists every connected listener with its IP and type, and the same Flash button as the settings page. The filter box at the top is worth knowing about once you are past a dozen Devices.

Messages can be sent and received to supported clients from the chat panel on the right.

**This page is restricted by a username and password. On a new installation the username is `producer` and the password is `12345`, but that password only works for the first sign-in — Tally Arbiter then asks the producer to choose their own before the page will load.** On an upgraded installation the existing password keeps working.

## Using an M5StickC for tally output

Tally Arbiter can send tally data to an M5StickC Arduino Finger Computer. A remote script is available here, [Tally Arbiter M5StickC Listener](https://github.com/josephdadams/TallyArbiter/tree/HEAD/listener_clients/m5stickc-listener). For installation and use instructions, please check out that repository's [readme](https://github.com/josephdadams/TallyArbiter/blob/HEAD/listener_clients/m5stickc-listener/README.md).

## Using an M5StickS3 for tally output

Tally Arbiter can also send tally data to the ESP32-S3 based M5StickS3. A remote script is available here, [Tally Arbiter M5StickS3 Listener](https://github.com/josephdadams/TallyArbiter/tree/HEAD/listener_clients/M5StickS3). For installation and use instructions, please check out that repository's [readme](https://github.com/josephdadams/TallyArbiter/blob/HEAD/listener_clients/M5StickS3/README.md).

## Using an ESP32 board with NeoPixel LEDs

You can use Tally Arbiter with generic ESP32 boards as well with this separate script: [Tally Arbiter ESP32 Listener](https://github.com/josephdadams/TallyArbiter/tree/HEAD/listener_clients/esp32-neopixel-listener). For installation and instructions, please check out that repository's [readme](https://github.com/josephdadams/TallyArbiter/blob/HEAD/listener_clients/esp32-neopixel-listener/README.md).

## Using an M5 Atom Matrix for tally output

Tally Arbiter can send tally data to an M5 Atom Matrix. A remote script is available in the separate repository, [Tally Arbiter M5 Atom Matrix Listener](https://github.com/josephdadams/TallyArbiter/tree/HEAD/listener_clients/M5AtomMatrix-listener). For installation and use instructions, please check out that repository's [readme](https://github.com/josephdadams/TallyArbiter/blob/HEAD/listener_clients/M5AtomMatrix-listener/README.md).

## Using a blink(1) for tally output

Tally Arbiter supports the use of a USB blink(1) device as a tally light. A remote listening script is available in the separate repository, [Tally Arbiter Blink1 Listener](https://github.com/josephdadams/TallyArbiter/tree/HEAD/listener_clients/blink1-listener). For installation and use instructions, please check out that repository's [readme](https://github.com/josephdadams/TallyArbiter/blob/HEAD/listener_clients/blink1-listener/README.md). It is compatible with and was designed to run on a Raspberry Pi Zero, making this an inexpensive option for _wireless_ tally output. However, it can be run on any OS/device that supports Python such as MacOS or Windows, which can be helpful if you want to use this with graphics or video playback operators, for example.

## Using a Pimoroni Blinkt! for tally output

Tally Arbiter supports the use of Pimoroni Blinkt! lights connected to a Raspberry Pi via the GPIO pins. A remote listening script is available in the separate repository, [Tally Arbiter Pimoroni Blinkt! Listener](https://github.com/josephdadams/TallyArbiter/tree/HEAD/listener_clients/pimoroni-blinkt-listener). For installation and use instructions, please check out that repository's [readme](https://github.com/josephdadams/TallyArbiter/blob/HEAD/listener_clients/pimoroni-blinkt-listener/README.md).

## Using a Relay for contact-closure systems

Many Camera CCUs and other devices support incoming tally via contact closure. A remote listening script that can trigger USB relays is available with the separate repository, [Tally Arbiter Relay Listener](https://github.com/josephdadams/TallyArbiter/tree/HEAD/listener_clients/relay-listener). For installation and use instructions, please check out that repository's [readme](https://github.com/josephdadams/TallyArbiter/blob/HEAD/listener_clients/relay-listener/README.md). It is designed to run on a Raspberry Pi Zero 2 W, which keeps the cost of a contact-closure tally feed low.

### Checking the relays from a browser

The relay listener serves a small web page from its own process, so a headless Pi can be checked and reconfigured from a browser instead of an SSH session. With the listener running, open `http://<the-pi>:5555`:

![The relay listener web interface, showing two USB relay boards, the relay group editor, and the Tally Arbiter server address](/img/relay-listener/web-interface.png)

The page is served by the listener itself, so everything on it is the live state of the running process. Tally changes appear as they arrive, without a reload. The server address in the header links through to Tally Arbiter's own web interface, so a relay that looks wrong is one click away from the Device driving it.

The **Relays** section lists every board that was detected, with its product name, serial number, channel count, and the state of each channel:

![The Relays section, showing relay 1 and relay 4 on in red with their mapped device and bus, and unmapped relays greyed out](/img/relay-listener/web-interface-relays.png)

Each relay shows the Device and bus it is mapped to, or `not mapped` if no relay group claims it. The states are read back from the board's own state register rather than assumed from what the listener wrote, so a relay that accepted a write but did not physically switch shows up here as the hardware reports it. Clicking a relay pulses it for 1.5 seconds and reports whether the board confirmed the change, which is the same check `npm run test-relays` performs from the command line — useful for working out which physical channel you are wired into without counting terminals on the board.

A board that is listed as simulated is the listener telling you it found no hardware at all. That is almost always a permissions problem rather than a wiring one; the `udev` rule in the [readme](https://github.com/josephdadams/TallyArbiter/blob/HEAD/listener_clients/relay-listener/README.md) is what fixes it.

### Editing relay groups without a restart

**Relay groups** maps relays to Devices. Because the listener is connected to Tally Arbiter, it reads the Device list back from the server, so you pick Devices by name instead of copying id strings out of the Settings page, and the bus types offered are the ones your server actually has — `aux` busses included.

Saving rewrites `config_relays.json` on the Pi and re-registers with Tally Arbiter immediately. A change to the **Tally Arbiter server** address is the one exception: it is written to the file right away, but the listener has to restart before it connects anywhere new.

### Turning the web interface on and off

It is enabled by default. The settings live in `config_relays.json`:

```javascript
"web_ui": {
	"enabled": true,
	"port": 5555,
	"bind": "0.0.0.0"
}
```

- `enabled`: set to `false` to turn the web interface off entirely.
- `port`: defaults to `5555`.
- `bind`: defaults to `0.0.0.0`, so the page is reachable from other machines on the network. Set it to `127.0.0.1` to allow only local connections.

:::warning
**There is no password on this page.** Anyone who can reach the port can switch your relays and change the listener's configuration. Keep it on a trusted VLAN, or set `bind` to `127.0.0.1` and reach it through an SSH tunnel:

```bash
ssh -L 5555:localhost:5555 technician@the-pi
```

:::

### Keeping a Pi up to date

The install instructions move the relay listener out of a clone of this repository and delete the rest, so the folder on the Pi is not a git checkout and `git pull` will not update it. The [Updating section of the readme](https://github.com/josephdadams/TallyArbiter/blob/HEAD/listener_clients/relay-listener/README.md#updating) gives the commands for replacing the code in place while keeping `config_relays.json` and the `clientUUID` the server uses to recognise the listener.

## Using a GPO output

Lots of equipment support the use of GPIO (General Purpose In/Out) pins to interact. This could be for logic control, turning on LEDs, etc. A remote listening script that can run on a Raspberry Pi is available with the separate repository, [Tally Arbiter GPO Listener](https://github.com/josephdadams/TallyArbiter/tree/HEAD/listener_clients/gpo-listener). For installation and use instructions, please check out that repository's [readme](https://github.com/josephdadams/TallyArbiter/blob/HEAD/listener_clients/gpo-listener/README.md).

## Arduino ESP8266 with Neopixel

Use AdaFruit NeoPixel LED strips connected to an Arduino. Check out [NoahCallaway](http://github.com/noahcallaway/)'s repository for more information: https://github.com/NoahCallaway/TallyArbiter-arduino-neopixel

## TTGO_T Displays

Tally Arbiter can send tally data to an TTGO_T Display. A remote script is available in the separate repository, [Tally Arbiter TTGO_T Listener](https://github.com/josephdadams/TallyArbiter/tree/HEAD/listener_clients/TTGO_T-listener). For installation and use instructions, please check out that repository's [readme](https://github.com/josephdadams/TallyArbiter/blob/HEAD/listener_clients/TTGO_T-listener/README.md).

## VMix Tally Emulation

Tally Arbiter will also emulate a VMix server, which means you can use any compatible VMix tally client to view tally as well, such as the [VMix M5Stick Tally Light](https://github.com/guido-visser/vMix-M5Stick-Tally-Light) project by Guido Visser. Follow the instructions on that repository to set up your M5Stick device, and specify Tally Arbiter as your VMix server.

## Tally over NDI

Tally Arbiter can send out TSL 3.1 data via the `TSL 3.1 Clients` section. Paired with the [TSL NDI tally](https://github.com/iliessens/TSL-NDI-tally) software by [iliessens](https://github.com/iliessens), you can send live tally data to your NDI devices.
