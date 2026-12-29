---
sidebar_position: 1
---

# Sources

Sources represent all of the tally data that is generated. This is usually your video switcher or mixing software. Multiple sources can be added and they can all be different types.

The following source types are supported:

- Analog Way Livecore Image Processors
- Analog Way LivePremier / Aquilon
- AVMATRIX PVS0403U / PVS0402U (experimental)
- Blackmagic ATEM
- Blackmagic VideoHub
- DataVideo IP (DVIP)
- Grass Valley Contribution Tally
- Grass Valley K-Frame Ethernet Tally (experimental)
- Incoming Webhook
- Newtek Tricaster
- OBS Studio
- Open Sound Control (OSC)
- Osee GoStream (experimental)
- Panasonic AV-HS410
- Pixelhue Q8
- RGBlink mini / Feelworld LivePro L1 (experimental)
- Riedel SimplyLive
- Roland Smart Tally
- Roland VR-50HD-MKII
- Ross Carbonite/Carbonite Black/Carbonite Black Solo/Carbonite Ultra/Graphite
- Ross Vision (through GV Contribution Tally Protocol)
- Sony XVS / MLS-X1 Serial Tally (experimental)
- StudioCoast VMix
- TSL 3.1/5.0 UDP/TCP (Ross switchers, Streamstar, FOR-A, etc. - any device that uses the TSL UMD protocol)

Sources are added and edited on **Settings > Sources & Devices**, at the top of the page.

![The Sources & Devices tab of the settings page, listing three connected sources above the Devices table](/img/ui/settings-sources-devices.png)

When you add a source and the connection to the tally source (video switcher, software, etc.) is successfully made, the source is listed in green. If there is an error, the source is listed in red, and a source you have disabled is greyed out. Look at the [logs](../troubleshooting.md) for more error information.

## Analog Way Livecore Image Processors

You will need the IP address of the device, and the port (standard port is 10600).

## Analog Way LivePremier / Aquilon

For LivePremier and Aquilon processors (the AWJ platform), running firmware 6.1.60 or later. You will need the IP address of the device and the port used by its Web RCS, which is usually 80. Source addresses are the input number.

Program and preview tally are read directly from each input's on-air state, which the device already unions across every screen and aux, so any input routed to program or preview on any output will tally. Note that this reflects routing rather than on-screen visibility: an input assigned to a layer that is currently hidden (for example at zero opacity) still reports as on program or preview, matching what the device's own Web RCS shows.

The device only pushes tally changes, not a snapshot on connect, so an input that is already on program or preview when Tally Arbiter connects will tally on its next program or preview change.

## AVMATRIX PVS0403U / PVS0402U (experimental)

For AVMATRIX PVS0403U and PVS0402U switchers. AVMATRIX's SHARK models use a different protocol and are not supported.

