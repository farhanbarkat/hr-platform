export default {
  testEnvironment: "node",
  moduleFileExtensions: ["js", "mjs", "json"],
  testMatch: [
    "**/src/**/*.test.js",
    "**/tests/**/*.test.js",
  ],
  collectCoverageFrom: [
    "src/**/*.js",
    "!src/server.js",
    "!src/**/*.test.js",
  ],
  coverageDirectory: "coverage",
  coverageReporters: ["text", "lcov", "html"],
  setupFilesAfterEnv: ["<rootDir>/tests/setup.js"],
  testTimeout: 120000,
  verbose: true,
};
