#include <M5Unified.h>
#include <FastLED.h>
#include <WiFi.h>
#include <WebSocketsClient.h>
#include <SocketIOclient.h>
#include <Arduino_JSON.h>
#include <stdint.h>
#include <Arduino.h>
#include <WiFiManager.h>
#include <ArduinoOTA.h>
#include <ESPmDNS.h>
#include <Preferences.h>
#define DATA_PIN_LED 27 // NeoPixelArray
#define NUM_LEDS 25

CRGB leds[NUM_LEDS];

// Set to true if you want to compile with the ability to show camera number during pvw and pgm
#define SHOW_CAMERA_NUMBER_DURING_PVW_AND_PGM false

// Enables the GPIO pinout
#define TALLY_EXTRA_OUTPUT true

//M5 variables
Preferences preferences;

/* USER CONFIG VARIABLES
    Change the following variables before compiling and sending the code to your device.
*/

//Tally Arbiter Server
char tallyarbiter_host[40] = "TALLYARBITERSERVERIPADDRESS";
char tallyarbiter_port[6] = "4455";

//Set staticIP to 1 if you want the client to use a static IP address. Default is DHCP.
//Note that addresses entered here will need to be confirmed when WiFi Manager runs on client.
//
//local static IP config:
#define staticIP 0
#if staticIP == 1
IPAddress stationIP = IPAddress(192, 168, 1, 195);
IPAddress stationGW = IPAddress(192, 168, 1, 1);
IPAddress stationMask = IPAddress(255, 255, 255, 0);
#endif

//Local Default Camera Number. Used for local display only - does not impact function. Zero results in a single dot displayed.
int camNumber = 0;

// Name of the device - the 3 last bytes of the mac address will be appended to create a unique identifier for the server.
String listenerDeviceName = "m5Atom-";

//M5atom Access Point Password
//minimum of 8 characters
//leave empty for open Access Point
const char* AP_password = "";

// Global array to hold rotated numbers
int rotatedNumber[25];

// Variables to track rotation and only update when changed
int prevRotatedNumber[25];
bool hasPrevRotated = false;


/* END OF USER VARIABLES
 *
 */

//Tally Arbiter variables
SocketIOclient socket;
WiFiManager wifiManager; // global WiFiManager instance

JSONVar BusOptions;
JSONVar Devices;
JSONVar DeviceStates;
String DeviceId = "unassigned";
String DeviceName = "unassigned";
// String ListenerType = "m5";
const unsigned long reconnectInterval = 5000;
unsigned long currentReconnectTime = 0;
bool isReconnecting = false;

// General Variables
bool networkConnected = false;

// Set by the server. Stays true with a server that does not have the setting.
bool reassignAnimationEnabled = true;

#if TALLY_EXTRA_OUTPUT
const int led_program = 33; // Led for program on pin G33 - if TALLY_EXTRA_OUTPUT set to true at top of file
const int led_preview = 23; // Led for preview on pin G23 - if TALLY_EXTRA_OUTPUT set to true at top of file
const int led_aux = 19;     // Led for aux on pin G19 - if TALLY_EXTRA_OUTPUT set to true at top of file
#endif

String prevType = ""; // reduce display flicker by storing previous state
String actualType = "";
String actualColor = "";
int actualPriority = 0;
long colorNumber = 0;

// default color values
// NOTE: these words are in GRB byte order (0xGGRRBB), not RGB, because the
// original Atom Matrix LED driver expected GRB (see the conversion in evaluateMode()).
// grbToCRGB() unpacks these GRB words into FastLED's CRGB struct automatically.
int RGB_COLOR_WHITE = 0xffffff;
int RGB_COLOR_DIMWHITE = 0x555555;
int RGB_COLOR_WARMWHITE = 0xFFEBC8;
int RGB_COLOR_DIMWARMWHITE = 0x877D5F;
int RGB_COLOR_BLACK = 0x000000;
int RGB_COLOR_RED = 0x00ff00;
int RGB_COLOR_ORANGE = 0xa5ff00;
int RGB_COLOR_YELLOW = 0xffff00;
int RGB_COLOR_DIMYELLOW = 0x555500;
int RGB_COLOR_GREEN = 0x880000; // toning this down as the green is way brighter than the other colours
int RGB_COLOR_BLUE = 0x0000ff;
int RGB_COLOR_PURPLE = 0x008080;

int numbercolor = RGB_COLOR_WARMWHITE;

int flashcolor[] = {RGB_COLOR_WHITE, RGB_COLOR_WHITE};
int offcolor[] = {RGB_COLOR_BLACK, numbercolor};
int badcolor[] = {RGB_COLOR_BLACK, RGB_COLOR_RED};
int readycolor[] = {RGB_COLOR_BLACK, RGB_COLOR_GREEN};
int alloffcolor[] = {RGB_COLOR_BLACK, RGB_COLOR_BLACK};
int wificolor[] = {RGB_COLOR_BLACK, RGB_COLOR_BLUE};
int infocolor[] = {RGB_COLOR_BLACK, RGB_COLOR_ORANGE};