This source is **experimental and has not been tested against a real switcher**. If you have one, please [open an issue](https://github.com/josephdadams/TallyArbiter/issues) to report whether it works, and include the model and the firmware version.

You will need the IP address of the switcher. The switcher always replies to UDP port 19522, so that port must be allowed through the firewall of the Tally Arbiter computer and not be in use by other software there. AVMATRIX's own control software and Companion's AVMATRIX module both use it, so run those on a different computer. You can add more than one of these switchers; they share the port.

Source addresses are `1` to `4` for IN1 to IN4, and `5` for the pattern generator. An input also tallies while it is used in a picture-in-picture, a POP or a key that is on air or in preview. For luma keys and the DSK that is the fill source, not the key source.

During a transition, the incoming input stays on preview until the switcher reports it on program.

## Blackmagic ATEM

You will need the IP address of the ATEM. The ATEM can only have 5 simultaneous connections, so you may need to disconnect another connection in order for Tally Arbiter to connect to the ATEM.

## Blackmagic VideoHub

You will need the IP address of the VideoHub. You can choose to have any destination be configured as a preview bus, program bus, or both. Enter multiple destination routes by separating them with commas.

## DataVideo IP (DVIP)

For DataVideo switchers that speak the DVIP protocol: the SE-650, SE-700 and SE-1200MU/HS-1300 are the models this has been built against.

You will need the IP address of the switcher. Leave the **Realtime Port** at `0` and Tally Arbiter negotiates it for you: it connects to the switcher's control port, asks which port the realtime tally stream is on, and connects to that. Set the port explicitly only if you already know it and the negotiation is failing.

Source addresses are the input number. Alongside Preview and Program, this source reports the **Key 1**, **Key 2**, **DSK 1** and **DSK 2** busses, so an input used only as a key or downstream key can still drive a tally light.

## Grass Valley Contribution Tally

It's an older protocol sir, but it checks out. Any Grass Valley switcher that uses this protocol. Choose whether the data is arriving via TCP or UDP, and the port you are sending data on.

Outputs 1 to 8 light the Aux 1 to Aux 8 busses. Outputs 9 and up all light the first aux bus in your bus options, which is Aux 1 by default.

## Grass Valley K-Frame Ethernet Tally (experimental)

For Grass Valley K-Frame switchers, using the GV Ethernet Tally Protocol (ETP). Tally Arbiter connects to the frame, so the frame must be set up to send Ethernet tally to the IP address of the Tally Arbiter server.

This source is **experimental**. It worked against a K-Frame emulator, but tally was sometimes missing on a real frame when keys were in use. That has since been worked on but not confirmed on a real frame, so check every camera and key before relying on it, and please [open an issue](https://github.com/josephdadams/TallyArbiter/issues) to report how it goes.

You will need the IP address of the frame and its Ethernet tally port, which is 2012 unless it has been changed. Then choose the **Suite**, the **ME to Monitor**, and the output busses to treat as **Program** and **Preview**. To follow more than one ME, add a source for each.

Source addresses are the frame's engineering source numbers. A source is matched to its engineering source by name, so a source whose logical name differs from its engineering name will not tally.

## Incoming Webhook

For anything that can send an HTTP request but speaks none of the protocols above — a playout system, a scripted automation, a control-room panel, an in-house tool.

Configure a **Port** for Tally Arbiter to listen on and a **Webhook path** such as `/webhook`. Tally Arbiter then accepts `POST` requests at that path with a JSON body mapping each source address to the list of busses it is currently on:

```json
{
	"1": ["program"],
	"2": ["preview"],
	"3": []
}
```

Each key is a source address, which you then assign to a Device exactly as you would for any other source type. Addresses are learned as they arrive, so an address you post for the first time appears in the address list without being configured in advance. An empty array clears that address off every bus.

`preview`, `program` and `aux` are resolved to the matching bus from **Settings > Config**; to target a specific aux bus, send its bus id from that page instead.

The body replaces the state for the addresses it mentions, and says nothing about addresses it leaves out — so send the full picture if you want an address cleared, rather than relying on it ageing out. The endpoint replies `200 OK` on success, `400` if the body is not valid JSON, `413` if the body is larger than 1 MB, and `404` for any other method or path.

There is no authentication on this endpoint, so keep the port on a trusted network.

## Newtek Tricaster

You will need the IP address of the Tricaster.

## OBS Studio

For OBS Studio v27 (or older) the `obs-websockets` plugin must be installed and configured in order for Tally Arbiter to connect. You can get the plugin here: https://github.com/Palakis/obs-websocket/releases.

For OBS Studio v28 and later is `obs-websockets` included with OBS Studio. Note that the included `obs-websockets` in OBS Studio uses port 4455. This will cause a port conflict with TallyArbiter. In OBS Studion can an alternative port be configured in Tools -> WebSocket Server Settings. An alternative is to re-configure Tally Aribiter with another port by editing the [config file](../../usage/control-interface.md).

You will need to supply the IP address, port, and password configured in the OBS Websockets plugin.

## Open Sound Control (OSC)

Incoming OSC data can be used to trigger device tally states. Configure the port as desired.

OSC paths must be one of the following:

- `/tally/preview_on`: Puts the device in Preview mode.
- `/tally/preview_off`: Turns off Preview mode for the device.
- `/tally/program_on`: Puts the device in Program mode.
- `/tally/program_off`: Turns off Program mode for the device.
- `/tally/previewprogram_on`: Puts the device in both Preview and Program mode.
- `/tally/previewprogram_off`: Turns off both Preview and Program Program mode for the device.

The device source address should be sent as an integer or a string. Send one argument of any type (integer, float, or string). If you send multiple arguments, they will be ignored.

Community project: [GPI-to-OSC](https://github.com/simply-Gamic/GPI-to-OSC) converts GPI tally outputs from older/incompatible video switchers into OSC messages using a Raspberry Pi (or ESP32), allowing them to be used as a Tally Arbiter source wirelessly.

## Osee GoStream (experimental)

For Osee GoStream Deck, Duet and Duet 8 switchers.

This source is **experimental and has not been tested against a real switcher**. If you have one, please [open an issue](https://github.com/josephdadams/TallyArbiter/issues) to report whether it works, and include the model, the firmware version and which **Connection** you used.

You will need the IP address of the switcher. Then choose the **Connection**:

- **TCP** uses the switcher's control protocol, on port 19010. Try this first, because other open source projects already use it with GoStream switchers.
- **UDP** uses the tally protocol that [Osee publishes](https://osee-tech.com/pages/gostream-firmware) for tally light makers, on port 19018. Tally Arbiter also uses UDP ports 19018 and 19019 on its own computer to hear back from the switcher, so both must be allowed through the firewall and not be in use by other software. You can add more than one GoStream switcher; they share these ports.

Leave the **Switcher Port** blank to use the usual port for the connection you chose.

Source addresses are the switcher's source numbers. IN1 to IN4 are `1` to `4`, and IN5 to IN8 (or AUX1 to AUX4) are `4001` to `4004`. If the switcher reports a source that Tally Arbiter does not know, it is added to the list as `Source` and its number.

## Panasonic AV-HS410

You will need the IP address of the switcher. Multicast must also be enabled on the switcher and your network in order to receive the tally data, therefore Tally Arbiter and the Panasonic device must reside on the same subnet.

## Pixelhue Q8

You will need the IP address of the processor and its API port, which is 8088. No password is required.

Source addresses are the connector's position, written as the device writes it: `In 1-11` is card 1, port 11. Inputs are offered by name and position together, so a connector named `Cam 1` on that port is listed as `Cam 1 (In 1-11)`, while one left with its default name appears simply as `In 1-11`. Cards and ports are numbered from 1 as they are on the device, where each input card carries twelve ports — 1 to 4 HDMI, 5 to 8 DisplayPort, 9 to 12 12G-SDI — of which eight may be in use at once.

Addressing by position rather than by name means renaming a connector on the device does not break an existing device source; the tally follows whatever is plugged into that port.

The Q8 has no tally or UMD protocol, so tally is derived from its layer model. An input is on program when an enabled layer carries it on the program scene of a screen being followed, and on preview when the same is true of the preview scene. Because a screen can show several layers at once, more than one input can be on program simultaneously, which is normal for a multi-box or picture-in-picture layout.

Leave **Screens** blank to follow every screen, or list the screens that should drive tally by name or number, separated by commas, for example `Portrait HL, Portrait HR`. The multiviewer is never followed, whether or not it is listed, because every input is present on it permanently and following it would put the entire rack on program.

During a fade, both the outgoing and the incoming inputs are reported on program for as long as the transition lasts. An input fading in is on screen from the moment the fade begins, so its tally lights then rather than when the fade finishes, and an input fading out keeps its tally until the fade is complete. A cut has no such window and takes effect immediately.

Tally reflects whether a layer is enabled rather than whether it is ultimately visible, so an input on an enabled layer that happens to sit behind another layer still reports as on program.

## RGBlink mini / Feelworld LivePro L1 (experimental)

For RGBlink mini switchers and the Feelworld LivePro L1, which uses the same protocol. Other RGBlink mini and Feelworld L models may work too.

This source is **experimental and has not been tested against a real switcher**. If you have one, please [open an issue](https://github.com/josephdadams/TallyArbiter/issues) to report whether it works, and include the model and the firmware version.

You will need the IP address of the switcher, which must be connected to the network rather than by USB. Leave the **Port** blank unless it has been changed from 1000.

Source addresses are `1` to `4`, the input numbers. Only the main program and preview inputs are reported, so the second input of a picture-in-picture does not tally.

## Riedel SimplyLive

You need to configure TSL in the SimplyLive backend to send the data to Tally Arbiter at the port you specify.
Uses an TSL v5 UDP connection internally.

## Roland Smart Tally

You will need the IP address of the Roland switcher.

## Roland VR-50HD-MKII

You will need the IP address of the Roland switcher.

## Ross Carbonite Models

You will need the IP address of the Ross Carbonite switcher. Your Carbonite must be configured to send the data to Tally Arbiter at the port you specify. All Ross products use the TSL 3.1/5.0 protocols, however this specific source type allows you to process tally information by specific supported busses (ME1, MME1, Auxes, etc.) regardless of the "OnAir" setting that is configured on the Carbonite itself.

## Ross Vision (through Contrib Tally)

Some of Ross's older Vision models use the Contribution Tally protocol instead of TSL.

The **PGM** and **Clean** outputs light the Program bus and **PVW** lights Preview. Aux 1:1 to 1:8 light the Aux 1 to Aux 8 busses. All other auxes light the first aux bus in your bus options, which is Aux 1 by default.

## Sony XVS / MLS-X1 Serial Tally (experimental)

For Sony XVS-9000/8000/7000/6000, XVS-G1 and MLS-X1 switchers. Despite its name, the Serial Tally protocol runs over the network, so no serial cable is involved.

This source is **experimental and has not been tested against a real switcher**. If you have one, please [open an issue](https://github.com/josephdadams/TallyArbiter/issues) to report whether it works.

The switcher most likely needs Sony's Serial Tally license for this to work. We have not been able to confirm this for every model, so check with Sony or your dealer if you are not sure whether yours has it.

You will need the IP address of the switcher and its serial tally port, which is 10010 unless it has been changed. You will also need to choose:

- **Model**, which determines the list of sources offered.
- **Tally Data Size**, which must match the setting of the same name in the switcher's Serial Tally menu. 128-bit covers sources 1 to 128, and 256-bit covers sources 1 to 256.
- **Tally Group**, which of the switcher's eight tally groups to follow. To follow more than one, add a source for each.

Red tally is reported as program and green tally as preview. Yellow tally is ignored.

Source addresses are the switcher's source numbers. Names set on the switcher are read when Tally Arbiter connects, and shown together with the default name, for example `Cam 1 (Primary 1)`.

## StudioCoast VMix

You will need the IP address of the computer running VMix.

## TSL 3.1 UDP/TCP

Your switcher or service that uses this protocol must be configured to send the data to Tally Arbiter at the port you specify.
