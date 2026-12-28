import dgram from 'dgram'
import { logger } from '..'
import { RegisterTallyInput } from '../_decorators/RegisterTallyInput.decorator'
import { Source } from '../_models/Source'
import { TallyInput } from './_Source'

// RGBlink mini switchers, and the Feelworld LivePro L1, which speaks the same protocol. It is UDP,
// and the switcher replies to whichever port asked.
//
// Commands and their replies are 19 characters of text: "<", T (to the switcher) or F (from it),
// eight bytes in hexadecimal (address, sequence number, command, four of data, checksum) and ">".
// RGBlink documents these, but not the one that reads tally, F1 40. That was worked out from a real
// switcher in https://github.com/josephdadams/TallyArbiter/issues/274. Its reply gives the length of
// a second, binary datagram, which holds the preview input, a byte we don't need, the program input,
// and more that we don't need. Inputs count from 0.
//
// EXPERIMENTAL: this has not been run against a real switcher from here, but Bitfocus's Companion
// module reads tally in the same way, and its authors tested that on a mini (MIT License,
// Copyright (c) 2021 Bitfocus AS - Open Source):
// https://github.com/bitfocus/companion-module-rgblink-mini

const DEFAULT_PORT = 1000

const CONNECT = [0x68, 0x66, 0x01, 0x00, 0x00]
const READ_TALLY = [0xf1, 0x40, 0x01, 0x00, 0x00]

const TEXT_START = '<'.charCodeAt(0)
const TALLY_REPLY = /^<F[0-9A-F]{4}F14001([0-9A-F]{2})([0-9A-F]{2})[0-9A-F]{2}>$/i
const TALLY_REFUSED = /^<F[0-9A-F]{4}F1FFFFFFFF[0-9A-F]{2}>$/i
const DEFAULT_TALLY_LENGTH = 22

// The switcher never sends tally unasked, so this is also how late a tally light can be.
const POLL_INTERVAL = 200
const SILENCE_TIMEOUT = 5000

const INPUT_COUNT = 4

@RegisterTallyInput(
	'7e15c0d9',
	'RGBlink mini / Feelworld LivePro L1 (EXPERIMENTAL)',
	'Not yet tested against a real switcher.',
	[
		{ fieldName: 'ip', fieldLabel: 'IP Address', fieldType: 'text' },
		// 'number', not 'port': this is the switcher's port, not a local one.
		{ fieldName: 'port', fieldLabel: `Port (default ${DEFAULT_PORT})`, fieldType: 'number', optional: true },
	],
)
export class RGBlinkMiniSource extends TallyInput {
	private socket: dgram.Socket | undefined
	private sequence = 0
	private tallyLength = DEFAULT_TALLY_LENGTH
	private lastTally = ''
	private refusalLogged = false
	private pollTimer: NodeJS.Timeout | undefined
	private silenceTimer: NodeJS.Timeout | undefined

	constructor(source: Source) {
		super(source)
		for (let input = 1; input <= INPUT_COUNT; input++) this.addAddress(`Input ${input}`, String(input))
		this.connect()
	}

	private connect(): void {
		this.disconnect()

		const socket = dgram.createSocket('udp4')
		this.socket = socket
		socket.on('error', (error) => {
			if (this.socket !== socket) return // one we already replaced or closed
			logger(`Source: ${this.source.name}  RGBlink connection error: ${error}`, 'error')
			this.connectionLost()
		})
		socket.on('message', (message) => {
			if (this.socket === socket) this.handleMessage(message)
		})
		socket.on('connect', () => {
			if (this.socket !== socket) return
			this.send(CONNECT)
			this.send(READ_TALLY)
			this.pollTimer = setInterval(() => this.send(READ_TALLY), POLL_INTERVAL)
		})
		// UDP has no real connection, but this resolves host names and ignores other senders.
		socket.connect(Number(this.source.data.port) || DEFAULT_PORT, String(this.source.data.ip || '').trim())

		this.silenceTimer = setTimeout(() => {
			logger(`Source: ${this.source.name}  No tally received from the RGBlink switcher.`, 'error')
			this.connectionLost()
		}, SILENCE_TIMEOUT)
	}

	private disconnect(): void {
		clearInterval(this.pollTimer)
		clearTimeout(this.silenceTimer)
		this.sequence = 0
		this.tallyLength = DEFAULT_TALLY_LENGTH
		this.lastTally = ''
		this.refusalLogged = false

		// Cleared first, so that late events see a socket that is no longer ours.
		const socket = this.socket
		this.socket = undefined
		try {
			socket?.close()
		} catch {
			// already closed
		}
	}

	private connectionLost(): void {
		this.disconnect()
		this.connected.next(false) // let the base class reconnect
	}

	private send(command: number[]): void {
		const body = [0, this.sequence, ...command]
		this.sequence = (this.sequence + 1) & 0xff
		const checksum = body.reduce((sum, byte) => sum + byte, 0) & 0xff
		const text = Buffer.from([...body, checksum])
			.toString('hex')
			.toUpperCase()
		// A failed send needs no handling of its own: the silence timer covers it.
		this.socket?.send(`<T${text}>`, () => {})
	}

	private handleMessage(message: Buffer): void {
		if (message[0] === TEXT_START) {
			const text = message.toString('latin1')
			const reply = TALLY_REPLY.exec(text)
			if (reply) {
				this.tallyLength = parseInt(reply[1], 16) | (parseInt(reply[2], 16) << 8)
			} else if (TALLY_REFUSED.test(text) && !this.refusalLogged) {
				this.refusalLogged = true
				logger(`Source: ${this.source.name}  This RGBlink switcher does not support reading tally.`, 'error')
			}
			return
		}

		if (message.length < 3 || message.length !== this.tallyLength) return
		this.silenceTimer?.refresh()
		if (!this.connected.value) this.connected.next(true)
		this.updateTally(message[0], message[2])
	}

	private updateTally(preview: number, program: number): void {
		// Most answers just repeat what we know, and sending tally makes every client update.
		const tally = `${preview}/${program}`
		if (tally === this.lastTally) return
		this.lastTally = tally

		for (const [bus, input] of [
			['preview', preview],
			['program', program],
		] as const) {
			this.removeBusFromAllAddresses(bus)
			// Models with more inputs exist, but how they number them isn't known.
			if (input < INPUT_COUNT) this.addBusToAddress(String(input + 1), bus)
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
