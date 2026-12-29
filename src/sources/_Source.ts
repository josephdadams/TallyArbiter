import { currentConfig } from '../_helpers/config'
import { EventEmitter } from 'events'
import net from 'net'
import { BehaviorSubject } from 'rxjs'
import { logger } from '..'
import { Address } from '../_models/Address'
import { DeviceSource } from '../_models/DeviceSource'
import { Source } from '../_models/Source'
import { AddressTallyData } from '../_models/TallyData'

const RECONNECT_INTERVAL = 5000 // in ms
const MAX_FAILED_RECONNECTS = 5

export class TallyInput extends EventEmitter {
	public connected = new BehaviorSubject<boolean>(false)
	public tally = new BehaviorSubject<AddressTallyData>({})
	private tallyData = {}
	public addresses = new BehaviorSubject<Address[]>([])
	protected source: Source
	private tryReconnecting = false
	private reconnectFailureCounter = 0
	reconnectTimeout: NodeJS.Timeout

	constructor(source: Source) {
		super()
		this.source = source
		logger(`Source: ${this.source.name} Creating connection.`, 'info-quiet')

		// Set max_reconnect to MAX_FAILED_RECONNECTS if not included in config.
		if (this.source.max_reconnects == undefined) {
			this.source.max_reconnects = MAX_FAILED_RECONNECTS
			logger(`Source: ${this.source.name} Set max reconnect.`, 'info-quiet')
		}

		// Log number of reconnect attempts
		if (this.source.max_reconnects == -1) {
			logger(`Source: ${this.source.name} Inifinite reconnect attempts.`, 'info-quiet')
		} else {
			logger(`Source: ${this.source.name} Reconnect attempts ${this.source.max_reconnects}.`, 'info-quiet')
		}

		// Log reconnect timeout
		// Configured timeout only used if larger then RECONNECT_INTERVAL
		if (this.source.reconnect_interval > RECONNECT_INTERVAL) {
			logger(
				`Source: ${this.source.name} Configured reconnect timeout: ${this.source.reconnect_interval}.`,
				'info-quiet',
			)
		} else {
			logger(`Source: ${this.source.name} Default reconnect timeout: ${RECONNECT_INTERVAL}.`, 'info-quiet')
		}

		this.connected.subscribe((connected) => {
			if (connected) {
				// Connected, no more reconnects for now
				logger(`Source: ${this.source.name} Connected.`, 'info-quiet')
				this.tryReconnecting = true
				this.reconnectFailureCounter = 0
			} else {
				if (!this.tryReconnecting) {
					// Connection attempt at startup
					logger(`Source: ${this.source.name} Connect triggered at startup.`, 'info-quiet')
					this.tryReconnecting = true
					return
				}

				// Reconnect if number of reconnects less than max number of reconnects or
				// if infinite reconnects are configured (-1)
				if (
					(this.tryReconnecting && this.source.max_reconnects == -1) ||
					this.reconnectFailureCounter < this.source.max_reconnects
				) {
					if (this.reconnectTimeout) {
						logger(`Source: ${this.source.name} Reconnect timeout not set.`, 'info-quiet')
						return
					}
					this.reconnectFailureCounter++
					logger(`Source: ${this.source.name} Reconnect attempt: ${this.reconnectFailureCounter}.`, 'info-quiet')

					// Use configured timeout only if larger then RECONNECT_INTERVAL
					if (this.source.reconnect_interval > RECONNECT_INTERVAL) {
						this.reconnectTimeout = setTimeout(() => {
							this.reconnectTimeout = undefined
							this.reconnect()
						}, this.source.reconnect_interval)
					} else {
						this.reconnectTimeout = setTimeout(() => {
							logger(`Source: ${this.source.name} Default timeout.`, 'info-quiet')
							this.reconnectTimeout = undefined
							this.reconnect()
						}, RECONNECT_INTERVAL)
					}
				} else {
					logger(`Source: ${this.source.name} No more reconnects.`, 'info-quiet')

					// Reset failure counter for future reconnect attempts.
					this.reconnectFailureCounter = 0
				}
			}
		})
	}

	public exit(): void {
		this.tryReconnecting = false
	}
	public reconnect(): void {}

