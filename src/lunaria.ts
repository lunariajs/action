import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type * as Lunaria from '@lunariajs/core';
import { CoreNotFound, UnsupportedCoreVersion, UnsupportedPlugAndPlay } from './errors.ts';

/** Imports the Lunaria version installed in the project. */
export async function importLunaria() {
	const cwd = process.cwd();
	if (usesPlugAndPlay(cwd)) throw new Error(UnsupportedPlugAndPlay);

	const lunaria: typeof Lunaria = await import(pathToFileURL(resolveCorePath(cwd)).href);

	if (!('at' in (lunaria.Lunaria?.prototype ?? {}))) throw new Error(UnsupportedCoreVersion);

	return lunaria;
}

function usesPlugAndPlay(directory: string): boolean {
	if (existsSync(join(directory, '.pnp.cjs'))) return true;

	const parent = dirname(directory);
	return parent !== directory && usesPlugAndPlay(parent);
}

function resolveCorePath(directory: string) {
	// The file doesn't need to exist.
	const require = createRequire(join(directory, 'lunaria-action.js'));

	try {
		return require.resolve('@lunariajs/core');
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'MODULE_NOT_FOUND') throw error;
		throw new Error(CoreNotFound(directory));
	}
}
