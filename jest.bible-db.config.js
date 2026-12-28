/**
 * The bundled Bible database (assets/bible.db) and the query layer in
 * src/data/bible-db.ts, exercised against the REAL .db file through node:sqlite
 * (which ships FTS5). Plain Node, like the claim DB suite: jest-expo would stub
 * out the native sqlite the app uses, so these queries are proven here instead.
 *
 *   npm run test:bible-db
 */
/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  testMatch: ['**/__tests__/**/bible-db.db.test.ts', '**/__tests__/**/reading-metrics.db.test.ts'],
  transform: { '\\.[jt]sx?$': ['babel-jest', { presets: ['babel-preset-expo'] }] },
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
};
