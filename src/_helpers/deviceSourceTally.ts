import type { DeviceSource } from '../_models/DeviceSource'
import type { AddressTallyData, SourceTallyData } from '../_models/TallyData'

// Several device sources can point at the same address, and each one needs its own entry.
export function mapTallyToDeviceSources(
	sourceId: string,
	addressTallyData: AddressTallyData,
	deviceSources: Pick<DeviceSource, 'id' | 'sourceId' | 'address'>[],
): SourceTallyData {
	const tallyData: SourceTallyData = {}
	for (const [address, busses] of Object.entries(addressTallyData)) {
		for (const deviceSource of deviceSources.filter((ds) => ds.sourceId == sourceId && ds.address == address)) {
			tallyData[deviceSource.id] = busses
		}
	}
	return tallyData
}
