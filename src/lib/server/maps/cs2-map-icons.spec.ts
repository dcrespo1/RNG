import { describe, expect, it } from 'vitest';
import { isRepoUrl, parseIndex, pickScreenshot } from './cs2-map-icons';

const RAW = 'https://raw.githubusercontent.com/MurkyYT/cs2-map-icons/main';

describe('cs2-map-icons', () => {
	it('prefers the main loading-screen shot over numbered extras', () => {
		const thumbs = [1, 2, 3].map((n) => `${RAW}/images/thumbs/de_mirage_${n}_png.png`);
		expect(pickScreenshot('de_mirage', [...thumbs, `${RAW}/images/thumbs/de_mirage_png.png`])).toBe(
			`${RAW}/images/thumbs/de_mirage_png.png`
		);
		expect(pickScreenshot('de_mirage', thumbs)).toBe(thumbs[0]);
		expect(pickScreenshot('de_mirage', [])).toBeUndefined();
	});

	it('only trusts URLs inside the repo', () => {
		expect(isRepoUrl(`${RAW}/images/de_dust2.png`)).toBe(true);
		expect(isRepoUrl('https://evil.example/x.png')).toBe(false);
		expect(isRepoUrl('https://raw.githubusercontent.com/someone-else/repo/main/x.png')).toBe(false);
		expect(isRepoUrl(`${RAW}/../../other/x.png`)).toBe(false);
		expect(isRepoUrl('http://169.254.169.254/latest')).toBe(false);
	});

	it('parses the index and drops foreign URLs', () => {
		const idx = parseIndex({
			count: 2,
			maps: {
				de_nuke: {
					display_name: 'Nuke',
					path: `${RAW}/images/de_nuke.png`,
					thumb_paths: [`${RAW}/images/thumbs/de_nuke_png.png`],
					radar_info: { pos_x: 1 }
				},
				de_evil: {
					display_name: 'Evil',
					path: 'https://evil.example/icon.png',
					thumb_paths: ['https://evil.example/shot.png']
				}
			}
		});
		expect(idx.get('de_nuke')).toEqual({
			displayName: 'Nuke',
			icon: `${RAW}/images/de_nuke.png`,
			screenshot: `${RAW}/images/thumbs/de_nuke_png.png`
		});
		expect(idx.get('de_evil')).toEqual({
			displayName: 'Evil',
			icon: undefined,
			screenshot: undefined
		});
	});

	it('rejects a malformed index', () => {
		expect(() => parseIndex({ nope: true })).toThrow();
	});
});
