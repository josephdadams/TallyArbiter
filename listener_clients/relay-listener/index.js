/* Tally Arbiter Relay Controller */

//General Variables
const clc = require('cli-color')
const io = require('socket.io-client')
const fs = require('fs')
const path = require('path')
const { v4: uuidv4 } = require('uuid')
const config_file = './config_relays.json' //local storage JSON file
const USBRelay = require('@josephdadams/usbrelay')
const { Bonjour } = require('bonjour-service')
const { startWebServer, DEFAULT_WEB_PORT } = require('./web')
const bonjour = new Bonjour()
const mdns_discovery_timeout = 10000 //how long each MDNS browse waits before starting over

//var relay = 		null;
var detectedRelays = []

var configJson = {}
var relay_groups = []
var server_config = {}

var socket = null

var currentRelayGroup

var device_states = []
var bus_options = []

//tracked for the web interface: index.js itself never needed the device list or a connection flag
var devices = []
var serverConnected = false
var webServer = null

//how often, at most, to ask the server for the device list again while the page is open
const device_refresh_interval = 3000
var lastDeviceRequest = 0

//discovery keeps browsing until it finds a server, so a config change has to be able to call off
//a browse that is still running; a stale callback would otherwise connect us to the old address
var discoveryGeneration = 0

function startUp() {
	loadConfig()
	setupUSBRelay()
	openSocket()
	startWebInterface()
}

function loadConfig() {
	//if config_relays.json not exists, copy from config_relays.json.example
	if (config_file == './config_relays.json' && !fs.existsSync(config_file)) {
		fs.copyFileSync(config_file + '.example', config_file)
	}
	try {
		let rawdata = fs.readFileSync(config_file)
		configJson = JSON.parse(rawdata)

		if (configJson.relay_groups) {
			relay_groups = configJson.relay_groups
			logger('Tally Arbiter Relay Groups loaded.', 'info')
		} else {
			relay_groups = []
			logger('Tally Arbiter Relay Groups could not be loaded.', 'error')
		}
		if (configJson.server_config) {
			server_config = configJson.server_config
			logger('Tally Arbiter Server Config loaded.', 'info')
		} else {
			server_config = []
			logger('Tally Arbiter Server Config could not be loaded.', 'error')
		}
		if (!configJson.clientUUID || configJson.clientUUID == '' || !configJson.server_config.useMDNS) {
			saveConfig()
		}
	} catch (error) {
		if (error.code === 'ENOENT') {
			logger('The config file could not be found.', 'error')
		} else {
			logger('An error occurred while loading the configuration file:', 'error')
			logger(error, 'error')
		}
	}
}

function saveConfig() {
	try {
		if (!server_config.ip) server_config.ip = '127.0.0.1'
		if (!server_config.port) server_config.port = '4455'
		if (server_config.useMDNS == null || undefined) server_config.useMDNS = true

		if (!configJson.clientUUID) configJson.clientUUID = uuidv4()

		//spread first so keys this file does not manage survive a save -- web_ui above all.
		//Rebuilding the object from scratch dropped them, and loadConfig() saves on startup
		//whenever mDNS is off, so a web_ui block was deleted before startWebInterface() read it:
		//someone who set bind to 127.0.0.1 got 0.0.0.0 back on the next restart.
		configJson = {
			...configJson,
			server_config: server_config,
			relay_groups: relay_groups,
		}

		//writeFileSync takes no callback, so the old one was never called; the catch below is
		//what actually reports a failed write
		fs.writeFileSync(config_file, JSON.stringify(configJson, null, 1), 'utf8')
	} catch (error) {
		logger('Error saving configuration to file: ' + error, 'error')
	}
}

class USBRelaysimulator {
	relays = []

	static get Relays() {
		return [
			{
				vendorId: 1234,
				productId: 6789,
				path: 'EXAMPLE_PATH',
				serial: 'ABCDEFGHI',
				manufacturer: 'TallyArbiter',
				product: 'simulated USBRelay',
				release: 1,
				interface: -1,
				usagePage: 1,
				usage: 1,
			},
		]
	}

	constructor(devicePath) {
		logger('Error updating relay state: No USB relays have been initialized. Are you sure it is connected?', 'error')
	}

	setState(relayNumber, state) {
		this.relays[relayNumber - 1] = state
	}

