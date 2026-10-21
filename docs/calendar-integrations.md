# Planner calendar integrations

Planner can pull read-only events from multiple Google Calendar and Microsoft Outlook accounts. It does not create, update, or delete provider events.

## Connect an account in the app

1. Open **Settings → Planner & daily logs** (`/settings/planner`).
2. Under **Connected accounts**, choose **Connect Google Calendar** or
   **Connect Microsoft Outlook** and complete the provider consent flow.
3. Choose calendar visibility, Private status, and color for the connected account.
4. Open `/planner` to see its events. Use **Refresh now** on the account in
   Planner settings to pull later changes.

The **Connect** button appears only when that provider's client ID, client
secret, and a valid shared encryption key are configured on the server. A
**Setup required** badge means server configuration is needed first; follow
the steps below. Google sign-in and Google Calendar consent are separate flows.

## Local and hosted setup

For local development, add the variables below to `.env.local`, set
`NEXT_PUBLIC_SITE_URL=http://localhost:3000`, and register the corresponding
localhost callback URL with each provider. Restart the development server after
changing environment variables.

For a hosted app, set the variables in that hosting environment and use its
canonical HTTPS origin for `NEXT_PUBLIC_SITE_URL` and callback registration.
Apply changes through the normal deployment process. Local variables do not
configure an existing hosted deployment.

| Provider | Local callback URL |
| --- | --- |
| Google | `http://localhost:3000/api/calendar-integrations/google/callback` |
| Microsoft | `http://localhost:3000/api/calendar-integrations/microsoft/callback` |

Callback URLs must match the app's origin and provider registration exactly.
These are calendar-specific routes, separate from the Supabase authentication
callback. Keep client secrets and the encryption key server-only, without a
`NEXT_PUBLIC_` prefix.

## Shared configuration

Set the canonical application origin and a dedicated 32-byte token-encryption key:

```env
NEXT_PUBLIC_SITE_URL=https://example.com
CALENDAR_TOKEN_ENCRYPTION_KEY=<output of openssl rand -base64 32>
```

Keep the encryption key stable and secret. Changing or losing it makes stored OAuth credentials unreadable; affected accounts must reconnect.

## Google Calendar

1. Create or select a Google Cloud project and enable the Google Calendar API.
2. Configure the OAuth consent screen.
3. Create a Web application OAuth client.
4. Register this exact redirect URI:
   `https://example.com/api/calendar-integrations/google/callback`
5. Set:

```env
GOOGLE_CALENDAR_CLIENT_ID=
GOOGLE_CALENDAR_CLIENT_SECRET=
```

The app requests identity scopes plus `https://www.googleapis.com/auth/calendar.readonly`, uses authorization-code flow with PKCE and state, and requests offline access for manual refreshes. See Google's [web-server OAuth guide](https://developers.google.com/identity/protocols/oauth2/web-server) and [Calendar authorization scopes](https://developers.google.com/workspace/calendar/api/auth).

## Microsoft Outlook

1. Register an application in Microsoft Entra.
2. Add a Web redirect URI:
   `https://example.com/api/calendar-integrations/microsoft/callback`
3. Add delegated permissions `User.Read` and `Calendars.Read`.
4. Create a client secret and set:

```env
MICROSOFT_CALENDAR_CLIENT_ID=
MICROSOFT_CALENDAR_CLIENT_SECRET=
MICROSOFT_CALENDAR_TENANT=common
```

`common` accepts personal Microsoft accounts and organizational accounts. Replace it with a tenant ID when the deployment must be tenant-restricted. The app also requests `offline_access` and uses authorization-code flow with PKCE and state. See Microsoft's [authorization-code flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) and [permission reference](https://learn.microsoft.com/en-us/graph/permissions-reference#calendarsread).

## Sync behavior

- Connecting an account discovers its calendars and refreshes visible calendars.
- **Refresh now** pulls a bounded ten-week window around the current week.
- Google `events.list` uses `singleEvents=true`; Microsoft uses `calendarView`. Both return expanded occurrences for the requested window.
- Visibility, color, and Private settings are local to re;my.
- External events open in the provider and remain read-only in Planner.
- Legacy Planner JSON export includes safe account metadata and the bounded event
  cache, excluding OAuth ciphertext. Full YAML backup excludes external
  connections and provider caches; reconnect accounts after restoring.
- **Disconnect** removes the account's local cache without deleting provider events.
- Refresh is manual. Background sync, two-way edits, Apple/iCloud CalDAV, and
  ICS import/export are not implemented.
