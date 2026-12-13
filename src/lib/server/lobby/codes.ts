import { randomInt } from 'node:crypto';

/** No 0/O or 1/I, so codes survive being read aloud or typed from a screenshot. */
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;
export const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);

export function generateCode(): string {
	let code = '';
	for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
	return code;
}

/** Accepts a typed code (any case, spaces or dashes) or a pasted share link. Null if invalid. */
export function normalizeCode(input: string): string | null {
	const fromLink = input.match(/\/lobby\/([^/?#\s]+)/)?.[1] ?? input;
	const code = fromLink.toUpperCase().replace(/[\s-]/g, '');
	return CODE_RE.test(code) ? code : null;
}
