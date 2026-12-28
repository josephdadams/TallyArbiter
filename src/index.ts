/* Tally Arbiter */

//Protocol, Network, Socket, Server libraries/variables
import fs from 'fs-extra'
import findPackageJson from 'find-package-json'
import path from 'path'
import express from 'express'
import compression from 'compression'
import { RateLimiterMemory } from 'rate-limiter-flexible'
import bodyParser from 'body-parser'
import http from 'http'
import dgram from 'dgram'
import socketio from 'socket.io'
import ioClient from 'socket.io-client'
import { BehaviorSubject } from 'rxjs'
import { default as dotenv } from 'dotenv'
dotenv.config()

import axios from 'axios'

//TypeScript models
import { TallyInput } from './sources/_Source'
import { CloudClient } from './_models/CloudClient'
import { FlashListenerClientResponse } from './_models/FlashListenerClientResponse'
import { MessageListenerClientResponse } from './_models/MessageListenerClientResponse'
import { ManageResponse } from './_models/ManageResponse'
import { LogItem } from './_models/LogItem'
import { Source } from './_models/Source'
import { SourceType } from './_models/SourceType'
import { SourceTypeDataFields } from './_models/SourceTypeDataFields'
import { BusOption } from './_models/BusOption'
import { DeviceSource } from './_models/DeviceSource'
import { DeviceAction } from './_models/DeviceAction'
import { Device } from './_models/Device'
import { CameraModels } from './_models/CameraModels'
import { AddressTallyData, DeviceTallyData, SourceTallyData } from './_models/TallyData'
import { OutputType } from './_models/OutputType'
import { TSLClient } from './_models/TSLClient'
import { OutputTypeDataFields } from './_models/OutputTypeDataFields'
import { ListenerClientConnect } from './_models/ListenerClientConnect'
import { Manage } from './_models/Manage'
import { Addresses } from './_models/Addresses'
import { CloudListenerSocketData } from './_models/CloudListenerSocketData'
import { CloudDestination } from './_models/CloudDestination'
import { CloudDestinationSocket } from './_models/CloudDestinationSocket'
import { ListenerClient } from './_models/ListenerClient'

//TypeScript globals
import { TallyInputs } from './_globals/TallyInputs'
import { PortsInUse } from './_globals/PortsInUse'
import { RegisteredNetworkDiscoveryServices } from './_globals/RegisteredNetworkDiscoveryServices'
import { Actions } from './_globals/Actions'

// Helpers
import { uuidv4 } from './_helpers/uuid'
import { buildDuplicateDevice, buildDuplicateDeviceAction } from './_helpers/duplicate'
import { logFilePath, Logs, serverLogger, tallyLogger } from './_helpers/logger'
import { getNetworkInterfaces } from './_helpers/networkInterfaces'
import { loadClassesFromFolder } from './_helpers/fileLoader'
import { UsePort } from './_decorators/UsesPort.decorator'
import { secondsToHms } from './_helpers/time'
import { currentConfig, getConfigRedacted, readConfig, SaveConfig, replaceConfig } from './_helpers/config'
import { validateConfig } from './_helpers/configValidator'
import { isChatEnabled } from './_helpers/chat'
import { isReassignAnimationEnabled } from './_helpers/reassignAnimation'
import { findReturningClient, handOverId, isSocketAlive, recallId, rememberId } from './_helpers/listenerIdentity'
import {
	checkForUpdatesNow,
	getUpdateStatus,
	isUpdateCheckEnabled,
	setUpdateCheckEnabled,
	startUpdateChecks,
	stopUpdateChecks,
} from './_helpers/updateCheck'
import {
	deleteEveryErrorReport,
	generateErrorReport,
	getErrorReport,
	getErrorReportsList,
	getUnreadErrorReportsList,
	markErrorReportAsRead,
	markErrorReportsAsRead,
} from './_helpers/errorReports'
import { DeviceState } from './_models/DeviceState'
import { VMixEmulator } from './_modules/VMix'
import { TSLListenerProvider } from './_modules/TSL'
import { MQTTService } from './_modules/MQTT'
import { ListenerProvider } from './_modules/_ListenerProvider'
import { InternalTestModeSource } from './sources/InternalTestMode'
import {
	authenticate,
	validateAccessToken,
	getUsersList,
	addUser,
	editUser,
	deleteUser,
	changeOwnPassword,
	usersWithDefaultPassword,
} from './_helpers/auth'
import { Config } from './_models/Config'
import { bonjour } from './_helpers/mdns'

const version = findPackageJson(__dirname).next()?.value?.version || 'unknown'
const uiVersion = findPackageJson(path.join(__dirname, '..', 'ui')).next()?.value?.version || 'unknown'
const devmode = process.argv.includes('--dev') || process.env.NODE_ENV === 'development'

// Declared up here, ahead of any code that can call logger(), and assigned further down
// where the http server exists. logger() emits log items to connected settings clients and
// has to tolerate being called before the socket server is up; a `typeof io` check cannot
// do that, because reading a const/let binding in its temporal dead zone throws a
// ReferenceError rather than yielding 'undefined'.
let io: socketio.Server

if (devmode) logger('TallyArbiter running in Development Mode.', 'info')

//Rate limiter configurations
const maxWrongAttemptsByIPperDay = 1000
const maxConsecutiveFailsByUsernameAndIP = 200
const maxPageRequestPerMinute = 1000
const limiterSlowBruteByIP = new RateLimiterMemory({
	keyPrefix: 'login_fail_ip_per_day',
	points: maxWrongAttemptsByIPperDay,
	duration: 60 * 60 * 24, // Store number for 1 day since first fail
	blockDuration: 60 * 60 * 24, // Block for 1 day
})
const limiterConsecutiveFailsByUsernameAndIP = new RateLimiterMemory({
	keyPrefix: 'login_fail_consecutive_username_and_ip',
	points: maxConsecutiveFailsByUsernameAndIP,
	duration: 60 * 60 * 24, // Store number for 1 day since first fail
	blockDuration: 60 * 60 * 2, // Block for 2 hours
})
const limiterServeUI = new RateLimiterMemory({
	keyPrefix: 'UI_serve',
	points: maxPageRequestPerMinute,
	duration: 60, // Store number for 1 minute
	blockDuration: 60 * 10, // Block for 10 minutes
})

//Tally Arbiter variables
var uiDistPath = path.join(__dirname, 'ui-dist')
if (!fs.existsSync(uiDistPath)) {
	uiDistPath = path.join(__dirname, '..', 'ui-dist')
}

//Imported Sentry lib (imported only if prod and enabled from config)
var Sentry: any = undefined

const listenPort: number = parseInt(process.env.PORT) || 4455
const app = express()
const httpServer = new http.Server(app)

io = new socketio.Server(httpServer, { allowEIO3: true })
const socketupdates_Settings: string[] = [
	'sources',
	'devices',
	'device_sources',
	'device_states',
	'listener_clients',
	'tsl_clients',
	'cloud_destinations',
	'bus_options',
	'cloud_keys',
	'cloud_clients',
	'PortsInUse',
	'networkDiscovery',
	'vmix_clients',
	'addresses',
]
const socketupdates_Producer: string[] = [
	'sources',
	'devices',
	'device_sources',
	'device_states',
	'listener_clients',
	'bus_options',
]
const socketupdates_Companion: string[] = [
	'sources',
	'devices',
	'device_sources',
	'device_states',
	'listener_clients',
	'tsl_clients',
	'cloud_destinations',
	'bus_options',
]

var listener_clients = [] //array of connected listener clients (web, python, relay, etc.)
let vMixEmulator: VMixEmulator
export let tslListenerProvider: TSLListenerProvider
let mqttService: MQTTService
let tsl_clients_interval: NodeJS.Timeout | null = null

var cloud_destinations: CloudDestination[] = [] //array of Tally Arbiter Cloud Destinations (host, port, key)
var cloud_destinations_sockets: CloudDestinationSocket[] = [] //array of actual socket connections
var cloud_keys: string[] = [] //array of Tally Arbiter Cloud Sources (key only)
var cloud_clients: CloudClient[] = [] //array of Tally Arbiter Cloud Clients that have connected with a key

var TestMode = false //if the system is in test mode or not
const SourceClients: Record<string, TallyInput> = {}

UsePort(listenPort, 'reserved')
UsePort(80, 'reserved')
UsePort(443, 'reserved')

const addresses = new BehaviorSubject<Addresses>({})
addresses.subscribe(() => {
	UpdateSockets('addresses')
})

PortsInUse.subscribe(() => {
	UpdateSockets('PortsInUse')
})

RegisteredNetworkDiscoveryServices.subscribe(() => {
	UpdateSockets('networkDiscovery')
})

var sources: Source[] = [] // the configured tally sources
export var devices: Device[] = [] // the configured tally devices
export var device_sources: DeviceSource[] = [] // the configured tally device-source mappings
var device_actions: DeviceAction[] = [] // the configured device output actions
export var currentDeviceTallyData: DeviceTallyData = {} // tally data (=bus array) per device id (linked busses taken into account)
var currentSourceTallyData: SourceTallyData = {} // tally data (=bus array) per device source id

function startUp() {
	loadClassesFromFolder('actions')
	loadClassesFromFolder('sources')
	loadConfig()
	initialSetup()
	WarnAboutDefaultPasswords()
	DeleteInactiveListenerClients()

	process.on('uncaughtException', (err: Error) => {
		if (!process.versions.hasOwnProperty('electron')) {
			generateAndSendErrorReport(err)
		}
	})

	process.on('SIGINT', () => {
		shutdown().finally(() => process.exit(0))
	})

	process.on('SIGTERM', () => {
		shutdown().finally(() => process.exit(0))
	})
}

//Sentry Monitoring Setup
if (process.env.SENTRY_ENABLED && !devmode && currentConfig.remoteErrorReporting == true) {
	import('@sentry/node').then((ImportedSentry) => {
		Sentry = ImportedSentry
		Sentry.init({
			dsn: process.env.SENTRY_DSN,
			tracesSampleRate: 1.0,
			release: 'TallyArbiter@' + process.env.npm_package_version,
			environment: 'production',
		})
	})
}

