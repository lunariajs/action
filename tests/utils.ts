import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before } from 'node:test';
import { createLunaria, type Lunaria, type LunariaUserConfig } from '@lunariajs/core';
import { createOverview } from '../src/overview.ts';
import type { Overview, PullRequest } from '../src/types.ts';

export type Files = Record<string, string | undefined>;

/** Creates a repository with an outdated guide and dictionaries in its `docs` folder. */
export function makeTestRepo() {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'lunaria-action-')));
	const project = join(root, 'docs');
	const git = (args: string[], date?: string) =>
		execFileSync('git', args, {
			cwd: root,
			env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
		});
	const writeFiles = (files: Record<string, string>) => {
		for (const [path, contents] of Object.entries(files)) {
			mkdirSync(dirname(join(project, path)), { recursive: true });
			writeFileSync(join(project, path), contents);
		}
	};

	writeFiles({
		'src/content/en/guide.md': '# Guide\n\nOne.\n',
		'src/content/es/guide.md': '# Guía\n\nUno.\n',
		'src/content/en/old.md': '# Old\n',
		'src/content/en/ready.md': '---\ni18nReady: true\n---\n\n# Ready\n',
		'drafts/next.md': '# Next\n\nNot tracked yet.\n',
		'src/ui/en.json': '{ "search": "Search", "menu": "Menu" }\n',
		'src/ui/es.json': '{ "search": "Buscar", "menu": "Menú" }\n',
		'src/nav/en.json': '{ "home": "Home", "about": "About" }\n',
		'src/nav/es.json': '{ "home": "Inicio", "about": "Acerca de" }\n',
		'src/labels/en.js': "export default { save: 'Save' };\n",
		'src/labels/es.js': "export default { save: 'Guardar' };\n",
	});
	git(['init', '--quiet', '--initial-branch', 'main']);
	git(['config', 'user.name', 'lunaria-test']);
	git(['config', 'user.email', 'lunaria-test@example.com']);
	git(['config', 'commit.gpgsign', 'false']);
	git(['config', 'core.autocrlf', 'false']);
	git(['remote', 'add', 'origin', root]);
	git(['add', '-A']);
	git(['commit', '--quiet', '-m', 'Add the docs'], '2024-01-01T00:00:00Z');
	writeFiles({
		'src/content/en/guide.md': '# Guide\n\nOne.\nTwo.\nThree.\n',
		'src/ui/en.json':
			'{ "search": "Search the docs", "menu": "Menu", "close": "Close", "open": "Open" }\n',
		'src/nav/en.json': '{ "about": "About", "home": "Home" }\n',
	});
	git(['commit', '--quiet', '-am', 'Add to the guide'], '2024-02-01T00:00:00Z');

	git(['fetch', '--quiet']);

	return {
		root,
		project,
		git,
		openPullRequest(files: Files, from = 'main', number = 7): PullRequest {
			const reference = `refs/pull/${number}/head`;
			const changes = Object.entries(files).map(([path, contents]) =>
				contents === undefined
					? `D ${path}\n`
					: `M 100644 inline ${path}\ndata ${Buffer.byteLength(contents)}\n${contents}\n`,
			);

			// This doesn't check out the commit.
			execFileSync('git', ['fast-import', '--quiet', '--force'], {
				cwd: root,
				input: `commit ${reference}\ncommitter test <test@example.com> 1709251200 +0000\ndata 6\nChange\nfrom refs/heads/${from}\n${changes.join('')}`,
			});

			return {
				number,
				state: 'open',
				title: 'Update the docs',
				body: '',
				// After the last change of the sources.
				created_at: '2024-03-01T00:00:00Z',
				head: { sha: git(['rev-parse', reference]).toString().trim() },
				base: { ref: from, repo: { html_url: 'https://github.com/lunariajs/example' } },
			};
		},
		config: {
			repository: { name: 'lunariajs/example', rootDir: 'docs' },
			sourceLocale: { label: 'English', lang: 'en' },
			locales: [{ label: 'Español', lang: 'es' }],
			files: [
				{
					include: ['src/content/en/**/*.md'],
					pattern: 'src/content/@lang/@path',
					type: 'universal',
				},
				{ include: ['src/ui/en.json'], pattern: 'src/ui/@lang.json', type: 'dictionary' },
				{ include: ['src/nav/en.json'], pattern: 'src/nav/@lang.json', type: 'dictionary' },
				{ include: ['src/labels/en.js'], pattern: 'src/labels/@lang.js', type: 'dictionary' },
			],
			dashboard: { site: 'https://example.com/lunaria' },
		} satisfies LunariaUserConfig,
		cleanup: () => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }),
	};
}

export function setUpOverview() {
	const repository = makeTestRepo();
	const cwd = process.cwd();
	let lunaria: Lunaria;

	before(async () => {
		process.chdir(repository.project);
		lunaria = await createLunaria({ config: repository.config, logLevel: 'silent' });
	});

	after(() => {
		process.chdir(cwd);
		repository.cleanup();
	});

	return {
		repository,
		getPullRequestOverview: (pullRequest: PullRequest) => createOverview(lunaria, pullRequest),
		getOverview: (files: Files, pullRequest: Partial<PullRequest> = {}) =>
			createOverview(lunaria, { ...repository.openPullRequest(files), ...pullRequest }),
		async withConfig(config: Partial<LunariaUserConfig>, run: () => Promise<void>) {
			const original = lunaria;
			lunaria = await createLunaria({
				config: { ...repository.config, ...config },
				logLevel: 'silent',
			});

			try {
				await run();
			} finally {
				lunaria = original;
			}
		},
	};
}

export function getStatuses(overview: Overview | undefined) {
	return overview?.rows.map(([, , status]) => status);
}
