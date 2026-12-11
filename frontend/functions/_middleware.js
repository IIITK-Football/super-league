class MetaTagRewriter {
    constructor(tags) {
        this.tags = tags;
    }

    element(element) {
        const property = element.getAttribute("property") || element.getAttribute("name");

        if (property === "og:title" || property === "twitter:title") {
            element.setAttribute("content", this.tags.title);
        }
        if (property === "og:image" || property === "twitter:image") {
            element.setAttribute("content", this.tags.image);
        }
        if (property === "og:description" || property === "twitter:description") {
            element.setAttribute("content", this.tags.description);
        }
    }
}

// The division pages share the screenshots taken of the matching page (home, matches, standings, rules). Fantasy needs
// sign-in, so a screenshot of it would be the login page: it shares the home picture.
const SECTION_PAGE = /^\/[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z]+)?)?$/;
const SECTION_SHARE = {
    fixtures: { name: "Fixtures", image: "matches", description: "Official fixtures, live scores, and historical match data." },
    standings: { name: "Standings", image: "standings", description: "Current team standings, points table, and goal differences." },
    teams: { name: "Clubs", image: "home", description: "Team rosters, squad details, and individual FUT profiles." },
    stats: { name: "Stats", image: "home", description: "Comprehensive player and team statistics." },
    fantasy: { name: "Fantasy", image: "home", description: "Predict match scores, winners, and top scorers." },
    news: { name: "News", image: "home", description: "League news and match reports." },
    rules: { name: "Rules", image: "rules", description: "Official tournament regulations and fantasy scoring guidelines." },
    registration: { name: "Registration", image: "home", description: "Register for the season." },
};

