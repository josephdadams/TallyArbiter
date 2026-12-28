import dgram from 'dgram'
import dns from 'dns'
import net from 'net'
import { logger } from '..'
import { FreePort, UsePort } from '../_decorators/UsesPort.decorator'
import { RegisterTallyInput } from '../_decorators/RegisterTallyInput.decorator'
import { Source } from '../_models/Source'
import { TallyInput } from './_Source'

// Osee GoStream switchers. The same JSON messages can be had in two ways: a "get" is answered with
// a "res", and changes arrive as "pus".
//
//  - TCP: the switcher's general control protocol, on port 19010. Each message is framed as
//    EB A6, a protocol byte (0 for JSON), a 16-bit length covering the JSON and checksum, the JSON,
//    and a CRC-16/MODBUS of everything before it. Numbers are little-endian. Osee doesn't document
//    this, but other open source projects use it with real switchers.
//  - UDP: the protocol Osee publishes for tally light makers, one bare JSON object per datagram:
//    https://osee-tech.com/pages/gostream-firmware
//
// EXPERIMENTAL: neither has been run against a real switcher from here. For UDP, Osee's document
// also leaves these open:
//  - Where replies go. The current revision has one "W/R Port", 19018. An earlier one, quoted in
//    issue #839, has a "Send Port" of 19018 and a "Read Port" of 19019. So we send from 19018 and
//    also listen on 19019, which works whether replies go to the port we sent from or to either
//    of those.
//  - Whether changes are pushed to anyone, or only to whoever asked recently. We keep asking.
//  - Which firmware versions support it.
//
// The TCP framing, and the names of the sources that Osee's document doesn't list, come from
// Bitfocus's Companion module, used under its license:
// https://github.com/bitfocus/companion-module-osee-gostream
//
//   MIT License
//
//   Copyright (c) 2024 Bitfocus AS - Open Source
//
//   Permission is hereby granted, free of charge, to any person obtaining a copy
//   of this software and associated documentation files (the "Software"), to deal
//   in the Software without restriction, including without limitation the rights
//   to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
//   copies of the Software, and to permit persons to whom the Software is
//   furnished to do so, subject to the following conditions:
//
//   The above copyright notice and this permission notice shall be included in all
//   copies or substantial portions of the Software.
//
//   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
//   IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
//   FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
//   AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
//   LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
//   OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
//   SOFTWARE.

const TCP_PORT = 19010
const UDP_PORT = 19018
const LOCAL_PORT = 19018
const LEGACY_REPLY_PORT = 19019

const FRAME_START = Buffer.from([0xeb, 0xa6])
const FRAME_HEADER_SIZE = 5
const CRC_SIZE = 2
const PROTOCOL_JSON = 0

// UDP has no connection to lose, and a dead TCP one can go unnoticed for minutes. So asking
// regularly is how we notice that the switcher has gone, and how tally recovers from a lost push.
const POLL_INTERVAL = 1000
const SILENCE_TIMEOUT = 5000

const BUSSES: Record<string, 'program' | 'preview'> = { pgmTally: 'program', pvwTally: 'preview' }

const SOURCES: [id: number, label: string][] = [
	[1, 'IN1'],
	[2, 'IN2'],
	[3, 'IN3'],
	[4, 'IN4'],
	[4001, 'IN5 / AUX1'],
	[4002, 'IN6 / AUX2'],
	[4003, 'IN7 / AUX3'],
	[4004, 'IN8 / AUX4'],
	[3010, 'Still / MP 1'],
	[3011, 'Still / MP 1 Key'],
	[3020, 'Still / MP 2'],
	[3021, 'Still / MP 2 Key'],
	[5001, 'MultiSource'],
	[2001, 'Color 1'],
	[2002, 'Color 2'],
	[1000, 'Color Bars'],
	[0, 'Black'],
]

// The local UDP ports are fixed, so every UDP source shares one pair of sockets, and what arrives
// is handed to the source whose switcher sent it. They are open while any source is using them.
const users = new Set<OseeGoStreamSource>()
let sockets: { main: dgram.Socket; legacy: dgram.Socket } | undefined

function openSocket(port: number, onError: (error: Error) => void): dgram.Socket {
	const socket = dgram.createSocket('udp4')
	socket.on('error', onError)
	socket.on('message', (message, sender) => {
		for (const user of [...users]) user.handleDatagram(message, sender.address)
	})
	socket.bind(port)
	return socket
}

function closeSocket(socket: dgram.Socket): void {
	try {
		socket.close()
	} catch {
		// already closed
	}
}

