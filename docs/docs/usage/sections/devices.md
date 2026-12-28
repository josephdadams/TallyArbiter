---
sidebar_position: 2
---

# Devices

Devices represent your inputs (like cameras) that you want to track with tally data. Devices can be assigned different addresses or inputs by each source. In Tally Arbiter, you can create as many devices as you would like and give each one a helpful name and description.

Devices live under the Sources table on **Settings > Sources & Devices**.

![The Devices table on the settings page, showing five devices with their bus columns, TSL addresses, descriptions and per-device buttons](/img/ui/settings-sources-devices.png)

The columns on the left are one per bus, and they light up live as tally arrives, so this table doubles as a way to see what the arbitration is actually deciding. The number before each name is the Device's TSL address. The buttons on each row are where you assign sources (**Edit Sources**) and actions (**Edit Actions**) — the count in each button tells you how many are already configured, which is the quickest way to spot a Device that was created but never wired up.

**Duplicate** copies a Device along with its sources and actions, which saves a lot of clicking when you are adding the fourth identical camera.

## Device Sources

In order to assciate tally data with a device, you must assign the source addresses to each device. These addresses can vary from source to source, so they must be manually assigned. It is typically the physical input number on the device.

For example, a Camera can be connected to a `Blackmagic ATEM` on `Input 1`, but connected to an `OBS Studio` on `Scene 2`. Tally Arbiter will track the tally data from each source and arbitrate whether the device is ultimately in preview or program (or both) by aggregating all of the source data together.

To assign a Source to a Device, click "Device Sources" next to a Device in the list. Choose the enabled Source from the drop down list, type in the address, and click Add.

### Linking Device Sources

Device Sources can be "linked" on either the Preview Bus, the Program Bus, or both. If linked, this means that a Device is not considered to be active in that Bus unless Tally Arbiter has determined that the Device is active in that Bus **across all Sources** assigned to that Device.

### A Note About Addresses

The source address is typically the actual input number on the switcher. So, if your camera on your ATEM comes in on Input 5, just enter `5`. However, if you're using a source like OBS Studio, your address might be a string, like `Scene 2` or `Image 1`. Some Source Types also support selecting the Device Address via a list.

## Camera Tally

Some cameras have a tally lamp built in that can be driven over the network. If yours does, you can have Tally Arbiter talk to it directly, without a listener client or a Device Action.

Two fields on a Device control this:

- **Camera IP** — the network address of the camera itself.
- **Camera Model** — which protocol Tally Arbiter should speak to it.

Both must be filled in before anything is sent. Whenever the Device changes state, Tally Arbiter works out whether it is in Program or Preview and sends the matching command to the camera.

The following camera models are implemented:

### Canon PTZ Camera (XC Protocol)

Canon PTZ cameras that expose the XC control CGI. Program and Preview each light the corresponding tally mode on the camera.

### Sony VISCA over IP (experimental)

:::warning
Both Sony VISCA entries are **experimental and have not been tested against real hardware**. The commands are transcribed from Sony's published VISCA command lists. If you have a Sony camera to try them on, please report what you see — the outgoing packets are logged as hex at the `info-quiet` log level so you can confirm exactly what went on the wire.
:::

Commands are sent as VISCA over IP on UDP port 52381, which is fixed and not currently configurable. Two variants are available:

- **Single Tally Lamp** — for BRC and SRG series bodies that have one tally lamp. Program _or_ Preview lights it.
- **Red/Green Tally Lamps** — for newer bodies with two lamps, such as the ILME-FR7. Program lights the red lamp and Preview lights the green lamp. Note that the green lamp command is documented for the FR7 series; it is not listed in the SRG-A40/A12 command list and may do nothing on those cameras.

Most Sony cameras require tally control to be handed over to an external controller before VISCA tally commands have any effect. On the ILME-FR7 this is **[Technical] > [Tally] > [Tally Control] > [External]** in the camera or web menu; other models have an equivalent "external tally" setting.

Sony cameras also extinguish the lamp automatically if they do not receive another "on" command within 15 seconds, so Tally Arbiter re-sends the current state every few seconds for as long as a lamp is lit.

## Device Actions

Once a device is assigned to a source(s), if a matching condition is met, an action can be performed. You can specify whether the action should be run when the device is entering a bus or leaving a bus, which is helpful for bus-specific actions like operating a relay. Multiple actions are supported per device and per bus (preview and program).

The following Device Actions are implemented:

- TSL 3.1 UDP/TCP
- TSL 5.0 UDP/TCP
- Outgoing Webhook
- Generic TCP/UDP
- Local Console Output/Logging (useful for testing)
- Open Sound Control (OSC) (multiple arguments supported)
- Ember+ support for setting virtual GPI (boolean or int64 as boolean)
- RossTalk

Device Actions can only be run once when the device state enters or exits that bus. This is to prevent actions from being run continuously if tally data is received in chunks. To run an action again, a device must change state on that specific bus (Preview or Program) before it can be run again.

TSL 3.1 UDP/TCP supports Tally 1, 2, 3 and 4. The protocol specification does not specify what the tallies are used for, it is device/implementation specific. Some use Tally 1 for program some use it for preview. Connect the specfic bus to wanted tally.

The Generic UDP action can send either text or raw bytes, selected with the "Payload Encoding" field. `Text` is the default and sends the UDP String as characters, optionally followed by the chosen End Character. `Hex bytes` reads the UDP String as a list of hex byte pairs, which is what you need for binary protocols such as VISCA over IP. For example, `81 01 7E 01 0A 00 02 FF` turns on tally lamp 1 on a Sony camera. Spaces, commas, colons, dashes and an optional `0x` prefix are all accepted (`0x81,0x01` and `8101` work too), and the End Character is ignored because a binary packet already carries its own terminator. If the value is not a valid sequence of hex byte pairs, nothing is sent and an error is logged.

Ember+ device IP, port and Ember tree path must be specified in the action. Device path may be retrieved using Ember+ Viewer (freely available under BSL-1.0 license). More information on Ember+ may be found at github.com/Lawo/ember-plus. Ember+ vGPIO tally tested on Lawo MCX 6.4 and 10.8.
