/**
 * Copies text to the clipboard. `navigator.clipboard` only exists in secure contexts (https, or
 * http://localhost), so on a plain-HTTP LAN deployment it is undefined: fall back to the old
 * select-and-execCommand('copy') way, which browsers still allow from a click handler.
 * Resolves to false when neither works, so the caller can show the text for a manual copy.
 */
export async function copyText(text: string): Promise<boolean> {
	if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
		try {
			await navigator.clipboard.writeText(text);
			return true;
		} catch {
			// Permission denied or not focused: try the fallback.
		}
	}
	if (typeof document === 'undefined') return false;
	const area = document.createElement('textarea');
	area.value = text;
	area.setAttribute('readonly', '');
	area.style.position = 'fixed';
	area.style.top = '0';
	area.style.left = '0';
	area.style.opacity = '0';
	const active = document.activeElement as HTMLElement | null;
	document.body.appendChild(area);
	area.select();
	area.setSelectionRange(0, text.length);
	let ok: boolean;
	try {
		ok = document.execCommand('copy');
	} catch {
		ok = false;
	}
	area.remove();
	active?.focus();
	return ok;
}
