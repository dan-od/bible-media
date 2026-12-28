/**
 * Finding a person. There is no name lookup in this product — people are found only by
 * a token handed to them. A Finder turns such a token into a connection request. The
 * only token today is a typed invite code; a QR Finder can become a second
 * implementation later (it would decode the QR, then redeem exactly the same way), so
 * the screens depend on this interface, not on code redemption directly.
 */
import { redeemInvite, type RedeemResult } from './connections';

export interface Finder {
  /** Turn a token (a typed code, a scanned QR payload, …) into a connection request. */
  redeem(token: string): Promise<RedeemResult>;
}

/** The first Finder: the token is a code the person typed in. */
export const codeFinder: Finder = {
  redeem: (token) => redeemInvite(token),
};
