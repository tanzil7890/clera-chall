/**
 * One-command database setup: bootstrap → migrate → seed. Safe to re-run.
 *
 *   pnpm db:setup            # everything
 *   pnpm db:setup --no-seed  # schema only
 *
 * Runs as the SurrealDB root user (admin work). Nothing else uses root: the
 * edge functions sign in as the database-level editor this script creates,
 * and the dashboard as the read-only viewer.
 */
import { RecordId, Surreal } from "surrealdb";
import {
  communicateAttributes,
  communicatePreferences,
  type Fruit,
} from "../supabase/functions/_shared/generateFruit.ts";
import { toFruitContent } from "../supabase/functions/_shared/db/fruitStore.ts";

const here = new URL(".", import.meta.url);

function env(name: string, fallback?: string): string {
  const value = Deno.env.get(name)?.trim() || fallback;
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

/** Identifiers and passwords are interpolated into DDL, so keep them boring. */
function safe(name: string, value: string): string {
  if (!/^[A-Za-z0-9_\-.]{1,128}$/.test(value)) {
    throw new Error(
      `${name} may only contain letters, digits, "_", "-" and "."`,
    );
  }
  return value;
}

const url = env("SURREAL_ADMIN_URL", "http://127.0.0.1:8000");
const namespace = safe("SURREAL_NAMESPACE", env("SURREAL_NAMESPACE"));
const database = safe("SURREAL_DATABASE", env("SURREAL_DATABASE"));
const appUser = safe("SURREAL_USER", env("SURREAL_USER"));
const appPass = safe("SURREAL_PASS", env("SURREAL_PASS"));
const dashboardUser = safe(
  "SURREAL_DASHBOARD_USER",
  env("SURREAL_DASHBOARD_USER"),
);
const dashboardPass = safe(
  "SURREAL_DASHBOARD_PASS",
  env("SURREAL_DASHBOARD_PASS"),
);
if (dashboardUser === appUser) {
  // OVERWRITE below would silently turn the app user into a read-only one.
  throw new Error("SURREAL_DASHBOARD_USER must differ from SURREAL_USER");
}

const db = new Surreal();
await db.connect(url, {
  authentication: {
    username: env("SURREAL_ROOT_USER"),
    password: env("SURREAL_ROOT_PASS"),
  },
});

try {
  // 1. Bootstrap: namespace, database, least-privilege application user.
  await db.query(`DEFINE NAMESPACE IF NOT EXISTS \`${namespace}\`;`);
  await db.use({ namespace });
  await db.query(`DEFINE DATABASE IF NOT EXISTS \`${database}\`;`);
  await db.use({ namespace, database });
  await db.query(
    `DEFINE USER OVERWRITE \`${appUser}\` ON DATABASE PASSWORD '${appPass}' ROLES EDITOR;`,
  );
  console.log(
    `✓ namespace "${namespace}", database "${database}", user "${appUser}"`,
  );
  // The dashboard only reads, so it gets a user that cannot write.
  await db.query(
    `DEFINE USER OVERWRITE \`${dashboardUser}\` ON DATABASE PASSWORD '${dashboardPass}' ROLES VIEWER;`,
  );
  console.log(`✓ read-only user "${dashboardUser}"`);

  // 2. Migrate: apply each surrealdb/migrations/*.surql once, in name order.
  await db.query(`
    DEFINE TABLE IF NOT EXISTS schema_migration SCHEMAFULL TYPE NORMAL;
    DEFINE FIELD IF NOT EXISTS appliedAt ON schema_migration TYPE datetime DEFAULT time::now() READONLY;
  `);
  const migrationsDir = new URL("migrations/", here);
  const files = [...Deno.readDirSync(migrationsDir)]
    .filter((entry) => entry.isFile && entry.name.endsWith(".surql"))
    .map((entry) => entry.name)
    .sort();
  for (const file of files) {
    const id = new RecordId("schema_migration", file.replace(/\.surql$/, ""));
    const [applied] = await db.query("SELECT * FROM ONLY $id", { id }).json();
    if (applied) {
      console.log(`· ${file} already applied`);
      continue;
    }
    await db.query(await Deno.readTextFile(new URL(file, migrationsDir)));
    await db.query("CREATE $id", { id });
    console.log(`✓ ${file} applied`);
  }

  // 3. Seed: the 40 fruits from data/, with stable ids so re-runs upsert.
  if (!Deno.args.includes("--no-seed")) {
    const seedFile = new URL("../data/raw_apples_and_oranges.json", here);
    const fruits: Fruit[] = JSON.parse(await Deno.readTextFile(seedFile));
    const counters: Record<string, number> = {};
    for (const fruit of fruits) {
      counters[fruit.type] = (counters[fruit.type] ?? 0) + 1;
      const key = `seed_${fruit.type}_${
        String(counters[fruit.type]).padStart(2, "0")
      }`;
      const id = new RecordId("fruit", key);
      const [existing] = await db.query("SELECT id FROM ONLY $id", { id })
        .json();
      if (existing) continue; // keep the original record and its communication text
      const communication = {
        attributes: communicateAttributes(fruit),
        preferences: communicatePreferences(fruit),
      };
      await db.query("CREATE $id CONTENT $content", {
        id,
        content: toFruitContent({ fruit, communication, source: "seed" }),
      });
    }
    const [counts] = await db
      .query(
        "SELECT type, count() AS total FROM fruit GROUP BY type ORDER BY type",
      )
      .json();
    console.log("✓ seed loaded; pool now:", JSON.stringify(counts));
  }
} finally {
  await db.close();
}
