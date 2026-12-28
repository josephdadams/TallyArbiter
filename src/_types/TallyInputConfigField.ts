export type TallyInputConfigField = {
	fieldName: string
	fieldLabel: string
	// 'port' is a port Tally Arbiter itself listens on, and is checked for conflicts with other
	// local ports. Use 'number' for a port on a remote machine that a source connects out to.
	fieldType: 'text' | 'password' | 'port' | 'number' | 'bool' | 'dropdown' | 'multiselect' | 'info'
	help?: string
	optional?: boolean
	// Only meaningful when fieldType is 'dropdown' or 'multiselect'.
	options?: {
		id: string
		label: string
	}[]
	// Only meaningful when fieldType is 'info'.
	text?: string
}
