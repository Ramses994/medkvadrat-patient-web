import { describe, expect, it } from 'vitest';
import { createOtpLoginGate } from './otpLoginGate';

describe('createOtpLoginGate', () => {
  it('rejects late send after a newer attempt', () => {
    const gate = createOtpLoginGate();
    const first = gate.begin();
    const second = gate.begin();
    expect(gate.isCurrent(first)).toBe(false);
    expect(gate.isCurrent(second)).toBe(true);
  });

  it('rejects late response after phone/channel invalidate', () => {
    const gate = createOtpLoginGate();
    const send = gate.begin();
    gate.invalidate();
    expect(gate.isCurrent(send)).toBe(false);
  });

  it('rejects late verify after a newer verify', () => {
    const gate = createOtpLoginGate();
    const verifyA = gate.begin();
    const verifyB = gate.begin();
    expect(gate.isCurrent(verifyA)).toBe(false);
    expect(gate.isCurrent(verifyB)).toBe(true);
  });
});
