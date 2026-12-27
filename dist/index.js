import { appendFileSync } from 'node:fs';
import { renderComment, syncComment } from './comment.js';
import { WorkingDirectoryNotFound } from './errors.js';
import { createGitHub, getContext, getInput, notice, setFailed } from './github.js';
import { importLunaria } from './lunaria.js';
import { createOverview } from './overview.js';
async function getPullRequestNumber(github) {
    const { eventName, payload, repo: { owner, repo }, } = getContext();
    if (eventName === 'workflow_run') {
        const run = payload.workflow_run;
        if (run?.event !== 'pull_request') {
            notice('Skipped, the workflow run was not triggered by a pull request.');
            return;
        }
        if (run.conclusion !== 'success') {
            notice(`Skipped, the triggering workflow run didn't succeed (${run.conclusion}).`);
            return;
        }
        if (!run.head_repository || !run.head_branch) {
            notice('Skipped, could not find the head branch of the workflow run.');
            return;
        }
        // `workflow_run.pull_requests` is empty for pull requests from forks.
        const pullRequests = await github.list(`/repos/${owner}/${repo}/pulls?state=open&head=${encodeURIComponent(`${run.head_repository.owner.login}:${run.head_branch}`)}`);
        const pullRequest = pullRequests.find((pr) => pr.head.sha === run.head_sha);
        if (!pullRequest) {
            notice(`Skipped, could not find an open pull request for commit ${run.head_sha}.`);
            return;
        }
        return pullRequest.number;
    }
    if (!payload.pull_request) {
        notice('Skipped, could not find the pull request context.');
        return;
    }
    // Edits can add ignored keywords or tracker directives.
    if (!['opened', 'synchronize', 'reopened', 'edited'].includes(payload.action ?? '')) {
        notice('Skipped, the Lunaria Action only runs when a pull request is opened, reopened, edited or updated.');
        return;
    }
    return payload.pull_request.number;
}
async function main() {
    const github = createGitHub(getInput('token'));
    const number = await getPullRequestNumber(github);
    if (number === undefined)
        return;
    const workingDirectory = getInput('working-directory');
    if (workingDirectory) {
        try {
            process.chdir(workingDirectory);
        }
        catch {
            throw new Error(WorkingDirectoryNotFound(workingDirectory));
        }
    }
    const { createLunaria } = await importLunaria();
    const { owner, repo } = getContext().repo;
    const [lunaria, pullRequest] = await Promise.all([
        createLunaria(),
        github.request('GET', `/repos/${owner}/${repo}/pulls/${number}`),
    ]);
    // A merged pull request has no changes left, which would delete its comment.
    if (pullRequest.state !== 'open') {
        notice("Skipped, the pull request isn't open.");
        return;
    }
    if (lunaria.config.external) {
        notice('Skipped, the Lunaria configuration tracks the files of an external repository, which no pull request of this one changes.');
        return;
    }
    const overview = await createOverview(lunaria, pullRequest);
    if (!overview)
        notice("Skipped, this pull request doesn't include any tracked files.");
    const runUrl = `${process.env.GITHUB_SERVER_URL}/${owner}/${repo}/actions/runs/${process.env.GITHUB_RUN_ID}`;
    const body = overview && renderComment(overview, runUrl);
    if (body?.summary && process.env.GITHUB_STEP_SUMMARY) {
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, body.summary);
    }
    await syncComment(github, { owner, repo, number }, body?.comment);
}
main().catch((error) => {
    setFailed(error instanceof Error ? error.message : String(error));
});
