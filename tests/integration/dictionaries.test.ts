import { strict as assert } from 'node:assert';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { LunariaUserConfig } from '@lunariajs/core';
import { getStatuses, setUpOverview } from '../utils.ts';

const guide = 'docs/src/content/en/guide.md';
const guia = 'docs/src/content/es/guide.md';

describe('Dictionaries', () => {
	const { getOverview, getPullRequestOverview, repository, withConfig } = setUpOverview();

	it('should tell the dictionaries with conflicts apart from those that can not be read', async () => {
		const pullRequest = repository.openPullRequest({
			'docs/src/nav/es.json': '{ "home": "Portada", "about": "Acerca de" }\n',
			[guide]: '# Guide\n',
		});
		const main = repository.git(['rev-parse', 'main']).toString().trim();
		writeFileSync(
			join(repository.project, 'src/nav/es.json'),
			'{ "home": "Principal", "about": "Acerca de" }\n',
		);
		repository.git(['commit', '--quiet', '-am', 'Change the same line'], '2024-02-02T00:00:00Z');
		repository.git(['fetch', '--quiet']);
		try {
			const result = await getPullRequestOverview(pullRequest);
			assert.deepEqual(getStatuses(result), ['🌗 Outdated in 1 locale', '❓ Unknown']);
			assert.equal(
				result?.summary,
				'Merging leaves 1 localization outdated. 1 file has merge conflicts.',
			);
			assert.deepEqual(result?.icons, [
				['🔀', 'The file has merge conflicts. Resolve them before merging.'],
			]);
		} finally {
			repository.git(['reset', '--quiet', '--hard', main]);
			repository.git(['fetch', '--quiet', '--force']);
		}
	});

	it('should count the locales that a moved source leaves behind, also when it is code', async () => {
		const files = [
			{ include: ['src/*/en.js'], pattern: 'src/@path/@lang.js', type: 'dictionary' as const },
		];

		await withConfig({ files }, async () => {
			const result = await getOverview({
				'docs/src/labels/en.js': undefined,
				'docs/src/tags/en.js': "export default { save: 'Save' };\n",
			});
			assert.deepEqual(getStatuses(result)?.sort(), [
				'➖ No longer tracked',
				'🌑 Missing in 1 locale',
			]);
		});
	});

	it('should tell the keys that a pull request leaves to update in a dictionary', async () => {
		const some = await getOverview({
			'docs/src/ui/es.json':
				'{ "search": "Buscar en la documentación", "menu": "Menú", "close": "Cerrar" }',
		});

		assert.deepEqual(getStatuses(some), ['🌗 Outdated']);
		assert.match(some?.rows[0]?.[0] ?? '', / 🔑$/);
		assert.deepEqual(some?.icons, [['🔑', 'The file still has missing or outdated keys.']]);
		assert.equal(some?.summary, 'Merging leaves 1 localization outdated.');

		// A key with the same text as before is still outdated.
		const same = await getOverview({
			'docs/src/ui/es.json':
				'{ "search": "Buscar", "menu": "Menús", "close": "Cerrar", "open": "Abrir" }',
		});
		assert.deepEqual(getStatuses(same), ['🌗 Outdated']);

		const every = await getOverview({
			'docs/src/ui/es.json':
				'{ "search": "Buscar en la documentación", "menu": "Menú", "close": "Cerrar", "open": "Abrir" }',
		});
		assert.deepEqual(getStatuses(every), ['🌕 Up to date']);
		assert.deepEqual(every?.icons, []);
		assert.equal(every?.summary, 'Merging brings 1 localization up to date.');
	});

	it('should count the locales that a source dictionary leaves outdated by its keys', async () => {
		const path = 'docs/src/nav/en.json';

		const reordered = await getOverview({ [path]: '{ "home": "Home", "about": "About" }' });
		assert.deepEqual(getStatuses(reordered), ['➖ No change']);

		for (const contents of [
			'{ "about": "About us", "home": "Home" }',
			'{ "about": "About", "home": "Home", "blog": "Blog" }',
		]) {
			const changed = await getOverview({ [path]: contents });
			assert.deepEqual(getStatuses(changed), ['🌗 Outdated in 1 locale']);
			assert.equal(changed?.summary, 'Merging leaves 1 localization outdated.');
		}

		const contents = { [path]: '{ "about": "About us", "home": "Home" }' };
		const updated = await getOverview({
			...contents,
			'docs/src/nav/es.json': '{ "home": "Inicio", "about": "Nosotros" }',
		});
		assert.deepEqual(getStatuses(updated), ['➖ No change', '🌕 Up to date']);

		const partly = await getOverview({
			...contents,
			'docs/src/nav/es.json': '{ "home": "Portada", "about": "Acerca de" }',
		});
		assert.deepEqual(getStatuses(partly), ['🌗 Outdated in 1 locale', '🌗 Outdated']);
		assert.equal(partly?.summary, 'Merging leaves 1 localization outdated.');
	});

	it('should read the keys that come from the dictionary of another locale', async () => {
		const [, ui] = repository.config.files;
		assert.ok(ui);
		const config: Partial<LunariaUserConfig> = {
			locales: [...repository.config.locales, { label: 'Galego', lang: 'gl' }],
			files: [{ ...ui, type: 'dictionary', merge: { gl: ['es'] } }],
		};

		await withConfig(config, async () => {
			const behind = await getOverview({ 'docs/src/ui/gl.json': '{ "menu": "Menú" }' });
			assert.deepEqual(getStatuses(behind), ['🌗 Outdated (new)']);

			const both = await getOverview({
				'docs/src/ui/gl.json': '{ "menu": "Menú" }',
				'docs/src/ui/es.json':
					'{ "search": "Buscar en la documentación", "menu": "Menú", "close": "Cerrar", "open": "Abrir" }',
			});
			assert.equal(
				both?.rows.find(([, locale]) => locale === 'Galego')?.[2],
				'🌕 Up to date (new)',
			);

			const removed = await getOverview({
				'docs/src/ui/gl.json': '{ "menu": "Menú" }',
				'docs/src/ui/es.json': undefined,
			});
			const rows = new Map(removed?.rows.map(([name, locale, status]) => [locale, [name, status]]));
			assert.deepEqual(rows.get('Español'), ['`src/ui/es.json` 🔗', '🌑 Missing']);
			assert.equal(rows.get('Galego')?.[1], '❓ Unknown (new)');
			assert.deepEqual(removed?.icons, [
				[
					'🔗',
					'Other locales use the file through `merge`, and Lunaria fails without it. Remove it from your configuration before merging.',
				],
			]);
		});
	});

	it('should follow the keys of a renamed dictionary', async () => {
		const config: Partial<LunariaUserConfig> = {
			files: [{ include: ['src/*/en.json'], pattern: 'src/@path/@lang.json', type: 'dictionary' }],
		};

		await withConfig(config, async () => {
			const result = await getOverview({
				'docs/src/ui/en.json': undefined,
				'docs/src/ui/es.json': undefined,
				'docs/src/menu/en.json':
					'{ "search": "Search the docs", "menu": "Menu", "close": "Close", "open": "Open" }\n',
				'docs/src/menu/es.json': '{ "search": "Buscar", "menu": "Menú" }\n',
			});
			const renamed = result?.rows.find(([name]) => name?.includes('src/menu/es.json'));
			assert.equal(renamed?.[2], '🌗 Outdated');
		});
	});

	it('should not run a dictionary that is code from the pull request', async () => {
		const contents = "throw new Error('This should not run.');\n";

		const localization = await getOverview({ 'docs/src/labels/es.js': contents });
		assert.deepEqual(getStatuses(localization), ['❓ Unknown']);
		assert.match(localization?.rows[0]?.[0] ?? '', / 🔒$/);
		assert.deepEqual(localization?.icons, [
			[
				'🔒',
				"For safety, this Action can't analyze JavaScript or TypeScript dictionaries to determine if localizations are up to date. Check them before merging.",
			],
		]);
		assert.equal(localization?.summary, 'Merging changes 1 localization.');

		const source = await getOverview({ 'docs/src/labels/en.js': contents });
		assert.deepEqual(getStatuses(source), ['❓ Unknown in 1 locale']);
		assert.match(source?.rows[0]?.[0] ?? '', / 🔒$/);
		assert.deepEqual(source?.icons, localization?.icons);
		assert.equal(source?.summary, 'Merging changes 1 source file.');

		const ignored = await getOverview(
			{ 'docs/src/labels/es.js': contents },
			{ title: 'Fix typo in the labels' },
		);
		assert.deepEqual(getStatuses(ignored), ['➖ No change (ignored)']);
		assert.match(ignored?.note ?? '', /title has `fix typo`/);

		const several = await getOverview({
			'docs/src/content/en/new.md': '# New\n',
			[guia]: '# Guía nueva\n',
			'docs/src/labels/es.js': contents,
			'docs/src/ui/es.json': '{ "menu": "Menú" }',
		});
		assert.equal(
			several?.summary,
			'Merging brings 1 localization up to date, leaves 1 outdated, and changes 1. It also adds 1 source file.',
		);

		const removed = await getOverview({ 'docs/src/labels/es.js': undefined });
		assert.deepEqual(getStatuses(removed), ['🌑 Missing']);
		const untracked = await getOverview({ 'docs/src/labels/en.js': undefined });
		assert.deepEqual(getStatuses(untracked), ['➖ No longer tracked']);
	});

	it('should not run the localizations of a source that is not code', async () => {
		const pattern = { source: 'src/ui/@lang.json', locales: 'src/more/@lang.js' };
		const files = [{ include: ['src/ui/en.json'], pattern, type: 'dictionary' as const }];

		await withConfig({ files }, async () => {
			const result = await getOverview({
				'docs/src/ui/en.json': '{ "search": "Search" }',
				'docs/src/more/es.js': "throw new Error('This should not run.');\n",
			});
			assert.deepEqual(getStatuses(result)?.sort(), ['❓ Unknown (new)', '❓ Unknown in 1 locale']);
		});
	});

	it('should tell the dictionaries that Lunaria will not be able to read', async () => {
		const result = await getOverview({
			'docs/src/ui/en.json': '{ "search": ',
			'docs/src/ui/es.json': '{}',
		});

		assert.deepEqual(getStatuses(result), ['❌ Invalid', '❓ Unknown']);
		assert.equal(result?.summary, "After merging, 1 file can't be read.");
		assert.equal(result?.warnings, 1);
		assert.match(result?.rows[0]?.[0] ?? '', /ui\/en\.json.* ⚠️$/);
		assert.deepEqual(result?.icons, [
			['⚠️', "The file can't be read. Fix its syntax or structure before merging."],
		]);

		const localization = await getOverview({
			'docs/src/ui/en.json': '{ "search": "Search" }',
			'docs/src/ui/es.json': '{',
		});
		assert.deepEqual(getStatuses(localization), ['❓ Unknown', '❌ Invalid']);

		const structure = await getOverview({ 'docs/src/ui/es.json': '["Buscar"]' });
		assert.deepEqual(getStatuses(structure), ['❌ Invalid']);

		const removed = await getOverview({
			'docs/src/ui/en.json': '{',
			'docs/src/ui/es.json': undefined,
		});
		assert.deepEqual(getStatuses(removed), ['❌ Invalid', '🌑 Missing']);
		assert.equal(
			removed?.summary,
			"Merging removes 1 localization. After merging, 1 file can't be read.",
		);

		const several = await getOverview({
			'docs/src/content/en/new.md': '# New\n',
			'docs/src/ui/en.json': '{',
		});
		assert.equal(
			several?.summary,
			"Merging adds 1 source file. After merging, 1 file can't be read.",
		);
	});

	it('should tell the localization of a new source that can not be read', async () => {
		const files = ['js', 'json'].map((extension) => ({
			include: [`src/new/en.${extension}`],
			pattern: `src/new/@lang.${extension}`,
			type: 'dictionary' as const,
		}));

		await withConfig({ files }, async () => {
			const modules = await getOverview({ 'docs/src/new/en.js': '', 'docs/src/new/es.js': '' });
			assert.deepEqual(getStatuses(modules), ['❓ Unknown in 1 locale (new)', '❓ Unknown (new)']);
			assert.equal(modules?.warnings, 2);
			assert.equal(modules?.summary, 'Merging changes 1 localization. It also adds 1 source file.');

			const missing = await getOverview({ 'docs/src/new/en.js': '' });
			assert.deepEqual(getStatuses(missing), ['🌑 Missing in 1 locale (new)']);
			assert.equal(missing?.warnings, 0);

			const invalid = await getOverview({
				'docs/src/new/en.json': '{',
				'docs/src/new/es.json': '{}',
			});
			assert.deepEqual(getStatuses(invalid), ['❌ Invalid (new)', '❓ Unknown (new)']);
		});
	});
});
