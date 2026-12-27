import { strict as assert } from 'node:assert';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { getStatuses, setUpOverview } from '../utils.ts';

const guide = 'docs/src/content/en/guide.md';
const guia = 'docs/src/content/es/guide.md';

describe('Overview', () => {
	const { getOverview, getPullRequestOverview, repository, withConfig } = setUpOverview();

	it('should say what merging does to each file, with its locale', async () => {
		const result = await getOverview({
			[guide]: '# Guide\n',
			'docs/src/content/en/new.md': '# New\n\nNot in the branch checked out.\n',
			'docs/src/content/en/old.md': undefined,
			[guia]: undefined,
		});

		assert.deepEqual(
			result?.rows.map(([, ...cells]) => cells),
			[
				['English (source)', '➖ No change'],
				['English (source)', '🌑 Missing in 1 locale (new)'],
				['English (source)', '➖ No longer tracked'],
				['Español', '🌑 Missing'],
			],
		);
		assert.equal(
			result?.summary,
			'Merging removes 1 localization. It also adds 1 source file and stops tracking 1.',
		);
	});

	it('should not change the repository checked out, also when it has other changes', async () => {
		const edited = join(repository.project, 'src/content/en/old.md');
		const state = () =>
			[
				['rev-parse', 'HEAD'],
				['branch', '--all', '--format=%(refname) %(objectname)'],
				['status', '--porcelain'],
				['diff'],
			].map((args) => repository.git(args).toString());
		const pullRequest = repository.openPullRequest({ [guia]: '# Guía nueva\n' });

		writeFileSync(edited, '# Edited\n');
		try {
			const before = state();
			assert.deepEqual(getStatuses(await getPullRequestOverview(pullRequest)), ['🌕 Up to date']);
			assert.deepEqual(state(), before);
		} finally {
			repository.git(['checkout', '--quiet', '--', '.']);
		}
	});

	it('should say the same when the pull request is checked out already merged', async () => {
		const pullRequest = repository.openPullRequest({
			[guide]: '# Guide\n\nChanged.\n',
			'docs/src/ui/es.json': '{ "menu": "Menú" }\n',
		});
		const before = await getPullRequestOverview(pullRequest);

		repository.git(['checkout', '--quiet', '--detach']);
		repository.git(['merge', '--quiet', '--no-ff', '-m', 'Merge', pullRequest.head.sha]);
		try {
			assert.deepEqual(getStatuses(before), ['🌗 Outdated in 1 locale', '🌗 Outdated']);
			assert.deepEqual(await getPullRequestOverview(pullRequest), before);
		} finally {
			repository.git(['checkout', '--quiet', 'main']);
		}
	});

	it('should merge into the branch of the pull request, not the one checked out', async () => {
		repository.git(['checkout', '--quiet', '-b', 'next']);
		writeFileSync(join(repository.project, 'src/content/en/next.md'), '# Next\n');
		repository.git(['add', '-A']);
		repository.git(['commit', '--quiet', '-m', 'Add a source']);
		repository.git(['fetch', '--quiet']);
		repository.git(['checkout', '--quiet', 'main']);

		const pullRequest = repository.openPullRequest({ [guia]: '# Guía nueva\n' }, 'next');
		const result = await getPullRequestOverview(pullRequest);
		assert.deepEqual(
			result?.rows.map(([, locale]) => locale),
			['Español'],
		);
	});

	it('should tell the files of a pull request that has conflicts', async () => {
		const pullRequest = repository.openPullRequest({ [guia]: '# Guía\n\nUna.\n' });
		const main = repository.git(['rev-parse', 'main']).toString().trim();
		writeFileSync(join(repository.project, 'src/content/es/guide.md'), '# Guía\n\nOtra.\n');
		repository.git(['commit', '--quiet', '-am', 'Change the same line'], '2024-02-02T00:00:00Z');
		repository.git(['fetch', '--quiet']);
		try {
			const result = await getPullRequestOverview(pullRequest);
			assert.deepEqual(getStatuses(result), ['🌕 Up to date']);
		} finally {
			repository.git(['reset', '--quiet', '--hard', main]);
			repository.git(['fetch', '--quiet', '--force']);
		}
	});

	it('should merge a pull request with a very long description', async () => {
		const result = await getOverview({ [guia]: '# Guía nueva\n' }, { body: '字'.repeat(60_000) });

		assert.deepEqual(getStatuses(result), ['🌕 Up to date']);
	});

	it('should count the locales that a source change leaves outdated', async () => {
		const result = await getOverview({ [guide]: '# Guide\n' });

		assert.deepEqual(getStatuses(result), ['🌗 Outdated in 1 locale']);
		assert.equal(result?.summary, 'Merging leaves 1 localization outdated.');

		const both = await getOverview({ [guide]: '# Guide\n', [guia]: '# Guía nueva\n' });
		assert.equal(getStatuses(both)?.[0], '➖ No change');
		assert.equal(both?.summary, 'Merging brings 1 localization up to date.');
	});

	it('should count a localization that comes with its new source', async () => {
		const result = await getOverview({
			'docs/src/content/en/new.md': '# New\n',
			'docs/src/content/es/new.md': '# Nuevo\n',
		});

		assert.deepEqual(getStatuses(result), [
			'🌕 Up to date in 1 locale (new)',
			'🌕 Up to date (new)',
		]);
		assert.equal(
			result?.summary,
			'Merging brings 1 localization up to date. It also adds 1 source file.',
		);

		const files = [
			{
				include: ['src/new/en.json'],
				pattern: 'src/new/@lang.json',
				type: 'dictionary' as const,
			},
		];

		await withConfig({ files }, async () => {
			const partly = await getOverview({
				'docs/src/new/en.json': '{ "save": "Save", "open": "Open" }',
				'docs/src/new/es.json': '{ "save": "Guardar" }',
			});
			assert.deepEqual(getStatuses(partly), ['🌗 Outdated in 1 locale (new)', '🌗 Outdated (new)']);
		});
	});

	it('should leave out the files Lunaria does not track, and those outside of the project', async () => {
		assert.equal(
			await getOverview({ 'README.md': '# Docs\n', 'docs/package.json': '{}\n' }),
			undefined,
		);
		assert.equal(await getOverview({ 'src/content/en/guide.md': '# Guide\n' }), undefined);
		assert.equal(await getOverview({ 'docs/src/content/es/alone.md': '# Solo\n' }), undefined);
		assert.equal(await getOverview({}), undefined);
	});

	it('should only say that a localization is up to date, not how far behind it was', async () => {
		const pullRequest = repository.openPullRequest({ [guia]: '# Guía nueva\n' });
		const result = await getPullRequestOverview(pullRequest);

		assert.deepEqual(result?.rows, [
			[
				`[\`src/content/es/guide.md\`](<https://github.com/lunariajs/example/blob/${pullRequest.head.sha}/docs/src/content/es/guide.md>)`,
				'Español',
				'🌕 Up to date',
			],
		]);
		assert.deepEqual(result?.icons, []);
	});

	it('should tell the last commit it covers', async () => {
		const pullRequest = repository.openPullRequest({ [guide]: '# Guide\n' });
		const { sha } = pullRequest.head;

		assert.equal(
			(await getPullRequestOverview(pullRequest))?.footer,
			`This overview covers the changes up to commit [\`${sha.slice(0, 7)}\`](<https://github.com/lunariajs/example/pull/${pullRequest.number}/commits/${sha}>).`,
		);
	});

	it('should take the old path of a renamed file as removed', async () => {
		const result = await getOverview({
			'docs/src/content/en/old.md': undefined,
			'docs/src/content/en/new.md': '# Old\n',
		});

		assert.deepEqual(
			result?.rows.map(([name, , status]) => [name?.split('](')[0], status]),
			[
				['[`src/content/en/new.md`', '🌑 Missing in 1 locale'],
				['`src/content/en/old.md`', '➖ No longer tracked'],
			],
		);
	});

	it('should take a file from a folder that is not tracked as new', async () => {
		const result = await getOverview({
			'docs/drafts/next.md': undefined,
			'docs/src/content/en/next.md': '# Next\n\nNot tracked yet.\n',
		});

		assert.deepEqual(getStatuses(result), ['🌑 Missing in 1 locale (new)']);
		assert.equal(result?.summary, 'Merging adds 1 source file.');
	});

	it('should mark a localization whose source changed after the pull request was opened', async () => {
		const created_at = '2024-01-15T00:00:00Z';
		const files = { [guia]: '# Guía nueva\n' };
		const result = await getOverview(files, { created_at });

		assert.match(result?.rows[0]?.[0] ?? '', / 🔄️$/);
		assert.deepEqual(result?.icons, [
			[
				'🔄️',
				'The source changed after this pull request was opened. Check that the file includes those changes before merging.',
			],
		]);
		assert.deepEqual((await getOverview(files))?.icons, []);

		const own = await getOverview(
			{ [guide]: '# Guide\n', ...files },
			{ created_at: '2024-03-01T00:00:00Z' },
		);
		assert.deepEqual(own?.icons, []);
	});

	it('should write the name of a file as code, and its address so that nothing in it can end it', async () => {
		const name = 'docs/src/content/en/@team#a (draft).md';
		const pullRequest = repository.openPullRequest({ [name]: '# Draft\n' });
		const result = await getPullRequestOverview(pullRequest);

		assert.equal(
			result?.rows[0]?.[0],
			`[\`src/content/en/@team#a (draft).md\`](<https://github.com/lunariajs/example/blob/${pullRequest.head.sha}/docs/src/content/en/%40team%23a%20(draft).md>)`,
		);
	});
});
