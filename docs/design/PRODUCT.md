# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Mostly college students on their phones, following a campus football (soccer) league: live scores, standings, player leaders, fantasy and news, often at or near the pitch. Role users do focused jobs: scorers record match events pitchside on a phone, captains edit their team's details and player cards, editors publish news, and dictators configure divisions and seasons.

## Product Purpose
One shared home for every division and season of the league. Visitors pick a division and season and see its fixtures, live matches, tables, brackets, player stats, fantasy and news. It succeeds when a fan can check a live score or the table in seconds, and when a scorer can log a goal without fumbling.

## Positioning
The league's own platform, run by the people who run the league: canonical match events, reusable FUT-style player identities across seasons, and configurable divisions (league, knockout or both), rather than a generic fixtures app.

## Operating Context
Outdoor phone use in daylight and at night matches; quick glances between plays; sharing scores and cards with friends. Divisions and seasons are data, each with its own sections and rules. A legacy World Cup archive lives separately at /wc.

## Capabilities and Constraints
React/Vite frontend on Cloudflare Pages, Tailwind v4, Supabase auth and data. Six roles: normal user, captain, scorer, referee, editor, dictator. Vocabulary: division, season. Labels, sections and divisions come from the backend and are never hardcoded.

## Brand Commitments
Name: Super League. Voice: serious, official, like a real broadcaster or federation. The crest, colours and type may all be redesigned. Each team has its own colour and logo. The identity is Super League's own, never a copy of another organisation's.

## Evidence on Hand
Real clubs, players, matches and news from the application data. No photo library yet; the league has short video clips the owner supplies.

## Product Principles
- Glanceable first: score, minute and table position read at arm's length on a phone.
- One system for every division; no division gets its own visual language without a reason.
- Authority over hype: precise, official presentation.
- Role tools are calm, fast and hard to misuse.

## Accessibility & Inclusion
WCAG AA contrast, visible keyboard focus, reduced-motion support, and touch targets of 44px or more.
