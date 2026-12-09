---
sidebar_position: 3
---

# HTTP endpoints and the former REST API

As of version 3.0.0 there's no REST API anymore. Due to the complexity, all communication of the UI and the backend is handled with socket.io. If you really need to build your own UI for TallyArbiter, you need to send and listen to the socket.io events.

Two plain HTTP endpoints do remain, for monitoring rather than for control:

## `GET /health`

Returns `ok` with a `200` for as long as the server is running. The Docker image's own health check polls this.

## `GET /version`

Returns the running version, and what the [update check](../usage/sections/updates.md) last found:

```json
{
	"version": "3.4.1",
	"latestVersion": "3.4.1",
	"updateAvailable": false
}
```

`latestVersion` is absent until a check has succeeded, and while update checking is turned off.

Neither endpoint requires authentication, and neither exposes any configuration.
