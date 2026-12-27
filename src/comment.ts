import { count, link, table } from './markdown.ts';
import type { Comment, GitHub, Overview } from './types.ts';

// Other Actions comment as the same bot.
const pragma = '<!-- lunaria-action-comment -->';

/** GitHub's limit for a comment. */
export const maxLength = 65_536;

const images = 'https://raw.githubusercontent.com/lunariajs/action/main/assets';
const logo = `<a href="https://lunaria.dev"><picture><source media="(prefers-color-scheme: dark)" srcset="${images}/logo-dark.png"><img src="${images}/logo-light.png" alt="Lunaria" height="28"></picture></a>`;

/** Renders the comment, with a summary of all files if they don't fit in it. */
export function renderComment(overview: Overview, runUrl: string) {
	const { rows } = overview;
	const full = renderOverview(overview, rows);
	if (full.length <= maxLength) return { comment: full, summary: undefined };

	const more = (shown: number) =>
		`**And ${count(rows.length - shown, 'more file')}.** See all ${rows.length} in the ${link('summary of this workflow run', runUrl)}.`;
	const shownCount = rows.findIndex(
		(_, index) =>
			renderOverview(overview, rows.slice(0, index + 1), more(index)).length > maxLength,
	);

	return {
		comment: renderOverview(overview, rows.slice(0, shownCount), more(shownCount)),
		summary: full,
	};
}

/** Creates or updates the comment, or deletes it if there is no body. */
export async function syncComment(
	github: GitHub,
	{ owner, repo, number }: { owner: string; repo: string; number: number },
	body: string | undefined,
) {
	const comments = await github.list<Comment>(`/repos/${owner}/${repo}/issues/${number}/comments`);
	const existing = await findOwnComment(github, comments);
	const path = `/repos/${owner}/${repo}/issues/comments/${existing?.id}`;

	if (!body) {
		if (existing) await github.request('DELETE', path);
	} else if (!existing) {
		await github.request('POST', `/repos/${owner}/${repo}/issues/${number}/comments`, { body });
	} else if (existing.body?.trim() !== body.trim()) {
		await github.request('PATCH', path, { body });
	}
}

function renderOverview(
	{ summary, note, warnings, icons, footer }: Overview,
	rows: string[][],
	more?: string,
) {
	return [
		pragma,
		logo,
		`**${summary}**`,
		note && `> [!NOTE]\n> ${note}`,
		table([['File', 'Locale', 'After merging'], ...rows]),
		more,
		warnings > 0 &&
			`<details>\n<summary>See why ${count(warnings, 'file')} ${warnings === 1 ? 'has a warning' : 'have warnings'}</summary>\n\n${table([['Icon', 'Meaning'], ...icons])}\n\n</details>`,
		`<sub>${footer}</sub>`,
	]
		.filter(Boolean)
		.join('\n\n');
}

/** Anyone can write the pragma, so the author is checked too. */
async function findOwnComment(github: GitHub, comments: Comment[]) {
	const marked = comments.filter(({ body }) => body?.trimStart().startsWith(pragma));
	const byBot = marked.find(({ user }) => user?.type === 'Bot');
	if (byBot || marked.length === 0) return byBot;

	// This fails for the token of a workflow, which has no user.
	const owner = await github.request<{ login: string }>('GET', '/user').catch(() => undefined);

	return owner && marked.find(({ user }) => user?.login === owner.login);
}
