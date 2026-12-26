<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Avatar from '#lib/components/Avatar.svelte';
	import PlayerRow from '#lib/components/lobby/PlayerRow.svelte';
	import MapCard from '#lib/components/MapCard.svelte';
	import VetoBoard from '#lib/components/lobby/VetoBoard.svelte';
	import {
		MAPS_IN_SERIES,
		SPECTATOR_SLOTS,
		TEAM_NAME_MAX,
		TEAM_SIZE,
		type LobbyMember,
		type LobbySnapshot,
		type TeamNo
	} from '#lib/lobby/types.js';
	import { isTestPlayer } from '#lib/lobby/test-players.js';
	import { copyText } from '#lib/clipboard.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// Live state from SSE; whichever of it and the page data is newer wins.
	let live = $state<LobbySnapshot | null>(null);
	let connected = $state(false);
	const lobby = $derived(live && live.version >= data.lobby.version ? live : data.lobby);

	// The server panel and launch screen come from the load, not the live snapshot: rerun it
	// when the lobby changes state live (e.g. the veto timer finishing into ready).
	$effect(() => {
		if (live && live.version > data.lobby.version && live.state !== data.lobby.state) {
			void invalidateAll();
		}
	});
	let refreshing = $state(false);
	async function refreshServers() {
		refreshing = true;
		await invalidateAll();
		refreshing = false;
	}
	const serverBadge = {
		free: ['Free', 'bg-emerald-900 text-emerald-100'],
		in_use: ['In use', 'bg-neutral-800 text-neutral-300'],
		unknown: ['Status unknown', 'bg-neutral-800 text-neutral-400']
	} as const;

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
	const full = $derived(players.length === playerSlots);
	const playerFree = $derived(players.length < playerSlots);
	const specFree = $derived(spectators.length < lobby.spectatorSlots);
	const isOpen = $derived(lobby.state === 'open');
	const isDraft = $derived(lobby.teamMode === 'draft');
	const captains = $derived(players.filter((m) => m.isCaptain));

	// Teams board: captain first, then picks in order, then the rest in join order.
	const teamMembers = (t: TeamNo) =>
		players
			.filter((m) => m.team === t)
			.sort(
				(a, b) =>
					Number(b.isCaptain) - Number(a.isCaptain) || (a.pickIndex ?? 99) - (b.pickIndex ?? 99)
			);
	const pool = $derived(players.filter((m) => m.team === null));
	const onClock = $derived(lobby.draft?.onTheClock ?? null);
	const myCaptainTeam = $derived(me?.isCaptain ? me.team : null);
	const myTurn = $derived(onClock !== null && myCaptainTeam === onClock);
	const captainOf = (t: TeamNo) => players.find((m) => m.isCaptain && m.team === t);
	/** The lobby admin picks for a test player captain whose turn it is. */
	const pickingFor = $derived.by(() => {
		if (myTurn || onClock === null || !amAdmin) return null;
		const c = captainOf(onClock);
		return c && isTestPlayer(c.steamId) ? c : null;
	});
	const canPick = $derived(myTurn || !!pickingFor);
	const testPlayerCount = $derived(lobby.members.filter((m) => isTestPlayer(m.steamId)).length);

	// Maps.
	const offered = $derived(data.mapPool.filter((m) => (lobby.wingman ? m.wingman : m.active)));
	const mapsNeeded = $derived(MAPS_IN_SERIES[lobby.series]);
	const teamsDone = $derived(
		lobby.state === 'teams' && (lobby.draft ? lobby.draft.onTheClock === null : true)
	);
	let picked = $state<number[]>([]);
	const pickedValid = $derived(picked.filter((id) => offered.some((m) => m.id === id)));
	function toggleMap(id: number) {
		picked = pickedValid.includes(id)
			? pickedValid.filter((x) => x !== id)
			: pickedValid.length < mapsNeeded
				? [...pickedValid, id]
				: pickedValid;
	}
	const vetoPoolOk = $derived(
		lobby.wingman ? lobby.series === 'bo1' && offered.length >= 2 : offered.length === 7
	);
	const vetoOrder = $derived(
		lobby.wingman
			? 'The teams take turns banning until one map is left.'
			: lobby.series === 'bo3'
				? 'Ban, ban, then each team picks a map (the other team chooses the starting side), then ban, ban. The last map left is the decider.'
				: 'The coin-flip winner bans 2, the other team bans 3, then the coin-flip winner bans 1. The last map left is played.'
	);
	// Launch.
	let submitting = $state(false);
	let copiedConnect = $state(false);
	const connectCommand = $derived(
		lobby.launch.serverAddress ? `connect ${lobby.launch.serverAddress}` : null
	);
	async function copyConnect() {
		if (!connectCommand) return;
		if (!(await copyText(connectCommand))) {
			window.prompt('Copy the connect command:', connectCommand);
			return;
		}
		copiedConnect = true;
		setTimeout(() => (copiedConnect = false), 1500);
	}
	const formatLabel = $derived(
		[
			lobby.series.toUpperCase(),
			lobby.mapMode === 'fixed' ? 'Fixed maps' : 'Map veto',
			lobby.wingman ? 'Wingman' : null
		]
			.filter(Boolean)
			.join(' · ')
	);

	// Noticing a kick: we were in, and the latest state says we aren't.
	let wasMember = $state(false);
	$effect(() => {
		if (me) wasMember = true;
	});
	const removed = $derived(wasMember && !me && lobby.state !== 'cancelled');

	/** Team name boxes: typed but unsaved, being saved, or just saved. */
	let renaming = $state<Record<TeamNo, 'idle' | 'dirty' | 'saving' | 'saved'>>({
		1: 'idle',
		2: 'idle'
	});

	const shareUrl = $derived(`${page.url.origin}/lobby/${lobby.code}`);
	let copied = $state(false);
	async function copyLink() {
		if (!(await copyText(shareUrl))) {
			window.prompt('Copy the invite link:', shareUrl);
			return;
		}
		copied = true;
		setTimeout(() => (copied = false), 1500);
	}

	const stateLabel: Record<LobbySnapshot['state'], string> = {
		open: 'Setup',
		teams: 'Teams',
		maps: 'Maps',
		ready: 'Ready',
		launched: 'Launched',
		cancelled: 'Cancelled'
	};
