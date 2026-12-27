import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { maxLength, renderComment } from '../../src/comment.ts';

describe('Comment', () => {
	const overview = {
		summary: 'Merging brings 1 localization up to date.',
		icons: [
			['🔄️', 'One.'],
			['🔑', 'Two.'],
		],
		warnings: 3,
		note: 'Four.',
		rows: [['a', 'Español', '🌕 Up to date']],
		footer: 'Three.',
	};
	const runUrl = 'https://github.com/lunariajs/example/actions/runs/1';

	it('should explain the icons of the table below it, in a section to open', () => {
		const { comment, summary } = renderComment(overview, runUrl);

		assert.equal(summary, undefined);
		assert.match(comment, /\*\*Merging brings 1 localization up to date\.\*\*/);
		assert.match(comment, /\| File \| Locale \| After merging \|/);
		assert.match(
			comment,
			/up to date \|\n\n<details>\n<summary>See why 3 files have warnings<\/summary>\n\n\| Icon \| Meaning \|\n\| --- \| --- \|\n\| 🔄️ \| One\. \|\n\| 🔑 \| Two\. \|\n\n<\/details>/i,
		);
		assert.match(comment, /<sub>Three\.<\/sub>/);
		assert.match(comment, /\n\n> \[!NOTE\]\n> Four\.\n\n\| File/);

		const one = renderComment({ ...overview, warnings: 1 }, runUrl).comment;
		assert.match(one, /<summary>See why 1 file has a warning<\/summary>/);

		const plain = renderComment(
			{ ...overview, warnings: 0, icons: [], note: undefined },
			runUrl,
		).comment;
		assert.doesNotMatch(plain, /<details>|\[!NOTE\]/);
	});

	it('should leave the rows that do not fit to the summary of the workflow run', () => {
		const rows = Array.from({ length: 2000 }, (_, index) => [
			`${index}-${'a'.repeat(80)}`,
			'Español',
			'🌕 Up to date',
		]);
		const { comment, summary } = renderComment({ ...overview, rows }, runUrl);
		const shown = comment.split('\n').filter((line) => line.includes('aaa')).length;

		assert.ok(comment.length <= maxLength);
		assert.ok(comment.length > maxLength - 200);
		assert.ok(comment.includes(`**And ${2000 - shown} more files.**`));
		assert.ok(comment.includes(`[summary of this workflow run](<${runUrl}>)`));
		assert.match(comment, /<sub>Three\.<\/sub>/);
		assert.equal(summary?.split('\n').filter((line) => line.includes('aaa')).length, 2000);

		const long = ['a'.repeat(40_000), 'Español', '🌕 Up to date'];
		const two = renderComment({ ...overview, rows: [long, long] }, runUrl).comment;
		assert.ok(two.includes('**And 1 more file.** See all 2 in the'));
	});
});
