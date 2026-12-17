import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include: ['**/*.test.ts'],
        exclude: ['node_modules/**'],
        // The dialect's conversions (i32, u32, f64...) as JavaScript, before any engine module runs: the engine's own
        // prelude, the same file a game loads first on its page, in its workers and in its own tests.
        setupFiles: ['dialect/prelude.ts'],
        testTimeout: 90_000,
    },
});
