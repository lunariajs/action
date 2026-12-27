import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { code, table } from '../../src/markdown.ts';

describe('Markdown', () => {
	it('should write a file name as code that nothing in it can end', () => {
		assert.equal(code('src/@team/guide.md'), '`src/@team/guide.md`');
		assert.equal(code('a|b.md'), '`a\\|b.md`');
		assert.equal(code('a`b.md'), '``a`b.md``');
		assert.equal(code('`a.md'), '`` `a.md ``');
		assert.equal(code('a\nb.md'), '`a b.md`');
		assert.equal(code('a\\|@b_c.md'), '<code>a&#92;&#124;&#64;b&#95;c&#46;md</code>');
	});

	it('should write a table with its header', () => {
		assert.equal(
			table([
				['File', 'Note'],
				['a', 'b'],
			]),
			'| File | Note |\n| --- | --- |\n| a | b |',
		);
	});
});