function acquireSockets(user: OseeGoStreamSource): void {
	users.add(user)
	if (sockets) return

	const opened = {
		main: openSocket(LOCAL_PORT, (error) => {
			if (sockets !== opened) return
			logger(`Osee GoStream: could not use UDP port ${LOCAL_PORT}: ${error}`, 'error')
			for (const affected of [...users]) affected.connectionLost()
		}),
		legacy: openSocket(LEGACY_REPLY_PORT, (error) => {
			// Probably never needed, so carry on without it.
			logger(`Osee GoStream: could not listen on UDP port ${LEGACY_REPLY_PORT}: ${error}`, 'info')
			closeSocket(opened.legacy)
		}),
	}
	sockets = opened
}

function releaseSockets(user: OseeGoStreamSource): void {
	users.delete(user)
	if (users.size > 0 || !sockets) return
	const { main, legacy } = sockets
	sockets = undefined
	closeSocket(main)
	closeSocket(legacy)
}

function crc16Modbus(data: Buffer): number {
	let crc = 0xffff
	for (const byte of data) {
		crc ^= byte
		for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >> 1) ^ 0xa001 : crc >> 1
	}
	return crc
}

function frame(json: string): Buffer {
	const body = Buffer.from(json)
	const header = Buffer.from([...FRAME_START, PROTOCOL_JSON, 0, 0])
	header.writeUInt16LE(body.length + CRC_SIZE, 3)
	const crc = Buffer.alloc(CRC_SIZE)
	crc.writeUInt16LE(crc16Modbus(Buffer.concat([header, body])))
	return Buffer.concat([header, body, crc])
}

@RegisterTallyInput(
	'c4e7a916',
	'Osee GoStream (EXPERIMENTAL)',
	`Not yet tested against a real switcher. Try TCP first. For UDP, ports ${LOCAL_PORT} and ${LEGACY_REPLY_PORT} must be free on this computer and allowed through its firewall.`,
	[
		{ fieldName: 'ip', fieldLabel: 'IP Address', fieldType: 'text' },
		{
			fieldName: 'transport',
			fieldLabel: 'Connection',
			fieldType: 'dropdown',
			options: [
				{ id: 'tcp', label: 'TCP (control protocol)' },
				{ id: 'udp', label: 'UDP (tally protocol)' },
			],
		},
		// 'number', not 'port': this is the switcher's port. The local ones are fixed.
		{
			fieldName: 'port',
			fieldLabel: `Switcher Port (default ${TCP_PORT} for TCP, ${UDP_PORT} for UDP)`,
			fieldType: 'number',
			optional: true,
		},
	],
)
export class OseeGoStreamSource extends TallyInput {
	private session = 0
	private client: net.Socket | undefined
	private received = Buffer.alloc(0)
	private address: string | undefined
	private pollTimer: NodeJS.Timeout | undefined
	private silenceTimer: NodeJS.Timeout | undefined
	private lastTally = new Map<string, string>()
	private malformedLogged = false

	constructor(source: Source) {
		super(source)
		this.addresses.next(SOURCES.map(([id, label]) => ({ label, address: String(id) })))
		this.connect()
	}

	private connect(): void {
		this.disconnect()
		if (this.source.data.transport === 'udp') {
			this.connectUdp()
		} else {
			this.connectTcp()
		}
		this.silenceTimer = setTimeout(() => {
			logger(`Source: ${this.source.name}  No tally received from the GoStream switcher.`, 'error')
			this.connectionLost()
		}, SILENCE_TIMEOUT)
	}

	private connectTcp(): void {
		const client = new net.Socket()
		this.client = client
		client.setNoDelay(true)
		client.on('connect', () => this.startPolling((json) => client.write(frame(json))))
		client.on('data', (data: Buffer) => this.handleData(data))
		client.on('error', (error) => {
			logger(`Source: ${this.source.name}  GoStream connection error: ${error}`, 'error')
		})
		client.on('close', () => {
			if (this.client === client) this.connectionLost() // otherwise we already replaced or closed it
		})
		client.connect(Number(this.source.data.port) || TCP_PORT, String(this.source.data.ip || '').trim())
	}

	private connectUdp(): void {
		UsePort(LOCAL_PORT, this.source.id)
		UsePort(LEGACY_REPLY_PORT, this.source.id)
		acquireSockets(this)

		// Replies are matched to a source by IP address, so a host name has to be resolved first.
		const session = this.session
		dns.lookup(String(this.source.data.ip || '').trim(), { family: 4 }, (error, address) => {
			if (session !== this.session) return // replaced or closed in the meantime
			if (error || !address) {
				logger(`Source: ${this.source.name}  Could not find the GoStream switcher: ${error || 'no address'}`, 'error')
				this.connectionLost()
				return
			}
			this.address = address
			this.startPolling((json) => {
				// A failed send needs no handling of its own: the silence timer covers it.
				sockets?.main.send(json, Number(this.source.data.port) || UDP_PORT, address, () => {})
			})
		})
	}

