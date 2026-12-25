<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>RNG</title>
</svelte:head>

<main class="mx-auto flex max-w-xl flex-col gap-8 px-6 py-20">
	<h1 class="text-4xl font-bold tracking-tight">RNG</h1>
	{#if data.user}
		<p class="text-neutral-300">
			Signed in as <strong data-testid="persona-name">{data.user.personaName}</strong>.
		</p>

		{#if data.activeLobby}
			<a
				href={resolve('/lobby/[code]', { code: data.activeLobby.code })}
				class="rounded-lg border border-emerald-800 bg-emerald-950/50 px-5 py-4 hover:bg-emerald-950"
			>
				<span class="block text-sm text-emerald-300">You're in a lobby</span>
				<span class="font-mono text-2xl tracking-[0.3em]">{data.activeLobby.code}</span>
			</a>
		{:else}
			<form method="POST" action="?/create" use:enhance>
				<button
					class="w-full rounded-lg bg-neutral-100 px-5 py-4 text-lg font-semibold text-neutral-900 hover:bg-white"
				>
					Create a lobby
				</button>
			</form>
			<form method="POST" action="?/join" use:enhance class="flex gap-2">
				<label class="sr-only" for="code">Lobby code</label>
				<input
					id="code"
					name="code"
					required
					autocomplete="off"
					placeholder="Lobby code"
					value={form && 'code' in form ? form.code : ''}
					class="flex-1 rounded-lg border-neutral-700 bg-neutral-900 font-mono tracking-[0.2em] uppercase placeholder:tracking-normal placeholder:normal-case"
				/>
				<button class="rounded-lg bg-neutral-800 px-5 font-semibold hover:bg-neutral-700">
					Join
				</button>
			</form>
		{/if}

		{#if form?.error}
			<p role="alert" class="rounded-md bg-red-950 px-4 py-2 text-sm text-red-200">{form.error}</p>
		{/if}
	{:else}
		<p class="text-neutral-400">
			CS2 lobbies for the crew: sign in, share a code, draft teams, veto maps, launch.
		</p>
		{#if data.g5Unreachable}
			<p role="alert" class="rounded-md bg-red-950 px-4 py-2 text-sm text-red-200">
				G5API is unreachable, so nobody can sign in. Try again in a moment.
			</p>
		{:else}
			<a
				href={data.next === '/'
					? resolve('/g5api/connect')
					: resolve(`/g5api/connect?next=${encodeURIComponent(data.next)}`)}
				data-sveltekit-reload
				class="inline-flex w-fit items-center gap-2 rounded-md bg-[#171a21] px-5 py-3 font-semibold text-white ring-1 ring-neutral-700 hover:bg-[#2a475e]"
			>
				Sign in through Steam
			</a>
		{/if}
		<p class="text-sm text-neutral-500">Invite-only: your Steam account must be on the list.</p>
	{/if}
</main>
