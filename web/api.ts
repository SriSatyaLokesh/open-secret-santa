// Same rule as the server's bodyAllowed: links are not allowed in free text.
export const hasLink = (s: string) => /https?:\/\/|www\./i.test(s) || /\b[A-Za-z0-9-]+\.(com|in|net|org|io|co|me|ly|gl|app|dev|xyz|shop|be|to|ai|store|link|site|info)\b/.test(s);

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

// Cap and rate-limit errors carry a message that tells the user what to do; show it instead of a generic retry.
export const capMessage = (e: unknown) => (e instanceof ApiError && (e.code === "limit_reached" || e.code === "rate_limited") ? e.message : null);

export type Me = { id: string; email: string; name: string; acceptedTermsAt: string | null };

/** Back to the front door, which signs in or shows the terms, then returns to `next`. */
const toLanding = () => location.assign(`/start?next=${encodeURIComponent(location.pathname + location.search)}`);

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "network", "We couldn't reach the server. Check your connection and try again.");
  }
  const data = await res.json().catch(() => null);
  if (res.ok) return data as T;
  const code: string = data?.error?.code ?? "internal";
  // The landing page handles 401/terms itself; everywhere else hand over to it and stay pending.
  if (!["/", "/start"].includes(location.pathname) && (res.status === 401 || code === "terms_required")) {
    toLanding();
    return new Promise<T>(() => {});
  }
  throw new ApiError(res.status, code, data?.error?.message ?? "Something went wrong");
}

export const inr = (n: number) => "₹" + n.toLocaleString("en-IN");
export const fmtDate = (iso: string) =>
  new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** Body copy for a failed load: only a dropped request blames the connection; anything the server answered is on us. */
export const loadTrouble = (e: unknown) =>
  e instanceof ApiError && e.code !== "network" ? "Something went wrong on our side. Try again." : "Your connection may have dropped. Nothing was lost.";

export type Poll = { options: [number, number][] | null; myVote: number | null; counts: number[] | null; voted: number };
export const range = ([a, b]: [number, number]) => `${inr(a)} to ${inr(b)}`;
const POLL_ERR: Record<string, string> = {
  no_poll: "The poll has closed.",
  group_locked: "Names have been drawn, so the poll is closed.",
  forbidden: "Only an admin can do that.",
  invalid_input: "That option isn't in the poll any more. Reload and try again.",
};
/** Poll refusals as sentences; anything else is a plain retry. */
export const said = (e: unknown) => (e instanceof ApiError && POLL_ERR[e.code]) || "That didn't go through. Try again.";

/** The countries people are matched within, as stored and as shown. */
export const COUNTRY = { IN: "India", US: "United States" } as const;
export type Country = keyof typeof COUNTRY;

export type SharedCard = { id: string; name: string; projects: string[]; team: string | null; country: Country | null; needsAttention: boolean; card: { about: string; allergies: string; pleaseNo: string; address: string; phone: string }; wishlist: { id: string; title: string; link: string | null; price: number | null; notes: string; claimed: boolean; buyingByMe: boolean }[] };

export type SharedSummary = {
  filledCount: number;
  totalCount: number;
  incomplete: { id: string; name: string; team: string | null; projects: string[] }[];
};
