import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { importLunaria } from '../../src/lunaria.ts';

describe("The project's own Lunaria", () => {
	const cwd = process.cwd();
	let project: string;

	beforeEach(() => {
		project = realpathSync(mkdtempSync(join(tmpdir(), 'lunaria-action-')));
		process.chdir(project);
	});
	afterEach(() => {
		process.chdir(cwd);
		rmSync(project, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
	});

	it('should ask to install it when it is missing', async () => {
		await assert.rejects(importLunaria(), /Could not find `@lunariajs\/core`/);
	});

	it('should ask to update a version before v1', async () => {
		const core = join(project, 'node_modules/@lunariajs/core');
		mkdirSync(core, { recursive: true });
		writeFileSync(join(core, 'package.json'), '{ "type": "module", "exports": "./index.js" }');
		writeFileSync(
			join(core, 'index.js'),
			'export class Lunaria {}\nexport const createLunaria = () => new Lunaria();\n',
		);

		await assert.rejects(importLunaria(), /needs `@lunariajs\/core` v1 or later/);
	});
});
