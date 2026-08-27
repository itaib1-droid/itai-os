import { prisma } from "@/lib/prisma";

// Thin Google Calendar REST client. Deliberately uses fetch() rather than the
// `googleapis` package — we need four endpoints, and that package is heavy.
//
// The refresh token was captured at sign-in (the Calendar scope is requested
// up front in auth.ts), so this never needs a second consent flow.

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const CAL_BASE = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

export type GoogleEvent = {
  id: string;
  summary?: string;
  status?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  updated?: string;
};

/**
 * Exchanges the stored refresh token for a fresh access token. Google only
 * returns a refresh token on first consent, so we never overwrite ours —
 * we just cache the short-lived access token back onto the Account row.
 */
export async function getAccessToken(): Promise<string> {
  const account = await prisma.account.findFirst({ where: { provider: "google" } });
  if (!account?.refresh_token) {
    throw new Error(
      "No Google refresh token stored — sign out and sign in again to reconnect Google Calendar."
    );
  }

  // Reuse the cached access token while it's still valid (60s safety margin).
  const nowSec = Math.floor(Date.now() / 1000);
  if (account.access_token && account.expires_at && account.expires_at - 60 > nowSec) {
    return account.access_token;
  }

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.AUTH_GOOGLE_ID ?? "",
      client_secret: process.env.AUTH_GOOGLE_SECRET ?? "",
      refresh_token: account.refresh_token,
      grant_type: "refresh_token",
    }),
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`Google token refresh failed (${res.status}): ${detail.slice(0, 300)}`);
  }

  const data = (await res.json()) as { access_token: string; expires_in: number };
  await prisma.account.update({
    where: { id: account.id },
    data: {
      access_token: data.access_token,
      expires_at: nowSec + (data.expires_in ?? 3600),
    },
  });
  return data.access_token;
}

async function calendarFetch(path: string, init: RequestInit = {}) {
  const token = await getAccessToken();
  const res = await fetch(`${CAL_BASE}${path}`, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
  });
  if (!res.ok && res.status !== 404 && res.status !== 410) {
    const detail = await res.text();
    throw new Error(`Google Calendar API ${res.status}: ${detail.slice(0, 300)}`);
  }
  return res;
}

/** Lists events in a time window, following pagination. */
export async function listGoogleEvents(timeMin: Date, timeMax: Date): Promise<GoogleEvent[]> {
  const events: GoogleEvent[] = [];
  let pageToken: string | undefined;

  do {
    const params = new URLSearchParams({
      timeMin: timeMin.toISOString(),
      timeMax: timeMax.toISOString(),
      singleEvents: "true", // expand recurring events into instances
      orderBy: "startTime",
      maxResults: "250",
    });
    if (pageToken) params.set("pageToken", pageToken);

    const res = await calendarFetch(`?${params.toString()}`);
    const data = (await res.json()) as { items?: GoogleEvent[]; nextPageToken?: string };
    events.push(...(data.items ?? []));
    pageToken = data.nextPageToken;
  } while (pageToken);

  return events;
}

export async function createGoogleEvent(input: {
  title: string;
  startsAt: Date;
  endsAt: Date;
}): Promise<string | null> {
  const res = await calendarFetch("", {
    method: "POST",
    body: JSON.stringify({
      summary: input.title,
      start: { dateTime: input.startsAt.toISOString() },
      end: { dateTime: input.endsAt.toISOString() },
    }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { id?: string };
  return data.id ?? null;
}

export async function updateGoogleEvent(
  googleEventId: string,
  input: { title: string; startsAt: Date; endsAt: Date }
): Promise<void> {
  await calendarFetch(`/${encodeURIComponent(googleEventId)}`, {
    method: "PATCH",
    body: JSON.stringify({
      summary: input.title,
      start: { dateTime: input.startsAt.toISOString() },
      end: { dateTime: input.endsAt.toISOString() },
    }),
  });
}

export async function deleteGoogleEvent(googleEventId: string): Promise<void> {
  // 404/410 are tolerated by calendarFetch — the event being already gone on
  // Google's side is a success for our purposes, not an error.
  await calendarFetch(`/${encodeURIComponent(googleEventId)}`, { method: "DELETE" });
}
