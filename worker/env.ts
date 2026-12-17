export type Env = { DB: D1Database; GOOGLE_CLIENT_ID: string; GOOGLE_CLIENT_SECRET: string; APP_URL: string; JOIN_RL: RateLimit; WRITE_RL: RateLimit; READ_RL: RateLimit; DRAW_RL: RateLimit; AUTH_RL: RateLimit; DEV_LOGIN?: string; ASSETS: Fetcher };
export type User = { id: string; email: string; name: string; acceptedTermsAt: string | null };
export type AppDeps = { googleFetch: typeof fetch; now: () => Date; rng: () => number };
export type AppEnv = { Bindings: Env; Variables: { user: User; deps: AppDeps } };

/** Uniform [0,1) from 32 random bits. */
export function cryptoRng(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
}
