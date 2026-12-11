/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The privacy policy and the terms of use, at /privacy and /terms. Plain words about what the league site keeps, who
// sees it and how to have it removed; Google's sign-in review reads these addresses. Keep them true to the product:
// when the site starts keeping something new, say so here in the same change.
import { SectionHead } from '../components/ui';

const UPDATED = '9 December 2026';
const CONTACT = String(import.meta.env.VITE_CONTACT_EMAIL || '').trim();

const h2 = 'm-0 mt-8 text-name font-bold text-fg';
const p = 'm-0 mt-2 text-base text-fg-muted';
const li = 'mt-1 text-base text-fg-muted';

function Contact() {
  return CONTACT
    ? <>write to <a href={`mailto:${CONTACT}`} className="text-fg underline">{CONTACT}</a></>
    : <>ask the Super League organisers at IIIT Kottayam, through the league&apos;s usual college channels</>;
}

function Page({ title, children }) {
  return (
    <article>
      <SectionHead as="h1" title={title} placement="title-block" />
      <p className="m-0 mb-2 text-label font-bold uppercase text-fg-secondary">Updated {UPDATED}</p>
      {children}
    </article>
  );
}

export function Privacy() {
  return (
    <Page title="Privacy policy">
      <p className={p}>Super League is the inter-hostel and inter-college football league run by students of IIIT Kottayam. This page says what this website keeps about you, who can see it and how to have it removed.</p>

      <h2 className={h2}>What we keep</h2>
      <ul className="m-0 mt-2 list-disc pl-5">
        <li className={li}><b className="text-fg">Your account:</b> your email address and your name. If you sign in with Google we receive basic account information from Google, including your email address and name. We use it to sign you in and identify your league account.</li>
        <li className={li}><b className="text-fg">Registration:</b> if you register to play, your name, roll number, mobile number, hostel, your playing position, preferred foot, jersey number and any other answers the season&apos;s form asks for.</li>
        <li className={li}><b className="text-fg">Your player card:</b> the name on the card, a portrait if you add one, position, rating, stats and play style.</li>
        <li className={li}><b className="text-fg">League activity:</b> the team you play for, matches, goals, assists and cards recorded for you, and your fantasy and prediction entries if you take part.</li>
        <li className={li}><b className="text-fg">Sign-in security:</b> when you sign in, our authentication provider keeps the usual technical records (sign-in times, the session) so that your account stays secure.</li>
      </ul>

      <h2 className={h2}>Who can see it</h2>
      <ul className="m-0 mt-2 list-disc pl-5">
        <li className={li}><b className="text-fg">Everyone</b> can see player cards (name, portrait, position, rating, stats), team rosters, match results, goals, cards and league tables.</li>
        <li className={li}><b className="text-fg">Only you and the league&apos;s dictators</b> (the organisers who run the league) can see your private registration details, including your roll number, mobile number, hostel and registration answers. Captains and scorers do not see them.</li>
        <li className={li}>Captains see the players who are free to join a team by name and card only, never these private details.</li>
        <li className={li}>Changes to sensitive data are recorded in an audit history that only dictators can read.</li>
        <li className={li}>We do not sell your personal data or use it for advertising.</li>
      </ul>

      <h2 className={h2}>Where it is kept</h2>
      <p className={p}>Your data is stored with our database and authentication provider, Supabase, and the website is served by Cloudflare. Portraits and images are stored with Cloudflare. We keep your data for as long as you have an account or the league needs its history; match results and statistics are part of the league&apos;s history.</p>

      <h2 className={h2}>Your choices</h2>
      <p className={p}>You can correct your player card and registration answers yourself while registration is open. To see a copy of what we hold, to correct something you cannot change, or to have your account and personal details deleted, <Contact />. The organisers can explain what can be removed from your account and what is kept in the league’s match history.</p>

      <h2 className={h2}>Changes</h2>
      <p className={p}>If we change what we keep or who sees it, we update this page and its date before the change goes live.</p>
    </Page>
  );
}

export function Terms() {
  return (
    <Page title="Terms of use">
      <p className={p}>These terms apply when you use the Super League website.</p>

      <h2 className={h2}>Who may use it</h2>
      <p className={p}>Anyone can read the public pages. To create an account, use an email address the organisers have allowed. One person, one account: do not share your sign-in or register for someone else.</p>

      <h2 className={h2}>Registering and playing</h2>
      <p className={p}>Give true details when you register: the organisers rely on your name and roll number to build teams and check eligibility. The organisers may refuse, correct or remove a registration that is false, and decide teams, fixtures and results. The league&apos;s rules for each season are published on its Rules page.</p>

      <h2 className={h2}>What you add</h2>
      <p className={p}>A portrait or card detail you add must be yours to share and suitable for a college sports site. You allow the league to show it on the site as part of your player card. Do not misuse the site, try to reach other people&apos;s data, or interfere with how it works.</p>

      <h2 className={h2}>The service</h2>
      <p className={p}>The site is run by students without charge and without any guarantee. Fixtures, results and statistics are as recorded by the league&apos;s scorers and can be corrected afterwards. We may change or stop parts of the site, and we may suspend an account that breaks these terms.</p>

      <h2 className={h2}>Your data</h2>
      <p className={p}>What we keep and how to have it removed is in the <a href="/privacy" className="text-fg underline">privacy policy</a>.</p>

      <h2 className={h2}>Questions</h2>
      <p className={p}>For anything about these terms, <Contact />.</p>
    </Page>
  );
}