//this is the array that stores the number layout
int number[17][25] = {
  { 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0,
    0, 0, 0, 0, 1,
    0, 0, 0, 0, 0,
    0, 0, 0, 0, 0
  },
  { 0, 0, 0, 0, 0,
    0, 0, 0, 0, 1,
    1, 1, 1, 1, 1,
    0, 1, 0, 0, 1,
    0, 0, 0, 0, 0
  },
  { 0, 0, 0, 0, 0,
    1, 1, 1, 0, 1,
    1, 0, 1, 0, 1,
    1, 0, 1, 1, 1,
    0, 0, 0, 0, 0
  },
  { 0, 0, 0, 0, 0,
    1, 1, 1, 1, 1,
    1, 0, 1, 0, 1,
    1, 0, 1, 0, 1,
    0, 0, 0, 0, 0
  },
  { 0, 0, 0, 0, 0,
    1, 1, 1, 1, 1,
    0, 0, 1, 0, 0,
    1, 1, 1, 0, 0,
    0, 0, 0, 0, 0
  },
  { 0, 0, 0, 0, 0,
    1, 0, 1, 1, 1,
    1, 0, 1, 0, 1,
    1, 1, 1, 0, 1,
    0, 0, 0, 0, 0
  },
  { 0, 0, 0, 0, 0,
    1, 0, 1, 1, 1,
    1, 0, 1, 0, 1,
    1, 1, 1, 1, 1,
    0, 0, 0, 0, 0
  },
  { 0, 0, 0, 0, 0,
    1, 1, 0, 0, 0,
    1, 0, 1, 0, 0,
    1, 0, 0, 1, 1,
    0, 0, 0, 0, 0
  },
  { 0, 0, 0, 0, 0,
    1, 1, 1, 1, 1,
    1, 0, 1, 0, 1,
    1, 1, 1, 1, 1,
    0, 0, 0, 0, 0
  },
  { 0, 0, 0, 0, 0,
    1, 1, 1, 1, 1,
    1, 0, 1, 0, 1,
    1, 1, 1, 0, 1,
    0, 0, 0, 0, 0
  },
  { 1, 1, 1, 1, 1,
    1, 0, 0, 0, 1,
    1, 1, 1, 1, 1,
    0, 0, 0, 0, 0,
    1, 1, 1, 1, 1
  },
  { 0, 0, 0, 0, 0,
    1, 1, 1, 1, 1,
    0, 0, 0, 0, 0,
    1, 1, 1, 1, 1,
    0, 0, 0, 0, 0
  },
  { 1, 1, 1, 0, 1,
    1, 0, 1, 0, 1,
    1, 0, 1, 1, 1,
    0, 0, 0, 0, 0,
    1, 1, 1, 1, 1
  },
  { 1, 1, 1, 1, 1,
    1, 0, 1, 0, 1,
    1, 0, 1, 0, 1,
    0, 0, 0, 0, 0,
    1, 1, 1, 1, 1
  },
  { 1, 1, 1, 1, 1,
    0, 0, 1, 0, 0,
    1, 1, 1, 0, 0,
    0, 0, 0, 0, 0,
    1, 1, 1, 1, 1
  },
  { 1, 0, 1, 1, 1,
    1, 0, 1, 0, 1,
    1, 1, 1, 0, 1,
    0, 0, 0, 0, 0,
    1, 1, 1, 1, 1
  },
  { 1, 0, 1, 1, 1,
    1, 0, 1, 0, 1,
    1, 1, 1, 1, 1,
    0, 0, 0, 0, 0,
    1, 1, 1, 1, 1
  },
};

// this array stores all the icons for the display
int icons[13][25] = {
  { 1, 1, 1, 1, 1,
    1, 1, 1, 1, 1,
    1, 1, 1, 1, 1,
    1, 1, 1, 1, 1,
    1, 1, 1, 1, 1
  }, // full blank
  { 0, 0, 1, 1, 1,
    0, 1, 0, 0, 0,
    1, 0, 0, 1, 1,
    1, 0, 1, 0, 0,
    1, 0, 1, 0, 1
  }, // wifi 3 rings
  { 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0,
    0, 0, 0, 1, 1,
    0, 0, 1, 0, 0,
    0, 0, 1, 0, 1
  }, // wifi 2 rings
  { 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0,
    0, 0, 0, 0, 0,
    0, 0, 0, 0, 0,
    0, 0, 0, 0, 1
  }, // wifi 1 ring
  { 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0,
    0, 0, 1, 0, 0,
    0, 0, 0, 0, 0,
    0, 0, 0, 0, 0
  }, // reassign 1
  { 0, 0, 0, 0, 0,
    0, 1, 1, 1, 0,
    0, 1, 0, 1, 0,
    0, 1, 1, 1, 0,
    0, 0, 0, 0, 0
  }, // reassign 2
  { 1, 1, 1, 1, 1,
    1, 0, 0, 0, 1,
    1, 0, 0, 0, 1,
    1, 0, 0, 0, 1,
    1, 1, 1, 1, 1
  }, // reassign 3
  { 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0,
    0, 0, 1, 0, 0,
    0, 0, 0, 0, 0,
    0, 0, 0, 0, 0
  }, // setup 1
  { 0, 0, 0, 0, 0,
    0, 0, 1, 0, 0,
    0, 1, 0, 1, 0,
    0, 0, 1, 0, 0,
    0, 0, 0, 0, 0
  }, // setup 2
  { 0, 0, 1, 0, 0,
    0, 0, 0, 0, 0,
    1, 0, 0, 0, 1,
    0, 0, 0, 0, 0,
    0, 0, 1, 0, 0
  }, // setup 3
  { 1, 0, 0, 0, 1,
    0, 1, 0, 1, 0,
    0, 0, 1, 0, 0,
    0, 1, 0, 1, 0,
    1, 0, 0, 0, 1
  }, // error
  { 0, 1, 0, 0, 0,
    0, 0, 1, 0, 0,
    0, 0, 0, 1, 0,
    0, 0, 0, 0, 1,
    0, 0, 0, 1, 0
  }, // good
  { 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0,
    0, 0, 0, 0, 0,
    0, 0, 0, 0, 0,
    0, 0, 0, 0, 0
  }, // no icon
};

