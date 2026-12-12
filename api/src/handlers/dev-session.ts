import { checkRateLimit } from '../lib/rate-limit';
import { jobClient, publicClient } from '../lib/supabase/clients';

const stagingUrl = 'https://yecozsiccsfwphlmxozt.supabase.co';
const localUrl = 'http://127.0.0.1:54321';

export function devLoginAllowed(env = process.env) {
  const url = env.SUPABASE_URL?.replace(/\/$/, '');
  return env.SL_DEV_LOGIN === '1' && (
    (env.SL_ENVIRONMENT === 'local' && url === localUrl)
    || (env.SL_ENVIRONMENT === 'staging' && url === stagingUrl)
  );
}

const visitor = { key: 'visitor', label: 'Visitor', description: 'Browse signed out.' };
const accounts = [
  { key: 'normal', label: 'Normal user', description: 'Use your account and make predictions.', id: '5afe9ed5-8192-c782-f917-ed20dc31f130', name: 'fan42' },
  { key: 'player', label: 'Player', description: 'Open your linked player card.', id: 'cf404ab2-7c3d-9b88-d360-590a9c52aa2d', name: 'fan01' },
  { key: 'captain', label: 'Captain', description: 'Edit your assigned team.', id: '60000000-0000-4000-8000-000000000004', name: 'sydney' },
  { key: 'scorer', label: 'Scorer', description: 'Score assigned matches.', id: '60000000-0000-4000-8000-000000000006', name: 'victor' },
  { key: 'referee', label: 'Referee', description: 'Run the clock and book players.', id: 'fa9d8c61-4549-ef45-8e90-f4d3f9c13f0e', name: 'fan41' },
  { key: 'editor', label: 'Editor', description: 'Manage news in the newsroom.', id: '60000000-0000-4000-8000-000000000005', name: 'catherine' },
  { key: 'dictator', label: 'Dictator', description: 'Open the configuration dashboard.', id: '60000000-0000-4000-8000-000000000001', name: 'lamb' },
];

const headers = { 'Cache-Control': 'no-store' };
const failure = (status: number, message: string) => Response.json({ message }, { status, headers });
const unavailable = () => failure(503, 'Test accounts are unavailable. Try again shortly.');

export async function devSession(request: Request) {
  const url = new URL(request.url);
  const list = url.pathname === '/api/dev/personas' && request.method === 'GET';
  const mint = url.pathname === '/api/dev/session' && request.method === 'POST';
  if (!devLoginAllowed() || (!list && !mint)) return new Response(null, { status: 404, headers });
  if (mint && (request.headers.get('Origin') !== url.origin
    || request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json')) {
    return failure(403, 'Use Test mode from this site.');
  }
  const device = request.headers.get('cf-connecting-ip') ?? 'local';
  if (!checkRateLimit(`dev_${request.method}_${device}`, list ? 60 : 12, 60_000).success) {
    return failure(429, 'Too many Test mode requests. Try again shortly.');
  }

  try {
    if (list) {
      const { data, error } = await jobClient().from('user_roles').select('user_id, role').in('user_id', accounts.map(({ id }) => id));
      if (error) return unavailable();
      return Response.json({ personas: [
        { ...visitor, roles: [] },
        ...accounts.map(({ key, label, description, id }) => ({
          key, label, description, accountId: id,
          roles: data.filter((row) => row.user_id === id).map((row) => row.role).sort(),
        })),
      ] }, { headers });
    }

    const body = await request.json().catch(() => null) as { persona?: unknown } | null;
    const account = accounts.find(({ key }) => key === body?.persona);
    if (!account) return failure(400, 'Choose a Test mode persona.');
    const email = `${account.name}@iiitkottayam.ac.in`;
    const admin = jobClient().auth.admin;
    const fixture = await admin.getUserById(account.id);
    if (fixture.error || fixture.data.user?.email !== email) return unavailable();
    const link = await admin.generateLink({ type: 'magiclink', email });
    if (link.error || link.data.user?.id !== account.id || !link.data.properties?.hashed_token) return unavailable();
    const result = await publicClient().auth.verifyOtp({ type: 'magiclink', token_hash: link.data.properties.hashed_token });
    const session = result.data.session;
    if (result.error || !session || session.user.id !== account.id) return unavailable();
    const { access_token, refresh_token, expires_in } = session;
    return Response.json({ access_token, refresh_token, expires_in, persona: account.key }, { headers });
  } catch {
    return unavailable();
  }
}