	getState(relayNumber) {
		let relayIndex = relayNumber - 1
		if (relayIndex < 0 || relayIndex > 7) {
			throw new Error('Invalid relayNumber must be between 1 and 8')
		}
		return this.relays[relayIndex] || false //returns false if false or undefined and true if true
	}

	getSerialNumber() {
		return 'ABCDEFGHI'
	}
}

function setupUSBRelay() {
	try {
		//relay = new USBRelay();
		detectedRelays = USBRelay.Relays
		console.log('Detected Relays:')
		console.log(detectedRelays)
		if (detectedRelays.length > 0) {
			for (let i = 0; i < detectedRelays.length; i++) {
				detectedRelays[i].relay = new USBRelay(detectedRelays[i].path)
			}
		} else {
			logger('No USB Relays detected.', 'error')
			detectedRelays.push(new USBRelaysimulator())
		}
	} catch (error) {
		if (error.message == 'No USB Relays are connected.') logger(error, 'error')
		detectedRelays.push(new USBRelaysimulator())
	}
}

function logger(log, type) {
	//logs the item to the console

	let dtNow = new Date()

	switch (type) {
		case 'info':
			console.log(clc.black(`[${dtNow}]`) + '     ' + clc.blue(log))
			break
		case 'error':
			console.log(clc.black(`[${dtNow}]`) + '     ' + clc.red.bold(log))
			break
		case 'debug':
			console.log(clc.black(`[${dtNow}]`) + '     ' + clc.green.bold(log))
			break
		default:
			console.log(clc.black(`[${dtNow}]`) + '     ' + log)
			break
	}
}

function cleanupSocket() {
	if (!socket) return
	socket.removeAllListeners()
	socket.disconnect()
	socket = null
}

function connectToServer(ip, port) {
	logger(`Connecting to Tally Arbiter server: ${ip}:${port}`, 'info')

	cleanupSocket()

	socket = io.connect('http://' + ip + ':' + port, {
		reconnect: true,
		reconnection: true,
		reconnectionDelay: 1000,
		reconnectionDelayMax: 5000,
	})

	socket.on('connect', function () {
		logger('Connected to Tally Arbiter server.', 'info')
		serverConnected = true
		registerListenerClients()
		lastDeviceRequest = 0
		requestDevices() //for the web interface, so relay groups can show device names
	})

	socket.on('disconnect', function () {
		logger('Disconnected from Tally Arbiter server.', 'error')
		serverConnected = false
	})

	socket.on('devices', function (Devices) {
		devices = Array.isArray(Devices) ? Devices : []
	})

	socket.on('error', function (error) {
		logger(error, 'error')
	})

	socket.on('device_states', function (Device_states) {
		//process the data received and determine if it's in preview or program and adjust the relays accordingly
		device_states = Device_states
		ProcessTallyData(device_states)
	})

	socket.on('bus_options', function (Bus_options) {
		bus_options = Bus_options
	})

	socket.on('flash', function (relayGroupId) {
		//flash the specific relay group
		FlashRelayGroup(relayGroupId)
		logger(`Flash received for Relay Group: ${relayGroupId}`)
	})

	socket.on('reassign', function (oldDeviceId, newDeviceId, relayGroupId) {
		//reassign the relay to a new device
		for (let i = 0; i < relay_groups.length; i++) {
			if (relay_groups[i].id === relayGroupId) {
				relay_groups[i].deviceId = newDeviceId
				logger(
					`Device ${oldDeviceId} (relay group ${relayGroupId}) has been reassigned to Device ${newDeviceId}`,
					'info',
				)
				saveConfig()

				socket.emit('listener_reassign_relay', relayGroupId, oldDeviceId, newDeviceId)
			}
		}
	})
}

//The server pushes device-list changes only to its settings, producer and companion rooms, and a
//listener client joins none of them: the list we got when we connected is the list we keep. A
//server whose devices are added after this listener connects therefore shows every relay group as
//an unknown id until the listener is restarted -- which is exactly what a server reinstall looks
//like. Ask again instead, while someone has the web page open, throttled so an open page (which
//polls several times a second) does not turn into a stream of requests.
function requestDevices() {
	if (!socket || !serverConnected) return

	let now = Date.now()
	if (now - lastDeviceRequest < device_refresh_interval) return
	lastDeviceRequest = now

	socket.emit('devices')
}