// Forward declarations
void updateDisplayBasedOnOrientation(float accX, float accY, float accZ);
void socket_event(socketIOmessageType_t type, uint8_t * payload, size_t length);
void socket_Connected(const char * payload, size_t length);
void socket_BusOptions(String payload);
void socket_DeviceId(String payload);
void socket_Devices(String payload);
void socket_DeviceStates(String payload);
void socket_Flash();
void socket_Reassign(String payload);
void processTallyData();
void saveParamCallback();

// Logger - logs to serial number
void logger(String strLog, String strType) {
  if (strType == "info") {
    Serial.println(strLog);
  }
  else {
    Serial.println(strLog);
  }
}
// Set Device name
void setDeviceName() {
  for (int i = 0; i < Devices.length(); i++) {
    if (JSON.stringify(Devices[i]["id"]) == "\"" + DeviceId + "\"") {
      String strDevice = JSON.stringify(Devices[i]["name"]);
      DeviceName = strDevice.substring(1, strDevice.length() - 1);
      break;
    }
  }
  preferences.begin("tally-arbiter", false);
  preferences.putString("devicename", DeviceName);
  // preferences.putString("deviceid", DeviceId); // Handled in socket_Reassign()
  preferences.end();
  logger("-------------------------------------------------", "info-quiet");
  logger("DeviceName: " + String(DeviceName), "info-quiet");
  logger("DeviceId: " + String(DeviceId), "info-quiet");
  logger("-------------------------------------------------", "info-quiet");
}

// Unpacks 0xGGRRBB color words into FastLED's CRGB struct
CRGB grbToCRGB(int grb) {
  uint8_t g = (grb >> 16) & 0xFF;
  uint8_t r = (grb >> 8) & 0xFF;
  uint8_t b = grb & 0xFF;
  return CRGB(r, g, b);
}

// Converts a "#RRGGBB" / "RRGGBB" hex string into a 0xGGRRBB word for grbToCRGB()
int hexColorToGrbInt(String hexColor) {
  hexColor.replace("\"", "");
  hexColor.replace("#", "");
  if (hexColor.length() < 6) {
    return RGB_COLOR_BLACK;
  }
  int r = strtol(hexColor.substring(0, 2).c_str(), NULL, 16);
  int g = strtol(hexColor.substring(2, 4).c_str(), NULL, 16);
  int b = strtol(hexColor.substring(4, 6).c_str(), NULL, 16);
  return (g << 16) | (r << 8) | b;
}

//---------------------------------------------------------------
//HERE IS THE MAIN LED DRAWING ROUTINE aka drawNumber
void drawNumber(int arr[], int colors[]) {
  for (int i = 0; i < NUM_LEDS; i++) {
    leds[i] = grbToCRGB(colors[arr[i]]);
  }
  FastLED.show();
}

void drawMultiple(int arr[], int colors[], int param_times, int delays) {
  for (int times = param_times; times > 0; times--) {
    drawNumber(arr, colors);
    delay(delays);
  }
}
//---------------------------------------------------------------

// Determine if the device is currently in preview, program, or both
void evaluateMode() {
  if (actualType != prevType) {
    actualColor.replace("#", "");
    actualColor.replace("\"", "");
    String hexstring = actualColor;
    colorNumber = (long) strtol(hexstring.c_str(), NULL, 16);
    int r = (hexstring.length() >= 6) ? strtol(hexstring.substring(0, 2).c_str(), NULL, 16) : 0;
    int g = (hexstring.length() >= 6) ? strtol(hexstring.substring(2, 4).c_str(), NULL, 16) : 0;
    int b = (hexstring.length() >= 6) ? strtol(hexstring.substring(4, 6).c_str(), NULL, 16) : 0;

    if (actualType != "") {
      int backgroundColorhex = hexColorToGrbInt(actualColor);
      int currColor[] = {backgroundColorhex, numbercolor};
      // debug
      // logger("Current color: " + String(backgroundColorhex), "info");
      //logger("Current camNumber: " + String(camNumber), "info");
#if SHOW_CAMERA_NUMBER_DURING_PVW_AND_PGM
      // If you want the camera number displayed during Pgm and Pvw, change the variable at the top of the file
      drawNumber(rotatedNumber, currColor);
#else
      drawNumber(icons[12], currColor);
#endif
    } else {
      drawNumber(rotatedNumber, offcolor);
    }

    #if TALLY_EXTRA_OUTPUT
    if (actualType == "\"program\"") {
      digitalWrite(led_program, HIGH);
      digitalWrite(led_preview, LOW);
      digitalWrite(led_aux, LOW);
    } else if (actualType == "\"preview\"") {
      digitalWrite(led_program, LOW);
      digitalWrite(led_preview, HIGH);
      digitalWrite(led_aux, LOW);
    } else if (actualType == "\"aux\"") {
      digitalWrite(led_program, LOW);
      digitalWrite(led_preview, LOW);
      digitalWrite(led_aux, HIGH);
    } else {
      digitalWrite(led_program, LOW);
      digitalWrite(led_preview, LOW);
      digitalWrite(led_aux, LOW);
    }
    #endif

    logger("Device is in " + actualType + " (color " + actualColor + " priority " + String(actualPriority) + ")", "info");
    logger(" r: " + String(r) + " g: " + String(g) + " b: " + String(b), "info");

    prevType = actualType;
  }
}

