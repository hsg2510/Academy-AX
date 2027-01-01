import process from 'node:process';
import { dependencies, findCycles } from './graph.js';
import { sources } from './products.js';

const cycles = findCycles(dependencies(sources()));
for (const cycle of cycles) console.error('순환 참조:', cycle.join(' → '));
if (cycles.length > 0) process.exitCode = 1;
