<script lang="ts">
	import { enhance } from '$app/forms';
	import G5Connect from '#lib/components/G5Connect.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Servers · RNG</title></svelte:head>

<main class="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-10">
	<div>
		<h1 class="text-2xl font-bold">Game servers</h1>
		<p class="text-sm text-neutral-400">
			Servers come from G5API, as your own G5API account sees them. Enable the ones lobbies may
			launch matches on; the launch screen offers enabled servers that G5API reports as free. Lobby
			admins launch as their own G5API accounts, so lobby servers must be public in G5API.
		</p>
	</div>

	{#if form?.error}
		<p role="alert" class="rounded-md bg-red-950 px-4 py-2 text-sm text-red-200">{form.error}</p>
	{/if}

	<G5Connect connection={data.connection} />

	{#if data.connection.status !== 'connected'}
		<!-- Nothing to list until the site admin is connected to G5API. -->
	{:else if data.error}
		<p role="alert" class="rounded-md bg-red-950 px-4 py-2 text-sm text-red-200">
			Couldn't load servers from G5API: {data.error}
		</p>
	{:else if data.servers.length === 0}
		<p class="text-sm text-neutral-400">G5API has no servers your account can see.</p>
	{:else}
		<ul class="grid gap-2">
			{#each data.servers as s (s.id)}
				<li
					class="flex flex-wrap items-center gap-4 rounded-lg border border-neutral-800 px-4 py-3"
					data-testid="server-{s.id}"
				>
					<div class="mr-auto">
						<p class="font-semibold">{s.name}</p>
						<p class="font-mono text-xs text-neutral-500">
							#{s.id}{s.address ? ` · ${s.address}` : ''}
						</p>
					</div>
					{#if s.missing}
						<span class="rounded bg-amber-900 px-2 py-0.5 text-xs text-amber-100">
							Not in G5API
						</span>
					{:else if !s.public}
						<span
							class="rounded bg-amber-900 px-2 py-0.5 text-xs text-amber-100"
							title="Only its owner and G5API super admins can launch on a private server."
						>
							Private
						</span>
					{/if}
					{#if s.inUse}
						<span class="rounded bg-neutral-800 px-2 py-0.5 text-xs">In use</span>
					{/if}
					<form method="POST" action="?/toggle" use:enhance>
						<input type="hidden" name="id" value={s.id} />
						<input type="hidden" name="name" value={s.name} />
						<input type="hidden" name="enabled" value={String(!s.enabled)} />
						<button
							aria-label="{s.enabled ? 'Disable' : 'Enable'} {s.name}"
							class="rounded-md px-3 py-1.5 text-sm font-semibold {s.enabled
								? 'bg-emerald-500 text-emerald-950'
								: 'bg-neutral-800 hover:bg-neutral-700'}"
						>
							{s.enabled ? 'Enabled' : 'Enable'}
						</button>
					</form>
				</li>
			{/each}
		</ul>
	{/if}
</main>
