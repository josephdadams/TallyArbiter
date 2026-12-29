import dgram from 'dgram'
import dns from 'dns'
import { logger } from '..'
import { FreePort, UsePort } from '../_decorators/UsesPort.decorator'
import { RegisterTallyInput } from '../_decorators/RegisterTallyInput.decorator'
import { Source } from '../_models/Source'
import { TallyInput } from './_Source'

// AVMATRIX PVS0403U and PVS0402U switchers, over the UDP control protocol in AVMATRIX's
// "PVS0403U-API V3.1" document, which is attached to
// https://github.com/bitfocus/companion-module-requests/issues/936
//
// A frame is 5A, a 16-bit length covering the whole frame, three bytes we don't need, the segments,
// a checksum and DD. A segment is a length, a command and its data, the length covering the command
// and data. Numbers are little-endian. The switcher listens on port 19523, and always replies to
// port 19522 rather than to the port that asked.
//
// EXPERIMENTAL: this has not been run against a real switcher from here. The document doesn't say
// how state is read back, so that part follows this Companion module, which its author tested on
// both models (MIT License, Copyright (c) 2024 Pawel Lygan):
// https://github.com/lygilygi/companion-module-avmatrix

const SWITCHER_PORT = 19523
const LOCAL_PORT = 19522

const FRAME_START = 0x5a
const FRAME_END = 0xdd
const FRAME_HEADER_SIZE = 6
const FRAME_TRAILER_SIZE = 2

const PGM_SOURCE = 0x12
const PVW_SOURCE = 0x13
const KEY_STATUS = 0x20
const POP = 0x26

// "Search device", which the Companion module sends as a keepalive, and "sync data", which asks for
// the current state.
const POLL_FRAMES = [buildFrame(0xff, 1), buildFrame(0xfe, 1)]

// UDP has no connection to lose, so asking regularly is how we notice that the switcher has gone,
// and how tally recovers from a lost message.
const POLL_INTERVAL = 1000
const SILENCE_TIMEOUT = 5000

const SOURCES: [address: string, label: string][] = [
	['1', 'IN1'],
	['2', 'IN2'],
	['3', 'IN3'],
	['4', 'IN4'],
	['5', 'Pattern'],
]

// The commands that carry each layer's settings, in the order KEY_STATUS lists the layers. The first
// byte of their data is the layer's source. For luma and DSK that is the fill. The logo comes last in
// KEY_STATUS, and is left out here because it is never an input.
const LAYERS = [
	0x21, // Luma key
	0x22, // Chroma key
	0x24, // PIP 1
	0x25, // PIP 2
	0x31, // DSK
]

// Each layer's status is two flags.
const LAYER_IN_PREVIEW = 1
const LAYER_ON_AIR = 2

// POP uses the same values, but the document has the last two the other way round.
const POP_KEY = 1
const POP_KEY_ON_AIR = 2
const POP_ON_AIR = 3

// Layers number their sources differently from the program and preview busses: 4 to 7 are IN1 to IN4,
// and the rest are colours and a still.
function layerInput(source: number | undefined): string | undefined {
	return source >= 4 && source <= 7 ? String(source - 3) : undefined
}

function buildFrame(command: number, value: number): Buffer {
	const frame = Buffer.from([FRAME_START, 11, 0, 0, 0, 0, 2, command, value, 0, FRAME_END])
	frame[9] = frame.subarray(0, 9).reduce((sum, byte) => sum + byte, 0) & 0xff
	return frame
}

/** The segments of a frame by command, or undefined if it isn't one. */
function parseFrame(frame: Buffer): Map<number, Buffer> | undefined {
	const end = frame.length - FRAME_TRAILER_SIZE
	if (
		end <= FRAME_HEADER_SIZE ||
		frame[0] !== FRAME_START ||
		frame[frame.length - 1] !== FRAME_END ||
		frame.readUInt16LE(1) !== frame.length
	) {
		return undefined
	}

	const segments = new Map<number, Buffer>()
	let offset = FRAME_HEADER_SIZE
	while (offset < end) {
		const next = offset + 1 + frame[offset]
		if (next === offset + 1 || next > end) break // keep what was readable, as tally may be in it
		segments.set(frame[offset + 1], frame.subarray(offset + 2, next))
		offset = next
	}
	return segments.size > 0 ? segments : undefined
}

// The local port is fixed, so every source of this type shares one socket, and what arrives is
// handed to the source whose switcher sent it. It is open while any source is using it.
const users = new Set<AvmatrixPVS0403USource>()
let sharedSocket: dgram.Socket | undefined

function acquireSocket(user: AvmatrixPVS0403USource): void {
	users.add(user)
	if (sharedSocket) return

	const socket = dgram.createSocket('udp4')
	sharedSocket = socket
	socket.on('error', (error) => {
		if (sharedSocket !== socket) return
		logger(`AVMATRIX PVS0403U: could not use UDP port ${LOCAL_PORT}: ${error}`, 'error')
		for (const affected of [...users]) affected.connectionLost()
	})
	socket.on('message', (message, sender) => {
		for (const receiver of [...users]) receiver.handleDatagram(message, sender.address)
	})
	socket.bind(LOCAL_PORT)
}

