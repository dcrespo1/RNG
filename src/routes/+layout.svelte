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
		<a href={resolve('/')} class="font-bold tracking-tight">PUGmonkey</a>
		{#if data.user}
			{#if data.user.isAdmin}
				<a
					href={resolve('/admin/allowlist')}
					class="text-sm text-neutral-400 hover:text-neutral-100"
				>
					Allow-list
				</a>
			{/if}
			<div class="ml-auto flex items-center gap-3" data-testid="current-user">
				<Avatar src={data.user.avatarUrl} name={data.user.personaName} size={28} />
				<span class="text-sm">{data.user.personaName}</span>
				<form method="POST" action="/auth/logout">
					<button class="text-sm text-neutral-400 hover:text-neutral-100">Sign out</button>
				</form>
			</div>
		{/if}
	</nav>
</header>

{@render children()}
