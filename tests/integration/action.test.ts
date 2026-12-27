import { strict as assert } from 'node:assert';
import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import http, { createServer } from 'node:http';
import { type AddressInfo, connect } from 'node:net';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { promisify } from 'node:util';
import type { PullRequest } from '../../src/types.ts';
import { type Files, makeTestRepo } from '../utils.ts';

const guia = { 'docs/src/content/es/guide.md': '# Guía nueva\n' };

describe('Action', () => {
	const repository = makeTestRepo();
	after(() => repository.cleanup());

	/** Runs the Action with a local server as the GitHub API. */
	async function runAction({
		files,
		comments = [],
		event = { action: 'opened', pull_request: { number: 7 } },
		workingDirectory = 'docs',
		token = 'token',
		pullRequest = {},
		user,
		env = () => ({}),
	}: {
		files: Files;
		comments?: { id: number; body: string; user?: { login: string; type: string } }[];
		event?: object;
		workingDirectory?: string;
		token?: string;
		pullRequest?: Partial<PullRequest>;
		user?: string;
		env?: (port: number) => Record<string, string>;
	}) {
		const opened = repository.openPullRequest(files);
		const requests: { method: string; url: string; body: unknown }[] = [];
		const server = createServer((request, response) => {
			let body = '';
			request.on('data', (chunk) => {
				body += chunk;
			});
			request.on('end', () => {
				requests.push({
					method: request.method ?? '',
					url: request.url ?? '',
					body: body && JSON.parse(body),
				});
				const respond = (status: number, data: unknown) =>
					response
						.writeHead(status, { 'content-type': 'application/json' })
						.end(JSON.stringify(data));
				const path = request.url?.split('?')[0];

				if (request.headers.authorization !== 'Bearer token') {
					return respond(401, { message: 'Bad credentials' });
				}
				if (path === '/repos/lunariajs/example/pulls/7') {
					return respond(200, { ...opened, ...pullRequest });
				}
				// One comment per page.
				if (path === '/repos/lunariajs/example/issues/7/comments' && request.method === 'GET') {
					const page = Number(
						new URL(request.url ?? '', 'http://localhost').searchParams.get('page') ?? 1,
					);
					const next = `http://127.0.0.1:${(server.address() as AddressInfo).port}${path}?per_page=100&page=${page + 1}`;
					if (page < comments.length) response.setHeader('link', `<${next}>; rel="next"`);
					return respond(
						200,
						comments.slice(page - 1, page).map((comment) => ({
							user: { login: 'github-actions[bot]', type: 'Bot' },
							...comment,
						})),
					);
				}
				if (path === '/user' && user) return respond(200, { login: user });
				if (path === '/user') {
					return respond(403, { message: 'Resource not accessible by integration' });
				}
				if (path === '/repos/lunariajs/example/issues/7/comments') return respond(201, { id: 1 });
				if (path?.startsWith('/repos/lunariajs/example/issues/comments/')) return respond(200, {});
				respond(404, { message: 'Not Found' });
			});
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

		const eventPath = join(repository.root, 'event.json');
		writeFileSync(eventPath, JSON.stringify(event));
		const summaryPath = join(repository.root, 'summary.md');
		writeFileSync(summaryPath, '');
		try {
			const { stdout } = await promisify(execFile)(
				process.execPath,
				[join(import.meta.dirname, '../../src/index.ts')],
				{
					cwd: repository.root,
					env: {
						...process.env,
						GITHUB_API_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
						GITHUB_EVENT_NAME: 'pull_request',
						GITHUB_EVENT_PATH: eventPath,
						GITHUB_REPOSITORY: 'lunariajs/example',
						GITHUB_RUN_ID: '9',
						GITHUB_SERVER_URL: 'https://github.com',
						GITHUB_STEP_SUMMARY: summaryPath,
						INPUT_TOKEN: token,
						'INPUT_WORKING-DIRECTORY': workingDirectory,
						...env((server.address() as AddressInfo).port),
					},
				},
			);
			return { requests, stdout, summary: readFileSync(summaryPath, 'utf8') };
		} finally {
			server.close();
		}
	}

	writeFileSync(
		join(repository.project, 'lunaria.config.mjs'),
		`export default ${JSON.stringify(repository.config)};\n`,
	);
	mkdirSync(join(repository.project, 'node_modules', '@lunariajs'), { recursive: true });
	symlinkSync(
		join(import.meta.dirname, '../../node_modules/@lunariajs/core'),
		join(repository.project, 'node_modules', '@lunariajs', 'core'),
		'junction',
	);

	it("should comment on a pull request with its tracked files, with the project's own Lunaria", async () => {
		const { requests, stdout } = await runAction({
			files: { 'README.md': '# Docs\n', ...guia },
		});
		const comment = requests.find(({ method }) => method === 'POST');

		assert.doesNotMatch(stdout, /::error::/);
		assert.match(String((comment?.body as { body: string })?.body), /lunaria-action-comment/);
		assert.match(
			String((comment?.body as { body: string })?.body),
			/\| \[`src\/content\/es\/guide\.md`\]\([^)]+\) \| Español \| 🌕 Up to date \|/,
		);
	});

	it('should leave a comment that already says the same as it is', async () => {
		const first = await runAction({ files: guia });
		const posted = first.requests.find(({ method }) => method === 'POST');
		assert.ok(posted);
		const { body } = posted.body as { body: string };
		const { requests } = await runAction({ files: guia, comments: [{ id: 3, body }] });

		assert.deepEqual(
			requests.map(({ method }) => method),
			['GET', 'GET'],
		);
	});

	it('should remove its comment when no tracked file is left, and no other', async () => {
		const comments = [
			{ id: 2, body: 'Looks good!' },
			{ id: 3, body: '<!-- lunaria-action-comment -->' },
		];

		for (const files of [{ 'README.md': '# Docs\n' }, {}]) {
			const { requests } = await runAction({ files, comments });

			assert.deepEqual(
				requests.filter(({ method }) => method !== 'GET').map(({ method, url }) => [method, url]),
				[['DELETE', '/repos/lunariajs/example/issues/comments/3']],
			);
		}
	});

	it('should only change a comment that is its own', async () => {
		const marker = '<!-- lunaria-action-comment -->';
		const getWriteRequests = async (options: Omit<Parameters<typeof runAction>[0], 'files'>) =>
			(await runAction({ files: guia, ...options })).requests
				.filter(({ method }) => method !== 'GET')
				.map(({ method, url }) => [method, url]);
		const created = [['POST', '/repos/lunariajs/example/issues/7/comments']];
		const updated = [['PATCH', '/repos/lunariajs/example/issues/comments/3']];
		const someone = { login: 'someone', type: 'User' };

		assert.deepEqual(await getWriteRequests({ comments: [{ id: 3, body: marker }] }), updated);
		assert.deepEqual(
			await getWriteRequests({ comments: [{ id: 3, body: `See this: ${marker}` }] }),
			created,
		);
		assert.deepEqual(
			await getWriteRequests({ comments: [{ id: 3, body: marker, user: someone }] }),
			created,
		);

		// With a personal access token, the comment is that person's.
		assert.deepEqual(
			await getWriteRequests({
				comments: [{ id: 3, body: marker, user: someone }],
				user: 'someone',
			}),
			updated,
		);
		assert.deepEqual(
			await getWriteRequests({ comments: [{ id: 3, body: marker, user: someone }], user: 'other' }),
			created,
		);
	});

	it('should leave the comment of a merged pull request as it is', async () => {
		const { requests, stdout } = await runAction({
			files: {},
			comments: [{ id: 3, body: '<!-- lunaria-action-comment -->' }],
			event: { action: 'edited', pull_request: { number: 7 } },
			pullRequest: { state: 'closed' },
		});

		assert.match(stdout, /::notice::Skipped, the pull request isn't open\./);
		assert.ok(!requests.some(({ method }) => method !== 'GET'));
	});

	it('should reach GitHub through the proxy of the runner', {
		skip: !('setGlobalProxyFromEnv' in http) && 'It needs Node.js 24.14.',
	}, async () => {
		const hosts: string[] = [];
		const proxy = createServer().on('connect', (request, socket) => {
			hosts.push(request.url ?? '');
			const target = connect(targetPort, '127.0.0.1', () => {
				socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
				target.pipe(socket).pipe(target);
			});
		});
		let targetPort = 0;
		await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));

		try {
			const { requests } = await runAction({
				files: guia,
				env: (port) => {
					targetPort = port;
					return {
						GITHUB_API_URL: 'http://api.example.test',
						http_proxy: `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`,
					};
				},
			});

			assert.ok(requests.some(({ method }) => method === 'POST'));
			assert.ok(hosts.every((host) => host === 'api.example.test:80'));
		} finally {
			proxy.close();
		}
	});

	it('should read a source of the pull request to know if it is localizable', async () => {
		const config = join(repository.project, 'lunaria.config.mjs');
		writeFileSync(
			config,
			`export default ${JSON.stringify({ ...repository.config, tracking: { localizableProperty: 'i18nReady' } })};\n`,
		);
		try {
			const { requests } = await runAction({
				files: { 'docs/src/content/en/a new.md': '---\ni18nReady: true\n---\n' },
			});
			const posted = requests.find(({ method }) => method === 'POST');
			assert.ok(posted);
			assert.match((posted.body as { body: string }).body, /🌑 Missing in 1 locale \(new\)/);
		} finally {
			writeFileSync(config, `export default ${JSON.stringify(repository.config)};\n`);
		}
	});

	it('should read a dictionary of the pull request to tell its keys', async () => {
		const { requests } = await runAction({
			files: { 'docs/src/ui/es.json': '{ "search": "Buscar" }' },
		});
		const posted = requests.find(({ method }) => method === 'POST');
		assert.ok(posted);

		assert.match((posted.body as { body: string }).body, /\| Español \| 🌗 Outdated \|/);
	});

	it('should write every file to the summary of the workflow run when the comment is too long', async () => {
		const { requests, summary } = await runAction({
			files: Object.fromEntries(
				Array.from({ length: 400 }, (_, index) => [
					`docs/src/content/en/a-page-of-the-documentation-${index}.md`,
					`# Page ${index}\n`,
				]),
			),
		});
		const posted = requests.find(({ method }) => method === 'POST');
		assert.ok(posted);
		const { body } = posted.body as { body: string };

		assert.match(
			body,
			/\[summary of this workflow run\]\(<https:\/\/github\.com\/lunariajs\/example\/actions\/runs\/9>\)/,
		);
		assert.equal(summary.match(/^\| \[`/gm)?.length, 400);
	});

	it('should run again when the title or the description of the pull request is edited', async () => {
		const { requests } = await runAction({
			files: guia,
			event: { action: 'edited', pull_request: { number: 7 } },
		});

		assert.ok(requests.some(({ method }) => method === 'POST'));
	});

	it('should say where it looked for Lunaria when the project has none installed', async () => {
		const error = await runAction({
			files: guia,
			workingDirectory: '',
		}).then(
			() => assert.fail('The Action should fail.'),
			(error: { stdout: string; code: number }) => error,
		);

		assert.equal(error.code, 1);
		assert.match(error.stdout, /::error::Could not find `@lunariajs\/core` in /);
	});

	it('should fail with what GitHub answered when a request fails', async () => {
		const error = await runAction({
			files: guia,
			token: 'expired',
		}).then(
			() => assert.fail('The Action should fail.'),
			(error: { stdout: string; code: number }) => error,
		);

		assert.equal(error.code, 1);
		// Any of the parallel requests can fail first.
		assert.match(
			error.stdout,
			/::error::GitHub answered GET \/repos\/lunariajs\/example\S* with 401: Bad credentials/,
		);
	});

	it("should tell a project of Yarn's Plug'n'Play how to install Lunaria for it", async () => {
		writeFileSync(join(repository.project, '.pnp.cjs'), '');
		try {
			const error = await runAction({ files: guia }).then(
				() => assert.fail('The Action should fail.'),
				(error: { stdout: string }) => error,
			);

			assert.match(error.stdout, /::error::.*Plug'n'Play.*nodeLinker: node-modules/);
		} finally {
			rmSync(join(repository.project, '.pnp.cjs'));
		}
	});

	it('should leave a project alone when it tracks the files of an external repository', async () => {
		const config = join(repository.project, 'lunaria.config.mjs');
		writeFileSync(
			config,
			`export default ${JSON.stringify({ ...repository.config, external: true, cloneDir: '../clone' })};\n`,
		);
		execFileSync('git', [
			'clone',
			'--quiet',
			repository.root,
			join(repository.root, 'clone', 'lunariajs-example'),
		]);
		try {
			const { requests, stdout } = await runAction({
				files: guia,
			});

			assert.match(
				stdout,
				/::notice::Skipped, the Lunaria configuration tracks the files of an external repository/,
			);
			assert.ok(!requests.some(({ method }) => method !== 'GET'));
		} finally {
			writeFileSync(config, `export default ${JSON.stringify(repository.config)};\n`);
		}
	});
});
