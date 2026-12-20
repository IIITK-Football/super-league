// Link previews resolve their current access rules before rendering. The route table names the requested scope.
// The database supplies safe metadata for public and sign-in-required pages.

/* global HTMLRewriter -- Cloudflare Workers runtime */
import { matchShareRoute } from './share/routes.js';
import { escape, renderShareTags } from './share/tags.js';

// Proof for Google Search Console that the league owns this site (Google sign-in branding needs it). Served here, not
// from public/, because Pages redirects a *.html file to its extensionless address and Google does not follow that.
export const GOOGLE_VERIFICATION_FILE = 'googleaa7cd2ee0785d335.html';

async function lookup({ env, request }, route) {
    try {
        if (env.API) {
            const url = new URL('/api/share/meta', request.url);
            url.search = new URLSearchParams({ scope: route.scope, params: JSON.stringify(route.params) });
            const headers = new Headers();
            for (const name of ['CF-Connecting-IP', 'User-Agent']) {
                const value = request.headers.get(name);
                if (value) headers.set(name, value);
            }
            const result = await env.API.fetch(new Request(url, { headers }));
            if (result.status === 404) return { ok: true, meta: null };
            return result.ok ? { ok: true, meta: (await result.json()).data } : { ok: false };
        }
        if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return { ok: false };
        // Local Pages can use the publishable key when it runs without the API binding.
        // Publishable keys are not JWTs: sent as `apikey` only, never as an Authorization Bearer token.
        const result = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/share_meta`, {
            method: 'POST',
            headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
            body: JSON.stringify({ p_scope: route.scope, p_params: route.params }),
        });
        return result.ok ? { ok: true, meta: await result.json() } : { ok: false };
    } catch {
        return { ok: false };
    }
}

// The access policy can change between requests. Resolve it before emitting preview tags.
async function resolve(context, route) {
    const answer = await lookup(context, route);
    return answer.ok ? answer.meta : null;
}

const removeTag = { element(element) { element.remove(); } };

const STAGING_HOST = 'develop.super-league.pages.dev';

async function publicPreview(context, route, url) {
    const headers = {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'private, no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Robots-Tag': 'noindex',
    };
    const { method } = context.request;
    if (method !== 'GET' && method !== 'HEAD') return new Response(null, { status: 405, headers });
    if (!route || !['/s/:code', '/j/:token'].includes(route.path)) return new Response(null, { status: 404, headers });
    const meta = await resolve(context, route);
    if (!meta) return new Response(null, { status: 404, headers });
    const path = route.private ? `/join/${route.params.token}` : meta.path;
    if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') || path.includes('\\')) {
        return new Response(null, { status: 404, headers });
    }
    const target = new URL(path, url.origin);
    if (target.origin !== url.origin || /^\/(s|j)\//.test(target.pathname)) return new Response(null, { status: 404, headers });
    const imageUrl = meta.image?.url ? new URL(meta.image.url, url.origin) : null;
    const fallback = meta.fallback_image;
    if (!imageUrl || (imageUrl.origin === url.origin && imageUrl.pathname !== fallback?.url)) meta.image = fallback;
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(meta.title)}</title>${renderShareTags(meta, url.origin)}</head><body><a id="open" href="${escape(target.href)}">Open</a><script>location.replace(document.getElementById('open').href)</script></body></html>`;
    return new Response(method === 'HEAD' ? null : html, { headers });
}

export async function onRequest(context) {
    const { request, next } = context;
    const url = new URL(request.url);
    if (url.pathname === `/${GOOGLE_VERIFICATION_FILE}`) {
        return new Response(`google-site-verification: ${GOOGLE_VERIFICATION_FILE}`, {
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
    }
    const route = matchShareRoute(url.pathname);
    if (url.hostname === STAGING_HOST && /^\/(s|j)\//.test(url.pathname)) return publicPreview(context, route, url);
    let response = await next();
    if (route?.private) {
        response = new Response(response.body, response);
        response.headers.set('Referrer-Policy', 'no-referrer');
        response.headers.set('Cache-Control', 'private, no-store');
    }
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('text/html')) return response;
    if (!route) {
        // Pages serves the app shell for unknown URLs. Keep its body so the router can show the missing page.
        const { pathname } = url;
        if (response.status !== 200 || (request.method !== 'GET' && request.method !== 'HEAD') ||
            pathname === '/index.html' || pathname === '/api' || pathname.startsWith('/api/') ||
            matchShareRoute(pathname.toLowerCase())) return response;
        return new Response(request.method === 'HEAD' ? null : response.body, { headers: response.headers, status: 404 });
    }

    const meta = await resolve(context, route);
    if (!meta) return response;
    response = new Response(response.body, response);
    response.headers.set('Cache-Control', 'private, no-store');
    return new HTMLRewriter()
        .on('meta[property^="og:"]', removeTag)
        .on('meta[name^="twitter:"]', removeTag)
        .on('meta[name="description"]', removeTag)
        .on('title', { element(element) { element.setInnerContent(meta.title); } })
        .on('head', { element(element) { element.append(renderShareTags(meta, url.origin), { html: true }); } })
        .transform(response);
}
