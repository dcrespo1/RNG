<script lang="ts">
	import { enhance } from '$app/forms';
	import Avatar from '#lib/components/Avatar.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>Allow-list · PUGmonkey</title>
</svelte:head>

<main class="mx-auto flex max-w-4xl flex-col gap-8 px-6 py-10">
	<div>
		<h1 class="text-2xl font-bold">Allow-list</h1>
		<p class="text-sm text-neutral-400">
			Only these Steam accounts can sign in. Removing someone signs them out immediately.
		</p>
	</div>

	<form
		method="POST"
		action="?/add"
		use:enhance
		class="grid gap-3 rounded-lg border border-neutral-800 p-4 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end"
	>
		<label class="grid gap-1 text-sm">
			SteamID64 or profile URL
			<input
				name="steamId"
				required
				placeholder="76561198…"
				value={form && 'steamId' in form ? form.steamId : ''}
				class="rounded-md border-neutral-700 bg-neutral-900"
			/>
		</label>
		<label class="grid gap-1 text-sm">
			Note
			<input
				name="note"
				placeholder="who is this?"
				class="rounded-md border-neutral-700 bg-neutral-900"
			/>
		</label>
		<label class="flex items-center gap-2 pb-2 text-sm">
			<input type="checkbox" name="isAdmin" class="rounded border-neutral-700 bg-neutral-900" />
			Site admin
		</label>
		<button class="rounded-md bg-neutral-100 px-4 py-2 font-semibold text-neutral-900">Add</button>
	</form>

	{#if form?.error}
		<p role="alert" class="rounded-md bg-red-950 px-4 py-2 text-sm text-red-200">{form.error}</p>
	{/if}

	<table class="w-full text-left text-sm">
		<thead class="text-neutral-500">
			<tr>
				<th class="py-2 font-normal">Player</th>
				<th class="py-2 font-normal">SteamID64</th>
				<th class="py-2 font-normal">Note</th>
				<th class="py-2 font-normal">Last sign-in</th>
				<th></th>
			</tr>
		</thead>
		<tbody>
			{#each data.entries as e (e.steamId)}
				<tr class="border-t border-neutral-800" data-testid="allow-row-{e.steamId}">
					<td class="py-2">
						<span class="flex items-center gap-2">
							<Avatar src={e.avatarUrl} name={e.personaName ?? '?'} size={24} />
							{e.personaName ?? '—'}
							{#if e.isAdmin}
								<span class="rounded bg-amber-900 px-1.5 text-xs text-amber-200">admin</span>
							{/if}
						</span>
					</td>
					<td class="py-2 font-mono">{e.steamId}</td>
					<td class="py-2 text-neutral-400">{e.note ?? ''}</td>
					<td class="py-2 text-neutral-400">
						{e.lastLoginAt ? e.lastLoginAt.toLocaleDateString() : 'never'}
					</td>
					<td class="py-2 text-right">
						{#if e.steamId !== data.me}
							<form method="POST" action="?/remove" use:enhance>
								<input type="hidden" name="steamId" value={e.steamId} />
								<button class="text-red-400 hover:text-red-300">Remove</button>
							</form>
						{/if}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</main>
