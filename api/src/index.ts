// Worker entry. Text settings come from the Worker's bindings, which nodejs_compat exposes as process.env; the R2
// bucket bindings are objects, so they are handed to the storage module on every request.
import { configProblem, createApp, setRelease } from './app';
import { jobClient } from './lib/supabase/clients';
import { bindBuckets } from './lib/storage';

const app = createApp();

export default {
  async scheduled() {
    const problem = configProblem();
    if (problem) throw new Error(problem);
    const { error } = await jobClient().rpc('expire_match_clocks');
    if (error) throw new Error('Could not expire match clocks', { cause: error });
  },
  fetch: (request: Request, env: Record<string, unknown>, ctx: unknown) => {
    bindBuckets(env ?? {});
    setRelease(env?.CF_VERSION_METADATA as { id?: string; tag?: string } | undefined);
    return app.fetch(request, env, ctx as never);
  },
};
