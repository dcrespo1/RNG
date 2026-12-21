<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import G5Connect from '#lib/components/G5Connect.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const checkStyle = {
		online: 'bg-emerald-900 text-emerald-100',
		offline: 'bg-red-900 text-red-100',
		outdated: 'bg-amber-900 text-amber-100'
	} as const;
	const checkLabel = { online: 'Online', offline: 'Offline', outdated: 'Needs update' } as const;

	const shown = $derived(data.servers.filter((s) => !s.hidden));
	const hidden = $derived(data.servers.filter((s) => s.hidden));
</script>

<svelte:head><title>Servers · RNG</title></svelte:head>

<main class="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-10">
	<div class="flex flex-wrap items-start gap-4">
		<div class="mr-auto max-w-3xl">
			<h1 class="text-2xl font-bold">Game servers</h1>
			<p class="text-sm text-neutral-400">
				Servers live in G5API, and this list is what your own G5API account sees. Enable the ones
				lobbies may launch matches on; the launch screen offers enabled servers that G5API reports
				as free. Lobby admins launch as their own G5API accounts, so lobby servers must be public in
				G5API (servers registered here always are).
			</p>
		</div>
		{#if data.connection.status === 'connected'}
			<a
				href={resolve('/admin/servers/new')}
				class="rounded-md bg-sky-500 px-4 py-2 text-sm font-semibold text-sky-950 hover:bg-sky-400"
			>
				Register a server
			</a>
		{/if}
	</div>

	{#if form?.error}
		<p role="alert" class="rounded-md bg-red-950 px-4 py-2 text-sm text-red-200">{form.error}</p>
	{/if}

	{#if data.registered !== undefined}
		<p
			class="rounded-md px-4 py-2 text-sm {data.unreachable
				? 'bg-amber-950 text-amber-200'
				: 'bg-emerald-950 text-emerald-200'}"
			data-testid="registered"
		>
			Server #{data.registered} registered.
			{#if data.unreachable}
				G5API saved it, but the server didn't answer over RCON. Check that it is running and that
				the address, port and RCON password are right, then press Check.
			{/if}
		</p>
	{/if}

	{#if form?.removed}
		<p class="rounded-md bg-emerald-950 px-4 py-2 text-sm text-emerald-200" data-testid="removed">
			Server #{form.removed.id}
			{form.removed.how === 'deleted'
				? 'deleted from G5API and RNG.'
				: form.removed.how === 'hidden'
					? 'removed from this list. It is still in G5API: only its owner or a G5API super admin can delete it there.'
					: 'removed from RNG.'}
		</p>
	{/if}

	{#if form?.freed}
		<p class="rounded-md bg-emerald-950 px-4 py-2 text-sm text-emerald-200" data-testid="freed">
			Server #{form.freed.id} is free again: cancelled G5API match{form.freed.matches.length === 1
				? ''
				: 'es'}
			{form.freed.matches.map((m) => `#${m}`).join(', ')}.
		</p>
	{/if}

	<G5Connect connection={data.connection} />

	{#if data.connection.status !== 'connected'}
		<!-- Nothing to list until the site admin is connected to G5API. -->
	{:else if data.error}
		<p role="alert" class="rounded-md bg-red-950 px-4 py-2 text-sm text-red-200">
			Couldn't load servers from G5API: {data.error}
		</p>
	{:else if shown.length === 0 && hidden.length === 0}
		<p class="text-sm text-neutral-400">
			G5API has no servers your account can see. Register one to get started.
		</p>
	{:else}
		<ul class="grid gap-2">
			{#each shown as s (s.id)}
				{@const checked = form?.checked?.id === s.id ? form.checked : null}
				{@const deletes = s.manageable && !s.missing}
				<li
					class="flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 {data.registered ===
					s.id
						? 'border-sky-600'
						: 'border-neutral-800'}"
					data-testid="server-{s.id}"
				>
					<div class="mr-auto">
						<p class="font-semibold">{s.name}</p>
						<p class="font-mono text-xs text-neutral-500">
							#{s.id}{s.address ? ` · ${s.address}` : ''}{s.owner ? ` · owner ${s.owner}` : ''}
						</p>
					</div>
					{#if s.missing}
						<span class="rounded bg-amber-900 px-2 py-0.5 text-xs text-amber-100">
							Not in G5API
						</span>
					{:else if !s.public}
						<span
							class="rounded bg-amber-900 px-2 py-0.5 text-xs text-amber-100"
							title="Only its owner and G5API super admins can launch on a private server. Edit it to make it public."
						>
							Private
						</span>
					{/if}
					{#if s.inUse}
						<span class="rounded bg-neutral-800 px-2 py-0.5 text-xs">In use</span>
						<form
							method="POST"
							action="?/free"
							use:enhance={({ cancel }) => {
								if (
									!confirm(
										`Free ${s.name}? This cancels the G5API match still open on it, and ends it on the server if it is loaded there.`
									)
								)
									cancel();
							}}
						>
							<input type="hidden" name="id" value={s.id} />
							<button
								aria-label="Free {s.name}"
								title="G5API still marks this server in use. Cancel the open match on it."
								class="rounded-md bg-neutral-800 px-3 py-1.5 text-sm hover:bg-neutral-700"
							>
								Free
							</button>
						</form>
					{/if}
					{#if checked}
						<span
							class="rounded px-2 py-0.5 text-xs {checkStyle[checked.state]}"
							title={checked.message}
							data-testid="check-{s.id}"
						>
							{checkLabel[checked.state]}
						</span>
					{/if}
					{#if s.manageable}
						<form method="POST" action="?/check" use:enhance>
							<input type="hidden" name="id" value={s.id} />
							<button
								aria-label="Check {s.name}"
								class="rounded-md bg-neutral-800 px-3 py-1.5 text-sm hover:bg-neutral-700"
							>
								Check
							</button>
						</form>
						<a
							href={resolve('/admin/servers/[id]', { id: String(s.id) })}
							aria-label="Edit {s.name}"
							class="rounded-md bg-neutral-800 px-3 py-1.5 text-sm hover:bg-neutral-700"
						>
							Edit
						</a>
					{/if}
					{#if !s.missing || s.enabled}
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
					{/if}
					<form
						method="POST"
						action="?/remove"
						use:enhance={({ cancel }) => {
							if (
								!confirm(
									deletes
										? `Delete ${s.name} (#${s.id}) from G5API and RNG? This can't be undone.`
										: s.missing
											? `Remove ${s.name} (#${s.id}) from RNG? G5API no longer has it.`
											: `Remove ${s.name} (#${s.id}) from this list? Lobbies won't be offered it. Your G5API account can't delete it (it belongs to ${s.owner ?? 'another account'}), so it stays in G5API.`
								)
							)
								cancel();
						}}
					>
						<input type="hidden" name="id" value={s.id} />
						<button
							aria-label="{deletes ? 'Delete' : 'Remove'} {s.name}"
							disabled={deletes && s.inUse}
							title={deletes && s.inUse ? 'Free the server first.' : undefined}
							class="rounded-md bg-red-900 px-3 py-1.5 text-sm text-red-100 hover:bg-red-800 disabled:opacity-50"
						>
							{deletes ? 'Delete' : 'Remove'}
						</button>
					</form>
				</li>
			{/each}
		</ul>
	{/if}

	{#if data.connection.status === 'connected' && hidden.length}
		<details class="rounded-lg border border-neutral-800 px-4 py-3" data-testid="hidden-servers">
			<summary class="cursor-pointer text-sm text-neutral-400">
				Hidden servers ({hidden.length})
			</summary>
			<ul class="mt-3 grid gap-2">
				{#each hidden as s (s.id)}
					<li class="flex flex-wrap items-center gap-3">
						<div class="mr-auto">
							<p>{s.name}</p>
							<p class="font-mono text-xs text-neutral-500">
								#{s.id}{s.address ? ` · ${s.address}` : ''}{s.owner ? ` · owner ${s.owner}` : ''}
							</p>
						</div>
						<form method="POST" action="?/unhide" use:enhance>
							<input type="hidden" name="id" value={s.id} />
							<button
								aria-label="Show {s.name}"
								class="rounded-md bg-neutral-800 px-3 py-1.5 text-sm hover:bg-neutral-700"
							>
								Show again
							</button>
						</form>
					</li>
				{/each}
			</ul>
		</details>
	{/if}
</main>
