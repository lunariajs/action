/** Writes a text as code that can't end early, even in a table. */
export function code(name: string) {
	// Git allows line breaks in file names.
	const text = name.replaceAll(/\r?\n/g, ' ');

	// A table reads `\\|` as a backslash and the end of the cell.
	if (text.includes('\\|')) {
		const escaped = text.replaceAll(
			/[^\w /-]|_/gu,
			(character) => `&#${character.codePointAt(0)};`,
		);

		return `<code>${escaped}</code>`;
	}

	const backticks = text.match(/`+/g) ?? [];
	const longest = Math.max(0, ...backticks.map(({ length }) => length));
	const fence = '`'.repeat(longest + 1);
	const padding = text.startsWith('`') || text.endsWith('`') ? ' ' : '';

	return `${fence}${padding}${text.replaceAll('|', '\\|')}${padding}${fence}`;
}

export function link(text: string, url: string) {
	// Without angle brackets, a `)` would end the link.
	return `[${text}](<${url}>)`;
}

export function table([header = [], ...rows]: string[][]) {
	return [header, header.map(() => '---'), ...rows]
		.map((row) => `| ${row.join(' | ')} |`)
		.join('\n');
}

export function count(amount: number, name: string) {
	return `${amount} ${name}${amount === 1 ? '' : 's'}`;
}
