// Lint scope for Phase 0: the new shared modules, the Node scripts and the API layer.
// The big single-file components (src/ClientApp.jsx, src/App.jsx) are rewritten in later
// phases, so they are deliberately not linted yet: turning these rules on them today
// would bury real findings in thousands of pre-existing lines.
export default [
    {
        ignores: ['dist/**', 'node_modules/**', 'public/**', 'coverage/**'],
    },
    {
        files: ['src/lib/**/*.js', 'src/content/**/*.js', 'scripts/**/*.mjs', 'api/**/*.js'],
        languageOptions: {
            ecmaVersion: 2024,
            sourceType: 'module',
            globals: {
                AbortController: 'readonly',
                AbortSignal: 'readonly',
                Buffer: 'readonly',
                ReadableStream: 'readonly',
                Response: 'readonly',
                TextEncoder: 'readonly',
                URL: 'readonly',
                URLSearchParams: 'readonly',
                clearTimeout: 'readonly',
                console: 'readonly',
                fetch: 'readonly',
                process: 'readonly',
                setTimeout: 'readonly',
            },
        },
        linterOptions: {
            reportUnusedDisableDirectives: 'warn',
        },
        rules: {
            'no-dupe-keys': 'error',
            'no-duplicate-case': 'error',
            'no-fallthrough': 'error',
            'no-redeclare': 'error',
            'no-undef': 'error',
            'no-unreachable': 'error',
            'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
            'no-var': 'error',
            'prefer-const': 'error',
            eqeqeq: ['error', 'always', { null: 'ignore' }],
        },
    },
];
