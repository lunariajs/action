export default {
	repository: { name: 'lunariajs/action', rootDir: 'tests/fixture' },
	sourceLocale: { label: 'English', lang: 'en' },
	locales: [{ label: 'Español', lang: 'es' }],
	files: [
		{
			include: ['content/en/**/*.md'],
			pattern: 'content/@lang/@path',
			type: 'universal',
		},
	],
};
