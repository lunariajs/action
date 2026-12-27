var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CoreNotFound, UnsupportedCoreVersion, UnsupportedPlugAndPlay } from './errors.js';
/** Imports the Lunaria version installed in the project. */
export async function importLunaria() {
    const cwd = process.cwd();
    if (usesPlugAndPlay(cwd))
        throw new Error(UnsupportedPlugAndPlay);
    const lunaria = await import(__rewriteRelativeImportExtension(pathToFileURL(resolveCorePath(cwd)).href));
    if (!('at' in (lunaria.Lunaria?.prototype ?? {})))
        throw new Error(UnsupportedCoreVersion);
    return lunaria;
}
function usesPlugAndPlay(directory) {
    if (existsSync(join(directory, '.pnp.cjs')))
        return true;
    const parent = dirname(directory);
    return parent !== directory && usesPlugAndPlay(parent);
}
function resolveCorePath(directory) {
    // The file doesn't need to exist.
    const require = createRequire(join(directory, 'lunaria-action.js'));
    try {
        return require.resolve('@lunariajs/core');
    }
    catch (error) {
        if (error.code !== 'MODULE_NOT_FOUND')
            throw error;
        throw new Error(CoreNotFound(directory));
    }
}
