<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Avatar from '#lib/components/Avatar.svelte';
	import { SPECTATOR_SLOTS, TEAM_SIZE, type LobbySnapshot } from '#lib/lobby/types.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// Live state from SSE; whichever of it and the page data is newer wins.
	let live = $state<LobbySnapshot | null>(null);
	let connected = $state(false);
	const lobby = $derived(live && live.version >= data.lobby.version ? live : data.lobby);

	$effect(() => {
		const source = new EventSource(`/lobby/${data.lobby.code}/events`);
		source.addEventListener('lobby', (e) => {
			live = JSON.parse((e as MessageEvent<string>).data) as LobbySnapshot;
		});
		source.onopen = () => (connected = true);
		source.onerror = () => (connected = false);
		return () => source.close();
	});

	const me = $derived(lobby.members.find((m) => m.steamId === data.me));
	const amAdmin = $derived(lobby.adminSteamId === data.me);
	const players = $derived(lobby.members.filter((m) => m.role === 'player'));
	const spectators = $derived(lobby.members.filter((m) => m.role === 'spectator'));
	const playerSlots = $derived(lobby.teamSize * 2);
	const playerFree = $derived(players.length < playerSlots);
	const specFree = $derived(spectators.length < lobby.spectatorSlots);
	const isOpen = $derived(lobby.state === 'open');

	// Noticing a kick: we were in, and the latest state says we aren't.
	let wasMember = $state(false);
	$effect(() => {
		if (me) wasMember = true;
	});
	const removed = $derived(wasMember && !me && lobby.state !== 'cancelled');

	const shareUrl = $derived(`${page.url.origin}/lobby/${lobby.code}`);
	let copied = $state(false);
	async function copyLink() {
		await navigator.clipboard.writeText(shareUrl);
		copied = true;
		setTimeout(() => (copied = false), 1500);
	}

	const stateLabel: Record<LobbySnapshot['state'], string> = {
		open: 'Open',
		teams: 'Teams',
		maps: 'Maps',
		ready: 'Ready',
		launched: 'Launched',
		cancelled: 'Cancelled'
	};
</script>

<svelte:head>
	<title>Lobby {lobby.code} · PUGmonkey</title>
</svelte:head>

