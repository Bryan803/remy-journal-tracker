# Planner calendar integrations

Planner can pull read-only events from multiple Google Calendar and Microsoft Outlook accounts. It does not create, update, or delete provider events.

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
- Visibility, color, and Private settings are local to re;My.
- External events open in the provider and remain read-only in Planner.
- OAuth ciphertext is excluded from Planner JSON exports; safe account metadata and the bounded event cache are included.
