// Playwright stops the `docker run` client, not the container: remove the mock G5API container.
import { execFileSync } from 'node:child_process';

export default function teardown() {
	try {
		execFileSync('docker', ['rm', '-f', 'rng-e2e-g5api-mock'], { stdio: 'ignore' });
	} catch {
		// Already gone.
	}
}
