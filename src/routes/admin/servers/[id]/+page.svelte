<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import G5Connect from '#lib/components/G5Connect.svelte';
	import ServerForm from '#lib/components/ServerForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const values = $derived(
		form && 'values' in form && form.values
			? form.values
			: {
					name: data.server?.name ?? '',
					host: data.server?.host ?? '',
					port: String(data.server?.port ?? 27015),
					gotvPort: data.server?.gotvPort ? String(data.server.gotvPort) : ''
				}
	);
</script>

<svelte:head><title>{data.server?.name ?? 'Server'} · RNG</title></svelte:head>

<main class="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-10">
	<div>
		<a href={resolve('/admin/servers')} class="text-sm text-neutral-400 hover:text-neutral-100">
			← Servers
		</a>
		<h1 class="text-2xl font-bold">{data.server?.name ?? `Server #${data.id}`}</h1>
		{#if data.server}
			<p class="font-mono text-xs text-neutral-500">
				#{data.server.id} · {data.server.public ? 'public' : 'private'}{data.server.inUse
					? ' · in use'
					: ''}
			</p>
		{/if}
	</div>

	{#if form?.error}
		<p role="alert" class="rounded-md bg-red-950 px-4 py-2 text-sm text-red-200">{form.error}</p>
	{/if}

	<G5Connect connection={data.connection} />

	{#if data.error}
		<p role="alert" class="rounded-md bg-red-950 px-4 py-2 text-sm text-red-200">
			Couldn't load the server from G5API: {data.error}
		</p>
	{:else if data.server}
		{#if !data.server.public}
			<p class="rounded-md bg-amber-950 px-4 py-2 text-sm text-amber-200">
				This server is private in G5API, so lobby admins can't launch on it. Saving makes it public.
			</p>
		{/if}

		<ServerForm {values} mode="edit" action="?/save" submitLabel="Save" />

		<section class="grid max-w-xl gap-2 rounded-lg border border-red-900/60 p-4">
			<h2 class="font-semibold">Delete</h2>
			<p class="text-sm text-neutral-400">
				Removes the server from G5API and from RNG. G5API refuses while a match is using it: if the
				match is over but the server still shows as in use, press Free on the server list first.
			</p>
			<form
				method="POST"
				action="?/delete"
				use:enhance={({ cancel }) => {
					if (!confirm(`Delete ${data.server?.name} from G5API?`)) cancel();
				}}
			>
				<button
					disabled={data.server.inUse}
					class="rounded-md bg-red-600 px-4 py-2 text-sm font-semibold hover:bg-red-500 disabled:opacity-50"
				>
					Delete server
				</button>
			</form>
		</section>
	{/if}
</main>
