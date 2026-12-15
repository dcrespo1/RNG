<script lang="ts">
	import { enhance } from '$app/forms';
	import MapCard from '#lib/components/MapCard.svelte';
	import {
		VETO_STEP_SECONDS,
		type LobbySnapshot,
		type TeamNo,
		type VetoView
	} from '#lib/lobby/types.js';
	import { isTestPlayer } from '#lib/lobby/test-players.js';

	let { lobby, veto, me }: { lobby: LobbySnapshot; veto: VetoView; me: string } = $props();

	const teamName = (t: TeamNo | null) => (t && lobby.teams ? lobby.teams[t] : 'Team');
	const nameOf = (id: string | null) =>
		lobby.members.find((m) => m.steamId === id)?.personaName ?? 'someone';
	const cur = $derived(veto.current);
	const mine = $derived(lobby.members.find((m) => m.steamId === me));
	const captainOf = (t: TeamNo) =>
		lobby.members.find((m) => m.isCaptain && m.team === t && m.role === 'player');

	/** I may act on the running step: its team's captain, or (vote mode) any player of that team. */
	const canActSelf = $derived(
		!!cur &&
			!!mine &&
			mine.role === 'player' &&
			mine.team === cur.team &&
			(veto.mode === 'vote' || mine.isCaptain)
	);
	/**
	 * The lobby admin acts for test players: for a test-player captain, or (vote mode, when not on
	 * the acting team) as every test player on it. The server applies the same rule.
	 */
	const forTestPlayers = $derived.by(() => {
		if (!cur || canActSelf || lobby.adminSteamId !== me) return false;
		if (veto.mode === 'captain') {
			const c = captainOf(cur.team);
			return !!c && isTestPlayer(c.steamId);
		}
		const onTeam = mine?.role === 'player' && mine.team === cur.team;
		return (
			!onTeam &&
			lobby.members.some(
				(m) => m.role === 'player' && m.team === cur.team && isTestPlayer(m.steamId)
			)
		);
	});
	const canAct = $derived(canActSelf || forTestPlayers);

	// Countdown: the server says how long was left when it sent the snapshot; count down from there.
	let receivedAt = $state(Date.now());
	let now = $state(Date.now());
	$effect(() => {
		void cur?.idx;
		void lobby.version;
		receivedAt = Date.now();
	});
	$effect(() => {
		const t = setInterval(() => (now = Date.now()), 100);
		return () => clearInterval(t);
	});
	const msLeft = $derived(cur ? Math.max(0, cur.msLeft - (now - receivedAt)) : 0);
	const secondsLeft = $derived(Math.ceil(msLeft / 1000));

	const byMap = $derived(new Map(veto.pool.map((m) => [m.id, m])));
	type Status = { kind: 'ban' | 'pick' | 'decider'; team: TeamNo | null; n: number };
	const status = $derived.by(() => {
		const out: Record<number, Status> = {};
		let picks = 0;
		for (const step of veto.steps) {
			if (step.action === 'ban') out[step.mapId] = { kind: 'ban', team: step.team, n: 0 };
			if (step.action === 'pick') out[step.mapId] = { kind: 'pick', team: step.team, n: ++picks };
			if (step.action === 'decider') out[step.mapId] = { kind: 'decider', team: null, n: ++picks };
		}
		return out;
	});
	const sideOf = (mapId: number) =>
		veto.steps.find((x) => x.action === 'side' && x.mapId === mapId) ?? null;
	const picksSoFar = $derived(veto.steps.filter((x) => x.action === 'pick').length);

	const votesFor = (key: { mapId?: number; side?: 'ct' | 't' }) =>
		veto.votes.filter((v) =>
			key.mapId !== undefined ? v.mapId === key.mapId : v.side === key.side
		);
	const myVote = $derived(
		veto.votes.find((v) => (forTestPlayers ? isTestPlayer(v.steamId) : v.steamId === me)) ?? null
	);
	const teamPlayers = $derived(
		cur ? lobby.members.filter((m) => m.role === 'player' && m.team === cur.team) : []
	);

	const actionLabel = $derived(
		!cur
			? ''
			: cur.action === 'ban'
				? 'Ban a map'
				: cur.action === 'pick'
					? `Pick map ${picksSoFar + 1}`
					: `Choose a starting side on ${byMap.get(cur.mapId!)?.displayName ?? 'the map'}`
	);
	const methodLabel = {
		admin: '',
		captain: '',
		vote: ' (team vote)',
		random: ' (random — time ran out)'
	};
	const verb = { ban: 'banned', pick: 'picked', side: 'chose', decider: '' } as const;
