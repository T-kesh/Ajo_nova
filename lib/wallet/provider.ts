import type { VarialProvider } from './varial';

export async function loadVarialProvider(): Promise<VarialProvider> {
  // The published UMD/CJS SDK exposes its API through the default export.
  // Dynamic-import namespace objects do not reliably expose named API methods.
  const sdk = await import('@stellar/varial-sdk');
  return sdk.default;
}
