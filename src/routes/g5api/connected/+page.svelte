<script lang="ts">
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const retry = $derived(`${resolve('/g5api/connect')}?next=${encodeURIComponent(data.next)}`);
</script>

<svelte:head>
	<title>Sign in · RNG</title>
</svelte:head>

<main class="mx-auto flex max-w-xl flex-col gap-4 px-6 py-24" data-testid="g5-connect-result">
	{#if data.outcome === 'unreachable'}
		<h1 class="text-3xl font-bold">G5API is unreachable</h1>
		<p class="text-neutral-400">Try again in a moment.</p>
	{:else}
		<h1 class="text-3xl font-bold">G5API sign-in didn't complete</h1>
		<p class="text-neutral-400">
			G5API has no session for you. If Steam sign-in was cancelled or failed, try again. If it keeps
			happening, G5API may not be on the same hostname as RNG, so its cookie never reaches RNG.
		</p>
	{/if}
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- built from resolve() -->
	<a href={retry} class="text-sm text-neutral-400 underline hover:text-neutral-100">
		Connect to G5API again
	</a>
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- safeNext() path -->
	<a href={data.next} class="text-sm text-neutral-400 underline hover:text-neutral-100">Go back</a>
</main>
