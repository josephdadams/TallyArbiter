import type { DeviceSource } from '../_models/DeviceSource'
import type { AddressTallyData, SourceTallyData } from '../_models/TallyData'

type MappedDeviceSource = Pick<DeviceSource, 'id' | 'sourceId' | 'address' | 'bus'>

// Several device sources can point at the same address, and each one needs its own entry.
// Only addresses in addressTallyData are mapped, because some sources emit just what changed.
export function mapTallyToDeviceSources(
	sourceId: string,
	addressTallyData: AddressTallyData,
	deviceSources: MappedDeviceSource[],
	getBusses: (deviceSource: MappedDeviceSource, addressTallyData: AddressTallyData) => string[] | undefined,
): SourceTallyData {
	const tallyData: SourceTallyData = {}
	for (const address of Object.keys(addressTallyData)) {
		for (const deviceSource of deviceSources.filter((ds) => ds.sourceId == sourceId && ds.address == address)) {
			tallyData[deviceSource.id] = getBusses(deviceSource, addressTallyData) || []
		}
	}
	return tallyData
}
