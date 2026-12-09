---
sidebar_position: 3
---

# Troubleshooting

If something does not work, please have a look at the <i>Logs</i> first. You can find them on the <i>Settings</i> page in the <i>Logs</i> tab. Change the loglevel to <i>Verbose</i> in order to see all messages.

![The Logs tab of the settings page, with the log level picker and the server log on the left and live tally data on the right](/img/ui/settings-logs.png)

The **Tally Data** pane next to the log is the more useful half for tally problems specifically: it shows every state change as Tally Arbiter decides it, with the Device name and the bus. If a light is not coming on, this tells you straight away whether the problem is upstream of Tally Arbiter (nothing appears here, so the source is not reporting) or downstream of it (the change appears here, so the listener or action is at fault).

The running version and a link to the error report list are at the bottom of the page. Quote the version when you report a problem.

If you think that you've found a bug in TallyArbiter or have a new feature request, feel free to [open an Issue in our GitHub Repository](https://github.com/josephdadams/TallyArbiter/issues/new/choose).

## Checking tally end to end

When you are not sure which end of the chain is broken, [Test Mode](sections/test-mode.md) takes the switcher out of the picture: it generates tally states itself, so if a light responds to Test Mode but not to the switcher, the problem is in the source or its device source addresses, not in the light.

## Access the Logs directly (without the UI)

If you cannot reach the logs via the UI, you can view those files manually. The location depends on the platform you're using:

<table>
	<thead>
		<tr>
			<td>Platform</td>
			<td>Logs</td>
		</tr>
	</thead>
	<tbody>
		<tr>
			<td>Windows</td>
			<td><b><code>%APPDATA%\TallyArbiter\logs</code></b><br/><br/>(<code>%APPDATA%</code> is a variable. You can, however, directly copy that in the address bar of Windows Explorer. The whole path will look something like this: <code>C:\Users\USERNAME\AppData\Roaming\TallyArbiter\logs</code>, but you need to replace <code>USERNAME</code> with your username)</td>
		</tr>
		<tr>
			<td>MacOS</td>
			<td><b><code>&#126;/Library/Preferences/TallyArbiter/logs</code></b><br/><br/>(<code>&#126;</code> points to your home directory. The full path will look something like this: <code>/Users/USERNAME/Library/Preferences/TallyArbiter/logs</code>, but you need to replace <code>USERNAME</code> with your username)</td>
		</tr>
		<tr>
			<td>Linux / Raspberry Pi</td>
			<td><b><code>&#126;/.local/share/TallyArbiter/logs</code></b><br/><br/>(<code>&#126;</code> points to your home directory. The full path will look something like this: <code>/Users/USERNAME/.local/share/TallyArbiter/logs</code>, but you need to replace <code>USERNAME</code> with your username)</td>
		</tr>
	</tbody>
</table>
