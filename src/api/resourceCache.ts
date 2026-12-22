import { getGeneration, getServerSession } from '../session/sessionGate';

type CacheEntry = {
  expires: number;
  value: unknown;
};

const values = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<unknown>>();
let patientKey = '';

export function setCachePatient(patientId: string): void {
  patientKey = patientId;
}

export function clearResourceCache(): void {
  values.clear();
  inflight.clear();
  patientKey = '';
}

export function resourceCacheKey(resource: string, params: string): string {
  const session = getServerSession() ?? '';
  return `${getGeneration()}|${session}|${patientKey}|${resource}|${params}`;
}

export function cachedRead<T>(resource: string, params: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const key = resourceCacheKey(resource, params);
  const hit = values.get(key);
  if (hit && hit.expires > Date.now()) {
    return Promise.resolve(hit.value as T);
  }
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;
  const request = load()
    .then((value) => {
      values.set(key, { value, expires: Date.now() + ttlMs });
      return value;
    })
    .finally(() => {
      inflight.delete(key);
    });
  inflight.set(key, request);
  return request;
}

export const CACHE_TTL = {
  profile: 60_000,
  labs: 60_000,
  studies: 60_000,
  month: 60_000,
  history: 30_000,
  day: 30_000,
} as const;
