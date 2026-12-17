import { useEffect } from "react";
import { Topbar } from "../components/Topbar";
import { Card } from "@/components/ui/card";
import { BackButton } from "../components/BackButton";

const SEES: [string, string][] = [
  ["Who drew whom", "Nobody until the reveal, not even the organizer. Only your Santa knows you are their giftee, and you find out early only by guessing them. After the reveal you see your own Santa, and in party groups everyone sees all the pairs. If a Santa chose to stay secret, they aren't shown and neither is the full list. Some groups have no reveal."],
  ["Your wishlist, about me and allergies", "You and your Santa, plus your project mates or the whole group if you choose to share your card. An admin can also open all cards to the whole group; your card says so when they do."],
  ["Your address", "You and your Santa, plus your project mates or the whole group if you choose to share your card. An admin can also open all cards to the whole group; your card says so when they do. In remote groups, admins also see who hasn't added one."],
  ["Who is buying something on your wishlist", "Only the Santa buying it. Never you."],
  ["Sitting out, and people you'd rather not draw", "Only you."],
  ["Projects you've worked on, and your team", "Everyone in the group, because names are drawn with them."],
  ["Hints and messages", "Only the two people in the pair."],
];

export function Privacy() {
  useEffect(() => { document.title = "Privacy notice · Secret Santa"; }, []);
  return (
    <div className="app">
      <Topbar home="/" />
      <main id="main" tabIndex={-1} className="grid gap-(--space-lg) min-w-0">
        <BackButton to="/">Back to Secret Santa</BackButton>
      <Card asChild className="grid gap-6 w-full max-w-[640px] mx-auto"><article>
        <h1>Privacy notice</h1>
        <p className="lede">Secret Santa is for people aged 14 and over. It has no ads and no affiliate links, and we never sell or share your data.</p>

        <section className="grid gap-2">
          <h2>What we store</h2>
          <p>Your name and email from Google sign-in, the groups you join, and what you write on your card: projects, team, wishlist, about me, allergies, "please no" and your delivery address.</p>
        </section>

        <section className="grid gap-3">
          <h2>Who sees what</h2>
          <dl className="grid gap-3 m-0">
            {SEES.map(([what, who]) => (
              <div key={what} className="grid gap-1">
                <dt className="font-semibold">{what}</dt>
                <dd className="m-0">{who}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="grid gap-2">
          <h2>When it's deleted</h2>
          <p>Addresses are deleted 30 days after a group's reveal. Everything else about the group is deleted 60 days after the reveal.</p>
          <p>You can delete your account any time: open "Account" at the top of any page and choose "Delete my account".</p>
        </section>

        <section className="grid gap-2">
          <h2>Cookies</h2>
          <p>We use a 30-day session cookie to keep you signed in. There are no tracking or advertising cookies.</p>
          <p>While you sign in with Google, we also set a cookie called ss_oauth to protect the sign-in. It lasts at most 10 minutes and is removed as soon as sign-in finishes.</p>
        </section>
      </article></Card>
      </main>
    </div>
  );
}
