// Runs the built server, because the source classes can't be imported on their own. Run `npm run build` first.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import dgram from 'node:dgram'
import { once } from 'node:events'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { io } from 'socket.io-client'
import TSL5 from 'tsl-umd-v5'

const root = path.resolve(import.meta.dirname, '..')
const busNames = { e393251c: 'preview', '334e4eda': 'program' }

const tsl31 = (address, bus) =>
	Buffer.concat([
		Buffer.from([0x80 + address, { off: 0, preview: 1, program: 2 }[bus]]),
		Buffer.from(`CAM ${address}`.padEnd(16)),
	])
const tsl5 = (wrapped) => (address, bus) =>
	new TSL5().constructPacket(
		{
			screen: 0,
			index: address,
			display: { text: `CAM ${address}`, rh_tally: { off: 0, program: 1, preview: 2 }[bus] },
		},
		wrapped,
	)
// One packet holding a display message for each address
const tsl5Multi = (...tallies) => {
	const messages = tallies.map(([address, bus]) => tsl5(false)(address, bus).subarray(6))
	const data = Buffer.concat([Buffer.alloc(6), ...messages])
	data.writeUInt16LE(data.length - 2, 0)
	return data
}

async function getFreePort() {
	const server = net.createServer().listen(0)
	await once(server, 'listening')
	const { port } = server.address()
	server.close()
	await once(server, 'close')
	return port
}

async function startServer(t, sourceTypeId) {
	const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'tallyarbiter-tsl-'))
	const port = await getFreePort()
	const httpPort = await getFreePort()
	fs.mkdirSync(path.join(appData, 'TallyArbiter'))
	fs.writeFileSync(
		path.join(appData, 'TallyArbiter', 'config.json'),
		JSON.stringify({
			update_check_enabled: false,
			sources: [{ id: 'tsl', name: 'tsl', sourceTypeId, enabled: true, data: { port } }],
			devices: ['1', '2'].map((id) => ({ id, name: id, description: '', enabled: true, linkedBusses: [] })),
			device_sources: ['1', '2'].map((id) => ({ id: `ds${id}`, deviceId: id, sourceId: 'tsl', address: id, bus: '' })),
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
		server.kill('SIGKILL')
		await exited
		fs.rmSync(appData, { recursive: true, force: true })
	})

	await once(ui, 'connect')
	for (let i = 0; ; i++) {
		ui.emit('sources')
		const [sources] = await once(ui, 'sources')
		if (sources[0]?.connected) break
		assert.ok(i < 50, `source never started listening\n${log}`)
		await sleep(100)
	}

	// Every change is logged to a file by device source id. The device_states event is no use here: for a source
	// that reports one address at a time it only covers the last one.
	const getBusses = () => {
		const folder = path.join(appData, 'TallyArbiter', 'TallyData')
		const log = fs.readdirSync(folder).map((file) => fs.readFileSync(path.join(folder, file), 'utf8'))
		const changes = [...log.join('').matchAll(/^\[.*?\] (.*),$/gm)].map((match) => JSON.parse(match[1]))
		const busses = Object.assign({}, ...changes)
		return ['ds1', 'ds2'].map((id) => busses[id]?.map((bus) => busNames[bus]).join('+') || 'off')
	}
	const expectBusses = async (expected, message) => {
		let actual
		for (let i = 0; i < 20; i++) {
			actual = getBusses()
			if (actual.join() === expected.join()) return
			await sleep(100)
		}
		assert.deepEqual(actual, expected, `${message}\n${log}`)
	}
	const assertNothingThrown = () => {
		const folder = path.join(appData, 'TallyArbiter', 'ErrorReports')
		const reports = fs.existsSync(folder) ? fs.readdirSync(folder) : []
		const thrown = reports.map((file) => JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8')).stacktrace)
		assert.deepEqual(
			thrown.filter((stack) => stack.includes('TSL')),
			[],
		)
	}
	return { port, expectBusses, assertNothingThrown }
}

for (const [name, sourceTypeId, packet] of [
	['TSL 3.1 TCP', 'dc75100e', tsl31],
	['TSL 5.0 TCP, unwrapped', '560d3065', tsl5(false)],
	['TSL 5.0 TCP, DLE/STX wrapped', '560d3065', tsl5(true)],
]) {
	test(name, { timeout: 60000 }, async (t) => {
		const { port, expectBusses, assertNothingThrown } = await startServer(t, sourceTypeId)
		const socket = net.connect(port, '127.0.0.1').setNoDelay()
		await once(socket, 'connect')
		t.after(() => socket.destroy())

		socket.write(packet(1, 'program'))
		await expectBusses(['program', 'off'], 'one packet in one read')

		const split = packet(1, 'preview')
		socket.write(split.subarray(0, 1))
		await sleep(200)
		socket.write(split.subarray(1))
		await expectBusses(['preview', 'off'], 'split after one byte')

		socket.write(Buffer.concat([packet(1, 'program'), packet(2, 'preview')]))
		await expectBusses(['program', 'preview'], 'two packets in one read')

		const joined = Buffer.concat([packet(1, 'off'), packet(2, 'program')])
		socket.write(joined.subarray(0, -3))
		await sleep(200)
		socket.write(Buffer.concat([joined.subarray(-3), packet(1, 'preview')]))
		await expectBusses(['preview', 'program'], 'a read ending inside the second packet')

		assertNothingThrown()
	})
}

test('TSL 5.0 TCP, several display messages in one packet', { timeout: 60000 }, async (t) => {
	const { port, expectBusses, assertNothingThrown } = await startServer(t, '560d3065')
	const socket = net.connect(port, '127.0.0.1')
	t.after(() => socket.destroy())
	socket.write(tsl5Multi(['1', 'program'], ['2', 'preview']))
	await expectBusses(['program', 'preview'], 'both displays')
	assertNothingThrown()
})

test('TSL 5.0 UDP', { timeout: 60000 }, async (t) => {
	const { port, expectBusses, assertNothingThrown } = await startServer(t, '54237da7')
	const socket = dgram.createSocket('udp4')
	t.after(() => socket.close())
	const send = (data) => socket.send(data, port, '127.0.0.1')

	send(tsl5(false)(1, 'program'))
	await expectBusses(['program', 'off'], 'one display message')
	send(tsl5Multi(['1', 'preview'], ['2', 'program']))
	await expectBusses(['preview', 'program'], 'two display messages')
	send(tsl5(false)(1, 'program').subarray(0, 14))
	await sleep(200)
	await expectBusses(['preview', 'program'], 'a truncated packet is ignored')
	assertNothingThrown()
})
