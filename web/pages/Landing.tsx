import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, ApiError, loadTrouble, type Me } from "../api";
import { GiftTag } from "../components/GiftTag";
import { Topbar } from "../components/Topbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export const TAGLINE = "Draw names, drop hints, guess your Santa. No ads, and even the host can't peek.";
const TERMS = [
  "I'm 14 or older.",
  "Secret Santa stores my name, my email and what I write on my card.",
  "My Santa can see my card, and so can the people I share it with. An admin can open all cards to the whole group, addresses and phone numbers included.",
  "My address and phone number are deleted 30 days after the reveal, and everything else about the group 60 days after.",
  "No ads, no affiliate links. Ever.",
];
// Same-origin path only, the same rule as the server's safeNext; never back to this page (/start), or the skeleton would never resolve.
const safe = (n: string | null) => (n && /^\/(?![/\\])[^\x00-\x20\x7f\\]*$/.test(n) && !/^\/start(?:[/?#]|$)/.test(n) ? n : "/groups");

type View = "loading" | "signin" | "terms" | "error";

export function Landing() {
  const [params] = useSearchParams();
  const next = safe(params.get("next"));
  const signinFailed = params.get("error") === "signin";
  const navigate = useNavigate();
  const [view, setView] = useState<View>("loading");
  const [busy, setBusy] = useState(false);
  const [loadErr, setLoadErr] = useState<unknown>();
  const [termsError, setTermsError] = useState("");
  const termsHeading = useRef<HTMLHeadingElement>(null);

  const load = () => {
    setView("loading");
    api<Me>("GET", "/api/me").then(
      (me) => (me.acceptedTermsAt ? navigate(next, { replace: true }) : setView("terms")),
      (e) => { setLoadErr(e); setView(e instanceof ApiError && e.status === 401 ? "signin" : "error"); },
    );
  };
  useEffect(load, []);
  useEffect(() => { if (view === "terms") termsHeading.current?.focus(); }, [view]);
  useEffect(() => { document.title = `${view === "terms" ? "Before you start" : "Sign in"} · Secret Santa`; }, [view]);

  const agree = async () => {
    setBusy(true);
    setTermsError("");
    try {
      await api("POST", "/api/me/accept-terms");
      navigate(next, { replace: true });
    } catch {
      setTermsError("That didn't save. Check your connection and press I agree again.");
      setBusy(false);
    }
  };

  // A first sign-in lands on `next`, whose API call sends it back here for the terms.
  const signInHref = `/auth/google/start?next=${encodeURIComponent(next)}`;
  const invited = next.startsWith("/join/");

  return (
    <div className="app min-h-dvh grid-rows-[auto_1fr]">
    <Topbar home="/" />
    <main id="main" tabIndex={-1} className="grid gap-6 content-center d:grid-cols-2 d:items-center d:gap-x-16">
      <div className="grid gap-4 w-full d:max-w-[440px] d:justify-self-center">
        {view === "loading" ? (
          <GiftTag variant="still" aria-busy="true" aria-label="Loading">
            <Skeleton className="h-12 w-4/5" />
            <Skeleton className="w-full" />
            <Skeleton className="w-3/5" />
            <Skeleton className="min-h-[54px]" />
          </GiftTag>
        ) : (
          <GiftTag aria-label={view === "terms" ? "Terms" : "Welcome"}>
            {view === "terms" ? (
              <div className="tag-face" key="back">
                <h1 ref={termsHeading} tabIndex={-1} className="text-xl">Before you start</h1>
                <ul className="ticks">{TERMS.map((t) => <li key={t}>{t}</li>)}</ul>
                <p className="small">The details are in the <Link to="/privacy">privacy notice</Link>.</p>
                {termsError && <p className="err-text" role="alert">{termsError}</p>}
                <Button className="w-full" type="button" onClick={agree} disabled={busy}>
                  {busy ? "Saving…" : "I agree"}
                </Button>
              </div>
            ) : (
              <div className="grid gap-4" key="front">
                <h1 className="text-2xl d:text-3xl max-w-[18ch]">Secret Santa, without the spoilers.</h1>
                <p className="lede">{TAGLINE}</p>
                {invited && <Badge variant="mint">You have an invite. Sign in to see it.</Badge>}
                {view === "error" && (
                  <Alert role="alert">
                    <AlertTitle>We couldn't check whether you're signed in.</AlertTitle>
                    <AlertDescription>{loadTrouble(loadErr)}</AlertDescription>
                    <Button variant="secondary" size="sm" type="button" onClick={load}>Try again</Button>
                  </Alert>
                )}
                {view === "signin" && signinFailed && (
                  <Alert role="alert">
                    <AlertTitle>Google sign-in didn't finish.</AlertTitle>
                    <AlertDescription>Nothing was saved. Try once more.</AlertDescription>
                  </Alert>
                )}
                <Button asChild className="w-full"><a href={signInHref}>{signinFailed ? "Try Google again" : "Sign in with Google"}</a></Button>
              </div>
            )}
          </GiftTag>
        )}
        <Button variant="ghost" size="sm" className="justify-self-center" asChild><Link to="/privacy">Privacy notice</Link></Button>
      </div>

      <section className="how grid gap-4 content-center d:order-first" aria-labelledby="how-h">
        <h2 id="how-h" className="text-xl d:text-display-s max-w-[14ch]">How it works</h2>
        <ol>
          <li>Join with an invite link.</li>
          <li>Add your wishlist and hints.</li>
          <li>Names are drawn. Guess who got you.</li>
        </ol>
      </section>
    </main>
    </div>
  );
}
