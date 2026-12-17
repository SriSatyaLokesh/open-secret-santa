import { useEffect } from "react";
import { Topbar } from "../components/Topbar";
import { Card } from "@/components/ui/card";
import { BackButton } from "../components/BackButton";

const SEES: [string, string][] = [
  ["Your name", "Everyone in your groups."],
  ["Your email", "The admins of a group you ask to join, with your name, so they know who is asking. Nobody else in the group."],
  ["Who drew whom", "Nobody until the reveal, not even the organizer. Only your Santa knows you are their giftee, and you find out early only by guessing them. After the reveal you see your own Santa, and in party groups everyone sees all the pairs. If a Santa chose to stay secret, they aren't shown and neither is the full list. Some groups have no reveal."],
  ["Your wishlist, about me and allergies", "You and your Santa, plus your project mates or the whole group if you choose to share your card. An admin can also open all cards to the whole group; your card says so when they do, and still says when after they close them."],
  ["Your country, address and phone number", "You and your Santa, plus your project mates or the whole group if you choose to share your card. An admin can also open all cards to the whole group, addresses and phone numbers included. Until the reveal, admins also see who still has a required detail missing."],
  ["Who is buying something on your wishlist", "Only the Santa buying it. Never you."],
  ["Sitting out", "Only you. In party groups, the list of pairs after the reveal shows who took part."],
  ["People you'd rather not draw", "Only you."],
  ["When you joined, and how many parts of your card are filled in", "The group's admins. They see a count, not what you wrote."],
  ["Projects you've worked on, and your team", "Everyone in the group, because names are drawn with them."],
  ["Hints and messages", "The two people in the pair. If one of them reports a message, the group's admins see its text and the date, never who wrote it."],
  ["Your guesses", "You. Your Santa sees only a correct guess. Some party groups also show, after the reveal, who found their Santa."],
  ["Whether a gift was sent or arrived, and thank-you notes", "The two people in the pair. Admins see totals, and the name of someone who needs a backup gift."],
  ["Budget votes", "Only you. Others see totals."],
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
          <ul className="grid gap-2 m-0 pl-5 list-disc">
            <li>From Google sign-in: your name, your email and Google's ID for your account.</li>
            <li>Your card: projects, team, wishlist, about me, allergies, "please no", your country (India or the United States), your delivery address and your phone number.</li>
            <li>Your choices: who can see your card, sitting out, people you'd rather not draw, and your game and reveal settings.</li>
            <li>Your groups: the country you gave when you asked to join, when you asked to join and when you joined, who you were matched with, and whether you opened your match.</li>
            <li>What you do there: hints, messages, guesses and reports, gifts you plan to buy, gift status, thank-you notes and budget votes.</li>
            <li>When you accepted the terms, and when your sign-ins end.</li>
          </ul>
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
          <h2>Other services</h2>
          <p>Google handles sign-in. Cloudflare hosts the app and its database.</p>
          <p>The WhatsApp buttons open WhatsApp with a message ready to send. WhatsApp gets that text, for example the group's name and link.</p>
        </section>

        <section className="grid gap-2">
          <h2>When it's deleted</h2>
          <p>Addresses and phone numbers are deleted 30 days after a group's reveal. Everything else about the group is deleted 60 days after the reveal.</p>
          <p>A group that never draws names is deleted 60 days after its planned reveal, with the cards, addresses and phone numbers in it.</p>
          <p>Your name and email stay until you delete your account. Accounts that never accepted the terms and belong to no group are deleted after 7 days.</p>
          <p>You can delete your account any time: open "Account" at the top of any page and choose "Delete my account".</p>
          <p>Deleted data can stay in database backups for up to 30 days.</p>
        </section>

        <section className="grid gap-2">
          <h2>Cookies</h2>
          <p>We use a 30-day session cookie to keep you signed in. There are no tracking or advertising cookies.</p>
          <p>While you sign in with Google, we also set a cookie called ss_oauth to protect the sign-in. It lasts at most 10 minutes and is removed as soon as sign-in finishes.</p>
        </section>

        <section className="grid gap-2">
          <h2>Questions about privacy</h2>
          <p>Send us a <a href="https://github.com/SriSatyaLokesh/open-secret-santa/security/advisories/new">private report on GitHub</a>. Only the people who run the app can read it. You need a GitHub account.</p>
        </section>
      </article></Card>
      </main>
    </div>
  );
}
