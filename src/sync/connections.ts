/**
 * The circle: invite codes and connections, over Supabase. Security lives in the
 * database (migrations 14–16): these are thin wrappers over the SECURITY DEFINER
 * functions and the participant-only reads. Any error throws, so callers can report it.
 *
 * Discovery is by invite code only — there is no name lookup, handle or directory to
 * call. Redemption is rate-limited in the database; a wrong, expired, used or revoked
 * code all come back as `failed`, so nothing here can tell whether a code exists.
 */
import { supabase } from '@/lib/supabase';

export type ConnectionStatus = 'pending' | 'accepted' | 'blocked';

/** The result the redeem function returns. 'failed' never says why — by design. */
export type RedeemResult =
  | { status: 'pending' | 'accepted'; connectionId: number; already: boolean }
  | { status: 'own_code' }
  | { status: 'failed' };

export interface InviteCode {
  code: string;
  expiresAt: string;
  inviteId: number;
}

/** A connection as the person needs to see it, with the other party resolved. */
export interface Connection {
  id: number;
  otherId: string;
  status: ConnectionStatus;
  /** 'incoming' = they redeemed my code and I decide; 'outgoing' = I'm waiting on them. */
  direction: 'incoming' | 'outgoing';
  /** The other person's name — only known once accepted (profiles open to connections then). */
  name: string | null;
}

function client() {
  if (!supabase) throw new Error('Sign-in is not set up in this build.');
  return supabase;
}

/** Mint a fresh single-use code to hand to someone in person. */
export async function createInvite(): Promise<InviteCode> {
  const { data, error } = await client().rpc('create_connection_invite');
  if (error) throw error;
  const d = data as { code: string; expires_at: string; invite_id: number };
  return { code: d.code, expiresAt: d.expires_at, inviteId: d.invite_id };
}

/** Revoke one of my own unused codes. */
export async function revokeInvite(inviteId: number): Promise<void> {
  const { error } = await client().rpc('revoke_connection_invite', { p_invite_id: inviteId });
  if (error) throw error;
}

/** My outstanding (unredeemed, unexpired) codes. */
export async function listMyInvites(): Promise<InviteCode[]> {
  const { data, error } = await client()
    .from('connection_invites')
    .select('id, code, expires_at, redeemed_at')
    .is('redeemed_at', null)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r) => ({ code: r.code, expiresAt: r.expires_at, inviteId: r.id }));
}

/** Redeem a code someone handed me. Returns the resulting state (or 'failed'/'own_code'). */
export async function redeemInvite(code: string): Promise<RedeemResult> {
  const { data, error } = await client().rpc('redeem_connection_invite', { p_code: code });
  if (error) throw error;
  return data as RedeemResult;
}

/** Accept a pending request someone sent me by redeeming my code. */
export async function acceptConnection(connectionId: number): Promise<void> {
  const { error } = await client().rpc('accept_connection', { p_connection_id: connectionId });
  if (error) throw error;
}

/** Confirm which of my circle notes a connection may see (by their local client ids). */
export async function confirmCircleNotes(clientIds: string[]): Promise<number> {
  if (clientIds.length === 0) return 0;
  const { data, error } = await client().rpc('confirm_circle_notes', { p_client_ids: clientIds });
  if (error) throw error;
  return (data as number) ?? 0;
}

/** Remove a connection (also hard-deletes the one-to-one message thread, by DB trigger). */
export async function removeConnection(connectionId: number): Promise<void> {
  const { error } = await client().from('connections').delete().eq('id', connectionId);
  if (error) throw error;
}

/** Block a connection: a participant may set it to 'blocked' (never to 'accepted'). */
export async function blockConnection(connectionId: number): Promise<void> {
  const { error } = await client().from('connections').update({ status: 'blocked' }).eq('id', connectionId);
  if (error) throw error;
}

/** A connection row straight from the table, before the other party is resolved. */
export interface ConnectionRow {
  id: number;
  user_low: string;
  user_high: string;
  status: ConnectionStatus;
  requested_by: string | null;
}

/**
 * Resolve raw rows for display. The other party is whichever id isn't mine; direction
 * is 'outgoing' when I'm the requester (I redeemed their code and wait on them) and
 * 'incoming' when they are (they redeemed mine and I decide). A name is attached only
 * for accepted connections — profiles open to me only then, so a pending request is
 * deliberately nameless. Pure, so the mapping is tested without a server.
 */
export function mapConnectionRows(
  rows: ConnectionRow[],
  myUserId: string,
  nameOf: (otherId: string) => string | null,
): Connection[] {
  return rows.map((r) => {
    const otherId = r.user_low === myUserId ? r.user_high : r.user_low;
    return {
      id: r.id,
      otherId,
      status: r.status,
      direction: r.requested_by === myUserId ? 'outgoing' : 'incoming',
      name: r.status === 'accepted' ? nameOf(otherId) : null,
    };
  });
}

/**
 * Everyone I'm connected to or have a request with, resolved for display. Reads only my
 * own rows (RLS). Names come from profiles, which open to me only once accepted, so a
 * pending request has no name — which is the point: a leaked code shows "someone", and I
 * confirm it from the in-person context, not from a name the server hands me.
 */
export async function listConnections(myUserId: string): Promise<Connection[]> {
  const { data, error } = await client()
    .from('connections')
    .select('id, user_low, user_high, status, requested_by')
    .order('created_at', { ascending: false });
  if (error) throw error;
  const rows = (data ?? []) as ConnectionRow[];

  const acceptedIds = rows.filter((r) => r.status === 'accepted').map((r) => (r.user_low === myUserId ? r.user_high : r.user_low));
  const names = new Map<string, string>();
  if (acceptedIds.length > 0) {
    const { data: profiles, error: pErr } = await client()
      .from('profiles')
      .select('id, display_name')
      .in('id', acceptedIds);
    if (pErr) throw pErr;
    for (const p of profiles ?? []) names.set(p.id as string, p.display_name as string);
  }
  return mapConnectionRows(rows, myUserId, (id) => names.get(id) ?? null);
}