void startReconnect() {
  if (!isReconnecting) {
    isReconnecting = true;
    currentReconnectTime = millis();
  }
}

void connectToServer() {
  logger("---------------------------------", "info-quiet");
  logger("Connecting to Tally Arbiter host: " + String(tallyarbiter_host), "info");
  socket.onEvent(socket_event);
  socket.begin(tallyarbiter_host, atol(tallyarbiter_port));
  logger("---------------------------------", "info-quiet");
}

// Here are all the socket listen events - messages sent from Tally Arbiter to the M5

void socket_Disconnected(const char * payload, size_t length) {
  logger("Disconnected from server, will try to re-connect: " + String(payload), "info-quiet");
  //Serial.println("disconnected, going to try to reconnect");
  startReconnect();
}

void ws_emit(String event, const char *payload = NULL) {
  if (payload) {
    String msg = "[\"" + event + "\"," + payload + "]";
    Serial.println(msg);
    socket.sendEVENT(msg);
  } else {
    String msg = "[\"" + event + "\"]";
    Serial.println(msg);
    socket.sendEVENT(msg);
  }
}

String strip_quot(String str) {
  if (str.length() > 0 && str[0] == '"') {
    str.remove(0, 1);
  }
  if (str.endsWith("\"")) {
    str.remove(str.length() - 1, 1);
  }
  return str;
}

void socket_event(socketIOmessageType_t type, uint8_t * payload, size_t length) {
  String eventMsg = "";
  String eventType = "";
  String eventContent = "";

  switch (type) {
    case sIOtype_CONNECT:
      socket_Connected((char*)payload, length);
      break;

    case sIOtype_DISCONNECT:
      socket_Disconnected((char*)payload, length);
      break;
    case sIOtype_ACK:
    case sIOtype_ERROR:
    case sIOtype_BINARY_EVENT:
    case sIOtype_BINARY_ACK:
      // Not handled
      break;

    case sIOtype_EVENT:
      eventMsg = (char*)payload;
      eventType = eventMsg.substring(2, eventMsg.indexOf("\"", 2));
      eventContent = eventMsg.substring(eventType.length() + 4);
      eventContent.remove(eventContent.length() - 1);

      logger("Got event '" + eventType + "', data: " + eventContent, "info-quiet");

      if (eventType == "bus_options") socket_BusOptions(eventContent);
      if (eventType == "deviceId") socket_DeviceId(eventContent);
      if (eventType == "devices") socket_Devices(eventContent);
      if (eventType == "device_states") socket_DeviceStates(eventContent);
      if (eventType == "flash") socket_Flash();
      if (eventType == "reassign_animation_enabled") reassignAnimationEnabled = (eventContent != "false");
      if (eventType == "reassign") socket_Reassign(eventContent);

      break;

    default:
      break;
  }
}

void socket_Reassign(String payload) {
  logger("Socket Reassign: " + String(payload), "info-quiet");
  Serial.println(payload);
  String oldDeviceId = payload.substring(0, payload.indexOf(','));
  String newDeviceId = payload.substring(oldDeviceId.length() + 1);
  newDeviceId = newDeviceId.substring(0, newDeviceId.indexOf(','));
  oldDeviceId = strip_quot(oldDeviceId);
  newDeviceId = strip_quot(newDeviceId);

  logger("Reassigning from " + oldDeviceId + " to " + newDeviceId, "info");

  // Clear stale tally state from the previous device immediately so old bus colors do not persist
  DeviceStates = JSONVar();
  actualType = "";
  actualColor = "";
  actualPriority = 0;
  prevType = "socket_Reassign"; // Force repaint on next evaluateMode()

  #if TALLY_EXTRA_OUTPUT
  digitalWrite(led_program, LOW);
  digitalWrite(led_preview, LOW);
  digitalWrite(led_aux, LOW);
  #endif

  if (reassignAnimationEnabled) {
    // Flash 2 times
    // The following section prevents service of incoming WebSocket packets.
    // If an issue shorten the delays to 80-120 ms.
    drawNumber(icons[1], alloffcolor);
    delay(200);
    drawNumber(icons[4], readycolor);
    delay(300);
    drawNumber(icons[1], alloffcolor);
    delay(200);
    drawNumber(icons[5], readycolor);
    delay(300);
    drawNumber(icons[1], alloffcolor);
    delay(200);
    drawNumber(icons[6], readycolor);
    delay(300);
    drawNumber(icons[1], alloffcolor);
    delay(200);
  }

  logger("newDeviceId: " + newDeviceId, "info-quiet");
  DeviceId = newDeviceId;
  preferences.begin("tally-arbiter", false);
  preferences.putString("deviceid", newDeviceId);
  preferences.end();
  setDeviceName();

  // Notify server of reassignment and request updated device list
  String reassignObj = "{\"oldDeviceId\": \"" + oldDeviceId + "\", \"newDeviceId\": \"" + newDeviceId + "\"}";
  char charReassignObj[1024];
  strcpy(charReassignObj, reassignObj.c_str());
  ws_emit("listener_reassign_object", charReassignObj);
  ws_emit("devices");

  // Repaint to idle/off state until the server sends device_states for newDeviceId
  evaluateMode();
}

