# D-12 decision: registration and teaming

Resolved by the owner on 2026-12-03. Applies to SL-115, SL-045, SL-113 and SL-114. It supersedes SL-045's capacity and
ordered-promotion scenario and SL-107 (folded into SL-113). The capability boundaries of
`SL-003-role-capability-matrix.md` hold except for the one narrow amendment in point 6.

## Decision

1. **Registration is self-service and confirmed by rules.** A verified account that is eligible and whose identity
   resolves is confirmed the moment it submits, before the season's registration close. A dictator reviews only
   exceptions: a private identity correction and an ambiguous legacy match.
2. **No waitlist and no player capacity.** Anyone who registers before the close is in. After the close the server
   refuses new submissions and edits, so a person who did not register is out. A submission already in review stays
   registered on time and is resolved by a dictator after the close. Room is limited only by the number of teams
   and the squad maximum.
3. **Captains apply in registration.** An applicant can request to captain a returning or new team. A dictator approves
   a short list in one action. One atomic function per captain creates or reuses the team, creates the season's team
   entry, assigns the captain (D-03) and places the captain on the roster. A retry leaves one result.
4. **Players and captains team up by mutual consent during the teaming window.** Confirmed, unplaced players form the
   free-agent pool. A roster place is created only when both sides agree and the squad maximum allows it:
   - a captain invites a pool player and the player accepts;
   - a player asks a team and its captain accepts;
   - a player uses a team's join link.

   One roster place per player per season is already a database constraint. A placement cancels the player's other
   pending offers. A player may leave, and a captain may release a player who joined through an offer, while the window is
   open. After it closes only a dictator changes rosters.
5. **Leftover players are placed by hand.** At teaming close nothing is placed automatically. The dictator's
   Unplaced players screen lists every confirmed free agent with a suggested team (a hint only), lets the dictator edit
   the player's FUT details first, and places each player on the dictator's explicit confirmation. Manage rosters
   offers the same "Place on team" action.
6. **Role matrix amendment (narrow).** A captain with a writable assignment (D-03 addendum) may cause a roster place
   for the exact team entry only through an accepted offer or join link inside the teaming window, and may release a
   player who joined that way. Captains still cannot create, rename, link or remove a player identity, edit any
   protected identity field, see private application answers, or add a player directly. Dictators keep every
   roster power.
7. **Private answers stay private.** Application answers (phone, hostel, room and every custom answer) are visible to the
   applicant and to dictators. Captains see a free agent's public card data only: name, position, rating, play style
   and career line. There is no captain-visible phone number.
8. **Each season has its own form.** Built-in fields (legal name and roll number from identity, phone, residence, hostel,
   room, preferred positions, foot and number) are Hidden, Optional or Required per season, with label, help and a
   validation pattern, plus custom questions and conditions. Patterns are enforced in the database and mirrored in the
   browser, and refused when too long, when invalid in either engine, or when they use backreferences or lookbehind.
   Every published form is a numbered version that submitted applications keep.
9. **No fees.** Registration has no payment step and tracks no payment.
10. **Notifications are in-app only.** Offers and status show on the season Registration page, with a badge in the
    account menu. No email is added.
11. **Not in this phase:** squad composition rules and a scouting pool (a later item, SL-116).
12. **Addresses carry both division and season** (SL-115): every section is `/<division>/<season>/<section>`.
