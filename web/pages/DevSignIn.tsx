import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { GiftTag } from "../components/GiftTag";
import { ThemeToggle } from "../components/ThemeToggle";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Local development only: the Worker's /auth/dev sends you here, and the form posts back to it. */
export function DevSignIn() {
  const [params] = useSearchParams();
  const next = params.get("next") ?? "/groups";
  const badEmail = params.get("error") === "email";
  useEffect(() => { document.title = "Local sign-in · Secret Santa"; }, []);

  return (
    <main id="main" tabIndex={-1} className="app min-h-dvh content-center">
      <div className="grid gap-4 w-full max-w-[440px] justify-self-center">
        <GiftTag aria-label="Local sign-in">
          <form action="/auth/dev" method="get" className="grid gap-4">
            <Badge variant="mint" className="justify-self-start">Local development only</Badge>
            <h1 className="text-2xl">Sign in without Google</h1>
            <p className="muted">Uses the account with this email, or makes a new one.</p>
            {badEmail && (
              <Alert role="alert">
                <AlertTitle>That isn't an email address.</AlertTitle>
                <AlertDescription>Try something like asha@example.test.</AlertDescription>
              </Alert>
            )}
            <div className="grid gap-1 min-w-0">
              <Label htmlFor="email">Email</Label>
              <Input id="email" name="email" type="email" required autoFocus autoComplete="email" placeholder="asha@example.test" />
            </div>
            <div className="grid gap-1 min-w-0">
              <Label htmlFor="name">Name, for a new account</Label>
              <Input id="name" name="name" maxLength={60} autoComplete="name" placeholder="Optional" />
            </div>
            <input type="hidden" name="next" value={next} />
            <Button className="w-full" type="submit">Sign in</Button>
          </form>
        </GiftTag>
        <div className="small flex items-center justify-center"><ThemeToggle /></div>
      </div>
    </main>
  );
}
