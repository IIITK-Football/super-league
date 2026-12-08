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

const MATCH_METADATA = {
    "/qf1": () => ({
        title: "Quarter Final 1",
        description: "Anna Ball vs PFC",
        image: "qf1.png"
    }),
    "/qf2": () => ({
        title: "Quarter Final 2",
        description: "KTM BLASTERS vs 23 Balls",
        image: "qf2.png"
    }),
    "/sf1": (opt) => {
        const option = opt || "A";
        const options = {
            A: "Anna Ball vs Mourinho's Pawn",
            B: "PFC vs Mourinho's Pawn"
        };
        return {
            title: "Semifinal 1",
            description: options[option] || options.A,
            image: `sf1_${option}.png`
        };
    },
    "/sf2": (opt) => {
        const option = opt || "A";
        const options = {
            A: "KTM BLASTERS vs Arakkal Strikers",
            B: "23 Balls vs Arakkal Strikers"
        };
        return {
            title: "Semifinal 2",
            description: options[option] || options.A,
            image: `sf2_${option}.png`
        };
    },
    "/lf1": (opt) => {
        const option = opt || "1";
        const options = {
            "1": "Anna Ball vs KTM BLASTERS",
            "2": "Anna Ball vs 23 Balls",
            "3": "Anna Ball vs Arakkal Strikers",
            "4": "PFC vs KTM BLASTERS",
            "5": "PFC vs 23 Balls",
            "6": "PFC vs Arakkal Strikers",
            "7": "Mourinho's Pawn vs KTM BLASTERS",
            "8": "Mourinho's Pawn vs 23 Balls",
            "9": "Mourinho's Pawn vs Arakkal Strikers"
        };
        return {
            title: "3rd Place Playoff",
            description: options[option] || options["1"],
            image: `lf1_${option}.png`
        };
    },
    "/f1": (opt) => {
        const option = opt || "1";
        const options = {
            "1": "Anna Ball vs KTM BLASTERS",
            "2": "Anna Ball vs 23 Balls",
            "3": "Anna Ball vs Arakkal Strikers",
            "4": "PFC vs KTM BLASTERS",
            "5": "PFC vs 23 Balls",
            "6": "PFC vs Arakkal Strikers",
            "7": "Mourinho's Pawn vs KTM BLASTERS",
            "8": "Mourinho's Pawn vs 23 Balls",
            "9": "Mourinho's Pawn vs Arakkal Strikers"
        };
        return {
            title: "Final",
            description: options[option] || options["1"],
            image: `f1_${option}.png`
        };
    }
};

// The division pages share the screenshots taken of the matching page (home, matches, standings, fantasy, rules).
const SECTION_PAGE = /^\/[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z]+)?)?$/;
const SECTION_SHARE = {
    fixtures: { name: "Fixtures", image: "matches", description: "Official fixtures, live scores, and historical match data." },
    standings: { name: "Standings", image: "standings", description: "Current team standings, points table, and goal differences." },
    teams: { name: "Clubs", image: "home", description: "Team rosters, squad details, and individual FUT profiles." },
    stats: { name: "Stats", image: "home", description: "Comprehensive player and team statistics." },
    fantasy: { name: "Fantasy", image: "fantasy", description: "Predict match scores, winners, and top scorers." },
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
    const optionParam = url.searchParams.get("option")?.toUpperCase() || url.searchParams.get("option");

    // Only a real article id is looked up; anything else gets the default tags (and nothing reaches the filter).
    let articleId = null;
    if (path.startsWith("/article/")) {
        const candidate = path.split("/")[2] || "";
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(candidate)) articleId = candidate;
    }

    const join = path.startsWith("/join/");
    let response = await next();
    if (join) {
        response = new Response(response.body, response);
        response.headers.set("Referrer-Policy", "no-referrer");
        response.headers.set("Cache-Control", "private, no-store");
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
    } else if (MATCH_METADATA[path]) {
        const details = MATCH_METADATA[path](optionParam);

        currentTags.title = `${details.title}`;
        currentTags.description = details.description;
        currentTags.image = `${IMAGE_BASE}/${details.image}`;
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
