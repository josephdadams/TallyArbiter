---
sidebar_position: 1
---

# Creating your own listener client

Tally Arbiter can send data over the socket.io protocol to your listener. You can make use of the following event emitters:

- `bus_options`: Send no arguments; Returns a `bus_options` event with an array of available busses (preview and program).
- `devices`: Send no arguments; Returns a `devices` event with an array of configured Tally Arbiter Devices.
- `device_listen`: Send a deviceId and a listener type (string); Returns a `device_states` event with an array of current device states for that device Id. This will add the listener client to the list in Tally Arbiter, making it manageable in the Settings interface.
- `device_states`: Send a deviceId as the argument; Returns a `device_states` event with an array of current device states for that device Id.

## Registering your listener

Send `listenerclient_connect` with an object each time you connect:

- `deviceId`: the Device to follow.
- `listenerType`: the name shown in **Settings > Listeners**.
- `internalId` (optional): your own identifier for this client. It is passed back to you as the argument of `flash` and the third argument of `reassign`.
- `canBeReassigned`, `canBeFlashed`, `supportsChat` (optional, default `false`): what your client can do.

Together, `listenerType` and `internalId` identify your client, so that it keeps its ID in Tally Arbiter when it reconnects. Send the same pair every time, and make sure no other client sends it, for example by using the MAC address or a stored UUID. If you register several clients on one connection, give each a different `internalId`.

## Reassignment

When a user reassigns your listener, you receive `reassign` with the old Device ID, the new Device ID and your `internalId`. Switch to the new Device, then confirm by sending `listener_reassign_object` with `{ oldDeviceId, newDeviceId }`. The server replies with a `device_states` event that covers every Device, so pick out your own by `deviceId`.

If your client plays an animation when it is reassigned, listen for `reassign_animation_enabled`. It carries a boolean, and is sent when you connect and whenever the setting changes. Servers older than this setting never send it, so animate by default.