void socket_Flash() {
  //flash the screen white 3 times
  logger("The device flashed.", "info-quiet");
  for (int k = 0; k < 3; k++) {
    //Matrix Off
    drawNumber(icons[1], alloffcolor);
    delay(100);

    //Matrix On
    drawNumber(icons[1], flashcolor);
    delay(100);
  }
  // Matrix Off
  drawNumber(icons[1], alloffcolor);
  
  //then resume normal operation
  prevType = "socket_Flash"; // Force repaint after socket flash
  evaluateMode();
}

// The full MAC address, read from efuse so it is the same on every boot. The server
// uses it to recognise this listener when it reconnects.
String getInternalId() {
  uint64_t efuseMac = ESP.getEfuseMac();
  char internalId[13];
  snprintf(internalId, sizeof(internalId), "%02X%02X%02X%02X%02X%02X",
           (uint8_t)efuseMac, (uint8_t)(efuseMac >> 8), (uint8_t)(efuseMac >> 16),
           (uint8_t)(efuseMac >> 24), (uint8_t)(efuseMac >> 32), (uint8_t)(efuseMac >> 40));
  return String(internalId);
}

void socket_Connected(const char * payload, size_t length) {
  logger("---------------------------------", "info-quiet");
  logger("Connected to Tally Arbiter host: " + String(tallyarbiter_host), "info-quiet");
  logger("DeviceId = " + DeviceId, "info-quiet");
  isReconnecting = false;
  String deviceObj = "{\"deviceId\": \"" + DeviceId + "\", \"internalId\": \"" + getInternalId() + "\", \"listenerType\": \"" + listenerDeviceName + "\", \"canBeReassigned\": true, \"canBeFlashed\": true, \"supportsChat\": false }";
  char charDeviceObj[1024];
  strcpy(charDeviceObj, deviceObj.c_str());
  ws_emit("listenerclient_connect", charDeviceObj);
}

void socket_BusOptions(String payload) {
  //logger("Socket Message BusOptions: " + String(payload), "info-quiet");
  BusOptions = JSON.parse(payload);
}

void socket_Devices(String payload) {
  //logger("Socket Message Devices: " + String(payload), "info-quiet");
  Devices = JSON.parse(payload);
  setDeviceName();
}

void socket_DeviceId(String payload) {
  //logger("Socket Message DeviceId: " + String(payload), "info-quiet");
  // DeviceId = strip_quot(String(payload));
  DeviceId = payload.substring(1, payload.length() - 1);
  setDeviceName();
}

void socket_DeviceStates(String payload) {
  //logger("Socket Message DeviceStates: " + String(payload), "VERBOSE");
  // logger("Processing device_states for DeviceId " + DeviceId + ": " + payload, "info-quiet");
  DeviceStates = JSON.parse(payload);
  processTallyData();
}

String getBusTypeById(String busId) {
  for (int i = 0; i < BusOptions.length(); i++) {
    if (JSON.stringify(BusOptions[i]["id"]) == busId) {
      return JSON.stringify(BusOptions[i]["type"]);
    }
  }

  return "invalid";
}

String getBusColorById(String busId) {
  for (int i = 0; i < BusOptions.length(); i++) {
    if (JSON.stringify(BusOptions[i]["id"]) == busId) {
      return JSON.stringify(BusOptions[i]["color"]);
    }
  }

  return "invalid";
}

int getBusPriorityById(String busId) {
  for (int i = 0; i < BusOptions.length(); i++) {
    if (JSON.stringify(BusOptions[i]["id"]) == busId) {
      return (int) JSON.stringify(BusOptions[i]["priority"]).toInt();
    }
  }

  return 0;
}

void processTallyData() {
  bool typeChanged = false;
  // Sentinel lower than any valid bus priority (priorities are >= 0), so the
  // first active bus encountered always wins the initial comparison below.
  int bestPriority = -1;
  String targetDeviceJson = "\"" + DeviceId + "\"";
  for (int i = 0; i < DeviceStates.length(); i++) {
    if (JSON.stringify(DeviceStates[i]["deviceId"]) == targetDeviceJson &&
        DeviceStates[i]["sources"].length() > 0) {
      String busId = JSON.stringify(DeviceStates[i]["busId"]);
      int busPriority = getBusPriorityById(busId);
      // Only adopt this bus's tally if it outranks the highest-priority
      // active bus seen so far (higher priority number = higher precedence,
      // e.g. Program=200 outranks Aux=100), instead of always taking the
      // last active bus in DeviceStates regardless of its priority.
      if (busPriority > bestPriority) {
        typeChanged = true;
        bestPriority = busPriority;
        actualType = getBusTypeById(busId);
        actualColor = getBusColorById(busId);
        actualPriority = busPriority;
      }
    }
  }
  if (!typeChanged) {
    actualType = "";
    actualColor = "";
    actualPriority = 0;
  }
  // logger("processTallyData result -> type: '" + actualType + "', color: '" + actualColor + "', priority: " + String(actualPriority), "info");
  evaluateMode();
}

// A whole ton of WiFiManager stuff, first up, here is the Parameters
WiFiManagerParameter* custom_taServer;
WiFiManagerParameter* custom_taPort;
//WiFiManagerParameter* custom_tashownumbersduringtally;

