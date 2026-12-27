import { spawnSync } from 'node:child_process';
import { expect } from 'vitest';

export function verify(suite: string): void {
    const result = spawnSync('python3', ['-B', '-m', 'unittest', suite], { encoding: 'utf8' });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toMatch(/Ran [1-9]/);
}
