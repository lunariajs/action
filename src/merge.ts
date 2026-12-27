import { execFileSync } from 'node:child_process';
import type { Lunaria } from '@lunariajs/core';
import type { PullRequest } from './types.ts';

/** Merges the pull request in a commit outside of any branch, without checking it out. */
export async function createMergeCommit(
	git: Lunaria['git'],
	{ number, head, base }: PullRequest,
	message: string,
) {
	// This also exists for forks.
	await git.run(['fetch', '--quiet', '--no-tags', 'origin', `refs/pull/${number}/head`]);

	const parent = `origin/${base.ref}`;
	const output = await git
		.run(['merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', parent, head.sha])
		.catch((error: { code?: number; stdout?: string }) => {
			// With conflicts, Git fails but still merges the files.
			if (error.code === 1 && error.stdout) return error.stdout;
			throw error;
		});
	const [tree = '', ...conflicts] = output.split('\0').filter(Boolean);

	const identity = ['-c', 'user.name=lunaria', '-c', 'user.email=lunaria@localhost'];
	// A long description doesn't fit in an argument.
	const commit = execFileSync('git', [...identity, 'commit-tree', tree, '-p', parent, '-F', '-'], {
		cwd: git.cwd,
		encoding: 'utf8',
		input: message,
	});

	return { parent, commit: commit.trim(), conflicts };
}
