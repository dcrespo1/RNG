<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import MapCard from '#lib/components/MapCard.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	type Edit = { displayName: string; active: boolean; wingman: boolean };
	/** Unsaved edits, by map id. A row is dirty while it differs from what the server has. */
	let edits = $state<Record<number, Edit>>({});
	const saved = (id: number): Edit => {
		const m = data.maps.find((x) => x.id === id)!;
		return { displayName: m.displayName, active: m.active, wingman: m.wingman };
	};
	const current = (id: number): Edit => edits[id] ?? saved(id);
	function edit(id: number, patch: Partial<Edit>) {
		const next = { ...current(id), ...patch };
		const base = saved(id);
		if (
			next.displayName === base.displayName &&
			next.active === base.active &&
			next.wingman === base.wingman
		) {
			delete edits[id];
		} else {
			edits[id] = next;
		}
	}
	// Edits the server already has (after a save or a reload) stop counting as unsaved. Runs when
	// the server's list changes; reads `edits` untracked so it never re-runs on its own writes.
	$effect(() => {
		const maps = data.maps;
		untrack(() => {
			for (const key of Object.keys(edits)) {
				const id = Number(key);
				const m = maps.find((x) => x.id === id);
				const e = edits[id];
				if (
					!m ||
					(e.displayName === m.displayName && e.active === m.active && e.wingman === m.wingman)
				) {
					delete edits[id];
				}
			}
		});
	});
	const dirty = $derived(Object.keys(edits).map(Number));
	const changes = $derived(JSON.stringify(dirty.map((id) => ({ id, ...edits[id] }))));
	let savingAll = $state(false);

	const fivePool = $derived(data.maps.filter((m) => current(m.id).active).length);
	const wingPool = $derived(data.maps.filter((m) => current(m.id).wingman).length);
</script>

<svelte:head>
	<title>Map pool · RNG</title>
</svelte:head>

