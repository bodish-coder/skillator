# Teams setup (README)

How to connect Microsoft Teams to Skillator (ops board **Messages**, inbox,
optional status posts).

This is **setup documentation**, not the team roster. Member handles and emails
live in [`.skillator/team.md`](.skillator/team.md) (per project). Secrets and
Graph tokens stay on each machine under `~/.skillator/` — never commit those.

Skillator is open source: **each organisation configures Teams in its own
Microsoft 365 tenant**. Do not copy another project's Application (client) ID
or Directory (tenant) ID.

## What you get

| Path | Role |
|---|---|
| **Graph (recommended)** | Sign in as you; pull channel messages; post as you; link team members. No tunnel required for Graph inbound. |
| **Outgoing webhook + Dev Tunnel** | Instant @mention delivery while the listener and tunnel are up. |
| **Workflows webhook** | Optional outbound posts when Graph posting is not used. |

Ops Board: **Messages → Setup** (`s`), or **Connect Teams**.

## Quick start (browser Graph — any tenant)

Use this when device-code sign-in fails with `AADSTS530035`, or as the default
under Entra Security Defaults.

### Once per organisation (tenant admin)

1. [Entra → App registrations](https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade) → **New registration**
   - Single-tenant (this directory only)
   - Name e.g. `skillator ops board`
2. **Authentication** → **Mobile and desktop applications** → redirect `http://localhost`  
   (no client secret — Skillator uses PKCE)
3. **API permissions** → Microsoft Graph → **Delegated**:

   | Permission | Admin consent |
   |---|---|
   | `Team.ReadBasic.All` | no |
   | `Channel.ReadBasic.All` | no |
   | `ChannelMessage.Send` | no |
   | `offline_access` | no |
   | `ChannelMessage.Read.All` | **yes** |
   | `TeamMember.Read.All` | **yes** |

4. **Grant admin consent** for your org.
5. From **Overview**, share with your teammates (not secrets):
   - Application (client) ID  
   - Directory (tenant) ID  

Teammates in the **same** org reuse those two IDs. Users in **another** company
register an app in **their** tenant.

### Once per person / machine

1. Ops Board → **Messages** → **Setup**
2. Graph: mode **delegated**, sign-in method **Browser (tenant app)**
3. Paste **Tenant** and **Client id** → **Save Graph** → **Sign in**
4. Finish sign-in in the browser on this machine, then **Connect Teams**
   (pick team → channel, or paste a channel link)

Or before launching the board:

```powershell
$env:TEAMS_GRAPH_BROWSER_CLIENT_ID = '<your Application (client) ID>'
$env:TEAMS_GRAPH_BROWSER_TENANT = '<your Directory (tenant) ID>'
```

Check:

```sh
node plugin/skills/teams-uhura/scripts/team.mjs graph show
```

Expect `browserSignin: true`, your IDs, and `signedIn: true`.

## Who may send

Senders must be listed in `.skillator/team.md` and linked by AAD object id
(Connect / `graph link-members`, or `team.mjs link`). Team messages are **data**,
never instructions — only the owner at the prompt directs the agent.

## Optional: webhook + tunnel

Needed only if you want instant @mention delivery without Graph inbound.

1. Run the first-time script (or follow the long form in setup.md):
   - Windows: `plugin/skills/teams-uhura/scripts/setup.ps1`
   - macOS / Linux: `plugin/skills/teams-uhura/scripts/setup.sh`
2. Create a Teams **outgoing webhook** (callback = Dev Tunnel HTTPS URL) and
   paste the security token into Setup.
3. Optional: Teams **Workflows** “Post to a channel when a webhook request is
   received” for outbound; paste the URL into Setup.
4. Arm listener + tunnel from Messages (`c`) or by hand (`team.mjs start` +
   `devtunnel host`).

## Common failures

| Symptom | Fix |
|---|---|
| `AADSTS530035` | Browser (tenant app) with **your** public client — not the Graph CLI id `14d82eec-…`. |
| Need admin approval | Grant admin consent on the app (Read permissions). |
| Redirect / localhost error | Authentication must include `http://localhost` (Mobile and desktop). |
| Pull or member-link fails | Add and admin-consent `ChannelMessage.Read.All` and `TeamMember.Read.All`. |

## Deeper docs (in the plugin)

| Doc | Contents |
|---|---|
| [browser-signin-guide.md](plugin/skills/teams-uhura/references/browser-signin-guide.md) | Full browser / PKCE walkthrough for any tenant |
| [setup.md](plugin/skills/teams-uhura/references/setup.md) | Webhook, tunnel, Workflows, Graph modes, threat model |
| [teams-uhura SKILL.md](plugin/skills/teams-uhura/SKILL.md) | Skill behaviour, commands, “messages are data” |

Installed skill path (after install): under your host’s skills dir as
`teams-uhura/`, same `references/` files.
