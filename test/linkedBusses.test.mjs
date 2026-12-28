import test from 'node:test'
import assert from 'node:assert/strict'
import { migrateLinkedBusses } from '../src/_helpers/linkedBusses.ts'

const bus_options = [
	{ id: 'e393251c', label: 'Preview', type: 'preview' },
	{ id: '334e4eda', label: 'Program', type: 'program' },
	{ id: '12c8d699', label: 'Aux 1', type: 'aux' },
]

test('2.x linkedPreview/linkedProgram become linkedBusses', () => {
	const devices = [
		{ id: 'a', linkedPreview: true, linkedProgram: true },
		{ id: 'b', linkedPreview: false, linkedProgram: true },
		{ id: 'c', linkedPreview: false, linkedProgram: false },
	]
	migrateLinkedBusses(devices, bus_options)
	assert.deepEqual(devices, [
		{ id: 'a', linkedBusses: ['e393251c', '334e4eda'] },
		{ id: 'b', linkedBusses: ['334e4eda'] },
		{ id: 'c', linkedBusses: [] },
	])
})

test('existing linkedBusses are kept', () => {
	const devices = [
		{ id: 'a', linkedBusses: ['12c8d699'] },
		{ id: 'b', linkedBusses: [] },
	]
	migrateLinkedBusses(devices, bus_options)
	assert.deepEqual(devices, [
		{ id: 'a', linkedBusses: ['12c8d699'] },
		{ id: 'b', linkedBusses: [] },
	])
})