//sets up the REST API and GUI pages and starts the Express server that will listen for incoming requests
function initialSetup() {
	logger('Setting up the Main HTTP Server.', 'info-quiet')

	app.disable('x-powered-by')
	app.use(bodyParser.json({ type: 'application/json' }))
	app.use(compression())

	// --------------------
	// Health + Version
	// --------------------

	app.get('/health', (req, res) => {
		res.status(200).send('ok')
	})

	app.get('/version', (req, res) => {
		const updateStatus = getUpdateStatus()
		res.json({
			version: process.env.APP_VERSION || version || 'dev',
			latestVersion: updateStatus.latestVersion,
			updateAvailable: updateStatus.updateAvailable,
		})
	})

	// --------------------
	// UI routes
	// --------------------

	//about the author, this program, etc.
	app.get('/', (req, res) => {
		limiterServeUI
			.consume(req.ip)
			.then((data) => {
				res.sendFile('index.html', { root: uiDistPath })
			})
			.catch((data) => {
				res.status(429).send('Too Many Requests')
			})
	})

	//serve up any files in the ui-dist folder
	app.use(express.static(uiDistPath))

	//404 catch-all
	app.use((req, res) => {
		res.status(404).send({ error: true, url: req.originalUrl + ' not found.' })
	})

	logger('Main HTTP Server Complete.', 'info-quiet')

	bonjour.publish({
		name: 'tallyarbiter-' + (currentConfig['uuid'] || 'unknown'),
		type: 'tally-arbiter',
		port: 4455,
		txt: {
			version: version,
			uuid: currentConfig['uuid'] || 'unknown',
		},
	})
	logger('TallyArbiter advertised over MDNS.', 'info-quiet')

	logger('Starting socket.IO Setup.', 'info-quiet')

	let tmpSocketAccessTokens: string[] = []
	io.sockets.on('connection', (socket) => {
		const ipAddr = socket.handshake.address

		//tell every socket up front whether chat is available on this server, so the
		//tally/producer pages can hide it and listener clients know not to offer it
		socket.emit('chat_enabled', isChatEnabled(currentConfig))

		//an event of its own rather than another argument on 'reassign': the Python
		//listeners already in use would fail on an argument they do not expect
		socket.emit('reassign_animation_enabled', isReassignAnimationEnabled(currentConfig))

		//the About page renders this, and the navbar badge is on every screen, so it
		//goes out with the connection rather than waiting to be asked for
		socket.emit('update_status', getUpdateStatus())

		const requireRole = (role: string) => {
			return new Promise((resolve, reject) => {
				if (typeof tmpSocketAccessTokens[socket.id] === 'undefined') {
					let error_msg = 'Access token required. Please login to use this feature.'
					socket.emit('error', error_msg)
					reject(error_msg)
					return
				}
				let access_token = tmpSocketAccessTokens[socket.id]
				validateAccessToken(access_token)
					.then((user) => {
						if (user.mustChangePassword) {
							//the account is still on the password it shipped with; the only thing
							//it can do is set a real one
							let error_msg = 'You must change your password before you can use this feature.'
							socket.emit('error', error_msg)
							socket.emit('must_change_password')
							reject(error_msg)
							return
						}
						if (user.roles.split(';').includes(role) || user.roles.split(';').includes('admin')) {
							resolve(user)
						} else {
							let error_msg = 'Access denied. You are not authorized to do this.'
							socket.emit('error', error_msg)
							reject(error_msg)
						}
					})
					.catch((err) => {
						//the client's own copy of the token decoded fine and looked unexpired, so its
						//login guard let it through -- only the server can catch a signature it no longer
						//recognizes (an expired token, or one signed before a config/key reset). Without
						//a distinct signal here, the client has no way to tell this apart from a transient
						//error, and screens gated on this (e.g. settings) are left waiting forever.
						socket.emit('error', err.message)
						socket.emit('invalid_access_token')
						reject(err.message)
					})
			})
		}

		//The listener_reassign* events below are the listener -> server half of a
		//reassignment: the server emits 'reassign' down to a listener client, the client
		//rewrites its own config, and then confirms with one of these events, which is what
		//actually commits the change here. Listener clients are headless devices (relay and
		//GPO boxes, ESP32 tallies, the tally web page) that never log in, so a role check can
		//only ever reject them -- and a rejected confirmation leaves the listener following a
		//device the server has no record of. Authorize them by socket identity instead: a
		//socket that has registered at least one listener client may confirm a reassignment,
		//and the handlers themselves only ever touch entries whose socketId is this socket's,
		//so one listener can never reassign another's clients.
		const requireListenerClient = () => {
			return new Promise<void>((resolve, reject) => {
				if (listener_clients.some((listenerClient) => listenerClient.socketId === socket.id)) {
					resolve()
					return
				}
				let error_msg = 'No listener clients are registered on this connection.'
				socket.emit('error', error_msg)
				reject(error_msg)
			})
		}

		socket.on('login', (username: string, password: string) => {
			authenticate(username, password)
				.then((result) => {
					socket.emit('login_response', { loginOk: true, message: '', accessToken: result.access_token })
				})
				.catch((error) => {
					logger(`User ${username} (ip addr ${ipAddr}) has attempted a login (${error})`)
					//wrong credentials
					Promise.all([
						limiterConsecutiveFailsByUsernameAndIP.consume(`${username}_${ipAddr}`),
						limiterSlowBruteByIP.consume(ipAddr),
					])
						.then((values) => {
							//rate limits not exceeded
							let points = values[0].remainingPoints
							let message = 'Wrong username or password!'
							if (points < 10) {
								message += ' Remaining attemps:' + points
							}
							socket.emit('login_response', { loginOk: false, message: message, access_token: '' })
						})
						.catch((error) => {
							//rate limits exceeded
							let retrySecs = 1
							try {
								retrySecs = Math.round(error.msBeforeNext / 1000) || 1
							} catch (e) {
								retrySecs = Math.round(error[0].msBeforeNext / 1000) || 1
							}
							socket.emit('login_response', {
								loginOk: false,
								message: 'Too many attemps! Please try ' + secondsToHms(retrySecs) + ' later.',
								access_token: '',
							})
						})
				})
		})

		socket.on('access_token', (access_token: string) => {
			tmpSocketAccessTokens[socket.id] = access_token
		})

		//deliberately not behind requireRole: an account flagged mustChangePassword is
		//blocked from everything else, so this has to stay reachable. the username comes
		//from the token rather than the client so nobody can rotate someone else's password.
		socket.on('change_password', (current_password: string, new_password: string) => {
			const access_token = tmpSocketAccessTokens[socket.id]
			if (typeof access_token === 'undefined') {
				socket.emit('change_password_response', {
					changeOk: false,
					message: 'Access token required. Please login again.',
					accessToken: '',
				})
				return
			}
			validateAccessToken(access_token)
				.then((user) => {
					return changeOwnPassword(user.username, current_password, new_password).then(() => {
						//the old token still carries mustChangePassword, so hand back a fresh one
						return authenticate(user.username, new_password).then((result) => {
							WarnAboutDefaultPasswords()
							socket.emit('change_password_response', {
								changeOk: true,
								message: '',
								accessToken: result.access_token,
							})
						})
					})
				})
				.catch((error) => {
					logger(`User (ip addr ${ipAddr}) failed to change their password (${error.message || error})`)
					socket.emit('change_password_response', {
						changeOk: false,
						message: error.message || 'Could not change the password.',
						accessToken: '',
					})
				})
		})

		socket.on('version', () => {
			socket.emit('version', version)
		})

		socket.on('uiVersion', () => {
			socket.emit('uiVersion', uiVersion)
		})

		socket.on('externalAddress', () => {
			socket.emit('externalAddress', currentConfig.externalAddress)
		})

		/*socket.on('get_remote_error_opt', () => {
			socket.emit('get_', currentConfig.remoteErrorReporting);
		})*/

		socket.on('interfaces', () => {
			socket.emit('interfaces', getNetworkInterfaces())
		})

		socket.on('sources', () => {
			// sends the configured Sources to the socket
			socket.emit('sources', getSources())
		})

		socket.on('devices', () => {
			// sends the configured Devices to the socket
			socket.emit('devices', devices)
		})

		socket.on('device_sources', () => {
			// sends the configured Device Sources to the socket
			socket.emit('device_sources', device_sources)
		})

		socket.on('device_actions', () => {
			// sends the configured Device Actions to the socket
			socket.emit('device_actions', device_actions)
		})

		socket.on('bus_options', () => {
			// sends the Bus Options (preview, program) to the socket
			socket.emit('bus_options', currentConfig.bus_options)
		})

		socket.on('listenerclient_connect', function (obj: ListenerClientConnect) {
			/*
			This is the new listener client API, all clients should connect and send a JSON object with these properties:
			deviceId
			internalId (string used internally in your software, passed as parameter on flash and reassign). This is optional. If you don't pass this, it will be assigned to the id used internally by TallyArbiter
				Together with listenerType it also identifies the client, so that it keeps its id when it reconnects. Send the same pair every time, and make it unique to the client.
			listenerType (string to be displayed)
			canBeReassigned (bool)
			canBeFlashed (bool)
			supportsChat (bool)
			*/

			try {
				if (typeof obj !== 'object' || obj === null) {
					logger(`Received JSON object: ${obj}`, 'info-quiet') //Log the raw JSON to console
					obj = JSON.parse(String(obj)) //Re-parse JSON
				}
				if (typeof obj !== 'object' || obj === null) {
					throw new Error('Invalid listenerclient_connect payload')
				}
			} catch (e) {
				logger(`Invalid listenerclient_connect payload: ${e}`, 'error')
				return
			}

			let deviceId = obj.deviceId
			let device = GetDeviceByDeviceId(deviceId)
			let oldDeviceId = null

			//`!device` is the check that used to read `device.id === 'unassigned'`, back when a
			//missing device came back as a stand-in carrying that id rather than as undefined.
			if (deviceId === 'null' || !device) {
				if (devices.length > 0) {
					oldDeviceId = deviceId
					deviceId = devices[0].id
					socket.emit('error', 'Invalid Device Id specified. Reassigning to the first Device on the server.')
				} else {
					//send error state
					socket.emit('error', 'No Devices are configured in Tally Arbiter.')
				}
			}

			let listenerType = obj.listenerType ? obj.listenerType : 'client'
			let canBeReassigned = obj.canBeReassigned ? obj.canBeReassigned : false
			let canBeFlashed = obj.canBeFlashed ? obj.canBeFlashed : false
			let supportsChat = obj.supportsChat ? obj.supportsChat : false

			socket.join('device-' + deviceId)
			let deviceName = GetDeviceNameByDeviceId(deviceId)
			logger(`Listener Client Connected. Type: ${listenerType} Device: ${deviceName}`, 'info')

			let ipAddress = socket.handshake.address
			let datetimeConnected = new Date().getTime()
			let clientId = AddListenerClient(
				socket.id,
				deviceId,
				obj.internalId,
				listenerType,
				ipAddress,
				datetimeConnected,
				canBeReassigned,
				canBeFlashed,
				supportsChat,
			)

			//room membership tracks the client's own capability, not the server-wide
			//switch: the room also carries operational notices, and keeping membership
			//stable means flipping chat back on takes effect without a reconnect.
			//Chat itself is blocked at the ingress points instead.
			if (supportsChat) {
				socket.join('messaging')
			} else {
				socket.leave('messaging')
			}

			//re-state the server-wide switch now that the client has declared it supports
			//chat, so a listener client is never told chat is available when it isn't
			socket.emit('chat_enabled', isChatEnabled(currentConfig))

			socket.emit('bus_options', currentConfig.bus_options)
			socket.emit('devices', devices)
			socket.emit('device_states', getDeviceStates(deviceId))

			if (oldDeviceId !== null) {
				//sends a reassign command to officially reassign the listener client to the new device ID since the first one was invalid
				ReassignListenerClient(clientId, oldDeviceId, deviceId)
			}
		})

		socket.on('device_states', (deviceId: string) => {
			socket.emit('device_states', getDeviceStates(deviceId))
		})

		socket.on('settings', () => {
			requireRole('settings')
				.then((user) => {
					socket.join('settings')
					socket.join('messaging')
					socket.emit(
						'initialdata',
						getSourceTypes(),
						getSourceTypeDataFields(),
						addresses.value,
						getOutputTypes(),
						getOutputTypeDataFields(),
						currentConfig.bus_options,
						getSources(),
						devices,
						CameraModels,
						device_sources,
						device_actions,
						getDeviceStates(),
						tslListenerProvider.tsl_clients,
						cloud_destinations,
						cloud_keys,
						cloud_clients,
					)
					socket.emit('listener_clients', listener_clients)
					socket.emit('logs', Logs)
					socket.emit('PortsInUse', PortsInUse.value)
					socket.emit('networkDiscovery', RegisteredNetworkDiscoveryServices.value)
					socket.emit('tslclients_1secupdate', currentConfig.tsl_clients_1secupdate)
					socket.emit('chat_enabled', isChatEnabled(currentConfig))
				})
				.catch((e) => {
					console.error(e)
				})
		})

		socket.on('producer', () => {
			requireRole('producer')
				.then((user) => {
					socket.join('producer')
					socket.join('messaging')
					socket.emit('sources', getSources())
					socket.emit('devices', devices)
					socket.emit('bus_options', currentConfig.bus_options)
					socket.emit('listener_clients', listener_clients)
					socket.emit('device_states', getDeviceStates())
				})
				.catch((e) => {
					console.error(e)
				})
		})

		socket.on('companion', () => {
			requireRole('producer')
				.then((user) => {
					socket.join('companion')
					socket.emit('sources', getSources())
					socket.emit('devices', devices)
					socket.emit('bus_options', currentConfig.bus_options)
					socket.emit('device_sources', device_sources)
					socket.emit('device_states', getDeviceStates())
					socket.emit('listener_clients', listener_clients)
					socket.emit('tsl_clients', tslListenerProvider.tsl_clients)
					socket.emit('cloud_destinations', cloud_destinations)
				})
				.catch((e) => {
					console.error(e)
				})
		})

		socket.on('flash', (clientId) => {
			requireRole('producer')
				.then((user) => {
					FlashListenerClient(clientId)
				})
				.catch((e) => {
					console.error(e)
				})
		})

		socket.on(
			'messaging_client',
			(
				clientId: {
					relayGroupId?: string
					gpoGroupId?: string
				},
				type: string,
				socketid: string,
				message: string,
			) => {
				requireRole('producer')
					.then((user) => {
						MessageListenerClient(clientId, type, socketid, message)
					})
					.catch((e) => {
						console.error(e)
					})
			},
		)

		socket.on('reassign', (clientId: string, oldDeviceId: string, deviceId: string) => {
			requireRole('producer')
				.then((user) => {
					ReassignListenerClient(clientId, oldDeviceId, deviceId)
				})
				.catch((e) => {
					console.error(e)
				})
		})

		socket.on('listener_reassign', (oldDeviceId: string, deviceId: string) => {
			requireListenerClient()
				.then(() => {
					socket.leave('device-' + oldDeviceId)
					socket.join('device-' + deviceId)

					// A socket can host more than one listener client -- the relay listener
					// registers one entry per relay group, which is why the sibling
					// listener_reassign_relay handler below also matches on internalId. So
					// socketId alone does not say which client is being reassigned, and
					// stopping at the first match would move whichever one happens to sit
					// earliest in the array. oldDeviceId is the discriminator the caller
					// already supplies: reassign every client on this socket that is
					// actually pointing at it, and do not break early.
					for (let i = 0; i < listener_clients.length; i++) {
						if (listener_clients[i].socketId === socket.id && listener_clients[i].deviceId === oldDeviceId) {
							listener_clients[i].deviceId = deviceId
							listener_clients[i].inactive = false
						}
					}

					let oldDeviceName = GetDeviceNameByDeviceId(oldDeviceId)
					let deviceName = GetDeviceNameByDeviceId(deviceId)

					logger(`Listener Client reassigned from ${oldDeviceName} to ${deviceName}`, 'info')
					UpdateSockets('listener_clients')
					UpdateCloud('listener_clients')
					socket.emit('device_states', getDeviceStates())
				})
				.catch((e) => {
					console.error(e)
				})
		})

		socket.on('listener_reassign_relay', (relayGroupId, oldDeviceId, deviceId) => {
			requireListenerClient()
				.then(() => {
					let canRemove = true
					for (let i = 0; i < listener_clients.length; i++) {
						if (listener_clients[i].socketId === socket.id) {
							if (listener_clients[i].deviceId === oldDeviceId) {
								if (listener_clients[i].internalId !== relayGroupId) {
									canRemove = false
									break
								}
							}
						}
					}
					if (canRemove) {
						//no other relay groups on this socket are using the old device ID, so we can safely leave that room
						socket.leave('device-' + oldDeviceId)
					}

					socket.join('device-' + deviceId)

					for (let i = 0; i < listener_clients.length; i++) {
						if (listener_clients[i].socketId === socket.id) {
							if (listener_clients[i].internalId === relayGroupId) {
								listener_clients[i].deviceId = deviceId
							}
						}
					}

					let oldDeviceName = GetDeviceNameByDeviceId(oldDeviceId)
					let deviceName = GetDeviceNameByDeviceId(deviceId)

					logger(`Listener Client reassigned from ${oldDeviceName} to ${deviceName}`, 'info')
					UpdateSockets('listener_clients')
					UpdateCloud('listener_clients')
					socket.emit('device_states', getDeviceStates())
				})
				.catch((e) => {
					console.error(e)
				})
		})

		socket.on('listener_reassign_gpo', (gpoGroupId, oldDeviceId, deviceId) => {
			requireListenerClient()
				.then(() => {
					let canRemove = true
					for (let i = 0; i < listener_clients.length; i++) {
						if (listener_clients[i].socketId === socket.id) {
							if (listener_clients[i].deviceId === oldDeviceId) {
								if (listener_clients[i].internalId !== gpoGroupId) {
									canRemove = false
									break
								}
							}
						}
					}
					if (canRemove) {
						//no other gpo groups on this socket are using the old device ID, so we can safely leave that room
						socket.leave('device-' + oldDeviceId)
					}

					socket.join('device-' + deviceId)

					for (let i = 0; i < listener_clients.length; i++) {
						if (listener_clients[i].socketId === socket.id) {
							if (listener_clients[i].internalId === gpoGroupId) {
								listener_clients[i].deviceId = deviceId
							}
						}
					}

					let oldDeviceName = GetDeviceNameByDeviceId(oldDeviceId)
					let deviceName = GetDeviceNameByDeviceId(deviceId)

					logger(`Listener Client reassigned from ${oldDeviceName} to ${deviceName}`, 'info')
					UpdateSockets('listener_clients')
					UpdateCloud('listener_clients')
				})
				.catch((e) => {
					console.error(e)
				})
		})

		socket.on('listener_reassign_object', (reassignObj) => {
			requireListenerClient()
				.then(() => {
					socket.leave('device-' + reassignObj.oldDeviceId)
					socket.join('device-' + reassignObj.newDeviceId)

					//scoped to this socket's own clients, same as the other confirmations. A
					//socket can host more than one listener client, so oldDeviceId is used as the
					//discriminator where it matches; taking the first entry on the socket would
					//otherwise move whichever one happens to sit earliest in the array. If nothing
					//on this socket is pointing at the old device (the server reassigns a client
					//away from an invalid device id at registration, so its entry already carries
					//the new one), fall back to the single-client behaviour.
					let reassigned = false
					for (let i = 0; i < listener_clients.length; i++) {
						if (
							listener_clients[i].socketId === socket.id &&
							listener_clients[i].deviceId === reassignObj.oldDeviceId
						) {
							listener_clients[i].deviceId = reassignObj.newDeviceId
							listener_clients[i].inactive = false
							reassigned = true
						}
					}

					if (!reassigned) {
						for (let i = 0; i < listener_clients.length; i++) {
							if (listener_clients[i].socketId === socket.id) {
								listener_clients[i].deviceId = reassignObj.newDeviceId
								listener_clients[i].inactive = false
								break
							}
						}
					}

					let oldDeviceName = GetDeviceNameByDeviceId(reassignObj.oldDeviceId)
					let deviceName = GetDeviceNameByDeviceId(reassignObj.newDeviceId)

					logger(`Listener Client reassigned from ${oldDeviceName} to ${deviceName}`, 'info')
					UpdateSockets('listener_clients')
					UpdateCloud('listener_clients')
					socket.emit('device_states', getDeviceStates())
				})
				.catch((e) => {
					console.error(e)
				})
		})

		socket.on('listener_delete', (clientId) => {
			// emitted by the Settings page when an inactive client is being removed manually
			requireRole('settings:listeners')
				.then((user) => {
					for (let i = listener_clients.length - 1; i >= 0; i--) {
						if (listener_clients[i].id === clientId) {
							logger(`Inactive Client removed: ${listener_clients[i].id}`, 'info')
							listener_clients.splice(i, 1)
							break
						}
					}
					UpdateSockets('listener_clients')
					UpdateCloud('listener_clients')
				})
				.catch((e) => {
					console.error(e)
				})
		})

		socket.on('cloud_destination_reconnect', (cloudDestinationId) => {
			StartCloudDestination(cloudDestinationId)
		})

		socket.on('cloud_destination_disconnect', (cloudDestinationId) => {
			StopCloudDestination(cloudDestinationId)
		})

		socket.on('cloud_client', (key) => {
			let ipAddress = socket.handshake.address

			if (cloud_keys.includes(key)) {
				let datetimeConnected = new Date().getTime()
				logger(`Cloud Client Connected: ${ipAddress}`, 'info')
				AddCloudClient(socket.id, key, ipAddress, datetimeConnected)
			} else {
				socket.emit('invalidkey')
				logger(`Cloud Client ${ipAddress} attempted connection with an invalid key: ${key}`, 'info')
				socket.disconnect()
			}
		})

		socket.on('cloud_sources', (key, data) => {
			let cloudClientId = GetCloudClientBySocketId(socket.id).id

			//loop through the received array and if an item in the array isn't already in the sources array, add it, and attach the cloud ID as a property
			if (cloud_keys.includes(key)) {
				for (let i = 0; i < data.length; i++) {
					let found = false

					for (let j = 0; j < sources.length; j++) {
						if (data[i].id === sources[j].id) {
							found = true
							sources[j].sourceTypeId = data[i].sourceTypeId
							sources[j].name = data[i].name
							sources[j].connected = data[i].connected
							sources[j].cloudConnection = true
							sources[j].cloudClientId = cloudClientId
							break
						}
					}

					if (!found) {
						data[i].cloudConnection = true
						data[i].cloudClientId = cloudClientId
						sources.push(data[i])
					}
				}

				for (let i = 0; i < sources.length; i++) {
					let found = false

					if (sources[i].cloudClientId === cloudClientId) {
						for (let j = 0; j < data.length; j++) {
							if (sources[i].id === data[j].id) {
								found = true
								break
							}
						}

						if (!found) {
							//the client was deleted on the local source, so we should delete it here as well
							sources.splice(i, 1)
							i--
						}
					}
				}

				UpdateSockets('sources')
			} else {
				socket.emit('invalidkey')
				socket.disconnect()
			}
		})

		socket.on('cloud_devices', (key, data) => {
			let cloudClientId = GetCloudClientBySocketId(socket.id).id

			//loop through the received array and if an item in the array isn't already in the devices array, add it, and attach the cloud ID as a property
			if (cloud_keys.includes(key)) {
				for (let i = 0; i < data.length; i++) {
					let found = false

					for (let j = 0; j < devices.length; j++) {
						if (data[i].id === devices[j].id) {
							found = true
							devices[j].name = data[i].name
							devices[j].description = data[i].description
							devices[j].tslAddress = data[i].tslAddress
							devices[j].enabled = data[i].enabled
							devices[j].cloudConnection = true
							devices[j].cloudClientId = cloudClientId
							break
						}
					}

					if (!found) {
						data[i].cloudConnection = true
						data[i].cloudClientId = cloudClientId
						devices.push(data[i])
					}
				}

				for (let i = 0; i < devices.length; i++) {
					let found = false

					if (devices[i].cloudClientId === cloudClientId) {
						for (let j = 0; j < data.length; j++) {
							if (devices[i].id === data[j].id) {
								found = true
								break
							}
						}

						if (!found) {
							//the client was deleted on the local source, so we should delete it here as well
							devices.splice(i, 1)
							i--
						}
					}
				}

				UpdateSockets('devices')
			} else {
				socket.emit('invalidkey')
				socket.disconnect()
			}
		})

		socket.on('cloud_device_sources', (key, data) => {
			let cloudClientId = GetCloudClientBySocketId(socket.id).id

			//loop through the received array and if an item in the array isn't already in the device sources array, add it, and attach the cloud ID as a property
			if (cloud_keys.includes(key)) {
				for (let i = 0; i < data.length; i++) {
					let found = false

					for (let j = 0; j < device_sources.length; j++) {
						if (data[i].id === device_sources[j].id) {
							found = true
							break
						}
					}

					if (!found) {
						data[i].cloudConnection = true
						data[i].cloudClientId = cloudClientId
						device_sources.push(data[i])
					}
				}

				for (let i = 0; i < device_sources.length; i++) {
					let found = false

					if (device_sources[i].cloudClientId === cloudClientId) {
						for (let j = 0; j < data.length; j++) {
							if (device_sources[i].id === data[j].id) {
								found = true
								break
							}
						}

						if (!found) {
							//the client was deleted on the local source, so we should delete it here as well
							device_sources.splice(i, 1)
							i--
						}
					}
				}
			} else {
				socket.emit('invalidkey')
				socket.disconnect()
			}
		})

		socket.on('cloud_listeners', (key: string, data: CloudListenerSocketData[]) => {
			let cloudClientId = GetCloudClientBySocketId(socket.id).id

			//loop through the received array and if an item in the array isn't already in the listener_clients array, add it, and attach the cloud ID as a property
			if (cloud_keys.includes(key)) {
				for (let i = 0; i < data.length; i++) {
					let found = false

					for (let j = 0; j < listener_clients.length; j++) {
						if (data[i].id === listener_clients[j].id) {
							found = true
							listener_clients[j].socketId = data[i].socketId
							listener_clients[j].deviceId = data[i].deviceId
							listener_clients[j].internalId = data[i].id
							listener_clients[j].listenerType = data[i].listenerType
							listener_clients[j].ipAddress = data[i].ipAddress
							listener_clients[j].datetimeConnected = data[i].datetimeConnected
							listener_clients[j].inactive = data[i].inactive
							listener_clients[j].cloudConnection = true
							listener_clients[j].cloudClientId = cloudClientId
							break
						}
					}

					if (!found) {
						data[i].cloudConnection = true
						data[i].cloudClientId = cloudClientId
						listener_clients.push(data[i])
					}
				}

				for (let i = 0; i < listener_clients.length; i++) {
					let found = false

					if (listener_clients[i].cloudClientId === cloudClientId) {
						for (let j = 0; j < data.length; j++) {
							if (listener_clients[i].id === data[j].id) {
								found = true
								break
							}
						}

						if (!found) {
							//the client was deleted on the local source, so we should delete it here as well
							listener_clients.splice(i, 1)
							i--
						}
					}
				}

				UpdateSockets('listener_clients')
			} else {
				socket.emit('invalidkey')
				socket.disconnect()
			}
		})

		socket.on('cloud_data', (key: string, sourceId: string, tallyObj: SourceTallyData) => {
			if (cloud_keys.includes(key)) {
				let cloudClientId = GetCloudClientBySocketId(socket.id)?.id
				let source = GetSourceBySourceId(sourceId)

				if (cloudClientId && source && source.cloudClientId === cloudClientId) {
					processSourceTallyData(sourceId, tallyObj)
				} else {
					logger(
						`Cloud Client (key: ${key}) attempted to send tally data for a source it does not own: ${sourceId}`,
						'info',
					)
				}
			} else {
				socket.emit('invalidkey')
				socket.disconnect()
			}
		})

		socket.on('manage', (arbiterObj: Manage) => {
			requireRole('settings')
				.then((user) => {
					TallyArbiter_Manage(arbiterObj, tmpSocketAccessTokens[socket.id]).then((response) => {
						io.to('settings').emit('manage_response', response)
					})
				})
				.catch((e) => {
					console.error(e)
				})
		})

		socket.on('reconnect_source', (sourceId: string) => {
			SourceClients[sourceId]?.reconnect()
		})

		socket.on('listener_clients', () => {
			socket.emit('listener_clients', listener_clients)
		})

		socket.on('tsl_clients', () => {
			socket.emit('tsl_clients', tslListenerProvider.tsl_clients)
		})

		socket.on('cloud_destinations', () => {
			socket.emit('cloud_destinations', cloud_destinations)
		})

		socket.on('cloud_keys', () => {
			socket.emit('cloud_keys', cloud_keys)
		})

		socket.on('cloud_clients', () => {
			socket.emit('cloud_clients', cloud_clients)
		})

		socket.on('testmode', (value: boolean, interval?: number) => {
			requireRole('settings:testing')
				.then((user) => {
					ToggleTestMode(value, interval)
				})
				.catch((err) => {
					logger(err, 'error')
				})
		})

		socket.on('tslclients_1secupdate', (value: boolean) => {
			requireRole('settings:listeners')
				.then((user) => {
					currentConfig.tsl_clients_1secupdate = value
					SaveConfig()
					TSLClients_1SecUpdate(value)
				})
				.catch((err) => {
					logger(err, 'error')
				})
		})

		socket.on('chat_enabled', (value: boolean) => {
			requireRole('settings:listeners')
				.then((user) => {
					currentConfig.chat_enabled = value === true
					SaveConfig()
					//everyone needs to know, not just the settings page that flipped it:
					//tally/producer pages hide the chat UI off the back of this
					io.emit('chat_enabled', isChatEnabled(currentConfig))
					logger(`Chat has been ${isChatEnabled(currentConfig) ? 'enabled' : 'disabled'}.`, 'info')
				})
				.catch((err) => {
					logger(err, 'error')
				})
		})

		socket.on('reassign_animation_enabled', (value: boolean) => {
			requireRole('settings:listeners')
				.then((user) => {
					currentConfig.reassign_animation_enabled = value === true
					SaveConfig()
					const enabled = isReassignAnimationEnabled(currentConfig)
					io.emit('reassign_animation_enabled', enabled)
					logger(`The listener reassign animation has been ${enabled ? 'enabled' : 'disabled'}.`, 'info')
				})
				.catch((err) => {
					logger(err, 'error')
				})
		})

		socket.on('update_status', () => {
			socket.emit('update_status', getUpdateStatus())
		})

		socket.on('check_for_updates', () => {
			requireRole('settings:config')
				.then(() => {
					//result reaches every client through the status emitter, so nothing to do here
					checkForUpdatesNow()
				})
				.catch((err) => {
					logger(err, 'error')
				})
		})

		socket.on('update_check_enabled', (value: boolean) => {
			requireRole('settings:config')
				.then(() => {
					currentConfig.update_check_enabled = value === true
					SaveConfig()
					setUpdateCheckEnabled(isUpdateCheckEnabled(currentConfig))
					logger(
						`Automatic update checks have been ${isUpdateCheckEnabled(currentConfig) ? 'enabled' : 'disabled'}.`,
						'info',
					)
				})
				.catch((err) => {
					logger(err, 'error')
				})
		})

		socket.on('messaging', (type: string, message: string) => {
			//this handler is unauthenticated by design (any tally client can chat), so the
			//server-wide switch has to be enforced here or the toggle would be cosmetic
			if (!isChatEnabled(currentConfig)) {
				logger(`Chat message from ${ipAddr} rejected: chat is disabled on this server.`, 'info-quiet')
				socket.emit('error', 'Chat is disabled on this server.')
				return
			}
			SendMessage(type, socket.id, message)
		})

		socket.on('get_error_reports', () => {
			socket.emit('error_reports', getErrorReportsList())
		})

		socket.on('get_unread_error_reports', () => {
			requireRole('admin')
				.then((user) => {
					socket.emit('unread_error_reports', getUnreadErrorReportsList())
				})
				.catch((err) => {
					logger(err, 'error')
				})
		})

		socket.on('get_error_report', (errorReportId: string) => {
			requireRole('admin')
				.then((user) => {
					markErrorReportAsRead(errorReportId)
					socket.emit('error_report', getErrorReport(errorReportId))
				})
				.catch((err) => {
					logger(err, 'error')
				})
		})

		socket.on('mark_error_reports_as_read', () => {
			requireRole('admin')
				.then((user) => {
					markErrorReportsAsRead()
				})
				.catch((err) => {
					logger(err, 'error')
				})
		})

		socket.on('delete_every_error_report', () => {
			requireRole('admin')
				.then((user) => {
					deleteEveryErrorReport()
				})
				.catch((err) => {
					logger(err, 'error')
				})
		})

		socket.on('users', () => {
			requireRole('settings:users')
				.then((user) => {
					socket.emit('users', getUsersList())
				})
				.catch((err) => {
					logger(err, 'error')
				})
		})

		socket.on('default_password_users', () => {
			requireRole('settings:users')
				.then((user) => {
					socket.emit('default_password_users', defaultPasswordUsers)
				})
				.catch((err) => {
					logger(err, 'error')
				})
		})

		socket.on('get_config', () => {
			requireRole('settings:config')
				.then((user) => {
					socket.emit('config', currentConfig)
				})
				.catch((err) => {
					logger(err, 'error')
				})
		})

		socket.on('set_config', (config: Config) => {
			requireRole('settings:config')
				.then((user) => {
					validateConfig(config)
						.then((config) => {
							replaceConfig(config)
							// Update MQTT service if config changed
							if (mqttService && config.mqtt) {
								mqttService.updateConfig(config.mqtt)
							}
						})
						.catch((error) => {
							socket.emit('error', 'Config is not valid')
						})
				})
				.catch((err) => {
					logger(err, 'error')
				})
		})

		socket.on('disconnect', () => {
			// emitted when any socket.io client disconnects from the server
			DeactivateListenerClient(socket.id)
			CheckCloudClients(socket.id)
			delete tmpSocketAccessTokens[socket.id]
		})

		socket.on('remote_error_opt', (optStatus: boolean) => {
			currentConfig.remoteErrorReporting = optStatus
			SaveConfig()
			socket.emit('remote_error_opt', currentConfig.remoteErrorReporting)
		})
	})

	logger('Socket.IO Setup Complete.', 'info-quiet')

	logger('Starting Listener Providers.', 'info-quiet')

	vMixEmulator = new VMixEmulator()
	tslListenerProvider = new TSLListenerProvider()

	const providers = [vMixEmulator, tslListenerProvider]
	for (const provider of providers as ListenerProvider[]) {
		//vMix/TSL listener providers can originate chat too, so they get the same gate
		provider.on('chatMessage', (type, socketId, message) => {
			if (!isChatEnabled(currentConfig)) return
			SendMessage(type, socketId, message)
		})
		provider.on('updateSockets', (type) => {
			UpdateSockets(type)
			UpdateCloud(type)
		})
		provider.start()
	}

	// Initialize MQTT service
	mqttService = new MQTTService()
	if (currentConfig.mqtt && currentConfig.mqtt.enabled) {
		mqttService.start(currentConfig.mqtt)
	}

	if (cloud_destinations.length > 0) {
		logger(`Initiating ${cloud_destinations.length} Cloud Destination Connections.`, 'info')

		for (let i = 0; i < cloud_destinations.length; i++) {
			logger(`Cloud Destination: ${getCloudDestinationUrl(cloud_destinations[i])}`, 'info-quiet')
			cloud_destinations[i].connected = false
			StartCloudDestination(cloud_destinations[i].id)
		}

		logger(`Finished Cloud Destinations.`, 'info')
	}

	startUpdateChecks(version, currentConfig, (updateStatus) => {
		io.emit('update_status', updateStatus)
	})

	logger('Starting HTTP Server.', 'info-quiet')

	httpServer.listen(listenPort, () => {
		// start up http server
		logger(`Tally Arbiter running on port ${listenPort}`, 'info')
	})
}

