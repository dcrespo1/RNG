// Screenshot/emblem normalisation: everything is stored as a resized WebP, whatever came in.
import sharp from 'sharp';

/** Map cards are at most ~600 px wide; 1280 covers 2× displays. */
export async function toScreenshot(input: Uint8Array): Promise<Buffer> {
	return sharp(input)
		.resize({ width: 1280, height: 720, fit: 'cover', withoutEnlargement: true })
		.webp({ quality: 80 })
		.toBuffer();
}

export async function toIcon(input: Uint8Array): Promise<Buffer> {
	return sharp(input)
		.resize({ width: 128, height: 128, fit: 'inside', withoutEnlargement: true })
		.webp({ quality: 90 })
		.toBuffer();
}
