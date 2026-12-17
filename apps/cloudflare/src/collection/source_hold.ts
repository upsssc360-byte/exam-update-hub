/** Non-configurable deny gate; not a network firewall or an egress implementation.
 * A future removal needs independently verified pinning, rights and authorization.
 */
export function requireSourceCollectionReady(): void {
  throw new Error('SOURCE_COLLECTION_HARD_HOLD');
}
