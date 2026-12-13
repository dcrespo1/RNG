import type { LobbyState } from '../../lobby/types';

/**
 * Lobby state machine: open → teams → maps → ready → launched, cancelled from any state before
 * launched, and reset to setup (open) from teams/maps/ready.
 */
const transitions: Record<LobbyState, readonly LobbyState[]> = {
	open: ['teams', 'cancelled'],
	teams: ['open', 'maps', 'cancelled'],
	maps: ['open', 'ready', 'cancelled'],
	// ready → maps: the lobby admin changes the chosen maps without redoing teams.
	ready: ['open', 'maps', 'launched', 'cancelled'],
	launched: [],
	cancelled: []
};

export const canTransition = (from: LobbyState, to: LobbyState) =>
	from === to || transitions[from].includes(to);