void connectToNetwork() {
  // allow for static IP assignment instead of DHCP if stationIP is defined as something other than 0.0.0.0
  #if staticIP == 1
  if (stationIP != IPAddress(0, 0, 0, 0)) {
    wifiManager.setSTAStaticIPConfig(stationIP, stationGW, stationMask); // optional DNS 4th argument
  }
  #endif

  WiFi.mode(WIFI_STA); // explicitly set mode, esp defaults to STA+AP
  logger("Connecting to SSID: " + String(WiFi.SSID()), "info");

  //reset settings - wipe credentials for testing
  //wifiManager.resetSettings();

  //add TA fields
  custom_taServer = new WiFiManagerParameter("taHostIP", "Tally Arbiter Server", tallyarbiter_host, 40);
  custom_taPort = new WiFiManagerParameter("taHostPort", "Port", tallyarbiter_port, 6);
// custom_tashownumbersduringtally = new WiFiManagerParameter("tashownumbersduringtally", "Show Number During Tally (true/false)", SHOW_CAMERA_NUMBER_DURING_PVW_AND_PGM, 6);

  wifiManager.addParameter(custom_taServer);
  wifiManager.addParameter(custom_taPort);
  //wifiManager.addParameter(custom_tashownumbersduringtally);

  wifiManager.setSaveParamsCallback(saveParamCallback);

  // custom menu via array or vector
  std::vector<const char *> menu = {"wifi", "param", "info", "sep", "restart", "exit"};
  wifiManager.setMenu(menu);

  // set dark theme
  wifiManager.setClass("invert");

  wifiManager.setConfigPortalTimeout(120); // auto close configportal after n seconds

  bool res;

  res = wifiManager.autoConnect(listenerDeviceName.c_str(), AP_password);

  if (!res) {
    logger("Failed to connect", "error");
    drawNumber(icons[10], badcolor); //display failed mark
    // ESP.restart();
  } else {
    // if you get here you have connected to the WiFi
    logger("connected...yay :)", "info");
    networkConnected = true;

    // Flash screen if connected to wifi.
    drawNumber(icons[3], wificolor); // 1 ring
    delay(500);
    drawNumber(icons[2], wificolor); // 2 rings
    delay(500);
    drawNumber(icons[1], wificolor); // 3 rings
    delay(500);
    drawNumber(icons[11], readycolor); // display okay mark
    delay(400);

    //TODO: fix MDNS discovery
    /*
    int nrOfServices = MDNS.queryService("tally-arbiter", "tcp");

    if (nrOfServices == 0) {
      logger("No server found.", "error");
    } else {
      logger("Number of servers found: ", "info");
      Serial.print(nrOfServices);

      for (int i = 0; i < nrOfServices; i=i+1) {
        Serial.println("---------------");
        Serial.print("Hostname: ");
        Serial.println(MDNS.hostname(i));
        Serial.print("IP address: ");
        Serial.println(MDNS.IP(i));
        Serial.print("Port: ");
        Serial.println(MDNS.port(i));
        Serial.println("---------------");
      }
    }
    */
  }
}

String getParam(String name) {
  //read parameter from server, for customhtml input
  String value;
  if (wifiManager.server->hasArg(name)) {
    value = wifiManager.server->arg(name);
  }
  return value;
}

void saveParamCallback() {
  logger("[CALLBACK] saveParamCallback fired", "info-quiet");
  logger("PARAM tally Arbiter Server = " + getParam("taHostIP"), "info-quiet");
  String str_taHost = getParam("taHostIP");
  String str_taPort = getParam("taHostPort");
  // String str_tashownumbersduringtally = getParam("tashownumbersduringtally");

  //saveEEPROM(); // this was commented out as preferences is now being used in place
  logger("Saving new TallyArbiter host", "info-quiet");
  logger(str_taHost, "info-quiet");

  // Update preferences
  logger("Updating preferences", "info-quiet");
  preferences.begin("tally-arbiter", false);
  preferences.putString("taHost", str_taHost);
  preferences.putString("taPort", str_taPort);
  // preferences.putString("tashownumbersduringtally", str_tashownumbersduringtally);
  preferences.end();

  // Update variables
  logger("Setting TallyArbiter host as " + str_taHost, "info-quiet");
  str_taHost.toCharArray(tallyarbiter_host, 40);
  logger("Setting TallyArbiter port as " + str_taPort, "info-quiet");
  str_taPort.toCharArray(tallyarbiter_port, 6);
}

void WiFiEvent(WiFiEvent_t event) {
  switch (event) {
    case IP_EVENT_STA_GOT_IP:
      logger("Network connected!", "info");
      logger(WiFi.localIP().toString(), "info");
      networkConnected = true;
      break;
    case WIFI_EVENT_STA_DISCONNECTED:
      logger("Network connection lost!", "info");
      networkConnected = false;
      break;
    default:
      break;
  }
}

// --------------------------------------------------------------------------------------------------------------------
// Setup is the pre-loop running program

