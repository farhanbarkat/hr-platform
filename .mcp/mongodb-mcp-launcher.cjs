const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const dotenv = require("dotenv");

const projectRoot = path.resolve(__dirname, "..");
const envPath = path.join(projectRoot, ".env");

if (!fs.existsSync(envPath)) {
  console.error("MongoDB MCP: project .env file was not found.");
  process.exit(1);
}

const projectEnv = dotenv.parse(fs.readFileSync(envPath));
const connectionString = projectEnv.MONGODB_URI;

if (!connectionString) {
  console.error("MongoDB MCP: MONGODB_URI is missing from the project .env file.");
  process.exit(1);
}

const command = process.platform === "win32" ? "npx.cmd" : "npx";
const child = spawn(command, ["--yes", "mongodb-mcp-server@latest"], {
  cwd: projectRoot,
  env: {
    ...process.env,
    MDB_MCP_CONNECTION_STRING: connectionString,
  },
  shell: process.platform === "win32",
  stdio: "inherit",
});

child.on("error", (error) => {
  console.error(`MongoDB MCP failed to start: ${error.message}`);
  process.exitCode = 1;
});

child.on("exit", (code, signal) => {
  process.exitCode = code === null ? (signal ? 1 : 0) : code;
});
