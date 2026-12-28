# ESP-32 NeoPixel Listener

Tally Arbiter ESP-32 NeoPixel Listener is an accessory program that allows you to connect to a Tally Arbiter server and control a NeoPixel device from M5Stack based on the incoming tally information.
To learn more about the Tally Arbiter project, [click here](http://github.com/josephdadams/tallyarbiter).

It is not sold, authorized, or associated with any other company or product.

To [report a bug](https://github.com/josephdadams/TallyArbiter/issues/new?assignees=JTF4&labels=bug&template=bug.yaml&title=%5BBug%5D%3A+) or open a [feature request](https://github.com/josephdadams/TallyArbiter/issues/new?assignees=JTF4&labels=feature&template=feature.yaml&title=%5BFeature+Request%5D%3A+), please go to our [issues](https://github.com/josephdadams/TallyArbiter/issues/new/choose) page.
If you would like to see more of @josephdadams's projects or send a word of encouragement his way, please visit [techministry.blog](https://techministry.blog/).

You can buy an NeoPixel here:
https://shop.m5stack.com/collections/stick-series/products/m5stickc-neofalsh-hat

# Installation

## 1. Using a pre-builded version

1. Open Espressif's web flasher, [esptool-js](https://espressif.github.io/esptool-js/), in Chrome or Edge. There is nothing to install.
2. Go to https://github.com/josephdadams/TallyArbiter/actions/workflows/build-listener-clients.yaml and click on the first element in the list.
   From here, scroll down to the _"Artifacts"_ section and click on _"TallyArbiter-Listener-ESP32-NeoPixel"_.
   Un-zip the downloaded archive.
3. Plug your board into the computer.
4. In the web flasher, under _"Program"_, click _"Connect"_ and choose your board's **serial port**.
5. Set _"Flash Address"_ to `0x0`, and choose the file that ends in **.ino.merged.bin**.
   The address matters: this file holds the whole flash image, and the board will not start if it is written anywhere else.
6. Click _"Program"_ and wait for it to finish, then unplug the board and plug it back in.

**Updating a board that is already set up?** The merged file also erases the saved WiFi and server settings. To keep them, flash the file that ends in **.ino.bin** (not _.ino.merged.bin_) at address `0x10000` instead.

Done! Now your board is running the latest listener client firmware version. Go to the _"Setup your device"_ sections to connect the board to the Tally Arbiter server.

## 2. Using the Arduino IDE

1. Go to https://docs.m5stack.com/en/arduino/arduino_ide and follow the instructions for the Boards Manager to install the **ESP32** board package.
   Under Tools > Board, select an actual **ESP32** board (e.g. "ESP32 Dev Module"). Do **not** select an ESP8266/NodeMCU board — this project depends on `Preferences.h` and `ESPmDNS.h`, which are only bundled with the ESP32 Arduino core.
2. Open esp32-neopixel-listener.ino in Arduino IDE
3. In Library Manager install FastLED, SocketIoClient, Arduino_JSON, WebSockets version 2.3.4, WifiManager (by tzapu) and MultiButton
4. Plug your board into the computer.
5. In the IDE go to Sketch -> Upload.
   Make sure you have selected the **right serial port** and the **right board type**.

Done! Now your board is running the latest listener client firmware version. Go to the _"Setup your device"_ sections to connect the board to the Tally Arbiter server.

# Setup your device

1. Plug the device in a power source
2. Wait for the boot animation to finish, if there is no saved AP it will startup an Access Point where you can configure one.
3. Connect to the 'neoPixel-xxxxxxxx' Access Point via phone and go to 192.168.4.1 (or wait a bit, a captive portal page should open).
4. Set your Tally Arbiter server ip by going to _"Setup"_ page.
5. Go back, then go to the "Configure WiFi" page and set your WiFi credentials. The board should reboot.
6. If the connection is successful a WiFi animation and a green tick mark will show. If not a red cross will be shown and you can reboot the device to try again.

The listener identifies itself to the server by its MAC address, so it keeps its ID in Tally Arbiter (used by Companion buttons, for example) when it is power cycled. The flash when it is reassigned to another device can be turned off in the server's **Settings > Listeners**. See [Listener Clients](https://github.com/josephdadams/TallyArbiter/blob/HEAD/docs/docs/usage/sections/listener-clients.md#listener-ids) for both.

## Soldering (Optional)

The NeoPixel-LEDs need to be soldered (or connected via cables) to the ESP32-board for them to light up. GND must connect to GND on the ESP32 board, +5V to +5V or VCC and DIN to the LED_PIN defined in the code (5 by default).

# Troubleshooting

### macOS build error

If you receive an error similar to `ImportError: No module named serial` reference: https://community.m5stack.com/post/11106

# Videos

- What this does when used with TallyArbiter - https://youtu.be/hNhU22OkXek
- RAW Step-By-Step Install on a fresh windows installation (warning: this video is outdated) - https://youtu.be/soj1Cxv3mLY
- Video Walkthrough (warning: this video is outdated) - https://youtu.be/WMrRKD63Jrw

# Improvements and Suggestions

We are welcome to improvements and suggestions.
Feel free to contact us on Github Discussions or open a PR.
