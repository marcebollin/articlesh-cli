#!/usr/bin/env node
import { runCli } from "./cli-app";

process.exitCode = await runCli({ args: process.argv.slice(2) });