async function preview(env, rpc, payload) {
    if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return null;
    try {
        const result = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${rpc}`, {
            method: "POST",
            headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json" },
            body: JSON.stringify(payload),
        });
        return result.ok ? await result.json() : null;
    } catch {
        return null;
    }
}

export async function onRequest(context) {
    const { request, next, env } = context;
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/$/, "") || "/";

    // Only a real article id is looked up; anything else gets the default tags (and nothing reaches the filter).
    let articleId = null;
    if (path.startsWith("/article/")) {
        const candidate = path.split("/")[2] || "";
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(candidate)) articleId = candidate;
    }

    const join = path.startsWith("/join/");
    const share = /^\/go\/([a-z0-9]+(?:-[a-z0-9]+)*)(?:\/([a-z0-9]+(?:-[a-z0-9]+)*))?$/.exec(path);
    let response = await next();
    if (join) {
        response = new Response(response.body, response);
        response.headers.set("Referrer-Policy", "no-referrer");
        response.headers.set("Cache-Control", "private, no-store");
    }
    if (share) {
        // The preview follows the live match, so it may be cached only briefly.
        response = new Response(response.body, response);
        response.headers.set("Cache-Control", "public, max-age=0, s-maxage=30");
    }
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("text/html")) return response;

    // Share images are served by the Worker from its screenshot bucket binding, on the site's own origin.
    const IMAGE_BASE = `${url.origin}/api/media/screenshot`;

    let currentTags = {
        title: "Super League - IIIT Kottayam",
        description: "Official portal for The Super League at IIIT Kottayam. Access match schedules, recent results, and league announcements.",
        image: `${IMAGE_BASE}/home.png`
    };

    // The lookup needs the project URL and the publishable key. Without them the default share tags are
    // served instead of sending a request that cannot succeed.
    if (join) {
        const token = path.split("/")[2] || "";
        const team = /^\/join\/[0-9a-f]{64}$/.test(path)
            ? await preview(env, "join_link_preview", { p_token: token })
            : null;
        currentTags.title = "Team invite | Super League";
        currentTags.description = "Open Super League to check this team invite.";
        if (team?.state === "active") {
            currentTags.title = `Join ${team.team} · ${team.division} ${team.season}`;
            currentTags.description = "Open the team invite in Super League.";
            if (team.logo_url) currentTags.image = new URL(team.logo_url, url.origin).href;
        }
    } else if (articleId && env.SUPABASE_URL && env.SUPABASE_PUBLISHABLE_KEY) {
        try {
            // Publishable keys are not JWTs: send them as `apikey` only, never as an Authorization Bearer token.
            const supabaseResponse = await fetch(
                `${env.SUPABASE_URL}/rest/v1/newsletter?id=eq.${encodeURIComponent(articleId)}&select=title,summary,image_url`,
                {
                    headers: {
                        apikey: env.SUPABASE_PUBLISHABLE_KEY
                    }
                }
            );

            if (supabaseResponse.ok) {
                const data = await supabaseResponse.json();
                if (data?.[0]) {
                    currentTags.title = data[0].title || "Newsletter | Super League";

                    const rawSummary = data[0].summary || currentTags.description;
                    currentTags.description = rawSummary.replace(/[\r\n]+/g, " ").trim();

                    if (data[0].image_url) {
                        currentTags.image = data[0].image_url;
                    }
                }
            }
        } catch (err) {
            console.error(err);
        }
    } else if (share) {
        // A division's share link: the content and the destination come from one answer, so the preview matches
        // where the link opens. Without it (or for a hidden season) the default tags stay.
        const found = await preview(env, "share_target", { p_division: share[1], p_season: share[2] ?? null });
        if (found) {
            const match = found.match;
            const when = match?.date ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(match.date)) : null;
            currentTags.title = found.title || (match ? `${match.home} vs ${match.away}` : `${found.division_name} | Super League`);
            currentTags.description = found.description
                || (match ? `${found.division_name} · ${found.season_name}${match.status === "live" ? " · Live now" : when ? ` · ${when}` : ""}` : `${found.division_name} · ${found.season_name}`);
            if (found.image_url) currentTags.image = new URL(found.image_url, url.origin).href;
        }
    } else if (["/", "/fantasy", "/wc", "/matches", "/standings", "/clubs", "/statistics", "/legends", "/rules"].includes(path)) {
        const customNames = {
            "/": "Home",
            "/wc": "FIFA World Cup 2026 Fantasy"
        };

        const filename = path === "/" ? "home" : path.slice(1);
        const pageName = customNames[path] || (path.slice(1).charAt(0).toUpperCase() + path.slice(2));

        const descriptions = {
            "/": "Official portal for The Super League at IIIT Kottayam. Access match schedules, recent results, and league announcements.",
            "/fantasy": "Predict match scores, winners, and top scorers.",
            "/wc": "[NOW LIVE] World Cup Fantasy bracket. Predict group stage standings and complete the interactive knockout bracket through to the final.",
            "/matches": "Official fixtures, live scores, and historical match data.",
            "/standings": "Current team standings, points table, and goal differences.",
            "/clubs": "Team rosters, squad details, and individual FUT profiles.",
            "/statistics": "Comprehensive player and team statistics.",
            "/rules": "Official tournament regulations and fantasy scoring guidelines.",
            "/legends": "Hall of fame and historical records of The Super League."
        };

        currentTags.title = `${pageName} | Super League`;
        currentTags.image = `${IMAGE_BASE}/${filename}.png`;
        currentTags.description = descriptions[path] || currentTags.description;
    } else if (SECTION_PAGE.test(path)) {
        // A division's pages: /<division>, /<division>/<season> and /<division>/<season>/<section>.
        const section = path.split("/")[3];
        const page = SECTION_SHARE[section];
        if (page) {
            currentTags.title = `${page.name} | Super League`;
            currentTags.description = page.description;
            currentTags.image = `${IMAGE_BASE}/${page.image}.png`;
        }
        if (section === "registration") {
            const [, division, season] = path.split("/");
            const registration = await preview(env, "registration_share", { p_division: division, p_season: season });
            if (registration?.phase === "open" && registration.closes_at) {
                const close = new Date(registration.closes_at);
                if (Number.isFinite(close.getTime())) {
                    const date = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(close);
                    currentTags.title = `Registration open · closes ${date}`;
                    currentTags.description = `${registration.division} · ${registration.season}`;
                }
            }
        }
    }

    return new HTMLRewriter().on("meta", new MetaTagRewriter(currentTags)).transform(response);
}
