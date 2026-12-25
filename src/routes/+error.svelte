<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
</script>

<svelte:head>
	<title>{page.status} · RNG</title>
</svelte:head>

<main class="mx-auto flex max-w-xl flex-col gap-4 px-6 py-24">
	<p class="font-mono text-sm text-neutral-500">{page.status}</p>
	{#if page.status === 403 && page.error?.message === 'not on the list'}
		<h1 class="text-3xl font-bold">You're not on the list</h1>
		<p class="text-neutral-400">
			RNG is invite-only. Ask a site admin to add your SteamID64 to G5API's allowlist, or sign in
			with a different Steam account.
		</p>
	{:else}
		<h1 class="text-3xl font-bold">{page.error?.message ?? 'Something went wrong'}</h1>
	{/if}
	<a href={resolve('/')} class="text-sm text-neutral-400 underline hover:text-neutral-100">
		Back home
	</a>
</main>