	//Connected once listening, then disconnected only when the last client closes.
	protected listenTCP(port: number, onClient: (socket: net.Socket) => void): net.Server {
		let clients = 0

		return net
			.createServer((socket) => {
				clients++
				if (!this.connected.value) this.connected.next(true)

				//'close' always follows, so only log here
				socket.on('error', (error) => {
					logger(`Source: ${this.source.name} TCP Error: ${error}`, 'error')
				})

				socket.on('close', () => {
					clients--
					if (clients === 0) this.connected.next(false)
				})

				onClient(socket)
			})
			.on('error', (error) => {
				logger(`Source: ${this.source.name} TCP Server Error: ${error}`, 'error')
			})
			.listen(port, () => {
				this.connected.next(true)
			})
	}

	protected addAddress(label: string, address: string) {
		//the address is the unique key, so never add it twice: some source types (like vMix) call this
		//for every incoming tally message, and duplicated entries would grow the list without bound,
		//fill the settings UI with repeats and re-broadcast an ever larger array on every emission.
		//only update the label if it actually changed, and never emit when nothing changed at all,
		//because a no-op emission is what triggers the re-broadcast storm.
		let addressObj = this.addresses.value.find((a) => a.address === address)
		if (addressObj) {
			if (addressObj.label !== label) {
				this.addresses.next(this.addresses.value.map((a) => (a.address === address ? { label, address } : a)))
			}
			return
		}

		this.addresses.next(this.addresses.value.concat({ label, address }))
	}

	protected removeAddress(address: string) {
		this.addresses.next(this.addresses.value.filter((a) => a.address !== address))
	}

	protected renameAddress(address: string, newAddress: string, newLabel: string) {
		this.emit('renameAddress', address, newAddress) //this is for source types where the address is used as a key and is not a fixed number, like OBS

		//tallyData is keyed by address, so the busses have to move across with it. Without this the state
		//stays stranded under the old key and the renamed address reads as having no tally until the source
		//next emits for it - which, for a source that only emits on change, can be the rest of the shot.
		//Several source types (TSL, SimplyLive, ContributionTally) call this with the same address on both
		//sides purely to update the label, so there is nothing to move in that case.
		if (address !== newAddress && Object.prototype.hasOwnProperty.call(this.tallyData, address)) {
			//addBusToAddress/removeBusFromAddress lazily create tallyData[newAddress], so an event for the
			//new name may already have landed before this rename was processed. That entry is newer than
			//what we would carry over, so leave it alone and just drop the stale key.
			if (!Object.prototype.hasOwnProperty.call(this.tallyData, newAddress)) {
				this.tallyData[newAddress] = this.tallyData[address]
			}
			delete this.tallyData[address]
		}

		//first check to see if the address current label is the same as the new label
		//if it is, don't update the label
		let addressObj = this.addresses.value.find((a) => a.address === address)
		if (addressObj) {
			//rewrite the entry if EITHER the address or the label changed. Gating on the label alone would
			//leave the entry filed under the old address whenever a rename kept the same label, which would
			//then disagree with the tallyData re-key above.
			if (address !== newAddress || addressObj.label !== newLabel) {
				this.addresses.next(
					this.addresses.value.filter((a) => a.address !== address).concat({ address: newAddress, label: newLabel }),
				)
			}
		} else {
			this.addresses.next(this.addresses.value.concat({ address: newAddress, label: newLabel }))
		}

		//now sort the addresses by address
		//first, let's see if the addresses are a number, or a string. If it returns NaN, it's a string, and we can sort alphabetically. If it's a number, we can sort numerically.
		this.addresses.value.sort((a, b) => {
			if (isNaN(parseInt(a.address))) {
				return a.address.localeCompare(b.address)
			} else {
				return parseInt(a.address) - parseInt(b.address)
			}
		})
	}

	protected addBusToAddress(address: string, bus: string) {
		//replace bus with its real id if it is "preview" or "program" or "aux"
		if (bus === 'preview' || bus === 'program' || bus === 'aux') {
			const busOption = currentConfig.bus_options.find((b) => b.type === bus)
			if (!busOption) {
				logger(`No bus of type '${bus}' is configured; skipping addBusToAddress.`, 'error')
				return
			}
			bus = busOption.id
		}

		if (!Array.isArray(this.tallyData[address])) {
			this.tallyData[address] = []
		}
		if (!this.tallyData[address].includes(bus)) {
			this.tallyData[address].push(bus)
		}
	}

