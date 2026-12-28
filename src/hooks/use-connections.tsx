/**
 * The circle screen's data and actions. Loads my connections and outstanding invite
 * codes, and wraps create / redeem / revoke / accept / remove / block. Security is the
 * database's; this just sequences calls and refreshes.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';

import { useAccount } from '@/hooks/use-account';
import {
  acceptConnection,
  blockConnection,
  confirmCircleNotes,
  createInvite,
  listConnections,
  listMyInvites,
  redeemInvite,
  removeConnection,
  revokeInvite,
  type Connection,
  type InviteCode,
  type RedeemResult,
} from '@/sync/connections';

export interface CircleState {
  loading: boolean;
  error: string | null;
  myCode: InviteCode | null;
  incoming: Connection[];
  outgoing: Connection[];
  accepted: Connection[];
  /** Whether the person has ever accepted a connection (drives the first-time note step). */
  hasAcceptedBefore: boolean;
  reload: () => Promise<void>;
  createCode: () => Promise<void>;
  revokeCode: () => Promise<void>;
  redeem: (code: string) => Promise<RedeemResult>;
  /** Accept a request; confirm the given circle notes first (first-time sharing choice). */
  accept: (connectionId: number, confirmNoteClientIds?: string[]) => Promise<void>;
  remove: (connectionId: number) => Promise<void>;
  block: (connectionId: number) => Promise<void>;
}

export function useConnections(): CircleState {
  const { account } = useAccount();
  const userId = account?.userId ?? null;
  const [loading, setLoading] = useState(userId != null);
  const [error, setError] = useState<string | null>(null);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [myCode, setMyCode] = useState<InviteCode | null>(null);

  // No state is set before the first await, so this is safe to call from an effect.
  const reload = useCallback(async () => {
    if (!userId) return;
    try {
      const [conns, invites] = await Promise.all([listConnections(userId), listMyInvites()]);
      setConnections(conns);
      setMyCode(invites[0] ?? null);
      setError(null);
    } catch {
      setError('Couldn’t load your circle. Check your connection.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    let active = true;
    void (async () => {
      if (!userId) return;
      try {
        const [conns, invites] = await Promise.all([listConnections(userId), listMyInvites()]);
        if (!active) return;
        setConnections(conns);
        setMyCode(invites[0] ?? null);
        setError(null);
      } catch {
        if (active) setError('Couldn’t load your circle. Check your connection.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [userId]);

  const createCode = useCallback(async () => {
    setError(null);
    try {
      const code = await createInvite();
      setMyCode(code);
    } catch {
      setError('Couldn’t make a code. Try again.');
    }
  }, []);

  const revokeCode = useCallback(async () => {
    if (!myCode) return;
    setError(null);
    try {
      await revokeInvite(myCode.inviteId);
      setMyCode(null);
    } catch {
      setError('Couldn’t revoke the code. Try again.');
    }
  }, [myCode]);

  const redeem = useCallback(
    async (code: string) => {
      const result = await redeemInvite(code);
      if (result.status === 'pending' || result.status === 'accepted') await reload();
      return result;
    },
    [reload],
  );

  const accept = useCallback(
    async (connectionId: number, confirmNoteClientIds?: string[]) => {
      if (confirmNoteClientIds && confirmNoteClientIds.length > 0) {
        await confirmCircleNotes(confirmNoteClientIds);
      }
      await acceptConnection(connectionId);
      await reload();
    },
    [reload],
  );

  const remove = useCallback(
    async (connectionId: number) => {
      await removeConnection(connectionId);
      await reload();
    },
    [reload],
  );

  const block = useCallback(
    async (connectionId: number) => {
      await blockConnection(connectionId);
      await reload();
    },
    [reload],
  );

  const { incoming, outgoing, accepted } = useMemo(() => {
    const incoming = connections.filter((c) => c.status === 'pending' && c.direction === 'incoming');
    const outgoing = connections.filter((c) => c.status === 'pending' && c.direction === 'outgoing');
    const accepted = connections.filter((c) => c.status === 'accepted');
    return { incoming, outgoing, accepted };
  }, [connections]);

  return {
    loading,
    error,
    myCode,
    incoming,
    outgoing,
    accepted,
    hasAcceptedBefore: accepted.length > 0,
    reload,
    createCode,
    revokeCode,
    redeem,
    accept,
    remove,
    block,
  };
}