function getSources(): Source[] {
	return sources.map((s) => {
		s.connected = SourceClients[s.id]?.connected?.value || false
		return s
	})
}

function TSLClients_1SecUpdate(value) {
	if (tsl_clients_interval !== null) {
		clearInterval(tsl_clients_interval)
	}

	logger(`TSL Clients 1 Second Updates are turned ${value ? 'on' : 'off'}.`, 'info')

	if (value) {
		logger('Starting TSL Clients 1 Second Interval.', 'info')
		tsl_clients_interval = setInterval(TSLClients_UpdateAll, 1000)
	}
}

function TSLClients_UpdateAll() {
	//loops through all devices and sends out the state, 1 per second
	for (const device of devices) {
		tslListenerProvider.updateListenerClientsForDevice(currentDeviceTallyData, device)
	}
}

function getDeviceStates(deviceId?: string): DeviceState[] {
	let deviceStateObj = devices
		.filter((d) => (deviceId ? d.id == deviceId : true))
		.flatMap((d) =>
			currentConfig.bus_options.map((b) => {
				const deviceSources = device_sources.filter((s) => s.deviceId == d.id)

				// Check if buss is linked, if linked all sources must be in this bus
				// d is already the device -- it comes from iterating `devices` just above, so
				// looking it up again by its own id only ever returned d itself
				if ((d.linkedBusses || []).includes(b.id)) {
					// Check if all sources are in the buss, if not return [] for sources.
					// Count number of sources in bus
					// TODO: Check if this can be replaced with deviceSources.findIndex((s) and refactored to reduce duplicated code.
					let num = 0
					for (let i = 0; i < deviceSources.length; i++) {
						if (currentSourceTallyData?.[deviceSources[i].id]?.includes(b.id)) {
							num++
						}
					}
					// same guard as UpdateDeviceState: no device sources means not active,
					// otherwise num === deviceSources.length is trivially true at 0
					if (deviceSources.length > 0 && num === deviceSources.length) {
						return {
							busId: b.id,
							deviceId: d.id,
							sources: deviceSources
								.filter(
									(s) =>
										Object.entries(SourceClients[s.sourceId]?.tally?.value || [])
											.filter(([address, busses]) => address == s.address)
											.findIndex(([address, busses]: [string, string[]]) => busses.includes(b.id)) !== -1,
								)
								.map((s) => s.id),
						}
					} else {
						return {
							busId: b.id,
							deviceId: d.id,
							sources: [],
						}
					}
				} else {
					return {
						busId: b.id,
						deviceId: d.id,
						sources: deviceSources
							.filter(
								(s) =>
									Object.entries(SourceClients[s.sourceId]?.tally?.value || [])
										.filter(([address, busses]) => address == s.address)
										.findIndex(([address, busses]: [string, string[]]) => busses.includes(b.id)) !== -1,
							)
							.map((s) => s.id),
					}
				}
			}),
		)

	//console.log('*** device state obj ***')
	//console.log(deviceStateObj)

	return deviceStateObj
}

function getSourceTypeDataFields(): SourceTypeDataFields[] {
	return Object.entries(TallyInputs).map(([id, data]) => ({
		sourceTypeId: id,
		fields: data.configFields,
	}))
}

function getOutputTypeDataFields(): OutputTypeDataFields[] {
	return Object.entries(Actions).map(([id, data]) => ({
		outputTypeId: id,
		fields: data.configFields,
	}))
}

function getSourceTypes(): SourceType[] {
	return Object.entries(TallyInputs).map(
		([id, data]) =>
			({
				enabled: true,
				help: data.help,
				id,
				label: data.label,
				type: null,
				busses: data.busses || [],
			}) as SourceType,
	)
}

function getOutputTypes(): OutputType[] {
	return Object.entries(Actions).map(
		([id, data]) =>
			({
				enabled: true,
				id: id,
				label: data.label,
				type: null,
			}) as OutputType,
	)
}

