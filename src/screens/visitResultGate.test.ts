import { describe, expect, it } from 'vitest';
import { createVisitResultGate } from './visitResultGate';

describe('visitResultGate', () => {
  it('rejects late response A after open B', () => {
    const gate = createVisitResultGate();
    const genA = gate.begin();
    gate.invalidate(); // close A
    const genB = gate.begin();
    expect(gate.isCurrent(genA)).toBe(false);
    expect(gate.isCurrent(genB)).toBe(true);
  });

  it('rejects late A when B opened without explicit close', () => {
    const gate = createVisitResultGate();
    const genA = gate.begin();
    const genB = gate.begin(); // open B bumps generation
    expect(gate.isCurrent(genA)).toBe(false);
    expect(gate.isCurrent(genB)).toBe(true);
  });
});
