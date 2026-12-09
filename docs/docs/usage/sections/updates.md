---
sidebar_position: 7
---

# Update Notifications

Tally Arbiter checks whether a newer release has been published and tells you about it in the web interface, so an installation running from npm, Docker or a Raspberry Pi image doesn't quietly fall behind. (The desktop application has always done this through its own installer-based updater; it will offer to download and install the update as well.)

When a newer release is found, an **Update available** link appears in the navigation bar on every page. It goes to the **About** page, which names the version that was found and links to its release notes on GitHub. Nothing is downloaded or installed for you — a tally server is usually updated on your own schedule, between shows.

## How the check works

The server asks GitHub for the latest published release of Tally Arbiter twice a day, and once a few seconds after it starts. It is an ordinary, unauthenticated request for public information: no details about your installation, configuration or devices are sent anywhere. Pre-releases are ignored, and a server running a newer version than the latest release — a development build, for instance — is never reported as out of date.

If the request fails, which is normal on a machine with no internet access, the About page says so instead of claiming the server is up to date, and the next attempt is made an hour later.

## Turning it off

Update checking is on by default. To turn it off, go to the **About** page and switch off **Automatically check for updates**. The switch is only shown to users who may change settings.

This is stored in `config.json` as `update_check_enabled` and survives a restart; a configuration file that predates this option has no such key and is treated as enabled, so nothing changes for existing installations. While it is off, no requests are made to GitHub and the navigation bar never shows the update link.

The same page has a **Check now** button for checking immediately rather than waiting for the next scheduled attempt.

## From the API

The `/version` endpoint reports what the last check found alongside the running version:

```json
{
	"version": "3.4.0",
	"latestVersion": "3.4.1",
	"updateAvailable": true
}
```

`latestVersion` is absent until a check has succeeded, and while update checking is turned off.
