import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: [
      'dist/**/*',
      'node_modules/**/*',
      'src/**/*',
      'author/**/*',
      'tests/**/*',
      'browser-tests/**/*',
      'preview/**/*',
    ],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