function registerListenerClients() {
	//(re)register every relay group with the server; runs on each connect, including reconnects
	for (let i = 0; i < relay_groups.length; i++) {
		socket.emit('listenerclient_connect', {
			deviceId: relay_groups[i].deviceId,
			internalId: relay_groups[i].id,
			listenerType: 'relay_' + configJson.clientUUID + '_' + relay_groups[i].id,
			canBeReassigned: true,
			canBeFlashed: true,
			supportsChat: false,
		})
	}
}

function openSocket() {
	//listen for device states emit, bus types, reassign, flash
	//for loop through every relay_group item and make a new socket connection for each

	let ip = server_config.ip
	let port = server_config.port
	let generation = ++discoveryGeneration

	if (!port) {
		port = 4455
	}

	if (server_config.useMDNS) {
		findServerUsingMDNS()
	} else if (ip) {
		logger(`Reading TallyArbiter server connection info from config: ${ip}:${port}`, 'info')
		connectToServer(ip, port)
	} else {
		logger('No Tally Arbiter server address is configured and mDNS discovery is off.', 'error')
	}

	function findServerUsingMDNS() {
		//findOne gives up after the timeout and calls back with null, where the old bonjour
		//package waited indefinitely. Keep browsing rather than giving up: the listener and
		//the server are often started together, so the server may not be advertising yet.
		bonjour.findOne({ type: 'tally-arbiter' }, mdns_discovery_timeout, function (service) {
			if (generation !== discoveryGeneration) return //the configuration changed under us

			if (!service) {
				logger(`No Tally Arbiter server found using MDNS yet. Still looking.`, 'info')
				findServerUsingMDNS()
				return
			}

			ip = service.host
			port = service.port
			const advertisedVersion = service.txt ? service.txt.version : undefined
			if (typeof advertisedVersion !== 'string') {
				logger(`Could not read a version from the server advertisement, continuing anyway.`, 'error')
			} else if (advertisedVersion.startsWith('2.')) {
				logger(
					`Error connecting to Tally Arbiter: Tally Arbiter server version ${advertisedVersion} is not supported.`,
					'error',
				)
				process.exit(3)
			}
			logger(`Found TallyArbiter server using MDNS: ${ip}:${port}`, 'info')
			connectToServer(ip, port)
		})
	}
}

function getBusTypeById(busId) {
	//gets the bus type (preview/program) by the bus id
	let bus = bus_options.find(({ id }) => id === busId)

	return bus ? bus.type : null //unknown bus ids must not throw out of the tally loop
}

function getRelayGroupById(deviceId) {
	let groupIndex
	for (let i = 0; i < relay_groups.length; i++) {
		if (relay_groups[i].deviceId == deviceId) {
			groupIndex = i
			break
		}
	}
	currentRelayGroup = relay_groups[groupIndex]
	return relay_groups[groupIndex]
}

