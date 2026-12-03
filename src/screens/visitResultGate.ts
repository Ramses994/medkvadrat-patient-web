/** Monotonic generation so a late response for visit A cannot overwrite open visit B. */
export type VisitResultGate = {
  /** Begin a new open (or reopen). Returns the generation for this request. */
  begin(): number;
  /** Invalidate any in-flight open (close modal or switch visit). */
  invalidate(): void;
  isCurrent(generation: number): boolean;
};

export function createVisitResultGate(): VisitResultGate {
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
