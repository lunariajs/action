import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { getStatuses, setUpOverview } from '../utils.ts';

const guide = 'docs/src/content/en/guide.md';
const guia = 'docs/src/content/es/guide.md';

describe('Tracking', () => {
	const { getOverview, withConfig } = setUpOverview();

	it('should not take a moved source as new when sources are marked as localizable', async () => {
		const files = {
			'docs/src/content/en/ready.md': undefined,
			'docs/src/content/en/moved.md': '---\ni18nReady: true\n---\n\n# Ready\n',
		};
		const every = await getOverview(files);

		await withConfig({ tracking: { localizableProperty: 'i18nReady' } }, async () => {
			const marked = await getOverview(files);
			assert.deepEqual(getStatuses(marked), ['🌑 Missing in 1 locale', '➖ No longer tracked']);
			assert.equal(marked?.summary, every?.summary);
		});
	});

	it('should read the ignored keywords as plain text, as Lunaria does', async () => {
		const files = { [guide]: '# Guide\n' };

		// As a pattern, the keyword would match a title with any of its letters.
		await withConfig({ tracking: { ignoredKeywords: ['[i18nIgnore]', 'c++'] } }, async () => {
			assert.equal((await getOverview(files, { title: 'Fix the intro' }))?.note, undefined);

			const ignored = await getOverview(files, { title: '[I18NIGNORE] Format the guide' });
			assert.deepEqual(getStatuses(ignored), ['➖ No change (ignored)']);
			assert.equal(ignored?.summary, "Merging doesn't affect your localizations.");
			assert.match(
				ignored?.note ?? '',
				/title has `\[i18nIgnore\]`, an \[ignored keyword\]\(\S+\)\. It only applies when squash merging with that text as the commit message\.$/,
			);
			assert.deepEqual(ignored?.icons, []);
		});
	});

	it('should ignore `lunaria-ignore` in the title, also with other keywords in the configuration', async () => {
		await withConfig({ tracking: { ignoredKeywords: ['skip-i18n'] } }, async () => {
			const ignored = await getOverview(
				{ [guide]: '# Guide\n' },
				{
					title: 'lunaria-ignore: format the guide',
					body: '@lunaria-ignore',
				},
			);
			assert.deepEqual(getStatuses(ignored), ['➖ No change (ignored)']);
			assert.match(ignored?.note ?? '', /title has `lunaria-ignore`/);
			assert.doesNotMatch(ignored?.note ?? '', /directive/);
		});
	});

	it('should count new and removed files with an ignored keyword, as they are there or not', async () => {
		const result = await getOverview(
			{ 'docs/src/content/en/new.md': '# New\n', [guia]: undefined },
			{ title: 'Fix typo' },
		);

		assert.deepEqual(getStatuses(result), ['🌑 Missing in 1 locale (new)', '🌑 Missing']);
		assert.equal(result?.note, undefined);
	});

	it('should count the keys that an ignored change adds or removes, as Lunaria does', async () => {
		const title = 'Fix typo in the navigation';
		const source = await getOverview(
			{ 'docs/src/nav/en.json': '{ "about": "About", "home": "Home", "blog": "Blog" }' },
			{ title },
		);
		assert.deepEqual(getStatuses(source), ['🌗 Outdated in 1 locale']);
		assert.equal(source?.summary, 'Merging leaves 1 localization outdated.');

		const localization = await getOverview(
			{ 'docs/src/nav/es.json': '{ "home": "Inicio" }' },
			{ title },
		);
		assert.deepEqual(getStatuses(localization), ['🌗 Outdated']);

		const texts = await getOverview(
			{
				'docs/src/nav/en.json': '{ "about": "About us", "home": "Home" }',
				'docs/src/nav/es.json': '{ "home": "Portada", "about": "Acerca de" }',
			},
			{ title },
		);
		assert.deepEqual(getStatuses(texts), ['➖ No change (ignored)', '➖ No change (ignored)']);
	});

	it('should keep a localization outdated when an ignored commit only moves it', async () => {
		const files = {
			[guide]: undefined,
			[guia]: undefined,
			'docs/src/content/en/start.md': '# Guide\n\nOne.\nTwo.\nThree.\n',
			'docs/src/content/es/start.md': '# Guía\n\nUno.\n',
		};
		const status = async (title: string) =>
			(await getOverview(files, { title }))?.rows.find(([name]) =>
				name?.includes('es/start.md'),
			)?.[2];

		assert.equal(await status('Move the guide'), '🌕 Up to date');
		assert.equal(await status('Move the guide (lunaria-ignore)'), '🌗 Outdated');
	});

	it('should read from the pull request whether its sources are localizable', async () => {
		const ready = '---\ntitle: Guide\ni18nReady: true\n---\n';
		const draft = '---\ntitle: Guide\n---\n\ni18nReady: true\n';

		await withConfig({ tracking: { localizableProperty: 'i18nReady' } }, async () => {
			const result = await getOverview({
				[guide]: draft,
				'docs/src/content/en/new.md': ready,
				'docs/src/content/es/new.md': '# Nuevo\n',
			});
			assert.deepEqual(getStatuses(result), [
				'🌕 Up to date in 1 locale (new)',
				'🌕 Up to date (new)',
			]);

			const turnedOn = await getOverview({ [guide]: ready });
			assert.deepEqual(getStatuses(turnedOn), ['🌗 Outdated in 1 locale (new)']);

			assert.equal(await getOverview({ [guia]: '# Guía nueva\n' }), undefined);

			// A dictionary has no frontmatter to set the property in.
			assert.equal((await getOverview({ 'docs/src/ui/en.json': '{}' }))?.rows.length, 1);
		});
	});

	it('should read the tracker directives of the description, as its squashed commit has them', async () => {
		const files = { [guide]: '# Guide\n', [guia]: '# Guía nueva\n' };
		const some = await getOverview(files, { body: '@lunaria-ignore:src/content/es/**' });

		assert.equal(getStatuses(some)?.[1], '➖ No change (ignored)');
		assert.match(
			some?.note ?? '',
			/^This pull request's description has a \[tracker directive\]\(\S+\)\. It only applies when squash merging with that text as the commit description\.$/,
		);

		const all = await getOverview(files, { body: 'Only formatting.\n\n@lunaria-ignore\n' });
		assert.equal(all?.summary, "Merging doesn't affect your localizations.");

		const other = await getOverview(
			{ [guide]: '# Guide\n' },
			{ body: '@lunaria-ignore:src/content/es/**' },
		);
		assert.equal(other?.note, undefined);
	});
});
