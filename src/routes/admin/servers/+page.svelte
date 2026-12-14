<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Servers · RNG</title></svelte:head>

<main class="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-10">
	<div>
		<h1 class="text-2xl font-bold">Game servers</h1>
		<p class="text-sm text-neutral-400">
			Servers come from G5API. Enable the ones lobbies may launch matches on; the launch screen
			offers enabled servers that G5API reports as free.
		</p>
	</div>

	{#if form?.error}
		<p role="alert" class="rounded-md bg-red-950 px-4 py-2 text-sm text-red-200">{form.error}</p>
	{/if}

	{#if !data.configured}
		<p role="alert" class="rounded-md bg-amber-950 px-4 py-2 text-sm text-amber-200">
			G5API is not configured. Set G5API_URL, G5API_USER_ID and G5API_API_KEY.
		</p>
	{:else if data.error}
		<p role="alert" class="rounded-md bg-red-950 px-4 py-2 text-sm text-red-200">
			Couldn't load servers from G5API: {data.error}
		</p>
	{:else if data.servers.length === 0}
		<p class="text-sm text-neutral-400">
			G5API has no servers the service account can see. Add one in G5V (or make it public).
		</p>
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
					{:else if s.inUse}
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
