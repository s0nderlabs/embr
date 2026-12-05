// Code generated - DO NOT EDIT.
import { addSolanaContractMock, type SolanaContractMock, type SolanaMock } from '@chainlink/cre-sdk/test'

import { EMBR_PROGRAM_ID } from './Embr'

export type EmbrMock = SolanaContractMock

/**
 * Registers a Embr program mock on a SolanaMock instance.
 * The Solana CRE capability is write-only, so the mock routes writeReport
 * calls targeting this program's ID; set the returned mock's writeReport
 * property to define the reply.
 */
export function newEmbrMock(
  solanaMock: SolanaMock,
  programId: string | Uint8Array = EMBR_PROGRAM_ID,
): EmbrMock {
  return addSolanaContractMock(solanaMock, { programId })
}
