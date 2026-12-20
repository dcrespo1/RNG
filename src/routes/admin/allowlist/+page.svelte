<script lang="ts">
	import { enhance } from '$app/forms';
	import Avatar from '#lib/components/Avatar.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	/** The SteamID64 of the row being edited. */
	let editing = $state<string | null>(null);
	$effect(() => {
		// A failed save keeps the row open; a successful one closes it.
		if (form?.action === 'update') editing = 'editing' in form ? (form.editing ?? null) : null;
	});
</script>

<svelte:head>
	<title>Allow-list · RNG</title>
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
				{#if editing === e.steamId}
					<tr class="border-t border-neutral-800" data-testid="allow-edit-{e.steamId}">
						<td colspan="5" class="py-3">
							<form
								method="POST"
								action="?/update"
								use:enhance
								class="grid gap-3 sm:grid-cols-[1fr_1fr_auto_auto_auto] sm:items-end"
							>
								<input type="hidden" name="steamId" value={e.steamId} />
								<label class="grid gap-1 text-sm">
									SteamID64
									<input
										name="newSteamId"
										required
										value={e.steamId}
										disabled={e.steamId === data.me}
										class="rounded-md border-neutral-700 bg-neutral-900 font-mono disabled:opacity-60"
									/>
									{#if e.steamId === data.me}
										<input type="hidden" name="newSteamId" value={e.steamId} />
									{/if}
								</label>
								<label class="grid gap-1 text-sm">
									Note
									<input
										name="note"
										value={e.note ?? ''}
										class="rounded-md border-neutral-700 bg-neutral-900"
									/>
								</label>
								<label class="flex items-center gap-2 pb-2 text-sm">
									<input
										type="checkbox"
										name="isAdmin"
										checked={e.isAdmin}
										disabled={e.steamId === data.me}
										class="rounded border-neutral-700 bg-neutral-900"
									/>
									Site admin
									{#if e.steamId === data.me}
										<input type="hidden" name="isAdmin" value="on" />
									{/if}
								</label>
								<button class="rounded-md bg-neutral-100 px-4 py-2 font-semibold text-neutral-900">
									Save
								</button>
								<button
									type="button"
									onclick={() => (editing = null)}
									class="rounded-md bg-neutral-800 px-4 py-2 hover:bg-neutral-700"
								>
									Cancel
								</button>
							</form>
							<p class="mt-2 text-xs text-neutral-500">
								Changing the SteamID64 signs the old account out. Admin changes apply on the next
								page load.
							</p>
						</td>
					</tr>
				{:else}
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
							<span class="flex justify-end gap-3">
								<button
									type="button"
									onclick={() => (editing = e.steamId)}
									aria-label="Edit {e.steamId}"
									class="text-neutral-300 hover:text-neutral-100"
								>
									Edit
								</button>
								{#if e.steamId !== data.me}
									<form method="POST" action="?/remove" use:enhance>
										<input type="hidden" name="steamId" value={e.steamId} />
										<button class="text-red-400 hover:text-red-300">Remove</button>
									</form>
								{/if}
							</span>
						</td>
					</tr>
				{/if}
			{/each}
		</tbody>
	</table>
</main>
