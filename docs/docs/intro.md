---
sidebar_position: 1
---

# Introduction

Tally Arbiter is software that allows you to combine incoming tally data from multiple sources or video switchers such as Ross Carbonite (through the TSL 3.1 protocol), Blackmagic ATEM or VideoHub, OBS Studio, VMix, etc. and arbitrate the bus state across all of the sources so that devices like cameras can accurately reflect tally data coming from those multiple locations without each device having to be connected to all sources simultaneously.

![The Tally Arbiter Producer page, showing every device's current tally state, the connected clients and the chat panel](/img/ui/producer.png)

## How it fits together

Three ideas carry the whole configuration:

- **[Sources](usage/sections/sources.md)** are where tally data comes from — a switcher, a playout system, anything that reports what is on air.
- **[Devices](usage/sections/devices.md)** are the things you want to put a tally light on, usually cameras. A Device is given an address on each Source it appears in, and Tally Arbiter arbitrates between them to decide whether that Device is on preview or program.
- **[Listener clients](usage/sections/listener-clients.md)** and **Device Actions** are the output: a phone showing a full-screen tally light, a lamp on a camera, a relay, a UMD, a webhook.

Set up one Source, one Device and a web tally page on a phone, and the rest is more of the same.

## Features

- Supports many different tally sources/switchers
- Supports output of tally data to several different types (web/phone, blink(1) USB light, relay, GPO, M5StickC/Arduino)
- Outgoing webhooks, TCP messages, or OSC based on tally states
- MQTT for home automation and IoT systems (Home Assistant, openHAB, etc.)
- Unlimited tally sources and devices
- Cloud Support - send data from your closed production network to a server in the cloud
- Feedbacks and Control through Bitfocus Companion - view tally data live on your stream deck!
- Emulates a VMix Server, making it compatible with your favorite VMix Tally Client
- Send Messages from the Server to supported clients
- Drive a network camera's own tally lamp directly, with no listener client in between
- Test Mode generates tally states so you can check lights and relays before a show
- Import and export the whole configuration as a file

## Videos

- Introduction and Walkthrough: https://youtu.be/msfAL631ARw
- Using Tally Arbiter for TSL 3.1 Protocol Conversion: https://youtu.be/iZd0_K21k6U
- Using Tally Arbiter Cloud to view tally data from anywhere: https://youtu.be/yvWg1NuH248
- Feedback and Control with Bitfocus Companion: https://youtu.be/osvbW4XHu0I
- Using an M5StickC Arduino for viewing tally: https://youtu.be/WMrRKD63Jrw
- Tally Arbiter 1.4: https://youtu.be/F_Y8Rflo8cY
- Tally Arbiter 1.5: https://youtu.be/zar6-x7hT4M
