<script lang="ts">
	let { src, name, size = 32 }: { src: string | null; name: string; size?: number } = $props();
</script>

{#if src}
	<img {src} alt="" width={size} height={size} class="rounded-md" />
{:else}
	<span
		class="grid place-items-center rounded-md bg-neutral-800 font-semibold text-neutral-300"
		style:width="{size}px"
		style:height="{size}px"
		aria-hidden="true"
	>
		{name.slice(0, 1).toUpperCase()}
	</span>
{/if}
