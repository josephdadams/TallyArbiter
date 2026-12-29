import test from 'node:test'
import assert from 'node:assert/strict'
import { mapTallyToDeviceSources } from '../src/_helpers/deviceSourceTally.ts'

test('every device source on an address receives its tally', () => {
	const deviceSources = [
		{ id: 'ds1', sourceId: 'src1', address: '1' },
		{ id: 'ds2', sourceId: 'src1', address: '1' },
		{ id: 'ds3', sourceId: 'src1', address: '2' },
		{ id: 'other-source', sourceId: 'src2', address: '1' },
	]
	assert.deepEqual(mapTallyToDeviceSources('src1', { 1: ['334e4eda'], 2: [], 3: ['334e4eda'] }, deviceSources), {
		ds1: ['334e4eda'],
		ds2: ['334e4eda'],
		ds3: [],
	})
})
