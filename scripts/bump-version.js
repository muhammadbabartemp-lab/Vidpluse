"use strict";

const fs = require("fs");
const path = require("path");

const SEMVER_RE = /^\d+\.\d+\.\d+$/;

function versionRegex() {
    return /("version"\s*:\s*")([^"]*)(")/g;
}

function parseArgs(argv) {
    const options = {
        root: path.join(__dirname, ".."),
        dryRun: false,
        set: null,
    };
    for (const arg of argv) {
        if (arg === "--dry-run") {
            options.dryRun = true;
        } else if (arg.startsWith("--root=")) {
            options.root = arg.slice("--root=".length);
        } else if (arg.startsWith("--set=")) {
            options.set = arg.slice("--set=".length);
        } else {
            throw new Error("Unknown argument: " + arg);
        }
    }
    if (!options.root) {
        throw new Error("--root requires a directory");
    }
    if (options.set !== null && !SEMVER_RE.test(options.set)) {
        throw new Error("Invalid version: " + options.set);
    }
    return options;
}

function bumpPatch(version) {
    const parts = version.split(".");
    parts[2] = String(Number(parts[2]) + 1);
    return parts.join(".");
}

// Replace the first "version" field in `text` only if its value is `oldVersion`.
function replaceFirstVersionValue(text, oldVersion, newVersion) {
    const match = versionRegex().exec(text);
    if (!match || match[2] !== oldVersion) {
        throw new Error("Expected version field not found");
    }
    const valueStart = match.index + match[1].length;
    return text.slice(0, valueStart) + newVersion + text.slice(valueStart + oldVersion.length);
}

// Update only the top-level version and packages[""].version in a lockfile.
function updateLockfileVersion(lockText, oldVersion, newVersion) {
    // The top-level "version" is the first one, located before the "packages" block.
    const packagesMatch = /"packages"\s*:\s*\{/.exec(lockText);
    if (!packagesMatch) {
        throw new Error("No packages block found in package-lock.json");
    }
    const head = replaceFirstVersionValue(lockText.slice(0, packagesMatch.index), oldVersion, newVersion);
    const packagesText = lockText.slice(packagesMatch.index);

    // packages[""].version is the first version inside the "" entry (anchored at
    // the start of the packages block), before the next 4-space-indented entry.
    const rootEntryMatch = /^\s*"packages"\s*:\s*\{\s*""\s*:\s*\{/.exec(packagesText);
    if (!rootEntryMatch) {
        throw new Error("No root package entry found in package-lock.json");
    }
    const rootBodyStart = rootEntryMatch[0].length;
    const rootBody = packagesText.slice(rootBodyStart);
    const nextEntryMatch = /\r?\n {4}"[^"]+"\s*:\s*\{/.exec(rootBody);
    const scopeEnd = nextEntryMatch ? nextEntryMatch.index : rootBody.length;
    const updatedBody = replaceFirstVersionValue(rootBody.slice(0, scopeEnd), oldVersion, newVersion)
        + rootBody.slice(scopeEnd);

    return head + packagesText.slice(0, rootBodyStart) + updatedBody;
}

function main() {
    const options = parseArgs(process.argv.slice(2));
    const pkgPath = path.join(options.root, "package.json");
    const lockPath = path.join(options.root, "package-lock.json");

    const pkgText = fs.readFileSync(pkgPath, "utf8");
    const match = versionRegex().exec(pkgText);
    if (!match) {
        throw new Error("No version field found in package.json");
    }
    const oldVersion = match[2];
    if (!SEMVER_RE.test(oldVersion)) {
        throw new Error("Invalid current version: " + oldVersion);
    }
    const newVersion = options.set === null ? bumpPatch(oldVersion) : options.set;

    const valueStart = match.index + match[1].length;
    const newPkgText = pkgText.slice(0, valueStart)
        + newVersion
        + pkgText.slice(valueStart + oldVersion.length);
    const lockText = fs.readFileSync(lockPath, "utf8");
    const newLockText = updateLockfileVersion(lockText, oldVersion, newVersion);

    if (!options.dryRun) {
        fs.writeFileSync(pkgPath, newPkgText, "utf8");
        fs.writeFileSync(lockPath, newLockText, "utf8");
    }
    process.stdout.write(newVersion + "\n");
}

try {
    main();
} catch (error) {
    process.stderr.write("Error: " + error.message + "\n");
    process.exitCode = 1;
}
