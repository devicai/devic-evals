#!/usr/bin/env node
import { main } from '../src/cli.js';

// exitCode instead of exit(): large JSON answers must be flushed to a pipe.
process.exitCode = await main({
  argv: process.argv.slice(2),
  env: process.env,
  stdin: process.stdin,
  stdout: process.stdout,
  stderr: process.stderr,
});
