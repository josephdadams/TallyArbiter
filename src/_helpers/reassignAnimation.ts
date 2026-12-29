import type { Config } from '../_models/Config'

/**
 * Whether listener clients play their animation when they are reassigned.
 *
 * On unless the config says `false`, so installs that predate the option keep the
 * behaviour they had.
 */
export function isReassignAnimationEnabled(
	config: Pick<Config, 'reassign_animation_enabled'> | undefined | null,
): boolean {
	return config?.reassign_animation_enabled !== false
}
