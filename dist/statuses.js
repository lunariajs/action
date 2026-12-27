import { count } from './markdown.js';
export async function readStatuses(options, sourcePath, changes) {
    const { before, after, conflicts } = options;
    // Code from a pull request should never run.
    if (changes.some(({ isModule }) => isModule)) {
        const isRemoved = changes.some(({ path, status }) => path === sourcePath && status === 'removed');
        if (isRemoved)
            return changes.map((change) => ({ change, ...getUntrackedStatus(change) }));
        return Promise.all(changes.map(async (change) => ({ change, ...(await readModuleStatus(options, change)) })));
    }
    // Conflict markers make a dictionary unreadable.
    if (changes.some(({ path, isDictionary }) => isDictionary && conflicts.includes(path))) {
        return changes.map((change) => ({
            change,
            ...getInvalidStatus(change, false),
            ...(conflicts.includes(change.path) && { effect: 'conflicted', icon: '🔀' }),
        }));
    }
    try {
        const source = await after.getFileStatus(sourcePath);
        const previousPath = changes.find(({ path }) => path === sourcePath)?.previousPath;
        const isAlwaysTracked = !after.config.tracking.localizableProperty;
        const wasTracked = (source && isAlwaysTracked) ||
            // An invalid dictionary is tracked too.
            (await before.getFileStatus(previousPath ?? sourcePath).then(Boolean, () => true));
        if (source) {
            return await Promise.all(changes.map(async (change) => ({
                change,
                ...(await readFileStatus(options, change, source, wasTracked)),
            })));
        }
        return wasTracked ? changes.map((change) => ({ change, ...getUntrackedStatus(change) })) : [];
    }
    catch (error) {
        const invalid = changes.find(({ path }) => String(error).includes(path));
        if (!invalid)
            throw error;
        return changes.map((change) => ({ change, ...getInvalidStatus(change, change === invalid) }));
    }
}
function getInvalidStatus({ status }, isInvalid) {
    // Lunaria fails if another locale merges a removed file.
    if (status === 'removed') {
        return { text: '🌑 Missing', effect: 'removed', icon: isInvalid ? '🔗' : undefined };
    }
    const suffix = status === 'added' ? ' (new)' : '';
    if (isInvalid)
        return { text: `❌ Invalid${suffix}`, effect: 'broken', icon: '⚠️' };
    return { text: `❓ Unknown${suffix}` };
}
function getUntrackedStatus({ path, sourcePath }) {
    return { text: '➖ No longer tracked', effect: path === sourcePath ? 'untracked' : undefined };
}
/** Only checks which files exist, without running them. */
async function readModuleStatus({ after, commit }, { path, status, sourcePath, localePaths }) {
    if (status === 'removed')
        return { text: '🌑 Missing', effect: 'removed' };
    if (status === 'changed' && !after.git.isTrackedCommit(path, commit)) {
        return { text: '➖ No change (ignored)', effect: 'ignored' };
    }
    if (path !== sourcePath) {
        const text = status === 'added' ? '❓ Unknown (new)' : '❓ Unknown';
        return { text, effect: 'unknown', icon: '🔒' };
    }
    const files = await after.git.run([
        'ls-tree',
        '-z',
        '--name-only',
        commit.hash,
        '--',
        ...localePaths,
    ]);
    const existing = files.split('\0').length - 1;
    const missing = localePaths.length - existing;
    const isNew = status === 'added';
    if (missing > 0 && (isNew || status === 'renamed')) {
        const text = `🌑 Missing in ${count(missing, 'locale')}`;
        return isNew ? { text: `${text} (new)`, effect: 'added' } : { text };
    }
    if (existing === 0)
        return { text: '➖ No change' };
    const text = `❓ Unknown in ${count(existing, 'locale')}`;
    return {
        text: isNew ? `${text} (new)` : text,
        effect: isNew ? 'added' : 'changed',
        icon: '🔒',
    };
}
async function readFileStatus({ before, after, commit, openedAt }, { path, status, sourcePath, isDictionary }, source, wasTracked) {
    if (status === 'removed')
        return { text: '🌑 Missing', effect: 'removed' };
    // Ignored commits can still add files, or keys to a dictionary.
    if (status === 'changed' && !after.git.isTrackedCommit(path, commit)) {
        const earlier = isDictionary
            ? await before.getFileStatus(sourcePath).catch(() => undefined)
            : source;
        if (serializeLocalizations(earlier, path) === serializeLocalizations(source, path)) {
            return { text: '➖ No change (ignored)', effect: 'ignored' };
        }
    }
    if (path === sourcePath) {
        if (status === 'added' || !wasTracked) {
            return { text: `${describeLocales(source)} (new)`, effect: 'added' };
        }
        if (status === 'renamed')
            return { text: describeLocales(source) };
        const localizations = source.localizations.filter(({ status }) => status === 'outdated');
        if (localizations.length === 0)
            return { text: '➖ No change' };
        return { text: `🌗 Outdated in ${count(localizations.length, 'locale')}`, localizations };
    }
    const isNew = status === 'added';
    const localizations = source.localizations.filter((localization) => localization.path === path);
    if (localizations.some(({ status }) => status === 'outdated')) {
        return {
            text: isNew ? '🌗 Outdated (new)' : '🌗 Outdated',
            localizations,
            icon: isDictionary ? '🔑' : undefined,
        };
    }
    const commits = await after.git.getFileCommits(sourcePath);
    const hasChanged = commits.some((other) => other.hash !== commit.hash &&
        other.date > openedAt &&
        after.git.isTrackedCommit(sourcePath, other));
    return {
        text: isNew ? '🌕 Up to date (new)' : '🌕 Up to date',
        localizations,
        icon: hasChanged ? '🔄️' : undefined,
    };
}
function serializeLocalizations(entry, path) {
    const localizations = entry?.localizations.filter((localization) => path === entry.source.path || path === localization.path);
    return JSON.stringify(localizations?.map((localization) => 'missingKeys' in localization
        ? [localization.missingKeys, localization.outdatedKeys]
        : localization.status));
}
function describeLocales({ localizations }) {
    const missing = localizations.filter(({ status }) => status === 'missing');
    if (missing.length > 0)
        return `🌑 Missing in ${count(missing.length, 'locale')}`;
    const outdated = localizations.filter(({ status }) => status === 'outdated');
    if (outdated.length > 0)
        return `🌗 Outdated in ${count(outdated.length, 'locale')}`;
    return `🌕 Up to date in ${count(localizations.length, 'locale')}`;
}
