/**
 * onnxruntime-node ships prebuilt native libraries for every platform it
 * supports — roughly 250 MB of macOS/Windows/ARM binaries this app never loads.
 * Hosts with a disk quota (the Hostinger Node runner in particular) fail to
 * install the backend because of it, so drop every platform directory except
 * the one we are installing on.
 *
 * The layout is bin/<napi-abi>/<platform>/<arch>/, and the ABI directory name
 * changes between onnxruntime releases (napi-v6 today, napi/v3 previously), so
 * discover it rather than hardcoding the path — an earlier version of this
 * prune hardcoded bin/napi/v3 and silently did nothing once the layout moved.
 *
 * Note this prunes for the platform that runs `npm install`. Deploys must
 * install on the target host (or in CI for it); copying a locally installed
 * node_modules to a different OS will not work.
 */
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

const binRoot = join('node_modules', 'onnxruntime-node', 'bin');

if (!existsSync(binRoot)) {
    process.exit(0);
}

const isDirectory = (path) => {
    try {
        return statSync(path).isDirectory();
    } catch {
        return false;
    }
};

let removed = 0;

for (const abiDir of readdirSync(binRoot)) {
    const abiPath = join(binRoot, abiDir);
    if (!isDirectory(abiPath)) continue;

    for (const platform of readdirSync(abiPath)) {
        if (platform === process.platform) continue;

        const platformPath = join(abiPath, platform);
        if (!isDirectory(platformPath)) continue;

        rmSync(platformPath, { recursive: true, force: true });
        removed += 1;
        console.log(`[prune-onnx] removed ${platformPath}`);
    }
}

console.log(
    removed > 0
        ? `[prune-onnx] pruned ${removed} foreign platform directories (kept ${process.platform})`
        : `[prune-onnx] nothing to prune for ${process.platform}`
);
