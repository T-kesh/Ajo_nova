import { Account, Keypair, rpc, xdr } from '@stellar/stellar-sdk';
import { ApiError } from './transaction';

// SDK getAccount catches every ledger error as "not found". Keep network errors intact.
export async function lookupAccount(reader: Pick<rpc.Server, 'getLedgerEntries'>, address: string) {
  const key = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: Keypair.fromPublicKey(address).xdrPublicKey() }));
  const response = await reader.getLedgerEntries(key);
  const entry = response.entries[0]?.val;
  if (!entry) throw new ApiError(409, 'ACCOUNT_NOT_FUNDED', 'Activate this account with test XLM before building a transaction.');
  if (entry.type !== 'account') throw new ApiError(502, 'INVALID_RPC_RESPONSE', 'RPC returned an unexpected account entry.');
  return new Account(address, entry.value.seqNum.toString());
}
