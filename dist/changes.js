/** Returns the tracked files that changed between two commits. */
export async function findChanges(lunaria, from, to) {
    const diff = await lunaria.git.run(['diff', '--name-status', '-z', '-M', '--relative', from, to]);
    const fields = diff.split('\0').values();
    const changes = [];
    for (const status of fields) {
        const path = fields.next().value ?? '';
        if (status.startsWith('R')) {
            const newPath = fields.next().value ?? '';
            const removed = toChange(lunaria, path, 'removed');
            const added = toChange(lunaria, newPath, removed ? 'renamed' : 'added');
            changes.push(added && { ...added, previousPath: path }, removed);
        }
        else if (status === 'A') {
            changes.push(toChange(lunaria, path, 'added'));
        }
        else if (status === 'D') {
            changes.push(toChange(lunaria, path, 'removed'));
        }
        else if (status) {
            changes.push(toChange(lunaria, path, 'changed'));
        }
    }
    return changes.filter((change) => change !== undefined);
}
function toChange(lunaria, path, status) {
    const entry = lunaria.findFilesEntry(path);
    if (!entry)
        return undefined;
    const { sourceLocale, locales } = lunaria.config;
    const { isSourcePath, toPath } = lunaria.getPathResolver(entry.pattern);
    const sourcePath = isSourcePath(path) ? path : toPath(path, sourceLocale.lang);
    const localePaths = locales.map(({ lang }) => toPath(sourcePath, lang));
    const isDictionary = entry.type === 'dictionary';
    return {
        path,
        status,
        sourcePath,
        localePaths,
        locale: locales.find(({ lang }) => toPath(path, lang) === path) ?? sourceLocale,
        isDictionary,
        isModule: isDictionary && [sourcePath, ...localePaths].some((path) => /\.[cm]?[jt]s$/.test(path)),
    };
}