void setup() {
  // Delay so that the switch from Upload to Serial Monitor is done before logging,
  // only usefull during development directly after upload.
  // delay(500);

  auto cfg = M5.config();
  cfg.serial_baudrate = 115200;
  cfg.internal_imu = true;
  M5.begin(cfg);

  logger("Initializing M5-Atom (M5Unified).", "info-quiet");

  //Save battery by turning off BlueTooth
  btStop();

  // Register WiFi event handler
  WiFi.onEvent(WiFiEvent);

  // Check IMU (MPU6886 (Atom Matrix) or BMI270 (Atom Matrix v1.1))
  if (M5.Imu.isEnabled()) {
    logger("MPU6886 or BMI270 initialization successful!", "info");
  } else {
    logger("MPU6886 or BMI270 initialization failed!", "info");
  }

  // Append last three pairs of MAC to listenerDeviceName
  uint64_t efuseMac = ESP.getEfuseMac();
  byte mac[6];              // the MAC address of your Wifi shield
  for (int i = 0; i < 6; i++) {
    mac[i] = (efuseMac >> (8 * i)) & 0xFF;
  }
  char macSuffix[7];
  snprintf(macSuffix, sizeof(macSuffix), "%02X%02X%02X", mac[3], mac[4], mac[5]);
  listenerDeviceName += macSuffix;
  logger("Listener device name: " + listenerDeviceName, "info");

  // Set WiFi hostname
  wifiManager.setHostname((const char *) listenerDeviceName.c_str());

  // Initialize the 5x5 SK6812/WS2812 matrix via FastLED
  FastLED.addLeds<SK6812, DATA_PIN_LED, GRB>(leds, NUM_LEDS);
  FastLED.setBrightness(20);
  delay(50);

  // Startup animation
  drawNumber(icons[0], alloffcolor);
  delay(100);
  drawNumber(icons[7], infocolor);
  delay(400);
  drawNumber(icons[8], infocolor);
  delay(400);
  drawNumber(icons[9], infocolor);
  delay(400);

  // Load from non-volatile memory
  preferences.begin("tally-arbiter", false);

  // added to clear out corrupt prefs
  // preferences.clear();

  logger("Reading preferences", "info-quiet");
  if (preferences.getString("deviceid").length() > 0) {
    DeviceId = preferences.getString("deviceid");
  }
  if (preferences.getString("devicename").length() > 0) {
    DeviceName = preferences.getString("devicename");
  }
  if (preferences.getString("taHost").length() > 0) {
    String newHost = preferences.getString("taHost");
    logger("Setting TallyArbiter host as " + newHost, "info-quiet");
    newHost.toCharArray(tallyarbiter_host, 40);
  }
  if (preferences.getString("taPort").length() > 0) {
    String newPort = preferences.getString("taPort");
    logger("Setting TallyArbiter port as " + newPort, "info-quiet");
    newPort.toCharArray(tallyarbiter_port, 6);
  }
  camNumber = preferences.getInt("camNumber"); // Get camera from memory
//    SHOW_CAMERA_NUMBER_DURING_PVW_AND_PGM = preferences.getInt("tashownumbersduringtally"); // Get prefrence for Showing numbers during tally (default false)

  preferences.end();

  //debug
    char message[200]; // Adjust the size as needed
    sprintf(message, "After the preferences.end TA Host is: %s TA Port is: %s", tallyarbiter_host, tallyarbiter_port);
    logger(message, "info-quiet");

  // Initialize rotatedNumber with current orientation
  float accX = 0, accY = 0, accZ = 0;
  M5.Imu.getAccel(&accX, &accY, &accZ);
  updateDisplayBasedOnOrientation(accX, accY, accZ);

  delay(100);
  connectToNetwork();
  while (!networkConnected) {
    delay(200);
  }

  // Show camera number after WiFi connection
  drawNumber(rotatedNumber, offcolor);

  ArduinoOTA.setHostname(listenerDeviceName.c_str());
  ArduinoOTA.setPassword("tallyarbiter");
  ArduinoOTA
    .onStart([]() {
      String type = (ArduinoOTA.getCommand() == U_FLASH) ? "sketch" : "filesystem";
      Serial.println("Start updating " + type);
    })
    .onEnd([]() {
      Serial.println("\nEnd");
    })
    .onProgress([](unsigned int progress, unsigned int total) {
      Serial.printf("Progress: %u%%\r", (progress / (total / 100)));
    })
    .onError([](ota_error_t error) {
      Serial.printf("Error[%u]: ", error);
      if (error == OTA_AUTH_ERROR) logger("Auth Failed", "error");
      else if (error == OTA_BEGIN_ERROR) logger("Begin Failed", "error");
      else if (error == OTA_CONNECT_ERROR) logger("Connect Failed", "error");
      else if (error == OTA_RECEIVE_ERROR) logger("Receive Failed", "error");
      else if (error == OTA_END_ERROR) logger("End Failed", "error");
    });

  ArduinoOTA.begin();

  #if TALLY_EXTRA_OUTPUT
  pinMode(led_program, OUTPUT);
  digitalWrite(led_program, HIGH);
  pinMode(led_preview, OUTPUT);
  digitalWrite(led_preview, HIGH);
  pinMode(led_aux, OUTPUT);
  digitalWrite(led_aux, HIGH);
  #endif

  connectToServer();
  delay(100);
}

// --------------------------------------------------------------------------------------------------------------------

// Functions for Screen Rotation for AutoRotation

void rotate90(int source[25], int dest[25]) {
  for (int i = 0; i < 5; ++i) {
    for (int j = 0; j < 5; ++j) {
      dest[j * 5 + (4 - i)] = source[i * 5 + j];
    }
  }
}

void rotate180(int source[25], int dest[25]) {
  for (int i = 0; i < 25; ++i) {
    dest[24 - i] = source[i];
  }
}

void rotate270(int source[25], int dest[25]) {
  for (int i = 0; i < 5; ++i) {
    for (int j = 0; j < 5; ++j) {
      dest[(4 - j) * 5 + i] = source[i * 5 + j];
    }
  }
}