<main class="mx-auto flex max-w-5xl flex-col gap-8 px-6 py-10">
	<div>
		<h1 class="text-2xl font-bold">Map pool</h1>
		<p class="text-sm text-neutral-400">
			Lobbies are offered the <strong>5v5 pool</strong> ({fivePool} maps) or, for 2v2 Wingman, the
			<strong>Wingman pool</strong> ({wingPool} maps), in this order. The standard veto uses a 7-map pool.
			Map names must match the server (e.g. <code>de_mirage</code>).
		</p>
		<p class="mt-2 text-sm text-neutral-400">
			Screenshots and emblems come from
			<a
				href="https://github.com/MurkyYT/cs2-map-icons"
				class="underline hover:text-neutral-100"
				rel="noreferrer"
				target="_blank"
			>
				cs2-map-icons
			</a>
			(extracted from the CS2 game files; © Valve). Uploading your own screenshot overrides it.
		</p>
	</div>

	{#if data.importEnabled}
		<div class="flex flex-wrap items-center gap-3">
			<form method="POST" action="?/importImages" use:enhance>
				<input type="hidden" name="mode" value="missing" />
				<button class="rounded-md bg-neutral-800 px-3 py-2 text-sm hover:bg-neutral-700">
					Import missing images
				</button>
			</form>
			<form method="POST" action="?/importImages" use:enhance>
				<input type="hidden" name="mode" value="all" />
				<button class="rounded-md bg-neutral-800 px-3 py-2 text-sm hover:bg-neutral-700">
					Re-import all (keeps uploads)
				</button>
			</form>
		</div>
	{/if}

	{#if form && 'message' in form && form.message}
		<p role="status" class="rounded-md bg-emerald-950 px-4 py-2 text-sm text-emerald-200">
			{form.message}
		</p>
	{/if}

	{#if form && 'error' in form && form.error}
		<p role="alert" class="rounded-md bg-red-950 px-4 py-2 text-sm text-red-200">{form.error}</p>
	{/if}

	<form
		method="POST"
		action="?/add"
		use:enhance
		class="grid gap-3 rounded-lg border border-neutral-800 p-4 sm:grid-cols-[1fr_1fr_auto_auto_auto] sm:items-end"
	>
		<label class="grid gap-1 text-sm">
			Map name
			<input
				name="name"
				required
				placeholder="de_train"
				class="rounded-md border-neutral-700 bg-neutral-900 font-mono"
			/>
		</label>
		<label class="grid gap-1 text-sm">
			Display name
			<input
				name="displayName"
				required
				placeholder="Train"
				class="rounded-md border-neutral-700 bg-neutral-900"
			/>
		</label>
		<label class="flex items-center gap-2 pb-2 text-sm">
			<input type="checkbox" name="active" class="rounded border-neutral-700 bg-neutral-900" /> 5v5
		</label>
		<label class="flex items-center gap-2 pb-2 text-sm">
			<input type="checkbox" name="wingman" class="rounded border-neutral-700 bg-neutral-900" />
			Wingman
		</label>
		<button class="rounded-md bg-neutral-100 px-4 py-2 font-semibold text-neutral-900">
			Add map
		</button>
	</form>

	<ol class="grid gap-3">
		{#each data.maps as m, i (m.id)}
			{@const e = current(m.id)}
			<li
				class="grid gap-4 rounded-lg border border-neutral-800 p-3 md:grid-cols-[12rem_1fr]"
				data-testid="pool-row-{m.name}"
			>
				<MapCard map={m} dimmed={!m.active && !m.wingman} />
				<div class="grid content-between gap-3">
					<form
						method="POST"
						action="?/update"
						use:enhance={() =>
							async ({ update }) => {
								await update({ reset: false });
							}}
						class="flex flex-wrap items-end gap-3"
					>
						<input type="hidden" name="id" value={m.id} />
						<label class="grid gap-1 text-sm">
							Display name
							<input
								name="displayName"
								value={e.displayName}
								oninput={(ev) => edit(m.id, { displayName: ev.currentTarget.value })}
								required
								maxlength="32"
								class="rounded-md border-neutral-700 bg-neutral-900"
							/>
						</label>
						<label class="flex items-center gap-2 pb-2 text-sm">
							<input
								type="checkbox"
								name="active"
								checked={e.active}
								onchange={(ev) => edit(m.id, { active: ev.currentTarget.checked })}
								class="rounded border-neutral-700 bg-neutral-900"
								aria-label="{m.displayName} in 5v5 pool"
							/> 5v5
						</label>
						<label class="flex items-center gap-2 pb-2 text-sm">
							<input
								type="checkbox"
								name="wingman"
								checked={e.wingman}
								onchange={(ev) => edit(m.id, { wingman: ev.currentTarget.checked })}
								class="rounded border-neutral-700 bg-neutral-900"
								aria-label="{m.displayName} in Wingman pool"
							/> Wingman
						</label>
						<button
							class="rounded-md px-3 py-2 text-sm {edits[m.id]
								? 'bg-sky-500 font-semibold text-sky-950 hover:bg-sky-400'
								: 'bg-neutral-800 hover:bg-neutral-700'}"
							aria-label="Save {m.displayName}"
						>
							Save
						</button>
						{#if edits[m.id]}
							<span class="pb-2 text-xs text-sky-300">Unsaved</span>
						{/if}
					</form>

					<div class="flex flex-wrap items-center gap-3 text-sm">
						<form method="POST" action="?/move" use:enhance class="flex gap-1">
							<input type="hidden" name="id" value={m.id} />
							<button
								name="dir"
								value="up"
								disabled={i === 0}
								class="rounded bg-neutral-800 px-2 py-1 disabled:opacity-30"
								aria-label="Move {m.displayName} up"
							>
								↑
							</button>
							<button
								name="dir"
								value="down"
								disabled={i === data.maps.length - 1}
								class="rounded bg-neutral-800 px-2 py-1 disabled:opacity-30"
								aria-label="Move {m.displayName} down"
							>
								↓
							</button>
						</form>
						<form
							method="POST"
							action="?/image"
							enctype="multipart/form-data"
							use:enhance
							class="flex items-center gap-2"
						>
							<input type="hidden" name="id" value={m.id} />
							<input
								type="file"
								name="image"
								accept="image/png,image/jpeg,image/webp"
								required
								class="max-w-56 text-xs file:mr-2 file:rounded file:border-0 file:bg-neutral-800 file:px-2 file:py-1 file:text-neutral-200"
								aria-label="Screenshot for {m.displayName}"
							/>
							<button
								class="rounded bg-neutral-800 px-2 py-1 hover:bg-neutral-700"
								aria-label="Upload screenshot for {m.displayName}"
							>
								Upload
							</button>
						</form>
						<span class="text-xs text-neutral-500" data-testid="image-source-{m.name}">
							{m.imageSource === 'upload'
								? 'Uploaded screenshot'
								: m.imageSource === 'cs2-map-icons'
									? 'From cs2-map-icons'
									: 'No screenshot'}
						</span>
						{#if m.imageVersion}
							<form method="POST" action="?/removeImage" use:enhance>
								<input type="hidden" name="id" value={m.id} />
								<button class="text-neutral-400 hover:text-neutral-100">Remove screenshot</button>
							</form>
						{/if}
						<form
							method="POST"
							action="?/delete"
							use:enhance={({ cancel }) => {
								if (!confirm(`Delete ${m.displayName} from the pool?`)) cancel();
							}}
							class="ml-auto"
						>
							<input type="hidden" name="id" value={m.id} />
							<button class="text-red-400 hover:text-red-300">Delete</button>
						</form>
					</div>
				</div>
			</li>
		{/each}
	</ol>
	{#if dirty.length}
		<div
			class="sticky bottom-4 z-10 flex flex-wrap items-center gap-3 rounded-lg border border-sky-800 bg-neutral-950/95 px-4 py-3 shadow-lg"
			data-testid="save-all-bar"
		>
			<p class="mr-auto text-sm">
				{dirty.length} unsaved change{dirty.length === 1 ? '' : 's'} ·
				<span class={fivePool === 7 ? 'text-neutral-400' : 'text-amber-300'}>
					5v5 pool: {fivePool} map{fivePool === 1 ? '' : 's'}{fivePool === 7
						? ''
						: ' (the standard veto needs 7)'}
				</span>
				<span class="text-neutral-400">· Wingman pool: {wingPool}</span>
			</p>
			<button
				type="button"
				onclick={() => (edits = {})}
				class="rounded-md bg-neutral-800 px-3 py-2 text-sm hover:bg-neutral-700"
			>
				Discard
			</button>
			<form
				method="POST"
				action="?/updateAll"
				use:enhance={() => {
					savingAll = true;
					return async ({ update }) => {
						await update({ reset: false });
						savingAll = false;
					};
				}}
			>
				<input type="hidden" name="changes" value={changes} />
				<button
					disabled={savingAll}
					class="rounded-md bg-sky-500 px-4 py-2 text-sm font-semibold text-sky-950 hover:bg-sky-400 disabled:opacity-50"
				>
					{savingAll ? 'Saving…' : 'Save all'}
				</button>
			</form>
		</div>
	{/if}
</main>
