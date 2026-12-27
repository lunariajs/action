import { findChanges } from './changes.js';
import { code, count, link } from './markdown.js';
import { createMergeCommit } from './merge.js';
import { readStatuses } from './statuses.js';
// Shown in this order.
const icons = {
    '⚠️': "The file can't be read. Fix its syntax or structure before merging.",
    '🔀': 'The file has merge conflicts. Resolve them before merging.',
    '🔗': 'Other locales use the file through `merge`, and Lunaria fails without it. Remove it from your configuration before merging.',
    '🔄️': 'The source changed after this pull request was opened. Check that the file includes those changes before merging.',
    '🔑': 'The file still has missing or outdated keys.',
    '🔒': "For safety, this Action can't analyze JavaScript or TypeScript dictionaries to determine if localizations are up to date. Check them before merging.",
};
export async function createOverview(lunaria, pullRequest) {
    const core = lunaria;
    const { config, git } = core;
    const { number, title, head, base } = pullRequest;
    const body = pullRequest.body ?? '';
    const merge = await createMergeCommit(git, pullRequest, `${title}\n\n${body}`);
    const changes = await findChanges(lunaria, merge.parent, merge.commit);
    const commit = {
        author: { name: '', email: '' },
        message: title,
        body,
        date: new Date(),
        hash: merge.commit,
    };
    const options = {
        before: core.at(merge.parent),
        after: core.at(merge.commit),
        commit,
        conflicts: merge.conflicts,
        openedAt: new Date(pullRequest.created_at),
    };
    const groups = Map.groupBy(changes, ({ sourcePath }) => sourcePath);
    const results = await Promise.all(Array.from(groups, ([sourcePath, group]) => readStatuses(options, sourcePath, group)));
    const statuses = results
        .flat()
        .sort((a, b) => changes.indexOf(a.change) - changes.indexOf(b.change));
    if (statuses.length === 0)
        return undefined;
    const prefix = (await git.run(['rev-parse', '--show-prefix'])).trim();
    const basesToHide = config.dashboard ? config.dashboard.basesToHide : [];
    const rows = statuses.map(({ change, text, icon }) => {
        const { path, status, sourcePath, locale } = change;
        const encodedPath = `${prefix}${path}`.split('/').map(encodeURIComponent).join('/');
        const url = `${base.repo.html_url}/blob/${head.sha}/${encodedPath}`;
        const name = code(basesToHide.reduce((name, base) => name.replace(base, ''), path));
        const cells = [status === 'removed' ? name : link(name, url)];
        if (icon)
            cells.push(icon);
        return [cells.join(' '), path === sourcePath ? `${locale.label} (source)` : locale.label, text];
    });
    return {
        summary: describeMerge(statuses),
        note: statuses.some(({ effect }) => effect === 'ignored')
            ? describeIgnoredChanges(title, config.tracking.ignoredKeywords)
            : undefined,
        warnings: statuses.filter(({ icon }) => icon).length,
        icons: Object.entries(icons).filter(([icon]) => statuses.some((status) => status.icon === icon)),
        rows,
        footer: `This overview covers the changes up to commit ${link(code(head.sha.slice(0, 7)), `${base.repo.html_url}/pull/${number}/commits/${head.sha}`)}.`,
    };
}
function describeMerge(statuses) {
    const countFiles = (effect) => statuses.filter((status) => status.effect === effect).length;
    // A localization can be in two rows, its source's and its own.
    const localizations = new Map(statuses.flatMap(({ localizations = [] }) => localizations.map(({ path, status }) => [path, status])));
    const outdated = [...localizations.values()].filter((status) => status === 'outdated').length;
    const upToDate = localizations.size - outdated;
    const effects = [
        describeEffects('localization', [
            ['brings', upToDate, 'up to date'],
            ['leaves', outdated, 'outdated'],
            ['changes', countFiles('unknown')],
            ['removes', countFiles('removed')],
        ]),
        describeEffects('source file', [
            ['adds', countFiles('added')],
            ['changes', countFiles('changed')],
            ['stops tracking', countFiles('untracked')],
        ]),
    ].filter(Boolean);
    const sentences = effects.map((effect, index) => `${index === 0 ? 'Merging' : 'It also'} ${effect}.`);
    if (countFiles('broken') > 0) {
        sentences.push(`After merging, ${count(countFiles('broken'), 'file')} can't be read.`);
    }
    const conflicted = countFiles('conflicted');
    if (conflicted > 0) {
        sentences.push(`${count(conflicted, 'file')} ${conflicted === 1 ? 'has' : 'have'} merge conflicts.`);
    }
    return sentences.join(' ') || "Merging doesn't affect your localizations.";
}
function describeEffects(name, effects) {
    const texts = effects
        .filter(([, amount]) => amount > 0)
        .map(([verb, amount, result], index) => [verb, index === 0 ? count(amount, name) : amount, result].filter(Boolean).join(' '));
    return new Intl.ListFormat('en').format(texts);
}
function describeIgnoredChanges(title, ignoredKeywords) {
    const keyword = ['lunaria-ignore', ...ignoredKeywords].find((keyword) => title.toLowerCase().includes(keyword.toLowerCase()));
    if (keyword) {
        return `This pull request's title has ${code(keyword)}, an ${link('ignored keyword', 'https://lunaria.dev/reference/configuration/#trackingignoredkeywords')}. It only applies when squash merging with that text as the commit message.`;
    }
    return `This pull request's description has a ${link('tracker directive', 'https://lunaria.dev/guides/tracking/#triggering-changes-per-file')}. It only applies when squash merging with that text as the commit description.`;
}
