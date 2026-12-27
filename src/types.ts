import type { Commit, Locale, Lunaria } from '@lunariajs/core';
import type { createGitHub } from './github.ts';

export type GitHub = ReturnType<typeof createGitHub>;

export interface PullRequest {
	number: number;
	state: string;
	title: string;
	body: string | null;
	created_at: string;
	head: { sha: string };
	base: { ref: string; repo: { html_url: string } };
}

export interface Comment {
	id: number;
	body?: string;
	user: { login: string; type: string } | null;
}

export interface WorkflowRun {
	event: string;
	conclusion: string | null;
	head_sha: string;
	head_branch: string | null;
	head_repository: { owner: { login: string } } | null;
}

// Core leaves this method out of its types.
export interface InternalLunaria extends Lunaria {
	at: (commit: string) => Lunaria;
}

export interface Change {
	path: string;
	previousPath?: string;
	status: 'added' | 'removed' | 'renamed' | 'changed';
	sourcePath: string;
	localePaths: string[];
	locale: Locale;
	isDictionary: boolean;
	isModule: boolean;
}

export type Icon = '⚠️' | '🔀' | '🔗' | '🔄️' | '🔑' | '🔒';

export interface FileStatus {
	text: string;
	effect?:
		| 'added'
		| 'changed'
		| 'unknown'
		| 'removed'
		| 'untracked'
		| 'broken'
		| 'conflicted'
		| 'ignored';
	localizations?: { path: string; status: string }[];
	icon?: Icon;
}

export interface StatusOptions {
	before: Lunaria;
	after: Lunaria;
	commit: Commit;
	conflicts: string[];
	openedAt: Date;
}

export interface Overview {
	summary: string;
	note: string | undefined;
	warnings: number;
	icons: string[][];
	rows: string[][];
	footer: string;
}
