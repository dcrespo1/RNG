<script lang="ts">
	import type { Snippet } from 'svelte';
	import { mapIconUrl, mapImageUrl, type MapInfo } from '#lib/lobby/types.js';

	let {
		map,
		badge,
		selected = false,
		dimmed = false,
		footer
	}: {
		map: MapInfo;
		/** Small label in the top-left corner, e.g. "Map 1". */
		badge?: string;
		selected?: boolean;
		dimmed?: boolean;
		footer?: Snippet;
	} = $props();

	const src = $derived(mapImageUrl(map));
	const icon = $derived(mapIconUrl(map));

	// Fallback art: a stable two-tone gradient per map name.
	const hue = $derived([...map.name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7));
</script>

<figure
	class="relative aspect-video overflow-hidden rounded-xl bg-neutral-900 ring-2 transition {selected
		? 'ring-emerald-400'
		: 'ring-transparent'} {dimmed ? 'opacity-40 grayscale' : ''}"
	data-testid="map-card-{map.name}"
>
	{#if src}
		<img {src} alt="" loading="lazy" class="absolute inset-0 size-full object-cover" />
	{:else}
		<div
			class="absolute inset-0"
			style:background="linear-gradient(135deg, hsl({hue} 35% 22%), hsl({(hue + 50) % 360} 30% 10%))"
			data-testid="map-fallback"
		>
			<span
				class="absolute -right-2 -bottom-6 text-8xl font-black text-white/5 select-none"
				aria-hidden="true"
			>
				{map.displayName.slice(0, 1)}
			</span>
		</div>
	{/if}
	<div class="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent"></div>
	{#if badge}
		<span
			class="absolute top-2 left-2 rounded-md bg-emerald-400 px-2 py-0.5 text-xs font-bold text-emerald-950"
		>
			{badge}
		</span>
	{/if}
	<figcaption class="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-3">
		{#if icon}
			<img
				src={icon}
				alt=""
				class="size-10 shrink-0 drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]"
				data-testid="map-icon"
			/>
		{/if}
		<span class="mr-auto">
			<span class="block text-lg leading-tight font-bold text-white" data-testid="map-name">
				{map.displayName}
			</span>
			<span class="block font-mono text-xs text-white/60">{map.name}</span>
		</span>
		{#if footer}{@render footer()}{/if}
	</figcaption>
</figure>