	protected removeBusFromAddress(address: string, bus: string) {
		//replace bus with its real id if it is "preview" or "program" or "aux"
		if (bus === 'preview' || bus === 'program' || bus === 'aux') {
			const busOption = currentConfig.bus_options.find((b) => b.type === bus)
			if (!busOption) {
				logger(`No bus of type '${bus}' is configured; skipping removeBusFromAddress.`, 'error')
				return
			}
			bus = busOption.id
		}

		if (!Array.isArray(this.tallyData[address])) {
			this.tallyData[address] = []
		} else {
			this.tallyData[address] = this.tallyData[address].filter((b) => b !== bus)
		}
	}

	protected removeBusFromAllAddresses(bus: string) {
		//replace bus with its real id if it is "preview" or "program" or "aux"
		if (bus === 'preview' || bus === 'program' || bus === 'aux') {
			const busOption = currentConfig.bus_options.find((b) => b.type === bus)
			if (!busOption) {
				logger(`No bus of type '${bus}' is configured; skipping removeBusFromAllAddresses.`, 'error')
				return
			}
			bus = busOption.id
		}

		for (const address of Object.keys(this.tallyData)) {
			this.tallyData[address] = this.tallyData[address].filter((b) => b !== bus)
		}
	}

	protected setBussesForAddress(address: string, busses: string[]) {
		//if bus is "preview" or "program", find its real bus id and use that instead because many source types use those words instead of the actual busId
		let realBusses = []
		for (let bus of busses) {
			if (bus === 'preview' || bus === 'program' || bus === 'aux') {
				const busOption = currentConfig.bus_options.find((b) => b.type === bus)
				if (!busOption) {
					logger(`No bus of type '${bus}' is configured; skipping this bus for address ${address}.`, 'error')
					continue
				}
				realBusses.push(busOption.id)
			} else {
				realBusses.push(bus)
			}
		}

		this.tallyData[address] = realBusses || []
	}

	protected clearTallies() {
		for (let i = 0; i < this.addresses.value.length; i++) {
			let currentAddress = this.addresses.value[i].address
			this.setBussesForAddress(currentAddress, [])
			this.sendTallyData()
		}
	}

	/**
	 * The source's full current address-to-busses map.
	 *
	 * `tally.value` is not a substitute. sendIndividualTallyData() publishes an
	 * object holding only the address that just changed, so for the source types
	 * that use it (TSL 3.1 UDP, TSL 5.0 UDP/TCP, SimplyLive) the last emission is
	 * a partial snapshot and every other address reads as undefined -- even when
	 * it is genuinely live. Those source types also only emit on change, so there
	 * may be no later emission to correct the picture. This reads the map the
	 * source actually maintains.
	 *
	 * Returns a copy, and copies each bus array rather than just the outer object:
	 * addBusToAddress() pushes onto tallyData[address] in place, so a shallow
	 * spread would hand out arrays that mutate underneath the caller. That is the
	 * same no-aliasing invariant the currentSourceTallyData cache relies on.
	 */
	public getCurrentTallyData(): AddressTallyData {
		const snapshot: AddressTallyData = {}
		for (const address of Object.keys(this.tallyData)) {
			const busses = this.tallyData[address]
			snapshot[address] = Array.isArray(busses) ? [...busses] : []
		}
		return snapshot
	}

	/**
	 * The busses one device source is on, or undefined if its address is unknown.
	 * Override it in source types that offer a bus picker, where device sources
	 * on the same address can follow different switcher busses.
	 */
	public getBussesForDeviceSource(
		deviceSource: Pick<DeviceSource, 'address' | 'bus'>,
		addressTallyData: AddressTallyData = this.getCurrentTallyData(),
	): string[] | undefined {
		return addressTallyData[deviceSource.address]
	}

	protected sendTallyData() {
		this.tally.next(this.tallyData)
	}

	protected sendIndividualTallyData(address: string, busses: string[]) {
		//if bus is "preview" or "program", find its real bus id and use that instead because many source types use those words instead of the actual busId
		let realBusses = []
		for (let bus of busses) {
			if (bus === 'preview' || bus === 'program' || bus === 'aux') {
				const busOption = currentConfig.bus_options.find((b) => b.type === bus)
				if (!busOption) {
					logger(`No bus of type '${bus}' is configured; skipping this bus for address ${address}.`, 'error')
					continue
				}
				realBusses.push(busOption.id)
			} else {
				realBusses.push(bus)
			}
		}

		let individualTallyData = {}
		individualTallyData[address] = realBusses || []
		this.tally.next(individualTallyData)
	}
}
