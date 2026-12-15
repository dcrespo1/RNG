<!--
	The member's G5API connection. Actions that call G5API run as the member's own G5API account,
	so they first sign into G5API through Steam ("Connect to G5API").
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { G5ConnectionView } from '#lib/server/g5api/connection.js';

	let {
		connection,
		reason = 'This runs as your own G5API account. Sign into G5API with Steam first (it lasts a day).'
	}: { connection: G5ConnectionView; reason?: string } = $props();

	const connectHref = $derived(
		`${resolve('/g5api/connect')}?next=${encodeURIComponent(page.url.pathname + page.url.search)}`
	);
</script>

{#if connection.status === 'unconfigured'}
	<p class="rounded-md bg-amber-950 px-4 py-2 text-sm text-amber-200" data-testid="g5-connection">
		G5API isn't configured on this server (G5API_URL).
	</p>
{:else if connection.status === 'unreachable'}
	<p
		role="alert"
		class="rounded-md bg-red-950 px-4 py-2 text-sm text-red-200"
		data-testid="g5-connection"
	>
		G5API is unreachable: {connection.message}
	</p>
{:else if connection.status === 'connected'}
	<p class="text-xs text-neutral-500" data-testid="g5-connection">
		Acting in G5API as <span class="text-neutral-300">{connection.g5Name}</span>.
	</p>
{:else}
	<div
		class="flex flex-wrap items-center gap-3 rounded-md bg-neutral-900 px-4 py-3 text-sm"
		data-testid="g5-connection"
	>
		<p class="mr-auto text-neutral-300">
			{#if connection.status === 'mismatch'}
				G5API is signed in as <strong>{connection.g5Name}</strong>, not your Steam account. Sign out
				of G5API and connect again.
			{:else}
				{reason}
			{/if}
		</p>
		<!-- eslint-disable svelte/no-navigation-without-resolve -- built from resolve() -->
		<a
			href={connectHref}
			data-sveltekit-reload
			class="rounded-md bg-sky-500 px-4 py-2 font-semibold text-sky-950 hover:bg-sky-400"
		>
			Connect to G5API
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	</div>
{/if}
