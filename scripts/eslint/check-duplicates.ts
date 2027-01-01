import process from 'node:process';
import { duplicates } from './duplicates.js';
import { sources } from './products.js';

const repeated = duplicates(sources());
if (repeated.size > 0) {
    console.error('중복 코드 구간 수:', repeated.size);
    const locations = new Set([...repeated.values()].map((hits) => hits.join(' ↔ ')));
    for (const pair of locations) console.error(pair);
    process.exitCode = 1;
}
