import { createInterface } from 'node:readline';
import { nodeIo } from './io.js';
import { serveMcp } from './mcp.js';
import { run } from './run.js';

const argv = process.argv.slice(2);

if (argv.length === 1 && argv[0] === 'mcp') {
  await serveMcp(nodeIo(), createInterface({ input: process.stdin, terminal: false }), (line) =>
    process.stdout.write(line),
  );
} else {
  process.exitCode = await run(argv, nodeIo());
}
