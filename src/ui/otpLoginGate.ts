/** Monotonic generation so a late OTP response cannot restore stale code/UI state. */
export type OtpLoginGate = {
  /** Begin a new send/verify attempt. Returns the generation for this request. */
  begin(): number;
  /** Invalidate in-flight attempts (phone/channel change, new try, error reset). */
  invalidate(): void;
  isCurrent(generation: number): boolean;
};

export function createOtpLoginGate(): OtpLoginGate {
  let generation = 0;
  return {
    begin() {
      generation += 1;
      return generation;
    },
    invalidate() {
      generation += 1;
    },
    isCurrent(g: number) {
      return g === generation;
    },
  };
}
