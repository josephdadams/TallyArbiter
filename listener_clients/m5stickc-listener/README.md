# Tally Arbiter M5 Stick-C Listener

Tally Arbiter M5 Stick-C Listener is an accessory program that allows you to connect to a Tally Arbiter server and control an M5Stick-C ESP32 device from M5Stack based on the incoming tally information.
To learn more about the Tally Arbiter project, [click here](http://github.com/josephdadams/tallyarbiter).

It is not sold, authorized, or associated with any other company or product.

To [report a bug](https://github.com/josephdadams/TallyArbiter/issues/new?assignees=JTF4&labels=bug&template=bug.yaml&title=%5BBug%5D%3A+) or open a [feature request](https://github.com/josephdadams/TallyArbiter/issues/new?assignees=JTF4&labels=feature&template=feature.yaml&title=%5BFeature+Request%5D%3A+), please go to our [issues](https://github.com/josephdadams/TallyArbiter/issues/new/choose) page.
If you would like to see more of @josephdadams's projects or send a word of encouragement his way, please visit [techministry.blog](https://techministry.blog/).

You can buy an M5 Stick-C here:
https://shop.m5stack.com/collections/stick-series/products/m5stickc-plus-esp32-pico-mini-iot-development-kit
OR
https://www.adafruit.com/product/4290 (Shipped from USA)

# Installation

## 1. Using a pre-built version

1. Open Espressif's web flasher, [esptool-js](https://espressif.github.io/esptool-js/), in Chrome or Edge. There is nothing to install.
2. Go to https://github.com/josephdadams/TallyArbiter/actions/workflows/build-listener-clients.yaml and click on the first element in the list.
   From here, scroll down to the _"Artifacts"_ section and click on the artifact for your board: _"TallyArbiter-Listener-M5StickC"_, _"TallyArbiter-Listener-M5StickC-Plus"_ or _"TallyArbiter-Listener-M5StickC-Plus2"_.
   Un-zip the downloaded archive.
3. Plug your board into the computer.
4. In the web flasher, under _"Program"_, click _"Connect"_ and choose your board's **serial port**.
5. Set _"Flash Address"_ to `0x0`, and choose the file that ends in **.ino.merged.bin**.
   The address matters: this file holds the whole flash image, and the board will not start if it is written anywhere else.
6. Click _"Program"_ and wait for it to finish, then unplug the board and plug it back in.

**Updating a board that is already set up?** The merged file also erases the saved WiFi and server settings. To keep them, flash the file that ends in **.ino.bin** (not _.ino.merged.bin_) at address `0x10000` instead.

**NB:** The built versions on GitHub are published separately for **M5StickC**, **M5StickC-Plus** and **M5StickC-Plus2**. Each binary only works on the board it was built for, so make sure you flash the one that matches your device — a binary built for another variant drives the wrong display and leaves the screen black.

Done! Now your board is running the latest listener client firmware version. Go to the _"Setup your device"_ sections to connect the board to the Tally Arbiter server.

## 2. Using the Arduino IDE

1. Go to https://docs.m5stack.com/en/arduino/arduino_ide and follow the instructions for installing the board package with the Boards Manager
2. Open m5stickc-listener.ino in Arduino IDE
3. In Library Manager install FastLED, SocketIoClient, Arduino_JSON, WebSockets version 2.3.4, WifiManager (by tzapu) and MultiButton
4. Plug your board into the computer.
5. In the IDE go to Sketch -> Upload.
   Make sure you have selected the **right serial port** and the **right board type**.

Done! Now your board is running the latest listener client firmware version. Go to the _"Setup your device"_ sections to connect the board to the Tally Arbiter server.

The code base is compiled for **M5StickC**, **M5StickC-Plus** or **M5StickC-Plus2** based on the configured **M5Stack Arduino** version in **Board** in Arduino IDE. Only one can be enabled at at time:

- M5Stack Arduino -> M5StickC
- M5Stack Arduino -> M5StickC-Plus
- M5Stack Arduino -> M5StickC-Plus2

It is possible to manually select what board type to build for if the wanted board type in the ino file, e.g., when not using Arduino IDE.

TALLY_EXTRA_OUTPUT can be used for extra tally info. The internal led is used for program. Preview and aux is available on external ports by default.

# Setup your device

1. Plug the device in a power source
2. Wait for the boot up to finish, if there is no saved AP it will startup an Access Point where you can configure one.
3. Connect to the 'm5StickC-XXXXXX' Access Point via phone and go to 192.168.4.1 (or wait a bit, a captive portal page should open). NB: The portal times out after 120 sec of inactivity.
4. Set your Tally Arbiter server ip by going to _"Setup"_ page.
5. Go back, then go to the "Configure WiFi" page and set your WiFi credentials. The board should reboot.
6. If the connection is successful a settings page will shown. If not, reconnect to 'm5StickC-XXXXXX' Access Point.

Button A (M5):
Single click - Switch between settings screen and device name (the device name is from Tally Arbiter server).
Long press 5 seconds - reset WiFi credentials.

Button B:
Single click - Increase screen brightness

NB: The captive portal page is accessible on the device when the settings screen is shown.

The listener identifies itself to the server by its MAC address, so it keeps its ID in Tally Arbiter (used by Companion buttons, for example) when it is power cycled. The flash when it is reassigned to another device can be turned off in the server's **Settings > Listeners**. See [Listener Clients](https://github.com/josephdadams/TallyArbiter/blob/HEAD/docs/docs/usage/sections/listener-clients.md#listener-ids) for both.

# Troubleshooting

### macOS build error

If you receive an error similar to `ImportError: No module named serial` reference: https://community.m5stack.com/post/11106

# Videos

- What this does when used with TallyArbiter - https://youtu.be/hNhU22OkXek
- Video Walkthrough (warning: this video is outdated) - https://youtu.be/WMrRKD63Jrw

# Improvements and Suggestions

We are welcome to improvements and suggestions.
Feel free to contact us on Github Discussions or open a PR.
