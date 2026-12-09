---
sidebar_position: 3
---

# Docker

## Installation

If you have Docker installed, you can install TallyArbiter using our official Docker image [`TallyArbiter`](https://hub.docker.com/r/josephdadams/tallyarbiter).
You can pull the image from DockerHub using the following command:

```bash
docker pull josephdadams/tallyarbiter:latest
```

Then, start it by typing `docker run -d -p 4455:4455 -v $(pwd):/app/config --env APPDATA=/app/config --restart unless-stopped josephdadams/tallyarbiter`.
If you are using traditional Windows CMD, you can use `docker run -d -p 4455:4455 -v %CD%:/app/config --env APPDATA=/app/config --restart unless-stopped josephdadams/tallyarbiter`.
If you are using Powershell, you can use `docker run -d -p 4455:4455 -v $pwd:/app/config --env APPDATA=/app/config --restart unless-stopped josephdadams/tallyarbiter`.
If you prefer using docker-compose, you can use this configuration (change the `/home/pi` path to your directory of choice):

```yaml
services:
  tallyarbiter:
    ports:
      - '4455:4455'
    volumes:
      - /home/pi:/app/config
    environment:
      - APPDATA=/app/config
    restart: unless-stopped
    image: josephdadams/tallyarbiter
```

`APPDATA` is what makes the configuration survive a container being recreated: Tally Arbiter writes `config.json` and its logs under that path, so it has to point at the mounted volume. Without it, both are written inside the container and are lost the next time you pull a new image.

## Ports

The image exposes three ports, and only the first is needed to use the web interface:

| Port   | What it's for                                                                                               |
| ------ | ----------------------------------------------------------------------------------------------------------- |
| `4455` | The web interface and all listener client connections.                                                      |
| `8099` | [vMix tally emulation](../usage/sections/listener-clients.md#vmix-tally-emulation), for vMix tally clients. |
| `5958` | Outgoing [OSC](../usage/sections/sources.md#open-sound-control-osc).                                        |

Publish `8099` and `5958` as well if you use either. Sources that listen on a port of their own — TSL, OSC, incoming webhooks and so on — need that port published too, and because you choose those ports yourself they cannot be published for you.

## Health check

The image has a health check built in, so `docker ps` reports the container as healthy only once the server is actually answering. It polls `GET /health`, which is also there for anything else you monitor with:

```bash
curl http://localhost:4455/health
```

## Upgrading

Pull the image again and recreate the container:

```bash
docker pull josephdadams/tallyarbiter:latest
```

**Be sure to back up or save your [config file](../usage/control-interface.md#configuration)!**