</script>

<section class="grid gap-4" data-testid="veto-board">
	<div class="flex flex-wrap items-baseline justify-between gap-2">
		<h2 class="text-lg font-semibold">
			Map veto
			<span class="text-sm font-normal text-neutral-500">
				{teamName(veto.teamA)} won the coin flip and goes first ·
				{veto.mode === 'vote' ? 'each team votes' : 'captains decide'} ·
				{VETO_STEP_SECONDS} s per step
			</span>
		</h2>
	</div>

	{#if cur}
		<div
			class="grid gap-2 rounded-xl border p-4 {canAct
				? 'border-emerald-500/60 bg-emerald-950/30'
				: 'border-neutral-800 bg-neutral-900/60'}"
			data-testid="veto-current"
		>
			<div class="flex flex-wrap items-center justify-between gap-3">
				<p class="text-lg font-semibold">
					<span data-testid="veto-team">{teamName(cur.team)}</span>:
					<span data-testid="veto-action">{actionLabel}</span>
				</p>
				<span
					class="font-mono text-2xl font-bold tabular-nums {secondsLeft <= 3
						? 'text-red-400'
						: 'text-neutral-100'}"
					data-testid="veto-timer"
					aria-label="{secondsLeft} seconds left"
				>
					{secondsLeft}s
				</span>
			</div>
			<div class="h-1.5 overflow-hidden rounded-full bg-neutral-800">
				<div
					class="h-full bg-emerald-400 transition-[width] duration-100 ease-linear"
					style:width="{(msLeft / (VETO_STEP_SECONDS * 1000)) * 100}%"
				></div>
			</div>
			<p class="text-sm text-neutral-400" data-testid="veto-hint">
				{#if forTestPlayers}
					{veto.mode === 'captain'
						? `You choose for ${captainOf(cur.team)?.personaName ?? 'the captain'} (test player).`
						: `You vote for this team's test players; change it until time runs out. (${veto.votes.length}/${teamPlayers.length} voted)`}
				{:else if veto.mode === 'captain'}
					{canAct
						? "You're the captain: your choice counts immediately."
						: `${captainOf(cur.team)?.personaName ?? 'The captain'} is choosing…`}
				{:else if canAct}
					Vote now; you can change your vote until time runs out. Most votes wins, ties and no votes
					are random. ({veto.votes.length}/{teamPlayers.length} voted)
				{:else}
					{teamName(cur.team)} is voting… ({veto.votes.length}/{teamPlayers.length} voted)
				{/if}
			</p>

			{#if cur.action === 'side'}
				<form method="POST" action="?/veto" use:enhance class="flex flex-wrap gap-3">
					<input type="hidden" name="step" value={cur.idx} />
					{#each [['ct', 'CT', 'bg-sky-600 hover:bg-sky-500'], ['t', 'T', 'bg-amber-600 hover:bg-amber-500']] as const as [value, label, color] (value)}
						{@const n = votesFor({ side: value }).length}
						<button
							name="side"
							{value}
							disabled={!canAct}
							aria-pressed={myVote?.side === value}
							class="rounded-lg px-5 py-3 font-bold text-white disabled:opacity-40 {color} {myVote?.side ===
							value
								? 'ring-2 ring-white'
								: ''}"
						>
							Start {label}{veto.mode === 'vote' && n ? ` · ${n} vote${n > 1 ? 's' : ''}` : ''}
						</button>
					{/each}
				</form>
			{/if}
		</div>
	{:else}
		<p class="text-sm text-neutral-400">Veto complete.</p>
	{/if}

	<form method="POST" action="?/veto" use:enhance>
		{#if cur}<input type="hidden" name="step" value={cur.idx} />{/if}
		<ul class="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
			{#each veto.pool as m (m.id)}
				{@const st = status[m.id] as Status | undefined}
				{@const side = sideOf(m.id)}
				{@const votes = votesFor({ mapId: m.id })}
				{@const clickable = canAct && !st && cur && cur.action !== 'side'}
				<li data-testid="veto-map-{m.name}" data-status={st?.kind ?? 'open'}>
					{#snippet card()}
						<MapCard
							map={m}
							selected={myVote?.mapId === m.id || st?.kind === 'pick' || st?.kind === 'decider'}
							dimmed={st?.kind === 'ban'}
							badge={st?.kind === 'pick'
								? `Map ${st.n}`
								: st?.kind === 'decider'
									? `Map ${st.n} · decider`
									: undefined}
						>
							{#snippet footer()}
								<span class="grid justify-items-end gap-1 text-right text-xs">
									{#if st?.kind === 'ban'}
										<span class="rounded bg-red-900/80 px-2 py-0.5 text-red-100">
											Banned by {teamName(st.team)}
										</span>
									{:else if st?.kind === 'pick'}
										<span class="rounded bg-black/60 px-2 py-0.5 text-white/80">
											Picked by {teamName(st.team)}
										</span>
										{#if side}
											<span class="rounded bg-black/60 px-2 py-0.5 text-white/80">
												{teamName(side.team)} starts {side.side?.toUpperCase()}
											</span>
										{/if}
									{:else if st?.kind === 'decider'}
										<span class="rounded bg-black/60 px-2 py-0.5 text-white/80">
											Knife for sides
										</span>
									{:else if votes.length}
										<span
											class="rounded bg-emerald-400 px-2 py-0.5 font-bold text-emerald-950"
											data-testid="vote-count"
										>
											{votes.length} vote{votes.length > 1 ? 's' : ''}
										</span>
									{/if}
								</span>
							{/snippet}
						</MapCard>
					{/snippet}
					{#if clickable}
						<button
							name="mapId"
							value={m.id}
							aria-label="{cur?.action === 'ban' ? 'Ban' : 'Pick'} {m.displayName}"
							aria-pressed={myVote?.mapId === m.id}
							class="block w-full text-left focus-visible:outline-2 focus-visible:outline-emerald-400"
						>
							{@render card()}
						</button>
					{:else}
						{@render card()}
					{/if}
				</li>
			{/each}
		</ul>
	</form>

	{#if veto.steps.length}
		<ol class="grid gap-1 text-sm text-neutral-300" data-testid="veto-log">
			{#each veto.steps as s (s.idx)}
				<li>
					{#if s.action === 'decider'}
						<span class="text-neutral-500">{s.idx + 1}.</span>
						{byMap.get(s.mapId)?.displayName} is the decider (knife for sides)
					{:else if s.action === 'side'}
						<span class="text-neutral-500">{s.idx + 1}.</span>
						{teamName(s.team)} chose {s.side?.toUpperCase()} on {byMap.get(s.mapId)
							?.displayName}{methodLabel[s.method ?? 'admin']}
					{:else}
						<span class="text-neutral-500">{s.idx + 1}.</span>
						{teamName(s.team)}
						{verb[s.action]}
						{byMap.get(s.mapId)?.displayName}{s.method === 'captain' && s.actorSteamId
							? ` (${nameOf(s.actorSteamId)})`
							: methodLabel[s.method ?? 'admin']}
					{/if}
				</li>
			{/each}
		</ol>
	{/if}
</section>