</script>

<svelte:head>
	<title>Lobby {lobby.code} · RNG</title>
</svelte:head>

{#snippet kick(m: LobbyMember)}
	{#if amAdmin && m.steamId !== data.me && lobby.state !== 'cancelled' && lobby.state !== 'launched'}
		<form method="POST" action="?/kick" use:enhance>
			<input type="hidden" name="steamId" value={m.steamId} />
			<button class="text-sm text-red-400 hover:text-red-300" aria-label="Kick {m.personaName}">
				Kick
			</button>
		</form>
	{/if}
{/snippet}

{#snippet captainToggle(m: LobbyMember)}
	{#if amAdmin && isOpen && isDraft && (m.isCaptain || captains.length < 2)}
		<form method="POST" action="?/captain" use:enhance>
			<input type="hidden" name="steamId" value={m.steamId} />
			<input type="hidden" name="on" value={String(!m.isCaptain)} />
			<button
				class="text-sm text-sky-400 hover:text-sky-300"
				aria-label="{m.isCaptain ? 'Remove captain' : 'Make captain'} {m.personaName}"
			>
				{m.isCaptain ? 'Remove captain' : 'Make captain'}
			</button>
		</form>
	{/if}
{/snippet}

{#snippet teamColumn(t: TeamNo)}
	{@const name = lobby.teams?.[t] ?? `Team ${t}`}
	<div
		class="grid content-start gap-2 rounded-xl p-3 {onClock === t
			? 'bg-emerald-950/40 ring-1 ring-emerald-800'
			: 'bg-neutral-900/40'}"
		data-testid="team-{t}"
	>
		{#if amAdmin && lobby.state !== 'cancelled'}
			{#key name}
				<form
					method="POST"
					action="?/rename"
					use:enhance={() => {
						renaming[t] = 'saving';
						return async ({ result, update }) => {
							await update({ reset: false });
							renaming[t] = result.type === 'success' ? 'saved' : 'idle';
							if (result.type === 'success') setTimeout(() => (renaming[t] = 'idle'), 2000);
						};
					}}
					class="flex items-center gap-2"
				>
					<input type="hidden" name="team" value={t} />
					<!--
						SvelteKit moves focus to the [autofocus] element, else the page body, when a form
						action finishes. While someone is typing here the box claims it: losing focus
						would save a half-typed name.
					-->
					<label class="sr-only" for="team-name-{t}">Name of team {t}</label>
					<input
						id="team-name-{t}"
						name="name"
						value={name}
						maxlength={TEAM_NAME_MAX}
						required
						title="Team name, as the game server shows it"
						onfocus={(e) => e.currentTarget.toggleAttribute('autofocus', true)}
						onblur={(e) => e.currentTarget.toggleAttribute('autofocus', false)}
						oninput={() => (renaming[t] = 'dirty')}
						onchange={(e) => e.currentTarget.form?.requestSubmit()}
						class="min-w-0 flex-1 rounded-md border-neutral-800 bg-transparent px-2 text-lg font-semibold hover:border-neutral-700 focus:border-neutral-600"
					/>
					<button
						class="rounded-md px-2 py-1 text-sm {renaming[t] === 'dirty'
							? 'bg-sky-500 font-semibold text-sky-950'
							: 'text-neutral-400 hover:text-neutral-100'}"
						data-testid="rename-{t}"
					>
						{renaming[t] === 'saving' ? 'Saving…' : renaming[t] === 'saved' ? 'Saved' : 'Save'}
					</button>
				</form>
			{/key}
		{:else}
			<h3 class="px-1 text-lg font-semibold" data-testid="team-name-{t}">{name}</h3>
		{/if}
		<ul class="grid gap-2">
			{#each teamMembers(t) as m (m.steamId)}
				<PlayerRow member={m} isLobbyAdmin={m.steamId === lobby.adminSteamId}>
					{#snippet actions()}{@render kick(m)}{/snippet}
				</PlayerRow>
			{/each}
			{#each { length: Math.max(0, lobby.teamSize - teamMembers(t).length) }, i (i)}
				<li
					class="flex h-14 items-center rounded-lg border border-dashed border-neutral-800 px-3 text-neutral-600"
				>
					{isDraft ? 'To be picked' : 'Open slot'}
				</li>
			{/each}
		</ul>
	</div>
{/snippet}

<main class="mx-auto flex max-w-5xl flex-col gap-8 px-6 py-10">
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

	{#if form?.error && form.error !== lobby.launch.error}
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

	{#if lobby.draft}
		<section
			class="rounded-lg px-4 py-3 {canPick
				? 'bg-emerald-900 text-emerald-50'
				: 'bg-neutral-900 text-neutral-300'}"
			data-testid="draft-status"
			aria-live="polite"
		>
			{#if onClock === null}
				Draft complete.
			{:else if myTurn}
				<strong>Your pick!</strong> Choose a player for {lobby.teams?.[onClock]}.
			{:else if pickingFor}
				<strong>Pick for {pickingFor.personaName}</strong> (test player): choose a player for
				{lobby.teams?.[onClock]}.
			{:else}
				{captainOf(onClock)?.personaName ?? 'A captain'} is picking for {lobby.teams?.[onClock]}…
			{/if}
		</section>
	{/if}

	<section class="grid gap-3">
		<h2 class="text-lg font-semibold">
			Players <span class="text-neutral-500">{players.length}/{playerSlots}</span>
			<span class="ml-2 text-sm font-normal text-neutral-500" data-testid="team-format">
				{lobby.teamSize}v{lobby.teamSize}
			</span>
			<span class="ml-2 text-sm font-normal text-neutral-500" data-testid="match-format">
				{formatLabel}
			</span>
		</h2>

		{#if lobby.teams}
			<div class="grid gap-4 md:grid-cols-2">
				{@render teamColumn(1)}
				{@render teamColumn(2)}
			</div>
			{#if lobby.draft && pool.length}
				<h3 class="mt-2 font-semibold text-neutral-400">Up for grabs</h3>
				<ul class="grid gap-2 sm:grid-cols-2" data-testid="pool">
					{#each pool as m (m.steamId)}
						<PlayerRow
							member={m}
							isLobbyAdmin={m.steamId === lobby.adminSteamId}
							highlight={canPick}
						>
							{#snippet actions()}
								{#if canPick}
									<form method="POST" action="?/pick" use:enhance>
										<input type="hidden" name="steamId" value={m.steamId} />
										<button
											class="rounded-md bg-emerald-500 px-3 py-1 text-sm font-semibold text-emerald-950 hover:bg-emerald-400"
											aria-label="Pick {m.personaName}"
										>
											Pick
										</button>
									</form>
								{/if}
								{@render kick(m)}
							{/snippet}
						</PlayerRow>
					{/each}
				</ul>
			{/if}
		{:else}
			<ul class="grid gap-2 sm:grid-cols-2" data-testid="players">
				{#each players as m (m.steamId)}
					<PlayerRow member={m} isLobbyAdmin={m.steamId === lobby.adminSteamId}>
						{#snippet actions()}
							{@render captainToggle(m)}
							{@render kick(m)}
						{/snippet}
					</PlayerRow>
				{/each}
				{#each { length: Math.max(0, playerSlots - players.length) }, i (i)}
					<li
						class="flex h-14 items-center rounded-lg border border-dashed border-neutral-800 px-3 text-neutral-600"
					>
						Open slot
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	{#if lobby.state === 'maps' && lobby.mapMode === 'fixed'}
		<section class="grid gap-3" data-testid="map-picker">
			<h2 class="text-lg font-semibold">
				Maps
				<span class="text-sm font-normal text-neutral-500">
					{amAdmin
						? `Choose ${mapsNeeded} in play order (${pickedValid.length}/${mapsNeeded})`
						: 'The lobby admin is choosing the maps…'}
				</span>
			</h2>
			<div class="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
				{#each offered as m (m.id)}
					{@const order = pickedValid.indexOf(m.id)}
					{#if amAdmin}
						<button
							type="button"
							onclick={() => toggleMap(m.id)}
							aria-pressed={order >= 0}
							aria-label="Choose {m.displayName}"
							class="text-left focus-visible:outline-2 focus-visible:outline-emerald-400"
						>
							<MapCard
								map={m}
								selected={order >= 0}
								badge={order >= 0 ? `Map ${order + 1}` : undefined}
								dimmed={order < 0 && pickedValid.length === mapsNeeded}
							/>
						</button>
					{:else}
						<MapCard map={m} />
					{/if}
				{/each}
			</div>
			{#if offered.length === 0}
				<p class="text-sm text-neutral-400">
					The {lobby.wingman ? 'Wingman' : '5v5'} map pool is empty. A site admin can add maps under Maps.
				</p>
			{/if}
			{#if amAdmin}
				<form method="POST" action="?/fixedMaps" use:enhance>
					{#each pickedValid as id (id)}
						<input type="hidden" name="map" value={id} />
					{/each}
					<button
						disabled={pickedValid.length !== mapsNeeded}
						class="rounded-md bg-emerald-500 px-4 py-2 font-semibold text-emerald-950 disabled:opacity-40"
					>
						Confirm maps
					</button>
				</form>
			{/if}
		</section>
	{/if}

	{#if lobby.state === 'maps' && lobby.mapMode === 'veto' && !lobby.veto}
		<section class="grid gap-3" data-testid="veto-start">
			<h2 class="text-lg font-semibold">Map veto</h2>
			<p class="text-sm text-neutral-400">
				{lobby.teamMode === 'draft'
					? 'Captains act for their team.'
					: 'Every player votes for their team; most votes wins, ties and no votes are random.'}
				A coin flip decides who goes first; each step has 10 seconds. {vetoOrder} Sides are settled by
				knife round unless a team chooses them.
			</p>
			{#if !vetoPoolOk}
				<p role="alert" class="rounded-md bg-amber-950 px-4 py-2 text-sm text-amber-200">
					{lobby.wingman && lobby.series === 'bo3'
						? 'The Wingman veto is BO1 only. Reset and use fixed maps for a Wingman BO3.'
						: `The veto needs ${lobby.wingman ? 'at least 2 maps in the Wingman pool' : 'exactly 7 maps in the 5v5 pool'} (it has ${offered.length}). A site admin can adjust the pool under Maps.`}
				</p>
			{/if}
			<div class="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
				{#each offered as m (m.id)}
					<MapCard map={m} />
				{/each}
			</div>
			{#if amAdmin}
				<form method="POST" action="?/startVeto" use:enhance>
					<button
						disabled={!vetoPoolOk}
						class="rounded-md bg-emerald-500 px-4 py-2 font-semibold text-emerald-950 disabled:opacity-40"
					>
						Start veto
					</button>
				</form>
			{:else}
				<p class="text-sm text-neutral-400">Waiting for the lobby admin to start the veto…</p>
			{/if}
		</section>
	{/if}

	{#if lobby.veto && (lobby.state === 'maps' || lobby.state === 'ready')}
		<VetoBoard {lobby} veto={lobby.veto} me={data.me} />
	{/if}

	{#if lobby.maps.length}
		<section class="grid gap-3" data-testid="chosen-maps">
			<h2 class="text-lg font-semibold">Maps</h2>
			<ol class="grid grid-cols-1 gap-3 sm:grid-cols-3">
				{#each lobby.maps as m, i (m.id)}
					<li>
						<MapCard map={m} badge={lobby.maps.length > 1 ? `Map ${i + 1}` : 'Map'}>
							{#snippet footer()}
								<span class="rounded bg-black/60 px-2 py-0.5 text-xs text-white/80">
									{m.side === 'knife'
										? 'Knife for sides'
										: `${m.sideTeam && lobby.teams ? lobby.teams[m.sideTeam] : 'Team'} starts ${m.side.toUpperCase()}`}
								</span>
							{/snippet}
						</MapCard>
					</li>
				{/each}
			</ol>
		</section>
	{/if}

	{#if lobby.state === 'ready' || lobby.state === 'launched'}
		<section
			class="grid gap-3 rounded-xl border p-4 {lobby.state === 'launched'
				? 'border-emerald-500/60 bg-emerald-950/30'
				: 'border-neutral-800'}"
			data-testid="launch"
		>
			{#if lobby.state === 'launched'}
				<h2 class="text-lg font-semibold">Match launched</h2>
				<p class="text-sm text-neutral-300">
					G5API match <span class="font-mono" data-testid="match-id">#{lobby.launch.matchId}</span>
					{#if lobby.launch.serverName}on <strong>{lobby.launch.serverName}</strong>{/if}. The
					server loads the match config; join with:
				</p>
				{#if connectCommand}
					<div class="flex flex-wrap items-center gap-2">
						<code
							class="rounded-md bg-neutral-900 px-3 py-2 font-mono text-emerald-300"
							data-testid="connect"
						>
							{connectCommand}
						</code>
						<button
							type="button"
							onclick={copyConnect}
							class="rounded-md bg-neutral-800 px-3 py-2 text-sm hover:bg-neutral-700"
						>
							{copiedConnect ? 'Copied' : 'Copy'}
						</button>
					</div>
				{/if}
			{:else}
				<h2 class="text-lg font-semibold">Launch</h2>
				{#if lobby.launch.launching}
					<p class="text-sm text-neutral-300" data-testid="launching" aria-live="polite">
						Launching… creating the teams and the match in G5API.
					</p>
				{/if}
				{#if lobby.launch.error && !lobby.launch.launching}
					<p
						role="alert"
						class="rounded-md bg-red-950 px-4 py-2 text-sm text-red-200"
						data-testid="launch-error"
					>
						{lobby.launch.error}
					</p>
				{/if}
				{#if amAdmin}
					{#if !data.launch}
						<!-- Nothing to choose until the page data includes the launch screen. -->
					{:else if data.launch.error}
						<p role="alert" class="rounded-md bg-red-950 px-4 py-2 text-sm text-red-200">
							Couldn't load servers from G5API: {data.launch.error}
						</p>
					{:else if data.launch.servers.length === 0}
						<p class="text-sm text-neutral-400">
							No enabled server is free right now. A site admin can enable servers under Servers.
						</p>
					{:else}
						<form
							method="POST"
							action="?/launch"
							class="flex flex-wrap items-end gap-3"
							use:enhance={() => {
								submitting = true;
								return async ({ update }) => {
									await update();
									submitting = false;
								};
							}}
						>
							<label class="grid gap-1 text-sm">
								Server
								<select name="serverId" class="rounded-md border-neutral-700 bg-neutral-900">
									{#each data.launch.servers as srv (srv.id)}
										<option value={srv.id}>
											{srv.name}{srv.address ? ` (${srv.address})` : ''}
										</option>
									{/each}
								</select>
							</label>
							<button
								disabled={submitting || lobby.launch.launching}
								class="rounded-md bg-emerald-500 px-5 py-2 font-semibold text-emerald-950 disabled:opacity-40"
							>
								{submitting ? 'Launching…' : 'Launch match'}
							</button>
						</form>
					{/if}
				{:else if !lobby.launch.launching}
					<p class="text-sm text-neutral-400">Waiting for the lobby admin to launch the match…</p>
				{/if}
			{/if}
		</section>
	{/if}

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
						{@render kick(m)}
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	{#if data.servers && !data.launch && lobby.state !== 'launched' && lobby.state !== 'cancelled'}
		{@const list = data.servers.list}
		{@const free = list.filter((x) => x.state === 'free').length}
		<section class="grid gap-3" data-testid="server-status">
			<div class="flex flex-wrap items-center gap-3">
				<h2 class="text-lg font-semibold">Game servers</h2>
				{#if list.length && list.every((x) => x.state !== 'unknown')}
					<span
						class="rounded px-2 py-0.5 text-xs {free
							? 'bg-emerald-900 text-emerald-100'
							: 'bg-amber-900 text-amber-100'}"
						data-testid="servers-free"
					>
						{free} of {list.length} free
					</span>
				{/if}
				<button
					type="button"
					onclick={refreshServers}
					disabled={refreshing}
					class="ml-auto rounded-md bg-neutral-800 px-3 py-1 text-xs hover:bg-neutral-700 disabled:opacity-50"
				>
					{refreshing ? 'Checking…' : 'Refresh'}
				</button>
			</div>
			{#if list.length === 0}
				<p class="text-sm text-neutral-400">
					No server is offered to lobbies yet. A site admin can register and enable one under
					Servers.
				</p>
			{:else}
				<ul class="flex flex-wrap gap-2">
					{#each list as s (s.id)}
						<li
							class="flex items-center gap-2 rounded-lg bg-neutral-900 px-3 py-2 text-sm"
							data-testid="lobby-server-{s.id}"
						>
							{s.name}
							<span class="rounded px-1.5 text-xs {serverBadge[s.state][1]}">
								{serverBadge[s.state][0]}
							</span>
						</li>
					{/each}
				</ul>
			{/if}
			{#if data.servers.error}
				<p role="alert" class="text-sm text-red-300">
					Couldn't ask G5API which are free: {data.servers.error}
				</p>
			{/if}
		</section>
	{/if}

	{#if me && lobby.state !== 'cancelled'}
		<section class="flex flex-wrap gap-3 border-t border-neutral-800 pt-6">
			{#if isOpen}
				<form method="POST" action="?/role" use:enhance>
					{#if me.role === 'player'}
						<button
							name="role"
							value="spectator"
							disabled={!specFree}
							class="rounded-md bg-neutral-800 px-4 py-2 text-sm hover:bg-neutral-700 disabled:opacity-40"
						>
							Switch to spectator
						</button>
					{:else}
						<button
							name="role"
							value="player"
							disabled={!playerFree}
							class="rounded-md bg-neutral-800 px-4 py-2 text-sm hover:bg-neutral-700 disabled:opacity-40"
						>
							Switch to player
						</button>
					{/if}
				</form>
			{/if}
			<form method="POST" action="?/leave" use:enhance>
				<button class="rounded-md bg-neutral-800 px-4 py-2 text-sm hover:bg-neutral-700">
					Leave lobby
				</button>
			</form>
		</section>
	{/if}

	{#if amAdmin && lobby.state !== 'cancelled' && lobby.state !== 'launched'}
		<section class="grid gap-5 rounded-lg border border-neutral-800 p-4">
			<h2 class="font-semibold">Lobby admin</h2>

			{#if isOpen}
				{#key lobby.version}
					<form
						method="POST"
						action="?/settings"
						use:enhance
						class="flex flex-wrap items-end gap-4"
					>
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
						<label class="grid gap-1 text-sm">
							Teams
							<select
								name="teamMode"
								value={lobby.teamMode}
								class="rounded-md border-neutral-700 bg-neutral-900"
							>
								<option value="random">Random shuffle</option>
								<option value="draft">Captains' draft</option>
							</select>
						</label>
						<label class="grid gap-1 text-sm">
							Pick order
							<select
								name="pickOrder"
								value={lobby.pickOrder}
								class="rounded-md border-neutral-700 bg-neutral-900"
							>
								<option value="alternate">Alternate (1-2-1-2)</option>
								<option value="snake">Snake (1-2-2-1)</option>
							</select>
						</label>
						<button
							class="rounded-md bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-900"
						>
							Save settings
						</button>
					</form>
				{/key}

				<div class="flex flex-wrap items-center gap-3">
					{#if !full}
						<p class="text-sm text-neutral-400" data-testid="setup-hint">
							Waiting for players: {players.length}/{playerSlots}. Lower the team size to start with
							fewer.
						</p>
					{:else if !isDraft}
						<form method="POST" action="?/shuffle" use:enhance>
							<button class="rounded-md bg-neutral-100 px-4 py-2 font-semibold text-neutral-900">
								{lobby.teams ? 'Re-roll' : 'Shuffle teams'}
							</button>
						</form>
						{#if lobby.teams}
							<form method="POST" action="?/lock" use:enhance>
								<button class="rounded-md bg-emerald-500 px-4 py-2 font-semibold text-emerald-950">
									Lock teams
								</button>
							</form>
						{/if}
					{:else if captains.length < 2}
						<p class="text-sm text-neutral-400" data-testid="setup-hint">
							Choose two captains ({captains.length}/2) with "Make captain".
						</p>
					{:else}
						<form method="POST" action="?/startDraft" use:enhance>
							<button class="rounded-md bg-emerald-500 px-4 py-2 font-semibold text-emerald-950">
								Start draft
							</button>
						</form>
					{/if}
				</div>
			{/if}

			{#if (data.testPlayers && isOpen && !full) || testPlayerCount}
				<div class="flex flex-wrap items-center gap-3 text-sm" data-testid="test-players">
					<span class="text-neutral-400">
						Test players{testPlayerCount ? ` (${testPlayerCount} in lobby)` : ''}: you pick and vote
						for them in the draft and veto.
					</span>
					{#if data.testPlayers && isOpen && !full}
						<form method="POST" action="?/addTestPlayers" use:enhance>
							<button class="rounded-md bg-neutral-800 px-3 py-1.5 hover:bg-neutral-700">
								Fill empty slots with test players
							</button>
						</form>
					{/if}
					{#if testPlayerCount}
						<form method="POST" action="?/removeTestPlayers" use:enhance>
							<button class="rounded-md bg-neutral-800 px-3 py-1.5 hover:bg-neutral-700">
								Remove test players
							</button>
						</form>
					{/if}
				</div>
			{/if}

			{#if lobby.state === 'open' || lobby.state === 'teams'}
				{#key lobby.version}
					<form method="POST" action="?/format" use:enhance class="flex flex-wrap items-end gap-4">
						<label class="grid gap-1 text-sm">
							Series
							<select
								name="series"
								value={lobby.series}
								class="rounded-md border-neutral-700 bg-neutral-900"
							>
								<option value="bo1">Best of 1</option>
								<option value="bo3">Best of 3</option>
							</select>
						</label>
						<label class="grid gap-1 text-sm">
							Map selection
							<select
								name="mapMode"
								value={lobby.mapMode}
								class="rounded-md border-neutral-700 bg-neutral-900"
							>
								<option value="fixed">Lobby admin picks</option>
								<option value="veto">Map veto</option>
							</select>
						</label>
						{#if lobby.teamSize === 2}
							<label class="flex items-center gap-2 pb-2 text-sm">
								<input
									type="checkbox"
									name="wingman"
									checked={lobby.wingman}
									class="rounded border-neutral-700 bg-neutral-900"
								/> Wingman mode
							</label>
						{/if}
						<button
							class="rounded-md bg-neutral-800 px-4 py-2 text-sm font-semibold hover:bg-neutral-700"
						>
							Save format
						</button>
					</form>
				{/key}
			{/if}

			{#if teamsDone}
				<form method="POST" action="?/toMaps" use:enhance>
					<button class="rounded-md bg-emerald-500 px-4 py-2 font-semibold text-emerald-950">
						Continue to maps
					</button>
				</form>
			{/if}

			{#if lobby.state === 'ready'}
				<form method="POST" action="?/changeMaps" use:enhance>
					<button class="rounded-md bg-neutral-800 px-4 py-2 text-sm hover:bg-neutral-700">
						Change maps
					</button>
				</form>
			{/if}

			{#if !isOpen}
				<form
					method="POST"
					action="?/reset"
					use:enhance={({ cancel }) => {
						if (!confirm('Go back to setup? Teams will be cleared.')) cancel();
					}}
				>
					<button class="rounded-md bg-neutral-800 px-4 py-2 text-sm hover:bg-neutral-700">
						Reset to setup
					</button>
				</form>
			{/if}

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