function ToggleTestMode(enabled: boolean, interval?: number) {
	TestMode = enabled
	if (TestMode) {
		//first check that there's not already a "test mode" source
		if (!sources.find((s) => s.sourceTypeId === 'TESTMODE')) {
			const testModeSource = {
				id: 'TEST',
				name: 'TEST MODE',
				sourceTypeId: 'TESTMODE',
				enabled: true,
				reconnect: false,
				connected: true,
				data: {
					addressesNumber: devices.length,
					interval: interval || 1000,
				},
				reconnect_interval: 5000,
				max_reconnects: 5,
			}
			//turn on test mode
			sources.push(testModeSource)
			const testMode = initializeSource(testModeSource) as InternalTestModeSource

			for (let i = 0; i < devices.length; i++) {
				device_sources.push({
					deviceId: devices[i].id,
					address: testMode.getAddressForIdx(i),
					id: uuidv4(),
					sourceId: testModeSource.id,
					bus: '',
					rename: false,
					reconnect_interval: 5000,
					max_reconnects: 5,
				})
			}

			UpdateSockets('sources')
			UpdateCloud('sources')
			UpdateSockets('device_sources')
			UpdateCloud('device_sources')
			SendMessage('server', null, 'Test Mode Enabled.')
		}
	} else {
		//turn off test mode
		removeTestDeviceSource()
		for (let i = 0; i < sources.length; i++) {
			if (sources[i].id === 'TEST') {
				StopConnection('TEST')
				sources.splice(i, 1)
				UpdateSockets('sources')
				UpdateCloud('sources')
				SaveConfig()

				break
			}
		}

		//loop through device sources and remove any that are from the test source
		for (let i = 0; i < device_sources.length; i++) {
			if (device_sources[i].sourceId === 'TEST') {
				device_sources.splice(i, 1)
				i--
			}
		}

		UpdateSockets('device_sources')
		UpdateCloud('device_sources')
		SendMessage('server', null, 'Test Mode Disabled.')
	}

	io.to('settings').emit('testmode', enabled)
}

function removeTestDeviceSource() {
	for (let i = 0; i < device_sources.length; i++) {
		if (device_sources[i].sourceId === 'TEST') {
			device_sources.splice(i, 1)
			i--
			UpdateSockets('device_sources')
			UpdateCloud('device_sources')
		}
	}
}

function UpdateDeviceState(deviceId: string) {
	const device = GetDeviceByDeviceId(deviceId)
	if (!device) return

	const previousBusses = [...(currentDeviceTallyData[device.id] || [])]
	currentDeviceTallyData[device.id] = []

	//console.log('previousBusses', previousBusses);

	const deviceSources = device_sources.filter((d) => d.deviceId == deviceId) //only get deviceSources for this deviceId

	for (const bus of currentConfig.bus_options) {
		//console.log('bus', bus.label);
		if ((device.linkedBusses || []).includes(bus.id)) {
			// bus is linked, which means all sources related to the device must be in this bus

			// Count number of sources in bus
			// TODO: This should be replaced with deviceSources.findIndex((s).
			let num = 0
			for (let i = 0; i < deviceSources.length; i++) {
				if (currentSourceTallyData?.[deviceSources[i].id]?.includes(bus.id)) {
					//if the current tally data includes this bus
					num++
				}
			}

			// deviceSources.length must be checked explicitly: with no device sources at all
			// num and deviceSources.length are both 0, which would otherwise report the device
			// as active on every linked bus. A device with no sources is inactive everywhere.
			if (deviceSources.length > 0 && num === deviceSources.length) {
				//
				currentDeviceTallyData[device.id].push(bus.id)
				if (!previousBusses.includes(bus.id)) {
					RunAction(deviceId, bus.id, true)
				}
			} else {
				if (previousBusses.includes(bus.id)) {
					RunAction(deviceId, bus.id, false)
				}
			}
		} else {
			// bus is unlinked – active if ANY device source is on this bus (OR logic)
			// Both branches must read currentSourceTallyData (keyed by device source id) so they
			// share one source of truth. Reading SourceClients[...].tally.value instead is unsafe:
			// sources that publish via sendIndividualTallyData() (TSL 3.1/5.0, SimplyLive) emit an
			// object containing only the address that just changed, so every other address on that
			// source reads as undefined and its devices would spuriously go inactive.
			// An empty deviceSources array makes .some() false, which is the correct result here.
			const anySourceInBus = deviceSources.some((deviceSource) =>
				currentSourceTallyData?.[deviceSource.id]?.includes(bus.id),
			)

			if (anySourceInBus) {
				currentDeviceTallyData[device.id].push(bus.id)
				if (!previousBusses.includes(bus.id)) {
					RunAction(deviceId, bus.id, true)
				}
			} else {
				if (previousBusses.includes(bus.id)) {
					RunAction(deviceId, bus.id, false)
				}
			}
		}
	}

	UpdateSockets('device_states')
	UpdateListenerClients(deviceId)
	vMixEmulator?.updateListenerClients(currentDeviceTallyData)
	tslListenerProvider?.updateListenerClientsForDevice(currentDeviceTallyData, device)

	//update any camera model attached to the Device
	UpdateCamera(deviceId)

	// Publish device state to MQTT
	if (mqttService && mqttService.isServiceConnected()) {
		const deviceStates = getDeviceStates(deviceId)
		mqttService.updateDeviceState(deviceId, deviceStates)
	}
}

export function logger(log, type: 'info-quiet' | 'info' | 'error' | 'console_action' = 'info-quiet'): void {
	//logs the item to the console, to the log array, and sends the log item to the settings page
	serverLogger.log({
		level: type,
		message: log,
	})

	const logObj: LogItem = {} as LogItem
	logObj.datetime = new Date().toISOString()
	logObj.log = log
	logObj.type = type
	Logs.push(logObj)
	if (io) io.to('settings').emit('log_item', logObj)
}

function writeTallyDataFile(log) {
	try {
		const logLine = JSON.stringify(log) + ','
		// Routed through the rotating winston tallyLogger (maxsize/maxFiles) instead of
		// appending to a raw, uncapped file descriptor, so the tally data file can no
		// longer grow unbounded for the life of the process.
		tallyLogger.info(logLine)
	} catch (error) {
		logger(`Error saving logs to file: ${error}`, 'error')
	}
}

//usernames still using the password Tally Arbiter ships with. cached because the
//check is a bcrypt compare per user, and the UI asks for it on every settings load.
export var defaultPasswordUsers: string[] = []

//existing installs are never locked out by an upgrade, but we do say something about
//it on every boot and in the settings UI until it is dealt with
export function WarnAboutDefaultPasswords(): Promise<string[]> {
	return usersWithDefaultPassword()
		.then((usernames) => {
			defaultPasswordUsers = usernames
			if (usernames.length > 0) {
				logger(
					`WARNING: ${usernames.map((u) => `'${u}'`).join(', ')} ${
						usernames.length === 1 ? 'is' : 'are'
					} still using the default password. Change it from Settings > Users, or from the Change Password link in the menu.`,
					'error',
				)
			}
			return usernames
		})
		.catch((error) => {
			logger(`Could not check for default passwords: ${error}`, 'error')
			return []
		})
}

function loadConfig() {
	// loads the JSON data from the config file to memory
	logger('Loading the stored Tally Arbiter configuration file.', 'info-quiet')

	try {
		readConfig()

		sources = currentConfig.sources
		logger('Tally Arbiter Sources loaded.', 'info')
		logger(`${sources.length} Sources configured.`, 'info')

		devices = currentConfig.devices
		logger('Tally Arbiter Devices loaded.', 'info')
		logger(`${devices.length} Devices configured.`, 'info')

		device_sources = currentConfig.device_sources
		logger('Tally Arbiter Device Sources loaded.', 'info')
		logger(`${device_sources.length} Device Sources configured.`, 'info')

		device_actions = currentConfig.device_actions
		logger('Tally Arbiter Device Actions loaded.', 'info')
		logger(`${device_actions.length} Device Actions configured.`, 'info')

		if (currentConfig.tsl_clients_1secupdate) {
			currentConfig.tsl_clients_1secupdate = true
			TSLClients_1SecUpdate(true)
		} else {
			currentConfig.tsl_clients_1secupdate = false
			TSLClients_1SecUpdate(false)
		}

		if (currentConfig.cloud_destinations) {
			cloud_destinations = currentConfig.cloud_destinations
			logger('Tally Arbiter Cloud Destinations loaded.', 'info')
		} else {
			cloud_destinations = []
			logger('Tally Arbiter Cloud Destinations could not be loaded.', 'error')
		}

		if (currentConfig.cloud_keys) {
			cloud_keys = currentConfig.cloud_keys
			logger('Tally Arbiter Cloud Keys loaded.', 'info')
		} else {
			cloud_keys = []
			logger('Tally Arbiter Cloud Keys could not be loaded.', 'error')
		}
	} catch (error) {
		if (error.code === 'ENOENT') {
			logger('The config file could not be found.', 'error')
		} else {
			logger('An error occurred while loading the configuration file:', 'error')
			logger(error, 'error')
		}
	}

	for (let i = 0; i < sources.length; i++) {
		if (sources[i].enabled && !sources[i].cloudConnection) {
			logger(`Initiating Setup for Source: ${sources[i].name}`, 'info-quiet')

			// One unusable source must not take down the whole server at startup. A config can
			// legitimately outlive the source type it references (a type removed from this build,
			// or one that only exists on another branch), so log it and carry on with the rest.
			try {
				initializeSource(sources[i])
			} catch (error) {
				logger(`Source: ${sources[i].name} could not be initialized and will be skipped.`, 'error')
				logger(error, 'error')
			}
		}
	}

	logger('Source Setup Complete.', 'info-quiet')
}

function initializeSource(source: Source): TallyInput {
	if (!TallyInputs[source.sourceTypeId]?.cls) {
		//console.log(TallyInputs);
		//console.log(source);
		throw Error(`No class found for Source ${source.name} (${source.sourceTypeId})`)
	}
	logger(`Source: ${source.name} Creating ${TallyInputs[source.sourceTypeId].label} connection.`, 'info-quiet')
	const sourceClient = new TallyInputs[source.sourceTypeId].cls(source) as TallyInput
	sourceClient.connected.subscribe((connected) => {
		UpdateSockets('sources')
		UpdateCloud('sources')
		if (connected) {
			logger(`Source: ${source.name} ${TallyInputs[source.sourceTypeId].label} Connection Opened.`, 'info')
		} else {
			logger(`Source: ${source.name} Closed ${TallyInputs[source.sourceTypeId].label} connection.`, 'info-quiet')
		}
	})
	sourceClient.tally.subscribe((tallyDataWithAddresses: AddressTallyData) => {
		const tallyData: SourceTallyData = {}
		//console.log('tallyDataWithAddresses', tallyDataWithAddresses);
		//console.log('device sources', device_sources);
		for (const [sourceAddress, busses] of Object.entries(tallyDataWithAddresses)) {
			let device_source = device_sources.find((ds) => ds.sourceId == source.id && ds.address == sourceAddress)
			//console.log('device_source', device_source);
			//console.log('busses', busses);
			if (device_source) {
				tallyData[device_source.id] = busses
			}
		}
		//console.log('tallyData', tallyData);
		SendCloudSourceTallyData(source.id, tallyData)
		processSourceTallyData(source.id, tallyData)
	})
	sourceClient.addresses.subscribe((sourceAddresses) => {
		addresses.next({
			...addresses.value,
			[source.id]: sourceAddresses,
		})
	})
	sourceClient.on('renameAddress', (address: string, newAddress: string) => {
		//only do if they are different
		if (address === newAddress) return

		for (const deviceSource of device_sources.filter(
			(d) => d.rename && d.sourceId == source.id && d.address == address,
		)) {
			deviceSource.address = newAddress
		}
		//no currentSourceTallyData work to do here: it is keyed by device source id, not address,
		//and a rename doesn't change which physical input the device source points at. Re-seeding
		//would in fact be wrong, since TallyInput.renameAddress() doesn't re-key its own tallyData,
		//so the source has nothing under newAddress until it next emits.
		UpdateSockets('device_sources')
		SaveConfig()
	})
	SourceClients[source.id] = sourceClient
	return sourceClient
}

// Some sources (e.g. VMix) report their entire cumulative tally state on every
// message, even when only one address actually changed. Comparing against the
// previously cached busses per-address lets us avoid re-broadcasting/re-logging
// state that hasn't actually changed. Bus order isn't significant, so this
// compares as sets (same approach as the areSetsEqual helper in BlackmagicATEM.ts).
function areBussesEqual(a: string[] | undefined, b: string[] | undefined): boolean {
	if (a === b) return true
	if (!a || !b) return false
	if (a.length !== b.length) return false
	const setA = new Set(a)
	return b.every((bus) => setA.has(bus))
}

function processSourceTallyData(sourceId: string, tallyData: SourceTallyData) {
	writeTallyDataFile(tallyData)

	for (const [address, busses] of Object.entries(tallyData)) {
		//console.log('tally_data', sourceId, address, busses);
		// Only emit if this specific address's busses actually changed since the
		// last time we processed data for it (an absent previous value counts as
		// "changed" so the first real update for an address still fires).
		if (!areBussesEqual(currentSourceTallyData[address], busses)) {
			io.to('settings').emit('tally_data', sourceId, address, busses)
		}
	}

	// Cache defensive copies of the bus arrays, never the arrays themselves. The incoming
	// arrays are owned by the source object (TallyInput.addBusToAddress() pushes into them
	// in place), so storing them directly would make the cached "previous" value the same
	// array as the next "current" value. The areBussesEqual comparison above would then see
	// identical arrays and silently drop the tally_data update for any pure-add transition.
	// Also note the comparison must stay above this assignment.
	currentSourceTallyData = {
		...currentSourceTallyData,
		...Object.fromEntries(Object.entries(tallyData).map(([deviceSourceId, busses]) => [deviceSourceId, [...busses]])),
	}

	for (const device of devices) {
		UpdateDeviceState(device.id)
	}
}

function RunAction(deviceId, busId, active) {
	let actionObj: DeviceAction = null

	let deviceObj = GetDeviceByDeviceId(deviceId)

	if (!deviceObj) {
		//previously this fell through to the disabled branch below and logged
		//"Device: Unassigned is not enabled", because the missing device came back as a
		//stand-in with no `enabled` field. Say what actually happened instead.
		logger(`No device found for id ${deviceId}, so no actions will be run.`, 'error')
		return
	}

	if (deviceObj.enabled === true) {
		let filteredActions = device_actions.filter((obj) => obj.deviceId === deviceId)
		if (filteredActions.length > 0) {
			for (let i = 0; i < filteredActions.length; i++) {
				if (filteredActions[i].busId === busId && filteredActions[i].active === active) {
					logger(`Running Actions for Device: ${deviceObj.name}`, 'info')
					actionObj = filteredActions[i]

					logger(
						`Running action: ${deviceObj.name}:${GetBusByBusId(filteredActions[i].busId).label}:${active ? 'On' : 'Off'}  ${filteredActions[i].id}`,
						'info',
					)

					const action = new Actions[actionObj.outputTypeId].cls(actionObj)
					action.run()
				}
			}
		}
	} else {
		//the device is disabled, so don't run any actions against it
		logger(`Device: ${deviceObj.name} is not enabled, so no actions will be run.`, 'info')
	}
}

