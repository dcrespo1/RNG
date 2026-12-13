<script lang="ts">
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>PUGmonkey</title>
</svelte:head>

<main class="mx-auto flex max-w-xl flex-col gap-6 px-6 py-24">
	<h1 class="text-4xl font-bold tracking-tight">PUGmonkey</h1>
	{#if data.user}
		<p class="text-neutral-300">
			Signed in as <strong data-testid="persona-name">{data.user.personaName}</strong>.
		</p>
		<p class="text-sm text-neutral-500">Lobbies arrive in M2.</p>
	{:else}
		<p class="text-neutral-400">
			CS2 lobbies for the crew: sign in, share a code, draft teams, veto maps, launch.
		</p>
		<a
			href={resolve('/auth/steam/login')}
			data-sveltekit-reload
			class="inline-flex w-fit items-center gap-2 rounded-md bg-[#171a21] px-5 py-3 font-semibold text-white ring-1 ring-neutral-700 hover:bg-[#2a475e]"
		>
			Sign in through Steam
		</a>
		<p class="text-sm text-neutral-500">Invite-only: your Steam account must be on the list.</p>
	{/if}
</main>
