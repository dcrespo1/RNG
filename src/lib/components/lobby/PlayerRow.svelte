<script lang="ts">
	import type { Snippet } from 'svelte';
	import Avatar from '#lib/components/Avatar.svelte';
	import type { LobbyMember } from '#lib/lobby/types.js';
	import { isTestPlayer } from '#lib/lobby/test-players.js';

	let {
		member,
		isLobbyAdmin,
		highlight = false,
		actions
	}: {
		member: LobbyMember;
		isLobbyAdmin: boolean;
		highlight?: boolean;
		actions?: Snippet;
	} = $props();
</script>

<li
	class="flex h-14 items-center gap-3 rounded-lg px-3 {highlight
		? 'bg-emerald-950 ring-1 ring-emerald-700'
		: 'bg-neutral-900'}"
	data-testid="row-{member.steamId}"
>
	<Avatar src={member.avatarUrl} name={member.personaName} size={32} />
	<span class="truncate" data-testid="member">{member.personaName}</span>
	{#if isTestPlayer(member.steamId)}
		<span class="rounded bg-neutral-700 px-1.5 text-xs text-neutral-300" title="Test player">
			test
		</span>
	{/if}
	{#if member.isCaptain}
		<span class="rounded bg-sky-900 px-1.5 text-xs text-sky-200" title="Captain">captain</span>
	{/if}
	{#if isLobbyAdmin}
		<span class="rounded bg-amber-900 px-1.5 text-xs text-amber-200">lobby admin</span>
	{/if}
	{#if actions}
		<span class="ml-auto flex items-center gap-3">{@render actions()}</span>
	{/if}
</li>