function ProcessTallyData(states) {
	if (bus_options.length === 0) return

	//A device_states payload is not always the whole picture. The server pushes updates into
	//per-device rooms -- io.to(`device-${deviceId}`).emit('device_states', getDeviceStates(deviceId))
	//-- and a listener with several relay groups has joined one room per device, so it receives one
	//payload per device, each carrying that device alone. Defaulting every relay to off would then
	//switch the other devices' tally off on every update, and with several devices live the lights
	//flash as each payload undoes the last. Only relays whose device is in THIS payload may be
	//rewritten; the rest are left exactly as they are.
	//
	//Keyed by serial and number so two boards that both have a relay 3 cannot be confused.
	let devicesInPayload = new Set(states.map((device_state) => device_state.deviceId))
	let wanted = new Map()

	for (let relay_group of relay_groups) {
		if (!devicesInPayload.has(relay_group.deviceId)) continue

		for (let currentRelay of relay_group.relays) {
			wanted.set(`${currentRelay.relaySerial}:${currentRelay.relayNumber}`, false)
		}
	}

	states.forEach((device_state) => {
		if (!device_state.sources || device_state.sources.length === 0) return

		let busType = getBusTypeById(device_state.busId)
		if (!busType) return //a bus the server has not told us about yet

		//every group pointed at this device, not just the first one found
		for (let relay_group of relay_groups) {
			if (relay_group.deviceId !== device_state.deviceId) continue

			for (let currentRelay of relay_group.relays) {
				if (currentRelay.busType === busType) {
					logger(`Relay ${currentRelay.relaySerial}:${currentRelay.relayNumber} is on`, 'debug')
					wanted.set(`${currentRelay.relaySerial}:${currentRelay.relayNumber}`, true)
				}
			}
		}
	})

	for (let [key, on] of wanted) {
		let separator = key.lastIndexOf(':')
		let relaySerial = key.slice(0, separator)
		let relayNumber = Number(key.slice(separator + 1))

		if (!on) logger(`Relay ${relaySerial}:${relayNumber} is off`, 'debug')
		relaySetState(relaySerial, relayNumber, on)
	}
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function flashRelay(relaySerial, relayNumber, oldState, intervalMs = 500) {
	relaySetState(relaySerial, relayNumber, true)
	await sleep(intervalMs)
	relaySetState(relaySerial, relayNumber, false)
	await sleep(intervalMs)
	relaySetState(relaySerial, relayNumber, true)
	await sleep(intervalMs)
	relaySetState(relaySerial, relayNumber, false)
	await sleep(intervalMs)
	relaySetState(relaySerial, relayNumber, oldState)
}

function FlashRelayGroup(relayGroupId) {
	for (let i = 0; i < relay_groups.length; i++) {
		if (relay_groups[i].id === relayGroupId) {
			for (let j = 0; j < relay_groups[i].relays.length; j++) {
				let currentRelay = relay_groups[i].relays[j]
				let oldState = relayGetState(currentRelay.relaySerial, currentRelay.relayNumber)
				flashRelay(currentRelay.relaySerial, currentRelay.relayNumber, oldState, 500)
			}
			break
		}
	}
}

function relaySetState(relaySerial, relayNumber, state) {
	//sets the state of a relay
	if (relaySerial !== null) {
		//loop through array of relays and determine which one to set
		for (let i = 0; i < detectedRelays.length; i++) {
			if (detectedRelays[i].serial === relaySerial) {
				//set the relay state
				console.log('setting relay state: ' + relaySerial + ': ' + relayNumber + ' to ' + state)
				detectedRelays[i].relay.setState(relayNumber, state)
				break
			}
		}
	} else {
		if (detectedRelays.length > 0) {
			logger('Error setting relay state: No USB relays have been initialized. Are you sure it is connected?', 'error')
		}
	}
}

function relayGetState(relaySerial, relayNumber) {
	//gets the state of a relay
	let currentState = false

	if (relaySerial !== null) {
		//loop through array of relays and determine which one to set
		for (let i = 0; i < detectedRelays.length; i++) {
			if (detectedRelays[i].serial === relaySerial) {
				currentState = detectedRelays[i].relay.getState(relayNumber)
				break
			}
		}
	} else {
		if (detectedRelays.length > 0) {
			logger('Error setting relay state: No USB relays have been initialized. Are you sure it is connected?', 'error')
		}
	}

	return currentState
}

function turnOffAllRelays() {
	//turns off every relay this listener manages so tally lights don't stay lit after we exit
	for (let i = 0; i < relay_groups.length; i++) {
		for (let j = 0; j < relay_groups[i].relays.length; j++) {
			let currentRelay = relay_groups[i].relays[j]
			try {
				relaySetState(currentRelay.relaySerial, currentRelay.relayNumber, false)
			} catch (error) {
				logger(`Error turning off relay ${currentRelay.relaySerial}:${currentRelay.relayNumber}: ${error}`, 'error')
			}
		}
	}
}

let shuttingDown = false

function shutdown(signal) {
	if (shuttingDown) return //a second signal shouldn't re-enter the teardown
	shuttingDown = true

	logger(`Received ${signal}. Shutting down.`, 'info')
	turnOffAllRelays()
	if (webServer) webServer.close()
	bonjour.destroy()
	process.exit(0)
}

//--- web interface -------------------------------------------------------------------------

const MAX_RELAYS_PER_BOARD = 8

//the board reports its channel count in the product string, ex. "USBRelay8"
function relayCountForBoard(board) {
	const match = /USBRelay(\d+)/i.exec(board.product || '')
	if (!match) return MAX_RELAYS_PER_BOARD
	return Math.min(parseInt(match[1], 10), MAX_RELAYS_PER_BOARD)
}

//a simulator entry is pushed in place of a descriptor when no hardware is present, so it has no path
function isSimulatedBoard(board) {
	return !board.path
}

//everything the web page renders, read fresh each poll
function getWebState() {
	requestDevices() //lands in time for one of the next polls, not this response

	const boards = detectedRelays.map((board) => {
		const simulated = isSimulatedBoard(board)
		const relayCount = simulated ? MAX_RELAYS_PER_BOARD : relayCountForBoard(board)
		const states = []

		for (let n = 1; n <= relayCount; n++) {
			if (simulated || !board.relay) {
				states.push(null)
				continue
			}
			try {
				states.push(board.relay.getState(n))
			} catch {
				states.push(null) //null is "could not read", which is not the same as off
			}
		}

		return {
			serial: board.serial || '',
			product: simulated ? 'Simulated relay (no hardware detected)' : board.product || 'USB relay',
			path: board.path || '',
			relayCount,
			simulated,
			states,
		}
	})

	return {
		boards,
		devices,
		busOptions: bus_options,
		deviceStates: device_states,
		server: { connected: serverConnected },
		config: {
			server_config,
			relay_groups,
		},
	}
}

function findBoard(serial) {
	return detectedRelays.find((board) => board.serial === serial && !isSimulatedBoard(board))
}

//pulses a relay and confirms the change by reading the board back, same contract as test-relays.js
async function pulseRelayForWeb(serial, relayNumber) {
	const board = findBoard(serial)
	if (!board) return { ok: false, error: `No board with serial ${serial}` }
	if (!Number.isInteger(relayNumber) || relayNumber < 1 || relayNumber > MAX_RELAYS_PER_BOARD) {
		return { ok: false, error: `Relay number must be 1-${MAX_RELAYS_PER_BOARD}` }
	}

	try {
		board.relay.setState(relayNumber, true)
		const whileOn = board.relay.getState(relayNumber)
		await sleep(1500)
		board.relay.setState(relayNumber, false)
		const after = board.relay.getState(relayNumber)

		return { ok: true, confirmed: whileOn === true && after === false, whileOn, after }
	} catch (error) {
		return { ok: false, error: error.message }
	}
}

function setRelayForWeb(serial, relayNumber, state) {
	const board = findBoard(serial)
	if (!board) return { ok: false, error: `No board with serial ${serial}` }

	try {
		board.relay.setState(relayNumber, state)
		return { ok: true, state: board.relay.getState(relayNumber) }
	} catch (error) {
		return { ok: false, error: error.message }
	}
}

//did the page change where we connect, as opposed to only which devices the relays follow?
function serverConnectionChanged(before, after) {
	return (
		String(before.ip || '') !== String(after.ip || '') ||
		String(before.port || '') !== String(after.port || '') ||
		Boolean(before.useMDNS) !== Boolean(after.useMDNS)
	)
}

//the page has already been validated by web.js; this applies it to the running listener
function applyConfigFromWeb(newConfig) {
	try {
		let previous = server_config
		server_config = newConfig.server_config
		relay_groups = newConfig.relay_groups
		saveConfig()

		if (serverConnectionChanged(previous, server_config)) {
			//reconnecting here is why the page no longer has to tell anyone to restart the
			//listener. Drop what the old server told us so the page cannot show its devices
			//against the new one's ids.
			logger('Tally Arbiter server connection changed. Reconnecting.', 'info')
			serverConnected = false
			devices = []
			device_states = []
			bus_options = []
			cleanupSocket()
			openSocket()
		} else if (socket && serverConnected) {
			//re-register so the server sees the new device assignments without a restart
			registerListenerClients()
		}

		logger('Configuration updated from the web interface.', 'info')
		return { ok: true }
	} catch (error) {
		logger(`Could not apply configuration from the web interface: ${error.message}`, 'error')
		return { ok: false, error: error.message }
	}
}

function startWebInterface() {
	const settings = configJson.web_ui || {}
	if (settings.enabled === false) {
		logger('Web interface disabled in config_relays.json.', 'info')
		return
	}

	webServer = startWebServer({
		port: settings.port || DEFAULT_WEB_PORT,
		host: settings.bind || '0.0.0.0',
		getState: getWebState,
		pulseRelay: pulseRelayForWeb,
		setRelay: setRelayForWeb,
		applyConfig: applyConfigFromWeb,
		logger,
	})
}

startUp()

//SIGTERM is what systemd, Docker, and most process managers send; SIGINT is Ctrl-C
process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
