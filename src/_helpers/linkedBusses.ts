import type { BusOption } from '../_models/BusOption'
import type { Device } from '../_models/Device'

type LegacyDevice = Partial<Device> & { linkedPreview?: boolean; linkedProgram?: boolean }

export function migrateLinkedBusses(devices: LegacyDevice[], busOptions: Pick<BusOption, 'id' | 'type'>[]): void {
	for (const device of devices) {
		if (device.linkedBusses) continue
		device.linkedBusses = busOptions
			.filter(
				(bus) => (bus.type === 'preview' && device.linkedPreview) || (bus.type === 'program' && device.linkedProgram),
			)
			.map((bus) => bus.id)
		delete device.linkedPreview
		delete device.linkedProgram
	}
}
