/** Roost: IPC channels for linking a Nido account (main/nidoLink.ts, renderer/nidoLink.ts). */
export const NIDO_LINK_SIGN = 'nido-link:sign'
export const NIDO_LINK_CANCEL_SIGN = 'nido-link:cancel-sign'
export const NIDO_LINK_READ_SIGNERS = 'nido-link:read-signers'

export interface NidoLinkSignRequest {
  account: string
  message: string
}
