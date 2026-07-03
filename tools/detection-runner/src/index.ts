#!/usr/bin/env node
import { runCli } from "./cli.js";
import { printCliError } from "./errors.js";

runCli(process.argv).catch((error) => {
  printCliError(error);
  process.exit(1);
});
