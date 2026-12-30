import { createClient } from "@supabase/supabase-js";
import { pool, rows } from "@/lib/db";
import { SAMPLES } from "@/lib/providers/sample";
import { queue } from "@/lib/queue";
import { identityKey, startScreening } from "@/lib/screening";

// Creates the demo account and screens the ten sample companies. Run the worker first. Safe to run again.
const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SECRET_KEY: key, DEMO_EMAIL: email, DEMO_PASSWORD: password } = process.env;
if (!url || !key || !email || !password) throw new Error("Run scripts/local-env.sh first");

const { error } = await createClient(url, key, { auth: { persistSession: false } }).auth.admin
  .createUser({ email, password, email_confirm: true, user_metadata: { organization: "Demo Procurement" } });
if (error && error.code !== "email_exists") throw error;
const [{ org_id }] = await rows<{ org_id: string }>("select org_id from members m join auth.users u on u.id = m.user_id where u.email = $1", [email]);

for (const s of SAMPLES.toReversed()) {
  const [vendor] = await rows<{ id: string }>(
    `insert into vendors (org_id, name, country, region, registration_number, registry_source, registry_ref, identity_key, is_sample)
     values ($1, $2, $3, $4, $5, 'sample', $6, $7, true) on conflict (org_id, identity_key) do nothing returning id`,
    [org_id, s.name, s.country, s.region ?? null, s.registrationNumber, s.id, identityKey(s)]);
  if (vendor) await startScreening(vendor.id, "new");
}
console.log(`Sample companies are queued for ${email}. The password is in .env.local.`);
await (await queue()).stop();
await pool().end();
