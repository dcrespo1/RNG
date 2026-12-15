<!--
	Register or edit a CS2 server in G5API. The RCON password field is never filled in from the
	server: when editing, leaving it empty keeps the current password.
-->
<script lang="ts">
	import { enhance } from '$app/forms';

	type Values = { name: string; host: string; port: string; gotvPort: string; offer?: boolean };

	let {
		values,
		mode,
		action = '',
		submitLabel
	}: { values: Values; mode: 'register' | 'edit'; action?: string; submitLabel: string } = $props();

	let busy = $state(false);
	const field = 'rounded-md border-neutral-700 bg-neutral-900';
</script>

<form
	method="POST"
	{action}
	class="grid max-w-xl gap-4"
	use:enhance={() => {
		busy = true;
		return async ({ update }) => {
			await update({ reset: false });
			busy = false;
		};
	}}
>
	<label class="grid gap-1 text-sm">
		Name
		<input name="name" required maxlength="64" value={values.name} class={field} />
		<span class="text-xs text-neutral-500">Shown to lobbies, e.g. "Homelab #1".</span>
	</label>

	<div class="grid grid-cols-[1fr_8rem] gap-3">
		<label class="grid gap-1 text-sm">
			Address
			<input
				name="host"
				required
				maxlength="253"
				placeholder="203.0.113.10 or cs2.example.net"
				value={values.host}
				class="{field} font-mono"
				autocomplete="off"
				spellcheck="false"
			/>
		</label>
		<label class="grid gap-1 text-sm">
			Port
			<input
				name="port"
				type="number"
				required
				min="1"
				max="65535"
				value={values.port}
				class="{field} font-mono"
			/>
		</label>
	</div>
	<p class="-mt-2 text-xs text-neutral-500">
		G5API connects to this address over RCON, and players join it with the connect command, so it
		must be reachable from both.
	</p>

	<label class="grid gap-1 text-sm">
		RCON password
		<input
			name="rcon"
			type="password"
			required={mode === 'register'}
			maxlength="128"
			placeholder={mode === 'edit' ? 'Leave empty to keep the current one' : ''}
			class="{field} font-mono"
			autocomplete="new-password"
		/>
		<span class="text-xs text-neutral-500">
			The server's <code>rcon_password</code>. RNG passes it to G5API (which stores it encrypted)
			and never keeps it.
		</span>
	</label>

	<label class="grid w-40 gap-1 text-sm">
		GOTV port <span class="text-xs text-neutral-500">(optional)</span>
		<input
			name="gotvPort"
			type="number"
			min="1"
			max="65535"
			value={values.gotvPort}
			class="{field} font-mono"
		/>
	</label>

	{#if mode === 'register'}
		<label class="flex items-center gap-2 text-sm">
			<input type="checkbox" name="offer" checked={values.offer ?? true} class="rounded" />
			Offer it to lobbies right away
		</label>
	{/if}

	<p class="text-xs text-neutral-500">
		{mode === 'register' ? 'Registered' : 'Saved'} as a public server owned by your G5API account, so
		every RNG member can launch matches on it.
	</p>

	<div>
		<button
			disabled={busy}
			class="rounded-md bg-sky-500 px-4 py-2 font-semibold text-sky-950 hover:bg-sky-400 disabled:opacity-60"
		>
			{busy ? 'Talking to the server…' : submitLabel}
		</button>
	</div>
</form>