function TallyArbiter_Manage(obj: Manage, access_token: string = ''): Promise<ManageResponse> {
	return new Promise((resolve, reject) => {
		validateAccessToken(access_token).then((user) => {
			const validate_user_role = (role) => {
				if (!user.roles.split(';').includes(role) && !user.roles.split(';').includes('admin')) {
					resolve({ result: 'error', error: 'Access denied. You are not authorized to do this.' })
					return false
				} else {
					return true
				}
			}
			let result: ManageResponse
			switch (obj.type) {
				case 'source':
					if (!validate_user_role('settings:sources_devices')) return
					if (obj.action === 'add') {
						result = TallyArbiter_Add_Source(obj)
					} else if (obj.action === 'edit') {
						result = TallyArbiter_Edit_Source(obj)
					} else if (obj.action === 'delete') {
						result = TallyArbiter_Delete_Source(obj)
					}
					break
				case 'device':
					if (!validate_user_role('settings:sources_devices')) return
					if (obj.action === 'add') {
						result = TallyArbiter_Add_Device(obj)
					} else if (obj.action === 'edit') {
						result = TallyArbiter_Edit_Device(obj)
					} else if (obj.action === 'delete') {
						result = TallyArbiter_Delete_Device(obj)
					} else if (obj.action === 'duplicate') {
						result = TallyArbiter_Duplicate_Device(obj)
					}
					break
				case 'device_source':
					if (!validate_user_role('settings:sources_devices')) return
					if (obj.action === 'add') {
						result = TallyArbiter_Add_Device_Source(obj)
					} else if (obj.action === 'edit') {
						result = TallyArbiter_Edit_Device_Source(obj)
					} else if (obj.action === 'delete') {
						result = TallyArbiter_Delete_Device_Source(obj)
					}
					break
				case 'device_action':
					if (!validate_user_role('settings:sources_devices')) return
					if (obj.action === 'add') {
						result = TallyArbiter_Add_Device_Action(obj)
					} else if (obj.action === 'edit') {
						result = TallyArbiter_Edit_Device_Action(obj)
					} else if (obj.action === 'delete') {
						result = TallyArbiter_Delete_Device_Action(obj)
					} else if (obj.action === 'duplicate') {
						result = TallyArbiter_Duplicate_Device_Action(obj)
					}
					break
				case 'tsl_client':
					if (!validate_user_role('settings:listeners')) return
					if (obj.action === 'add') {
						result = TallyArbiter_Add_TSL_Client(obj)
					} else if (obj.action === 'edit') {
						result = TallyArbiter_Edit_TSL_Client(obj)
					} else if (obj.action === 'delete') {
						result = TallyArbiter_Delete_TSL_Client(obj)
					}
					break
				case 'bus_option':
					if (!validate_user_role('settings:config')) return
					if (obj.action === 'add') {
						result = TallyArbiter_Add_Bus_Option(obj)
					} else if (obj.action === 'edit') {
						result = TallyArbiter_Edit_Bus_Option(obj)
					} else if (obj.action === 'delete') {
						result = TallyArbiter_Delete_Bus_Option(obj)
					}
					io.emit('bus_options', currentConfig.bus_options) //emit the new bus options array to everyone
					break
				case 'cloud_destination':
					if (!validate_user_role('settings:cloud')) return
					if (obj.action === 'add') {
						result = TallyArbiter_Add_Cloud_Destination(obj)
					} else if (obj.action === 'edit') {
						result = TallyArbiter_Edit_Cloud_Destination(obj)
					} else if (obj.action === 'delete') {
						result = TallyArbiter_Delete_Cloud_Destination(obj)
					}
					break
				case 'cloud_key':
					if (!validate_user_role('settings:cloud')) return
					if (obj.action === 'add') {
						result = TallyArbiter_Add_Cloud_Key(obj)
					} else if (obj.action === 'delete') {
						result = TallyArbiter_Delete_Cloud_Key(obj)
					}
					break
				case 'cloud_client':
					if (!validate_user_role('settings:cloud')) return
					if (obj.action === 'remove') {
						result = TallyArbiter_Remove_Cloud_Client(obj)
					}
					break
				case 'user':
					if (!validate_user_role('settings:users')) return
					if (obj.action === 'add') {
						result = TallyArbiter_Add_User(obj)
					} else if (obj.action === 'edit') {
						result = TallyArbiter_Edit_User(obj)
					} else if (obj.action === 'delete') {
						result = TallyArbiter_Delete_User(obj)
					}
					break
				default:
					result = { result: 'error', error: 'Invalid API request.' }
					break
			}

			SaveConfig()

			resolve(result)
		})
	})
}

function StopConnection(sourceId: string) {
	const source = sources.find((s) => s.id == sourceId)
	logger(`Source: ${source.name} Closing ${TallyInputs[source.sourceTypeId].label} connection.`, 'info-quiet')
	SourceClients[sourceId]?.exit()
}

