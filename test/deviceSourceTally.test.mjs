import test from 'node:test'
import assert from 'node:assert/strict'
import { mapTallyToDeviceSources } from '../src/_helpers/deviceSourceTally.ts'

const byAddress = (deviceSource, addressTallyData) => addressTallyData[deviceSource.address]

test('every device source on an address receives its tally', () => {
	const deviceSources = [
		{ id: 'ds1', sourceId: 'src1', address: '1' },
		{ id: 'ds2', sourceId: 'src1', address: '1' },
		{ id: 'ds3', sourceId: 'src1', address: '2' },
		{ id: 'other-source', sourceId: 'src2', address: '1' },
	]
	assert.deepEqual(
		mapTallyToDeviceSources('src1', { 1: ['334e4eda'], 2: [], 3: ['334e4eda'] }, deviceSources, byAddress),
		{
			ds1: ['334e4eda'],
			ds2: ['334e4eda'],
			ds3: [],
		},
	)
})

test('device sources on one address can follow different switcher busses', () => {
	const deviceSources = [
		{ id: 'pgm', sourceId: 'src1', address: '1', bus: 'output5' },
		{ id: 'aux', sourceId: 'src1', address: '1', bus: 'output1' },
		{ id: 'not-emitted', sourceId: 'src1', address: '2', bus: 'output5' },
	]
	const byBus = (deviceSource) => (deviceSource.bus === 'output5' ? ['334e4eda'] : [])
	assert.deepEqual(mapTallyToDeviceSources('src1', { 1: ['334e4eda'] }, deviceSources, byBus), {
		pgm: ['334e4eda'],
		aux: [],
	})
})
