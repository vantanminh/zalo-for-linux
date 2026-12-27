'use strict';

const fs = require('fs');
const path = require('path');
const logger = require('../utils/logger');
const { APP_MAIN_DIST } = require('../utils/paths');

// Zalo's non-win32 branch in initSizeConfig falls back to unclamped t.width /
// t.height when the saved dimensions exceed the current workArea (for example
// after enabling 150% display scaling). Clamp to workArea instead. Minimum
// window heights are adapted dynamically at runtime in plugins/window-state
// from the active display's scaleFactor and workArea.height.
const ORIGINAL_INIT_SIZE_FALLBACK =
    'a=e.workArea&&e.workArea.width>=a?a:t.width,s=e.workArea&&e.workArea.height>=s?s:t.height';
const PATCHED_INIT_SIZE_FALLBACK =
    'a=e.workArea?Math.min(e.workArea.width>=a?a:t.width,e.workArea.width):t.width,s=e.workArea?Math.min(e.workArea.height>=s?s:t.height,e.workArea.height):t.height';

function isAlreadyPatched(content) {
    return (
        !content.includes(ORIGINAL_INIT_SIZE_FALLBACK) ||
        content.includes(PATCHED_INIT_SIZE_FALLBACK)
    );
}

function patchInitSizeFallback(content) {
    if (content.includes(PATCHED_INIT_SIZE_FALLBACK)) return content;
    if (!content.includes(ORIGINAL_INIT_SIZE_FALLBACK)) return content;
    return content.replace(ORIGINAL_INIT_SIZE_FALLBACK, PATCHED_INIT_SIZE_FALLBACK);
}

function patchContent(content) {
    if (content.includes(PATCHED_INIT_SIZE_FALLBACK)) {
        return { content, status: 'already' };
    }
    if (!content.includes(ORIGINAL_INIT_SIZE_FALLBACK)) {
        throw new Error('Window min-height patch: initSizeConfig fallback pattern not found');
    }
    const output = patchInitSizeFallback(content);
    return { content: output, status: 'patched' };
}

function patchFile(filePath) {
    if (!fs.existsSync(filePath)) return 'missing';
    const original = fs.readFileSync(filePath, 'utf8');
    const result = patchContent(original);
    if (result.status === 'patched') {
        fs.writeFileSync(filePath, result.content, 'utf8');
        logger.dim(
            `Patched ${path.basename(filePath)}: clamped initSizeConfig fallback to workArea`,
        );
    }
    return result.status;
}

async function main(mainDist = APP_MAIN_DIST) {
    const mainJsPath = path.join(mainDist, 'main.js');
    if (!fs.existsSync(mainJsPath)) {
        throw new Error(`Window min-height patch: main bundle not found: ${mainJsPath}`);
    }
    patchFile(mainJsPath);
    patchFile(path.join(mainDist, 'compact-app.js'));
}

if (require.main === module) {
    main().catch((error) => {
        logger.error('Window min-height patch failed:', error.message);
        process.exit(1);
    });
}

module.exports = {
    main,
    patchFile,
    patchContent,
    patchInitSizeFallback,
    isAlreadyPatched,
    ORIGINAL_INIT_SIZE_FALLBACK,
    PATCHED_INIT_SIZE_FALLBACK,
};