function getCloudDestinationUrl(destination: Pick<CloudDestination, 'host' | 'port' | 'useHttps'>): string {
	const protocol = destination.useHttps ? 'https' : 'http'
	const cleanHost = destination.host.replace(/^https?:\/\//i, '').replace(/\/+$/, '')
	return `${protocol}://${cleanHost}:${destination.port}`
}

function StartCloudDestination(cloudDestinationId) {
	let cloud_destination = GetCloudDestinationById(cloudDestinationId)

	let cloudDestinationSocketObj = {
		id: cloudDestinationId,
		socket: null,
		host: cloud_destination.host,
		port: cloud_destination.port,
		key: cloud_destination.key,
		useHttps: Boolean(cloud_destination.useHttps),
	}
	cloud_destinations_sockets.push(cloudDestinationSocketObj)

	for (let i = 0; i < cloud_destinations_sockets.length; i++) {
		if (cloud_destinations_sockets[i].id === cloudDestinationId) {
			const destinationUrl = getCloudDestinationUrl(cloud_destinations_sockets[i])
			logger(`Cloud Destination: ${destinationUrl}  Initiating Connection.`, 'info-quiet')

			cloud_destinations_sockets[i].socket = ioClient(destinationUrl, { reconnection: true })

			cloud_destinations_sockets[i].socket.on('connect', () => {
				logger(
					`Cloud Destination: ${cloud_destinations_sockets[i].host}:${cloud_destinations_sockets[i].port} Connected. Sending Initial Data.`,
					'info-quiet',
				)
				cloud_destinations_sockets[i].connected = true
				SetCloudDestinationStatus(cloud_destinations_sockets[i].id, 'connected')
				cloud_destinations_sockets[i].socket.emit('cloud_client', cloud_destinations_sockets[i].key)
				cloud_destinations_sockets[i].socket.emit('cloud_sources', cloud_destinations_sockets[i].key, sources)
				cloud_destinations_sockets[i].socket.emit('cloud_devices', cloud_destinations_sockets[i].key, devices)
				cloud_destinations_sockets[i].socket.emit(
					'cloud_device_sources',
					cloud_destinations_sockets[i].key,
					device_sources,
				)
				cloud_destinations_sockets[i].socket.emit(
					'cloud_listeners',
					cloud_destinations_sockets[i].key,
					listener_clients,
				)
			})

			cloud_destinations_sockets[i].socket.on('invalidkey', () => {
				cloud_destinations_sockets[i].error = true
				logger(
					`An error occurred with the connection to ${cloud_destinations_sockets[i].host}:${cloud_destinations_sockets[i].port} : The specified key could not be found on the host: ${cloud_destinations_sockets[i].key}`,
					'error',
				)
				SetCloudDestinationStatus(cloud_destinations_sockets[i].id, 'invalid-key')
			})

			cloud_destinations_sockets[i].socket.on('flash', (listenerClientId) => {
				FlashListenerClient(listenerClientId)
			})

			cloud_destinations_sockets[i].socket.on('messaging_client', (listenerClientId, type, socketid, message) => {
				MessageListenerClient(listenerClientId, type, socketid, message)
			})

			cloud_destinations_sockets[i].socket.on('error', (error) => {
				logger(
					`An error occurred with the connection to ${cloud_destinations_sockets[i].host}:${cloud_destinations_sockets[i].port}  ${error}`,
					'error',
				)
				cloud_destinations[i].error = true
				SetCloudDestinationStatus(cloud_destinations_sockets[i].id, 'error')
			})

			cloud_destinations_sockets[i].socket.on('disconnect', () => {
				logger(
					`Cloud Connection Disconnected: ${cloud_destinations_sockets[i].host}:${cloud_destinations_sockets[i].port}`,
					'error',
				)
				cloud_destinations_sockets[i].connected = false
				SetCloudDestinationStatus(cloud_destinations_sockets[i].id, 'disconnected')
			})

			break
		}
	}
}

function StopCloudDestination(cloudDestinationId) {
	for (let i = cloud_destinations_sockets.length - 1; i >= 0; i--) {
		if (cloud_destinations_sockets[i].id === cloudDestinationId) {
			logger(`Cloud Destination: ${cloudDestinationId}  Closing Connection.`, 'info-quiet')
			try {
				cloud_destinations_sockets[i].socket.close()
			} catch (error) {
				logger(`Error Closing Cloud Destination ${cloudDestinationId}`, 'error')
			}
			cloud_destinations_sockets.splice(i, 1)
			break
		}
	}
}

function SendCloudSourceTallyData(sourceId: string, tallyObj: SourceTallyData) {
	if (cloud_destinations.length > 0) {
		//logger(`Sending data to Cloud Destinations.`, 'info-quiet');
	}

	for (let i = 0; i < cloud_destinations_sockets.length; i++) {
		if (cloud_destinations_sockets[i].connected === true) {
			try {
				logger(
					`Sending data to Cloud Destination: ${cloud_destinations_sockets[i].host}:${cloud_destinations_sockets[i].port}`,
					'info-quiet',
				)
				cloud_destinations_sockets[i].socket.emit('cloud_data', cloud_destinations_sockets[i].key, sourceId, tallyObj)
			} catch (error) {
				logger(
					`An error occurred sending Cloud data to ${cloud_destinations_sockets[i].host}:${cloud_destinations_sockets[i].port}  ${error}`,
					'error',
				)
				cloud_destinations_sockets[i].error = true
			}
		}
	}
}

function SetCloudDestinationStatus(cloudId, status) {
	for (let i = 0; i < cloud_destinations.length; i++) {
		if (cloud_destinations[i].id === cloudId) {
			cloud_destinations[i].status = status
			break
		}
	}

	UpdateSockets('cloud_destinations')
}

function UpdateCloud(
	dataType:
		| 'sources'
		| 'devices'
		| 'device_sources'
		| 'device_states'
		| 'listener_clients'
		| 'vmix_clients'
		| 'tsl_clients'
		| 'cloud_destinations'
		| 'cloud_clients'
		| 'PortsInUse'
		| 'networkDiscovery',
) {
	for (let i = 0; i < cloud_destinations_sockets.length; i++) {
		if (cloud_destinations_sockets[i].connected === true) {
			try {
				switch (dataType) {
					case 'sources':
						cloud_destinations_sockets[i].socket.emit('cloud_sources', cloud_destinations_sockets[i].key, getSources())
						break
					case 'devices':
						cloud_destinations_sockets[i].socket.emit('cloud_devices', cloud_destinations_sockets[i].key, devices)
						break
					case 'device_sources':
						cloud_destinations_sockets[i].socket.emit(
							'cloud_device_sources',
							cloud_destinations_sockets[i].key,
							device_sources,
						)
						break
					case 'listener_clients':
						cloud_destinations_sockets[i].socket.emit(
							'cloud_listeners',
							cloud_destinations_sockets[i].key,
							listener_clients,
						)
						break
				}
			} catch (error) {
				logger(
					`An error occurred sending Cloud data to ${cloud_destinations_sockets[i].host}:${cloud_destinations_sockets[i].port}  ${error}`,
					'error',
				)
				cloud_destinations_sockets[i].error = true
				SetCloudDestinationStatus(cloud_destinations_sockets[i].id, 'error')
			}
		}
	}
}

type SocketUpdateDataType =
	| 'sources'
	| 'devices'
	| 'device_sources'
	| 'device_states'
	| 'listener_clients'
	| 'vmix_clients'
	| 'tsl_clients'
	| 'cloud_destinations'
	| 'cloud_clients'
	| 'PortsInUse'
	| 'networkDiscovery'
	| 'addresses'

function UpdateSockets(dataType: SocketUpdateDataType) {
	const data: Record<SocketUpdateDataType, () => any> = {
		PortsInUse: () => PortsInUse.value,
		networkDiscovery: () => RegisteredNetworkDiscoveryServices.value,
		addresses: () => addresses.value,
		sources: () => getSources(),
		devices: () => devices,
		device_sources: () => device_sources,
		device_states: () => getDeviceStates(),
		listener_clients: () => listener_clients,
		vmix_clients: () => vMixEmulator.vmix_client_data,
		tsl_clients: () => tslListenerProvider.tsl_clients,
		cloud_destinations: () => cloud_destinations,
		cloud_clients: () => cloud_clients,
	}
	const emitTo = (to: string) => {
		io.to(to).emit(dataType, data[dataType]())
	}

	if (socketupdates_Settings.includes(dataType)) {
		emitTo('settings')
	}

	if (socketupdates_Producer.includes(dataType)) {
		emitTo('producer')
	}

	if (socketupdates_Companion.includes(dataType)) {
		emitTo('companion')
	}
}

function TallyArbiter_Add_Source(obj: Manage): ManageResponse {
	let sourceObj = obj.source as Source

	// Checked before the source is added, so an unknown type is reported back to the caller
	// instead of throwing out of the socket handler and leaving an unusable source in the config.
	if (!TallyInputs[sourceObj.sourceTypeId]?.cls) {
		logger(`Source: ${sourceObj.name} not added, unknown source type ${sourceObj.sourceTypeId}.`, 'error')
		return { result: 'error', error: `No source type found matching ${sourceObj.sourceTypeId}.` }
	}

	sourceObj.id = uuidv4()
	sources.push(sourceObj)

	UpdateCloud('sources')

	logger(`Source Added: ${sourceObj.name}`, 'info')

	initializeSource(sourceObj)

	return { result: 'source-added-successfully' }
}

function TallyArbiter_Edit_Source(obj: Manage): ManageResponse {
	let sourceObj = obj.source
	let sourceTypeId = null
	let connected = false

	for (let i = 0; i < sources.length; i++) {
		if (sources[i].id === sourceObj.id) {
			sources[i].name = sourceObj.name
			sources[i].enabled = sourceObj.enabled
			sources[i].reconnect = sourceObj.reconnect
			sources[i].data = sourceObj.data
			sourceTypeId = sources[i].sourceTypeId
			connected = sources[i].connected
			sources[i].reconnect_interval = sourceObj.reconnect_interval
			sources[i].max_reconnects = sourceObj.max_reconnects
		}
	}

	UpdateCloud('sources')

	logger(`Source Edited: ${sourceObj.name}`, 'info')

	if (sourceObj.enabled === true) {
		if (!connected) {
			SourceClients[sourceObj.id]?.reconnect()
		}
	} else {
		StopConnection(sourceObj.id)
	}

	return { result: 'source-edited-successfully' }
}

function TallyArbiter_Delete_Source(obj: Manage): ManageResponse {
	let sourceId = obj.sourceId
	let sourceName = null

	for (let i = 0; i < sources.length; i++) {
		if (sources[i].id === sourceId) {
			sourceName = sources[i].name
			if (sourceId !== 'TEST') {
				StopConnection(sourceId)
				delete SourceClients[sourceId]
				sources.splice(i, 1)
			} else {
				ToggleTestMode(false)
			}
			break
		}
	}

	UpdateSockets('sources')
	UpdateCloud('sources')

	for (let i = device_sources.length - 1; i >= 0; i--) {
		if (device_sources[i].sourceId === sourceId) {
			device_sources.splice(i, 1)
		}
	}

	UpdateSockets('device_sources')
	UpdateCloud('device_sources')

	/* for (let i = currentTallyData.length - 1; i >=0; i--) {
		for (let j = currentTallyData[i].sources.length - 1; j >=0; j--) {
			if (currentTallyData[i].sources[j] === sourceId) {
				currentTallyData[i].sources.splice(j, 1);
				break;
			}
		}
	} */

	UpdateSockets('device_states')
	UpdateCloud('device_states')

	logger(`Source Deleted: ${sourceName}`, 'info')

	return { result: 'source-deleted-successfully' }
}

function TallyArbiter_Add_Device(obj: Manage): ManageResponse {
	let deviceObj = obj.device
	deviceObj.id = uuidv4()
	devices.push(deviceObj)

	UpdateCloud('devices')

	UpdateDeviceState(deviceObj.id)

	tslListenerProvider.updateListenerClientsForDevice(currentDeviceTallyData, deviceObj)

	logger(`Device Added: ${deviceObj.name}`, 'info')

	return { result: 'device-added-successfully' }
}

function TallyArbiter_Edit_Device(obj: Manage): ManageResponse {
	let deviceObj = obj.device

	//capture the camera config before the loop below overwrites it, so we can tell whether it actually changed
	//optional chaining because an edit for an id that is not present finds nothing; the loop below
	//then matches nothing either, so treating the previous camera config as unset is correct
	const existingDevice = GetDeviceByDeviceId(deviceObj.id)
	const previousCameraIP = existingDevice?.cameraIP
	const previousCameraModel = existingDevice?.cameraModel
	const cameraChanged = previousCameraIP !== deviceObj.cameraIP || previousCameraModel !== deviceObj.cameraModel

	for (let i = 0; i < devices.length; i++) {
		if (devices[i].id === deviceObj.id) {
			devices[i].name = deviceObj.name
			devices[i].description = deviceObj.description
			devices[i].tslAddress = deviceObj.tslAddress
			devices[i].cameraIP = deviceObj.cameraIP
			devices[i].cameraModel = deviceObj.cameraModel
			devices[i].cameraPreviewDisabled = deviceObj.cameraPreviewDisabled
			devices[i].enabled = deviceObj.enabled
			devices[i].linkedBusses = deviceObj.linkedBusses
		}
	}
	tslListenerProvider.updateListenerClientsForDevice(currentDeviceTallyData, deviceObj)

	UpdateCloud('devices')

	//UpdateCamera only runs on a device state change, so a camera edit would otherwise not reach the camera
	//until the next tally transition. Release any state held against the old camera and push the current
	//tally to the new one immediately. Skipped when the camera config is untouched, so editing a device's
	//name does not blink the tally lamp of a camera that is currently live.
	if (cameraChanged) {
		CleanupViscaCameraState(deviceObj.id)
		UpdateCamera(deviceObj.id)
	}

	logger(`Device Edited: ${deviceObj.name}`, 'info')

	return { result: 'device-edited-successfully' }
}

function TallyArbiter_Delete_Device(obj: Manage): ManageResponse {
	let deviceId = obj.deviceId
	let deviceName = GetDeviceNameByDeviceId(deviceId)

	//release any VISCA socket/keepalive timer held for this device
	CleanupViscaCameraState(deviceId)

	for (let i = 0; i < devices.length; i++) {
		if (devices[i].id === deviceId) {
			devices.splice(i, 1)
			break
		}
	}

	UpdateCloud('devices')

	for (let i = device_sources.length - 1; i >= 0; i--) {
		if (device_sources[i].deviceId === deviceId) {
			device_sources.splice(i, 1)
		}
	}

	UpdateCloud('device_sources')

	for (let i = device_actions.length - 1; i >= 0; i--) {
		if (device_actions[i].deviceId === deviceId) {
			device_actions.splice(i, 1)
		}
	}

	logger(`Device Deleted: ${deviceName}`, 'info')

	return { result: 'device-deleted-successfully' }
}

// The mirror image of TallyArbiter_Delete_Device's cascade: a device on its own is not worth
// duplicating, so the copy takes the device's device sources and device actions with it, each with
// a fresh id and re-pointed at the new device. (github issue #724)
function TallyArbiter_Duplicate_Device(obj: Manage): ManageResponse {
	const sourceDevice = devices.find(({ id }) => id === obj.deviceId)

	if (!sourceDevice) {
		return { result: 'error', error: 'Device not found.' }
	}

	const duplicate = buildDuplicateDevice(
		sourceDevice,
		device_sources,
		device_actions,
		devices.map((device) => device.name),
	)

	devices.push(duplicate.device)

	UpdateCloud('devices')

	device_sources.push(...duplicate.device_sources)

	// same reason TallyArbiter_Add_Device_Source seeds: without an entry the new device source
	// reports nothing until its source next emits, which for change-only sources can be never
	for (const deviceSource of duplicate.device_sources) {
		SeedSourceTallyDataForDeviceSource(deviceSource)
	}

	UpdateCloud('device_sources')

	device_actions.push(...duplicate.device_actions)

	UpdateSockets('devices')
	UpdateSockets('device_sources')

	// as in TallyArbiter_Add_Device, so the copy's state is correct immediately rather than at the
	// next tally emission. No actions will actually fire: RunAction skips disabled devices, and the
	// duplicate is created disabled.
	UpdateDeviceState(duplicate.device.id)

	tslListenerProvider.updateListenerClientsForDevice(currentDeviceTallyData, duplicate.device)

	logger(
		`Device Duplicated: ${sourceDevice.name} -> ${duplicate.device.name} (${duplicate.device_sources.length} source(s), ${duplicate.device_actions.length} action(s))`,
		'info',
	)

	return { result: 'device-duplicated-successfully', deviceId: duplicate.device.id }
}

// currentSourceTallyData is only ever refreshed when a source emits, and initializeSource()
// resolves addresses to device source ids at emission time, so a device source that is created
// or re-pointed while its address is already live has no cache entry until the next emission.
// Several source types only emit on change (TSL 3.1/5.0, SimplyLive), so that gap can last
// indefinitely. Seed the entry from the source's current tally instead, and drop any stale entry
// when there is nothing to seed from.
//
// Asks the source for its full state rather than reading tally.value, which is only the most
// recent emission. The source types that emit through sendIndividualTallyData() -- the same
// TSL and SimplyLive ones that emit on change -- publish just the address that changed, so
// tally.value[address] was usually undefined for the address being seeded and this fell through
// to the delete below even when the address was live. The spread below is kept even though
// getCurrentTallyData() already returns per-address copies: the cache must not alias arrays a
// source mutates in place, and that holds here regardless of what the accessor promises.
function SeedSourceTallyDataForDeviceSource(deviceSource: DeviceSource) {
	const busses = SourceClients[deviceSource.sourceId]?.getCurrentTallyData()?.[deviceSource.address]
	if (Array.isArray(busses)) {
		currentSourceTallyData[deviceSource.id] = [...busses]
	} else {
		//source isn't connected, or hasn't reported this address yet, so we know nothing about it
		delete currentSourceTallyData[deviceSource.id]
	}
}

function TallyArbiter_Add_Device_Source(obj: Manage): ManageResponse {
	let deviceSourceObj = obj.device_source
	let deviceId = deviceSourceObj.deviceId
	deviceSourceObj.id = uuidv4()
	device_sources.push(deviceSourceObj)

	SeedSourceTallyDataForDeviceSource(deviceSourceObj)

	let deviceName = ''
	try {
		deviceName = GetDeviceNameByDeviceId(deviceSourceObj.deviceId)
	} catch (error) {
		//sometimes the device is already deleted, so we can't get the name
		deviceName = 'Unknown'
	}

	let sourceName = ''
	try {
		sourceName = GetSourceBySourceId(deviceSourceObj.sourceId).name
	} catch (error) {
		//sometimes the source is already deleted, so we can't get the name
		sourceName = 'Unknown'
	}

	UpdateCloud('device_sources')

	//recompute now so the device reflects the new source immediately instead of at the next emission
	if (deviceId) UpdateDeviceState(deviceId)

	logger(`Device Source Added: ${deviceName} - ${sourceName}`, 'info')

	return { result: 'device-source-added-successfully', deviceId: deviceId }
}

function TallyArbiter_Edit_Device_Source(obj: Manage): ManageResponse {
	let deviceSourceObj = obj.device_source
	let deviceId = null
	let oldAddress = null
	for (let i = 0; i < device_sources.length; i++) {
		if (device_sources[i].id === deviceSourceObj.id) {
			deviceId = device_sources[i].deviceId
			device_sources[i].sourceId = deviceSourceObj.sourceId
			oldAddress = device_sources[i].address
			device_sources[i].address = deviceSourceObj.address
			if (deviceSourceObj.bus) {
				device_sources[i].bus = deviceSourceObj.bus
			}
			device_sources[i].rename = deviceSourceObj.rename
			device_sources[i].reconnect_interval = deviceSourceObj.reconnect_interval
			device_sources[i].max_reconnects = deviceSourceObj.max_reconnects
			//the cached entry describes the OLD sourceId/address, so re-seed it from wherever
			//this device source now points rather than leaving it reporting the previous input
			SeedSourceTallyDataForDeviceSource(device_sources[i])
		}
	}

	let deviceName = ''
	try {
		deviceName = GetDeviceNameByDeviceId(deviceId)
	} catch (error) {
		//sometimes the device is already deleted, so we can't get the name
		deviceName = 'Unknown'
	}

	let sourceName = ''
	try {
		sourceName = GetSourceBySourceId(deviceSourceObj.sourceId).name
	} catch (error) {
		//sometimes the source is already deleted, so we can't get the name
		sourceName = 'Unknown'
	}

	UpdateCloud('device_sources')

	//recompute now so the device stops reporting the old address's state
	if (deviceId) UpdateDeviceState(deviceId)

	logger(`Device Source Edited: ${deviceName} - ${sourceName}`, 'info')

	return { result: 'device-source-edited-successfully', deviceId: deviceId }
}

function TallyArbiter_Delete_Device_Source(obj: Manage): ManageResponse {
	let deviceSourceId = obj.device_source.id
	let deviceId = null
	let sourceId = null
	let oldAddress = null

	//remove it from the device_sources array
	for (let i = 0; i < device_sources.length; i++) {
		if (device_sources[i].id === deviceSourceId) {
			deviceId = device_sources[i].deviceId
			sourceId = device_sources[i].sourceId
			oldAddress = device_sources[i].address
			device_sources.splice(i, 1)
			break
		}
	}

	// currentSourceTallyData is keyed by device source id, so this is the cache the deleted
	// device source has an entry in. (currentDeviceTallyData is keyed by device id and is
	// rebuilt from scratch by UpdateDeviceState, so it needs no cleanup here.)
	delete currentSourceTallyData[deviceSourceId]

	let deviceName = ''
	try {
		deviceName = GetDeviceNameByDeviceId(deviceId)
	} catch (error) {
		//sometimes the device is already deleted, so we can't get the name
		deviceName = 'Unknown'
	}

	let sourceName = ''
	try {
		sourceName = GetSourceBySourceId(sourceId).name
	} catch (error) {
		//sometimes the source is already deleted, so we can't get the name
		sourceName = 'Unknown'
	}

	UpdateCloud('device_sources')

	//recompute now so any action tied to the removed source is turned back off
	if (deviceId) UpdateDeviceState(deviceId)

	logger(`Device Source Deleted: ${deviceName} - ${sourceName}`, 'info')

	return { result: 'device-source-deleted-successfully', deviceId: deviceId }
}

function TallyArbiter_Add_Device_Action(obj: Manage): ManageResponse {
	let deviceActionObj = obj.device_action
	let deviceId = deviceActionObj.deviceId
	deviceActionObj.id = uuidv4()
	device_actions.push(deviceActionObj)

	let deviceName = GetDeviceNameByDeviceId(deviceActionObj.deviceId)

	logger(`Device Action Added: ${deviceName}`, 'info')

	return { result: 'device-action-added-successfully', deviceId: deviceId }
}

function TallyArbiter_Edit_Device_Action(obj: Manage): ManageResponse {
	let deviceActionObj = obj.device_action
	let deviceId = null
	for (let i = 0; i < device_actions.length; i++) {
		if (device_actions[i].id === deviceActionObj.id) {
			deviceId = device_actions[i].deviceId
			device_actions[i].busId = deviceActionObj.busId
			device_actions[i].active = deviceActionObj.active
			device_actions[i].outputTypeId = deviceActionObj.outputTypeId
			device_actions[i].data = deviceActionObj.data
		}
	}

	let deviceName = GetDeviceNameByDeviceId(deviceActionObj.deviceId)

	logger(`Device Action Edited: ${deviceName}`, 'info')

	return { result: 'device-action-edited-successfully', deviceId: deviceId }
}

function TallyArbiter_Delete_Device_Action(obj: Manage): ManageResponse {
	let deviceActionId = obj.device_action.id
	let deviceId = null
	let outputTypeId = null

	for (let i = 0; i < device_actions.length; i++) {
		if (device_actions[i].id === deviceActionId) {
			deviceId = device_actions[i].deviceId
			outputTypeId = device_actions[i].outputTypeId
			device_actions.splice(i, 1)
			break
		}
	}

	let deviceName = GetDeviceNameByDeviceId(deviceId)

	logger(`Device Action Deleted: ${deviceName}`, 'info')

	return { result: 'device-action-deleted-successfully', deviceId: deviceId }
}

function TallyArbiter_Duplicate_Device_Action(obj: Manage): ManageResponse {
	const sourceAction = device_actions.find(({ id }) => id === obj.device_action?.id)

	if (!sourceAction) {
		return { result: 'error', error: 'Device action not found.' }
	}

	const deviceActionObj = buildDuplicateDeviceAction(sourceAction, sourceAction.deviceId)
	device_actions.push(deviceActionObj)

	let deviceName = ''
	try {
		deviceName = GetDeviceNameByDeviceId(deviceActionObj.deviceId)
	} catch (error) {
		//sometimes the device is already deleted, so we can't get the name
		deviceName = 'Unknown'
	}

	logger(`Device Action Duplicated: ${deviceName}`, 'info')

	return { result: 'device-action-duplicated-successfully', deviceId: deviceActionObj.deviceId }
}

function TallyArbiter_Add_TSL_Client(obj: Manage): ManageResponse {
	let tslClientObj = obj.tslClient
	tslClientObj.id = uuidv4()
	currentConfig.tsl_clients.push(tslClientObj)

	logger(`TSL Client Added: ${tslClientObj.ip}:${tslClientObj.port} (${tslClientObj.transport})`, 'info')

	tslListenerProvider.startTSLClientConnection(tslClientObj)

	return { result: 'tsl-client-added-successfully' }
}

function TallyArbiter_Edit_TSL_Client(obj: Manage): ManageResponse {
	let tslClientObj = obj.tslClient

	for (let i = 0; i < currentConfig.tsl_clients.length; i++) {
		if (currentConfig.tsl_clients[i].id === tslClientObj.id) {
			//something was changed so we need to stop and restart the connection
			tslListenerProvider.stopTSLClientConnection(tslClientObj.id)
			currentConfig.tsl_clients[i].ip = tslClientObj.ip
			currentConfig.tsl_clients[i].port = tslClientObj.port
			currentConfig.tsl_clients[i].transport = tslClientObj.transport
			currentConfig.tsl_clients[i].protocol = tslClientObj.protocol || '3.1'
			currentConfig.tsl_clients[i].protocolOptions = tslClientObj.protocolOptions || {}
			setTimeout(() => tslListenerProvider.startTSLClientConnection(currentConfig.tsl_clients[i]), 5000) //opens the port again after 5 seconds to give the old port time to close
			break
		}
	}

	logger(`TSL Client Edited: ${tslClientObj.ip}:${tslClientObj.port} (${tslClientObj.transport})`, 'info')

	return { result: 'tsl-client-edited-successfully' }
}

function TallyArbiter_Delete_TSL_Client(obj: Manage): ManageResponse {
	let tslClientObj = GetTSLClientById(obj.tslClientId)
	let tslClientId = obj.tslClientId

	for (let i = 0; i < currentConfig.tsl_clients.length; i++) {
		if (currentConfig.tsl_clients[i].id === tslClientId) {
			tslListenerProvider.stopTSLClientConnection(tslClientId)
			currentConfig.tsl_clients.splice(i, 1)
			break
		}
	}

	logger(`TSL Client Deleted: ${tslClientObj.ip}:${tslClientObj.port} (${tslClientObj.transport})`, 'info')

	return { result: 'tsl-client-deleted-successfully' }
}

function TallyArbiter_Add_Bus_Option(obj: Manage): ManageResponse {
	let busOptionObj = obj.busOption
	busOptionObj.id = uuidv4()
	currentConfig.bus_options.push(busOptionObj)

	logger(`Bus Option Added: ${busOptionObj.label}:${busOptionObj.type} (${busOptionObj.color})`, 'info')

	return { result: 'bus-option-added-successfully' }
}

function TallyArbiter_Edit_Bus_Option(obj: Manage): ManageResponse {
	let busOptionObj = obj.busOption

	for (let i = 0; i < currentConfig.bus_options.length; i++) {
		if (currentConfig.bus_options[i].id === busOptionObj.id) {
			currentConfig.bus_options[i].label = busOptionObj.label
			currentConfig.bus_options[i].type = busOptionObj.type
			currentConfig.bus_options[i].color = busOptionObj.color
			currentConfig.bus_options[i].visible = busOptionObj.visible
			break
		}
	}

	logger(`Bus Option Edited: ${busOptionObj.label}:${busOptionObj.type} (${busOptionObj.color})`, 'info')

	return { result: 'bus-option-edited-successfully' }
}

function TallyArbiter_Delete_Bus_Option(obj: Manage): ManageResponse {
	let busOptionObj = GetBusByBusId(obj.busOptionId)
	let busOptionId = obj.busOptionId

	for (let i = 0; i < currentConfig.bus_options.length; i++) {
		if (currentConfig.bus_options[i].id === busOptionId) {
			currentConfig.bus_options.splice(i, 1)
			break
		}
	}

	logger(`Bus Option Deleted: ${busOptionObj.label}:${busOptionObj.type} (${busOptionObj.color})`, 'info')

	return { result: 'bus-option-deleted-successfully' }
}

function TallyArbiter_Add_Cloud_Destination(obj: Manage): ManageResponse {
	let cloudObj = obj.cloudDestination
	cloudObj.id = uuidv4()
	cloudObj.useHttps = Boolean(cloudObj.useHttps)
	cloud_destinations.push(cloudObj)

	logger(`Cloud Destination Added: ${getCloudDestinationUrl(cloudObj)}`, 'info')

	StartCloudDestination(cloudObj.id)

	return { result: 'cloud-destination-added-successfully' }
}

function TallyArbiter_Edit_Cloud_Destination(obj: Manage): ManageResponse {
	let cloudObj = obj.cloudDestination
	cloudObj.useHttps = Boolean(cloudObj.useHttps)

	for (let i = 0; i < cloud_destinations.length; i++) {
		if (cloud_destinations[i].id === cloudObj.id) {
			cloud_destinations[i].host = cloudObj.host
			cloud_destinations[i].port = cloudObj.port
			cloud_destinations[i].key = cloudObj.key
			cloud_destinations[i].useHttps = cloudObj.useHttps
			break
		}
	}

	for (let i = 0; i < cloud_destinations_sockets.length; i++) {
		if (cloud_destinations_sockets[i].id === cloudObj.id) {
			cloud_destinations_sockets[i].host = cloudObj.host
			cloud_destinations_sockets[i].port = cloudObj.port
			cloud_destinations_sockets[i].key = cloudObj.key
			cloud_destinations_sockets[i].useHttps = cloudObj.useHttps
			break
		}
	}

	//something was changed so we need to stop, give it time to disconnect, and then restart the connection
	StopCloudDestination(cloudObj.id)
	setTimeout(StartCloudDestination, 1000, cloudObj.id)

	logger(`Cloud Destination Edited: ${getCloudDestinationUrl(cloudObj)}`, 'info')

	return { result: 'cloud-destination-edited-successfully' }
}

function TallyArbiter_Delete_Cloud_Destination(obj: Manage): ManageResponse {
	let cloudObj = GetCloudDestinationById(obj.cloudId)
	let cloudId = obj.cloudId

	for (let i = 0; i < cloud_destinations.length; i++) {
		if (cloud_destinations[i].id === cloudId) {
			StopCloudDestination(cloudId)
			cloud_destinations.splice(i, 1)
			break
		}
	}

	logger(`Cloud Destination Deleted: ${cloudObj.host}:${cloudObj.port}`, 'info')

	return { result: 'cloud-destination-deleted-successfully' }
}

function TallyArbiter_Add_Cloud_Key(obj: Manage): ManageResponse {
	cloud_keys.push(obj.key)

	logger(`Cloud Key Added: ${obj.key}`, 'info')

	return { result: 'cloud-key-added-successfully' }
}

function TallyArbiter_Delete_Cloud_Key(obj: Manage): ManageResponse {
	for (let i = 0; i < cloud_keys.length; i++) {
		if (cloud_keys[i] === obj.key) {
			cloud_keys.splice(i, 1)
			break
		}
	}

	DeleteCloudClients(obj.key)

	logger(`Cloud Key Deleted: ${obj.key}`, 'info')

	return { result: 'cloud-key-deleted-successfully' }
}

function TallyArbiter_Remove_Cloud_Client(obj: Manage): ManageResponse {
	let ipAddress = null
	let key = null
	let clientRemoved = false
	for (let i = 0; i < cloud_clients.length; i++) {
		if (cloud_clients[i].id === obj.id) {
			//disconnect the cloud client
			ipAddress = cloud_clients[i].ipAddress
			key = cloud_clients[i].key
			const clientSocket = io.sockets.sockets.get(cloud_clients[i].socketId)
			if (clientSocket) {
				clientSocket.disconnect(true)
				clientRemoved = true
			}
			cloud_clients.splice(i, 1)
			break
		}
	}

	if (clientRemoved) {
		logger(`Cloud Client Removed: ${obj.id}  ${ipAddress}  ${key}`, 'info')
		return { result: 'cloud-client-removed-successfully' }
	} else {
		return { result: 'cloud-client-not-removed', error: 'Cloud client not found.' }
	}
}

function TallyArbiter_Add_User(obj: Manage): ManageResponse {
	if (addUser(obj.user)) {
		logger(`User Added: ${obj.user.username}`, 'info')
		WarnAboutDefaultPasswords()
		return { result: 'user-added-successfully' }
	} else {
		return { result: 'error', error: 'User already exists.' }
	}
}

function TallyArbiter_Edit_User(obj: Manage): ManageResponse {
	if (editUser(obj.user)) {
		logger(`User Edited: ${obj.user.username}`, 'info')
		WarnAboutDefaultPasswords()
		return { result: 'user-edited-successfully' }
	} else {
		return { result: 'error', error: 'User not found.' }
	}
}

function TallyArbiter_Delete_User(obj: Manage): ManageResponse {
	if (deleteUser(obj.user)) {
		logger(`User Deleted: ${obj.user.username}`, 'info')
		WarnAboutDefaultPasswords()
		return { result: 'user-deleted-successfully' }
	} else {
		return { result: 'error', error: 'User not found.' }
	}
}

function GetSourceBySourceId(sourceId: string): Source {
	//gets the Source object by id
	return sources.find(({ id }) => id === sourceId)
}

export function GetBusByBusId(busId: string): BusOption {
	//gets the Bus object by id
	return currentConfig.bus_options.find(({ id }) => id === busId)
}

//gets the Device object by id, or undefined when no such device exists.
//
//This used to fabricate a { id: 'unassigned', name: 'Unassigned' } stand-in rather than
//returning undefined, which made every `if (!device)` guard in this file unreachable and
//let callers read fields the stand-in never had. It also meant the `Device` return
//annotation was not enforced: the object only type-checked because it was inferred as any.
//Callers that just need something printable should use GetDeviceNameByDeviceId below.
//
//'unassigned' is not a device id -- it is the sentinel a listener client carries when it is
//not pointed at a device -- so it never resolves to a device.
function GetDeviceByDeviceId(deviceId: string): Device | undefined {
	if (deviceId === 'unassigned') return undefined

	return devices.find(({ id }) => id === deviceId)
}

//Display counterpart to GetDeviceByDeviceId, for log lines and messages that only need a
//label. Keeps the old 'Unassigned' fallback, which several callers below print for devices
//that have already been deleted.
function GetDeviceNameByDeviceId(deviceId: string): string {
	return GetDeviceByDeviceId(deviceId)?.name ?? 'Unassigned'
}

function GetTSLClientById(tslClientId: string): TSLClient {
	//gets the TSL Client by the Id
	return tslListenerProvider.tsl_clients.find(({ id }) => id === tslClientId)
}

function GetCloudDestinationById(cloudId: string): CloudDestination {
	//gets the Cloud Destination by the Id
	return cloud_destinations.find(({ id }) => id === cloudId)
}

function GetCloudClientById(cloudClientId: string): CloudClient {
	//gets the Cloud Client by the Id
	return cloud_clients.find(({ id }) => id === cloudClientId)
}

function GetCloudClientBySocketId(socket: string): CloudClient {
	//gets the Cloud Client by the Socket Id
	return cloud_clients.find(({ socketId }) => socketId === socket)
}

function AddListenerClient(
	socketId: string,
	deviceId: string,
	internalId: string | undefined,
	listenerType: string,
	ipAddress: string,
	datetimeConnected: number,
	canBeReassigned = true,
	canBeFlashed = true,
	supportsChat = false,
): string {
	const { match, contested } = findReturningClient(
		listener_clients,
		{ internalId, listenerType, deviceId, ipAddress },
		socketId,
	)
	const id = match?.id || (contested.length === 0 && recallId(listenerType, internalId)) || uuidv4()

	let clientObj: ListenerClient = {
		id: id,
		socketId: socketId,
		deviceId: deviceId,
		internalId: internalId || id,
		listenerType: listenerType,
		ipAddress: ipAddress,
		datetime_connected: datetimeConnected,
		canBeReassigned: canBeReassigned,
		canBeFlashed: canBeFlashed,
		supportsChat: supportsChat,
		inactive: false,
	}

	if (match) {
		clientObj = Object.assign(match, clientObj)
	} else {
		listener_clients.push(clientObj)
	}

	for (const previous of contested) {
		TakeOverIfGone(previous, clientObj)
	}

	let message = `Listener Client Connected: ${clientObj.ipAddress.replace('::ffff:', '')} (${clientObj.listenerType}) at ${new Date()}`
	SendMessage('server', null, message)

	for (const device of devices) {
		UpdateListenerClients(device.id)
	}

	UpdateSockets('listener_clients')
	UpdateCloud('listener_clients')

	return clientObj.id
}

//long enough for firmware that is blocked by one of its own animations to answer
const LISTENER_PROBE_TIMEOUT = 10 * 1000
const listenerProbes = new Map<string, Promise<boolean>>()

//A listener that loses power comes back before the server has noticed that its old
//connection is dead. It is listed under a new id until the old connection has been
//checked, and takes its old id back if nothing answers there.
async function TakeOverIfGone(previous: ListenerClient, successor: ListenerClient) {
	const { socketId } = previous
	const socket = io.sockets.sockets.get(socketId)

	if (socket) {
		//one check per connection: a relay listener has a client for every group on it
		if (!listenerProbes.has(socketId)) {
			const probe = isSocketAlive(socket, LISTENER_PROBE_TIMEOUT)
			listenerProbes.set(socketId, probe)
			probe.then(() => listenerProbes.delete(socketId))
		}
		if (await listenerProbes.get(socketId)) return
		//marks everything on that connection inactive
		socket.disconnect(true)
	}

	if (handOverId(listener_clients, previous, successor)) {
		logger(`Listener Client ${successor.id} (${successor.listenerType}) is back on a new connection.`, 'info')
		UpdateSockets('listener_clients')
		UpdateCloud('listener_clients')
	}
}

function UpdateListenerClients(deviceId: string) {
	//name only, for the log line below -- clients can still be pointed at a device that has
	//since been deleted, and that is what CheckListenerClients reassigns them away from
	const deviceName = GetDeviceNameByDeviceId(deviceId)
	for (const listenerClient of listener_clients.filter((l) => l.deviceId == deviceId && !l.inactive)) {
		logger(`Sending device states to Listener Client: ${listenerClient.id} - ${deviceName}`, 'info-quiet')
		io.to(`device-${deviceId}`).emit('device_states', getDeviceStates(deviceId))
	}
}

function ReassignListenerClient(clientId: string, oldDeviceId: string, deviceId: string) {
	for (let i = 0; i < listener_clients.length; i++) {
		if (listener_clients[i].id === clientId) {
			if (listener_clients[i].canBeReassigned) {
				io.to(listener_clients[i].socketId).emit('reassign', oldDeviceId, deviceId, listener_clients[i].internalId)
			}
			break
		}
	}
}

function DeactivateListenerClient(socketId) {
	for (let i = 0; i < listener_clients.length; i++) {
		if (listener_clients[i].socketId === socketId) {
			listener_clients[i].inactive = true
			listener_clients[i].datetime_inactive = new Date().getTime()
			let message = `Listener Client Disconnected: ${listener_clients[i].ipAddress.replace('::ffff:', '')} (${listener_clients[i].listenerType}) at ${new Date()}`
			SendMessage('server', null, message)
		}
	}

	UpdateSockets('listener_clients')
	UpdateCloud('listener_clients')
}

function DeleteInactiveListenerClients() {
	let changesMade = false
	for (let i = listener_clients.length - 1; i >= 0; i--) {
		if (listener_clients[i].inactive === true) {
			let dtNow = new Date().getTime()
			if (dtNow - listener_clients[i].datetime_inactive > 1000 * 60 * 60) {
				//1 hour
				logger(`Inactive Client removed: ${listener_clients[i].id}`, 'info')
				rememberId(listener_clients[i])
				listener_clients.splice(i, 1)
				changesMade = true
			}
		}
	}

	if (changesMade) {
		UpdateSockets('listener_clients')
		UpdateCloud('listener_clients')
	}

	setTimeout(DeleteInactiveListenerClients, 5 * 1000) // runs every 5 seconds
}

function FlashListenerClient(listenerClientId): FlashListenerClientResponse | void {
	let listenerClientObj = listener_clients.find(({ id }) => id === listenerClientId)

	if (listenerClientObj) {
		if (listenerClientObj.cloudConnection) {
			let cloudClientSocketId = GetCloudClientById(listenerClientObj.cloudClientId).socketId
			const cloudClientSocket = io.sockets.sockets.get(cloudClientSocketId)
			if (cloudClientSocket) {
				cloudClientSocket.emit('flash', listenerClientId)
			}
		} else {
			if (listenerClientObj.canBeFlashed) {
				io.to(listenerClientObj.socketId).emit('flash', listenerClientObj.internalId)
				return { result: 'flash-sent-successfully', listenerClientId: listenerClientId }
			} else {
				return { result: 'flash-not-sent', listenerClientId: listenerClientId, error: 'listener-client-not-supported' }
			}
		}
	} else {
		return { result: 'flash-not-sent', listenerClientId: listenerClientId, error: 'listener-client-not-found' }
	}
}

function MessageListenerClient(
	listenerClientId: { relayGroupId?: string; gpoGroupId?: string },
	type: string,
	socketid: string,
	message: string,
): MessageListenerClientResponse | void {
	//single choke point for the direct-to-listener relay: both the producer's
	//`messaging_client` handler and the inbound cloud relay funnel through here, so
	//blocking the `messaging` room alone would have left this path wide open
	if (!isChatEnabled(currentConfig)) {
		return { result: 'message-not-sent', listenerClientId: listenerClientId, error: 'chat-disabled' }
	}

	let listenerClientObj = listener_clients.find(({ id }) => id === listenerClientId)

	if (listenerClientObj) {
		if (listenerClientObj.cloudConnection) {
			let cloudClientSocketId = GetCloudClientById(listenerClientObj.cloudClientId).socketId
			const cloudClientSocket = io.sockets.sockets.get(cloudClientSocketId)
			if (cloudClientSocket) {
				cloudClientSocket.emit('messaging_client', listenerClientId, type, socketid, message)
			}
		} else {
			if (listenerClientObj.canBeFlashed) {
				if (!listenerClientObj.relayGroupId && !listenerClientId.gpoGroupId) {
					io.to(listenerClientObj.socketId).emit('messaging_client', type, socketid, message)
					return { result: 'message-sent-successfully', listenerClientId: listenerClientId }
				} else {
					return {
						result: 'message-not-sent',
						listenerClientId: listenerClientId,
						error: 'listener-client-not-supported',
					}
				}
			} else {
				return {
					result: 'message-not-sent',
					listenerClientId: listenerClientId,
					error: 'listener-client-not-supported',
				}
			}
		}
	} else {
		return { result: 'message-not-sent', listenerClientId: listenerClientId, error: 'listener-client-not-found' }
	}
}

// ============================================================================
// Sony VISCA over IP tally support
// ----------------------------------------------------------------------------
// EXPERIMENTAL: none of this has been verified against real hardware. Every
// byte sequence below is transcribed from Sony's published command lists and
// is cited with its source. If your camera behaves differently, correct the
// constants in this one block -- no VISCA bytes are constructed anywhere else.
//
// PRIMARY SOURCE (framing + single-lamp tally), read directly from the PDF:
//   Sony "VISCA Command List", Software Version 2.00, doc E-042-100-12 (1),
//   covering BRC-X400/X401, SRG-X400/X402/201M2, SRG-X120/HD1M2, pp. 9-11 and
//   the TALLY row of the command list.
//   https://shop.ccisolutions.com/StoreFront/jsp/pdf/SON-SRGX400_visca_commandList.pdf
//   (dealer-hosted copy of Sony's document; pro.sony blocks automated fetches)
//
// SOURCE (red/green two-lamp tally):
//   Sony "VISCA Command List", Software Version 1.00, doc 5-042-055-11 (1),
//   covering ILME-FR7 / ILME-FR7K, "Command List (6/6)" -- the TALLY category
//   has two rows, RED and GREEN.
//   https://www.manualslib.com/manual/2854210/Sony-Ilme-Fr7.html?page=17
//
// SOURCE (SRG-A40/A12 has the single-lamp TALLY command but NO green row):
//   Sony SRG-A40/A12 VISCA/CGI Command List
//   https://www.manualslib.com/manual/3106426/Sony-Srg-A40.html?page=19
//
// SOURCE (camera-side prerequisite):
//   Sony ILME-FR7 Help Guide, "Connecting a Tally Signal" -- the camera menu
//   item [Technical] > [Tally] > [Tally Control] must be set to [External]
//   before VISCA tally commands have any effect.
//   https://helpguide.sony.net/ilc/2240/v1/en/contents/TP1000673481.html
// ============================================================================

// UDP port for VISCA over IP. Per the BRC-X400 command list p. 9 this is fixed
// at 52381 and the Device model currently has no field to override it.
const VISCA_PORT = 52381

// Message header, 8 bytes (BRC-X400 command list pp. 10-11):
//   bytes 0-1  payload type
//   bytes 2-3  payload length, big-endian
//   bytes 4-7  sequence number, big-endian
const VISCA_PAYLOAD_TYPE_COMMAND = [0x01, 0x00] // "VISCA command"
const VISCA_PAYLOAD_TYPE_CONTROL = [0x02, 0x00] // "Control command"

// Control-command payload 0x01 = RESET: "Resets the sequence number to 0. The
// value that was set as the sequence number is ignored." (p. 11)
const VISCA_CONTROL_RESET = [0x01]

// Peripheral device address. "VISCA over IP cannot reflect each address to the
// address of the VISCA message" -- the address is locked to 1, so the first
// byte of every payload is 0x81. (BRC-X400 command list pp. 10, 13)
const VISCA_ADDRESS = 0x81

// TALLY ON/OFF -- "8x 01 7E 01 0A 00 0p FF", p: 2=On, 3=Off.
// This is the single lamp on BRC/SRG bodies and the RED lamp on the FR7.
const VISCA_CMD_TALLY_ON = [VISCA_ADDRESS, 0x01, 0x7e, 0x01, 0x0a, 0x00, 0x02, 0xff]
const VISCA_CMD_TALLY_OFF = [VISCA_ADDRESS, 0x01, 0x7e, 0x01, 0x0a, 0x00, 0x03, 0xff]

// GREEN TALLY ON/OFF -- "8x 01 7E 04 1A 00 0p FF", p: 2=On, 3=Off.
// Documented for ILME-FR7/FR7K. NOTE: the SRG-A40/A12 command list does NOT
// list a green row, so this may be a no-op on SRG-A bodies.
const VISCA_CMD_GREEN_TALLY_ON = [VISCA_ADDRESS, 0x01, 0x7e, 0x04, 0x1a, 0x00, 0x02, 0xff]
const VISCA_CMD_GREEN_TALLY_OFF = [VISCA_ADDRESS, 0x01, 0x7e, 0x04, 0x1a, 0x00, 0x03, 0xff]

// "Expiration time for an on status of the tally lamp: The tally lamp is turned
// off if not receiving an ON command from any controller for 15 seconds after
// receiving an ON command of TALLY ON/OFF." (BRC-X400 command list p. 12)
// So a lit lamp has to be refreshed or the camera drops it mid-shot. We re-send
// the current state well inside that window while any lamp is lit.
const VISCA_TALLY_EXPIRY_MS = 15000
const VISCA_TALLY_REFRESH_MS = 5000

interface ViscaCameraState {
	socket: dgram.Socket
	sequence: number
	// IP and variant this state was last driven with. Held here rather than
	// captured in the keepalive closure so that a config edit can never leave a
	// timer firing at a stale address, and so teardown knows which camera and
	// which lamps to extinguish.
	cameraIP: string
	redGreen: boolean
	// last state we pushed, re-sent by the keepalive timer
	lastCommands: number[][]
	refreshTimer?: ReturnType<typeof setInterval>
}

// Per-device VISCA state, keyed by device id. VISCA over IP needs an
// incrementing sequence number per camera plus a socket to send from, and
// UpdateCamera's switch has nowhere to keep that.
const viscaCameraStates = new Map<string, ViscaCameraState>()

function GetViscaCameraState(deviceId: string, cameraIP: string): ViscaCameraState | undefined {
	let state = viscaCameraStates.get(deviceId)

	if (state) {
		return state
	}

	try {
		const socket = dgram.createSocket('udp4')
		// A socket-level error (ICMP port unreachable, etc.) is emitted
		// asynchronously and would be an uncaught exception if unhandled.
		socket.on('error', (err) => {
			logger(`VISCA socket error for device ${deviceId}: ${err.message}`, 'error')
		})

		state = { socket: socket, sequence: 0, cameraIP: cameraIP, redGreen: false, lastCommands: [] }
		viscaCameraStates.set(deviceId, state)

		// First contact with this camera: reset the sequence number so the
		// camera and Tally Arbiter agree on where the count starts.
		SendViscaPacket(state, deviceId, cameraIP, VISCA_PAYLOAD_TYPE_CONTROL, VISCA_CONTROL_RESET, true)

		return state
	} catch (error) {
		logger(`Unable to create VISCA socket for device ${deviceId}: ${error}`, 'error')
		return undefined
	}
}

// Builds the 8-byte header + payload, logs it as hex, and fires it off.
// Never throws: UpdateCamera runs inside an RxJS subscriber via
// UpdateDeviceState, and a throw here would disrupt tally for other devices.
function SendViscaPacket(
	state: ViscaCameraState,
	deviceId: string,
	cameraIP: string,
	payloadType: number[],
	payload: number[],
	isControl = false,
	onComplete?: () => void,
): void {
	let completed = false
	const complete = () => {
		if (completed) {
			return
		}
		completed = true
		onComplete?.()
	}

	try {
		// The sequence number of a RESET control packet is ignored by the
		// camera, but the field still has to be present.
		if (!isControl) {
			state.sequence = (state.sequence + 1) >>> 0
		}

		const packet = Buffer.alloc(8 + payload.length)
		packet[0] = payloadType[0]
		packet[1] = payloadType[1]
		packet.writeUInt16BE(payload.length, 2)
		packet.writeUInt32BE(isControl ? 1 : state.sequence, 4)
		Buffer.from(payload).copy(packet, 8)

		const hex = packet.toString('hex').toUpperCase().replace(/(..)/g, '$1 ').trim()

		logger(`Sending Sony VISCA packet to ${cameraIP}:${VISCA_PORT} -> ${hex}`, 'info-quiet')

		state.socket.send(packet, VISCA_PORT, cameraIP, (err) => {
			if (err) {
				logger(`Error sending VISCA packet to ${cameraIP}: ${err.message}`, 'error')
			}
			complete()
		})
	} catch (error) {
		logger(`Error building/sending VISCA packet for device ${deviceId}: ${error}`, 'error')
		// the send callback will never fire, so release the waiter here
		complete()
	}
}

// Tears down the socket and keepalive timer for a device that is no longer this
// VISCA camera (deleted, camera fields cleared, model changed, or IP changed).
// Without this the refresh timer would keep re-lighting the lamp forever.
//
// If a lamp was lit we explicitly extinguish it first, addressed to the IP and
// variant the state was last driven with -- i.e. the OLD camera. Relying on the
// camera's own 15 second expiry instead would leave the old camera lit for up
// to 15 seconds while the newly configured one also lights, which on an IP edit
// means two cameras showing tally at once. An OFF is two UDP datagrams at most
// and costs nothing if the camera is already unreachable.
//
// The socket is closed only once those datagrams have been handed to the OS;
// closing immediately after send() can discard them.
function CleanupViscaCameraState(deviceId: string) {
	const state = viscaCameraStates.get(deviceId)

	if (!state) {
		return
	}

	// drop it from the map up front so nothing can pick up a dying state
	viscaCameraStates.delete(deviceId)

	try {
		// the keepalive only runs while something is lit, so its presence tells
		// us whether there is anything to extinguish
		const wasLit = !!state.refreshTimer

		if (state.refreshTimer) {
			clearInterval(state.refreshTimer)
			state.refreshTimer = undefined
		}

		const closeSocket = () => {
			try {
				state.socket.close()
			} catch (error) {
				logger(`Error closing VISCA socket for device ${deviceId}: ${error}`, 'error')
			}
		}

		if (!wasLit) {
			closeSocket()
			return
		}

		const offCommands = state.redGreen ? [VISCA_CMD_TALLY_OFF, VISCA_CMD_GREEN_TALLY_OFF] : [VISCA_CMD_TALLY_OFF]

		let pending = offCommands.length

		for (const command of offCommands) {
			SendViscaPacket(state, deviceId, state.cameraIP, VISCA_PAYLOAD_TYPE_COMMAND, command, false, () => {
				pending--
				if (pending === 0) {
					closeSocket()
				}
			})
		}
	} catch (error) {
		logger(`Error cleaning up VISCA state for device ${deviceId}: ${error}`, 'error')
	}
}

// Sends the absolute desired lamp state and keeps it refreshed.
//
// We send the absolute state of every lamp we control on every call -- red =
// program, green = preview -- which is idempotent, produces no intermediate
// off state, and is still unconditional (not send-on-change), so a dropped UDP
// packet self-corrects on the next tally transition. Cost is 1 packet per
// transition for sony_visca and 2 for sony_visca_rg, plus the keepalive below.
function UpdateSonyViscaTally(deviceId: string, cameraIP: string, inPgm: boolean, inPvw: boolean, redGreen: boolean) {
	const state = GetViscaCameraState(deviceId, cameraIP)

	if (!state) {
		return
	}

	// keep the state pointed at the live config; the keepalive and teardown both
	// read these rather than closing over the values passed in on one call
	state.cameraIP = cameraIP
	state.redGreen = redGreen

	const commands: number[][] = []

	if (redGreen) {
		// Program lights the red lamp, preview lights the green lamp.
		commands.push(inPgm ? VISCA_CMD_TALLY_ON : VISCA_CMD_TALLY_OFF)
		commands.push(inPvw ? VISCA_CMD_GREEN_TALLY_ON : VISCA_CMD_GREEN_TALLY_OFF)
	} else {
		// Single lamp: program or preview both light it.
		commands.push(inPgm || inPvw ? VISCA_CMD_TALLY_ON : VISCA_CMD_TALLY_OFF)
	}

	state.lastCommands = commands

	for (const command of commands) {
		SendViscaPacket(state, deviceId, cameraIP, VISCA_PAYLOAD_TYPE_COMMAND, command)
	}

	// Keepalive: without this the camera drops the lamp after
	// VISCA_TALLY_EXPIRY_MS. Only runs while something is lit.
	const anythingLit = inPgm || inPvw

	if (state.refreshTimer) {
		clearInterval(state.refreshTimer)
		state.refreshTimer = undefined
	}

	if (anythingLit) {
		state.refreshTimer = setInterval(() => {
			for (const command of state.lastCommands) {
				SendViscaPacket(state, deviceId, state.cameraIP, VISCA_PAYLOAD_TYPE_COMMAND, command)
			}
		}, VISCA_TALLY_REFRESH_MS)
		// Do not hold the process open just for a tally refresh.
		state.refreshTimer.unref?.()
	}
}

function UpdateCamera(deviceId: string) {
	const device = GetDeviceByDeviceId(deviceId)

	if (!device?.cameraIP || !device.cameraModel) {
		//only proceed if both camera IP and model are set
		CleanupViscaCameraState(deviceId)
		return
	}

	logger(`Updating camera for device: ${device.name} (Camera: ${device.cameraModel})`, 'info-quiet')

	const deviceState = getDeviceStates(deviceId)

	const pgmBusOption = currentConfig.bus_options.find((b) => b.type === 'program')
	const pvwBusOption = currentConfig.bus_options.find((b) => b.type === 'preview')

	const pgmBus = pgmBusOption && deviceState.find((bus) => bus.busId === pgmBusOption.id)
	const pvwBus = pvwBusOption && deviceState.find((bus) => bus.busId === pvwBusOption.id)

	const inPgm = pgmBus && pgmBus.sources.length > 0
	//the camera's own lamp only -- Tally Arbiter's own idea of preview for this device (UI,
	//listener clients, device actions) is untouched, since everything else still reads pvwBus/inPvw
	const inPvw = !device.cameraPreviewDisabled && pvwBus && pvwBus.sources.length > 0

	//if this device was previously a VISCA camera and no longer is, release its socket and keepalive
	if (device.cameraModel !== 'sony_visca' && device.cameraModel !== 'sony_visca_rg') {
		CleanupViscaCameraState(deviceId)
	}

	switch (device.cameraModel) {
		case 'canon_xc': {
			//one request for the single absolute state we want, not clear-then-set: firing an
			//unconditional tally=off alongside a conditional tally=on as two separate unawaited
			//requests races over the network, and whichever lands last wins -- an off that arrives
			//after the on silently clears the lamp we just meant to light. Program wins ties (both
			//true is an edge case, not a state this lamp can actually represent).
			const query = inPgm
				? 'f.tally=on&f.tally.mode=program'
				: inPvw
					? 'f.tally=on&f.tally.mode=preview'
					: 'f.tally=off'

			logger(`Sending Canon XC command to set camera ${inPgm ? 'ON AIR' : inPvw ? 'PREVIEW' : 'OFF'}`, 'info-quiet')
			//a bare axios.get() with no .catch() is an unhandled rejection if the camera is unreachable,
			//which terminates the process on modern Node. UpdateCamera is now also reachable from the
			//device edit handler, so a mistyped camera IP must not be fatal.
			axios
				.get(`http://${device.cameraIP}/-wvhttp-01-/control.cgi?${query}`)
				.catch((error) => logger(`Error sending Canon XC command to ${device.cameraIP}: ${error}`, 'error'))
			break
		}
		case 'sony_visca':
			//single tally lamp: program or preview both light it
			UpdateSonyViscaTally(deviceId, device.cameraIP, !!inPgm, !!inPvw, false)
			break
		case 'sony_visca_rg':
			//separate lamps: program lights red, preview lights green
			UpdateSonyViscaTally(deviceId, device.cameraIP, !!inPgm, !!inPvw, true)
			break
		default:
			console.log(`Camera model ${device.cameraModel} not supported for tally updates.`)
	}
}

function AddCloudClient(socketId, key, ipAddress, datetimeConnected) {
	const cloudClientObj: CloudClient = {
		id: uuidv4(),
		socketId: socketId,
		key: key,
		ipAddress: ipAddress,
		datetimeConnected: datetimeConnected,
		inactive: false,
	}

	cloud_clients.push(cloudClientObj)

	UpdateSockets('cloud_clients')

	return cloudClientObj.id
}

function DeleteCloudClients(key) {
	for (let i = cloud_clients.length - 1; i >= 0; i--) {
		if (cloud_clients[i].key === key) {
			const clientSocket = io.sockets.sockets.get(cloud_clients[i].socketId)
			if (clientSocket) {
				clientSocket.disconnect(true)
			}
			cloud_clients.splice(i, 1)
		}
	}

	UpdateSockets('cloud_clients')
}

function CheckCloudClients(socketId) {
	//check the list of cloud clients and if the socket is present, delete it, because they just disconnected
	let cloudClientId = null

	if (socketId !== null) {
		for (let i = 0; i < cloud_clients.length; i++) {
			if (cloud_clients[i].socketId === socketId) {
				cloudClientId = cloud_clients[i].id
				logger(`Cloud Client Disconnected: ${cloud_clients[i].ipAddress}`, 'info')
				cloud_clients.splice(i, 1)
				break
			}
		}
	}

	DeleteCloudArrays(cloudClientId)
	UpdateSockets('cloud_clients')
}

function DeleteCloudArrays(cloudClientId) {
	//no other socket connections are using this key so let's remove all sources, devices, and device_sources assigned to this key
	for (let i = sources.length - 1; i >= 0; i--) {
		if (sources[i].cloudConnection) {
			if (sources[i].cloudClientId === cloudClientId) {
				sources.splice(i, 1)
			}
		}
	}

	for (let i = devices.length - 1; i >= 0; i--) {
		if (devices[i].cloudConnection) {
			if (devices[i].cloudClientId === cloudClientId) {
				devices.splice(i, 1)
			}
		}
	}

	for (let i = device_sources.length - 1; i >= 0; i--) {
		if (device_sources[i].cloudConnection) {
			if (device_sources[i].cloudClientId === cloudClientId) {
				device_sources.splice(i, 1)
			}
		}
	}

	for (let i = listener_clients.length - 1; i >= 0; i--) {
		if (listener_clients[i].cloudConnection) {
			if (listener_clients[i].cloudClientId === cloudClientId) {
				listener_clients.splice(i, 1)
			}
		}
	}

	CheckListenerClients()

	UpdateSockets('sources')
	UpdateSockets('devices')
	UpdateSockets('device_sources')
	UpdateSockets('listener_clients')
}

function CheckListenerClients() {
	//checks all listener clients and if a client is connected to a device that no longer exists (due to cloud connection), reassigns to the first device
	let newDeviceId = 'unassigned'
	if (devices.length > 0) {
		newDeviceId = devices[0].id
	}

	for (let i = 0; i < listener_clients.length; i++) {
		//`!GetDeviceByDeviceId(...)` is the check that used to read `.id === 'unassigned'`, back
		//when a missing device came back as a stand-in carrying that id rather than as undefined.
		//Clients already sitting on the 'unassigned' sentinel still match, since that never
		//resolves to a device.
		if (!GetDeviceByDeviceId(listener_clients[i].deviceId)) {
			//this device has been removed, so reassign it to the first index
			ReassignListenerClient(listener_clients[i].id, listener_clients[i].deviceId, newDeviceId)
		}
	}
}

function SendMessage(type: string, socketid: string | null, message: string) {
	//backstop for the outbound fan-out. `type === 'server'` is not chat: those are
	//operational notices (test mode on/off, listener client connect/disconnect) that
	//an operator still needs to see, so they are deliberately let through when chat is
	//off. Anything else is a person talking and gets dropped.
	if (type !== 'server' && !isChatEnabled(currentConfig)) {
		return
	}
	io.to('messaging').emit('messaging', type, socketid, message)
}

function generateAndSendErrorReport(error: Error) {
	if (devmode) return
	if (Sentry !== undefined) Sentry.captureException(error)
	let id = generateErrorReport(error)
	io.emit('server_error', id)
}

// Unpublishes the mDNS advertisement (and tears down the underlying mDNS
// server) so that a stable, UUID-derived service name doesn't linger as a
// stale record after this process exits. Used both by the SIGINT/SIGTERM
// handlers above and by the Electron wrapper's before-quit handler, since
// the latter runs the server in-process and has no OS signal to rely on.
// A safety timeout guarantees this always resolves, even if the mDNS
// server can't reach the network to send its goodbye packets.
let shuttingDown = false
function shutdown(): Promise<void> {
	if (shuttingDown) {
		return Promise.resolve()
	}
	shuttingDown = true
	stopUpdateChecks()

	return new Promise((resolve) => {
		let settled = false
		const finish = () => {
			if (settled) return
			settled = true
			resolve()
		}

		const safetyTimer = setTimeout(finish, 2000)

		try {
			bonjour.unpublishAll(() => {
				clearTimeout(safetyTimer)
				bonjour.destroy()
				finish()
			})
		} catch (err) {
			clearTimeout(safetyTimer)
			finish()
		}
	})
}

startUp()

export { logFilePath, getConfigRedacted, generateAndSendErrorReport, shutdown }