	private startPolling(send: (json: string) => void): void {
		const poll = () => {
			for (const id of Object.keys(BUSSES)) send(JSON.stringify({ id, type: 'get', value: [] }))
		}
		poll()
		this.pollTimer = setInterval(poll, POLL_INTERVAL)
	}

	private disconnect(): void {
		this.session++
		clearInterval(this.pollTimer)
		clearTimeout(this.silenceTimer)
		this.address = undefined
		this.lastTally.clear()
		this.malformedLogged = false

		// Cleared before destroying, so that the 'close' handler sees a socket it no longer owns.
		// The 'error' listener stays attached so a late error can't be raised as unhandled.
		const client = this.client
		this.client = undefined
		this.received = Buffer.alloc(0)
		client?.removeAllListeners('connect')
		client?.removeAllListeners('data')
		client?.destroy()

		releaseSockets(this)
		FreePort(LOCAL_PORT, this.source.id)
		FreePort(LEGACY_REPLY_PORT, this.source.id)
	}

	/** Called on silence or a closed connection, and by the shared UDP socket if it fails. */
	public connectionLost(): void {
		this.disconnect()
		this.connected.next(false) // let the base class reconnect
	}

	public handleDatagram(datagram: Buffer, sender: string): void {
		if (sender === this.address) this.handleMessage(datagram)
	}

	private handleData(data: Buffer): void {
		this.received = Buffer.concat([this.received, data])

		while (this.client) {
			const start = this.received.indexOf(FRAME_START)
			if (start < 0) {
				// Keep the last byte, in case it is the first half of a frame start.
				this.received = this.received.subarray(-1)
				return
			}
			this.received = this.received.subarray(start)
			if (this.received.length < FRAME_HEADER_SIZE) return

			const end = FRAME_HEADER_SIZE + this.received.readUInt16LE(3)
			if (this.received.length < end) return // the rest of the frame is still to come

			const crcStart = end - CRC_SIZE
			if (
				crcStart < FRAME_HEADER_SIZE ||
				this.received.readUInt16LE(crcStart) !== crc16Modbus(this.received.subarray(0, crcStart))
			) {
				this.logMalformed(this.received.subarray(0, end))
				this.received = this.received.subarray(FRAME_START.length) // look for the next frame
				continue
			}

			const isJson = this.received[2] === PROTOCOL_JSON
			const body = this.received.subarray(FRAME_HEADER_SIZE, crcStart)
			this.received = this.received.subarray(end)
			if (isJson) this.handleMessage(body)
		}
	}

	private logMalformed(data: Buffer): void {
		if (this.malformedLogged) return
		this.malformedLogged = true
		logger(
			`Source: ${this.source.name}  Ignored a malformed message (further ones are not logged): ${data.subarray(0, 200).toString('hex')}`,
			'error',
		)
	}

	private handleMessage(data: Buffer): void {
		const message = this.parse(data)
		if (!message) {
			this.logMalformed(data)
			return
		}

		const bus = BUSSES[message.id]
		if (!bus || (message.type !== 'res' && message.type !== 'pus')) return
		this.silenceTimer?.refresh()
		if (!this.connected.value) this.connected.next(true)

		// Most answers just repeat what we know, and sending tally makes every client update.
		const tally = message.value.join()
		if (this.lastTally.get(message.id) === tally) return
		this.lastTally.set(message.id, tally)

		// Every message lists all the sources on the bus, so it replaces the last one.
		this.removeBusFromAllAddresses(bus)
		for (const id of message.value) {
			const address = String(id)
			// Other models may have more sources than we know about.
			if (!this.addresses.value.some((a) => a.address === address)) this.addAddress(`Source ${address}`, address)
			this.addBusToAddress(address, bus)
		}
		this.sendTallyData()
	}

	private parse(data: Buffer): { id: string; type: string; value: number[] } | undefined {
		try {
			const message = JSON.parse(data.toString('utf8').replace(/\0+$/, ''))
			if (typeof message?.id !== 'string') return undefined
			if (!Object.prototype.hasOwnProperty.call(BUSSES, message.id)) return { ...message, value: [] }
			const valid = Array.isArray(message.value) && message.value.every((id) => Number.isInteger(id) && id >= 0)
			return valid ? message : undefined
		} catch {
			return undefined
		}
	}

	public reconnect(): void {
		this.connect()
	}

	public exit(): void {
		super.exit()
		clearTimeout(this.reconnectTimeout)
		this.reconnectTimeout = undefined
		this.disconnect()
		this.connected.next(false)
	}
}
