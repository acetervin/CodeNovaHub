// shortcut: the free Supabase plan pauses a project after a week of low activity, so this asks the hub's database
// for one row twice a day. Delete this folder (and the Worker) once the hub moves to self-hosted Supabase.
// A failure shows as an errored cron event in the Cloudflare dashboard; Supabase also emails before it pauses.
export default {
  async scheduled(_event, env) {
    const base = env.SUPABASE_URL?.trim(), key = env.SUPABASE_PUBLISHABLE_KEY?.trim();
    if (!base || !key) throw new Error("Missing secrets: run wrangler secret put SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY");
    // Logged out, row-level security answers with an empty list, but it is still a real database query.
    const url = `${base}/rest/v1/pay_methods?select=id&limit=1`;
    let last = "";
    for (let tryNo = 1; tryNo <= 3; tryNo++) {
      try {
        const res = await fetch(url, { headers: { apikey: key } });
        if (res.ok) return console.log(`Supabase answered ${res.status} on try ${tryNo}`);
        last = `${res.status} ${(await res.text()).slice(0, 200)}`;
      } catch (e) {
        last = String(e);
      }
      if (tryNo < 3) await new Promise((r) => setTimeout(r, 20_000));
    }
    throw new Error(`Supabase didn't answer after 3 tries: ${last}`);
  },
};
