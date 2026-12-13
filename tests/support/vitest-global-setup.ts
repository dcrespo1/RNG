import { prepareTestDb } from './test-db';

export default async function setup() {
	await prepareTestDb();
}
