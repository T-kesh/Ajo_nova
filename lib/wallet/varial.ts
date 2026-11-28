import { StrKey } from '@stellar/stellar-sdk';
import { stellarConfig } from '../stellar/config';

type WalletError = { error?: { message?: string } };
export interface VarialProvider {
  isConnected(): Promise<{ isConnected: boolean } & WalletError>;
  isAllowed(): Promise<{ isAllowed: boolean } & WalletError>;
  requestAccess(): Promise<{ address: string } & WalletError>;
  getAddress(): Promise<{ address: string } & WalletError>;
  getNetworkDetails(): Promise<{ networkPassphrase: string } & WalletError>;
  signTransaction(xdr: string, options: { networkPassphrase: string; address: string }): Promise<{ signedTxXdr: string; signerAddress: string } & WalletError>;
}

function checkError(result: WalletError) {
  if (result.error) throw new Error(result.error.message || 'Varial rejected the request.');
}

export async function readVarial(provider: VarialProvider, prompt: boolean): Promise<string | null> {
  let detected = false;
  for (let attempt = 0; attempt < (prompt ? 3 : 1); attempt++) {
    const installed = await provider.isConnected();
    checkError(installed);
    if (installed.isConnected) { detected = true; break; }
    if (prompt && attempt < 2) await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (!detected) {
    if (!prompt) return null;
    throw new Error('Varial did not respond on this page. Reload this browser tab after installation, unlock Varial, and check its site-access permission for this address.');
  }
  if (!prompt) {
    const allowed = await provider.isAllowed();
    checkError(allowed);
    if (!allowed.isAllowed) return null;
  }
  const account = await (prompt ? provider.requestAccess() : provider.getAddress());
  checkError(account);
  if (!StrKey.isValidEd25519PublicKey(account.address)) throw new Error('Varial did not return a public address. Unlock the wallet and try again.');
  const network = await provider.getNetworkDetails();
  checkError(network);
  if (network.networkPassphrase !== stellarConfig.networkPassphrase) throw new Error('Switch Varial to Stellar Testnet, then reconnect.');
  return account.address;
}

export async function signWithVarial(provider: VarialProvider, unsignedXdr: string, address: string) {
  if (await readVarial(provider, false) !== address) throw new Error('Wallet account changed. Reconnect and prepare a new transaction.');
  const signed = await provider.signTransaction(unsignedXdr, { networkPassphrase: stellarConfig.networkPassphrase, address });
  checkError(signed);
  if (!signed.signedTxXdr || signed.signerAddress !== address) throw new Error('Varial did not sign with the expected account.');
  if (await readVarial(provider, false) !== address) throw new Error('Wallet account changed while signing. No transaction was submitted.');
  return signed.signedTxXdr;
}
