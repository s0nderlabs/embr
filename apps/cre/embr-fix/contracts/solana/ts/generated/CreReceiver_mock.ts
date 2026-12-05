// Code generated - DO NOT EDIT.
import { addSolanaContractMock, type SolanaContractMock, type SolanaMock } from '@chainlink/cre-sdk/test'

import { CRE_RECEIVER_PROGRAM_ID } from './CreReceiver'

export type CreReceiverMock = SolanaContractMock

/**
 * Registers a CreReceiver program mock on a SolanaMock instance.
 * The Solana CRE capability is write-only, so the mock routes writeReport
 * calls targeting this program's ID; set the returned mock's writeReport
 * property to define the reply.
 */
export function newCreReceiverMock(
  solanaMock: SolanaMock,
  programId: string | Uint8Array = CRE_RECEIVER_PROGRAM_ID,
): CreReceiverMock {
  return addSolanaContractMock(solanaMock, { programId })
}
