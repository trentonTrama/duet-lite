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
  {
    // The frontend's colors come from packages/design-system only (docs/design-system.md). The theme already drops
    // Tailwind's palette; this catches what still gets past it.
    files: ['apps/web/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': ['error', ...designSystemRules()],
    },
  },
);

function designSystemRules() {
  const banned = [
    [String.raw`#[0-9a-fA-F]{3,8}\b`, 'a hex color'],
    [String.raw`\b(rgba?|hsla?|oklch|oklab|lab|lch|color-mix)\(`, 'a color function'],
    [String.raw`-\[(#|(rgba?|hsla?|oklch|color-mix)\(|color:)`, 'an arbitrary Tailwind color'],
    [String.raw`\p{Extended_Pictographic}`, 'an emoji'],
  ];
  return banned.flatMap(([pattern, what]) => {
    const message = `Use the design system's tokens, not ${what} (docs/design-system.md).`;
    return [
      { selector: `Literal[value=/${pattern}/u]`, message },
      { selector: `TemplateElement[value.raw=/${pattern}/u]`, message },
      { selector: `JSXText[value=/${pattern}/u]`, message },
    ];
  });
}
