/* Tally Arbiter Relay Listener -- tally logic tests */

// Checks how ProcessTallyData turns device_states into relay states. Needs no hardware and no
// server: it lifts the function out of index.js and runs it against representative payloads.
//
//   node test-tally.js
//
// It reads index.js as text rather than requiring it, because index.js connects to a server and
// opens the relay boards as soon as it is loaded. Lifting the function keeps these tests honest:
// they exercise the shipped code, not a second copy of it that can drift.
//
// The case that matters most is a payload carrying ONE device. The server pushes tally into
// per-device rooms, so a listener with several relay groups receives one payload per device --
// and a pass that rewrote every relay would switch the other devices' tally off each time.

const fs = require('fs')
const path = require('path')
const clc = require('cli-color')

const source = fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8')
const match = source.match(/^function ProcessTallyData[\s\S]*?\n}/m)

if (!match) {
	console.log(clc.red.bold('Could not find ProcessTallyData in index.js. Has it been renamed?'))
	process.exit(2)
}

const bus_options = [
	{ id: 'bus-preview', type: 'preview' },
	{ id: 'bus-program', type: 'program' },
]

// two devices, each with a preview and a program relay on the same board
const relay_groups = [
	{
		id: '1',
		deviceId: 'device-a',
		relays: [
			{ relaySerial: 'BOARD', relayNumber: 1, busType: 'preview' },
			{ relaySerial: 'BOARD', relayNumber: 2, busType: 'program' },
		],
	},
	{
		id: '2',
		deviceId: 'device-b',
		relays: [
			{ relaySerial: 'BOARD', relayNumber: 3, busType: 'preview' },
			{ relaySerial: 'BOARD', relayNumber: 4, busType: 'program' },
		],
	},
]

let writes = []

const ProcessTallyData = new Function(
	'bus_options',
	'relay_groups',
	'getBusTypeById',
	'logger',
	'relaySetState',
	`${match[0]}; return ProcessTallyData`,
)(
	bus_options,
	relay_groups,
	(busId) => (bus_options.find((bus) => bus.id === busId) || {}).type || null,
	() => {},
	(relaySerial, relayNumber, state) => writes.push(`${relayNumber}=${state}`),
)

const onBus = (deviceId, busId) => ({ deviceId, busId, sources: ['a-source'] })
const offBus = (deviceId, busId) => ({ deviceId, busId, sources: [] })

let failures = 0

function check(description, states, expected) {
	writes = []
	ProcessTallyData(states)
	const got = writes.join(' ')

	if (got === expected) {
		console.log(clc.green('  PASS  ') + description)
	} else {
		failures++
		console.log(clc.red.bold('  FAIL  ') + description)
		console.log(clc.red(`        expected: [${expected}]`))
		console.log(clc.red(`        got:      [${got}]`))
	}
}

console.log('\nTally logic:\n')

check(
	'a payload for one device leaves the other device alone',
	[offBus('device-a', 'bus-preview'), onBus('device-a', 'bus-program')],
	'1=false 2=true',
)

check(
	'and the same the other way round',
	[onBus('device-b', 'bus-preview'), offBus('device-b', 'bus-program')],
	'3=true 4=false',
)

check(
	'a device going off air still switches its own relays off',
	[offBus('device-a', 'bus-preview'), offBus('device-a', 'bus-program')],
	'1=false 2=false',
)

check(
	'a payload carrying every device still writes every relay',
	[
		offBus('device-a', 'bus-preview'),
		onBus('device-a', 'bus-program'),
		offBus('device-b', 'bus-preview'),
		offBus('device-b', 'bus-program'),
	],
	'1=false 2=true 3=false 4=false',
)

check('a device no relay group follows is ignored', [onBus('device-c', 'bus-program')], '')

check('an empty payload switches nothing', [], '')

check(
	'an unknown bus is ignored rather than throwing',
	[onBus('device-a', 'bus-nobody-told-us-about')],
	'1=false 2=false',
)

if (failures === 0) {
	console.log(clc.green.bold('\nAll tally logic tests passed.\n'))
	process.exit(0)
}

console.log(clc.red.bold(`\n${failures} test(s) failed.\n`))
process.exit(1)
