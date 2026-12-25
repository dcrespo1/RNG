<script lang="ts">
	import { resolve } from '$app/paths';
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import Avatar from '#lib/components/Avatar.svelte';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<header class="border-b border-neutral-800">
	<nav class="mx-auto flex max-w-4xl items-center gap-4 px-6 py-3">
		<a href={resolve('/')} class="font-bold tracking-tight">RNG</a>
		{#if data.user}
			{#if data.user.isAdmin}
				<a href={resolve('/admin/maps')} class="text-sm text-neutral-400 hover:text-neutral-100">
					Maps
				</a>
				<a href={resolve('/admin/servers')} class="text-sm text-neutral-400 hover:text-neutral-100">
					Servers
				</a>
			{/if}
			<div class="ml-auto flex items-center gap-3" data-testid="current-user">
				<Avatar src={data.user.avatarUrl} name={data.user.personaName} size={28} />
				<span class="text-sm">{data.user.personaName}</span>
				<!-- eslint-disable svelte/no-navigation-without-resolve -- G5API, not an RNG page -->
				<a
					href={data.logoutUrl}
					data-sveltekit-reload
					class="text-sm text-neutral-400 hover:text-neutral-100"
				>
					Sign out
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</div>
		{/if}
	</nav>
</header>

{@render children()}

<footer class="mx-auto max-w-5xl px-6 py-10 text-xs text-neutral-600">
	Map screenshots and emblems © Valve, via
	<a
		href="https://github.com/MurkyYT/cs2-map-icons"
		class="underline"
		rel="noreferrer"
		target="_blank"
	>
		cs2-map-icons
	</a>.
</footer>
