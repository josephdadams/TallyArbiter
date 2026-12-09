---
sidebar_position: 4
---

# Test Mode

Test Mode makes Tally Arbiter generate tally states on its own, without a switcher connected. It is how you check that lights, relays, UMDs and listener clients actually respond before a show, and how you work out which physical camera a tally light is strapped to.

It lives on **Settings > Testing**.

![The Testing tab of the settings page, with Test Mode running and one device lit on Aux 1](/img/ui/settings-testing.png)

Press **Turn On Test Mode** and Tally Arbiter adds an internal source of its own and starts cycling your Devices through the busses. The table on the page shows what it is doing, and everything downstream sees it as real tally: listener clients light up, Device Actions fire, TSL clients are sent updates, and the Producer page follows along.

Press **Turn Off Test Mode** to stop. The internal source is removed again and your real sources are left exactly as they were.

:::warning
Test Mode drives your real outputs. If Tally Arbiter is feeding a live show, or a Device Action is wired to something that matters, turn it on with that in mind.
:::

## Options

**Interval (ms) between changes** sets how long each state is held, in milliseconds, and starts at `1000`. Set it before turning Test Mode on. Slow it right down — to five or ten seconds — if you are walking the floor checking lights one at a time; a one-second cycle is hard to follow from the other end of a studio.

Test Mode lights one Device at a time, which is what makes it obvious which light belongs to which Device.

## Test Mode only uses Devices you already have

Test Mode generates device sources for the Devices in your configuration — it does not invent any. On a brand-new installation with no Devices configured, turning it on appears to do nothing at all, because there is nothing to cycle. Add your Devices first, then test.
