// Runs the built server, because the source class can't be imported on its own. Run `npm run build` first.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { io } from 'socket.io-client'

const root = path.resolve(import.meta.dirname, '..')

const sourceTypes = {
	'GV Contribution Tally': '9501c3fc',
	'Ross Carbonite': '039bb9d6',
	'TSL 3.1 TCP': 'dc75100e',
	'TSL 5.0 TCP': '560d3065',
}

async function listen() {
	const server = net.createServer().listen(0)
	await once(server, 'listening')
	return server
}

async function getFreePort() {
	const server = await listen()
	const { port } = server.address()
	server.close()
	await once(server, 'close')
	return port
}

async function connect(port) {
	const socket = net.connect(port, '127.0.0.1')
	await once(socket, 'connect')
	return socket
}

for (const [typeName, sourceTypeId] of Object.entries(sourceTypes)) {
	test(`${typeName} connections`, { timeout: 60000 }, async (t) => {
		const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'tallyarbiter-tcp-'))
		const occupied = await listen()
		const port = await getFreePort()
		const httpPort = await getFreePort()

		const source = (id, port) => ({
			id,
			name: id,
			sourceTypeId,
			enabled: true,
			data: { transport_type: 'tcp', port },
		})
		fs.mkdirSync(path.join(appData, 'TallyArbiter'))
		fs.writeFileSync(
			path.join(appData, 'TallyArbiter', 'config.json'),
			JSON.stringify({
				update_check_enabled: false,
				sources: [source('switcher', port), source('port-in-use', occupied.address().port)],
			}),
		)

		let log = ''
		const server = spawn(process.execPath, [path.join(root, 'dist', 'index.js')], {
			cwd: appData,
			env: { ...process.env, APPDATA: appData, PORT: String(httpPort) },
		})
		server.stdout.on('data', (data) => (log += data))
		server.stderr.on('data', (data) => (log += data))
		const exited = once(server, 'exit')
		const ui = io(`http://127.0.0.1:${httpPort}`)

		t.after(async () => {
			ui.close()
			occupied.close()
			server.kill('SIGKILL')
			await exited
			fs.rmSync(appData, { recursive: true, force: true })
		})

		const isConnected = async (id) => {
			ui.emit('sources')
			const [sources] = await once(ui, 'sources')
			return sources.find((s) => s.id === id).connected
		}
		const waitFor = async (id, expected, message) => {
			for (let i = 0; i < 30; i++) {
				if ((await isConnected(id)) === expected) return
				await sleep(100)
			}
			assert.fail(`${message}: expected connected to become ${expected}\n${log}`)
		}
		// The server writes an error report for every uncaught exception. Only look for the expected one: a
		// Tally Arbiter already running on this machine makes the vMix emulator's fixed port throw as well.
		const assertNotThrown = (text) => {
			const folder = path.join(appData, 'TallyArbiter', 'ErrorReports')
			const reports = fs.existsSync(folder) ? fs.readdirSync(folder) : []
			const thrown = reports.map((file) => JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8')).stacktrace)
			assert.deepEqual(
				thrown.filter((stack) => stack.includes(text)),
				[],
			)
		}

		await once(ui, 'connect')
		await waitFor('switcher', true, 'listening')

		await t.test('a port already in use is logged, not thrown', async () => {
			assert.equal(await isConnected('port-in-use'), false)
			const error = `EADDRINUSE: address already in use :::${occupied.address().port}`
			assertNotThrown(error)
			assert.ok(log.includes(`TCP Server Error: Error: listen ${error}`), log)
		})

		await t.test('a client that reconnects shows as connected again', async () => {
			const first = await connect(port)
			first.end()
			await waitFor('switcher', false, 'client left')
			const second = await connect(port)
			await waitFor('switcher', true, 'client reconnected')
			second.end()
			await waitFor('switcher', false, 'client left again')
		})

		await t.test('one client closing leaves the source connected while another remains', async () => {
			const first = await connect(port)
			const second = await connect(port)
			await waitFor('switcher', true, 'both connected')
			first.end()
			await sleep(500)
			assert.equal(await isConnected('switcher'), true)
			second.end()
			await waitFor('switcher', false, 'last client left')
		})

		await t.test('a connection reset only closes that connection', async () => {
			const socket = await connect(port)
			await waitFor('switcher', true, 'client connected')
			socket.resetAndDestroy()
			await sleep(500)
			assertNotThrown('ECONNRESET')
			await waitFor('switcher', false, 'connection reset')
		})
	})
}
