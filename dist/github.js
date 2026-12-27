import { readFileSync } from 'node:fs';
import http from 'node:http';
import { GitHubRequestFailed } from './errors.js';
export function getInput(name) {
    return (process.env[`INPUT_${name.replaceAll(' ', '_').toUpperCase()}`] ?? '').trim();
}
export function getContext() {
    const [owner = '', repo = ''] = (process.env.GITHUB_REPOSITORY ?? '').split('/');
    const eventPath = process.env.GITHUB_EVENT_PATH;
    return {
        eventName: process.env.GITHUB_EVENT_NAME ?? '',
        payload: (eventPath ? JSON.parse(readFileSync(eventPath, 'utf8')) : {}),
        repo: { owner, repo },
    };
}
export function notice(message) {
    writeWorkflowCommand('notice', message);
}
export function setFailed(message) {
    writeWorkflowCommand('error', message);
    process.exitCode = 1;
}
export function createGitHub(token) {
    // `fetch` ignores the runner's proxy by default. This was only added in Node.js 24.14.
    if ('setGlobalProxyFromEnv' in http)
        http.setGlobalProxyFromEnv();
    const api = process.env.GITHUB_API_URL ?? 'https://api.github.com';
    async function sendRequest(method, url, body) {
        const response = await fetch(url, {
            method,
            headers: {
                accept: 'application/vnd.github+json',
                authorization: `Bearer ${token}`,
                'user-agent': 'lunariajs-action',
                'x-github-api-version': '2022-11-28',
                ...(body !== undefined && { 'content-type': 'application/json' }),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        if (!response.ok) {
            const { message } = (await response.json().catch(() => ({})));
            throw new Error(GitHubRequestFailed(method, new URL(url).pathname, response.status, message ?? response.statusText));
        }
        return response;
    }
    async function fetchAllPages(url) {
        const response = await sendRequest('GET', url);
        const items = (await response.json());
        const [, next] = response.headers.get('link')?.match(/<([^>]+)>;\s*rel="next"/) ?? [];
        return next ? [...items, ...(await fetchAllPages(next))] : items;
    }
    return {
        async request(method, path, body) {
            const response = await sendRequest(method, `${api}${path}`, body);
            return (response.status === 204 ? undefined : await response.json());
        },
        list(path) {
            return fetchAllPages(`${api}${path}${path.includes('?') ? '&' : '?'}per_page=100`);
        },
    };
}
function writeWorkflowCommand(name, message) {
    // These characters would end the command early.
    const escaped = message.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
    process.stdout.write(`::${name}::${escaped}\n`);
}