function releaseSocket(user: AvmatrixPVS0403USource): void {
	users.delete(user)
	if (users.size > 0 || !sharedSocket) return
	const socket = sharedSocket
	sharedSocket = undefined
	try {
		socket.close()
	} catch {
		// already closed
	}
}

@RegisterTallyInput(
	'b2d86f3a',
	'AVMATRIX PVS0403U / PVS0402U (EXPERIMENTAL)',
	`Not yet tested against a real switcher. UDP port ${LOCAL_PORT} must be free on this computer and allowed through its firewall, so AVMATRIX's own software and Companion's AVMATRIX module can't run on the same computer.`,
	[{ fieldName: 'ip', fieldLabel: 'IP Address', fieldType: 'text' }],
)
export class AvmatrixPVS0403USource extends TallyInput {
	private session = 0
	private address: string | undefined
	private pollTimer: NodeJS.Timeout | undefined
	private silenceTimer: NodeJS.Timeout | undefined
	private state = new Map<number, Buffer>()
	private lastTally = ''
	private malformedLogged = false

	constructor(source: Source) {
		super(source)
		this.addresses.next(SOURCES.map(([address, label]) => ({ label, address })))
		this.connect()
	}

	private connect(): void {
		this.disconnect()
		UsePort(LOCAL_PORT, this.source.id)
		acquireSocket(this)

		this.silenceTimer = setTimeout(() => {
			logger(`Source: ${this.source.name}  No tally received from the AVMATRIX switcher.`, 'error')
			this.connectionLost()
		}, SILENCE_TIMEOUT)

		// Replies are matched to a source by IP address, so a host name has to be resolved first.
		const session = this.session
		dns.lookup(String(this.source.data.ip || '').trim(), { family: 4 }, (error, address) => {
			if (session !== this.session) return // replaced or closed in the meantime
			if (error || !address) {
				logger(`Source: ${this.source.name}  Could not find the AVMATRIX switcher: ${error || 'no address'}`, 'error')
				this.connectionLost()
				return
			}
			this.address = address
			const poll = () => {
				// A failed send needs no handling of its own: the silence timer covers it.
				for (const frame of POLL_FRAMES) sharedSocket?.send(frame, SWITCHER_PORT, address, () => {})
			}
			poll()
			this.pollTimer = setInterval(poll, POLL_INTERVAL)
		})
	}

	private disconnect(): void {
		this.session++
		clearInterval(this.pollTimer)
		clearTimeout(this.silenceTimer)
		this.address = undefined
		this.state.clear()
		this.lastTally = ''
		this.malformedLogged = false
		releaseSocket(this)
		FreePort(LOCAL_PORT, this.source.id)
	}

	/** Called on silence, and by the shared socket if it fails. */
	public connectionLost(): void {
		this.disconnect()
		this.connected.next(false) // let the base class reconnect
	}

	public handleDatagram(datagram: Buffer, sender: string): void {
		if (sender !== this.address) return

		const segments = parseFrame(datagram)
		if (!segments) {
			if (this.malformedLogged) return
			this.malformedLogged = true
			logger(
				`Source: ${this.source.name}  Ignored a malformed message (further ones are not logged): ${datagram.subarray(0, 200).toString('hex')}`,
				'error',
			)
			return
		}

		for (const [command, data] of segments) {
			if (data.length > 0) this.state.set(command, data)
		}
		// The answer to a search says nothing about tally, so it doesn't count as being connected.
		if (segments.has(PGM_SOURCE) || segments.has(PVW_SOURCE)) {
			this.silenceTimer?.refresh()
			if (!this.connected.value) this.connected.next(true)
		}
		if (this.connected.value) this.updateTally()
	}

	private updateTally(): void {
		const program = new Set<string>()
		const preview = new Set<string>()
		const add = (bus: Set<string>, address: string | undefined) => {
			if (SOURCES.some(([known]) => known === address)) bus.add(address)
		}

		add(program, String(this.state.get(PGM_SOURCE)?.[0]))
		add(preview, String(this.state.get(PVW_SOURCE)?.[0]))

		LAYERS.forEach((command, index) => {
			const status = this.state.get(KEY_STATUS)?.[index]
			const input = layerInput(this.state.get(command)?.[0])
			if (status & LAYER_ON_AIR) add(program, input)
			if (status & LAYER_IN_PREVIEW) add(preview, input)
		})

		const [popStatus, ...popSources] = this.state.get(POP)?.subarray(0, 3) ?? []
		for (const source of popSources) {
			if (popStatus === POP_ON_AIR || popStatus === POP_KEY_ON_AIR) add(program, layerInput(source))
			if (popStatus === POP_KEY || popStatus === POP_KEY_ON_AIR) add(preview, layerInput(source))
		}

		// Most messages just repeat what we know, and sending tally makes every client update.
		const tally = [program, preview].map((bus) => [...bus].sort().join()).join('/')
		if (tally === this.lastTally) return
		this.lastTally = tally

		for (const [address] of SOURCES) {
			this.setBussesForAddress(address, [
				...(program.has(address) ? ['program'] : []),
				...(preview.has(address) ? ['preview'] : []),
			])
		}
		this.sendTallyData()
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
