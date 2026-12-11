import js from '@eslint/js';
import tseslint from 'typescript-eslint';

// The new code only. The old app at the repo root isn't linted.
export default tseslint.config(
  {
    ignores: [
      '**/*',
      '!apps/',
      '!apps/**',
      '!packages/',
      '!packages/**',
      '**/node_modules/',
      '**/dist/',
      '**/generated/',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.ts', '**/*.tsx'],
    extends: [tseslint.configs.strictTypeChecked],
    languageOptions: { parserOptions: { projectService: true } },
    rules: {
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  {
    rules: {
      // Small files are easier to read whole. Split it instead of raising this.
      'max-lines': ['error', { max: 400, skipBlankLines: true, skipComments: true }],
    },
  },
);
