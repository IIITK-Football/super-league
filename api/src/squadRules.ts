// Squad composition rules and the scouting pool. A dictator sets a season's rules; a captain sees how their team stands
// against them; a free agent says how captains see them. Every call uses the caller's own client, so the database decides
// who may do what and the audit names the person. The rules themselves are checked by the database on every signing path.
import { dictatorRoute, idRoute, isObject, jsonBody, rpc, seasonRoute } from './teamingRoutes';

const rules = dictatorRoute('squad_rules', (supabase, season) => rpc(supabase, 'squad_rules', { p_season: season }));

const saveRules = dictatorRoute('save_squad_rules', async (supabase, season, request) => {
  const { rules: list } = await jsonBody(request);
  if (!Array.isArray(list) || list.length > 10 || list.some((rule) => !isObject(rule))) throw { status: 400 };
  return rpc(supabase, 'save_squad_rules', { p_season: season, p_rules: list });
});

// How the team stands against each rule (counts only), for its captain or a dictator.
const status = idRoute('squad_rule_status', (supabase, entry) => rpc(supabase, 'squad_rule_status', { p_entry: entry }));

const myScouting = seasonRoute('my_scouting', ({ supabase, season }) => rpc(supabase, 'my_scouting', { p_season: season }));

const saveScouting = seasonRoute('set_my_scouting', async ({ supabase, season }, request) => {
  const body = await jsonBody(request);
  const note = body.looking_for;
  if ((note != null && typeof note !== 'string') || typeof body.listed !== 'boolean') throw { status: 400 };
  return rpc(supabase, 'set_my_scouting', { p_season: season, p_looking_for: note ?? null, p_listed: body.listed });
});

export const squadRulesAdmin = { GET: rules, PUT: saveRules };
export const squadRuleStatus = { GET: status };
export const scoutingProfile = { GET: myScouting, PUT: saveScouting };