<main class="mx-auto flex max-w-4xl flex-col gap-8 px-6 py-10">
	<section class="flex flex-wrap items-end justify-between gap-4">
		<div>
			<p class="text-sm text-neutral-500">Lobby code</p>
			<p class="font-mono text-5xl font-bold tracking-[0.3em]" data-testid="lobby-code">
				{lobby.code}
			</p>
		</div>
		<div class="flex items-center gap-3">
			<span
				class="rounded-full px-3 py-1 text-xs font-semibold {lobby.state === 'cancelled'
					? 'bg-red-950 text-red-300'
					: 'bg-emerald-950 text-emerald-300'}"
				data-testid="lobby-state"
			>
				{stateLabel[lobby.state]}
			</span>
			<span
				class="size-2 rounded-full {connected ? 'bg-emerald-400' : 'bg-neutral-600'}"
				title={connected ? 'Live' : 'Reconnecting…'}
				data-testid="live-indicator"
				data-connected={connected}
			></span>
			<button
				type="button"
				onclick={copyLink}
				class="rounded-md bg-neutral-800 px-3 py-2 text-sm hover:bg-neutral-700"
			>
				{copied ? 'Copied!' : 'Copy invite link'}
			</button>
		</div>
	</section>

	{#if lobby.state === 'cancelled'}
		<p role="status" class="rounded-md bg-red-950 px-4 py-3 text-red-200">
			This lobby was cancelled. <a href={resolve('/')} class="underline">Back home</a>
		</p>
	{:else if removed}
		<p role="status" class="rounded-md bg-amber-950 px-4 py-3 text-amber-200">
			You were removed from this lobby.
		</p>
	{/if}

	{#if form?.error}
		<p role="alert" class="rounded-md bg-red-950 px-4 py-2 text-sm text-red-200">{form.error}</p>
	{/if}

	{#if !me && isOpen}
		<section class="flex flex-wrap items-center gap-3 rounded-lg border border-neutral-800 p-4">
			{#if playerFree || specFree}
				<form method="POST" action="?/join" use:enhance>
					<button
						class="rounded-md bg-neutral-100 px-5 py-2 font-semibold text-neutral-900 disabled:opacity-40"
						disabled={!playerFree}
						name="role"
						value="player"
					>
						Join as player
					</button>
				</form>
				<form method="POST" action="?/join" use:enhance>
					<button
						class="rounded-md bg-neutral-800 px-5 py-2 font-semibold disabled:opacity-40"
						disabled={!specFree}
						name="role"
						value="spectator"
					>
						Join as spectator
					</button>
				</form>
			{:else}
				<p class="text-neutral-400">This lobby is full.</p>
			{/if}
		</section>
	{/if}

	<section class="grid gap-3">
		<h2 class="text-lg font-semibold">
			Players <span class="text-neutral-500">{players.length}/{playerSlots}</span>
			<span class="ml-2 text-sm font-normal text-neutral-500" data-testid="team-format">
				{lobby.teamSize}v{lobby.teamSize}
			</span>
		</h2>
		<ul class="grid gap-2 sm:grid-cols-2" data-testid="players">
			{#each { length: playerSlots }, i (i)}
				{@const m = players[i]}
				<li
					class="flex h-14 items-center gap-3 rounded-lg px-3 {m
						? 'bg-neutral-900'
						: 'border border-dashed border-neutral-800 text-neutral-600'}"
				>
					{#if m}
						<Avatar src={m.avatarUrl} name={m.personaName} size={32} />
						<span class="truncate" data-testid="member">{m.personaName}</span>
						{#if m.steamId === lobby.adminSteamId}
							<span class="rounded bg-amber-900 px-1.5 text-xs text-amber-200">lobby admin</span>
						{/if}
						{#if amAdmin && m.steamId !== data.me && isOpen}
							<form method="POST" action="?/kick" use:enhance class="ml-auto">
								<input type="hidden" name="steamId" value={m.steamId} />
								<button
									class="text-sm text-red-400 hover:text-red-300"
									aria-label="Kick {m.personaName}"
								>
									Kick
								</button>
							</form>
						{/if}
					{:else}
						Open slot
					{/if}
				</li>
			{/each}
		</ul>
	</section>

	<section class="grid gap-3">
		<h2 class="text-lg font-semibold">
			Spectators <span class="text-neutral-500">{spectators.length}/{lobby.spectatorSlots}</span>
		</h2>
		{#if lobby.spectatorSlots === 0}
			<p class="text-sm text-neutral-500">No spectator slots.</p>
		{:else}
			<ul class="flex flex-wrap gap-2" data-testid="spectators">
				{#each spectators as m (m.steamId)}
					<li class="flex items-center gap-2 rounded-lg bg-neutral-900 px-3 py-2">
						<Avatar src={m.avatarUrl} name={m.personaName} size={24} />
						<span data-testid="member">{m.personaName}</span>
						{#if m.steamId === lobby.adminSteamId}
							<span class="rounded bg-amber-900 px-1.5 text-xs text-amber-200">lobby admin</span>
						{/if}
						{#if amAdmin && m.steamId !== data.me && isOpen}
							<form method="POST" action="?/kick" use:enhance>
								<input type="hidden" name="steamId" value={m.steamId} />
								<button
									class="text-sm text-red-400 hover:text-red-300"
									aria-label="Kick {m.personaName}"
								>
									Kick
								</button>
							</form>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	{#if me && lobby.state !== 'cancelled'}
		<section class="flex flex-wrap gap-3 border-t border-neutral-800 pt-6">
			{#if isOpen}
				{#if me.role === 'player'}
					<form method="POST" action="?/role" use:enhance>
						<button
							name="role"
							value="spectator"
							disabled={!specFree}
							class="rounded-md bg-neutral-800 px-4 py-2 text-sm hover:bg-neutral-700 disabled:opacity-40"
						>
							Switch to spectator
						</button>
					</form>
				{:else}
					<form method="POST" action="?/role" use:enhance>
						<button
							name="role"
							value="player"
							disabled={!playerFree}
							class="rounded-md bg-neutral-800 px-4 py-2 text-sm hover:bg-neutral-700 disabled:opacity-40"
						>
							Switch to player
						</button>
					</form>
				{/if}
			{/if}
			<form method="POST" action="?/leave" use:enhance>
				<button class="rounded-md bg-neutral-800 px-4 py-2 text-sm hover:bg-neutral-700">
					Leave lobby
				</button>
			</form>
		</section>
	{/if}

	{#if amAdmin && isOpen}
		<section class="grid gap-4 rounded-lg border border-neutral-800 p-4">
			<h2 class="font-semibold">Lobby settings</h2>
			{#key lobby.version}
				<form method="POST" action="?/settings" use:enhance class="flex flex-wrap items-end gap-4">
					<input type="hidden" name="version" value={lobby.version} />
					<label class="grid gap-1 text-sm">
						Team size
						<select
							name="teamSize"
							value={lobby.teamSize}
							class="rounded-md border-neutral-700 bg-neutral-900"
						>
							{#each { length: TEAM_SIZE.max - TEAM_SIZE.min + 1 }, i (i)}
								{@const n = TEAM_SIZE.min + i}
								<option value={n}>{n}v{n}</option>
							{/each}
						</select>
					</label>
					<label class="grid gap-1 text-sm">
						Spectator slots
						<input
							type="number"
							name="spectatorSlots"
							min={SPECTATOR_SLOTS.min}
							max={SPECTATOR_SLOTS.max}
							value={lobby.spectatorSlots}
							class="w-24 rounded-md border-neutral-700 bg-neutral-900"
						/>
					</label>
					<button
						class="rounded-md bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-900"
					>
						Save
					</button>
				</form>
			{/key}
			<form
				method="POST"
				action="?/cancel"
				use:enhance={({ cancel }) => {
					if (!confirm('Cancel this lobby for everyone?')) cancel();
				}}
			>
				<button class="text-sm text-red-400 hover:text-red-300">Cancel lobby</button>
			</form>
		</section>
	{/if}
</main>