// Screen Update Routine
void updateDisplayBasedOnOrientation(float accX, float accY, float accZ) {

  // Serial.print("Screen Orientation: ");
  // Serial.print("Accel X: ");
  // Serial.print(accX);
  // Serial.print(" Y: ");
  // Serial.print(accY);
  // Serial.print(" Z: ");
  // Serial.print(accZ);
  // Serial.println(" m/s^2");

  // 0.8 is used as a deadband control

  // Check for USB left (180 degrees in M5Unified)
  if (accX < -0.8) {
    // Serial.println("USB Left - 180 degrees");
    memcpy(rotatedNumber, number[camNumber], sizeof(int) * 25);
  }
  // Check for USB right (0 degrees in M5Unified)
  else if (accX > 0.8) {
    // Serial.println("USB Right - 0 degrees");
    rotate180(number[camNumber], rotatedNumber);
  }
  // Check for USB Down (90 degrees in M5Unified)
  else if (accY > 0.8) {
    // Serial.println("USB Down - 90 degrees (normal)");
    rotate90(number[camNumber], rotatedNumber);
  }
  // Check for USB Up (-90 degrees in M5Unified)
  else if (accY < -0.8) {
    // Serial.println("USB Up - -90 degrees");
    rotate270(number[camNumber], rotatedNumber);
  }
  else {
    // Serial.println("Flat or undefined orientation");
    memcpy(rotatedNumber, number[camNumber], sizeof(int) * 25);
  }
}

// --------------------------------------------------------------------------------------------------------------------
// This is the main program loop
void loop() {
  M5.update();
  socket.loop();
  ArduinoOTA.handle();

  // the "Action" button on the device - aka the front screen button - push the front of the led display - ITS A BUTTON!
  if (M5.BtnA.wasPressed()) {
    // Switch action below
    if (camNumber < 16) {
      camNumber++;
      preferences.begin("tally-arbiter", false); // Open Preferences with no read-only access
      preferences.putInt("camNumber", camNumber); // Save camera number
      delay(100);                                 // Introduce a short delay before closing
      preferences.end();                          // Close the Preferences after saving
    } else {
      camNumber = 0;
      preferences.begin("tally-arbiter", false); // Open Preferences with no read-only access
      preferences.putInt("camNumber", camNumber); // Save camera number
      delay(100);                                 // Introduce a short delay before closing
      preferences.end();                          // Close the Preferences after saving
    }

    // Orientation Sensor Data variables
    float accX = 0, accY = 0, accZ = 0;

    // Read acceleration data
    M5.Imu.getAccel(&accX, &accY, &accZ);

    // Run the rotation change to the variable rotatedNumber
    updateDisplayBasedOnOrientation(accX, accY, accZ);

    drawNumber(rotatedNumber, offcolor);
    memcpy(prevRotatedNumber, rotatedNumber, sizeof(rotatedNumber));
    hasPrevRotated = true;

    // Lets get some info sent out the serial connection for debugging
    logger("---------------------------------", "info-quiet");
    logger("Button Pressed.", "info-quiet");
    logger("M5Atom IP Address: " + WiFi.localIP().toString(), "info-quiet");
    logger("Tally Arbiter Server: " + String(tallyarbiter_host), "info-quiet");
    logger("Device ID: " + String(DeviceId), "info-quiet");
    logger("Device Name: " + String(DeviceName), "info-quiet");
    logger("M5Atom Cam Number: " + String(camNumber), "info-quiet");
    logger("---------------------------------", "info-quiet");
  }

  // Is WiFi reset triggered?
  if (M5.BtnA.pressedFor(5000)) {
    logger("Erasing Config, restarting", "info");

    // Reset WiFiManager
    wifiManager.resetSettings();

    // Clear preferences
    // preferences.begin("tally-arbiter", false);
    // preferences.clear();
    // preferences.end();

    // Restart
    ESP.restart();
  }

  // handle reconnecting if disconnected
  if (isReconnecting) {
    unsigned long currentTime = millis();

    if (currentTime - currentReconnectTime >= reconnectInterval) {
      logger("trying to re-connect with server", "info");
      connectToServer();
      currentReconnectTime = millis();
    }
  }

  // #if AUTO_ORIENTATION
  // Check orientation and autorotate the screen

  // Orientation Sensor Data variables
  float accX = 0, accY = 0, accZ = 0;

  // Read acceleration data
  M5.Imu.getAccel(&accX, &accY, &accZ);

  // Run the rotation change to the variable rotatedNumber
  updateDisplayBasedOnOrientation(accX, accY, accZ);

  bool orientationChanged = !hasPrevRotated || (memcmp(prevRotatedNumber, rotatedNumber, sizeof(rotatedNumber)) != 0);
  if (orientationChanged) {
    memcpy(prevRotatedNumber, rotatedNumber, sizeof(rotatedNumber));
    hasPrevRotated = true;

    if (actualType == "") {
      drawNumber(rotatedNumber, offcolor);
    }
    #if SHOW_CAMERA_NUMBER_DURING_PVW_AND_PGM
    else {
      int backgroundColorhex = hexColorToGrbInt(actualColor);
      int currColor[] = {backgroundColorhex, numbercolor};
      drawNumber(rotatedNumber, currColor);
    }
    #endif
  }

  // #else
  // #endif

  delay(100);
}
// --------------------------------------------------------------------------------------------------------------------