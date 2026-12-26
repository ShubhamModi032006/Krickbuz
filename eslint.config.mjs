import tseslint from '@typescript-eslint/eslint-plugin';
import tsparser from '@typescript-eslint/parser';

export default [
  {
    ignores: ['**/dist/**', '**/node_modules/**', '**/coverage/**', 'docs/**'],
  },
  {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      parser: tsparser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
    },
    plugins: {
      '@typescript-eslint': tseslint,
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },
  {
    files: ['packages/ui/src/**/*.ts', 'packages/ui/src/**/*.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/apps/web/**', '**/lib/api*', '**/lib/auth*', '**/realtime/**'],
              message: 'packages/ui must remain pure presentational and never import app logic.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/web/src/logic/**/*.ts', 'apps/web/src/logic/**/*.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@krikbuzz/ui', '@krikbuzz/ui/*'],
              message: 'apps/web/src/logic must not import from @krikbuzz/ui.',
            },
          ],
        },
      ],
    },
  },
];
