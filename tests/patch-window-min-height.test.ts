'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    patchContent,
    patchInitSizeFallback,
    isAlreadyPatched,
    ORIGINAL_INIT_SIZE_FALLBACK,
    PATCHED_INIT_SIZE_FALLBACK,
} = require('../scripts/patches/patch-window-min-height');
const { fitMinHeight, createWindowStateController } = require('../plugins/window-state');

const SAMPLE_INIT_SIZE = `initSizeConfig:function(e,t){${ORIGINAL_INIT_SIZE_FALLBACK}};`;

describe('patch-window-min-height', () => {
    it('clamps non-win32 initSizeConfig fallback to workArea dimensions and is idempotent', () => {
        const first = patchContent(SAMPLE_INIT_SIZE);
        assert.equal(first.status, 'patched');
        assert.ok(first.content.includes(PATCHED_INIT_SIZE_FALLBACK));
        assert.ok(!first.content.includes(ORIGINAL_INIT_SIZE_FALLBACK));
        assert.equal(isAlreadyPatched(first.content), true);

        const second = patchContent(first.content);
        assert.equal(second.status, 'already');
        assert.equal(second.content, first.content);
        assert.equal(patchInitSizeFallback(first.content), first.content);
    });

    it('clamps saved dimensions to workArea in the patched fallback expression', () => {
        const fn = new Function(
            'e',
            't',
            'a',
            's',
            `${PATCHED_INIT_SIZE_FALLBACK}; return { a, s };`,
        );

        // 1920x1080 @ 150% scaling -> logical 1280x720, workArea 1280x672 (48px panel)
        const scaled = fn(
            { workArea: { width: 1280, height: 672 } },
            { width: 1000, height: 720 },
            1000,
            720,
        );
        assert.deepEqual(scaled, { a: 1000, s: 672 });

        // 1600x900 @ 150% scaling -> logical 1066x600, workArea 1066x552
        const small = fn(
            { workArea: { width: 1066, height: 552 } },
            { width: 1000, height: 720 },
            1200,
            800,
        );
        assert.deepEqual(small, { a: 1000, s: 552 });

        // Fits within workArea -> keeps saved dimensions
        const fits = fn(
            { workArea: { width: 1920, height: 1040 } },
            { width: 1000, height: 720 },
            900,
            600,
        );
        assert.deepEqual(fits, { a: 900, s: 600 });

        // Missing workArea -> falls back to defaults
        const noArea = fn({}, { width: 1000, height: 720 }, 900, 600);
        assert.deepEqual(noArea, { a: 1000, s: 720 });
    });

    it('throws when the initSizeConfig fallback pattern is missing', () => {
        assert.throws(
            () => patchContent('const other={a:1};'),
            /initSizeConfig fallback pattern not found/,
        );
    });
});

describe('window-state fitMinHeight', () => {
    function fakeScreen(scaleFactor, workAreaHeight) {
        const display = {
            scaleFactor,
            workArea: { x: 0, y: 0, width: 1280, height: workAreaHeight },
        };
        return {
            getDisplayMatching: () => display,
            getPrimaryDisplay: () => display,
        };
    }

    it('scales minimum height by display scaleFactor and clamps to workArea without magic numbers', () => {
        // 100% scale on 1080p: unchanged
        assert.equal(fitMinHeight(680, {}, fakeScreen(1, 1040)), 680);
        // 125% scale on 1080p: 680 / 1.25 = 544
        assert.equal(fitMinHeight(680, {}, fakeScreen(1.25, 816)), 544);
        // 150% scale on 1080p: 680 / 1.5 = 453 (fits inside 672px workArea)
        assert.equal(fitMinHeight(680, {}, fakeScreen(1.5, 672)), 453);
        // 150% scale login window: 620 / 1.5 = 413
        assert.equal(fitMinHeight(620, {}, fakeScreen(1.5, 672)), 413);
        // 100% scale on a short screen: clamped to workArea.height
        assert.equal(fitMinHeight(680, {}, fakeScreen(1, 560)), 560);
        // Locked 1px minimum stays 1px
        assert.equal(fitMinHeight(1, {}, fakeScreen(1.5, 672)), 1);
    });

    it('wraps setMinimumSize and adjusts initial minimum height on attach', () => {
        const calls = [];
        let minSize = [550, 680];
        const win = {
            isDestroyed: () => false,
            isMaximized: () => false,
            getNormalBounds: () => ({ x: 0, y: 0, width: 1000, height: 672 }),
            getBounds: () => ({ x: 0, y: 0, width: 1000, height: 672 }),
            getMinimumSize: () => minSize,
            setMinimumSize: (w, h) => {
                calls.push([w, h]);
                minSize = [w, h];
            },
            hide: () => {},
            unmaximize: () => {},
            on: () => {},
            once: () => {},
        };
        const controller = createWindowStateController({
            screen: fakeScreen(1.5, 672),
            stateFile: null,
        });
        controller.attach(win);
        assert.deepEqual(minSize, [550, 453]);

        // Subsequent calls from Zalo (e.g. login / chat switch) are scaled dynamically
        win.setMinimumSize(420, 620);
        assert.deepEqual(minSize, [420, 413]);
        assert.deepEqual(calls, [
            [550, 453],
            [420, 413],
        ]);
    });
});
