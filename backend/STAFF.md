# Staff accounts

TableFlow uses Better Auth's email/password provider and native D1 adapter. Each identity has one restaurant assignment and one role. A restaurant with several staff members provisions a separate login for each person. The server reads the assignment from D1 on every authenticated request. Only the sign-in and sign-out endpoints are public auth routes. [Better Auth D1 support](https://better-auth.com/blog/1-5)

## Local development

Open `http://localhost:5173` to match the cookie and origin configuration. Malabar House has `waiter@tableflow.test`, `kitchen@tableflow.test`, `cashier@tableflow.test` and `manager@tableflow.test`. For Deccan Canteen, append `2` to the local part, such as `waiter2@tableflow.test`. The development-only password is `TableFlow-Local1!`. Startup reapplies fixtures without replacing roles or password hashes.

## Provision production staff

Apply both remote migrations first and insert the restaurant and its menu and tables using your own data. From `backend/` with dependencies installed, set the Cloudflare CLI credentials for the intended account and set `TABLEFLOW_STAFF_PASSWORD` from your secret manager to a unique 14–128 character password. Provide the remote Wrangler configuration file as the first argument. Supply an existing restaurant ID, a role, a unique email and a display name.

```sh
node scripts/provision-staff.mjs wrangler.remote.json YOUR_RESTAURANT_ID waiter waiter@example.com "Waiter Name"
```

The provisioner hashes the password using Better Auth and imports the account, credential and membership into the selected D1 binding. It deletes the temporary import file after completion. Clear `TABLEFLOW_STAFF_PASSWORD` from the calling shell after use. Deliver the initial password through the restaurant's private credential channel. Sign in through the configured HTTPS application origin.

To revoke access, remove the user's staff membership in D1. To deprovision the identity, delete the corresponding `user` row by ID. Foreign keys remove their credentials and sessions. Financial and order audit entries retain the actor ID. During a password reset, deprovision the old identity and provision a fresh account for the same email. The new account receives a new audit ID.
