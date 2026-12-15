<script lang="ts">
	import { resolve } from '$app/paths';
	import G5Connect from '#lib/components/G5Connect.svelte';
	import ServerForm from '#lib/components/ServerForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const values = $derived(
		form?.values ?? { name: '', host: '', port: '27015', gotvPort: '', offer: true }
	);
</script>

<svelte:head><title>Register a server · RNG</title></svelte:head>

<main class="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-10">
	<div>
		<a href={resolve('/admin/servers')} class="text-sm text-neutral-400 hover:text-neutral-100">
			← Servers
		</a>
		<h1 class="text-2xl font-bold">Register a server</h1>
		<p class="max-w-3xl text-sm text-neutral-400">
			Adds a CS2 server running MatchZy to G5API. G5API pings it over RCON when it is saved; it is
			saved even if it doesn't answer, so you can register a server before it is up.
		</p>
	</div>

	{#if form?.error}
		<p role="alert" class="rounded-md bg-red-950 px-4 py-2 text-sm text-red-200">{form.error}</p>
	{/if}

	<G5Connect connection={data.connection} />

	{#if data.connection.status === 'connected'}
		<ServerForm {values} mode="register" submitLabel="Register server" />
	{/if}
</main>
