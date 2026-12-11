#!/usr/bin/env node
// Fails when wording that must not ship, or an unresolved owner fact, reaches the site.
//
// Two kinds of finding:
//   1. banned wording -- leftovers from the template this repo started as (a chess
//      app), secrets that were pasted into the source, and phrases that overstate
//      what the service actually does;
//   2. [OWNER: ...] markers inside dist/ -- a fact the owner has not supplied yet.
//      Only checked when STRICT_CONTENT=1, because it is a release gate, not a lint.
//
// A line that carries a "content-check-ignore" comment is skipped, so a deliberate
// quotation (for example in a test fixture) can stay.
//
// Usage: npm run check:content           (banned wording only)
//        STRICT_CONTENT=1 npm run check:content   (also owner markers in dist/)
//
// Expected to fail until Phases 3 and 4 replace the marketing and legal pages.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOTS = ['src', 'info', 'legal', 'public', 'api'];
const DIST = 'dist';
const OWNER_MARKER = /\[OWNER:/;

// Only extensions we know are text: everything else (images, audio, fonts) is skipped.
const TEXT_EXTENSIONS = new Set([
    '.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx',
    '.json', '.jsonl', '.webmanifest',
    '.html', '.htm', '.css', '.svg',
    '.md', '.txt', '.xml', '.yml', '.yaml',
]);

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'coverage', '.vite']);

// Each entry is [label shown in the report, pattern]. Keep the labels stable: the
// phase reports quote them.
const BANNED = [
    ['chess', /chess/i],
    ['COPPA', /coppa/i],
    ['leaked admin password', /batman123/],
    ['leaked Companies House key', /ca7f120b/],
    ['"save up to 70"', /save up to 70/i],
    ['"instant pdf" / "instant filing"', /instant (pdf|filing)/i],
    ['"official xml"', /official xml/i],
    ['"ECCTA identity verification"', /ECCTA identity verification/i],
    ['"approved by Companies House"', /approved by companies house/i],
];

const IGNORE_MARKER = 'content-check-ignore';

function walk(root, files = []) {
    if (!existsSync(root)) return files;
    for (const entry of readdirSync(root)) {
        const path = join(root, entry);
        const stats = statSync(path);
        if (stats.isDirectory()) {
            if (!SKIP_DIRS.has(entry)) walk(path, files);
        } else if (TEXT_EXTENSIONS.has(extensionOf(entry))) {
            files.push(path);
        }
    }
    return files;
}

function extensionOf(name) {
    const dot = name.lastIndexOf('.');
    return dot === -1 ? '' : name.slice(dot).toLowerCase();
}

function scanFile(path, pattern, label) {
    const hits = [];
    const lines = readFileSync(path, 'utf8').split('\n');
    lines.forEach((line, index) => {
        if (line.includes(IGNORE_MARKER)) return;
        const match = line.match(pattern);
        if (match) {
            hits.push({ path, line: index + 1, label, text: match[0] });
        }
    });
    return hits;
}

function collect() {
    const files = ROOTS.flatMap((root) => walk(root));
    const hits = [];
    for (const file of files) {
        for (const [label, pattern] of BANNED) {
            hits.push(...scanFile(file, pattern, label));
        }
    }

    if (process.env.STRICT_CONTENT === '1') {
        const distFiles = walk(DIST);
        for (const file of distFiles) {
            hits.push(...scanFile(file, OWNER_MARKER, 'unresolved [OWNER: ...] marker'));
        }
    }
    return hits;
}

function report(hits) {
    const scanned = ROOTS.filter((root) => existsSync(root)).join(', ');
    if (hits.length === 0) {
        console.log(`content check: clean (scanned ${scanned})`);
        return 0;
    }

    const byFile = new Map();
    for (const hit of hits) {
        const key = hit.path;
        if (!byFile.has(key)) byFile.set(key, []);
        byFile.get(key).push(hit);
    }

    console.log(
        `content check: ${hits.length} finding(s) in ${byFile.size} file(s) (scanned ${scanned})\n`
    );
    for (const path of [...byFile.keys()].sort()) {
        console.log(relative(process.cwd(), path) || path);
        for (const hit of byFile.get(path).sort((a, b) => a.line - b.line)) {
            console.log(`  ${hit.line}: ${hit.label} -> ${JSON.stringify(hit.text)}`);
        }
        console.log('');
    }
    console.log(`Lines carrying a "${IGNORE_MARKER}" comment were skipped.`);
    return 1;
}

process.exit(report(collect()));
