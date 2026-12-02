# Optional: Feature flags

**Docs:** [feature-flags.md — The features table](../../../../docs/feature-flags.md#the-features-table), [feature-flags.md — Defining features](../../../../docs/feature-flags.md#defining-features), [feature-flags.md — Checking features](../../../../docs/feature-flags.md#checking-features), [feature-flags.md — Sharing features with pages](../../../../docs/feature-flags.md#sharing-features-with-pages), [feature-flags.md — Middleware](../../../../docs/feature-flags.md#middleware), [feature-flags.md — Purging features](../../../../docs/feature-flags.md#purging-features), [lottery.md](../../../../docs/lottery.md)

## Goal
- Roll out a "Beta banner" feature to about 50% of users. Each user always gets the same result on every request.
- Turn the feature on or off per user without redeploying.

## What's new
| Laravel PHP (Pennant) | Laravel for Rust |
|---|---|
| `Feature::define('beta-banner', fn (User $u) => ...)` | `#[flag] pub fn beta_banner(user: &User) -> bool` |
| `Feature::for($user)->active('beta-banner')` | `user.features().active(features::beta_banner).await?` |
| `Feature::for($user)->all()` | `user.features().all().await?` |
| `EnsureFeaturesAreActive` middleware | `RequireFeature::new(features::beta_banner)` |

- The flag function runs **only once** per user. The result is stored in the `features` table, and later checks read from the table.
- `#[flag]` generates a unit struct with the same name as the function, so a misspelled flag name doesn't compile.
- A flag that takes `&User` is always inactive for guests. To include guests, take `Option<&User>`.

## Steps
### 1. The `features` table
```bash
docker compose exec app laravel make:migration create_features_table
```
`app/database/migrations/<timestamp>_create_features_table.rs` (replace the whole file)
```rust
laravel::feature::table!();
```
```bash
docker compose exec app laravel migrate
```

### 2. Define the flag
`app/src/features.rs` (new)
```rust
use laravel::feature::flag;
use laravel::lottery::Lottery;

use crate::models::User;

#[flag]
pub fn beta_banner(_user: &User) -> bool {
    Lottery::odds(1, 2).draw()
}
```

`app/src/lib.rs` (edit)
```rust
pub mod features;
```

### 3. Share flags with every page
`app/src/http/middleware/handle_inertia_requests.rs` (edit)
```rust
async fn share(&self, request: &Request) -> laravel::Result<Props> {
    let user: Option<User> = request.user().await?;
    let features = user.features().all().await?;

    Ok(props! {
        name => laravel::config().app.name.clone(),
        "auth.user" => user,
        features,
        status => request.session().ok().and_then(|session| session.get::<String>("status")),
    })
}
```
- Compute `features` before `props!`, because `"auth.user" => user` takes ownership of `user`.

### 4. Show the banner
`app/resources/js/pages/Posts/Index.tsx` (edit)
```tsx
interface SharedProps {
    auth: { user: { id: number; name: string } | null };
    features: { beta_banner?: boolean };
    [key: string]: unknown;
}

// inside the component, replacing the old line that reads `user`:
const { auth, features } = usePage<SharedProps>().props;
const user = auth.user;

// at the top of <main>:
{features.beta_banner && <p className="rounded bg-yellow-100 p-2 text-sm">Bạn đang dùng bản beta.</p>}
```

## Check
```bash
docker compose exec postgres psql -U postgres -d laravel -c 'select name, scope, value from features'
docker compose exec app laravel feature:purge beta_banner
```
- Log in as Test User and then as Khien and open `/posts`. Each one either has the banner or doesn't, and the result stays the same no matter how often you press F5.
- The `features` table has one row per user that has been checked.
- Run `feature:purge` and press F5: Laravel deletes the stored values and draws the lottery again.

## Notes
- Hiding the banner on the frontend doesn't protect any route. To block a route entirely, attach `.middleware(RequireFeature::new(features::beta_banner))` to it. An inactive flag returns `400`.
- Naming a variable `beta_banner` clashes with the struct `#[flag]` generates. Always write `features::beta_banner`.
- To turn it on or off by hand for one user (for example in an admin handler): `user.features().activate(features::beta_banner).await?` / `.deactivate(...)` ([Updating values](../../../../docs/feature-flags.md#updating-values)).
