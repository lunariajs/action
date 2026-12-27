export const WorkingDirectoryNotFound = (path: string) =>
	`Failed to change working directory to ${path}. Is the path correct?`;

export const CoreNotFound = (path: string) =>
	`Could not find \`@lunariajs/core\` in ${path}. Install your project's dependencies in a step before the Action, and set \`working-directory\` to the folder of the package that depends on it.`;

export const UnsupportedCoreVersion =
	'This version of the Lunaria Action needs `@lunariajs/core` v1 or later. Update it, or use an earlier version of the Action.';

export const UnsupportedPlugAndPlay =
	"The Lunaria Action can't load packages installed with Yarn's Plug'n'Play. Set `nodeLinker: node-modules` in your `.yarnrc.yml`.";

export const GitHubRequestFailed = (
	method: string,
	path: string,
	status: number,
	message: string,
) => `GitHub answered ${method} ${path} with ${status}: ${message}`;
