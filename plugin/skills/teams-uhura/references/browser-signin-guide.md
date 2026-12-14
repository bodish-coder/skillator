# Browser Graph sign-in (any Microsoft 365 tenant)

Skillator is open source. **Each organisation registers its own Entra app** in
**its** Microsoft 365 tenant. Do not reuse another project's Application
(client) ID or Directory (tenant) ID — those only work for that tenant's users.

Use this when device-code sign-in fails with `AADSTS530035` (Security Defaults
block device code), or when you prefer browser / PKCE sign-in from day one.

One public client per tenant is enough. Teammates in the **same** org reuse that
app's client ID and tenant ID, then each person signs in as themselves on their
own machine. Tokens stay in `~/.skillator/teams/` on that machine only.

## Who does what

| Role | Once per tenant | Once per person / machine |
|---|---|---|
| Tenant admin (or anyone who can create app registrations + grant admin consent) | Create the app, set redirect, add Graph permissions, grant admin consent | — |
| Each Skillator user | — | Paste client ID + tenant into Ops Board (or env), choose Browser sign-in, Sign in |

## 1. Register a public client (tenant admin, once)

1. Open [Entra app registrations](https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade)
   while signed into **your** organisation's directory.
2. **New registration**
   - Name: e.g. `skillator ops board` (any clear name)
   - Supported account types: **Accounts in this organizational directory only**
     (single tenant)
   - Redirect URI: skip for now (set in Authentication next)
3. **Authentication** → **Add a platform** → **Mobile and desktop applications**
   - Tick / add redirect URI: `http://localhost`
   - No client secret. Skillator uses PKCE.
4. **API permissions** → **Microsoft Graph** → **Delegated** — add:

   | Permission | Admin consent |
   |---|---|
   | `Team.ReadBasic.All` | no |
   | `Channel.ReadBasic.All` | no |
   | `ChannelMessage.Send` | no |
   | `offline_access` | no (often added automatically) |
   | `ChannelMessage.Read.All` | **yes** — channel pull |
   | `TeamMember.Read.All` | **yes** — link team members |

   `User.Read` may already be present; leave it.
5. **Grant admin consent for \<your org\>** so the two Read permissions show
   **Granted**.
6. From **Overview**, copy and keep for your team (these are not secrets):
   - **Application (client) ID**
   - **Directory (tenant) ID**

Share those two GUIDs with teammates in your org (wiki, password manager note,
onboarding doc). Outside your tenant they are useless for sign-in.

## 2. Each user: configure Ops Board and sign in

1. Open the Ops Board → **Messages** → **Setup** (or `s`).
2. **Microsoft Graph** / sign-in section:
   - Mode: **delegated**
   - Sign-in method: **Browser (tenant app)**
   - **Tenant**: your Directory (tenant) ID
   - **Client id**: your Application (client) ID
3. **Save Graph**.
4. **Sign in to Microsoft Graph** (or **Connect Teams**).
   - The system browser opens on **this** machine.
   - Sign in with **your** work account in that tenant.
   - Return to the board when it says signed in.
5. **Connect Teams** (if you have not already): pick team → channel → inbound /
   outbound → Connect.

Channel link is optional when Connect can list teams; otherwise paste
**… → Get link to channel**.

### Or from PowerShell before launching the board

```powershell
$env:TEAMS_GRAPH_BROWSER_CLIENT_ID = '<your Application (client) ID>'
$env:TEAMS_GRAPH_BROWSER_TENANT = '<your Directory (tenant) ID>'
```

Launch the board from **that same** shell so it inherits both. Values must be
GUIDs from **your** registration.

Settings land in `~/.skillator/teams.json` (this user only). Tokens in
`~/.skillator/teams/graph-token.json`. Never commit either file.

## 3. Check

```sh
node <SKILL>/scripts/team.mjs graph show
```

Expect `browserSignin: true`, your `clientId` and `tenant`, and `signedIn: true`
after a successful browser sign-in. Then Messages `p` pulls, or Connect runs the
first pull.

## Common failures

| Symptom | Fix |
|---|---|
| `AADSTS530035` on device code | Use **Browser (tenant app)** with your own public client (this guide). |
| Still using client `14d82eec-…` | That is Microsoft Graph Command Line Tools; many tenants block it. Paste **your** Application (client) ID. |
| "Need admin approval" | Tenant admin must **Grant admin consent** on the app (step 1.5). |
| Redirect / localhost error | Authentication platform must include `http://localhost` under Mobile and desktop. |
| Pull or link-members fails; Connect works | Add and admin-consent `ChannelMessage.Read.All` and `TeamMember.Read.All`. |
| Teammate in another company | They register an app in **their** tenant — not yours. |

## See also

- Full Teams setup and threat model: [setup.md](setup.md) (section 7, Browser
  sign-in with PKCE)
- Microsoft: [Desktop app registration](https://learn.microsoft.com/en-us/entra/identity-platform/scenario-desktop-app-registration)
