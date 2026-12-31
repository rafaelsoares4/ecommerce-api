// @ts-check
import eslint from '@eslint/js';
import prettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

/** Quem não pode ser importado de cada pasta. A Iris e o Rev só se encontram em `core` e `evals`. */
const layer = (folder, forbidden) => ({
  files: [`src/${folder}/**/*.ts`],
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            regex: `(^|/)(${forbidden.join('|')})/`,
            message: `src/${folder} não importa de ${forbidden.join(', ')}: ver docs/agents/README.md`,
          },
        ],
      },
    ],
  },
});

export default tseslint.config(
  { ignores: ['node_modules/', '.runs/', 'eslint.config.mjs'] },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  prettier,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: { '@typescript-eslint/no-floating-promises': 'error' },
  },
  layer('core', ['evals', 'iris', 'rev']),
  layer('evals', ['iris', 'rev']),
  layer('iris', ['rev']),
  layer('rev', ['iris']),
  {
    // O node:test aceita test() sem await no nível do módulo.
    files: ['test/**/*.ts'],
    rules: { '@typescript-eslint/no-floating-promises': 'off' },
  },
);
