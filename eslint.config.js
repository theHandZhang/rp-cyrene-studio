import globals from 'globals';

const browserProbes = ['scripts/lib/rp-director-images.mjs'];

export default [{
  ignores: ['node_modules/**', 'dist/**', 'dist-demo/**', 'public/**', 'test-results/**', 'outputs/**'],
}, {
  files: ['src/**/*.js', 'scripts/**/*.mjs', 'tests/**/*.mjs', '*.config.js'],
  languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
  rules: {
    'constructor-super': 'error', 'for-direction': 'error',
    'getter-return': 'error', 'no-async-promise-executor': 'error',
    'no-dupe-args': 'error', 'no-dupe-class-members': 'error', 'no-dupe-keys': 'error',
    'no-func-assign': 'error', 'no-import-assign': 'error',
    'no-promise-executor-return': 'off', 'no-unreachable': 'error',
    'no-unsafe-finally': 'error', 'use-isnan': 'error', 'valid-typeof': 'error',
    'no-undef': 'error', 'no-unused-vars': ['error', {
      args: 'all', argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_',
      ignoreRestSiblings: true,
    }],
    'no-constant-condition': 'error', 'no-self-assign': 'error', 'no-self-compare': 'error',
  },
}, {
  files: ['src/**/*.js', ...browserProbes],
  languageOptions: { globals: globals.browser },
}, {
  files: ['scripts/**/*.mjs', 'tests/**/*.mjs', '*.config.js'],
  ignores: browserProbes,
  languageOptions: { globals: globals.nodeBuiltin },
}, {
  // Playwright drivers contain callbacks evaluated in the page.
  files: ['scripts/verify/**/*.mjs', 'scripts/lib/character-renderer.mjs'],
  languageOptions: { globals: globals.browser },
}, {
  files: ['tests/**/*.mjs'],
  // Security fixtures deliberately use side-effect-only getters to prove they are never read.
  rules: { 'getter-return': 'off' },
}];
