// Code generated - DO NOT EDIT.
import {
  getArrayCodec,
  getBooleanCodec,
  getI64Codec,
  getStructCodec,
  getU16Codec,
  getU32Codec,
  getU64Codec,
  getU8Codec,
} from '@solana/codecs'
import { getAddressCodec, type Address } from '@solana/addresses'
import {
  adaptTrigger,
  anchorCPILogTriggerConfig,
  bytesToBase64,
  bytesToHex,
  calculateAccountsHash,
  encodeBorshVecU32,
  encodeForwarderReport,
  prepareSolanaReportRequest,
  prepareSubkeyValue,
  type Runtime,
  type SolanaAccountMeta,
  SolanaClient,
  solanaAccountMetasToJson,
  solanaAddressToBytes,
  type SolanaComputeConfig,
  type SolanaDecodedLog,
  type SolanaFilterLogTriggerRequestJson,
  type SolanaLog,
  type SolanaLogTriggerOptions,
  type SolanaSubkeyConfigJson,
  type SolanaValueComparatorJson,
  type Trigger,
} from '@chainlink/cre-sdk'

export const EMBR_PROGRAM_ID = 'embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj'

export const EMBR_IDL = {"address":"embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj","metadata":{"name":"embr","version":"0.1.0","spec":"0.1.0","description":"embr: trade the daily price of AI compute"},"instructions":[{"name":"agent_trade","discriminator":[48,10,93,214,254,229,133,51],"accounts":[{"name":"agent","signer":true,"relations":["allowance"]},{"name":"rent_payer","docs":["Pays the rent of a daily Position and becomes its rent_payer."],"writable":true,"signer":true},{"name":"allowance","writable":true,"pda":{"seeds":[{"kind":"const","value":[97,103,101,110,116]},{"kind":"account","path":"allowance.owner","account":"AgentAllowance"},{"kind":"account","path":"agent"}]}},{"name":"owner","relations":["allowance"]},{"name":"config","pda":{"seeds":[{"kind":"const","value":[99,111,110,102,105,103]}]}},{"name":"gpu_index"},{"name":"series","writable":true,"pda":{"seeds":[{"kind":"const","value":[115,101,114,105,101,115]},{"kind":"account","path":"series.gpu_index","account":"Series"},{"kind":"account","path":"series.month","account":"Series"}]}},{"name":"side_mint","writable":true},{"name":"owner_tok","writable":true},{"name":"owner_usd","writable":true},{"name":"position","writable":true},{"name":"vault","writable":true,"pda":{"seeds":[{"kind":"const","value":[118,97,117,108,116]},{"kind":"account","path":"series"}]}},{"name":"exec","pda":{"seeds":[{"kind":"const","value":[101,120,101,99]}]}},{"name":"exec_usd","writable":true,"pda":{"seeds":[{"kind":"const","value":[101,120,101,99,95,117,115,100]}]}},{"name":"exec_tok","writable":true,"pda":{"seeds":[{"kind":"const","value":[101,120,101,99,95,116,111,107]},{"kind":"account","path":"side_mint"}]}},{"name":"phoenix_program"},{"name":"phoenix_log_authority","address":"7aDTsspkQNGKmrexAN7FLx9oxU3iPczSSvHNggyuqYkR"},{"name":"market","writable":true},{"name":"base_vault","writable":true},{"name":"quote_vault","writable":true},{"name":"token_program","address":"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"},{"name":"system_program","address":"11111111111111111111111111111111"}],"args":[{"name":"side","type":"u8"},{"name":"q","type":"u64"},{"name":"max_price","type":"u32"},{"name":"daily","type":"bool"},{"name":"nonce","type":"u64"}]},{"name":"approve_trade","discriminator":[7,254,199,234,17,251,210,183],"accounts":[{"name":"owner","signer":true,"relations":["allowance"]},{"name":"rent_payer","docs":["Pays the rent of a daily Position and becomes its rent_payer."],"writable":true,"signer":true},{"name":"allowance","writable":true,"pda":{"seeds":[{"kind":"const","value":[97,103,101,110,116]},{"kind":"account","path":"owner"},{"kind":"account","path":"allowance.agent","account":"AgentAllowance"}]},"relations":["approval"]},{"name":"approval","writable":true,"pda":{"seeds":[{"kind":"const","value":[97,112,112,114,111,118,97,108]},{"kind":"account","path":"allowance"},{"kind":"account","path":"approval.nonce","account":"Approval"}]}},{"name":"approval_rent_payer","writable":true},{"name":"config","pda":{"seeds":[{"kind":"const","value":[99,111,110,102,105,103]}]}},{"name":"gpu_index"},{"name":"series","writable":true,"pda":{"seeds":[{"kind":"const","value":[115,101,114,105,101,115]},{"kind":"account","path":"series.gpu_index","account":"Series"},{"kind":"account","path":"series.month","account":"Series"}]},"relations":["approval"]},{"name":"side_mint","writable":true},{"name":"owner_tok","writable":true},{"name":"owner_usd","writable":true},{"name":"position","writable":true},{"name":"vault","writable":true,"pda":{"seeds":[{"kind":"const","value":[118,97,117,108,116]},{"kind":"account","path":"series"}]}},{"name":"exec","pda":{"seeds":[{"kind":"const","value":[101,120,101,99]}]}},{"name":"exec_usd","writable":true,"pda":{"seeds":[{"kind":"const","value":[101,120,101,99,95,117,115,100]}]}},{"name":"exec_tok","writable":true,"pda":{"seeds":[{"kind":"const","value":[101,120,101,99,95,116,111,107]},{"kind":"account","path":"side_mint"}]}},{"name":"phoenix_program"},{"name":"phoenix_log_authority","address":"7aDTsspkQNGKmrexAN7FLx9oxU3iPczSSvHNggyuqYkR"},{"name":"market","writable":true},{"name":"base_vault","writable":true},{"name":"quote_vault","writable":true},{"name":"token_program","address":"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"},{"name":"system_program","address":"11111111111111111111111111111111"}],"args":[]},{"name":"cancel_intent","discriminator":[67,73,238,244,208,89,225,59],"accounts":[{"name":"owner","signer":true,"relations":["intent"]},{"name":"intent","writable":true,"pda":{"seeds":[{"kind":"const","value":[105,110,116,101,110,116]},{"kind":"account","path":"intent.owner","account":"Intent"},{"kind":"account","path":"intent.nonce","account":"Intent"}]}},{"name":"rent_payer","writable":true,"relations":["intent"]},{"name":"exec","pda":{"seeds":[{"kind":"const","value":[101,120,101,99]}]}},{"name":"exec_usd","writable":true,"pda":{"seeds":[{"kind":"const","value":[101,120,101,99,95,117,115,100]}]}},{"name":"owner_usd","writable":true},{"name":"token_program","address":"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"}],"args":[]},{"name":"carry_fix","discriminator":[244,228,135,49,69,188,41,235],"accounts":[{"name":"caller","docs":["Anyone after the grace period; a poster any time after the day ended."],"signer":true},{"name":"gpu_index","writable":true}],"args":[{"name":"day","type":"u32"}]},{"name":"claim","discriminator":[62,198,214,193,213,159,108,210],"accounts":[{"name":"gpu_index"},{"name":"series","writable":true,"pda":{"seeds":[{"kind":"const","value":[115,101,114,105,101,115]},{"kind":"account","path":"series.gpu_index","account":"Series"},{"kind":"account","path":"series.month","account":"Series"}]},"relations":["position"]},{"name":"position","writable":true},{"name":"vault","writable":true,"pda":{"seeds":[{"kind":"const","value":[118,97,117,108,116]},{"kind":"account","path":"series"}]}},{"name":"payee_usd","docs":["The stored payee's tUSD account."],"writable":true},{"name":"token_program","address":"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"}],"args":[]},{"name":"claim_many","docs":["remaining_accounts: (position, payee tUSD account) pairs; bad pairs are skipped."],"discriminator":[239,76,176,190,112,53,176,100],"accounts":[{"name":"gpu_index"},{"name":"series","writable":true,"pda":{"seeds":[{"kind":"const","value":[115,101,114,105,101,115]},{"kind":"account","path":"series.gpu_index","account":"Series"},{"kind":"account","path":"series.month","account":"Series"}]}},{"name":"vault","writable":true,"pda":{"seeds":[{"kind":"const","value":[118,97,117,108,116]},{"kind":"account","path":"series"}]}},{"name":"token_program","address":"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"}],"args":[]},{"name":"close_approval","docs":["Anyone, after expires_ts: closes the Approval and refunds its rent."],"discriminator":[134,50,229,207,67,161,148,203],"accounts":[{"name":"approval","writable":true,"pda":{"seeds":[{"kind":"const","value":[97,112,112,114,111,118,97,108]},{"kind":"account","path":"approval.allowance","account":"Approval"},{"kind":"account","path":"approval.nonce","account":"Approval"}]}},{"name":"rent_payer","writable":true,"relations":["approval"]}],"args":[]},{"name":"create_allowance","discriminator":[190,211,142,34,59,121,122,141],"accounts":[{"name":"owner","signer":true},{"name":"rent_payer","writable":true,"signer":true},{"name":"allowance","writable":true,"pda":{"seeds":[{"kind":"const","value":[97,103,101,110,116]},{"kind":"account","path":"owner"},{"kind":"arg","path":"agent"}]}},{"name":"owner_usd","writable":true},{"name":"exec","pda":{"seeds":[{"kind":"const","value":[101,120,101,99]}]}},{"name":"exec_usd","writable":true,"pda":{"seeds":[{"kind":"const","value":[101,120,101,99,95,117,115,100]}]}},{"name":"token_program","address":"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"},{"name":"system_program","address":"11111111111111111111111111111111"}],"args":[{"name":"agent","type":"pubkey"},{"name":"budget","type":"u64"},{"name":"cap_per_trade","type":"u64"},{"name":"trades_per_day","type":"u8"},{"name":"end_ts","type":"i64"}]},{"name":"create_intent","discriminator":[216,214,79,121,23,194,96,104],"accounts":[{"name":"owner","signer":true},{"name":"rent_payer","writable":true,"signer":true},{"name":"gpu_index"},{"name":"series","pda":{"seeds":[{"kind":"const","value":[115,101,114,105,101,115]},{"kind":"account","path":"series.gpu_index","account":"Series"},{"kind":"account","path":"series.month","account":"Series"}]}},{"name":"intent","writable":true,"pda":{"seeds":[{"kind":"const","value":[105,110,116,101,110,116]},{"kind":"account","path":"owner"},{"kind":"arg","path":"nonce"}]}},{"name":"owner_usd","writable":true},{"name":"exec","pda":{"seeds":[{"kind":"const","value":[101,120,101,99]}]}},{"name":"exec_usd","writable":true,"pda":{"seeds":[{"kind":"const","value":[101,120,101,99,95,117,115,100]}]}},{"name":"token_program","address":"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"},{"name":"system_program","address":"11111111111111111111111111111111"}],"args":[{"name":"nonce","type":"u64"},{"name":"position_nonce","type":"u64"},{"name":"side","type":"u8"},{"name":"q","type":"u64"},{"name":"trigger_kind","type":"u8"},{"name":"trigger_value","type":"u32"},{"name":"max_price","type":"u32"},{"name":"daily","type":"bool"},{"name":"expiry","type":"i64"}]},{"name":"execute_intent","discriminator":[53,130,47,154,227,220,122,212],"accounts":[{"name":"executor","docs":["Anyone. Pays the rent of a daily Position and becomes its rent_payer."],"writable":true,"signer":true},{"name":"config","pda":{"seeds":[{"kind":"const","value":[99,111,110,102,105,103]}]}},{"name":"gpu_index"},{"name":"series","writable":true,"pda":{"seeds":[{"kind":"const","value":[115,101,114,105,101,115]},{"kind":"account","path":"series.gpu_index","account":"Series"},{"kind":"account","path":"series.month","account":"Series"}]},"relations":["intent"]},{"name":"intent","writable":true,"pda":{"seeds":[{"kind":"const","value":[105,110,116,101,110,116]},{"kind":"account","path":"intent.owner","account":"Intent"},{"kind":"account","path":"intent.nonce","account":"Intent"}]}},{"name":"intent_rent_payer","writable":true},{"name":"owner","relations":["intent"]},{"name":"side_mint","writable":true},{"name":"owner_tok","docs":["Owner's token account for the side mint (delivery when not daily)."],"writable":true},{"name":"owner_usd","docs":["Owner's tUSD account (escrow refund, and paid_now when daily)."],"writable":true},{"name":"position","writable":true},{"name":"vault","writable":true,"pda":{"seeds":[{"kind":"const","value":[118,97,117,108,116]},{"kind":"account","path":"series"}]}},{"name":"exec","pda":{"seeds":[{"kind":"const","value":[101,120,101,99]}]}},{"name":"exec_usd","writable":true,"pda":{"seeds":[{"kind":"const","value":[101,120,101,99,95,117,115,100]}]}},{"name":"exec_tok","writable":true,"pda":{"seeds":[{"kind":"const","value":[101,120,101,99,95,116,111,107]},{"kind":"account","path":"side_mint"}]}},{"name":"phoenix_program"},{"name":"phoenix_log_authority","address":"7aDTsspkQNGKmrexAN7FLx9oxU3iPczSSvHNggyuqYkR"},{"name":"market","writable":true},{"name":"base_vault","writable":true},{"name":"quote_vault","writable":true},{"name":"token_program","address":"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"},{"name":"system_program","address":"11111111111111111111111111111111"}],"args":[]},{"name":"expire_intent","discriminator":[45,84,232,199,147,164,53,97],"accounts":[{"name":"intent","writable":true,"pda":{"seeds":[{"kind":"const","value":[105,110,116,101,110,116]},{"kind":"account","path":"intent.owner","account":"Intent"},{"kind":"account","path":"intent.nonce","account":"Intent"}]}},{"name":"rent_payer","writable":true,"relations":["intent"]},{"name":"exec","pda":{"seeds":[{"kind":"const","value":[101,120,101,99]}]}},{"name":"exec_usd","writable":true,"pda":{"seeds":[{"kind":"const","value":[101,120,101,99,95,117,115,100]}]}},{"name":"owner_usd","docs":["The intent owner's tUSD account."],"writable":true},{"name":"token_program","address":"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"}],"args":[]},{"name":"faucet","discriminator":[0,98,59,30,144,142,113,12],"accounts":[{"name":"operator","docs":["One of config.faucet_operators; pays the fee and the SOL drop."],"writable":true,"signer":true},{"name":"rent_payer","writable":true,"signer":true},{"name":"config","writable":true,"pda":{"seeds":[{"kind":"const","value":[99,111,110,102,105,103]}]}},{"name":"recipient","writable":true},{"name":"faucet_user","writable":true,"pda":{"seeds":[{"kind":"const","value":[100,114,105,112]},{"kind":"account","path":"recipient"}]}},{"name":"usd_mint","writable":true,"relations":["config"]},{"name":"recipient_usd","writable":true,"pda":{"seeds":[{"kind":"account","path":"recipient"},{"kind":"account","path":"token_program"},{"kind":"account","path":"usd_mint"}],"program":{"kind":"const","value":[140,151,37,143,78,36,137,241,187,61,16,41,20,142,13,131,11,90,19,153,218,255,16,132,4,142,123,216,219,233,248,89]}}},{"name":"token_program","address":"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"},{"name":"associated_token_program","address":"ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"},{"name":"system_program","address":"11111111111111111111111111111111"}],"args":[]},{"name":"initialize","docs":["Creates Config, Exec and exec_usd. Verifies the tUSD mint. Only the program's upgrade","authority can call it (it becomes the admin)."],"discriminator":[175,175,109,31,13,152,155,237],"accounts":[{"name":"admin","docs":["Must be the program's upgrade authority, so nobody can front-run the deployer."],"signer":true},{"name":"program","address":"embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj"},{"name":"program_data"},{"name":"rent_payer","writable":true,"signer":true},{"name":"config","writable":true,"pda":{"seeds":[{"kind":"const","value":[99,111,110,102,105,103]}]}},{"name":"exec","writable":true,"pda":{"seeds":[{"kind":"const","value":[101,120,101,99]}]}},{"name":"usd_mint","docs":["tUSD keypair mint. Must already have mint authority = config PDA, 6 decimals,","no freeze authority and zero supply."]},{"name":"exec_usd","writable":true,"pda":{"seeds":[{"kind":"const","value":[101,120,101,99,95,117,115,100]}]}},{"name":"token_program","address":"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"},{"name":"system_program","address":"11111111111111111111111111111111"}],"args":[{"name":"params","type":{"defined":{"name":"InitializeParams"}}}]},{"name":"list_series","discriminator":[223,92,74,191,6,29,64,139],"accounts":[{"name":"rent_payer","writable":true,"signer":true},{"name":"config","pda":{"seeds":[{"kind":"const","value":[99,111,110,102,105,103]}]}},{"name":"gpu_index"},{"name":"series","writable":true,"pda":{"seeds":[{"kind":"const","value":[115,101,114,105,101,115]},{"kind":"account","path":"gpu_index"},{"kind":"arg","path":"month"}]}},{"name":"long_mint","docs":["Keypair mint, mint authority already set to the Series PDA."]},{"name":"short_mint","docs":["Keypair mint, mint authority already set to the Series PDA."]},{"name":"usd_mint","relations":["config"]},{"name":"vault","writable":true,"pda":{"seeds":[{"kind":"const","value":[118,97,117,108,116]},{"kind":"account","path":"series"}]}},{"name":"exec","pda":{"seeds":[{"kind":"const","value":[101,120,101,99]}]}},{"name":"exec_long_tok","docs":["Exec scratch account for the Long mint (Phoenix base account for intents and agents)."],"writable":true,"pda":{"seeds":[{"kind":"const","value":[101,120,101,99,95,116,111,107]},{"kind":"account","path":"long_mint"}]}},{"name":"exec_short_tok","docs":["Exec scratch account for the Short mint."],"writable":true,"pda":{"seeds":[{"kind":"const","value":[101,120,101,99,95,116,111,107]},{"kind":"account","path":"short_mint"}]}},{"name":"token_program","address":"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"},{"name":"system_program","address":"11111111111111111111111111111111"}],"args":[{"name":"month","type":"u32"}]},{"name":"mint_float","docs":["Mints tUSD for the keeper's market-making float (counts against faucet_cap_total)."],"discriminator":[194,99,224,44,121,6,149,74],"accounts":[{"name":"admin","signer":true,"relations":["config"]},{"name":"config","writable":true,"pda":{"seeds":[{"kind":"const","value":[99,111,110,102,105,103]}]}},{"name":"usd_mint","writable":true,"relations":["config"]},{"name":"to","docs":["Any tUSD token account (the keeper's market-making float)."],"writable":true},{"name":"token_program","address":"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"}],"args":[{"name":"amount","type":"u64"}]},{"name":"mint_pair","discriminator":[19,149,94,110,181,186,33,107],"accounts":[{"name":"owner","signer":true},{"name":"series","writable":true,"pda":{"seeds":[{"kind":"const","value":[115,101,114,105,101,115]},{"kind":"account","path":"series.gpu_index","account":"Series"},{"kind":"account","path":"series.month","account":"Series"}]}},{"name":"long_mint","writable":true},{"name":"short_mint","writable":true},{"name":"vault","writable":true,"pda":{"seeds":[{"kind":"const","value":[118,97,117,108,116]},{"kind":"account","path":"series"}]}},{"name":"owner_usd","writable":true},{"name":"owner_long","writable":true},{"name":"owner_short","writable":true},{"name":"token_program","address":"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"}],"args":[{"name":"q","type":"u64"}]},{"name":"on_report","docs":["Chainlink CRE receiver: same logic as post_fix with flag CRE."],"discriminator":[214,173,18,221,173,148,151,208],"accounts":[{"name":"forwarder_state","docs":["that program's PDA `[\"forwarder\", forwarder_state, embr]` (checked in the handler)."]},{"name":"forwarder_authority","docs":["Forwarder authority PDA, signed by the forwarder's CPI; must equal config.cre_forwarder."],"signer":true},{"name":"config","pda":{"seeds":[{"kind":"const","value":[99,111,110,102,105,103]}]}},{"name":"gpu_index","docs":["Must already exist (the forwarder cannot pay rent)."],"writable":true},{"name":"instructions","address":"Sysvar1nstructions1111111111111111111111111"}],"args":[{"name":"metadata","type":"bytes"},{"name":"report","type":"bytes"}]},{"name":"post_fix","docs":["`held_mask` bit i = values[i] was HELD (bits at or above values.len() must be 0)."],"discriminator":[55,246,72,71,2,3,140,249],"accounts":[{"name":"poster","signer":true},{"name":"gpu_index","docs":["Must list `poster` in posters (checked in the handler)."],"writable":true}],"args":[{"name":"day","type":"u32"},{"name":"values","type":{"vec":"u32"}},{"name":"held_mask","type":"u16"},{"name":"evidence_hash","type":{"array":["u8",32]}}]},{"name":"reclaim_position_rent","discriminator":[183,225,79,33,108,250,202,2],"accounts":[{"name":"rent_payer","writable":true,"signer":true,"relations":["position"]},{"name":"position","writable":true}],"args":[]},{"name":"redeem_pair","discriminator":[157,102,125,192,31,48,165,114],"accounts":[{"name":"owner","signer":true},{"name":"series","writable":true,"pda":{"seeds":[{"kind":"const","value":[115,101,114,105,101,115]},{"kind":"account","path":"series.gpu_index","account":"Series"},{"kind":"account","path":"series.month","account":"Series"}]}},{"name":"long_mint","writable":true},{"name":"short_mint","writable":true},{"name":"vault","writable":true,"pda":{"seeds":[{"kind":"const","value":[118,97,117,108,116]},{"kind":"account","path":"series"}]}},{"name":"owner_usd","writable":true},{"name":"owner_long","writable":true},{"name":"owner_short","writable":true},{"name":"token_program","address":"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"}],"args":[{"name":"q","type":"u64"}]},{"name":"register_gpu","discriminator":[208,117,77,91,173,216,37,185],"accounts":[{"name":"admin","signer":true,"relations":["config"]},{"name":"rent_payer","writable":true,"signer":true},{"name":"config","pda":{"seeds":[{"kind":"const","value":[99,111,110,102,105,103]}]}},{"name":"gpu_index","writable":true,"pda":{"seeds":[{"kind":"const","value":[103,112,117]},{"kind":"arg","path":"gpu_id"}]}},{"name":"system_program","address":"11111111111111111111111111111111"}],"args":[{"name":"gpu_id","type":{"array":["u8",8]}},{"name":"label","type":{"array":["u8",16]}},{"name":"demo","type":"bool"},{"name":"day_secs","type":"u32"},{"name":"epoch_ts","type":"i64"},{"name":"epoch_day","type":"u32"},{"name":"grace_secs","type":"u32"},{"name":"method_hash","type":{"array":["u8",32]}},{"name":"first_day","type":"u32"},{"name":"posters","type":{"array":["pubkey",2]}}]},{"name":"request_approval","discriminator":[14,31,134,78,89,175,45,157],"accounts":[{"name":"agent","signer":true,"relations":["allowance"]},{"name":"rent_payer","writable":true,"signer":true},{"name":"allowance","pda":{"seeds":[{"kind":"const","value":[97,103,101,110,116]},{"kind":"account","path":"allowance.owner","account":"AgentAllowance"},{"kind":"account","path":"agent"}]}},{"name":"series","pda":{"seeds":[{"kind":"const","value":[115,101,114,105,101,115]},{"kind":"account","path":"series.gpu_index","account":"Series"},{"kind":"account","path":"series.month","account":"Series"}]}},{"name":"approval","writable":true,"pda":{"seeds":[{"kind":"const","value":[97,112,112,114,111,118,97,108]},{"kind":"account","path":"allowance"},{"kind":"arg","path":"nonce"}]}},{"name":"system_program","address":"11111111111111111111111111111111"}],"args":[{"name":"nonce","type":"u64"},{"name":"side","type":"u8"},{"name":"q","type":"u64"},{"name":"max_price","type":"u32"},{"name":"daily","type":"bool"},{"name":"expires_ts","type":"i64"}]},{"name":"revoke_allowance","discriminator":[121,114,141,153,128,164,101,113],"accounts":[{"name":"owner","signer":true,"relations":["allowance"]},{"name":"allowance","writable":true,"pda":{"seeds":[{"kind":"const","value":[97,103,101,110,116]},{"kind":"account","path":"owner"},{"kind":"account","path":"allowance.agent","account":"AgentAllowance"}]}},{"name":"rent_payer","writable":true,"relations":["allowance"]},{"name":"exec","pda":{"seeds":[{"kind":"const","value":[101,120,101,99]}]}},{"name":"exec_usd","writable":true,"pda":{"seeds":[{"kind":"const","value":[101,120,101,99,95,117,115,100]}]}},{"name":"owner_usd","writable":true},{"name":"token_program","address":"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"}],"args":[]},{"name":"set_faucet_params","discriminator":[3,217,93,117,101,58,220,139],"accounts":[{"name":"admin","signer":true,"relations":["config"]},{"name":"config","writable":true,"pda":{"seeds":[{"kind":"const","value":[99,111,110,102,105,103]}]}}],"args":[{"name":"drip_amount","type":"u64"},{"name":"drip_lamports","type":"u64"},{"name":"drip_period_secs","type":"u32"},{"name":"faucet_cap_total","type":"u64"}]},{"name":"set_markets","docs":["Stores the Phoenix Long/tUSD and Short/tUSD markets after checking their headers."],"discriminator":[6,56,70,65,7,65,59,164],"accounts":[{"name":"admin","signer":true,"relations":["config"]},{"name":"config","pda":{"seeds":[{"kind":"const","value":[99,111,110,102,105,103]}]}},{"name":"series","writable":true,"pda":{"seeds":[{"kind":"const","value":[115,101,114,105,101,115]},{"kind":"account","path":"series.gpu_index","account":"Series"},{"kind":"account","path":"series.month","account":"Series"}]}},{"name":"long_market"},{"name":"short_market"}],"args":[]},{"name":"set_payout","discriminator":[55,43,132,51,227,169,242,195],"accounts":[{"name":"owner","signer":true,"relations":["position"]},{"name":"position","writable":true}],"args":[{"name":"payee","type":"pubkey"}]},{"name":"set_posters","discriminator":[4,184,196,57,236,216,39,47],"accounts":[{"name":"admin","signer":true,"relations":["config"]},{"name":"config","pda":{"seeds":[{"kind":"const","value":[99,111,110,102,105,103]}]}},{"name":"gpu_index","writable":true}],"args":[{"name":"posters","type":{"array":["pubkey",2]}}]},{"name":"set_roles","discriminator":[119,86,129,161,55,23,250,12],"accounts":[{"name":"admin","signer":true,"relations":["config"]},{"name":"config","writable":true,"pda":{"seeds":[{"kind":"const","value":[99,111,110,102,105,103]}]}}],"args":[{"name":"faucet_operators","type":{"array":["pubkey",2]}},{"name":"cre_forwarder","type":"pubkey"},{"name":"cre_transmitter","type":"pubkey"},{"name":"cre_workflow_owner","type":{"array":["u8",20]}},{"name":"cre_workflow_name","type":{"array":["u8",10]}}]},{"name":"settle","discriminator":[175,42,185,87,144,131,102,212],"accounts":[{"name":"owner","signer":true},{"name":"series","writable":true,"pda":{"seeds":[{"kind":"const","value":[115,101,114,105,101,115]},{"kind":"account","path":"series.gpu_index","account":"Series"},{"kind":"account","path":"series.month","account":"Series"}]}},{"name":"side_mint","writable":true},{"name":"owner_tok","writable":true},{"name":"owner_usd","writable":true},{"name":"vault","writable":true,"pda":{"seeds":[{"kind":"const","value":[118,97,117,108,116]},{"kind":"account","path":"series"}]}},{"name":"token_program","address":"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"}],"args":[{"name":"side","type":"u8"},{"name":"q","type":"u64"}]},{"name":"stream_out","discriminator":[90,247,147,114,76,144,223,96],"accounts":[{"name":"owner","signer":true},{"name":"rent_payer","writable":true,"signer":true},{"name":"gpu_index"},{"name":"series","writable":true,"pda":{"seeds":[{"kind":"const","value":[115,101,114,105,101,115]},{"kind":"account","path":"series.gpu_index","account":"Series"},{"kind":"account","path":"series.month","account":"Series"}]}},{"name":"side_mint","docs":["Long or Short mint of the series, matching `side`."],"writable":true},{"name":"owner_tok","writable":true},{"name":"position","writable":true,"pda":{"seeds":[{"kind":"const","value":[112,111,115]},{"kind":"account","path":"series"},{"kind":"account","path":"owner"},{"kind":"arg","path":"nonce"}]}},{"name":"vault","writable":true,"pda":{"seeds":[{"kind":"const","value":[118,97,117,108,116]},{"kind":"account","path":"series"}]}},{"name":"payee_usd","docs":["Payee's tUSD account (any account owned by `payee`)."],"writable":true},{"name":"token_program","address":"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"},{"name":"system_program","address":"11111111111111111111111111111111"}],"args":[{"name":"side","type":"u8"},{"name":"q","type":"u64"},{"name":"payee","type":"pubkey"},{"name":"nonce","type":"u64"}]},{"name":"sync","discriminator":[4,219,40,164,21,157,189,88],"accounts":[{"name":"gpu_index"},{"name":"series","writable":true,"pda":{"seeds":[{"kind":"const","value":[115,101,114,105,101,115]},{"kind":"account","path":"series.gpu_index","account":"Series"},{"kind":"account","path":"series.month","account":"Series"}]}}],"args":[{"name":"max_days","type":"u8"}]},{"name":"unstream","discriminator":[112,77,153,26,203,53,142,185],"accounts":[{"name":"owner","signer":true,"relations":["position"]},{"name":"gpu_index"},{"name":"series","writable":true,"pda":{"seeds":[{"kind":"const","value":[115,101,114,105,101,115]},{"kind":"account","path":"series.gpu_index","account":"Series"},{"kind":"account","path":"series.month","account":"Series"}]},"relations":["position"]},{"name":"position","writable":true},{"name":"rent_payer","writable":true,"relations":["position"]},{"name":"side_mint","writable":true},{"name":"owner_tok","writable":true},{"name":"owner_usd","writable":true},{"name":"vault","writable":true,"pda":{"seeds":[{"kind":"const","value":[118,97,117,108,116]},{"kind":"account","path":"series"}]}},{"name":"token_program","address":"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"}],"args":[]},{"name":"update_allowance","discriminator":[252,57,63,230,199,109,145,26],"accounts":[{"name":"owner","signer":true,"relations":["allowance"]},{"name":"allowance","writable":true,"pda":{"seeds":[{"kind":"const","value":[97,103,101,110,116]},{"kind":"account","path":"owner"},{"kind":"account","path":"allowance.agent","account":"AgentAllowance"}]}},{"name":"owner_usd","writable":true},{"name":"exec","pda":{"seeds":[{"kind":"const","value":[101,120,101,99]}]}},{"name":"exec_usd","writable":true,"pda":{"seeds":[{"kind":"const","value":[101,120,101,99,95,117,115,100]}]}},{"name":"token_program","address":"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"}],"args":[{"name":"cap_per_trade","type":"u64"},{"name":"trades_per_day","type":"u8"},{"name":"end_ts","type":"i64"},{"name":"add_budget","type":"u64"}]}],"accounts":[{"name":"AgentAllowance","discriminator":[53,52,252,21,246,20,129,122]},{"name":"Approval","discriminator":[233,9,153,49,11,222,59,130]},{"name":"Config","discriminator":[155,12,170,224,30,250,204,130]},{"name":"Exec","discriminator":[88,98,222,250,145,36,189,27]},{"name":"FaucetUser","discriminator":[129,26,246,25,49,228,45,246]},{"name":"GpuIndex","discriminator":[47,108,216,44,173,84,198,51]},{"name":"Intent","discriminator":[247,162,35,165,254,111,129,109]},{"name":"Position","discriminator":[170,188,143,228,122,64,247,208]},{"name":"Series","discriminator":[240,97,8,183,139,77,250,162]}],"events":[{"name":"AgentTrade","discriminator":[157,246,248,63,31,117,41,188]},{"name":"AllowanceCreated","discriminator":[94,39,221,99,199,20,181,101]},{"name":"AllowanceRevoked","discriminator":[74,142,160,182,142,17,232,199]},{"name":"AllowanceUpdated","discriminator":[153,79,112,76,24,86,188,120]},{"name":"ApprovalClosed","discriminator":[100,244,78,167,76,47,153,18]},{"name":"ApprovalExecuted","discriminator":[99,40,92,199,143,135,244,130]},{"name":"ApprovalRequested","discriminator":[114,39,81,245,166,50,236,254]},{"name":"Claimed","discriminator":[217,192,123,72,108,150,248,33]},{"name":"CreReportReceived","discriminator":[47,189,143,54,90,97,15,198]},{"name":"FaucetDripped","discriminator":[149,54,93,99,196,39,1,109]},{"name":"FaucetParamsSet","discriminator":[27,32,28,48,195,230,141,196]},{"name":"FixApplied","discriminator":[107,41,171,25,246,51,92,186]},{"name":"FixCarried","discriminator":[27,249,158,94,120,159,5,130]},{"name":"FixPosted","discriminator":[88,37,97,26,191,169,63,231]},{"name":"IntentCancelled","discriminator":[39,174,74,165,39,101,119,29]},{"name":"IntentCreated","discriminator":[184,46,156,205,169,254,11,108]},{"name":"IntentExecuted","discriminator":[179,47,238,72,52,83,188,227]},{"name":"IntentExpired","discriminator":[153,54,169,192,15,188,136,139]},{"name":"MarketsSet","discriminator":[180,38,200,243,40,196,21,6]},{"name":"PairMinted","discriminator":[24,66,202,249,156,196,33,51]},{"name":"PairRedeemed","discriminator":[64,174,48,224,13,192,139,204]},{"name":"PositionClosed","discriminator":[157,163,227,228,13,97,138,121]},{"name":"PositionOpened","discriminator":[237,175,243,230,147,117,101,121]},{"name":"SeriesListed","discriminator":[234,122,29,253,225,171,71,93]},{"name":"SettledTokens","discriminator":[191,147,174,148,221,30,150,248]},{"name":"Unstreamed","discriminator":[77,194,46,179,232,218,108,10]}],"errors":[{"code":6000,"name":"NotAdmin","msg":"Only the admin can do this"},{"code":6001,"name":"NotPoster","msg":"Signer is not a poster of this index"},{"code":6002,"name":"NotForwarder","msg":"Signer is not the configured CRE forwarder"},{"code":6003,"name":"BadWorkflow","msg":"Report metadata does not match the configured workflow"},{"code":6004,"name":"BadReport","msg":"Report could not be decoded or does not match this index"},{"code":6005,"name":"DayNotNext","msg":"Day is not the next day of this index"},{"code":6006,"name":"DayNotEnded","msg":"Day has not ended yet"},{"code":6007,"name":"BadValueCount","msg":"Wrong number of values (1 to 16)"},{"code":6008,"name":"ValueOffTick","msg":"Value is not on the $0.01 tick"},{"code":6009,"name":"ValueOutOfRange","msg":"Value is outside the allowed range"},{"code":6010,"name":"GraceNotOver","msg":"Grace period is not over yet"},{"code":6011,"name":"NotListable","msg":"This month cannot be listed now"},{"code":6012,"name":"AnchorsMissing","msg":"Anchor days for the band are missing"},{"code":6013,"name":"IndexStartsAfterMonth","msg":"Index starts after this month"},{"code":6014,"name":"BadBand","msg":"Band is invalid (need GRID <= floor < cap)"},{"code":6015,"name":"BadMint","msg":"Mint does not match or has the wrong settings"},{"code":6016,"name":"BadMarket","msg":"Phoenix market does not match this series"},{"code":6017,"name":"NotLot","msg":"Amount is not a multiple of LOT"},{"code":6018,"name":"NotTradeLot","msg":"Amount is not a multiple of TRADE_LOT"},{"code":6019,"name":"ZeroAmount","msg":"Amount must be greater than zero"},{"code":6020,"name":"AmountTooLarge","msg":"Amount is too large"},{"code":6021,"name":"MonthFinal","msg":"Month is final"},{"code":6022,"name":"MonthNotFinal","msg":"Month is not final yet"},{"code":6023,"name":"NotOwner","msg":"Signer is not the owner"},{"code":6024,"name":"PositionClosed","msg":"Position is closed"},{"code":6025,"name":"PositionOpen","msg":"Position is still open"},{"code":6026,"name":"InsufficientFunds","msg":"Insufficient funds"},{"code":6027,"name":"IntentExpired","msg":"Intent has expired"},{"code":6028,"name":"IntentNotExpired","msg":"Intent has not expired yet"},{"code":6029,"name":"IntentNotTriggered","msg":"Intent trigger condition is not met"},{"code":6030,"name":"FixTooOld","msg":"Newest fix is older than the intent"},{"code":6031,"name":"FillIncomplete","msg":"Order was not completely filled"},{"code":6032,"name":"PriceAboveMax","msg":"Price is above the maximum"},{"code":6033,"name":"AllowanceRevoked","msg":"Allowance is revoked"},{"code":6034,"name":"AllowanceExpired","msg":"Allowance has expired"},{"code":6035,"name":"CapExceeded","msg":"Trade exceeds the cap per trade"},{"code":6036,"name":"TradesPerDayExceeded","msg":"Too many trades today"},{"code":6037,"name":"EscrowShort","msg":"Escrow is too small"},{"code":6038,"name":"ApprovalExpired","msg":"Approval has expired"},{"code":6039,"name":"FaucetCooldown","msg":"Faucet cooldown is active"},{"code":6040,"name":"FaucetCapReached","msg":"Faucet cap reached"},{"code":6041,"name":"MathOverflow","msg":"Math overflow"},{"code":6042,"name":"NotFaucetOperator","msg":"Signer is not a faucet operator"},{"code":6043,"name":"BadParams","msg":"Invalid parameter"},{"code":6044,"name":"BadAccount","msg":"Account does not match the expected address or owner"},{"code":6045,"name":"BadSide","msg":"Side must be 0 (LONG) or 1 (SHORT)"},{"code":6046,"name":"ApprovalNotPending","msg":"Approval is not pending"},{"code":6047,"name":"NotImplemented","msg":"Not implemented yet"},{"code":6048,"name":"BadHeldMask","msg":"held_mask has bits set beyond the number of values"},{"code":6049,"name":"WrongTransmitter","msg":"The configured CRE transmitter did not sign this transaction"},{"code":6050,"name":"NotUpgradeAuthority","msg":"Signer is not the program's upgrade authority"},{"code":6051,"name":"ApprovalNotExpired","msg":"Approval has not expired yet"},{"code":6052,"name":"BadDate","msg":"Day or month is not a valid calendar date"}],"types":[{"name":"AgentAllowance","docs":["Budget an owner gives to an AI agent. Seeds: `[\"agent\", owner, agent]`."],"type":{"kind":"struct","fields":[{"name":"owner","type":"pubkey"},{"name":"agent","type":"pubkey"},{"name":"rent_payer","type":"pubkey"},{"name":"budget","type":"u64"},{"name":"spent","type":"u64"},{"name":"escrow","docs":["Unspent budget, held in exec_usd."],"type":"u64"},{"name":"cap_per_trade","type":"u64"},{"name":"trades_per_day","type":"u8"},{"name":"trades_today","type":"u8"},{"name":"day_start_ts","docs":["Start of the current UTC day window for trades_today."],"type":"i64"},{"name":"end_ts","type":"i64"},{"name":"created_ts","type":"i64"},{"name":"bump","type":"u8"},{"name":"reserved","type":{"array":["u8",64]}}]}},{"name":"AgentTrade","type":{"kind":"struct","fields":[{"name":"allowance","type":"pubkey"},{"name":"owner","type":"pubkey"},{"name":"agent","type":"pubkey"},{"name":"series","type":"pubkey"},{"name":"side","type":"u8"},{"name":"q","type":"u64"},{"name":"spent","type":"u64"},{"name":"daily","type":"bool"},{"name":"position","docs":["Position opened for a daily trade, Pubkey::default otherwise."],"type":"pubkey"}]}},{"name":"AllowanceCreated","type":{"kind":"struct","fields":[{"name":"allowance","type":"pubkey"},{"name":"owner","type":"pubkey"},{"name":"agent","type":"pubkey"},{"name":"budget","type":"u64"},{"name":"cap_per_trade","type":"u64"},{"name":"trades_per_day","type":"u8"},{"name":"end_ts","type":"i64"}]}},{"name":"AllowanceRevoked","type":{"kind":"struct","fields":[{"name":"allowance","type":"pubkey"},{"name":"owner","type":"pubkey"},{"name":"agent","type":"pubkey"},{"name":"refund","type":"u64"}]}},{"name":"AllowanceUpdated","type":{"kind":"struct","fields":[{"name":"allowance","type":"pubkey"},{"name":"owner","type":"pubkey"},{"name":"agent","type":"pubkey"},{"name":"added","type":"u64"},{"name":"budget","type":"u64"},{"name":"escrow","type":"u64"},{"name":"cap_per_trade","type":"u64"},{"name":"trades_per_day","type":"u8"},{"name":"end_ts","type":"i64"}]}},{"name":"Approval","docs":["Above-cap trade the agent asks the owner to approve. Pending while it exists: approve_trade","closes it on execution, close_approval after it expires. Seeds: `[\"approval\", allowance, nonce u64 le]`."],"type":{"kind":"struct","fields":[{"name":"allowance","type":"pubkey"},{"name":"series","type":"pubkey"},{"name":"rent_payer","docs":["Paid the rent (the agent's rent payer); refunded on close."],"type":"pubkey"},{"name":"nonce","docs":["Seeds this approval; also the Position nonce when `daily`."],"type":"u64"},{"name":"side","type":"u8"},{"name":"q","type":"u64"},{"name":"max_price","type":"u32"},{"name":"daily","type":"bool"},{"name":"expires_ts","type":"i64"},{"name":"bump","type":"u8"},{"name":"reserved","type":{"array":["u8",64]}}]}},{"name":"ApprovalClosed","type":{"kind":"struct","fields":[{"name":"approval","type":"pubkey"},{"name":"allowance","type":"pubkey"}]}},{"name":"ApprovalExecuted","type":{"kind":"struct","fields":[{"name":"approval","type":"pubkey"},{"name":"allowance","type":"pubkey"},{"name":"owner","type":"pubkey"},{"name":"series","type":"pubkey"},{"name":"side","type":"u8"},{"name":"q","type":"u64"},{"name":"spent","type":"u64"},{"name":"daily","type":"bool"},{"name":"position","type":"pubkey"}]}},{"name":"ApprovalRequested","type":{"kind":"struct","fields":[{"name":"approval","type":"pubkey"},{"name":"allowance","type":"pubkey"},{"name":"owner","type":"pubkey"},{"name":"agent","type":"pubkey"},{"name":"series","type":"pubkey"},{"name":"side","type":"u8"},{"name":"q","type":"u64"},{"name":"max_price","type":"u32"},{"name":"daily","type":"bool"},{"name":"expires_ts","type":"i64"}]}},{"name":"Claimed","type":{"kind":"struct","fields":[{"name":"series","type":"pubkey"},{"name":"position","type":"pubkey"},{"name":"payee","type":"pubkey"},{"name":"amount","type":"u64"},{"name":"owed_total","type":"u64"},{"name":"k","type":"u8"}]}},{"name":"Config","docs":["Global settings. Seeds: `[\"config\"]`."],"type":{"kind":"struct","fields":[{"name":"admin","type":"pubkey"},{"name":"usd_mint","docs":["tUSD mint (keypair mint, mint authority = this Config PDA)."],"type":"pubkey"},{"name":"faucet_operators","type":{"array":["pubkey",2]}},{"name":"cre_forwarder","docs":["Chainlink CRE forwarder authority allowed to call on_report: the PDA","`[\"forwarder\", forwarder_state, embr program id]` of the forwarder program, so it pins","forwarder program, forwarder state and receiver at once (docs/CRE.md section 2)."],"type":"pubkey"},{"name":"cre_transmitter","docs":["While the mock forwarder (no DON signatures) is in use: the key that must sign every","transaction carrying an on_report. Default = no pin (Keystone forwarder)."],"type":"pubkey"},{"name":"cre_workflow_owner","type":{"array":["u8",20]}},{"name":"cre_workflow_name","type":{"array":["u8",10]}},{"name":"drip_amount","type":"u64"},{"name":"drip_lamports","type":"u64"},{"name":"drip_period_secs","type":"u32"},{"name":"faucet_cap_total","type":"u64"},{"name":"faucet_dripped","docs":["tUSD minted so far by faucet and mint_float (both count against faucet_cap_total)."],"type":"u64"},{"name":"phoenix_program","type":"pubkey"},{"name":"bump","type":"u8"},{"name":"reserved","type":{"array":["u8",64]}}]}},{"name":"CreReportReceived","docs":["One CRE delivery as received (emitted by on_report right after FixPosted). Also keeps FixReport in","the IDL, which `cre generate-bindings solana` needs to emit `writeReportFromFixReport`."],"type":{"kind":"struct","fields":[{"name":"gpu","type":"pubkey"},{"name":"forwarder_state","type":"pubkey"},{"name":"report","type":{"defined":{"name":"FixReport"}}}]}},{"name":"Exec","docs":["Program trading authority for Phoenix CPI. Seeds: `[\"exec\"]`.","Owns `exec_usd` (`[\"exec_usd\"]`) and per-mint scratch accounts `[\"exec_tok\", mint]`."],"type":{"kind":"struct","fields":[{"name":"bump","type":"u8"},{"name":"exec_usd_bump","type":"u8"},{"name":"reserved","type":{"array":["u8",64]}}]}},{"name":"FaucetDripped","type":{"kind":"struct","fields":[{"name":"recipient","type":"pubkey"},{"name":"amount","type":"u64"},{"name":"lamports","type":"u64"}]}},{"name":"FaucetParamsSet","type":{"kind":"struct","fields":[{"name":"drip_amount","type":"u64"},{"name":"drip_lamports","type":"u64"},{"name":"drip_period_secs","type":"u32"},{"name":"faucet_cap_total","type":"u64"}]}},{"name":"FaucetUser","docs":["Per-recipient faucet cooldown. Seeds: `[\"drip\", recipient]`."],"type":{"kind":"struct","fields":[{"name":"next_drip_ts","type":"i64"},{"name":"total","type":"u64"},{"name":"bump","type":"u8"},{"name":"reserved","type":{"array":["u8",64]}}]}},{"name":"Fix","docs":["One day in the ring of a GpuIndex. Zero-copy (repr C, 56 bytes, no implicit padding)."],"serialization":"bytemuck","repr":{"kind":"c"},"type":{"kind":"struct","fields":[{"name":"posted_ts","type":"i64"},{"name":"day","type":"u32"},{"name":"value","type":"u32"},{"name":"evidence_hash","type":{"array":["u8",32]}},{"name":"status","docs":["FIX_FULL=0, FIX_DEGRADED=1, FIX_DEMO=2, FIX_CARRIED=3"],"type":"u8"},{"name":"flags","docs":["bits: FLAG_LATE=1, FLAG_CRE=2"],"type":"u8"},{"name":"n","docs":["Number of values posted (0 for CARRIED)."],"type":"u8"},{"name":"fresh","docs":["Values that were freshly read (n minus the HELD ones); status comes from this count."],"type":"u8"},{"name":"pad","type":{"array":["u8",4]}}]}},{"name":"FixApplied","type":{"kind":"struct","fields":[{"name":"series","type":"pubkey"},{"name":"k","type":"u8"},{"name":"day","type":"u32"},{"name":"x","type":"u32"},{"name":"c","type":"u32"},{"name":"forced","type":"bool"}]}},{"name":"FixCarried","type":{"kind":"struct","fields":[{"name":"gpu","type":"pubkey"},{"name":"day","type":"u32"},{"name":"value","type":"u32"}]}},{"name":"FixPosted","type":{"kind":"struct","fields":[{"name":"gpu","type":"pubkey"},{"name":"day","type":"u32"},{"name":"value","type":"u32"},{"name":"status","type":"u8"},{"name":"flags","type":"u8"},{"name":"n","docs":["Values posted."],"type":"u8"},{"name":"fresh","docs":["Values read fresh (n minus HELD); status comes from this count."],"type":"u8"},{"name":"held_mask","docs":["Bit i set = values[i] was HELD."],"type":"u16"},{"name":"evidence_hash","type":{"array":["u8",32]}}]}},{"name":"FixReport","docs":["CRE report body (docs/CRE.md section 4), Borsh, little endian, decoded strictly (trailing","bytes fail). Max size with 16 values: 8 + 4 + 4 + 64 + 2 + 32 = 114 bytes (CRE payload cap 120)."],"type":{"kind":"struct","fields":[{"name":"gpu_id","type":{"array":["u8",8]}},{"name":"day","type":"u32"},{"name":"values","type":{"vec":"u32"}},{"name":"held_mask","docs":["Bit i set = values[i] was HELD (same as post_fix)."],"type":"u16"},{"name":"evidence_hash","type":{"array":["u8",32]}}]}},{"name":"GpuIndex","docs":["Daily price index for one GPU. Seeds: `[\"gpu\", gpu_id]`.","","Zero-copy (AccountLoader): the 96-day ring is too large to Borsh-deserialize on the SBF","stack. Fields are ordered for repr(C) alignment with no implicit padding; booleans are u8","(0 or 1). On-chain size = 8 + GPU_INDEX_SPACE = 5608 bytes (under the 10 KB CPI-init limit)."],"serialization":"bytemuck","repr":{"kind":"c"},"type":{"kind":"struct","fields":[{"name":"epoch_ts","type":"i64"},{"name":"posters","docs":["[0] = standby keeper, [1] = second standby. CRE writes arrive via on_report."],"type":{"array":["pubkey",2]}},{"name":"method_hash","type":{"array":["u8",32]}},{"name":"gpu_id","type":{"array":["u8",8]}},{"name":"label","type":{"array":["u8",16]}},{"name":"day_secs","type":"u32"},{"name":"epoch_day","type":"u32"},{"name":"grace_secs","type":"u32"},{"name":"first_day","type":"u32"},{"name":"first_value","type":"u32"},{"name":"next_day","type":"u32"},{"name":"last_value","type":"u32"},{"name":"demo","docs":["bool as u8"],"type":"u8"},{"name":"has_first","docs":["bool as u8"],"type":"u8"},{"name":"bump","type":"u8"},{"name":"pad","type":{"array":["u8",1]}},{"name":"ring","type":{"array":[{"defined":{"name":"Fix"}},96]}},{"name":"reserved","type":{"array":["u8",64]}}]}},{"name":"InitializeParams","type":{"kind":"struct","fields":[{"name":"drip_amount","type":"u64"},{"name":"drip_lamports","type":"u64"},{"name":"drip_period_secs","type":"u32"},{"name":"faucet_cap_total","type":"u64"},{"name":"phoenix_program","docs":["Phoenix Legacy program id (PHOENIX_PROGRAM_ID on devnet)."],"type":"pubkey"}]}},{"name":"Intent","docs":["\"If...\" trigger order with escrow in exec_usd. Seeds: `[\"intent\", owner, nonce u64 le]`."],"type":{"kind":"struct","fields":[{"name":"owner","type":"pubkey"},{"name":"series","type":"pubkey"},{"name":"rent_payer","type":"pubkey"},{"name":"nonce","type":"u64"},{"name":"position_nonce","docs":["Nonce of the Position opened on execution when `daily`."],"type":"u64"},{"name":"side","type":"u8"},{"name":"q","type":"u64"},{"name":"trigger_kind","docs":["TRIGGER_ABOVE=0, TRIGGER_BELOW=1"],"type":"u8"},{"name":"trigger_value","type":"u32"},{"name":"max_price","type":"u32"},{"name":"daily","type":"bool"},{"name":"expiry","type":"i64"},{"name":"created_day","type":"u32"},{"name":"escrow","docs":["tUSD held for this intent in exec_usd."],"type":"u64"},{"name":"bump","type":"u8"},{"name":"reserved","type":{"array":["u8",64]}}]}},{"name":"IntentCancelled","type":{"kind":"struct","fields":[{"name":"intent","type":"pubkey"},{"name":"owner","type":"pubkey"},{"name":"series","type":"pubkey"},{"name":"refund","type":"u64"}]}},{"name":"IntentCreated","type":{"kind":"struct","fields":[{"name":"intent","type":"pubkey"},{"name":"owner","type":"pubkey"},{"name":"series","type":"pubkey"},{"name":"side","type":"u8"},{"name":"q","type":"u64"},{"name":"trigger_kind","type":"u8"},{"name":"trigger_value","type":"u32"},{"name":"max_price","type":"u32"},{"name":"daily","type":"bool"},{"name":"expiry","type":"i64"},{"name":"created_day","type":"u32"},{"name":"escrow","type":"u64"}]}},{"name":"IntentExecuted","type":{"kind":"struct","fields":[{"name":"intent","type":"pubkey"},{"name":"owner","type":"pubkey"},{"name":"series","type":"pubkey"},{"name":"executor","type":"pubkey"},{"name":"side","type":"u8"},{"name":"daily","type":"bool"},{"name":"position","docs":["Position opened for a daily intent, Pubkey::default otherwise."],"type":"pubkey"},{"name":"fix_day","type":"u32"},{"name":"fix_value","type":"u32"},{"name":"spent","type":"u64"},{"name":"q","type":"u64"},{"name":"refund","type":"u64"}]}},{"name":"IntentExpired","type":{"kind":"struct","fields":[{"name":"intent","type":"pubkey"},{"name":"owner","type":"pubkey"},{"name":"series","type":"pubkey"},{"name":"refund","type":"u64"}]}},{"name":"MarketsSet","type":{"kind":"struct","fields":[{"name":"series","type":"pubkey"},{"name":"long_market","type":"pubkey"},{"name":"short_market","type":"pubkey"}]}},{"name":"PairMinted","type":{"kind":"struct","fields":[{"name":"series","type":"pubkey"},{"name":"owner","type":"pubkey"},{"name":"q","type":"u64"},{"name":"amount","type":"u64"}]}},{"name":"PairRedeemed","type":{"kind":"struct","fields":[{"name":"series","type":"pubkey"},{"name":"owner","type":"pubkey"},{"name":"q","type":"u64"},{"name":"amount","type":"u64"}]}},{"name":"Position","docs":["A daily-paid stream of one side. Seeds: `[\"pos\", series, owner, nonce u64 le]`."],"type":{"kind":"struct","fields":[{"name":"series","type":"pubkey"},{"name":"owner","type":"pubkey"},{"name":"payee","docs":["Wallet that receives payouts (any tUSD token account owned by it)."],"type":"pubkey"},{"name":"rent_payer","type":"pubkey"},{"name":"id","docs":["Display id (Series.next_position_id at open)."],"type":"u64"},{"name":"nonce","type":"u64"},{"name":"side","docs":["SIDE_LONG=0, SIDE_SHORT=1"],"type":"u8"},{"name":"daily","type":"bool"},{"name":"closed","type":"bool"},{"name":"opened_k","type":"u8"},{"name":"q","type":"u64"},{"name":"paid","docs":["tUSD paid out so far (micro-dollars)."],"type":"u64"},{"name":"bump","type":"u8"},{"name":"reserved","type":{"array":["u8",64]}}]}},{"name":"PositionClosed","type":{"kind":"struct","fields":[{"name":"series","type":"pubkey"},{"name":"position","type":"pubkey"},{"name":"kind","docs":["CLOSE_FINAL_CLAIM=0, CLOSE_UNSTREAM=1"],"type":"u8"}]}},{"name":"PositionOpened","type":{"kind":"struct","fields":[{"name":"series","type":"pubkey"},{"name":"position","type":"pubkey"},{"name":"owner","type":"pubkey"},{"name":"payee","type":"pubkey"},{"name":"side","type":"u8"},{"name":"q","type":"u64"},{"name":"paid_now","type":"u64"}]}},{"name":"Series","docs":["One GPU-month market. Seeds: `[\"series\", gpu_index, month u32 le]`."],"type":{"kind":"struct","fields":[{"name":"gpu_index","type":"pubkey"},{"name":"long_mint","type":"pubkey"},{"name":"short_mint","type":"pubkey"},{"name":"vault","docs":["`[\"vault\", series]` tUSD token account, authority = this Series PDA."],"type":"pubkey"},{"name":"long_market","docs":["Phoenix markets (Pubkey::default until set_markets)."],"type":"pubkey"},{"name":"short_market","type":"pubkey"},{"name":"month","docs":["m = year * 12 + (month - 1)"],"type":"u32"},{"name":"start_day","type":"u32"},{"name":"n","docs":["Days in the month."],"type":"u8"},{"name":"start_ts","type":"i64"},{"name":"day_secs","type":"u32"},{"name":"floor","type":"u32"},{"name":"cap","type":"u32"},{"name":"x0","type":"u32"},{"name":"band_grade","docs":["BAND_RULE=0, BAND_STALE=1, BAND_SEEDED=2"],"type":"u8"},{"name":"method_hash","type":{"array":["u8",32]}},{"name":"k","docs":["Days applied (0..=n)."],"type":"u8"},{"name":"s","docs":["Sum of clamped daily values."],"type":"u64"},{"name":"last_x","type":"u32"},{"name":"ledger","docs":["tUSD the vault holds for this series (accounting mirror of the vault balance)."],"type":"u64"},{"name":"next_position_id","type":"u64"},{"name":"long_in_positions","type":"u64"},{"name":"short_in_positions","type":"u64"},{"name":"bump","type":"u8"},{"name":"vault_bump","type":"u8"},{"name":"exec_long_tok_bump","docs":["Bumps of the Exec scratch accounts `[\"exec_tok\", long_mint]` / `[\"exec_tok\", short_mint]`."],"type":"u8"},{"name":"exec_short_tok_bump","type":"u8"},{"name":"reserved","type":{"array":["u8",64]}}]}},{"name":"SeriesListed","type":{"kind":"struct","fields":[{"name":"series","type":"pubkey"},{"name":"gpu","type":"pubkey"},{"name":"month","type":"u32"},{"name":"floor","type":"u32"},{"name":"cap","type":"u32"},{"name":"x0","type":"u32"},{"name":"band_grade","type":"u8"},{"name":"n","type":"u8"},{"name":"start_day","type":"u32"}]}},{"name":"SettledTokens","type":{"kind":"struct","fields":[{"name":"series","type":"pubkey"},{"name":"owner","type":"pubkey"},{"name":"side","type":"u8"},{"name":"q","type":"u64"},{"name":"amount","type":"u64"}]}},{"name":"Unstreamed","type":{"kind":"struct","fields":[{"name":"series","type":"pubkey"},{"name":"position","type":"pubkey"},{"name":"owner","type":"pubkey"},{"name":"q","type":"u64"},{"name":"repaid","type":"u64"}]}}],"constants":[{"name":"AGENT_SEED","type":"bytes","value":"[97, 103, 101, 110, 116]"},{"name":"APPROVAL_SEED","type":"bytes","value":"[97, 112, 112, 114, 111, 118, 97, 108]"},{"name":"CONFIG_SEED","type":"bytes","value":"[99, 111, 110, 102, 105, 103]"},{"name":"DECIMALS","docs":["Token decimals of tUSD, Long and Short."],"type":"u8","value":"6"},{"name":"DRIP_SEED","type":"bytes","value":"[100, 114, 105, 112]"},{"name":"EXEC_SEED","type":"bytes","value":"[101, 120, 101, 99]"},{"name":"EXEC_TOK_SEED","type":"bytes","value":"[101, 120, 101, 99, 95, 116, 111, 107]"},{"name":"EXEC_USD_SEED","type":"bytes","value":"[101, 120, 101, 99, 95, 117, 115, 100]"},{"name":"GPU_SEED","type":"bytes","value":"[103, 112, 117]"},{"name":"GRID","docs":["$0.05. Floor and cap sit on GRID."],"type":"u32","value":"50000"},{"name":"INTENT_SEED","type":"bytes","value":"[105, 110, 116, 101, 110, 116]"},{"name":"LOT","docs":["Minimum step of any token amount the program moves (0.0001 token)."],"type":"u64","value":"100"},{"name":"MAX_Q","docs":["Max base units per instruction (1M tokens)."],"type":"u64","value":"1000000000000"},{"name":"POSITION_SEED","type":"bytes","value":"[112, 111, 115]"},{"name":"P_MAX","docs":["Highest allowed index value ($1,000 per GPU-hour)."],"type":"u32","value":"1000000000"},{"name":"P_MIN","docs":["Lowest allowed index value ($0.10 per GPU-hour)."],"type":"u32","value":"100000"},{"name":"SERIES_SEED","type":"bytes","value":"[115, 101, 114, 105, 101, 115]"},{"name":"TICK","docs":["$0.01. Index values and prices sit on TICK."],"type":"u32","value":"10000"},{"name":"TRADE_LOT","docs":["One Phoenix base lot (0.01 token). Every amount routed through Phoenix is a multiple of this."],"type":"u64","value":"10000"},{"name":"U","docs":["Base units per token and micro-dollars per dollar. tUSD, Long and Short all have 6 decimals."],"type":"u64","value":"1000000"},{"name":"VAULT_SEED","type":"bytes","value":"[118, 97, 117, 108, 116]"}]} as const

// Base64 of the compact IDL JSON, passed to log triggers as contractIdlJson.
const EMBR_IDL_BASE64 = 'eyJhZGRyZXNzIjoiZW1iclNtb0doS0RCelBlYjFQUWdvZG9WWHUyeVBnZlRrZHFZTEx1d2diaiIsIm1ldGFkYXRhIjp7Im5hbWUiOiJlbWJyIiwidmVyc2lvbiI6IjAuMS4wIiwic3BlYyI6IjAuMS4wIiwiZGVzY3JpcHRpb24iOiJlbWJyOiB0cmFkZSB0aGUgZGFpbHkgcHJpY2Ugb2YgQUkgY29tcHV0ZSJ9LCJpbnN0cnVjdGlvbnMiOlt7Im5hbWUiOiJhZ2VudF90cmFkZSIsImRpc2NyaW1pbmF0b3IiOls0OCwxMCw5MywyMTQsMjU0LDIyOSwxMzMsNTFdLCJhY2NvdW50cyI6W3sibmFtZSI6ImFnZW50Iiwic2lnbmVyIjp0cnVlLCJyZWxhdGlvbnMiOlsiYWxsb3dhbmNlIl19LHsibmFtZSI6InJlbnRfcGF5ZXIiLCJkb2NzIjpbIlBheXMgdGhlIHJlbnQgb2YgYSBkYWlseSBQb3NpdGlvbiBhbmQgYmVjb21lcyBpdHMgcmVudF9wYXllci4iXSwid3JpdGFibGUiOnRydWUsInNpZ25lciI6dHJ1ZX0seyJuYW1lIjoiYWxsb3dhbmNlIiwid3JpdGFibGUiOnRydWUsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOls5NywxMDMsMTAxLDExMCwxMTZdfSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6ImFsbG93YW5jZS5vd25lciIsImFjY291bnQiOiJBZ2VudEFsbG93YW5jZSJ9LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoiYWdlbnQifV19fSx7Im5hbWUiOiJvd25lciIsInJlbGF0aW9ucyI6WyJhbGxvd2FuY2UiXX0seyJuYW1lIjoiY29uZmlnIiwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6Wzk5LDExMSwxMTAsMTAyLDEwNSwxMDNdfV19fSx7Im5hbWUiOiJncHVfaW5kZXgifSx7Im5hbWUiOiJzZXJpZXMiLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6WzExNSwxMDEsMTE0LDEwNSwxMDEsMTE1XX0seyJraW5kIjoiYWNjb3VudCIsInBhdGgiOiJzZXJpZXMuZ3B1X2luZGV4IiwiYWNjb3VudCI6IlNlcmllcyJ9LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoic2VyaWVzLm1vbnRoIiwiYWNjb3VudCI6IlNlcmllcyJ9XX19LHsibmFtZSI6InNpZGVfbWludCIsIndyaXRhYmxlIjp0cnVlfSx7Im5hbWUiOiJvd25lcl90b2siLCJ3cml0YWJsZSI6dHJ1ZX0seyJuYW1lIjoib3duZXJfdXNkIiwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6InBvc2l0aW9uIiwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6InZhdWx0Iiwid3JpdGFibGUiOnRydWUsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOlsxMTgsOTcsMTE3LDEwOCwxMTZdfSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6InNlcmllcyJ9XX19LHsibmFtZSI6ImV4ZWMiLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTAxLDEyMCwxMDEsOTldfV19fSx7Im5hbWUiOiJleGVjX3VzZCIsIndyaXRhYmxlIjp0cnVlLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTAxLDEyMCwxMDEsOTksOTUsMTE3LDExNSwxMDBdfV19fSx7Im5hbWUiOiJleGVjX3RvayIsIndyaXRhYmxlIjp0cnVlLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTAxLDEyMCwxMDEsOTksOTUsMTE2LDExMSwxMDddfSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6InNpZGVfbWludCJ9XX19LHsibmFtZSI6InBob2VuaXhfcHJvZ3JhbSJ9LHsibmFtZSI6InBob2VuaXhfbG9nX2F1dGhvcml0eSIsImFkZHJlc3MiOiI3YURUc3Nwa1FOR0ttcmV4QU43Rkx4OW94VTNpUGN6U1N2SE5nZ3l1cVlrUiJ9LHsibmFtZSI6Im1hcmtldCIsIndyaXRhYmxlIjp0cnVlfSx7Im5hbWUiOiJiYXNlX3ZhdWx0Iiwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6InF1b3RlX3ZhdWx0Iiwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6InRva2VuX3Byb2dyYW0iLCJhZGRyZXNzIjoiVG9rZW5rZWdRZmVaeWlOd0FKYk5iR0tQRlhDV3VCdmY5U3M2MjNWUTVEQSJ9LHsibmFtZSI6InN5c3RlbV9wcm9ncmFtIiwiYWRkcmVzcyI6IjExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExIn1dLCJhcmdzIjpbeyJuYW1lIjoic2lkZSIsInR5cGUiOiJ1OCJ9LHsibmFtZSI6InEiLCJ0eXBlIjoidTY0In0seyJuYW1lIjoibWF4X3ByaWNlIiwidHlwZSI6InUzMiJ9LHsibmFtZSI6ImRhaWx5IiwidHlwZSI6ImJvb2wifSx7Im5hbWUiOiJub25jZSIsInR5cGUiOiJ1NjQifV19LHsibmFtZSI6ImFwcHJvdmVfdHJhZGUiLCJkaXNjcmltaW5hdG9yIjpbNywyNTQsMTk5LDIzNCwxNywyNTEsMjEwLDE4M10sImFjY291bnRzIjpbeyJuYW1lIjoib3duZXIiLCJzaWduZXIiOnRydWUsInJlbGF0aW9ucyI6WyJhbGxvd2FuY2UiXX0seyJuYW1lIjoicmVudF9wYXllciIsImRvY3MiOlsiUGF5cyB0aGUgcmVudCBvZiBhIGRhaWx5IFBvc2l0aW9uIGFuZCBiZWNvbWVzIGl0cyByZW50X3BheWVyLiJdLCJ3cml0YWJsZSI6dHJ1ZSwic2lnbmVyIjp0cnVlfSx7Im5hbWUiOiJhbGxvd2FuY2UiLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6Wzk3LDEwMywxMDEsMTEwLDExNl19LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoib3duZXIifSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6ImFsbG93YW5jZS5hZ2VudCIsImFjY291bnQiOiJBZ2VudEFsbG93YW5jZSJ9XX0sInJlbGF0aW9ucyI6WyJhcHByb3ZhbCJdfSx7Im5hbWUiOiJhcHByb3ZhbCIsIndyaXRhYmxlIjp0cnVlLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbOTcsMTEyLDExMiwxMTQsMTExLDExOCw5NywxMDhdfSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6ImFsbG93YW5jZSJ9LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoiYXBwcm92YWwubm9uY2UiLCJhY2NvdW50IjoiQXBwcm92YWwifV19fSx7Im5hbWUiOiJhcHByb3ZhbF9yZW50X3BheWVyIiwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6ImNvbmZpZyIsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOls5OSwxMTEsMTEwLDEwMiwxMDUsMTAzXX1dfX0seyJuYW1lIjoiZ3B1X2luZGV4In0seyJuYW1lIjoic2VyaWVzIiwid3JpdGFibGUiOnRydWUsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOlsxMTUsMTAxLDExNCwxMDUsMTAxLDExNV19LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoic2VyaWVzLmdwdV9pbmRleCIsImFjY291bnQiOiJTZXJpZXMifSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6InNlcmllcy5tb250aCIsImFjY291bnQiOiJTZXJpZXMifV19LCJyZWxhdGlvbnMiOlsiYXBwcm92YWwiXX0seyJuYW1lIjoic2lkZV9taW50Iiwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6Im93bmVyX3RvayIsIndyaXRhYmxlIjp0cnVlfSx7Im5hbWUiOiJvd25lcl91c2QiLCJ3cml0YWJsZSI6dHJ1ZX0seyJuYW1lIjoicG9zaXRpb24iLCJ3cml0YWJsZSI6dHJ1ZX0seyJuYW1lIjoidmF1bHQiLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6WzExOCw5NywxMTcsMTA4LDExNl19LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoic2VyaWVzIn1dfX0seyJuYW1lIjoiZXhlYyIsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOlsxMDEsMTIwLDEwMSw5OV19XX19LHsibmFtZSI6ImV4ZWNfdXNkIiwid3JpdGFibGUiOnRydWUsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOlsxMDEsMTIwLDEwMSw5OSw5NSwxMTcsMTE1LDEwMF19XX19LHsibmFtZSI6ImV4ZWNfdG9rIiwid3JpdGFibGUiOnRydWUsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOlsxMDEsMTIwLDEwMSw5OSw5NSwxMTYsMTExLDEwN119LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoic2lkZV9taW50In1dfX0seyJuYW1lIjoicGhvZW5peF9wcm9ncmFtIn0seyJuYW1lIjoicGhvZW5peF9sb2dfYXV0aG9yaXR5IiwiYWRkcmVzcyI6IjdhRFRzc3BrUU5HS21yZXhBTjdGTHg5b3hVM2lQY3pTU3ZITmdneXVxWWtSIn0seyJuYW1lIjoibWFya2V0Iiwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6ImJhc2VfdmF1bHQiLCJ3cml0YWJsZSI6dHJ1ZX0seyJuYW1lIjoicXVvdGVfdmF1bHQiLCJ3cml0YWJsZSI6dHJ1ZX0seyJuYW1lIjoidG9rZW5fcHJvZ3JhbSIsImFkZHJlc3MiOiJUb2tlbmtlZ1FmZVp5aU53QUpiTmJHS1BGWENXdUJ2ZjlTczYyM1ZRNURBIn0seyJuYW1lIjoic3lzdGVtX3Byb2dyYW0iLCJhZGRyZXNzIjoiMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTEifV0sImFyZ3MiOltdfSx7Im5hbWUiOiJjYW5jZWxfaW50ZW50IiwiZGlzY3JpbWluYXRvciI6WzY3LDczLDIzOCwyNDQsMjA4LDg5LDIyNSw1OV0sImFjY291bnRzIjpbeyJuYW1lIjoib3duZXIiLCJzaWduZXIiOnRydWUsInJlbGF0aW9ucyI6WyJpbnRlbnQiXX0seyJuYW1lIjoiaW50ZW50Iiwid3JpdGFibGUiOnRydWUsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOlsxMDUsMTEwLDExNiwxMDEsMTEwLDExNl19LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoiaW50ZW50Lm93bmVyIiwiYWNjb3VudCI6IkludGVudCJ9LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoiaW50ZW50Lm5vbmNlIiwiYWNjb3VudCI6IkludGVudCJ9XX19LHsibmFtZSI6InJlbnRfcGF5ZXIiLCJ3cml0YWJsZSI6dHJ1ZSwicmVsYXRpb25zIjpbImludGVudCJdfSx7Im5hbWUiOiJleGVjIiwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6WzEwMSwxMjAsMTAxLDk5XX1dfX0seyJuYW1lIjoiZXhlY191c2QiLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6WzEwMSwxMjAsMTAxLDk5LDk1LDExNywxMTUsMTAwXX1dfX0seyJuYW1lIjoib3duZXJfdXNkIiwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6InRva2VuX3Byb2dyYW0iLCJhZGRyZXNzIjoiVG9rZW5rZWdRZmVaeWlOd0FKYk5iR0tQRlhDV3VCdmY5U3M2MjNWUTVEQSJ9XSwiYXJncyI6W119LHsibmFtZSI6ImNhcnJ5X2ZpeCIsImRpc2NyaW1pbmF0b3IiOlsyNDQsMjI4LDEzNSw0OSw2OSwxODgsNDEsMjM1XSwiYWNjb3VudHMiOlt7Im5hbWUiOiJjYWxsZXIiLCJkb2NzIjpbIkFueW9uZSBhZnRlciB0aGUgZ3JhY2UgcGVyaW9kOyBhIHBvc3RlciBhbnkgdGltZSBhZnRlciB0aGUgZGF5IGVuZGVkLiJdLCJzaWduZXIiOnRydWV9LHsibmFtZSI6ImdwdV9pbmRleCIsIndyaXRhYmxlIjp0cnVlfV0sImFyZ3MiOlt7Im5hbWUiOiJkYXkiLCJ0eXBlIjoidTMyIn1dfSx7Im5hbWUiOiJjbGFpbSIsImRpc2NyaW1pbmF0b3IiOls2MiwxOTgsMjE0LDE5MywyMTMsMTU5LDEwOCwyMTBdLCJhY2NvdW50cyI6W3sibmFtZSI6ImdwdV9pbmRleCJ9LHsibmFtZSI6InNlcmllcyIsIndyaXRhYmxlIjp0cnVlLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTE1LDEwMSwxMTQsMTA1LDEwMSwxMTVdfSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6InNlcmllcy5ncHVfaW5kZXgiLCJhY2NvdW50IjoiU2VyaWVzIn0seyJraW5kIjoiYWNjb3VudCIsInBhdGgiOiJzZXJpZXMubW9udGgiLCJhY2NvdW50IjoiU2VyaWVzIn1dfSwicmVsYXRpb25zIjpbInBvc2l0aW9uIl19LHsibmFtZSI6InBvc2l0aW9uIiwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6InZhdWx0Iiwid3JpdGFibGUiOnRydWUsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOlsxMTgsOTcsMTE3LDEwOCwxMTZdfSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6InNlcmllcyJ9XX19LHsibmFtZSI6InBheWVlX3VzZCIsImRvY3MiOlsiVGhlIHN0b3JlZCBwYXllZSdzIHRVU0QgYWNjb3VudC4iXSwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6InRva2VuX3Byb2dyYW0iLCJhZGRyZXNzIjoiVG9rZW5rZWdRZmVaeWlOd0FKYk5iR0tQRlhDV3VCdmY5U3M2MjNWUTVEQSJ9XSwiYXJncyI6W119LHsibmFtZSI6ImNsYWltX21hbnkiLCJkb2NzIjpbInJlbWFpbmluZ19hY2NvdW50czogKHBvc2l0aW9uLCBwYXllZSB0VVNEIGFjY291bnQpIHBhaXJzOyBiYWQgcGFpcnMgYXJlIHNraXBwZWQuIl0sImRpc2NyaW1pbmF0b3IiOlsyMzksNzYsMTc2LDE5MCwxMTIsNTMsMTc2LDEwMF0sImFjY291bnRzIjpbeyJuYW1lIjoiZ3B1X2luZGV4In0seyJuYW1lIjoic2VyaWVzIiwid3JpdGFibGUiOnRydWUsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOlsxMTUsMTAxLDExNCwxMDUsMTAxLDExNV19LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoic2VyaWVzLmdwdV9pbmRleCIsImFjY291bnQiOiJTZXJpZXMifSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6InNlcmllcy5tb250aCIsImFjY291bnQiOiJTZXJpZXMifV19fSx7Im5hbWUiOiJ2YXVsdCIsIndyaXRhYmxlIjp0cnVlLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTE4LDk3LDExNywxMDgsMTE2XX0seyJraW5kIjoiYWNjb3VudCIsInBhdGgiOiJzZXJpZXMifV19fSx7Im5hbWUiOiJ0b2tlbl9wcm9ncmFtIiwiYWRkcmVzcyI6IlRva2Vua2VnUWZlWnlpTndBSmJOYkdLUEZYQ1d1QnZmOVNzNjIzVlE1REEifV0sImFyZ3MiOltdfSx7Im5hbWUiOiJjbG9zZV9hcHByb3ZhbCIsImRvY3MiOlsiQW55b25lLCBhZnRlciBleHBpcmVzX3RzOiBjbG9zZXMgdGhlIEFwcHJvdmFsIGFuZCByZWZ1bmRzIGl0cyByZW50LiJdLCJkaXNjcmltaW5hdG9yIjpbMTM0LDUwLDIyOSwyMDcsNjcsMTYxLDE0OCwyMDNdLCJhY2NvdW50cyI6W3sibmFtZSI6ImFwcHJvdmFsIiwid3JpdGFibGUiOnRydWUsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOls5NywxMTIsMTEyLDExNCwxMTEsMTE4LDk3LDEwOF19LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoiYXBwcm92YWwuYWxsb3dhbmNlIiwiYWNjb3VudCI6IkFwcHJvdmFsIn0seyJraW5kIjoiYWNjb3VudCIsInBhdGgiOiJhcHByb3ZhbC5ub25jZSIsImFjY291bnQiOiJBcHByb3ZhbCJ9XX19LHsibmFtZSI6InJlbnRfcGF5ZXIiLCJ3cml0YWJsZSI6dHJ1ZSwicmVsYXRpb25zIjpbImFwcHJvdmFsIl19XSwiYXJncyI6W119LHsibmFtZSI6ImNyZWF0ZV9hbGxvd2FuY2UiLCJkaXNjcmltaW5hdG9yIjpbMTkwLDIxMSwxNDIsMzQsNTksMTIxLDEyMiwxNDFdLCJhY2NvdW50cyI6W3sibmFtZSI6Im93bmVyIiwic2lnbmVyIjp0cnVlfSx7Im5hbWUiOiJyZW50X3BheWVyIiwid3JpdGFibGUiOnRydWUsInNpZ25lciI6dHJ1ZX0seyJuYW1lIjoiYWxsb3dhbmNlIiwid3JpdGFibGUiOnRydWUsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOls5NywxMDMsMTAxLDExMCwxMTZdfSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6Im93bmVyIn0seyJraW5kIjoiYXJnIiwicGF0aCI6ImFnZW50In1dfX0seyJuYW1lIjoib3duZXJfdXNkIiwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6ImV4ZWMiLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTAxLDEyMCwxMDEsOTldfV19fSx7Im5hbWUiOiJleGVjX3VzZCIsIndyaXRhYmxlIjp0cnVlLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTAxLDEyMCwxMDEsOTksOTUsMTE3LDExNSwxMDBdfV19fSx7Im5hbWUiOiJ0b2tlbl9wcm9ncmFtIiwiYWRkcmVzcyI6IlRva2Vua2VnUWZlWnlpTndBSmJOYkdLUEZYQ1d1QnZmOVNzNjIzVlE1REEifSx7Im5hbWUiOiJzeXN0ZW1fcHJvZ3JhbSIsImFkZHJlc3MiOiIxMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMSJ9XSwiYXJncyI6W3sibmFtZSI6ImFnZW50IiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6ImJ1ZGdldCIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJjYXBfcGVyX3RyYWRlIiwidHlwZSI6InU2NCJ9LHsibmFtZSI6InRyYWRlc19wZXJfZGF5IiwidHlwZSI6InU4In0seyJuYW1lIjoiZW5kX3RzIiwidHlwZSI6Imk2NCJ9XX0seyJuYW1lIjoiY3JlYXRlX2ludGVudCIsImRpc2NyaW1pbmF0b3IiOlsyMTYsMjE0LDc5LDEyMSwyMywxOTQsOTYsMTA0XSwiYWNjb3VudHMiOlt7Im5hbWUiOiJvd25lciIsInNpZ25lciI6dHJ1ZX0seyJuYW1lIjoicmVudF9wYXllciIsIndyaXRhYmxlIjp0cnVlLCJzaWduZXIiOnRydWV9LHsibmFtZSI6ImdwdV9pbmRleCJ9LHsibmFtZSI6InNlcmllcyIsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOlsxMTUsMTAxLDExNCwxMDUsMTAxLDExNV19LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoic2VyaWVzLmdwdV9pbmRleCIsImFjY291bnQiOiJTZXJpZXMifSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6InNlcmllcy5tb250aCIsImFjY291bnQiOiJTZXJpZXMifV19fSx7Im5hbWUiOiJpbnRlbnQiLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6WzEwNSwxMTAsMTE2LDEwMSwxMTAsMTE2XX0seyJraW5kIjoiYWNjb3VudCIsInBhdGgiOiJvd25lciJ9LHsia2luZCI6ImFyZyIsInBhdGgiOiJub25jZSJ9XX19LHsibmFtZSI6Im93bmVyX3VzZCIsIndyaXRhYmxlIjp0cnVlfSx7Im5hbWUiOiJleGVjIiwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6WzEwMSwxMjAsMTAxLDk5XX1dfX0seyJuYW1lIjoiZXhlY191c2QiLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6WzEwMSwxMjAsMTAxLDk5LDk1LDExNywxMTUsMTAwXX1dfX0seyJuYW1lIjoidG9rZW5fcHJvZ3JhbSIsImFkZHJlc3MiOiJUb2tlbmtlZ1FmZVp5aU53QUpiTmJHS1BGWENXdUJ2ZjlTczYyM1ZRNURBIn0seyJuYW1lIjoic3lzdGVtX3Byb2dyYW0iLCJhZGRyZXNzIjoiMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTEifV0sImFyZ3MiOlt7Im5hbWUiOiJub25jZSIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJwb3NpdGlvbl9ub25jZSIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJzaWRlIiwidHlwZSI6InU4In0seyJuYW1lIjoicSIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJ0cmlnZ2VyX2tpbmQiLCJ0eXBlIjoidTgifSx7Im5hbWUiOiJ0cmlnZ2VyX3ZhbHVlIiwidHlwZSI6InUzMiJ9LHsibmFtZSI6Im1heF9wcmljZSIsInR5cGUiOiJ1MzIifSx7Im5hbWUiOiJkYWlseSIsInR5cGUiOiJib29sIn0seyJuYW1lIjoiZXhwaXJ5IiwidHlwZSI6Imk2NCJ9XX0seyJuYW1lIjoiZXhlY3V0ZV9pbnRlbnQiLCJkaXNjcmltaW5hdG9yIjpbNTMsMTMwLDQ3LDE1NCwyMjcsMjIwLDEyMiwyMTJdLCJhY2NvdW50cyI6W3sibmFtZSI6ImV4ZWN1dG9yIiwiZG9jcyI6WyJBbnlvbmUuIFBheXMgdGhlIHJlbnQgb2YgYSBkYWlseSBQb3NpdGlvbiBhbmQgYmVjb21lcyBpdHMgcmVudF9wYXllci4iXSwid3JpdGFibGUiOnRydWUsInNpZ25lciI6dHJ1ZX0seyJuYW1lIjoiY29uZmlnIiwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6Wzk5LDExMSwxMTAsMTAyLDEwNSwxMDNdfV19fSx7Im5hbWUiOiJncHVfaW5kZXgifSx7Im5hbWUiOiJzZXJpZXMiLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6WzExNSwxMDEsMTE0LDEwNSwxMDEsMTE1XX0seyJraW5kIjoiYWNjb3VudCIsInBhdGgiOiJzZXJpZXMuZ3B1X2luZGV4IiwiYWNjb3VudCI6IlNlcmllcyJ9LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoic2VyaWVzLm1vbnRoIiwiYWNjb3VudCI6IlNlcmllcyJ9XX0sInJlbGF0aW9ucyI6WyJpbnRlbnQiXX0seyJuYW1lIjoiaW50ZW50Iiwid3JpdGFibGUiOnRydWUsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOlsxMDUsMTEwLDExNiwxMDEsMTEwLDExNl19LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoiaW50ZW50Lm93bmVyIiwiYWNjb3VudCI6IkludGVudCJ9LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoiaW50ZW50Lm5vbmNlIiwiYWNjb3VudCI6IkludGVudCJ9XX19LHsibmFtZSI6ImludGVudF9yZW50X3BheWVyIiwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6Im93bmVyIiwicmVsYXRpb25zIjpbImludGVudCJdfSx7Im5hbWUiOiJzaWRlX21pbnQiLCJ3cml0YWJsZSI6dHJ1ZX0seyJuYW1lIjoib3duZXJfdG9rIiwiZG9jcyI6WyJPd25lcidzIHRva2VuIGFjY291bnQgZm9yIHRoZSBzaWRlIG1pbnQgKGRlbGl2ZXJ5IHdoZW4gbm90IGRhaWx5KS4iXSwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6Im93bmVyX3VzZCIsImRvY3MiOlsiT3duZXIncyB0VVNEIGFjY291bnQgKGVzY3JvdyByZWZ1bmQsIGFuZCBwYWlkX25vdyB3aGVuIGRhaWx5KS4iXSwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6InBvc2l0aW9uIiwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6InZhdWx0Iiwid3JpdGFibGUiOnRydWUsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOlsxMTgsOTcsMTE3LDEwOCwxMTZdfSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6InNlcmllcyJ9XX19LHsibmFtZSI6ImV4ZWMiLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTAxLDEyMCwxMDEsOTldfV19fSx7Im5hbWUiOiJleGVjX3VzZCIsIndyaXRhYmxlIjp0cnVlLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTAxLDEyMCwxMDEsOTksOTUsMTE3LDExNSwxMDBdfV19fSx7Im5hbWUiOiJleGVjX3RvayIsIndyaXRhYmxlIjp0cnVlLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTAxLDEyMCwxMDEsOTksOTUsMTE2LDExMSwxMDddfSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6InNpZGVfbWludCJ9XX19LHsibmFtZSI6InBob2VuaXhfcHJvZ3JhbSJ9LHsibmFtZSI6InBob2VuaXhfbG9nX2F1dGhvcml0eSIsImFkZHJlc3MiOiI3YURUc3Nwa1FOR0ttcmV4QU43Rkx4OW94VTNpUGN6U1N2SE5nZ3l1cVlrUiJ9LHsibmFtZSI6Im1hcmtldCIsIndyaXRhYmxlIjp0cnVlfSx7Im5hbWUiOiJiYXNlX3ZhdWx0Iiwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6InF1b3RlX3ZhdWx0Iiwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6InRva2VuX3Byb2dyYW0iLCJhZGRyZXNzIjoiVG9rZW5rZWdRZmVaeWlOd0FKYk5iR0tQRlhDV3VCdmY5U3M2MjNWUTVEQSJ9LHsibmFtZSI6InN5c3RlbV9wcm9ncmFtIiwiYWRkcmVzcyI6IjExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExIn1dLCJhcmdzIjpbXX0seyJuYW1lIjoiZXhwaXJlX2ludGVudCIsImRpc2NyaW1pbmF0b3IiOls0NSw4NCwyMzIsMTk5LDE0NywxNjQsNTMsOTddLCJhY2NvdW50cyI6W3sibmFtZSI6ImludGVudCIsIndyaXRhYmxlIjp0cnVlLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTA1LDExMCwxMTYsMTAxLDExMCwxMTZdfSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6ImludGVudC5vd25lciIsImFjY291bnQiOiJJbnRlbnQifSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6ImludGVudC5ub25jZSIsImFjY291bnQiOiJJbnRlbnQifV19fSx7Im5hbWUiOiJyZW50X3BheWVyIiwid3JpdGFibGUiOnRydWUsInJlbGF0aW9ucyI6WyJpbnRlbnQiXX0seyJuYW1lIjoiZXhlYyIsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOlsxMDEsMTIwLDEwMSw5OV19XX19LHsibmFtZSI6ImV4ZWNfdXNkIiwid3JpdGFibGUiOnRydWUsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOlsxMDEsMTIwLDEwMSw5OSw5NSwxMTcsMTE1LDEwMF19XX19LHsibmFtZSI6Im93bmVyX3VzZCIsImRvY3MiOlsiVGhlIGludGVudCBvd25lcidzIHRVU0QgYWNjb3VudC4iXSwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6InRva2VuX3Byb2dyYW0iLCJhZGRyZXNzIjoiVG9rZW5rZWdRZmVaeWlOd0FKYk5iR0tQRlhDV3VCdmY5U3M2MjNWUTVEQSJ9XSwiYXJncyI6W119LHsibmFtZSI6ImZhdWNldCIsImRpc2NyaW1pbmF0b3IiOlswLDk4LDU5LDMwLDE0NCwxNDIsMTEzLDEyXSwiYWNjb3VudHMiOlt7Im5hbWUiOiJvcGVyYXRvciIsImRvY3MiOlsiT25lIG9mIGNvbmZpZy5mYXVjZXRfb3BlcmF0b3JzOyBwYXlzIHRoZSBmZWUgYW5kIHRoZSBTT0wgZHJvcC4iXSwid3JpdGFibGUiOnRydWUsInNpZ25lciI6dHJ1ZX0seyJuYW1lIjoicmVudF9wYXllciIsIndyaXRhYmxlIjp0cnVlLCJzaWduZXIiOnRydWV9LHsibmFtZSI6ImNvbmZpZyIsIndyaXRhYmxlIjp0cnVlLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbOTksMTExLDExMCwxMDIsMTA1LDEwM119XX19LHsibmFtZSI6InJlY2lwaWVudCIsIndyaXRhYmxlIjp0cnVlfSx7Im5hbWUiOiJmYXVjZXRfdXNlciIsIndyaXRhYmxlIjp0cnVlLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTAwLDExNCwxMDUsMTEyXX0seyJraW5kIjoiYWNjb3VudCIsInBhdGgiOiJyZWNpcGllbnQifV19fSx7Im5hbWUiOiJ1c2RfbWludCIsIndyaXRhYmxlIjp0cnVlLCJyZWxhdGlvbnMiOlsiY29uZmlnIl19LHsibmFtZSI6InJlY2lwaWVudF91c2QiLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiYWNjb3VudCIsInBhdGgiOiJyZWNpcGllbnQifSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6InRva2VuX3Byb2dyYW0ifSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6InVzZF9taW50In1dLCJwcm9ncmFtIjp7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTQwLDE1MSwzNywxNDMsNzgsMzYsMTM3LDI0MSwxODcsNjEsMTYsNDEsMjAsMTQyLDEzLDEzMSwxMSw5MCwxOSwxNTMsMjE4LDI1NSwxNiwxMzIsNCwxNDIsMTIzLDIxNiwyMTksMjMzLDI0OCw4OV19fX0seyJuYW1lIjoidG9rZW5fcHJvZ3JhbSIsImFkZHJlc3MiOiJUb2tlbmtlZ1FmZVp5aU53QUpiTmJHS1BGWENXdUJ2ZjlTczYyM1ZRNURBIn0seyJuYW1lIjoiYXNzb2NpYXRlZF90b2tlbl9wcm9ncmFtIiwiYWRkcmVzcyI6IkFUb2tlbkdQdmJkR1Z4cjFiMmh2WmJzaXFXNXhXSDI1ZWZUTnNMSkE4a25MIn0seyJuYW1lIjoic3lzdGVtX3Byb2dyYW0iLCJhZGRyZXNzIjoiMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTEifV0sImFyZ3MiOltdfSx7Im5hbWUiOiJpbml0aWFsaXplIiwiZG9jcyI6WyJDcmVhdGVzIENvbmZpZywgRXhlYyBhbmQgZXhlY191c2QuIFZlcmlmaWVzIHRoZSB0VVNEIG1pbnQuIE9ubHkgdGhlIHByb2dyYW0ncyB1cGdyYWRlIiwiYXV0aG9yaXR5IGNhbiBjYWxsIGl0IChpdCBiZWNvbWVzIHRoZSBhZG1pbikuIl0sImRpc2NyaW1pbmF0b3IiOlsxNzUsMTc1LDEwOSwzMSwxMywxNTIsMTU1LDIzN10sImFjY291bnRzIjpbeyJuYW1lIjoiYWRtaW4iLCJkb2NzIjpbIk11c3QgYmUgdGhlIHByb2dyYW0ncyB1cGdyYWRlIGF1dGhvcml0eSwgc28gbm9ib2R5IGNhbiBmcm9udC1ydW4gdGhlIGRlcGxveWVyLiJdLCJzaWduZXIiOnRydWV9LHsibmFtZSI6InByb2dyYW0iLCJhZGRyZXNzIjoiZW1iclNtb0doS0RCelBlYjFQUWdvZG9WWHUyeVBnZlRrZHFZTEx1d2diaiJ9LHsibmFtZSI6InByb2dyYW1fZGF0YSJ9LHsibmFtZSI6InJlbnRfcGF5ZXIiLCJ3cml0YWJsZSI6dHJ1ZSwic2lnbmVyIjp0cnVlfSx7Im5hbWUiOiJjb25maWciLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6Wzk5LDExMSwxMTAsMTAyLDEwNSwxMDNdfV19fSx7Im5hbWUiOiJleGVjIiwid3JpdGFibGUiOnRydWUsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOlsxMDEsMTIwLDEwMSw5OV19XX19LHsibmFtZSI6InVzZF9taW50IiwiZG9jcyI6WyJ0VVNEIGtleXBhaXIgbWludC4gTXVzdCBhbHJlYWR5IGhhdmUgbWludCBhdXRob3JpdHkgPSBjb25maWcgUERBLCA2IGRlY2ltYWxzLCIsIm5vIGZyZWV6ZSBhdXRob3JpdHkgYW5kIHplcm8gc3VwcGx5LiJdfSx7Im5hbWUiOiJleGVjX3VzZCIsIndyaXRhYmxlIjp0cnVlLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTAxLDEyMCwxMDEsOTksOTUsMTE3LDExNSwxMDBdfV19fSx7Im5hbWUiOiJ0b2tlbl9wcm9ncmFtIiwiYWRkcmVzcyI6IlRva2Vua2VnUWZlWnlpTndBSmJOYkdLUEZYQ1d1QnZmOVNzNjIzVlE1REEifSx7Im5hbWUiOiJzeXN0ZW1fcHJvZ3JhbSIsImFkZHJlc3MiOiIxMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMSJ9XSwiYXJncyI6W3sibmFtZSI6InBhcmFtcyIsInR5cGUiOnsiZGVmaW5lZCI6eyJuYW1lIjoiSW5pdGlhbGl6ZVBhcmFtcyJ9fX1dfSx7Im5hbWUiOiJsaXN0X3NlcmllcyIsImRpc2NyaW1pbmF0b3IiOlsyMjMsOTIsNzQsMTkxLDYsMjksNjQsMTM5XSwiYWNjb3VudHMiOlt7Im5hbWUiOiJyZW50X3BheWVyIiwid3JpdGFibGUiOnRydWUsInNpZ25lciI6dHJ1ZX0seyJuYW1lIjoiY29uZmlnIiwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6Wzk5LDExMSwxMTAsMTAyLDEwNSwxMDNdfV19fSx7Im5hbWUiOiJncHVfaW5kZXgifSx7Im5hbWUiOiJzZXJpZXMiLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6WzExNSwxMDEsMTE0LDEwNSwxMDEsMTE1XX0seyJraW5kIjoiYWNjb3VudCIsInBhdGgiOiJncHVfaW5kZXgifSx7ImtpbmQiOiJhcmciLCJwYXRoIjoibW9udGgifV19fSx7Im5hbWUiOiJsb25nX21pbnQiLCJkb2NzIjpbIktleXBhaXIgbWludCwgbWludCBhdXRob3JpdHkgYWxyZWFkeSBzZXQgdG8gdGhlIFNlcmllcyBQREEuIl19LHsibmFtZSI6InNob3J0X21pbnQiLCJkb2NzIjpbIktleXBhaXIgbWludCwgbWludCBhdXRob3JpdHkgYWxyZWFkeSBzZXQgdG8gdGhlIFNlcmllcyBQREEuIl19LHsibmFtZSI6InVzZF9taW50IiwicmVsYXRpb25zIjpbImNvbmZpZyJdfSx7Im5hbWUiOiJ2YXVsdCIsIndyaXRhYmxlIjp0cnVlLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTE4LDk3LDExNywxMDgsMTE2XX0seyJraW5kIjoiYWNjb3VudCIsInBhdGgiOiJzZXJpZXMifV19fSx7Im5hbWUiOiJleGVjIiwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6WzEwMSwxMjAsMTAxLDk5XX1dfX0seyJuYW1lIjoiZXhlY19sb25nX3RvayIsImRvY3MiOlsiRXhlYyBzY3JhdGNoIGFjY291bnQgZm9yIHRoZSBMb25nIG1pbnQgKFBob2VuaXggYmFzZSBhY2NvdW50IGZvciBpbnRlbnRzIGFuZCBhZ2VudHMpLiJdLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6WzEwMSwxMjAsMTAxLDk5LDk1LDExNiwxMTEsMTA3XX0seyJraW5kIjoiYWNjb3VudCIsInBhdGgiOiJsb25nX21pbnQifV19fSx7Im5hbWUiOiJleGVjX3Nob3J0X3RvayIsImRvY3MiOlsiRXhlYyBzY3JhdGNoIGFjY291bnQgZm9yIHRoZSBTaG9ydCBtaW50LiJdLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6WzEwMSwxMjAsMTAxLDk5LDk1LDExNiwxMTEsMTA3XX0seyJraW5kIjoiYWNjb3VudCIsInBhdGgiOiJzaG9ydF9taW50In1dfX0seyJuYW1lIjoidG9rZW5fcHJvZ3JhbSIsImFkZHJlc3MiOiJUb2tlbmtlZ1FmZVp5aU53QUpiTmJHS1BGWENXdUJ2ZjlTczYyM1ZRNURBIn0seyJuYW1lIjoic3lzdGVtX3Byb2dyYW0iLCJhZGRyZXNzIjoiMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTEifV0sImFyZ3MiOlt7Im5hbWUiOiJtb250aCIsInR5cGUiOiJ1MzIifV19LHsibmFtZSI6Im1pbnRfZmxvYXQiLCJkb2NzIjpbIk1pbnRzIHRVU0QgZm9yIHRoZSBrZWVwZXIncyBtYXJrZXQtbWFraW5nIGZsb2F0IChjb3VudHMgYWdhaW5zdCBmYXVjZXRfY2FwX3RvdGFsKS4iXSwiZGlzY3JpbWluYXRvciI6WzE5NCw5OSwyMjQsNDQsMTIxLDYsMTQ5LDc0XSwiYWNjb3VudHMiOlt7Im5hbWUiOiJhZG1pbiIsInNpZ25lciI6dHJ1ZSwicmVsYXRpb25zIjpbImNvbmZpZyJdfSx7Im5hbWUiOiJjb25maWciLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6Wzk5LDExMSwxMTAsMTAyLDEwNSwxMDNdfV19fSx7Im5hbWUiOiJ1c2RfbWludCIsIndyaXRhYmxlIjp0cnVlLCJyZWxhdGlvbnMiOlsiY29uZmlnIl19LHsibmFtZSI6InRvIiwiZG9jcyI6WyJBbnkgdFVTRCB0b2tlbiBhY2NvdW50ICh0aGUga2VlcGVyJ3MgbWFya2V0LW1ha2luZyBmbG9hdCkuIl0sIndyaXRhYmxlIjp0cnVlfSx7Im5hbWUiOiJ0b2tlbl9wcm9ncmFtIiwiYWRkcmVzcyI6IlRva2Vua2VnUWZlWnlpTndBSmJOYkdLUEZYQ1d1QnZmOVNzNjIzVlE1REEifV0sImFyZ3MiOlt7Im5hbWUiOiJhbW91bnQiLCJ0eXBlIjoidTY0In1dfSx7Im5hbWUiOiJtaW50X3BhaXIiLCJkaXNjcmltaW5hdG9yIjpbMTksMTQ5LDk0LDExMCwxODEsMTg2LDMzLDEwN10sImFjY291bnRzIjpbeyJuYW1lIjoib3duZXIiLCJzaWduZXIiOnRydWV9LHsibmFtZSI6InNlcmllcyIsIndyaXRhYmxlIjp0cnVlLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTE1LDEwMSwxMTQsMTA1LDEwMSwxMTVdfSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6InNlcmllcy5ncHVfaW5kZXgiLCJhY2NvdW50IjoiU2VyaWVzIn0seyJraW5kIjoiYWNjb3VudCIsInBhdGgiOiJzZXJpZXMubW9udGgiLCJhY2NvdW50IjoiU2VyaWVzIn1dfX0seyJuYW1lIjoibG9uZ19taW50Iiwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6InNob3J0X21pbnQiLCJ3cml0YWJsZSI6dHJ1ZX0seyJuYW1lIjoidmF1bHQiLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6WzExOCw5NywxMTcsMTA4LDExNl19LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoic2VyaWVzIn1dfX0seyJuYW1lIjoib3duZXJfdXNkIiwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6Im93bmVyX2xvbmciLCJ3cml0YWJsZSI6dHJ1ZX0seyJuYW1lIjoib3duZXJfc2hvcnQiLCJ3cml0YWJsZSI6dHJ1ZX0seyJuYW1lIjoidG9rZW5fcHJvZ3JhbSIsImFkZHJlc3MiOiJUb2tlbmtlZ1FmZVp5aU53QUpiTmJHS1BGWENXdUJ2ZjlTczYyM1ZRNURBIn1dLCJhcmdzIjpbeyJuYW1lIjoicSIsInR5cGUiOiJ1NjQifV19LHsibmFtZSI6Im9uX3JlcG9ydCIsImRvY3MiOlsiQ2hhaW5saW5rIENSRSByZWNlaXZlcjogc2FtZSBsb2dpYyBhcyBwb3N0X2ZpeCB3aXRoIGZsYWcgQ1JFLiJdLCJkaXNjcmltaW5hdG9yIjpbMjE0LDE3MywxOCwyMjEsMTczLDE0OCwxNTEsMjA4XSwiYWNjb3VudHMiOlt7Im5hbWUiOiJmb3J3YXJkZXJfc3RhdGUiLCJkb2NzIjpbInRoYXQgcHJvZ3JhbSdzIFBEQSBgW1wiZm9yd2FyZGVyXCIsIGZvcndhcmRlcl9zdGF0ZSwgZW1icl1gIChjaGVja2VkIGluIHRoZSBoYW5kbGVyKS4iXX0seyJuYW1lIjoiZm9yd2FyZGVyX2F1dGhvcml0eSIsImRvY3MiOlsiRm9yd2FyZGVyIGF1dGhvcml0eSBQREEsIHNpZ25lZCBieSB0aGUgZm9yd2FyZGVyJ3MgQ1BJOyBtdXN0IGVxdWFsIGNvbmZpZy5jcmVfZm9yd2FyZGVyLiJdLCJzaWduZXIiOnRydWV9LHsibmFtZSI6ImNvbmZpZyIsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOls5OSwxMTEsMTEwLDEwMiwxMDUsMTAzXX1dfX0seyJuYW1lIjoiZ3B1X2luZGV4IiwiZG9jcyI6WyJNdXN0IGFscmVhZHkgZXhpc3QgKHRoZSBmb3J3YXJkZXIgY2Fubm90IHBheSByZW50KS4iXSwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6Imluc3RydWN0aW9ucyIsImFkZHJlc3MiOiJTeXN2YXIxbnN0cnVjdGlvbnMxMTExMTExMTExMTExMTExMTExMTExMTExIn1dLCJhcmdzIjpbeyJuYW1lIjoibWV0YWRhdGEiLCJ0eXBlIjoiYnl0ZXMifSx7Im5hbWUiOiJyZXBvcnQiLCJ0eXBlIjoiYnl0ZXMifV19LHsibmFtZSI6InBvc3RfZml4IiwiZG9jcyI6WyJgaGVsZF9tYXNrYCBiaXQgaSA9IHZhbHVlc1tpXSB3YXMgSEVMRCAoYml0cyBhdCBvciBhYm92ZSB2YWx1ZXMubGVuKCkgbXVzdCBiZSAwKS4iXSwiZGlzY3JpbWluYXRvciI6WzU1LDI0Niw3Miw3MSwyLDMsMTQwLDI0OV0sImFjY291bnRzIjpbeyJuYW1lIjoicG9zdGVyIiwic2lnbmVyIjp0cnVlfSx7Im5hbWUiOiJncHVfaW5kZXgiLCJkb2NzIjpbIk11c3QgbGlzdCBgcG9zdGVyYCBpbiBwb3N0ZXJzIChjaGVja2VkIGluIHRoZSBoYW5kbGVyKS4iXSwid3JpdGFibGUiOnRydWV9XSwiYXJncyI6W3sibmFtZSI6ImRheSIsInR5cGUiOiJ1MzIifSx7Im5hbWUiOiJ2YWx1ZXMiLCJ0eXBlIjp7InZlYyI6InUzMiJ9fSx7Im5hbWUiOiJoZWxkX21hc2siLCJ0eXBlIjoidTE2In0seyJuYW1lIjoiZXZpZGVuY2VfaGFzaCIsInR5cGUiOnsiYXJyYXkiOlsidTgiLDMyXX19XX0seyJuYW1lIjoicmVjbGFpbV9wb3NpdGlvbl9yZW50IiwiZGlzY3JpbWluYXRvciI6WzE4MywyMjUsNzksMzMsMTA4LDI1MCwyMDIsMl0sImFjY291bnRzIjpbeyJuYW1lIjoicmVudF9wYXllciIsIndyaXRhYmxlIjp0cnVlLCJzaWduZXIiOnRydWUsInJlbGF0aW9ucyI6WyJwb3NpdGlvbiJdfSx7Im5hbWUiOiJwb3NpdGlvbiIsIndyaXRhYmxlIjp0cnVlfV0sImFyZ3MiOltdfSx7Im5hbWUiOiJyZWRlZW1fcGFpciIsImRpc2NyaW1pbmF0b3IiOlsxNTcsMTAyLDEyNSwxOTIsMzEsNDgsMTY1LDExNF0sImFjY291bnRzIjpbeyJuYW1lIjoib3duZXIiLCJzaWduZXIiOnRydWV9LHsibmFtZSI6InNlcmllcyIsIndyaXRhYmxlIjp0cnVlLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTE1LDEwMSwxMTQsMTA1LDEwMSwxMTVdfSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6InNlcmllcy5ncHVfaW5kZXgiLCJhY2NvdW50IjoiU2VyaWVzIn0seyJraW5kIjoiYWNjb3VudCIsInBhdGgiOiJzZXJpZXMubW9udGgiLCJhY2NvdW50IjoiU2VyaWVzIn1dfX0seyJuYW1lIjoibG9uZ19taW50Iiwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6InNob3J0X21pbnQiLCJ3cml0YWJsZSI6dHJ1ZX0seyJuYW1lIjoidmF1bHQiLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6WzExOCw5NywxMTcsMTA4LDExNl19LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoic2VyaWVzIn1dfX0seyJuYW1lIjoib3duZXJfdXNkIiwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6Im93bmVyX2xvbmciLCJ3cml0YWJsZSI6dHJ1ZX0seyJuYW1lIjoib3duZXJfc2hvcnQiLCJ3cml0YWJsZSI6dHJ1ZX0seyJuYW1lIjoidG9rZW5fcHJvZ3JhbSIsImFkZHJlc3MiOiJUb2tlbmtlZ1FmZVp5aU53QUpiTmJHS1BGWENXdUJ2ZjlTczYyM1ZRNURBIn1dLCJhcmdzIjpbeyJuYW1lIjoicSIsInR5cGUiOiJ1NjQifV19LHsibmFtZSI6InJlZ2lzdGVyX2dwdSIsImRpc2NyaW1pbmF0b3IiOlsyMDgsMTE3LDc3LDkxLDE3MywyMTYsMzcsMTg1XSwiYWNjb3VudHMiOlt7Im5hbWUiOiJhZG1pbiIsInNpZ25lciI6dHJ1ZSwicmVsYXRpb25zIjpbImNvbmZpZyJdfSx7Im5hbWUiOiJyZW50X3BheWVyIiwid3JpdGFibGUiOnRydWUsInNpZ25lciI6dHJ1ZX0seyJuYW1lIjoiY29uZmlnIiwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6Wzk5LDExMSwxMTAsMTAyLDEwNSwxMDNdfV19fSx7Im5hbWUiOiJncHVfaW5kZXgiLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6WzEwMywxMTIsMTE3XX0seyJraW5kIjoiYXJnIiwicGF0aCI6ImdwdV9pZCJ9XX19LHsibmFtZSI6InN5c3RlbV9wcm9ncmFtIiwiYWRkcmVzcyI6IjExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExIn1dLCJhcmdzIjpbeyJuYW1lIjoiZ3B1X2lkIiwidHlwZSI6eyJhcnJheSI6WyJ1OCIsOF19fSx7Im5hbWUiOiJsYWJlbCIsInR5cGUiOnsiYXJyYXkiOlsidTgiLDE2XX19LHsibmFtZSI6ImRlbW8iLCJ0eXBlIjoiYm9vbCJ9LHsibmFtZSI6ImRheV9zZWNzIiwidHlwZSI6InUzMiJ9LHsibmFtZSI6ImVwb2NoX3RzIiwidHlwZSI6Imk2NCJ9LHsibmFtZSI6ImVwb2NoX2RheSIsInR5cGUiOiJ1MzIifSx7Im5hbWUiOiJncmFjZV9zZWNzIiwidHlwZSI6InUzMiJ9LHsibmFtZSI6Im1ldGhvZF9oYXNoIiwidHlwZSI6eyJhcnJheSI6WyJ1OCIsMzJdfX0seyJuYW1lIjoiZmlyc3RfZGF5IiwidHlwZSI6InUzMiJ9LHsibmFtZSI6InBvc3RlcnMiLCJ0eXBlIjp7ImFycmF5IjpbInB1YmtleSIsMl19fV19LHsibmFtZSI6InJlcXVlc3RfYXBwcm92YWwiLCJkaXNjcmltaW5hdG9yIjpbMTQsMzEsMTM0LDc4LDg5LDE3NSw0NSwxNTddLCJhY2NvdW50cyI6W3sibmFtZSI6ImFnZW50Iiwic2lnbmVyIjp0cnVlLCJyZWxhdGlvbnMiOlsiYWxsb3dhbmNlIl19LHsibmFtZSI6InJlbnRfcGF5ZXIiLCJ3cml0YWJsZSI6dHJ1ZSwic2lnbmVyIjp0cnVlfSx7Im5hbWUiOiJhbGxvd2FuY2UiLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbOTcsMTAzLDEwMSwxMTAsMTE2XX0seyJraW5kIjoiYWNjb3VudCIsInBhdGgiOiJhbGxvd2FuY2Uub3duZXIiLCJhY2NvdW50IjoiQWdlbnRBbGxvd2FuY2UifSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6ImFnZW50In1dfX0seyJuYW1lIjoic2VyaWVzIiwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6WzExNSwxMDEsMTE0LDEwNSwxMDEsMTE1XX0seyJraW5kIjoiYWNjb3VudCIsInBhdGgiOiJzZXJpZXMuZ3B1X2luZGV4IiwiYWNjb3VudCI6IlNlcmllcyJ9LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoic2VyaWVzLm1vbnRoIiwiYWNjb3VudCI6IlNlcmllcyJ9XX19LHsibmFtZSI6ImFwcHJvdmFsIiwid3JpdGFibGUiOnRydWUsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOls5NywxMTIsMTEyLDExNCwxMTEsMTE4LDk3LDEwOF19LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoiYWxsb3dhbmNlIn0seyJraW5kIjoiYXJnIiwicGF0aCI6Im5vbmNlIn1dfX0seyJuYW1lIjoic3lzdGVtX3Byb2dyYW0iLCJhZGRyZXNzIjoiMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTEifV0sImFyZ3MiOlt7Im5hbWUiOiJub25jZSIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJzaWRlIiwidHlwZSI6InU4In0seyJuYW1lIjoicSIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJtYXhfcHJpY2UiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoiZGFpbHkiLCJ0eXBlIjoiYm9vbCJ9LHsibmFtZSI6ImV4cGlyZXNfdHMiLCJ0eXBlIjoiaTY0In1dfSx7Im5hbWUiOiJyZXZva2VfYWxsb3dhbmNlIiwiZGlzY3JpbWluYXRvciI6WzEyMSwxMTQsMTQxLDE1MywxMjgsMTY0LDEwMSwxMTNdLCJhY2NvdW50cyI6W3sibmFtZSI6Im93bmVyIiwic2lnbmVyIjp0cnVlLCJyZWxhdGlvbnMiOlsiYWxsb3dhbmNlIl19LHsibmFtZSI6ImFsbG93YW5jZSIsIndyaXRhYmxlIjp0cnVlLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbOTcsMTAzLDEwMSwxMTAsMTE2XX0seyJraW5kIjoiYWNjb3VudCIsInBhdGgiOiJvd25lciJ9LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoiYWxsb3dhbmNlLmFnZW50IiwiYWNjb3VudCI6IkFnZW50QWxsb3dhbmNlIn1dfX0seyJuYW1lIjoicmVudF9wYXllciIsIndyaXRhYmxlIjp0cnVlLCJyZWxhdGlvbnMiOlsiYWxsb3dhbmNlIl19LHsibmFtZSI6ImV4ZWMiLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTAxLDEyMCwxMDEsOTldfV19fSx7Im5hbWUiOiJleGVjX3VzZCIsIndyaXRhYmxlIjp0cnVlLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTAxLDEyMCwxMDEsOTksOTUsMTE3LDExNSwxMDBdfV19fSx7Im5hbWUiOiJvd25lcl91c2QiLCJ3cml0YWJsZSI6dHJ1ZX0seyJuYW1lIjoidG9rZW5fcHJvZ3JhbSIsImFkZHJlc3MiOiJUb2tlbmtlZ1FmZVp5aU53QUpiTmJHS1BGWENXdUJ2ZjlTczYyM1ZRNURBIn1dLCJhcmdzIjpbXX0seyJuYW1lIjoic2V0X2ZhdWNldF9wYXJhbXMiLCJkaXNjcmltaW5hdG9yIjpbMywyMTcsOTMsMTE3LDEwMSw1OCwyMjAsMTM5XSwiYWNjb3VudHMiOlt7Im5hbWUiOiJhZG1pbiIsInNpZ25lciI6dHJ1ZSwicmVsYXRpb25zIjpbImNvbmZpZyJdfSx7Im5hbWUiOiJjb25maWciLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6Wzk5LDExMSwxMTAsMTAyLDEwNSwxMDNdfV19fV0sImFyZ3MiOlt7Im5hbWUiOiJkcmlwX2Ftb3VudCIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJkcmlwX2xhbXBvcnRzIiwidHlwZSI6InU2NCJ9LHsibmFtZSI6ImRyaXBfcGVyaW9kX3NlY3MiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoiZmF1Y2V0X2NhcF90b3RhbCIsInR5cGUiOiJ1NjQifV19LHsibmFtZSI6InNldF9tYXJrZXRzIiwiZG9jcyI6WyJTdG9yZXMgdGhlIFBob2VuaXggTG9uZy90VVNEIGFuZCBTaG9ydC90VVNEIG1hcmtldHMgYWZ0ZXIgY2hlY2tpbmcgdGhlaXIgaGVhZGVycy4iXSwiZGlzY3JpbWluYXRvciI6WzYsNTYsNzAsNjUsNyw2NSw1OSwxNjRdLCJhY2NvdW50cyI6W3sibmFtZSI6ImFkbWluIiwic2lnbmVyIjp0cnVlLCJyZWxhdGlvbnMiOlsiY29uZmlnIl19LHsibmFtZSI6ImNvbmZpZyIsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOls5OSwxMTEsMTEwLDEwMiwxMDUsMTAzXX1dfX0seyJuYW1lIjoic2VyaWVzIiwid3JpdGFibGUiOnRydWUsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOlsxMTUsMTAxLDExNCwxMDUsMTAxLDExNV19LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoic2VyaWVzLmdwdV9pbmRleCIsImFjY291bnQiOiJTZXJpZXMifSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6InNlcmllcy5tb250aCIsImFjY291bnQiOiJTZXJpZXMifV19fSx7Im5hbWUiOiJsb25nX21hcmtldCJ9LHsibmFtZSI6InNob3J0X21hcmtldCJ9XSwiYXJncyI6W119LHsibmFtZSI6InNldF9wYXlvdXQiLCJkaXNjcmltaW5hdG9yIjpbNTUsNDMsMTMyLDUxLDIyNywxNjksMjQyLDE5NV0sImFjY291bnRzIjpbeyJuYW1lIjoib3duZXIiLCJzaWduZXIiOnRydWUsInJlbGF0aW9ucyI6WyJwb3NpdGlvbiJdfSx7Im5hbWUiOiJwb3NpdGlvbiIsIndyaXRhYmxlIjp0cnVlfV0sImFyZ3MiOlt7Im5hbWUiOiJwYXllZSIsInR5cGUiOiJwdWJrZXkifV19LHsibmFtZSI6InNldF9wb3N0ZXJzIiwiZGlzY3JpbWluYXRvciI6WzQsMTg0LDE5Niw1NywyMzYsMjE2LDM5LDQ3XSwiYWNjb3VudHMiOlt7Im5hbWUiOiJhZG1pbiIsInNpZ25lciI6dHJ1ZSwicmVsYXRpb25zIjpbImNvbmZpZyJdfSx7Im5hbWUiOiJjb25maWciLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbOTksMTExLDExMCwxMDIsMTA1LDEwM119XX19LHsibmFtZSI6ImdwdV9pbmRleCIsIndyaXRhYmxlIjp0cnVlfV0sImFyZ3MiOlt7Im5hbWUiOiJwb3N0ZXJzIiwidHlwZSI6eyJhcnJheSI6WyJwdWJrZXkiLDJdfX1dfSx7Im5hbWUiOiJzZXRfcm9sZXMiLCJkaXNjcmltaW5hdG9yIjpbMTE5LDg2LDEyOSwxNjEsNTUsMjMsMjUwLDEyXSwiYWNjb3VudHMiOlt7Im5hbWUiOiJhZG1pbiIsInNpZ25lciI6dHJ1ZSwicmVsYXRpb25zIjpbImNvbmZpZyJdfSx7Im5hbWUiOiJjb25maWciLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6Wzk5LDExMSwxMTAsMTAyLDEwNSwxMDNdfV19fV0sImFyZ3MiOlt7Im5hbWUiOiJmYXVjZXRfb3BlcmF0b3JzIiwidHlwZSI6eyJhcnJheSI6WyJwdWJrZXkiLDJdfX0seyJuYW1lIjoiY3JlX2ZvcndhcmRlciIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJjcmVfdHJhbnNtaXR0ZXIiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoiY3JlX3dvcmtmbG93X293bmVyIiwidHlwZSI6eyJhcnJheSI6WyJ1OCIsMjBdfX0seyJuYW1lIjoiY3JlX3dvcmtmbG93X25hbWUiLCJ0eXBlIjp7ImFycmF5IjpbInU4IiwxMF19fV19LHsibmFtZSI6InNldHRsZSIsImRpc2NyaW1pbmF0b3IiOlsxNzUsNDIsMTg1LDg3LDE0NCwxMzEsMTAyLDIxMl0sImFjY291bnRzIjpbeyJuYW1lIjoib3duZXIiLCJzaWduZXIiOnRydWV9LHsibmFtZSI6InNlcmllcyIsIndyaXRhYmxlIjp0cnVlLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTE1LDEwMSwxMTQsMTA1LDEwMSwxMTVdfSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6InNlcmllcy5ncHVfaW5kZXgiLCJhY2NvdW50IjoiU2VyaWVzIn0seyJraW5kIjoiYWNjb3VudCIsInBhdGgiOiJzZXJpZXMubW9udGgiLCJhY2NvdW50IjoiU2VyaWVzIn1dfX0seyJuYW1lIjoic2lkZV9taW50Iiwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6Im93bmVyX3RvayIsIndyaXRhYmxlIjp0cnVlfSx7Im5hbWUiOiJvd25lcl91c2QiLCJ3cml0YWJsZSI6dHJ1ZX0seyJuYW1lIjoidmF1bHQiLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6WzExOCw5NywxMTcsMTA4LDExNl19LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoic2VyaWVzIn1dfX0seyJuYW1lIjoidG9rZW5fcHJvZ3JhbSIsImFkZHJlc3MiOiJUb2tlbmtlZ1FmZVp5aU53QUpiTmJHS1BGWENXdUJ2ZjlTczYyM1ZRNURBIn1dLCJhcmdzIjpbeyJuYW1lIjoic2lkZSIsInR5cGUiOiJ1OCJ9LHsibmFtZSI6InEiLCJ0eXBlIjoidTY0In1dfSx7Im5hbWUiOiJzdHJlYW1fb3V0IiwiZGlzY3JpbWluYXRvciI6WzkwLDI0NywxNDcsMTE0LDc2LDE0NCwyMjMsOTZdLCJhY2NvdW50cyI6W3sibmFtZSI6Im93bmVyIiwic2lnbmVyIjp0cnVlfSx7Im5hbWUiOiJyZW50X3BheWVyIiwid3JpdGFibGUiOnRydWUsInNpZ25lciI6dHJ1ZX0seyJuYW1lIjoiZ3B1X2luZGV4In0seyJuYW1lIjoic2VyaWVzIiwid3JpdGFibGUiOnRydWUsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOlsxMTUsMTAxLDExNCwxMDUsMTAxLDExNV19LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoic2VyaWVzLmdwdV9pbmRleCIsImFjY291bnQiOiJTZXJpZXMifSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6InNlcmllcy5tb250aCIsImFjY291bnQiOiJTZXJpZXMifV19fSx7Im5hbWUiOiJzaWRlX21pbnQiLCJkb2NzIjpbIkxvbmcgb3IgU2hvcnQgbWludCBvZiB0aGUgc2VyaWVzLCBtYXRjaGluZyBgc2lkZWAuIl0sIndyaXRhYmxlIjp0cnVlfSx7Im5hbWUiOiJvd25lcl90b2siLCJ3cml0YWJsZSI6dHJ1ZX0seyJuYW1lIjoicG9zaXRpb24iLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6WzExMiwxMTEsMTE1XX0seyJraW5kIjoiYWNjb3VudCIsInBhdGgiOiJzZXJpZXMifSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6Im93bmVyIn0seyJraW5kIjoiYXJnIiwicGF0aCI6Im5vbmNlIn1dfX0seyJuYW1lIjoidmF1bHQiLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6WzExOCw5NywxMTcsMTA4LDExNl19LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoic2VyaWVzIn1dfX0seyJuYW1lIjoicGF5ZWVfdXNkIiwiZG9jcyI6WyJQYXllZSdzIHRVU0QgYWNjb3VudCAoYW55IGFjY291bnQgb3duZWQgYnkgYHBheWVlYCkuIl0sIndyaXRhYmxlIjp0cnVlfSx7Im5hbWUiOiJ0b2tlbl9wcm9ncmFtIiwiYWRkcmVzcyI6IlRva2Vua2VnUWZlWnlpTndBSmJOYkdLUEZYQ1d1QnZmOVNzNjIzVlE1REEifSx7Im5hbWUiOiJzeXN0ZW1fcHJvZ3JhbSIsImFkZHJlc3MiOiIxMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExMSJ9XSwiYXJncyI6W3sibmFtZSI6InNpZGUiLCJ0eXBlIjoidTgifSx7Im5hbWUiOiJxIiwidHlwZSI6InU2NCJ9LHsibmFtZSI6InBheWVlIiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6Im5vbmNlIiwidHlwZSI6InU2NCJ9XX0seyJuYW1lIjoic3luYyIsImRpc2NyaW1pbmF0b3IiOls0LDIxOSw0MCwxNjQsMjEsMTU3LDE4OSw4OF0sImFjY291bnRzIjpbeyJuYW1lIjoiZ3B1X2luZGV4In0seyJuYW1lIjoic2VyaWVzIiwid3JpdGFibGUiOnRydWUsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOlsxMTUsMTAxLDExNCwxMDUsMTAxLDExNV19LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoic2VyaWVzLmdwdV9pbmRleCIsImFjY291bnQiOiJTZXJpZXMifSx7ImtpbmQiOiJhY2NvdW50IiwicGF0aCI6InNlcmllcy5tb250aCIsImFjY291bnQiOiJTZXJpZXMifV19fV0sImFyZ3MiOlt7Im5hbWUiOiJtYXhfZGF5cyIsInR5cGUiOiJ1OCJ9XX0seyJuYW1lIjoidW5zdHJlYW0iLCJkaXNjcmltaW5hdG9yIjpbMTEyLDc3LDE1MywyNiwyMDMsNTMsMTQyLDE4NV0sImFjY291bnRzIjpbeyJuYW1lIjoib3duZXIiLCJzaWduZXIiOnRydWUsInJlbGF0aW9ucyI6WyJwb3NpdGlvbiJdfSx7Im5hbWUiOiJncHVfaW5kZXgifSx7Im5hbWUiOiJzZXJpZXMiLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6WzExNSwxMDEsMTE0LDEwNSwxMDEsMTE1XX0seyJraW5kIjoiYWNjb3VudCIsInBhdGgiOiJzZXJpZXMuZ3B1X2luZGV4IiwiYWNjb3VudCI6IlNlcmllcyJ9LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoic2VyaWVzLm1vbnRoIiwiYWNjb3VudCI6IlNlcmllcyJ9XX0sInJlbGF0aW9ucyI6WyJwb3NpdGlvbiJdfSx7Im5hbWUiOiJwb3NpdGlvbiIsIndyaXRhYmxlIjp0cnVlfSx7Im5hbWUiOiJyZW50X3BheWVyIiwid3JpdGFibGUiOnRydWUsInJlbGF0aW9ucyI6WyJwb3NpdGlvbiJdfSx7Im5hbWUiOiJzaWRlX21pbnQiLCJ3cml0YWJsZSI6dHJ1ZX0seyJuYW1lIjoib3duZXJfdG9rIiwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6Im93bmVyX3VzZCIsIndyaXRhYmxlIjp0cnVlfSx7Im5hbWUiOiJ2YXVsdCIsIndyaXRhYmxlIjp0cnVlLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTE4LDk3LDExNywxMDgsMTE2XX0seyJraW5kIjoiYWNjb3VudCIsInBhdGgiOiJzZXJpZXMifV19fSx7Im5hbWUiOiJ0b2tlbl9wcm9ncmFtIiwiYWRkcmVzcyI6IlRva2Vua2VnUWZlWnlpTndBSmJOYkdLUEZYQ1d1QnZmOVNzNjIzVlE1REEifV0sImFyZ3MiOltdfSx7Im5hbWUiOiJ1cGRhdGVfYWxsb3dhbmNlIiwiZGlzY3JpbWluYXRvciI6WzI1Miw1Nyw2MywyMzAsMTk5LDEwOSwxNDUsMjZdLCJhY2NvdW50cyI6W3sibmFtZSI6Im93bmVyIiwic2lnbmVyIjp0cnVlLCJyZWxhdGlvbnMiOlsiYWxsb3dhbmNlIl19LHsibmFtZSI6ImFsbG93YW5jZSIsIndyaXRhYmxlIjp0cnVlLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbOTcsMTAzLDEwMSwxMTAsMTE2XX0seyJraW5kIjoiYWNjb3VudCIsInBhdGgiOiJvd25lciJ9LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoiYWxsb3dhbmNlLmFnZW50IiwiYWNjb3VudCI6IkFnZW50QWxsb3dhbmNlIn1dfX0seyJuYW1lIjoib3duZXJfdXNkIiwid3JpdGFibGUiOnRydWV9LHsibmFtZSI6ImV4ZWMiLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTAxLDEyMCwxMDEsOTldfV19fSx7Im5hbWUiOiJleGVjX3VzZCIsIndyaXRhYmxlIjp0cnVlLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbMTAxLDEyMCwxMDEsOTksOTUsMTE3LDExNSwxMDBdfV19fSx7Im5hbWUiOiJ0b2tlbl9wcm9ncmFtIiwiYWRkcmVzcyI6IlRva2Vua2VnUWZlWnlpTndBSmJOYkdLUEZYQ1d1QnZmOVNzNjIzVlE1REEifV0sImFyZ3MiOlt7Im5hbWUiOiJjYXBfcGVyX3RyYWRlIiwidHlwZSI6InU2NCJ9LHsibmFtZSI6InRyYWRlc19wZXJfZGF5IiwidHlwZSI6InU4In0seyJuYW1lIjoiZW5kX3RzIiwidHlwZSI6Imk2NCJ9LHsibmFtZSI6ImFkZF9idWRnZXQiLCJ0eXBlIjoidTY0In1dfV0sImFjY291bnRzIjpbeyJuYW1lIjoiQWdlbnRBbGxvd2FuY2UiLCJkaXNjcmltaW5hdG9yIjpbNTMsNTIsMjUyLDIxLDI0NiwyMCwxMjksMTIyXX0seyJuYW1lIjoiQXBwcm92YWwiLCJkaXNjcmltaW5hdG9yIjpbMjMzLDksMTUzLDQ5LDExLDIyMiw1OSwxMzBdfSx7Im5hbWUiOiJDb25maWciLCJkaXNjcmltaW5hdG9yIjpbMTU1LDEyLDE3MCwyMjQsMzAsMjUwLDIwNCwxMzBdfSx7Im5hbWUiOiJFeGVjIiwiZGlzY3JpbWluYXRvciI6Wzg4LDk4LDIyMiwyNTAsMTQ1LDM2LDE4OSwyN119LHsibmFtZSI6IkZhdWNldFVzZXIiLCJkaXNjcmltaW5hdG9yIjpbMTI5LDI2LDI0NiwyNSw0OSwyMjgsNDUsMjQ2XX0seyJuYW1lIjoiR3B1SW5kZXgiLCJkaXNjcmltaW5hdG9yIjpbNDcsMTA4LDIxNiw0NCwxNzMsODQsMTk4LDUxXX0seyJuYW1lIjoiSW50ZW50IiwiZGlzY3JpbWluYXRvciI6WzI0NywxNjIsMzUsMTY1LDI1NCwxMTEsMTI5LDEwOV19LHsibmFtZSI6IlBvc2l0aW9uIiwiZGlzY3JpbWluYXRvciI6WzE3MCwxODgsMTQzLDIyOCwxMjIsNjQsMjQ3LDIwOF19LHsibmFtZSI6IlNlcmllcyIsImRpc2NyaW1pbmF0b3IiOlsyNDAsOTcsOCwxODMsMTM5LDc3LDI1MCwxNjJdfV0sImV2ZW50cyI6W3sibmFtZSI6IkFnZW50VHJhZGUiLCJkaXNjcmltaW5hdG9yIjpbMTU3LDI0NiwyNDgsNjMsMzEsMTE3LDQxLDE4OF19LHsibmFtZSI6IkFsbG93YW5jZUNyZWF0ZWQiLCJkaXNjcmltaW5hdG9yIjpbOTQsMzksMjIxLDk5LDE5OSwyMCwxODEsMTAxXX0seyJuYW1lIjoiQWxsb3dhbmNlUmV2b2tlZCIsImRpc2NyaW1pbmF0b3IiOls3NCwxNDIsMTYwLDE4MiwxNDIsMTcsMjMyLDE5OV19LHsibmFtZSI6IkFsbG93YW5jZVVwZGF0ZWQiLCJkaXNjcmltaW5hdG9yIjpbMTUzLDc5LDExMiw3NiwyNCw4NiwxODgsMTIwXX0seyJuYW1lIjoiQXBwcm92YWxDbG9zZWQiLCJkaXNjcmltaW5hdG9yIjpbMTAwLDI0NCw3OCwxNjcsNzYsNDcsMTUzLDE4XX0seyJuYW1lIjoiQXBwcm92YWxFeGVjdXRlZCIsImRpc2NyaW1pbmF0b3IiOls5OSw0MCw5MiwxOTksMTQzLDEzNSwyNDQsMTMwXX0seyJuYW1lIjoiQXBwcm92YWxSZXF1ZXN0ZWQiLCJkaXNjcmltaW5hdG9yIjpbMTE0LDM5LDgxLDI0NSwxNjYsNTAsMjM2LDI1NF19LHsibmFtZSI6IkNsYWltZWQiLCJkaXNjcmltaW5hdG9yIjpbMjE3LDE5MiwxMjMsNzIsMTA4LDE1MCwyNDgsMzNdfSx7Im5hbWUiOiJDcmVSZXBvcnRSZWNlaXZlZCIsImRpc2NyaW1pbmF0b3IiOls0NywxODksMTQzLDU0LDkwLDk3LDE1LDE5OF19LHsibmFtZSI6IkZhdWNldERyaXBwZWQiLCJkaXNjcmltaW5hdG9yIjpbMTQ5LDU0LDkzLDk5LDE5NiwzOSwxLDEwOV19LHsibmFtZSI6IkZhdWNldFBhcmFtc1NldCIsImRpc2NyaW1pbmF0b3IiOlsyNywzMiwyOCw0OCwxOTUsMjMwLDE0MSwxOTZdfSx7Im5hbWUiOiJGaXhBcHBsaWVkIiwiZGlzY3JpbWluYXRvciI6WzEwNyw0MSwxNzEsMjUsMjQ2LDUxLDkyLDE4Nl19LHsibmFtZSI6IkZpeENhcnJpZWQiLCJkaXNjcmltaW5hdG9yIjpbMjcsMjQ5LDE1OCw5NCwxMjAsMTU5LDUsMTMwXX0seyJuYW1lIjoiRml4UG9zdGVkIiwiZGlzY3JpbWluYXRvciI6Wzg4LDM3LDk3LDI2LDE5MSwxNjksNjMsMjMxXX0seyJuYW1lIjoiSW50ZW50Q2FuY2VsbGVkIiwiZGlzY3JpbWluYXRvciI6WzM5LDE3NCw3NCwxNjUsMzksMTAxLDExOSwyOV19LHsibmFtZSI6IkludGVudENyZWF0ZWQiLCJkaXNjcmltaW5hdG9yIjpbMTg0LDQ2LDE1NiwyMDUsMTY5LDI1NCwxMSwxMDhdfSx7Im5hbWUiOiJJbnRlbnRFeGVjdXRlZCIsImRpc2NyaW1pbmF0b3IiOlsxNzksNDcsMjM4LDcyLDUyLDgzLDE4OCwyMjddfSx7Im5hbWUiOiJJbnRlbnRFeHBpcmVkIiwiZGlzY3JpbWluYXRvciI6WzE1Myw1NCwxNjksMTkyLDE1LDE4OCwxMzYsMTM5XX0seyJuYW1lIjoiTWFya2V0c1NldCIsImRpc2NyaW1pbmF0b3IiOlsxODAsMzgsMjAwLDI0Myw0MCwxOTYsMjEsNl19LHsibmFtZSI6IlBhaXJNaW50ZWQiLCJkaXNjcmltaW5hdG9yIjpbMjQsNjYsMjAyLDI0OSwxNTYsMTk2LDMzLDUxXX0seyJuYW1lIjoiUGFpclJlZGVlbWVkIiwiZGlzY3JpbWluYXRvciI6WzY0LDE3NCw0OCwyMjQsMTMsMTkyLDEzOSwyMDRdfSx7Im5hbWUiOiJQb3NpdGlvbkNsb3NlZCIsImRpc2NyaW1pbmF0b3IiOlsxNTcsMTYzLDIyNywyMjgsMTMsOTcsMTM4LDEyMV19LHsibmFtZSI6IlBvc2l0aW9uT3BlbmVkIiwiZGlzY3JpbWluYXRvciI6WzIzNywxNzUsMjQzLDIzMCwxNDcsMTE3LDEwMSwxMjFdfSx7Im5hbWUiOiJTZXJpZXNMaXN0ZWQiLCJkaXNjcmltaW5hdG9yIjpbMjM0LDEyMiwyOSwyNTMsMjI1LDE3MSw3MSw5M119LHsibmFtZSI6IlNldHRsZWRUb2tlbnMiLCJkaXNjcmltaW5hdG9yIjpbMTkxLDE0NywxNzQsMTQ4LDIyMSwzMCwxNTAsMjQ4XX0seyJuYW1lIjoiVW5zdHJlYW1lZCIsImRpc2NyaW1pbmF0b3IiOls3NywxOTQsNDYsMTc5LDIzMiwyMTgsMTA4LDEwXX1dLCJlcnJvcnMiOlt7ImNvZGUiOjYwMDAsIm5hbWUiOiJOb3RBZG1pbiIsIm1zZyI6Ik9ubHkgdGhlIGFkbWluIGNhbiBkbyB0aGlzIn0seyJjb2RlIjo2MDAxLCJuYW1lIjoiTm90UG9zdGVyIiwibXNnIjoiU2lnbmVyIGlzIG5vdCBhIHBvc3RlciBvZiB0aGlzIGluZGV4In0seyJjb2RlIjo2MDAyLCJuYW1lIjoiTm90Rm9yd2FyZGVyIiwibXNnIjoiU2lnbmVyIGlzIG5vdCB0aGUgY29uZmlndXJlZCBDUkUgZm9yd2FyZGVyIn0seyJjb2RlIjo2MDAzLCJuYW1lIjoiQmFkV29ya2Zsb3ciLCJtc2ciOiJSZXBvcnQgbWV0YWRhdGEgZG9lcyBub3QgbWF0Y2ggdGhlIGNvbmZpZ3VyZWQgd29ya2Zsb3cifSx7ImNvZGUiOjYwMDQsIm5hbWUiOiJCYWRSZXBvcnQiLCJtc2ciOiJSZXBvcnQgY291bGQgbm90IGJlIGRlY29kZWQgb3IgZG9lcyBub3QgbWF0Y2ggdGhpcyBpbmRleCJ9LHsiY29kZSI6NjAwNSwibmFtZSI6IkRheU5vdE5leHQiLCJtc2ciOiJEYXkgaXMgbm90IHRoZSBuZXh0IGRheSBvZiB0aGlzIGluZGV4In0seyJjb2RlIjo2MDA2LCJuYW1lIjoiRGF5Tm90RW5kZWQiLCJtc2ciOiJEYXkgaGFzIG5vdCBlbmRlZCB5ZXQifSx7ImNvZGUiOjYwMDcsIm5hbWUiOiJCYWRWYWx1ZUNvdW50IiwibXNnIjoiV3JvbmcgbnVtYmVyIG9mIHZhbHVlcyAoMSB0byAxNikifSx7ImNvZGUiOjYwMDgsIm5hbWUiOiJWYWx1ZU9mZlRpY2siLCJtc2ciOiJWYWx1ZSBpcyBub3Qgb24gdGhlICQwLjAxIHRpY2sifSx7ImNvZGUiOjYwMDksIm5hbWUiOiJWYWx1ZU91dE9mUmFuZ2UiLCJtc2ciOiJWYWx1ZSBpcyBvdXRzaWRlIHRoZSBhbGxvd2VkIHJhbmdlIn0seyJjb2RlIjo2MDEwLCJuYW1lIjoiR3JhY2VOb3RPdmVyIiwibXNnIjoiR3JhY2UgcGVyaW9kIGlzIG5vdCBvdmVyIHlldCJ9LHsiY29kZSI6NjAxMSwibmFtZSI6Ik5vdExpc3RhYmxlIiwibXNnIjoiVGhpcyBtb250aCBjYW5ub3QgYmUgbGlzdGVkIG5vdyJ9LHsiY29kZSI6NjAxMiwibmFtZSI6IkFuY2hvcnNNaXNzaW5nIiwibXNnIjoiQW5jaG9yIGRheXMgZm9yIHRoZSBiYW5kIGFyZSBtaXNzaW5nIn0seyJjb2RlIjo2MDEzLCJuYW1lIjoiSW5kZXhTdGFydHNBZnRlck1vbnRoIiwibXNnIjoiSW5kZXggc3RhcnRzIGFmdGVyIHRoaXMgbW9udGgifSx7ImNvZGUiOjYwMTQsIm5hbWUiOiJCYWRCYW5kIiwibXNnIjoiQmFuZCBpcyBpbnZhbGlkIChuZWVkIEdSSUQgPD0gZmxvb3IgPCBjYXApIn0seyJjb2RlIjo2MDE1LCJuYW1lIjoiQmFkTWludCIsIm1zZyI6Ik1pbnQgZG9lcyBub3QgbWF0Y2ggb3IgaGFzIHRoZSB3cm9uZyBzZXR0aW5ncyJ9LHsiY29kZSI6NjAxNiwibmFtZSI6IkJhZE1hcmtldCIsIm1zZyI6IlBob2VuaXggbWFya2V0IGRvZXMgbm90IG1hdGNoIHRoaXMgc2VyaWVzIn0seyJjb2RlIjo2MDE3LCJuYW1lIjoiTm90TG90IiwibXNnIjoiQW1vdW50IGlzIG5vdCBhIG11bHRpcGxlIG9mIExPVCJ9LHsiY29kZSI6NjAxOCwibmFtZSI6Ik5vdFRyYWRlTG90IiwibXNnIjoiQW1vdW50IGlzIG5vdCBhIG11bHRpcGxlIG9mIFRSQURFX0xPVCJ9LHsiY29kZSI6NjAxOSwibmFtZSI6Ilplcm9BbW91bnQiLCJtc2ciOiJBbW91bnQgbXVzdCBiZSBncmVhdGVyIHRoYW4gemVybyJ9LHsiY29kZSI6NjAyMCwibmFtZSI6IkFtb3VudFRvb0xhcmdlIiwibXNnIjoiQW1vdW50IGlzIHRvbyBsYXJnZSJ9LHsiY29kZSI6NjAyMSwibmFtZSI6Ik1vbnRoRmluYWwiLCJtc2ciOiJNb250aCBpcyBmaW5hbCJ9LHsiY29kZSI6NjAyMiwibmFtZSI6Ik1vbnRoTm90RmluYWwiLCJtc2ciOiJNb250aCBpcyBub3QgZmluYWwgeWV0In0seyJjb2RlIjo2MDIzLCJuYW1lIjoiTm90T3duZXIiLCJtc2ciOiJTaWduZXIgaXMgbm90IHRoZSBvd25lciJ9LHsiY29kZSI6NjAyNCwibmFtZSI6IlBvc2l0aW9uQ2xvc2VkIiwibXNnIjoiUG9zaXRpb24gaXMgY2xvc2VkIn0seyJjb2RlIjo2MDI1LCJuYW1lIjoiUG9zaXRpb25PcGVuIiwibXNnIjoiUG9zaXRpb24gaXMgc3RpbGwgb3BlbiJ9LHsiY29kZSI6NjAyNiwibmFtZSI6Ikluc3VmZmljaWVudEZ1bmRzIiwibXNnIjoiSW5zdWZmaWNpZW50IGZ1bmRzIn0seyJjb2RlIjo2MDI3LCJuYW1lIjoiSW50ZW50RXhwaXJlZCIsIm1zZyI6IkludGVudCBoYXMgZXhwaXJlZCJ9LHsiY29kZSI6NjAyOCwibmFtZSI6IkludGVudE5vdEV4cGlyZWQiLCJtc2ciOiJJbnRlbnQgaGFzIG5vdCBleHBpcmVkIHlldCJ9LHsiY29kZSI6NjAyOSwibmFtZSI6IkludGVudE5vdFRyaWdnZXJlZCIsIm1zZyI6IkludGVudCB0cmlnZ2VyIGNvbmRpdGlvbiBpcyBub3QgbWV0In0seyJjb2RlIjo2MDMwLCJuYW1lIjoiRml4VG9vT2xkIiwibXNnIjoiTmV3ZXN0IGZpeCBpcyBvbGRlciB0aGFuIHRoZSBpbnRlbnQifSx7ImNvZGUiOjYwMzEsIm5hbWUiOiJGaWxsSW5jb21wbGV0ZSIsIm1zZyI6Ik9yZGVyIHdhcyBub3QgY29tcGxldGVseSBmaWxsZWQifSx7ImNvZGUiOjYwMzIsIm5hbWUiOiJQcmljZUFib3ZlTWF4IiwibXNnIjoiUHJpY2UgaXMgYWJvdmUgdGhlIG1heGltdW0ifSx7ImNvZGUiOjYwMzMsIm5hbWUiOiJBbGxvd2FuY2VSZXZva2VkIiwibXNnIjoiQWxsb3dhbmNlIGlzIHJldm9rZWQifSx7ImNvZGUiOjYwMzQsIm5hbWUiOiJBbGxvd2FuY2VFeHBpcmVkIiwibXNnIjoiQWxsb3dhbmNlIGhhcyBleHBpcmVkIn0seyJjb2RlIjo2MDM1LCJuYW1lIjoiQ2FwRXhjZWVkZWQiLCJtc2ciOiJUcmFkZSBleGNlZWRzIHRoZSBjYXAgcGVyIHRyYWRlIn0seyJjb2RlIjo2MDM2LCJuYW1lIjoiVHJhZGVzUGVyRGF5RXhjZWVkZWQiLCJtc2ciOiJUb28gbWFueSB0cmFkZXMgdG9kYXkifSx7ImNvZGUiOjYwMzcsIm5hbWUiOiJFc2Nyb3dTaG9ydCIsIm1zZyI6IkVzY3JvdyBpcyB0b28gc21hbGwifSx7ImNvZGUiOjYwMzgsIm5hbWUiOiJBcHByb3ZhbEV4cGlyZWQiLCJtc2ciOiJBcHByb3ZhbCBoYXMgZXhwaXJlZCJ9LHsiY29kZSI6NjAzOSwibmFtZSI6IkZhdWNldENvb2xkb3duIiwibXNnIjoiRmF1Y2V0IGNvb2xkb3duIGlzIGFjdGl2ZSJ9LHsiY29kZSI6NjA0MCwibmFtZSI6IkZhdWNldENhcFJlYWNoZWQiLCJtc2ciOiJGYXVjZXQgY2FwIHJlYWNoZWQifSx7ImNvZGUiOjYwNDEsIm5hbWUiOiJNYXRoT3ZlcmZsb3ciLCJtc2ciOiJNYXRoIG92ZXJmbG93In0seyJjb2RlIjo2MDQyLCJuYW1lIjoiTm90RmF1Y2V0T3BlcmF0b3IiLCJtc2ciOiJTaWduZXIgaXMgbm90IGEgZmF1Y2V0IG9wZXJhdG9yIn0seyJjb2RlIjo2MDQzLCJuYW1lIjoiQmFkUGFyYW1zIiwibXNnIjoiSW52YWxpZCBwYXJhbWV0ZXIifSx7ImNvZGUiOjYwNDQsIm5hbWUiOiJCYWRBY2NvdW50IiwibXNnIjoiQWNjb3VudCBkb2VzIG5vdCBtYXRjaCB0aGUgZXhwZWN0ZWQgYWRkcmVzcyBvciBvd25lciJ9LHsiY29kZSI6NjA0NSwibmFtZSI6IkJhZFNpZGUiLCJtc2ciOiJTaWRlIG11c3QgYmUgMCAoTE9ORykgb3IgMSAoU0hPUlQpIn0seyJjb2RlIjo2MDQ2LCJuYW1lIjoiQXBwcm92YWxOb3RQZW5kaW5nIiwibXNnIjoiQXBwcm92YWwgaXMgbm90IHBlbmRpbmcifSx7ImNvZGUiOjYwNDcsIm5hbWUiOiJOb3RJbXBsZW1lbnRlZCIsIm1zZyI6Ik5vdCBpbXBsZW1lbnRlZCB5ZXQifSx7ImNvZGUiOjYwNDgsIm5hbWUiOiJCYWRIZWxkTWFzayIsIm1zZyI6ImhlbGRfbWFzayBoYXMgYml0cyBzZXQgYmV5b25kIHRoZSBudW1iZXIgb2YgdmFsdWVzIn0seyJjb2RlIjo2MDQ5LCJuYW1lIjoiV3JvbmdUcmFuc21pdHRlciIsIm1zZyI6IlRoZSBjb25maWd1cmVkIENSRSB0cmFuc21pdHRlciBkaWQgbm90IHNpZ24gdGhpcyB0cmFuc2FjdGlvbiJ9LHsiY29kZSI6NjA1MCwibmFtZSI6Ik5vdFVwZ3JhZGVBdXRob3JpdHkiLCJtc2ciOiJTaWduZXIgaXMgbm90IHRoZSBwcm9ncmFtJ3MgdXBncmFkZSBhdXRob3JpdHkifSx7ImNvZGUiOjYwNTEsIm5hbWUiOiJBcHByb3ZhbE5vdEV4cGlyZWQiLCJtc2ciOiJBcHByb3ZhbCBoYXMgbm90IGV4cGlyZWQgeWV0In0seyJjb2RlIjo2MDUyLCJuYW1lIjoiQmFkRGF0ZSIsIm1zZyI6IkRheSBvciBtb250aCBpcyBub3QgYSB2YWxpZCBjYWxlbmRhciBkYXRlIn1dLCJ0eXBlcyI6W3sibmFtZSI6IkFnZW50QWxsb3dhbmNlIiwiZG9jcyI6WyJCdWRnZXQgYW4gb3duZXIgZ2l2ZXMgdG8gYW4gQUkgYWdlbnQuIFNlZWRzOiBgW1wiYWdlbnRcIiwgb3duZXIsIGFnZW50XWAuIl0sInR5cGUiOnsia2luZCI6InN0cnVjdCIsImZpZWxkcyI6W3sibmFtZSI6Im93bmVyIiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6ImFnZW50IiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6InJlbnRfcGF5ZXIiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoiYnVkZ2V0IiwidHlwZSI6InU2NCJ9LHsibmFtZSI6InNwZW50IiwidHlwZSI6InU2NCJ9LHsibmFtZSI6ImVzY3JvdyIsImRvY3MiOlsiVW5zcGVudCBidWRnZXQsIGhlbGQgaW4gZXhlY191c2QuIl0sInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJjYXBfcGVyX3RyYWRlIiwidHlwZSI6InU2NCJ9LHsibmFtZSI6InRyYWRlc19wZXJfZGF5IiwidHlwZSI6InU4In0seyJuYW1lIjoidHJhZGVzX3RvZGF5IiwidHlwZSI6InU4In0seyJuYW1lIjoiZGF5X3N0YXJ0X3RzIiwiZG9jcyI6WyJTdGFydCBvZiB0aGUgY3VycmVudCBVVEMgZGF5IHdpbmRvdyBmb3IgdHJhZGVzX3RvZGF5LiJdLCJ0eXBlIjoiaTY0In0seyJuYW1lIjoiZW5kX3RzIiwidHlwZSI6Imk2NCJ9LHsibmFtZSI6ImNyZWF0ZWRfdHMiLCJ0eXBlIjoiaTY0In0seyJuYW1lIjoiYnVtcCIsInR5cGUiOiJ1OCJ9LHsibmFtZSI6InJlc2VydmVkIiwidHlwZSI6eyJhcnJheSI6WyJ1OCIsNjRdfX1dfX0seyJuYW1lIjoiQWdlbnRUcmFkZSIsInR5cGUiOnsia2luZCI6InN0cnVjdCIsImZpZWxkcyI6W3sibmFtZSI6ImFsbG93YW5jZSIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJvd25lciIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJhZ2VudCIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJzZXJpZXMiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoic2lkZSIsInR5cGUiOiJ1OCJ9LHsibmFtZSI6InEiLCJ0eXBlIjoidTY0In0seyJuYW1lIjoic3BlbnQiLCJ0eXBlIjoidTY0In0seyJuYW1lIjoiZGFpbHkiLCJ0eXBlIjoiYm9vbCJ9LHsibmFtZSI6InBvc2l0aW9uIiwiZG9jcyI6WyJQb3NpdGlvbiBvcGVuZWQgZm9yIGEgZGFpbHkgdHJhZGUsIFB1YmtleTo6ZGVmYXVsdCBvdGhlcndpc2UuIl0sInR5cGUiOiJwdWJrZXkifV19fSx7Im5hbWUiOiJBbGxvd2FuY2VDcmVhdGVkIiwidHlwZSI6eyJraW5kIjoic3RydWN0IiwiZmllbGRzIjpbeyJuYW1lIjoiYWxsb3dhbmNlIiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6Im93bmVyIiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6ImFnZW50IiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6ImJ1ZGdldCIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJjYXBfcGVyX3RyYWRlIiwidHlwZSI6InU2NCJ9LHsibmFtZSI6InRyYWRlc19wZXJfZGF5IiwidHlwZSI6InU4In0seyJuYW1lIjoiZW5kX3RzIiwidHlwZSI6Imk2NCJ9XX19LHsibmFtZSI6IkFsbG93YW5jZVJldm9rZWQiLCJ0eXBlIjp7ImtpbmQiOiJzdHJ1Y3QiLCJmaWVsZHMiOlt7Im5hbWUiOiJhbGxvd2FuY2UiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoib3duZXIiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoiYWdlbnQiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoicmVmdW5kIiwidHlwZSI6InU2NCJ9XX19LHsibmFtZSI6IkFsbG93YW5jZVVwZGF0ZWQiLCJ0eXBlIjp7ImtpbmQiOiJzdHJ1Y3QiLCJmaWVsZHMiOlt7Im5hbWUiOiJhbGxvd2FuY2UiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoib3duZXIiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoiYWdlbnQiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoiYWRkZWQiLCJ0eXBlIjoidTY0In0seyJuYW1lIjoiYnVkZ2V0IiwidHlwZSI6InU2NCJ9LHsibmFtZSI6ImVzY3JvdyIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJjYXBfcGVyX3RyYWRlIiwidHlwZSI6InU2NCJ9LHsibmFtZSI6InRyYWRlc19wZXJfZGF5IiwidHlwZSI6InU4In0seyJuYW1lIjoiZW5kX3RzIiwidHlwZSI6Imk2NCJ9XX19LHsibmFtZSI6IkFwcHJvdmFsIiwiZG9jcyI6WyJBYm92ZS1jYXAgdHJhZGUgdGhlIGFnZW50IGFza3MgdGhlIG93bmVyIHRvIGFwcHJvdmUuIFBlbmRpbmcgd2hpbGUgaXQgZXhpc3RzOiBhcHByb3ZlX3RyYWRlIiwiY2xvc2VzIGl0IG9uIGV4ZWN1dGlvbiwgY2xvc2VfYXBwcm92YWwgYWZ0ZXIgaXQgZXhwaXJlcy4gU2VlZHM6IGBbXCJhcHByb3ZhbFwiLCBhbGxvd2FuY2UsIG5vbmNlIHU2NCBsZV1gLiJdLCJ0eXBlIjp7ImtpbmQiOiJzdHJ1Y3QiLCJmaWVsZHMiOlt7Im5hbWUiOiJhbGxvd2FuY2UiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoic2VyaWVzIiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6InJlbnRfcGF5ZXIiLCJkb2NzIjpbIlBhaWQgdGhlIHJlbnQgKHRoZSBhZ2VudCdzIHJlbnQgcGF5ZXIpOyByZWZ1bmRlZCBvbiBjbG9zZS4iXSwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6Im5vbmNlIiwiZG9jcyI6WyJTZWVkcyB0aGlzIGFwcHJvdmFsOyBhbHNvIHRoZSBQb3NpdGlvbiBub25jZSB3aGVuIGBkYWlseWAuIl0sInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJzaWRlIiwidHlwZSI6InU4In0seyJuYW1lIjoicSIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJtYXhfcHJpY2UiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoiZGFpbHkiLCJ0eXBlIjoiYm9vbCJ9LHsibmFtZSI6ImV4cGlyZXNfdHMiLCJ0eXBlIjoiaTY0In0seyJuYW1lIjoiYnVtcCIsInR5cGUiOiJ1OCJ9LHsibmFtZSI6InJlc2VydmVkIiwidHlwZSI6eyJhcnJheSI6WyJ1OCIsNjRdfX1dfX0seyJuYW1lIjoiQXBwcm92YWxDbG9zZWQiLCJ0eXBlIjp7ImtpbmQiOiJzdHJ1Y3QiLCJmaWVsZHMiOlt7Im5hbWUiOiJhcHByb3ZhbCIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJhbGxvd2FuY2UiLCJ0eXBlIjoicHVia2V5In1dfX0seyJuYW1lIjoiQXBwcm92YWxFeGVjdXRlZCIsInR5cGUiOnsia2luZCI6InN0cnVjdCIsImZpZWxkcyI6W3sibmFtZSI6ImFwcHJvdmFsIiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6ImFsbG93YW5jZSIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJvd25lciIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJzZXJpZXMiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoic2lkZSIsInR5cGUiOiJ1OCJ9LHsibmFtZSI6InEiLCJ0eXBlIjoidTY0In0seyJuYW1lIjoic3BlbnQiLCJ0eXBlIjoidTY0In0seyJuYW1lIjoiZGFpbHkiLCJ0eXBlIjoiYm9vbCJ9LHsibmFtZSI6InBvc2l0aW9uIiwidHlwZSI6InB1YmtleSJ9XX19LHsibmFtZSI6IkFwcHJvdmFsUmVxdWVzdGVkIiwidHlwZSI6eyJraW5kIjoic3RydWN0IiwiZmllbGRzIjpbeyJuYW1lIjoiYXBwcm92YWwiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoiYWxsb3dhbmNlIiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6Im93bmVyIiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6ImFnZW50IiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6InNlcmllcyIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJzaWRlIiwidHlwZSI6InU4In0seyJuYW1lIjoicSIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJtYXhfcHJpY2UiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoiZGFpbHkiLCJ0eXBlIjoiYm9vbCJ9LHsibmFtZSI6ImV4cGlyZXNfdHMiLCJ0eXBlIjoiaTY0In1dfX0seyJuYW1lIjoiQ2xhaW1lZCIsInR5cGUiOnsia2luZCI6InN0cnVjdCIsImZpZWxkcyI6W3sibmFtZSI6InNlcmllcyIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJwb3NpdGlvbiIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJwYXllZSIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJhbW91bnQiLCJ0eXBlIjoidTY0In0seyJuYW1lIjoib3dlZF90b3RhbCIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJrIiwidHlwZSI6InU4In1dfX0seyJuYW1lIjoiQ29uZmlnIiwiZG9jcyI6WyJHbG9iYWwgc2V0dGluZ3MuIFNlZWRzOiBgW1wiY29uZmlnXCJdYC4iXSwidHlwZSI6eyJraW5kIjoic3RydWN0IiwiZmllbGRzIjpbeyJuYW1lIjoiYWRtaW4iLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoidXNkX21pbnQiLCJkb2NzIjpbInRVU0QgbWludCAoa2V5cGFpciBtaW50LCBtaW50IGF1dGhvcml0eSA9IHRoaXMgQ29uZmlnIFBEQSkuIl0sInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJmYXVjZXRfb3BlcmF0b3JzIiwidHlwZSI6eyJhcnJheSI6WyJwdWJrZXkiLDJdfX0seyJuYW1lIjoiY3JlX2ZvcndhcmRlciIsImRvY3MiOlsiQ2hhaW5saW5rIENSRSBmb3J3YXJkZXIgYXV0aG9yaXR5IGFsbG93ZWQgdG8gY2FsbCBvbl9yZXBvcnQ6IHRoZSBQREEiLCJgW1wiZm9yd2FyZGVyXCIsIGZvcndhcmRlcl9zdGF0ZSwgZW1iciBwcm9ncmFtIGlkXWAgb2YgdGhlIGZvcndhcmRlciBwcm9ncmFtLCBzbyBpdCBwaW5zIiwiZm9yd2FyZGVyIHByb2dyYW0sIGZvcndhcmRlciBzdGF0ZSBhbmQgcmVjZWl2ZXIgYXQgb25jZSAoZG9jcy9DUkUubWQgc2VjdGlvbiAyKS4iXSwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6ImNyZV90cmFuc21pdHRlciIsImRvY3MiOlsiV2hpbGUgdGhlIG1vY2sgZm9yd2FyZGVyIChubyBET04gc2lnbmF0dXJlcykgaXMgaW4gdXNlOiB0aGUga2V5IHRoYXQgbXVzdCBzaWduIGV2ZXJ5IiwidHJhbnNhY3Rpb24gY2FycnlpbmcgYW4gb25fcmVwb3J0LiBEZWZhdWx0ID0gbm8gcGluIChLZXlzdG9uZSBmb3J3YXJkZXIpLiJdLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoiY3JlX3dvcmtmbG93X293bmVyIiwidHlwZSI6eyJhcnJheSI6WyJ1OCIsMjBdfX0seyJuYW1lIjoiY3JlX3dvcmtmbG93X25hbWUiLCJ0eXBlIjp7ImFycmF5IjpbInU4IiwxMF19fSx7Im5hbWUiOiJkcmlwX2Ftb3VudCIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJkcmlwX2xhbXBvcnRzIiwidHlwZSI6InU2NCJ9LHsibmFtZSI6ImRyaXBfcGVyaW9kX3NlY3MiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoiZmF1Y2V0X2NhcF90b3RhbCIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJmYXVjZXRfZHJpcHBlZCIsImRvY3MiOlsidFVTRCBtaW50ZWQgc28gZmFyIGJ5IGZhdWNldCBhbmQgbWludF9mbG9hdCAoYm90aCBjb3VudCBhZ2FpbnN0IGZhdWNldF9jYXBfdG90YWwpLiJdLCJ0eXBlIjoidTY0In0seyJuYW1lIjoicGhvZW5peF9wcm9ncmFtIiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6ImJ1bXAiLCJ0eXBlIjoidTgifSx7Im5hbWUiOiJyZXNlcnZlZCIsInR5cGUiOnsiYXJyYXkiOlsidTgiLDY0XX19XX19LHsibmFtZSI6IkNyZVJlcG9ydFJlY2VpdmVkIiwiZG9jcyI6WyJPbmUgQ1JFIGRlbGl2ZXJ5IGFzIHJlY2VpdmVkIChlbWl0dGVkIGJ5IG9uX3JlcG9ydCByaWdodCBhZnRlciBGaXhQb3N0ZWQpLiBBbHNvIGtlZXBzIEZpeFJlcG9ydCBpbiIsInRoZSBJREwsIHdoaWNoIGBjcmUgZ2VuZXJhdGUtYmluZGluZ3Mgc29sYW5hYCBuZWVkcyB0byBlbWl0IGB3cml0ZVJlcG9ydEZyb21GaXhSZXBvcnRgLiJdLCJ0eXBlIjp7ImtpbmQiOiJzdHJ1Y3QiLCJmaWVsZHMiOlt7Im5hbWUiOiJncHUiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoiZm9yd2FyZGVyX3N0YXRlIiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6InJlcG9ydCIsInR5cGUiOnsiZGVmaW5lZCI6eyJuYW1lIjoiRml4UmVwb3J0In19fV19fSx7Im5hbWUiOiJFeGVjIiwiZG9jcyI6WyJQcm9ncmFtIHRyYWRpbmcgYXV0aG9yaXR5IGZvciBQaG9lbml4IENQSS4gU2VlZHM6IGBbXCJleGVjXCJdYC4iLCJPd25zIGBleGVjX3VzZGAgKGBbXCJleGVjX3VzZFwiXWApIGFuZCBwZXItbWludCBzY3JhdGNoIGFjY291bnRzIGBbXCJleGVjX3Rva1wiLCBtaW50XWAuIl0sInR5cGUiOnsia2luZCI6InN0cnVjdCIsImZpZWxkcyI6W3sibmFtZSI6ImJ1bXAiLCJ0eXBlIjoidTgifSx7Im5hbWUiOiJleGVjX3VzZF9idW1wIiwidHlwZSI6InU4In0seyJuYW1lIjoicmVzZXJ2ZWQiLCJ0eXBlIjp7ImFycmF5IjpbInU4Iiw2NF19fV19fSx7Im5hbWUiOiJGYXVjZXREcmlwcGVkIiwidHlwZSI6eyJraW5kIjoic3RydWN0IiwiZmllbGRzIjpbeyJuYW1lIjoicmVjaXBpZW50IiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6ImFtb3VudCIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJsYW1wb3J0cyIsInR5cGUiOiJ1NjQifV19fSx7Im5hbWUiOiJGYXVjZXRQYXJhbXNTZXQiLCJ0eXBlIjp7ImtpbmQiOiJzdHJ1Y3QiLCJmaWVsZHMiOlt7Im5hbWUiOiJkcmlwX2Ftb3VudCIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJkcmlwX2xhbXBvcnRzIiwidHlwZSI6InU2NCJ9LHsibmFtZSI6ImRyaXBfcGVyaW9kX3NlY3MiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoiZmF1Y2V0X2NhcF90b3RhbCIsInR5cGUiOiJ1NjQifV19fSx7Im5hbWUiOiJGYXVjZXRVc2VyIiwiZG9jcyI6WyJQZXItcmVjaXBpZW50IGZhdWNldCBjb29sZG93bi4gU2VlZHM6IGBbXCJkcmlwXCIsIHJlY2lwaWVudF1gLiJdLCJ0eXBlIjp7ImtpbmQiOiJzdHJ1Y3QiLCJmaWVsZHMiOlt7Im5hbWUiOiJuZXh0X2RyaXBfdHMiLCJ0eXBlIjoiaTY0In0seyJuYW1lIjoidG90YWwiLCJ0eXBlIjoidTY0In0seyJuYW1lIjoiYnVtcCIsInR5cGUiOiJ1OCJ9LHsibmFtZSI6InJlc2VydmVkIiwidHlwZSI6eyJhcnJheSI6WyJ1OCIsNjRdfX1dfX0seyJuYW1lIjoiRml4IiwiZG9jcyI6WyJPbmUgZGF5IGluIHRoZSByaW5nIG9mIGEgR3B1SW5kZXguIFplcm8tY29weSAocmVwciBDLCA1NiBieXRlcywgbm8gaW1wbGljaXQgcGFkZGluZykuIl0sInNlcmlhbGl6YXRpb24iOiJieXRlbXVjayIsInJlcHIiOnsia2luZCI6ImMifSwidHlwZSI6eyJraW5kIjoic3RydWN0IiwiZmllbGRzIjpbeyJuYW1lIjoicG9zdGVkX3RzIiwidHlwZSI6Imk2NCJ9LHsibmFtZSI6ImRheSIsInR5cGUiOiJ1MzIifSx7Im5hbWUiOiJ2YWx1ZSIsInR5cGUiOiJ1MzIifSx7Im5hbWUiOiJldmlkZW5jZV9oYXNoIiwidHlwZSI6eyJhcnJheSI6WyJ1OCIsMzJdfX0seyJuYW1lIjoic3RhdHVzIiwiZG9jcyI6WyJGSVhfRlVMTD0wLCBGSVhfREVHUkFERUQ9MSwgRklYX0RFTU89MiwgRklYX0NBUlJJRUQ9MyJdLCJ0eXBlIjoidTgifSx7Im5hbWUiOiJmbGFncyIsImRvY3MiOlsiYml0czogRkxBR19MQVRFPTEsIEZMQUdfQ1JFPTIiXSwidHlwZSI6InU4In0seyJuYW1lIjoibiIsImRvY3MiOlsiTnVtYmVyIG9mIHZhbHVlcyBwb3N0ZWQgKDAgZm9yIENBUlJJRUQpLiJdLCJ0eXBlIjoidTgifSx7Im5hbWUiOiJmcmVzaCIsImRvY3MiOlsiVmFsdWVzIHRoYXQgd2VyZSBmcmVzaGx5IHJlYWQgKG4gbWludXMgdGhlIEhFTEQgb25lcyk7IHN0YXR1cyBjb21lcyBmcm9tIHRoaXMgY291bnQuIl0sInR5cGUiOiJ1OCJ9LHsibmFtZSI6InBhZCIsInR5cGUiOnsiYXJyYXkiOlsidTgiLDRdfX1dfX0seyJuYW1lIjoiRml4QXBwbGllZCIsInR5cGUiOnsia2luZCI6InN0cnVjdCIsImZpZWxkcyI6W3sibmFtZSI6InNlcmllcyIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJrIiwidHlwZSI6InU4In0seyJuYW1lIjoiZGF5IiwidHlwZSI6InUzMiJ9LHsibmFtZSI6IngiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoiYyIsInR5cGUiOiJ1MzIifSx7Im5hbWUiOiJmb3JjZWQiLCJ0eXBlIjoiYm9vbCJ9XX19LHsibmFtZSI6IkZpeENhcnJpZWQiLCJ0eXBlIjp7ImtpbmQiOiJzdHJ1Y3QiLCJmaWVsZHMiOlt7Im5hbWUiOiJncHUiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoiZGF5IiwidHlwZSI6InUzMiJ9LHsibmFtZSI6InZhbHVlIiwidHlwZSI6InUzMiJ9XX19LHsibmFtZSI6IkZpeFBvc3RlZCIsInR5cGUiOnsia2luZCI6InN0cnVjdCIsImZpZWxkcyI6W3sibmFtZSI6ImdwdSIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJkYXkiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoidmFsdWUiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoic3RhdHVzIiwidHlwZSI6InU4In0seyJuYW1lIjoiZmxhZ3MiLCJ0eXBlIjoidTgifSx7Im5hbWUiOiJuIiwiZG9jcyI6WyJWYWx1ZXMgcG9zdGVkLiJdLCJ0eXBlIjoidTgifSx7Im5hbWUiOiJmcmVzaCIsImRvY3MiOlsiVmFsdWVzIHJlYWQgZnJlc2ggKG4gbWludXMgSEVMRCk7IHN0YXR1cyBjb21lcyBmcm9tIHRoaXMgY291bnQuIl0sInR5cGUiOiJ1OCJ9LHsibmFtZSI6ImhlbGRfbWFzayIsImRvY3MiOlsiQml0IGkgc2V0ID0gdmFsdWVzW2ldIHdhcyBIRUxELiJdLCJ0eXBlIjoidTE2In0seyJuYW1lIjoiZXZpZGVuY2VfaGFzaCIsInR5cGUiOnsiYXJyYXkiOlsidTgiLDMyXX19XX19LHsibmFtZSI6IkZpeFJlcG9ydCIsImRvY3MiOlsiQ1JFIHJlcG9ydCBib2R5IChkb2NzL0NSRS5tZCBzZWN0aW9uIDQpLCBCb3JzaCwgbGl0dGxlIGVuZGlhbiwgZGVjb2RlZCBzdHJpY3RseSAodHJhaWxpbmciLCJieXRlcyBmYWlsKS4gTWF4IHNpemUgd2l0aCAxNiB2YWx1ZXM6IDggKyA0ICsgNCArIDY0ICsgMiArIDMyID0gMTE0IGJ5dGVzIChDUkUgcGF5bG9hZCBjYXAgMTIwKS4iXSwidHlwZSI6eyJraW5kIjoic3RydWN0IiwiZmllbGRzIjpbeyJuYW1lIjoiZ3B1X2lkIiwidHlwZSI6eyJhcnJheSI6WyJ1OCIsOF19fSx7Im5hbWUiOiJkYXkiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoidmFsdWVzIiwidHlwZSI6eyJ2ZWMiOiJ1MzIifX0seyJuYW1lIjoiaGVsZF9tYXNrIiwiZG9jcyI6WyJCaXQgaSBzZXQgPSB2YWx1ZXNbaV0gd2FzIEhFTEQgKHNhbWUgYXMgcG9zdF9maXgpLiJdLCJ0eXBlIjoidTE2In0seyJuYW1lIjoiZXZpZGVuY2VfaGFzaCIsInR5cGUiOnsiYXJyYXkiOlsidTgiLDMyXX19XX19LHsibmFtZSI6IkdwdUluZGV4IiwiZG9jcyI6WyJEYWlseSBwcmljZSBpbmRleCBmb3Igb25lIEdQVS4gU2VlZHM6IGBbXCJncHVcIiwgZ3B1X2lkXWAuIiwiIiwiWmVyby1jb3B5IChBY2NvdW50TG9hZGVyKTogdGhlIDk2LWRheSByaW5nIGlzIHRvbyBsYXJnZSB0byBCb3JzaC1kZXNlcmlhbGl6ZSBvbiB0aGUgU0JGIiwic3RhY2suIEZpZWxkcyBhcmUgb3JkZXJlZCBmb3IgcmVwcihDKSBhbGlnbm1lbnQgd2l0aCBubyBpbXBsaWNpdCBwYWRkaW5nOyBib29sZWFucyBhcmUgdTgiLCIoMCBvciAxKS4gT24tY2hhaW4gc2l6ZSA9IDggKyBHUFVfSU5ERVhfU1BBQ0UgPSA1NjA4IGJ5dGVzICh1bmRlciB0aGUgMTAgS0IgQ1BJLWluaXQgbGltaXQpLiJdLCJzZXJpYWxpemF0aW9uIjoiYnl0ZW11Y2siLCJyZXByIjp7ImtpbmQiOiJjIn0sInR5cGUiOnsia2luZCI6InN0cnVjdCIsImZpZWxkcyI6W3sibmFtZSI6ImVwb2NoX3RzIiwidHlwZSI6Imk2NCJ9LHsibmFtZSI6InBvc3RlcnMiLCJkb2NzIjpbIlswXSA9IHN0YW5kYnkga2VlcGVyLCBbMV0gPSBzZWNvbmQgc3RhbmRieS4gQ1JFIHdyaXRlcyBhcnJpdmUgdmlhIG9uX3JlcG9ydC4iXSwidHlwZSI6eyJhcnJheSI6WyJwdWJrZXkiLDJdfX0seyJuYW1lIjoibWV0aG9kX2hhc2giLCJ0eXBlIjp7ImFycmF5IjpbInU4IiwzMl19fSx7Im5hbWUiOiJncHVfaWQiLCJ0eXBlIjp7ImFycmF5IjpbInU4Iiw4XX19LHsibmFtZSI6ImxhYmVsIiwidHlwZSI6eyJhcnJheSI6WyJ1OCIsMTZdfX0seyJuYW1lIjoiZGF5X3NlY3MiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoiZXBvY2hfZGF5IiwidHlwZSI6InUzMiJ9LHsibmFtZSI6ImdyYWNlX3NlY3MiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoiZmlyc3RfZGF5IiwidHlwZSI6InUzMiJ9LHsibmFtZSI6ImZpcnN0X3ZhbHVlIiwidHlwZSI6InUzMiJ9LHsibmFtZSI6Im5leHRfZGF5IiwidHlwZSI6InUzMiJ9LHsibmFtZSI6Imxhc3RfdmFsdWUiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoiZGVtbyIsImRvY3MiOlsiYm9vbCBhcyB1OCJdLCJ0eXBlIjoidTgifSx7Im5hbWUiOiJoYXNfZmlyc3QiLCJkb2NzIjpbImJvb2wgYXMgdTgiXSwidHlwZSI6InU4In0seyJuYW1lIjoiYnVtcCIsInR5cGUiOiJ1OCJ9LHsibmFtZSI6InBhZCIsInR5cGUiOnsiYXJyYXkiOlsidTgiLDFdfX0seyJuYW1lIjoicmluZyIsInR5cGUiOnsiYXJyYXkiOlt7ImRlZmluZWQiOnsibmFtZSI6IkZpeCJ9fSw5Nl19fSx7Im5hbWUiOiJyZXNlcnZlZCIsInR5cGUiOnsiYXJyYXkiOlsidTgiLDY0XX19XX19LHsibmFtZSI6IkluaXRpYWxpemVQYXJhbXMiLCJ0eXBlIjp7ImtpbmQiOiJzdHJ1Y3QiLCJmaWVsZHMiOlt7Im5hbWUiOiJkcmlwX2Ftb3VudCIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJkcmlwX2xhbXBvcnRzIiwidHlwZSI6InU2NCJ9LHsibmFtZSI6ImRyaXBfcGVyaW9kX3NlY3MiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoiZmF1Y2V0X2NhcF90b3RhbCIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJwaG9lbml4X3Byb2dyYW0iLCJkb2NzIjpbIlBob2VuaXggTGVnYWN5IHByb2dyYW0gaWQgKFBIT0VOSVhfUFJPR1JBTV9JRCBvbiBkZXZuZXQpLiJdLCJ0eXBlIjoicHVia2V5In1dfX0seyJuYW1lIjoiSW50ZW50IiwiZG9jcyI6WyJcIklmLi4uXCIgdHJpZ2dlciBvcmRlciB3aXRoIGVzY3JvdyBpbiBleGVjX3VzZC4gU2VlZHM6IGBbXCJpbnRlbnRcIiwgb3duZXIsIG5vbmNlIHU2NCBsZV1gLiJdLCJ0eXBlIjp7ImtpbmQiOiJzdHJ1Y3QiLCJmaWVsZHMiOlt7Im5hbWUiOiJvd25lciIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJzZXJpZXMiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoicmVudF9wYXllciIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJub25jZSIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJwb3NpdGlvbl9ub25jZSIsImRvY3MiOlsiTm9uY2Ugb2YgdGhlIFBvc2l0aW9uIG9wZW5lZCBvbiBleGVjdXRpb24gd2hlbiBgZGFpbHlgLiJdLCJ0eXBlIjoidTY0In0seyJuYW1lIjoic2lkZSIsInR5cGUiOiJ1OCJ9LHsibmFtZSI6InEiLCJ0eXBlIjoidTY0In0seyJuYW1lIjoidHJpZ2dlcl9raW5kIiwiZG9jcyI6WyJUUklHR0VSX0FCT1ZFPTAsIFRSSUdHRVJfQkVMT1c9MSJdLCJ0eXBlIjoidTgifSx7Im5hbWUiOiJ0cmlnZ2VyX3ZhbHVlIiwidHlwZSI6InUzMiJ9LHsibmFtZSI6Im1heF9wcmljZSIsInR5cGUiOiJ1MzIifSx7Im5hbWUiOiJkYWlseSIsInR5cGUiOiJib29sIn0seyJuYW1lIjoiZXhwaXJ5IiwidHlwZSI6Imk2NCJ9LHsibmFtZSI6ImNyZWF0ZWRfZGF5IiwidHlwZSI6InUzMiJ9LHsibmFtZSI6ImVzY3JvdyIsImRvY3MiOlsidFVTRCBoZWxkIGZvciB0aGlzIGludGVudCBpbiBleGVjX3VzZC4iXSwidHlwZSI6InU2NCJ9LHsibmFtZSI6ImJ1bXAiLCJ0eXBlIjoidTgifSx7Im5hbWUiOiJyZXNlcnZlZCIsInR5cGUiOnsiYXJyYXkiOlsidTgiLDY0XX19XX19LHsibmFtZSI6IkludGVudENhbmNlbGxlZCIsInR5cGUiOnsia2luZCI6InN0cnVjdCIsImZpZWxkcyI6W3sibmFtZSI6ImludGVudCIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJvd25lciIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJzZXJpZXMiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoicmVmdW5kIiwidHlwZSI6InU2NCJ9XX19LHsibmFtZSI6IkludGVudENyZWF0ZWQiLCJ0eXBlIjp7ImtpbmQiOiJzdHJ1Y3QiLCJmaWVsZHMiOlt7Im5hbWUiOiJpbnRlbnQiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoib3duZXIiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoic2VyaWVzIiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6InNpZGUiLCJ0eXBlIjoidTgifSx7Im5hbWUiOiJxIiwidHlwZSI6InU2NCJ9LHsibmFtZSI6InRyaWdnZXJfa2luZCIsInR5cGUiOiJ1OCJ9LHsibmFtZSI6InRyaWdnZXJfdmFsdWUiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoibWF4X3ByaWNlIiwidHlwZSI6InUzMiJ9LHsibmFtZSI6ImRhaWx5IiwidHlwZSI6ImJvb2wifSx7Im5hbWUiOiJleHBpcnkiLCJ0eXBlIjoiaTY0In0seyJuYW1lIjoiY3JlYXRlZF9kYXkiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoiZXNjcm93IiwidHlwZSI6InU2NCJ9XX19LHsibmFtZSI6IkludGVudEV4ZWN1dGVkIiwidHlwZSI6eyJraW5kIjoic3RydWN0IiwiZmllbGRzIjpbeyJuYW1lIjoiaW50ZW50IiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6Im93bmVyIiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6InNlcmllcyIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJleGVjdXRvciIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJzaWRlIiwidHlwZSI6InU4In0seyJuYW1lIjoiZGFpbHkiLCJ0eXBlIjoiYm9vbCJ9LHsibmFtZSI6InBvc2l0aW9uIiwiZG9jcyI6WyJQb3NpdGlvbiBvcGVuZWQgZm9yIGEgZGFpbHkgaW50ZW50LCBQdWJrZXk6OmRlZmF1bHQgb3RoZXJ3aXNlLiJdLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoiZml4X2RheSIsInR5cGUiOiJ1MzIifSx7Im5hbWUiOiJmaXhfdmFsdWUiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoic3BlbnQiLCJ0eXBlIjoidTY0In0seyJuYW1lIjoicSIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJyZWZ1bmQiLCJ0eXBlIjoidTY0In1dfX0seyJuYW1lIjoiSW50ZW50RXhwaXJlZCIsInR5cGUiOnsia2luZCI6InN0cnVjdCIsImZpZWxkcyI6W3sibmFtZSI6ImludGVudCIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJvd25lciIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJzZXJpZXMiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoicmVmdW5kIiwidHlwZSI6InU2NCJ9XX19LHsibmFtZSI6Ik1hcmtldHNTZXQiLCJ0eXBlIjp7ImtpbmQiOiJzdHJ1Y3QiLCJmaWVsZHMiOlt7Im5hbWUiOiJzZXJpZXMiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoibG9uZ19tYXJrZXQiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoic2hvcnRfbWFya2V0IiwidHlwZSI6InB1YmtleSJ9XX19LHsibmFtZSI6IlBhaXJNaW50ZWQiLCJ0eXBlIjp7ImtpbmQiOiJzdHJ1Y3QiLCJmaWVsZHMiOlt7Im5hbWUiOiJzZXJpZXMiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoib3duZXIiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoicSIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJhbW91bnQiLCJ0eXBlIjoidTY0In1dfX0seyJuYW1lIjoiUGFpclJlZGVlbWVkIiwidHlwZSI6eyJraW5kIjoic3RydWN0IiwiZmllbGRzIjpbeyJuYW1lIjoic2VyaWVzIiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6Im93bmVyIiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6InEiLCJ0eXBlIjoidTY0In0seyJuYW1lIjoiYW1vdW50IiwidHlwZSI6InU2NCJ9XX19LHsibmFtZSI6IlBvc2l0aW9uIiwiZG9jcyI6WyJBIGRhaWx5LXBhaWQgc3RyZWFtIG9mIG9uZSBzaWRlLiBTZWVkczogYFtcInBvc1wiLCBzZXJpZXMsIG93bmVyLCBub25jZSB1NjQgbGVdYC4iXSwidHlwZSI6eyJraW5kIjoic3RydWN0IiwiZmllbGRzIjpbeyJuYW1lIjoic2VyaWVzIiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6Im93bmVyIiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6InBheWVlIiwiZG9jcyI6WyJXYWxsZXQgdGhhdCByZWNlaXZlcyBwYXlvdXRzIChhbnkgdFVTRCB0b2tlbiBhY2NvdW50IG93bmVkIGJ5IGl0KS4iXSwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6InJlbnRfcGF5ZXIiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoiaWQiLCJkb2NzIjpbIkRpc3BsYXkgaWQgKFNlcmllcy5uZXh0X3Bvc2l0aW9uX2lkIGF0IG9wZW4pLiJdLCJ0eXBlIjoidTY0In0seyJuYW1lIjoibm9uY2UiLCJ0eXBlIjoidTY0In0seyJuYW1lIjoic2lkZSIsImRvY3MiOlsiU0lERV9MT05HPTAsIFNJREVfU0hPUlQ9MSJdLCJ0eXBlIjoidTgifSx7Im5hbWUiOiJkYWlseSIsInR5cGUiOiJib29sIn0seyJuYW1lIjoiY2xvc2VkIiwidHlwZSI6ImJvb2wifSx7Im5hbWUiOiJvcGVuZWRfayIsInR5cGUiOiJ1OCJ9LHsibmFtZSI6InEiLCJ0eXBlIjoidTY0In0seyJuYW1lIjoicGFpZCIsImRvY3MiOlsidFVTRCBwYWlkIG91dCBzbyBmYXIgKG1pY3JvLWRvbGxhcnMpLiJdLCJ0eXBlIjoidTY0In0seyJuYW1lIjoiYnVtcCIsInR5cGUiOiJ1OCJ9LHsibmFtZSI6InJlc2VydmVkIiwidHlwZSI6eyJhcnJheSI6WyJ1OCIsNjRdfX1dfX0seyJuYW1lIjoiUG9zaXRpb25DbG9zZWQiLCJ0eXBlIjp7ImtpbmQiOiJzdHJ1Y3QiLCJmaWVsZHMiOlt7Im5hbWUiOiJzZXJpZXMiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoicG9zaXRpb24iLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoia2luZCIsImRvY3MiOlsiQ0xPU0VfRklOQUxfQ0xBSU09MCwgQ0xPU0VfVU5TVFJFQU09MSJdLCJ0eXBlIjoidTgifV19fSx7Im5hbWUiOiJQb3NpdGlvbk9wZW5lZCIsInR5cGUiOnsia2luZCI6InN0cnVjdCIsImZpZWxkcyI6W3sibmFtZSI6InNlcmllcyIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJwb3NpdGlvbiIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJvd25lciIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJwYXllZSIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJzaWRlIiwidHlwZSI6InU4In0seyJuYW1lIjoicSIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJwYWlkX25vdyIsInR5cGUiOiJ1NjQifV19fSx7Im5hbWUiOiJTZXJpZXMiLCJkb2NzIjpbIk9uZSBHUFUtbW9udGggbWFya2V0LiBTZWVkczogYFtcInNlcmllc1wiLCBncHVfaW5kZXgsIG1vbnRoIHUzMiBsZV1gLiJdLCJ0eXBlIjp7ImtpbmQiOiJzdHJ1Y3QiLCJmaWVsZHMiOlt7Im5hbWUiOiJncHVfaW5kZXgiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoibG9uZ19taW50IiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6InNob3J0X21pbnQiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoidmF1bHQiLCJkb2NzIjpbImBbXCJ2YXVsdFwiLCBzZXJpZXNdYCB0VVNEIHRva2VuIGFjY291bnQsIGF1dGhvcml0eSA9IHRoaXMgU2VyaWVzIFBEQS4iXSwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6ImxvbmdfbWFya2V0IiwiZG9jcyI6WyJQaG9lbml4IG1hcmtldHMgKFB1YmtleTo6ZGVmYXVsdCB1bnRpbCBzZXRfbWFya2V0cykuIl0sInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJzaG9ydF9tYXJrZXQiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoibW9udGgiLCJkb2NzIjpbIm0gPSB5ZWFyICogMTIgKyAobW9udGggLSAxKSJdLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoic3RhcnRfZGF5IiwidHlwZSI6InUzMiJ9LHsibmFtZSI6Im4iLCJkb2NzIjpbIkRheXMgaW4gdGhlIG1vbnRoLiJdLCJ0eXBlIjoidTgifSx7Im5hbWUiOiJzdGFydF90cyIsInR5cGUiOiJpNjQifSx7Im5hbWUiOiJkYXlfc2VjcyIsInR5cGUiOiJ1MzIifSx7Im5hbWUiOiJmbG9vciIsInR5cGUiOiJ1MzIifSx7Im5hbWUiOiJjYXAiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoieDAiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoiYmFuZF9ncmFkZSIsImRvY3MiOlsiQkFORF9SVUxFPTAsIEJBTkRfU1RBTEU9MSwgQkFORF9TRUVERUQ9MiJdLCJ0eXBlIjoidTgifSx7Im5hbWUiOiJtZXRob2RfaGFzaCIsInR5cGUiOnsiYXJyYXkiOlsidTgiLDMyXX19LHsibmFtZSI6ImsiLCJkb2NzIjpbIkRheXMgYXBwbGllZCAoMC4uPW4pLiJdLCJ0eXBlIjoidTgifSx7Im5hbWUiOiJzIiwiZG9jcyI6WyJTdW0gb2YgY2xhbXBlZCBkYWlseSB2YWx1ZXMuIl0sInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJsYXN0X3giLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoibGVkZ2VyIiwiZG9jcyI6WyJ0VVNEIHRoZSB2YXVsdCBob2xkcyBmb3IgdGhpcyBzZXJpZXMgKGFjY291bnRpbmcgbWlycm9yIG9mIHRoZSB2YXVsdCBiYWxhbmNlKS4iXSwidHlwZSI6InU2NCJ9LHsibmFtZSI6Im5leHRfcG9zaXRpb25faWQiLCJ0eXBlIjoidTY0In0seyJuYW1lIjoibG9uZ19pbl9wb3NpdGlvbnMiLCJ0eXBlIjoidTY0In0seyJuYW1lIjoic2hvcnRfaW5fcG9zaXRpb25zIiwidHlwZSI6InU2NCJ9LHsibmFtZSI6ImJ1bXAiLCJ0eXBlIjoidTgifSx7Im5hbWUiOiJ2YXVsdF9idW1wIiwidHlwZSI6InU4In0seyJuYW1lIjoiZXhlY19sb25nX3Rva19idW1wIiwiZG9jcyI6WyJCdW1wcyBvZiB0aGUgRXhlYyBzY3JhdGNoIGFjY291bnRzIGBbXCJleGVjX3Rva1wiLCBsb25nX21pbnRdYCAvIGBbXCJleGVjX3Rva1wiLCBzaG9ydF9taW50XWAuIl0sInR5cGUiOiJ1OCJ9LHsibmFtZSI6ImV4ZWNfc2hvcnRfdG9rX2J1bXAiLCJ0eXBlIjoidTgifSx7Im5hbWUiOiJyZXNlcnZlZCIsInR5cGUiOnsiYXJyYXkiOlsidTgiLDY0XX19XX19LHsibmFtZSI6IlNlcmllc0xpc3RlZCIsInR5cGUiOnsia2luZCI6InN0cnVjdCIsImZpZWxkcyI6W3sibmFtZSI6InNlcmllcyIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJncHUiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoibW9udGgiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoiZmxvb3IiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoiY2FwIiwidHlwZSI6InUzMiJ9LHsibmFtZSI6IngwIiwidHlwZSI6InUzMiJ9LHsibmFtZSI6ImJhbmRfZ3JhZGUiLCJ0eXBlIjoidTgifSx7Im5hbWUiOiJuIiwidHlwZSI6InU4In0seyJuYW1lIjoic3RhcnRfZGF5IiwidHlwZSI6InUzMiJ9XX19LHsibmFtZSI6IlNldHRsZWRUb2tlbnMiLCJ0eXBlIjp7ImtpbmQiOiJzdHJ1Y3QiLCJmaWVsZHMiOlt7Im5hbWUiOiJzZXJpZXMiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoib3duZXIiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoic2lkZSIsInR5cGUiOiJ1OCJ9LHsibmFtZSI6InEiLCJ0eXBlIjoidTY0In0seyJuYW1lIjoiYW1vdW50IiwidHlwZSI6InU2NCJ9XX19LHsibmFtZSI6IlVuc3RyZWFtZWQiLCJ0eXBlIjp7ImtpbmQiOiJzdHJ1Y3QiLCJmaWVsZHMiOlt7Im5hbWUiOiJzZXJpZXMiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoicG9zaXRpb24iLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoib3duZXIiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoicSIsInR5cGUiOiJ1NjQifSx7Im5hbWUiOiJyZXBhaWQiLCJ0eXBlIjoidTY0In1dfX1dLCJjb25zdGFudHMiOlt7Im5hbWUiOiJBR0VOVF9TRUVEIiwidHlwZSI6ImJ5dGVzIiwidmFsdWUiOiJbOTcsIDEwMywgMTAxLCAxMTAsIDExNl0ifSx7Im5hbWUiOiJBUFBST1ZBTF9TRUVEIiwidHlwZSI6ImJ5dGVzIiwidmFsdWUiOiJbOTcsIDExMiwgMTEyLCAxMTQsIDExMSwgMTE4LCA5NywgMTA4XSJ9LHsibmFtZSI6IkNPTkZJR19TRUVEIiwidHlwZSI6ImJ5dGVzIiwidmFsdWUiOiJbOTksIDExMSwgMTEwLCAxMDIsIDEwNSwgMTAzXSJ9LHsibmFtZSI6IkRFQ0lNQUxTIiwiZG9jcyI6WyJUb2tlbiBkZWNpbWFscyBvZiB0VVNELCBMb25nIGFuZCBTaG9ydC4iXSwidHlwZSI6InU4IiwidmFsdWUiOiI2In0seyJuYW1lIjoiRFJJUF9TRUVEIiwidHlwZSI6ImJ5dGVzIiwidmFsdWUiOiJbMTAwLCAxMTQsIDEwNSwgMTEyXSJ9LHsibmFtZSI6IkVYRUNfU0VFRCIsInR5cGUiOiJieXRlcyIsInZhbHVlIjoiWzEwMSwgMTIwLCAxMDEsIDk5XSJ9LHsibmFtZSI6IkVYRUNfVE9LX1NFRUQiLCJ0eXBlIjoiYnl0ZXMiLCJ2YWx1ZSI6IlsxMDEsIDEyMCwgMTAxLCA5OSwgOTUsIDExNiwgMTExLCAxMDddIn0seyJuYW1lIjoiRVhFQ19VU0RfU0VFRCIsInR5cGUiOiJieXRlcyIsInZhbHVlIjoiWzEwMSwgMTIwLCAxMDEsIDk5LCA5NSwgMTE3LCAxMTUsIDEwMF0ifSx7Im5hbWUiOiJHUFVfU0VFRCIsInR5cGUiOiJieXRlcyIsInZhbHVlIjoiWzEwMywgMTEyLCAxMTddIn0seyJuYW1lIjoiR1JJRCIsImRvY3MiOlsiJDAuMDUuIEZsb29yIGFuZCBjYXAgc2l0IG9uIEdSSUQuIl0sInR5cGUiOiJ1MzIiLCJ2YWx1ZSI6IjUwMDAwIn0seyJuYW1lIjoiSU5URU5UX1NFRUQiLCJ0eXBlIjoiYnl0ZXMiLCJ2YWx1ZSI6IlsxMDUsIDExMCwgMTE2LCAxMDEsIDExMCwgMTE2XSJ9LHsibmFtZSI6IkxPVCIsImRvY3MiOlsiTWluaW11bSBzdGVwIG9mIGFueSB0b2tlbiBhbW91bnQgdGhlIHByb2dyYW0gbW92ZXMgKDAuMDAwMSB0b2tlbikuIl0sInR5cGUiOiJ1NjQiLCJ2YWx1ZSI6IjEwMCJ9LHsibmFtZSI6Ik1BWF9RIiwiZG9jcyI6WyJNYXggYmFzZSB1bml0cyBwZXIgaW5zdHJ1Y3Rpb24gKDFNIHRva2VucykuIl0sInR5cGUiOiJ1NjQiLCJ2YWx1ZSI6IjEwMDAwMDAwMDAwMDAifSx7Im5hbWUiOiJQT1NJVElPTl9TRUVEIiwidHlwZSI6ImJ5dGVzIiwidmFsdWUiOiJbMTEyLCAxMTEsIDExNV0ifSx7Im5hbWUiOiJQX01BWCIsImRvY3MiOlsiSGlnaGVzdCBhbGxvd2VkIGluZGV4IHZhbHVlICgkMSwwMDAgcGVyIEdQVS1ob3VyKS4iXSwidHlwZSI6InUzMiIsInZhbHVlIjoiMTAwMDAwMDAwMCJ9LHsibmFtZSI6IlBfTUlOIiwiZG9jcyI6WyJMb3dlc3QgYWxsb3dlZCBpbmRleCB2YWx1ZSAoJDAuMTAgcGVyIEdQVS1ob3VyKS4iXSwidHlwZSI6InUzMiIsInZhbHVlIjoiMTAwMDAwIn0seyJuYW1lIjoiU0VSSUVTX1NFRUQiLCJ0eXBlIjoiYnl0ZXMiLCJ2YWx1ZSI6IlsxMTUsIDEwMSwgMTE0LCAxMDUsIDEwMSwgMTE1XSJ9LHsibmFtZSI6IlRJQ0siLCJkb2NzIjpbIiQwLjAxLiBJbmRleCB2YWx1ZXMgYW5kIHByaWNlcyBzaXQgb24gVElDSy4iXSwidHlwZSI6InUzMiIsInZhbHVlIjoiMTAwMDAifSx7Im5hbWUiOiJUUkFERV9MT1QiLCJkb2NzIjpbIk9uZSBQaG9lbml4IGJhc2UgbG90ICgwLjAxIHRva2VuKS4gRXZlcnkgYW1vdW50IHJvdXRlZCB0aHJvdWdoIFBob2VuaXggaXMgYSBtdWx0aXBsZSBvZiB0aGlzLiJdLCJ0eXBlIjoidTY0IiwidmFsdWUiOiIxMDAwMCJ9LHsibmFtZSI6IlUiLCJkb2NzIjpbIkJhc2UgdW5pdHMgcGVyIHRva2VuIGFuZCBtaWNyby1kb2xsYXJzIHBlciBkb2xsYXIuIHRVU0QsIExvbmcgYW5kIFNob3J0IGFsbCBoYXZlIDYgZGVjaW1hbHMuIl0sInR5cGUiOiJ1NjQiLCJ2YWx1ZSI6IjEwMDAwMDAifSx7Im5hbWUiOiJWQVVMVF9TRUVEIiwidHlwZSI6ImJ5dGVzIiwidmFsdWUiOiJbMTE4LCA5NywgMTE3LCAxMDgsIDExNl0ifV19'

const DISCRIMINATOR_SIZE = 8

const expectDiscriminator = (label: string, expected: Uint8Array, data: Uint8Array): Uint8Array => {
  if (data.length < DISCRIMINATOR_SIZE) {
    throw new Error(`${label}: data too short for discriminator (${data.length} bytes)`)
  }
  for (let i = 0; i < DISCRIMINATOR_SIZE; i++) {
    if (data[i] !== expected[i]) {
      throw new Error(`${label}: discriminator mismatch`)
    }
  }
  return data.subarray(DISCRIMINATOR_SIZE)
}

export type AgentAllowance = {
  owner: Address
  agent: Address
  rentPayer: Address
  budget: bigint
  spent: bigint
  escrow: bigint
  capPerTrade: bigint
  tradesPerDay: number
  tradesToday: number
  dayStartTs: bigint
  endTs: bigint
  createdTs: bigint
  bump: number
  reserved: number[]
}

export const agentAllowanceCodec = getStructCodec([
  ['owner', getAddressCodec()],
  ['agent', getAddressCodec()],
  ['rentPayer', getAddressCodec()],
  ['budget', getU64Codec()],
  ['spent', getU64Codec()],
  ['escrow', getU64Codec()],
  ['capPerTrade', getU64Codec()],
  ['tradesPerDay', getU8Codec()],
  ['tradesToday', getU8Codec()],
  ['dayStartTs', getI64Codec()],
  ['endTs', getI64Codec()],
  ['createdTs', getI64Codec()],
  ['bump', getU8Codec()],
  ['reserved', getArrayCodec(getU8Codec(), { size: 64 })],
])

export type AgentTrade = {
  allowance: Address
  owner: Address
  agent: Address
  series: Address
  side: number
  q: bigint
  spent: bigint
  daily: boolean
  position: Address
}

export const agentTradeCodec = getStructCodec([
  ['allowance', getAddressCodec()],
  ['owner', getAddressCodec()],
  ['agent', getAddressCodec()],
  ['series', getAddressCodec()],
  ['side', getU8Codec()],
  ['q', getU64Codec()],
  ['spent', getU64Codec()],
  ['daily', getBooleanCodec()],
  ['position', getAddressCodec()],
])

export type AllowanceCreated = {
  allowance: Address
  owner: Address
  agent: Address
  budget: bigint
  capPerTrade: bigint
  tradesPerDay: number
  endTs: bigint
}

export const allowanceCreatedCodec = getStructCodec([
  ['allowance', getAddressCodec()],
  ['owner', getAddressCodec()],
  ['agent', getAddressCodec()],
  ['budget', getU64Codec()],
  ['capPerTrade', getU64Codec()],
  ['tradesPerDay', getU8Codec()],
  ['endTs', getI64Codec()],
])

export type AllowanceRevoked = {
  allowance: Address
  owner: Address
  agent: Address
  refund: bigint
}

export const allowanceRevokedCodec = getStructCodec([
  ['allowance', getAddressCodec()],
  ['owner', getAddressCodec()],
  ['agent', getAddressCodec()],
  ['refund', getU64Codec()],
])

export type AllowanceUpdated = {
  allowance: Address
  owner: Address
  agent: Address
  added: bigint
  budget: bigint
  escrow: bigint
  capPerTrade: bigint
  tradesPerDay: number
  endTs: bigint
}

export const allowanceUpdatedCodec = getStructCodec([
  ['allowance', getAddressCodec()],
  ['owner', getAddressCodec()],
  ['agent', getAddressCodec()],
  ['added', getU64Codec()],
  ['budget', getU64Codec()],
  ['escrow', getU64Codec()],
  ['capPerTrade', getU64Codec()],
  ['tradesPerDay', getU8Codec()],
  ['endTs', getI64Codec()],
])

export type Approval = {
  allowance: Address
  series: Address
  rentPayer: Address
  nonce: bigint
  side: number
  q: bigint
  maxPrice: number
  daily: boolean
  expiresTs: bigint
  bump: number
  reserved: number[]
}

export const approvalCodec = getStructCodec([
  ['allowance', getAddressCodec()],
  ['series', getAddressCodec()],
  ['rentPayer', getAddressCodec()],
  ['nonce', getU64Codec()],
  ['side', getU8Codec()],
  ['q', getU64Codec()],
  ['maxPrice', getU32Codec()],
  ['daily', getBooleanCodec()],
  ['expiresTs', getI64Codec()],
  ['bump', getU8Codec()],
  ['reserved', getArrayCodec(getU8Codec(), { size: 64 })],
])

export type ApprovalClosed = {
  approval: Address
  allowance: Address
}

export const approvalClosedCodec = getStructCodec([
  ['approval', getAddressCodec()],
  ['allowance', getAddressCodec()],
])

export type ApprovalExecuted = {
  approval: Address
  allowance: Address
  owner: Address
  series: Address
  side: number
  q: bigint
  spent: bigint
  daily: boolean
  position: Address
}

export const approvalExecutedCodec = getStructCodec([
  ['approval', getAddressCodec()],
  ['allowance', getAddressCodec()],
  ['owner', getAddressCodec()],
  ['series', getAddressCodec()],
  ['side', getU8Codec()],
  ['q', getU64Codec()],
  ['spent', getU64Codec()],
  ['daily', getBooleanCodec()],
  ['position', getAddressCodec()],
])

export type ApprovalRequested = {
  approval: Address
  allowance: Address
  owner: Address
  agent: Address
  series: Address
  side: number
  q: bigint
  maxPrice: number
  daily: boolean
  expiresTs: bigint
}

export const approvalRequestedCodec = getStructCodec([
  ['approval', getAddressCodec()],
  ['allowance', getAddressCodec()],
  ['owner', getAddressCodec()],
  ['agent', getAddressCodec()],
  ['series', getAddressCodec()],
  ['side', getU8Codec()],
  ['q', getU64Codec()],
  ['maxPrice', getU32Codec()],
  ['daily', getBooleanCodec()],
  ['expiresTs', getI64Codec()],
])

export type Claimed = {
  series: Address
  position: Address
  payee: Address
  amount: bigint
  owedTotal: bigint
  k: number
}

export const claimedCodec = getStructCodec([
  ['series', getAddressCodec()],
  ['position', getAddressCodec()],
  ['payee', getAddressCodec()],
  ['amount', getU64Codec()],
  ['owedTotal', getU64Codec()],
  ['k', getU8Codec()],
])

export type Config = {
  admin: Address
  usdMint: Address
  faucetOperators: Address[]
  creForwarder: Address
  creTransmitter: Address
  creWorkflowOwner: number[]
  creWorkflowName: number[]
  dripAmount: bigint
  dripLamports: bigint
  dripPeriodSecs: number
  faucetCapTotal: bigint
  faucetDripped: bigint
  phoenixProgram: Address
  bump: number
  reserved: number[]
}

export const configCodec = getStructCodec([
  ['admin', getAddressCodec()],
  ['usdMint', getAddressCodec()],
  ['faucetOperators', getArrayCodec(getAddressCodec(), { size: 2 })],
  ['creForwarder', getAddressCodec()],
  ['creTransmitter', getAddressCodec()],
  ['creWorkflowOwner', getArrayCodec(getU8Codec(), { size: 20 })],
  ['creWorkflowName', getArrayCodec(getU8Codec(), { size: 10 })],
  ['dripAmount', getU64Codec()],
  ['dripLamports', getU64Codec()],
  ['dripPeriodSecs', getU32Codec()],
  ['faucetCapTotal', getU64Codec()],
  ['faucetDripped', getU64Codec()],
  ['phoenixProgram', getAddressCodec()],
  ['bump', getU8Codec()],
  ['reserved', getArrayCodec(getU8Codec(), { size: 64 })],
])

export type FixReport = {
  gpuId: number[]
  day: number
  values: number[]
  heldMask: number
  evidenceHash: number[]
}

export const fixReportCodec = getStructCodec([
  ['gpuId', getArrayCodec(getU8Codec(), { size: 8 })],
  ['day', getU32Codec()],
  ['values', getArrayCodec(getU32Codec(), { size: getU32Codec() })],
  ['heldMask', getU16Codec()],
  ['evidenceHash', getArrayCodec(getU8Codec(), { size: 32 })],
])

export type CreReportReceived = {
  gpu: Address
  forwarderState: Address
  report: FixReport
}

export const creReportReceivedCodec = getStructCodec([
  ['gpu', getAddressCodec()],
  ['forwarderState', getAddressCodec()],
  ['report', fixReportCodec],
])

export type Exec = {
  bump: number
  execUsdBump: number
  reserved: number[]
}

export const execCodec = getStructCodec([
  ['bump', getU8Codec()],
  ['execUsdBump', getU8Codec()],
  ['reserved', getArrayCodec(getU8Codec(), { size: 64 })],
])

export type FaucetDripped = {
  recipient: Address
  amount: bigint
  lamports: bigint
}

export const faucetDrippedCodec = getStructCodec([
  ['recipient', getAddressCodec()],
  ['amount', getU64Codec()],
  ['lamports', getU64Codec()],
])

export type FaucetParamsSet = {
  dripAmount: bigint
  dripLamports: bigint
  dripPeriodSecs: number
  faucetCapTotal: bigint
}

export const faucetParamsSetCodec = getStructCodec([
  ['dripAmount', getU64Codec()],
  ['dripLamports', getU64Codec()],
  ['dripPeriodSecs', getU32Codec()],
  ['faucetCapTotal', getU64Codec()],
])

export type FaucetUser = {
  nextDripTs: bigint
  total: bigint
  bump: number
  reserved: number[]
}

export const faucetUserCodec = getStructCodec([
  ['nextDripTs', getI64Codec()],
  ['total', getU64Codec()],
  ['bump', getU8Codec()],
  ['reserved', getArrayCodec(getU8Codec(), { size: 64 })],
])

export type Fix = {
  postedTs: bigint
  day: number
  value: number
  evidenceHash: number[]
  status: number
  flags: number
  n: number
  fresh: number
  pad: number[]
}

export const fixCodec = getStructCodec([
  ['postedTs', getI64Codec()],
  ['day', getU32Codec()],
  ['value', getU32Codec()],
  ['evidenceHash', getArrayCodec(getU8Codec(), { size: 32 })],
  ['status', getU8Codec()],
  ['flags', getU8Codec()],
  ['n', getU8Codec()],
  ['fresh', getU8Codec()],
  ['pad', getArrayCodec(getU8Codec(), { size: 4 })],
])

export type FixApplied = {
  series: Address
  k: number
  day: number
  x: number
  c: number
  forced: boolean
}

export const fixAppliedCodec = getStructCodec([
  ['series', getAddressCodec()],
  ['k', getU8Codec()],
  ['day', getU32Codec()],
  ['x', getU32Codec()],
  ['c', getU32Codec()],
  ['forced', getBooleanCodec()],
])

export type FixCarried = {
  gpu: Address
  day: number
  value: number
}

export const fixCarriedCodec = getStructCodec([
  ['gpu', getAddressCodec()],
  ['day', getU32Codec()],
  ['value', getU32Codec()],
])

export type FixPosted = {
  gpu: Address
  day: number
  value: number
  status: number
  flags: number
  n: number
  fresh: number
  heldMask: number
  evidenceHash: number[]
}

export const fixPostedCodec = getStructCodec([
  ['gpu', getAddressCodec()],
  ['day', getU32Codec()],
  ['value', getU32Codec()],
  ['status', getU8Codec()],
  ['flags', getU8Codec()],
  ['n', getU8Codec()],
  ['fresh', getU8Codec()],
  ['heldMask', getU16Codec()],
  ['evidenceHash', getArrayCodec(getU8Codec(), { size: 32 })],
])

export type GpuIndex = {
  epochTs: bigint
  posters: Address[]
  methodHash: number[]
  gpuId: number[]
  label: number[]
  daySecs: number
  epochDay: number
  graceSecs: number
  firstDay: number
  firstValue: number
  nextDay: number
  lastValue: number
  demo: number
  hasFirst: number
  bump: number
  pad: number[]
  ring: Fix[]
  reserved: number[]
}

export const gpuIndexCodec = getStructCodec([
  ['epochTs', getI64Codec()],
  ['posters', getArrayCodec(getAddressCodec(), { size: 2 })],
  ['methodHash', getArrayCodec(getU8Codec(), { size: 32 })],
  ['gpuId', getArrayCodec(getU8Codec(), { size: 8 })],
  ['label', getArrayCodec(getU8Codec(), { size: 16 })],
  ['daySecs', getU32Codec()],
  ['epochDay', getU32Codec()],
  ['graceSecs', getU32Codec()],
  ['firstDay', getU32Codec()],
  ['firstValue', getU32Codec()],
  ['nextDay', getU32Codec()],
  ['lastValue', getU32Codec()],
  ['demo', getU8Codec()],
  ['hasFirst', getU8Codec()],
  ['bump', getU8Codec()],
  ['pad', getArrayCodec(getU8Codec(), { size: 1 })],
  ['ring', getArrayCodec(fixCodec, { size: 96 })],
  ['reserved', getArrayCodec(getU8Codec(), { size: 64 })],
])

export type InitializeParams = {
  dripAmount: bigint
  dripLamports: bigint
  dripPeriodSecs: number
  faucetCapTotal: bigint
  phoenixProgram: Address
}

export const initializeParamsCodec = getStructCodec([
  ['dripAmount', getU64Codec()],
  ['dripLamports', getU64Codec()],
  ['dripPeriodSecs', getU32Codec()],
  ['faucetCapTotal', getU64Codec()],
  ['phoenixProgram', getAddressCodec()],
])

export type Intent = {
  owner: Address
  series: Address
  rentPayer: Address
  nonce: bigint
  positionNonce: bigint
  side: number
  q: bigint
  triggerKind: number
  triggerValue: number
  maxPrice: number
  daily: boolean
  expiry: bigint
  createdDay: number
  escrow: bigint
  bump: number
  reserved: number[]
}

export const intentCodec = getStructCodec([
  ['owner', getAddressCodec()],
  ['series', getAddressCodec()],
  ['rentPayer', getAddressCodec()],
  ['nonce', getU64Codec()],
  ['positionNonce', getU64Codec()],
  ['side', getU8Codec()],
  ['q', getU64Codec()],
  ['triggerKind', getU8Codec()],
  ['triggerValue', getU32Codec()],
  ['maxPrice', getU32Codec()],
  ['daily', getBooleanCodec()],
  ['expiry', getI64Codec()],
  ['createdDay', getU32Codec()],
  ['escrow', getU64Codec()],
  ['bump', getU8Codec()],
  ['reserved', getArrayCodec(getU8Codec(), { size: 64 })],
])

export type IntentCancelled = {
  intent: Address
  owner: Address
  series: Address
  refund: bigint
}

export const intentCancelledCodec = getStructCodec([
  ['intent', getAddressCodec()],
  ['owner', getAddressCodec()],
  ['series', getAddressCodec()],
  ['refund', getU64Codec()],
])

export type IntentCreated = {
  intent: Address
  owner: Address
  series: Address
  side: number
  q: bigint
  triggerKind: number
  triggerValue: number
  maxPrice: number
  daily: boolean
  expiry: bigint
  createdDay: number
  escrow: bigint
}

export const intentCreatedCodec = getStructCodec([
  ['intent', getAddressCodec()],
  ['owner', getAddressCodec()],
  ['series', getAddressCodec()],
  ['side', getU8Codec()],
  ['q', getU64Codec()],
  ['triggerKind', getU8Codec()],
  ['triggerValue', getU32Codec()],
  ['maxPrice', getU32Codec()],
  ['daily', getBooleanCodec()],
  ['expiry', getI64Codec()],
  ['createdDay', getU32Codec()],
  ['escrow', getU64Codec()],
])

export type IntentExecuted = {
  intent: Address
  owner: Address
  series: Address
  executor: Address
  side: number
  daily: boolean
  position: Address
  fixDay: number
  fixValue: number
  spent: bigint
  q: bigint
  refund: bigint
}

export const intentExecutedCodec = getStructCodec([
  ['intent', getAddressCodec()],
  ['owner', getAddressCodec()],
  ['series', getAddressCodec()],
  ['executor', getAddressCodec()],
  ['side', getU8Codec()],
  ['daily', getBooleanCodec()],
  ['position', getAddressCodec()],
  ['fixDay', getU32Codec()],
  ['fixValue', getU32Codec()],
  ['spent', getU64Codec()],
  ['q', getU64Codec()],
  ['refund', getU64Codec()],
])

export type IntentExpired = {
  intent: Address
  owner: Address
  series: Address
  refund: bigint
}

export const intentExpiredCodec = getStructCodec([
  ['intent', getAddressCodec()],
  ['owner', getAddressCodec()],
  ['series', getAddressCodec()],
  ['refund', getU64Codec()],
])

export type MarketsSet = {
  series: Address
  longMarket: Address
  shortMarket: Address
}

export const marketsSetCodec = getStructCodec([
  ['series', getAddressCodec()],
  ['longMarket', getAddressCodec()],
  ['shortMarket', getAddressCodec()],
])

export type PairMinted = {
  series: Address
  owner: Address
  q: bigint
  amount: bigint
}

export const pairMintedCodec = getStructCodec([
  ['series', getAddressCodec()],
  ['owner', getAddressCodec()],
  ['q', getU64Codec()],
  ['amount', getU64Codec()],
])

export type PairRedeemed = {
  series: Address
  owner: Address
  q: bigint
  amount: bigint
}

export const pairRedeemedCodec = getStructCodec([
  ['series', getAddressCodec()],
  ['owner', getAddressCodec()],
  ['q', getU64Codec()],
  ['amount', getU64Codec()],
])

export type Position = {
  series: Address
  owner: Address
  payee: Address
  rentPayer: Address
  id: bigint
  nonce: bigint
  side: number
  daily: boolean
  closed: boolean
  openedK: number
  q: bigint
  paid: bigint
  bump: number
  reserved: number[]
}

export const positionCodec = getStructCodec([
  ['series', getAddressCodec()],
  ['owner', getAddressCodec()],
  ['payee', getAddressCodec()],
  ['rentPayer', getAddressCodec()],
  ['id', getU64Codec()],
  ['nonce', getU64Codec()],
  ['side', getU8Codec()],
  ['daily', getBooleanCodec()],
  ['closed', getBooleanCodec()],
  ['openedK', getU8Codec()],
  ['q', getU64Codec()],
  ['paid', getU64Codec()],
  ['bump', getU8Codec()],
  ['reserved', getArrayCodec(getU8Codec(), { size: 64 })],
])

export type PositionClosed = {
  series: Address
  position: Address
  kind: number
}

export const positionClosedCodec = getStructCodec([
  ['series', getAddressCodec()],
  ['position', getAddressCodec()],
  ['kind', getU8Codec()],
])

export type PositionOpened = {
  series: Address
  position: Address
  owner: Address
  payee: Address
  side: number
  q: bigint
  paidNow: bigint
}

export const positionOpenedCodec = getStructCodec([
  ['series', getAddressCodec()],
  ['position', getAddressCodec()],
  ['owner', getAddressCodec()],
  ['payee', getAddressCodec()],
  ['side', getU8Codec()],
  ['q', getU64Codec()],
  ['paidNow', getU64Codec()],
])

export type Series = {
  gpuIndex: Address
  longMint: Address
  shortMint: Address
  vault: Address
  longMarket: Address
  shortMarket: Address
  month: number
  startDay: number
  n: number
  startTs: bigint
  daySecs: number
  floor: number
  cap: number
  x0: number
  bandGrade: number
  methodHash: number[]
  k: number
  s: bigint
  lastX: number
  ledger: bigint
  nextPositionId: bigint
  longInPositions: bigint
  shortInPositions: bigint
  bump: number
  vaultBump: number
  execLongTokBump: number
  execShortTokBump: number
  reserved: number[]
}

export const seriesCodec = getStructCodec([
  ['gpuIndex', getAddressCodec()],
  ['longMint', getAddressCodec()],
  ['shortMint', getAddressCodec()],
  ['vault', getAddressCodec()],
  ['longMarket', getAddressCodec()],
  ['shortMarket', getAddressCodec()],
  ['month', getU32Codec()],
  ['startDay', getU32Codec()],
  ['n', getU8Codec()],
  ['startTs', getI64Codec()],
  ['daySecs', getU32Codec()],
  ['floor', getU32Codec()],
  ['cap', getU32Codec()],
  ['x0', getU32Codec()],
  ['bandGrade', getU8Codec()],
  ['methodHash', getArrayCodec(getU8Codec(), { size: 32 })],
  ['k', getU8Codec()],
  ['s', getU64Codec()],
  ['lastX', getU32Codec()],
  ['ledger', getU64Codec()],
  ['nextPositionId', getU64Codec()],
  ['longInPositions', getU64Codec()],
  ['shortInPositions', getU64Codec()],
  ['bump', getU8Codec()],
  ['vaultBump', getU8Codec()],
  ['execLongTokBump', getU8Codec()],
  ['execShortTokBump', getU8Codec()],
  ['reserved', getArrayCodec(getU8Codec(), { size: 64 })],
])

export type SeriesListed = {
  series: Address
  gpu: Address
  month: number
  floor: number
  cap: number
  x0: number
  bandGrade: number
  n: number
  startDay: number
}

export const seriesListedCodec = getStructCodec([
  ['series', getAddressCodec()],
  ['gpu', getAddressCodec()],
  ['month', getU32Codec()],
  ['floor', getU32Codec()],
  ['cap', getU32Codec()],
  ['x0', getU32Codec()],
  ['bandGrade', getU8Codec()],
  ['n', getU8Codec()],
  ['startDay', getU32Codec()],
])

export type SettledTokens = {
  series: Address
  owner: Address
  side: number
  q: bigint
  amount: bigint
}

export const settledTokensCodec = getStructCodec([
  ['series', getAddressCodec()],
  ['owner', getAddressCodec()],
  ['side', getU8Codec()],
  ['q', getU64Codec()],
  ['amount', getU64Codec()],
])

export type Unstreamed = {
  series: Address
  position: Address
  owner: Address
  q: bigint
  repaid: bigint
}

export const unstreamedCodec = getStructCodec([
  ['series', getAddressCodec()],
  ['position', getAddressCodec()],
  ['owner', getAddressCodec()],
  ['q', getU64Codec()],
  ['repaid', getU64Codec()],
])

export const ACCOUNT_AGENT_ALLOWANCE_DISCRIMINATOR = new Uint8Array([53, 52, 252, 21, 246, 20, 129, 122])

/**
 * Decodes raw AgentAllowance account data (with its 8-byte discriminator) into AgentAllowance.
 * Pure helper - there is no read capability; obtain the account bytes elsewhere.
 */
export const decodeAgentAllowanceAccount = (data: Uint8Array): AgentAllowance =>
  agentAllowanceCodec.decode(expectDiscriminator('account AgentAllowance', ACCOUNT_AGENT_ALLOWANCE_DISCRIMINATOR, data)) as AgentAllowance

export const ACCOUNT_APPROVAL_DISCRIMINATOR = new Uint8Array([233, 9, 153, 49, 11, 222, 59, 130])

/**
 * Decodes raw Approval account data (with its 8-byte discriminator) into Approval.
 * Pure helper - there is no read capability; obtain the account bytes elsewhere.
 */
export const decodeApprovalAccount = (data: Uint8Array): Approval =>
  approvalCodec.decode(expectDiscriminator('account Approval', ACCOUNT_APPROVAL_DISCRIMINATOR, data)) as Approval

export const ACCOUNT_CONFIG_DISCRIMINATOR = new Uint8Array([155, 12, 170, 224, 30, 250, 204, 130])

/**
 * Decodes raw Config account data (with its 8-byte discriminator) into Config.
 * Pure helper - there is no read capability; obtain the account bytes elsewhere.
 */
export const decodeConfigAccount = (data: Uint8Array): Config =>
  configCodec.decode(expectDiscriminator('account Config', ACCOUNT_CONFIG_DISCRIMINATOR, data)) as Config

export const ACCOUNT_EXEC_DISCRIMINATOR = new Uint8Array([88, 98, 222, 250, 145, 36, 189, 27])

/**
 * Decodes raw Exec account data (with its 8-byte discriminator) into Exec.
 * Pure helper - there is no read capability; obtain the account bytes elsewhere.
 */
export const decodeExecAccount = (data: Uint8Array): Exec =>
  execCodec.decode(expectDiscriminator('account Exec', ACCOUNT_EXEC_DISCRIMINATOR, data)) as Exec

export const ACCOUNT_FAUCET_USER_DISCRIMINATOR = new Uint8Array([129, 26, 246, 25, 49, 228, 45, 246])

/**
 * Decodes raw FaucetUser account data (with its 8-byte discriminator) into FaucetUser.
 * Pure helper - there is no read capability; obtain the account bytes elsewhere.
 */
export const decodeFaucetUserAccount = (data: Uint8Array): FaucetUser =>
  faucetUserCodec.decode(expectDiscriminator('account FaucetUser', ACCOUNT_FAUCET_USER_DISCRIMINATOR, data)) as FaucetUser

export const ACCOUNT_GPU_INDEX_DISCRIMINATOR = new Uint8Array([47, 108, 216, 44, 173, 84, 198, 51])

/**
 * Decodes raw GpuIndex account data (with its 8-byte discriminator) into GpuIndex.
 * Pure helper - there is no read capability; obtain the account bytes elsewhere.
 */
export const decodeGpuIndexAccount = (data: Uint8Array): GpuIndex =>
  gpuIndexCodec.decode(expectDiscriminator('account GpuIndex', ACCOUNT_GPU_INDEX_DISCRIMINATOR, data)) as GpuIndex

export const ACCOUNT_INTENT_DISCRIMINATOR = new Uint8Array([247, 162, 35, 165, 254, 111, 129, 109])

/**
 * Decodes raw Intent account data (with its 8-byte discriminator) into Intent.
 * Pure helper - there is no read capability; obtain the account bytes elsewhere.
 */
export const decodeIntentAccount = (data: Uint8Array): Intent =>
  intentCodec.decode(expectDiscriminator('account Intent', ACCOUNT_INTENT_DISCRIMINATOR, data)) as Intent

export const ACCOUNT_POSITION_DISCRIMINATOR = new Uint8Array([170, 188, 143, 228, 122, 64, 247, 208])

/**
 * Decodes raw Position account data (with its 8-byte discriminator) into Position.
 * Pure helper - there is no read capability; obtain the account bytes elsewhere.
 */
export const decodePositionAccount = (data: Uint8Array): Position =>
  positionCodec.decode(expectDiscriminator('account Position', ACCOUNT_POSITION_DISCRIMINATOR, data)) as Position

export const ACCOUNT_SERIES_DISCRIMINATOR = new Uint8Array([240, 97, 8, 183, 139, 77, 250, 162])

/**
 * Decodes raw Series account data (with its 8-byte discriminator) into Series.
 * Pure helper - there is no read capability; obtain the account bytes elsewhere.
 */
export const decodeSeriesAccount = (data: Uint8Array): Series =>
  seriesCodec.decode(expectDiscriminator('account Series', ACCOUNT_SERIES_DISCRIMINATOR, data)) as Series

export const EVENT_AGENT_TRADE_DISCRIMINATOR = new Uint8Array([157, 246, 248, 63, 31, 117, 41, 188])

/**
 * Decodes raw AgentTrade event data (with its 8-byte discriminator) into AgentTrade.
 */
export const decodeAgentTradeEvent = (data: Uint8Array): AgentTrade =>
  agentTradeCodec.decode(expectDiscriminator('event AgentTrade', EVENT_AGENT_TRADE_DISCRIMINATOR, data)) as AgentTrade

export const EVENT_ALLOWANCE_CREATED_DISCRIMINATOR = new Uint8Array([94, 39, 221, 99, 199, 20, 181, 101])

/**
 * Decodes raw AllowanceCreated event data (with its 8-byte discriminator) into AllowanceCreated.
 */
export const decodeAllowanceCreatedEvent = (data: Uint8Array): AllowanceCreated =>
  allowanceCreatedCodec.decode(expectDiscriminator('event AllowanceCreated', EVENT_ALLOWANCE_CREATED_DISCRIMINATOR, data)) as AllowanceCreated

export const EVENT_ALLOWANCE_REVOKED_DISCRIMINATOR = new Uint8Array([74, 142, 160, 182, 142, 17, 232, 199])

/**
 * Decodes raw AllowanceRevoked event data (with its 8-byte discriminator) into AllowanceRevoked.
 */
export const decodeAllowanceRevokedEvent = (data: Uint8Array): AllowanceRevoked =>
  allowanceRevokedCodec.decode(expectDiscriminator('event AllowanceRevoked', EVENT_ALLOWANCE_REVOKED_DISCRIMINATOR, data)) as AllowanceRevoked

export const EVENT_ALLOWANCE_UPDATED_DISCRIMINATOR = new Uint8Array([153, 79, 112, 76, 24, 86, 188, 120])

/**
 * Decodes raw AllowanceUpdated event data (with its 8-byte discriminator) into AllowanceUpdated.
 */
export const decodeAllowanceUpdatedEvent = (data: Uint8Array): AllowanceUpdated =>
  allowanceUpdatedCodec.decode(expectDiscriminator('event AllowanceUpdated', EVENT_ALLOWANCE_UPDATED_DISCRIMINATOR, data)) as AllowanceUpdated

export const EVENT_APPROVAL_CLOSED_DISCRIMINATOR = new Uint8Array([100, 244, 78, 167, 76, 47, 153, 18])

/**
 * Decodes raw ApprovalClosed event data (with its 8-byte discriminator) into ApprovalClosed.
 */
export const decodeApprovalClosedEvent = (data: Uint8Array): ApprovalClosed =>
  approvalClosedCodec.decode(expectDiscriminator('event ApprovalClosed', EVENT_APPROVAL_CLOSED_DISCRIMINATOR, data)) as ApprovalClosed

export const EVENT_APPROVAL_EXECUTED_DISCRIMINATOR = new Uint8Array([99, 40, 92, 199, 143, 135, 244, 130])

/**
 * Decodes raw ApprovalExecuted event data (with its 8-byte discriminator) into ApprovalExecuted.
 */
export const decodeApprovalExecutedEvent = (data: Uint8Array): ApprovalExecuted =>
  approvalExecutedCodec.decode(expectDiscriminator('event ApprovalExecuted', EVENT_APPROVAL_EXECUTED_DISCRIMINATOR, data)) as ApprovalExecuted

export const EVENT_APPROVAL_REQUESTED_DISCRIMINATOR = new Uint8Array([114, 39, 81, 245, 166, 50, 236, 254])

/**
 * Decodes raw ApprovalRequested event data (with its 8-byte discriminator) into ApprovalRequested.
 */
export const decodeApprovalRequestedEvent = (data: Uint8Array): ApprovalRequested =>
  approvalRequestedCodec.decode(expectDiscriminator('event ApprovalRequested', EVENT_APPROVAL_REQUESTED_DISCRIMINATOR, data)) as ApprovalRequested

export const EVENT_CLAIMED_DISCRIMINATOR = new Uint8Array([217, 192, 123, 72, 108, 150, 248, 33])

/**
 * Decodes raw Claimed event data (with its 8-byte discriminator) into Claimed.
 */
export const decodeClaimedEvent = (data: Uint8Array): Claimed =>
  claimedCodec.decode(expectDiscriminator('event Claimed', EVENT_CLAIMED_DISCRIMINATOR, data)) as Claimed

export const EVENT_CRE_REPORT_RECEIVED_DISCRIMINATOR = new Uint8Array([47, 189, 143, 54, 90, 97, 15, 198])

/**
 * Decodes raw CreReportReceived event data (with its 8-byte discriminator) into CreReportReceived.
 */
export const decodeCreReportReceivedEvent = (data: Uint8Array): CreReportReceived =>
  creReportReceivedCodec.decode(expectDiscriminator('event CreReportReceived', EVENT_CRE_REPORT_RECEIVED_DISCRIMINATOR, data)) as CreReportReceived

export const EVENT_FAUCET_DRIPPED_DISCRIMINATOR = new Uint8Array([149, 54, 93, 99, 196, 39, 1, 109])

/**
 * Decodes raw FaucetDripped event data (with its 8-byte discriminator) into FaucetDripped.
 */
export const decodeFaucetDrippedEvent = (data: Uint8Array): FaucetDripped =>
  faucetDrippedCodec.decode(expectDiscriminator('event FaucetDripped', EVENT_FAUCET_DRIPPED_DISCRIMINATOR, data)) as FaucetDripped

export const EVENT_FAUCET_PARAMS_SET_DISCRIMINATOR = new Uint8Array([27, 32, 28, 48, 195, 230, 141, 196])

/**
 * Decodes raw FaucetParamsSet event data (with its 8-byte discriminator) into FaucetParamsSet.
 */
export const decodeFaucetParamsSetEvent = (data: Uint8Array): FaucetParamsSet =>
  faucetParamsSetCodec.decode(expectDiscriminator('event FaucetParamsSet', EVENT_FAUCET_PARAMS_SET_DISCRIMINATOR, data)) as FaucetParamsSet

export const EVENT_FIX_APPLIED_DISCRIMINATOR = new Uint8Array([107, 41, 171, 25, 246, 51, 92, 186])

/**
 * Decodes raw FixApplied event data (with its 8-byte discriminator) into FixApplied.
 */
export const decodeFixAppliedEvent = (data: Uint8Array): FixApplied =>
  fixAppliedCodec.decode(expectDiscriminator('event FixApplied', EVENT_FIX_APPLIED_DISCRIMINATOR, data)) as FixApplied

export const EVENT_FIX_CARRIED_DISCRIMINATOR = new Uint8Array([27, 249, 158, 94, 120, 159, 5, 130])

/**
 * Decodes raw FixCarried event data (with its 8-byte discriminator) into FixCarried.
 */
export const decodeFixCarriedEvent = (data: Uint8Array): FixCarried =>
  fixCarriedCodec.decode(expectDiscriminator('event FixCarried', EVENT_FIX_CARRIED_DISCRIMINATOR, data)) as FixCarried

export const EVENT_FIX_POSTED_DISCRIMINATOR = new Uint8Array([88, 37, 97, 26, 191, 169, 63, 231])

/**
 * Decodes raw FixPosted event data (with its 8-byte discriminator) into FixPosted.
 */
export const decodeFixPostedEvent = (data: Uint8Array): FixPosted =>
  fixPostedCodec.decode(expectDiscriminator('event FixPosted', EVENT_FIX_POSTED_DISCRIMINATOR, data)) as FixPosted

export const EVENT_INTENT_CANCELLED_DISCRIMINATOR = new Uint8Array([39, 174, 74, 165, 39, 101, 119, 29])

/**
 * Decodes raw IntentCancelled event data (with its 8-byte discriminator) into IntentCancelled.
 */
export const decodeIntentCancelledEvent = (data: Uint8Array): IntentCancelled =>
  intentCancelledCodec.decode(expectDiscriminator('event IntentCancelled', EVENT_INTENT_CANCELLED_DISCRIMINATOR, data)) as IntentCancelled

export const EVENT_INTENT_CREATED_DISCRIMINATOR = new Uint8Array([184, 46, 156, 205, 169, 254, 11, 108])

/**
 * Decodes raw IntentCreated event data (with its 8-byte discriminator) into IntentCreated.
 */
export const decodeIntentCreatedEvent = (data: Uint8Array): IntentCreated =>
  intentCreatedCodec.decode(expectDiscriminator('event IntentCreated', EVENT_INTENT_CREATED_DISCRIMINATOR, data)) as IntentCreated

export const EVENT_INTENT_EXECUTED_DISCRIMINATOR = new Uint8Array([179, 47, 238, 72, 52, 83, 188, 227])

/**
 * Decodes raw IntentExecuted event data (with its 8-byte discriminator) into IntentExecuted.
 */
export const decodeIntentExecutedEvent = (data: Uint8Array): IntentExecuted =>
  intentExecutedCodec.decode(expectDiscriminator('event IntentExecuted', EVENT_INTENT_EXECUTED_DISCRIMINATOR, data)) as IntentExecuted

export const EVENT_INTENT_EXPIRED_DISCRIMINATOR = new Uint8Array([153, 54, 169, 192, 15, 188, 136, 139])

/**
 * Decodes raw IntentExpired event data (with its 8-byte discriminator) into IntentExpired.
 */
export const decodeIntentExpiredEvent = (data: Uint8Array): IntentExpired =>
  intentExpiredCodec.decode(expectDiscriminator('event IntentExpired', EVENT_INTENT_EXPIRED_DISCRIMINATOR, data)) as IntentExpired

export const EVENT_MARKETS_SET_DISCRIMINATOR = new Uint8Array([180, 38, 200, 243, 40, 196, 21, 6])

/**
 * Decodes raw MarketsSet event data (with its 8-byte discriminator) into MarketsSet.
 */
export const decodeMarketsSetEvent = (data: Uint8Array): MarketsSet =>
  marketsSetCodec.decode(expectDiscriminator('event MarketsSet', EVENT_MARKETS_SET_DISCRIMINATOR, data)) as MarketsSet

export const EVENT_PAIR_MINTED_DISCRIMINATOR = new Uint8Array([24, 66, 202, 249, 156, 196, 33, 51])

/**
 * Decodes raw PairMinted event data (with its 8-byte discriminator) into PairMinted.
 */
export const decodePairMintedEvent = (data: Uint8Array): PairMinted =>
  pairMintedCodec.decode(expectDiscriminator('event PairMinted', EVENT_PAIR_MINTED_DISCRIMINATOR, data)) as PairMinted

export const EVENT_PAIR_REDEEMED_DISCRIMINATOR = new Uint8Array([64, 174, 48, 224, 13, 192, 139, 204])

/**
 * Decodes raw PairRedeemed event data (with its 8-byte discriminator) into PairRedeemed.
 */
export const decodePairRedeemedEvent = (data: Uint8Array): PairRedeemed =>
  pairRedeemedCodec.decode(expectDiscriminator('event PairRedeemed', EVENT_PAIR_REDEEMED_DISCRIMINATOR, data)) as PairRedeemed

export const EVENT_POSITION_CLOSED_DISCRIMINATOR = new Uint8Array([157, 163, 227, 228, 13, 97, 138, 121])

/**
 * Decodes raw PositionClosed event data (with its 8-byte discriminator) into PositionClosed.
 */
export const decodePositionClosedEvent = (data: Uint8Array): PositionClosed =>
  positionClosedCodec.decode(expectDiscriminator('event PositionClosed', EVENT_POSITION_CLOSED_DISCRIMINATOR, data)) as PositionClosed

export const EVENT_POSITION_OPENED_DISCRIMINATOR = new Uint8Array([237, 175, 243, 230, 147, 117, 101, 121])

/**
 * Decodes raw PositionOpened event data (with its 8-byte discriminator) into PositionOpened.
 */
export const decodePositionOpenedEvent = (data: Uint8Array): PositionOpened =>
  positionOpenedCodec.decode(expectDiscriminator('event PositionOpened', EVENT_POSITION_OPENED_DISCRIMINATOR, data)) as PositionOpened

export const EVENT_SERIES_LISTED_DISCRIMINATOR = new Uint8Array([234, 122, 29, 253, 225, 171, 71, 93])

/**
 * Decodes raw SeriesListed event data (with its 8-byte discriminator) into SeriesListed.
 */
export const decodeSeriesListedEvent = (data: Uint8Array): SeriesListed =>
  seriesListedCodec.decode(expectDiscriminator('event SeriesListed', EVENT_SERIES_LISTED_DISCRIMINATOR, data)) as SeriesListed

export const EVENT_SETTLED_TOKENS_DISCRIMINATOR = new Uint8Array([191, 147, 174, 148, 221, 30, 150, 248])

/**
 * Decodes raw SettledTokens event data (with its 8-byte discriminator) into SettledTokens.
 */
export const decodeSettledTokensEvent = (data: Uint8Array): SettledTokens =>
  settledTokensCodec.decode(expectDiscriminator('event SettledTokens', EVENT_SETTLED_TOKENS_DISCRIMINATOR, data)) as SettledTokens

export const EVENT_UNSTREAMED_DISCRIMINATOR = new Uint8Array([77, 194, 46, 179, 232, 218, 108, 10])

/**
 * Decodes raw Unstreamed event data (with its 8-byte discriminator) into Unstreamed.
 */
export const decodeUnstreamedEvent = (data: Uint8Array): Unstreamed =>
  unstreamedCodec.decode(expectDiscriminator('event Unstreamed', EVENT_UNSTREAMED_DISCRIMINATOR, data)) as Unstreamed

export const parseAnyAccount = (data: Uint8Array): AgentAllowance | Approval | Config | Exec | FaucetUser | GpuIndex | Intent | Position | Series => {
  const disc = data.subarray(0, DISCRIMINATOR_SIZE)
  const matches = (expected: Uint8Array) => expected.every((b, i) => disc[i] === b)
  if (matches(ACCOUNT_AGENT_ALLOWANCE_DISCRIMINATOR)) return decodeAgentAllowanceAccount(data)
  if (matches(ACCOUNT_APPROVAL_DISCRIMINATOR)) return decodeApprovalAccount(data)
  if (matches(ACCOUNT_CONFIG_DISCRIMINATOR)) return decodeConfigAccount(data)
  if (matches(ACCOUNT_EXEC_DISCRIMINATOR)) return decodeExecAccount(data)
  if (matches(ACCOUNT_FAUCET_USER_DISCRIMINATOR)) return decodeFaucetUserAccount(data)
  if (matches(ACCOUNT_GPU_INDEX_DISCRIMINATOR)) return decodeGpuIndexAccount(data)
  if (matches(ACCOUNT_INTENT_DISCRIMINATOR)) return decodeIntentAccount(data)
  if (matches(ACCOUNT_POSITION_DISCRIMINATOR)) return decodePositionAccount(data)
  if (matches(ACCOUNT_SERIES_DISCRIMINATOR)) return decodeSeriesAccount(data)
  throw new Error(`unknown account discriminator: [${Array.from(disc).join(', ')}]`)
}

export const parseAnyEvent = (data: Uint8Array): AgentTrade | AllowanceCreated | AllowanceRevoked | AllowanceUpdated | ApprovalClosed | ApprovalExecuted | ApprovalRequested | Claimed | CreReportReceived | FaucetDripped | FaucetParamsSet | FixApplied | FixCarried | FixPosted | IntentCancelled | IntentCreated | IntentExecuted | IntentExpired | MarketsSet | PairMinted | PairRedeemed | PositionClosed | PositionOpened | SeriesListed | SettledTokens | Unstreamed => {
  const disc = data.subarray(0, DISCRIMINATOR_SIZE)
  const matches = (expected: Uint8Array) => expected.every((b, i) => disc[i] === b)
  if (matches(EVENT_AGENT_TRADE_DISCRIMINATOR)) return decodeAgentTradeEvent(data)
  if (matches(EVENT_ALLOWANCE_CREATED_DISCRIMINATOR)) return decodeAllowanceCreatedEvent(data)
  if (matches(EVENT_ALLOWANCE_REVOKED_DISCRIMINATOR)) return decodeAllowanceRevokedEvent(data)
  if (matches(EVENT_ALLOWANCE_UPDATED_DISCRIMINATOR)) return decodeAllowanceUpdatedEvent(data)
  if (matches(EVENT_APPROVAL_CLOSED_DISCRIMINATOR)) return decodeApprovalClosedEvent(data)
  if (matches(EVENT_APPROVAL_EXECUTED_DISCRIMINATOR)) return decodeApprovalExecutedEvent(data)
  if (matches(EVENT_APPROVAL_REQUESTED_DISCRIMINATOR)) return decodeApprovalRequestedEvent(data)
  if (matches(EVENT_CLAIMED_DISCRIMINATOR)) return decodeClaimedEvent(data)
  if (matches(EVENT_CRE_REPORT_RECEIVED_DISCRIMINATOR)) return decodeCreReportReceivedEvent(data)
  if (matches(EVENT_FAUCET_DRIPPED_DISCRIMINATOR)) return decodeFaucetDrippedEvent(data)
  if (matches(EVENT_FAUCET_PARAMS_SET_DISCRIMINATOR)) return decodeFaucetParamsSetEvent(data)
  if (matches(EVENT_FIX_APPLIED_DISCRIMINATOR)) return decodeFixAppliedEvent(data)
  if (matches(EVENT_FIX_CARRIED_DISCRIMINATOR)) return decodeFixCarriedEvent(data)
  if (matches(EVENT_FIX_POSTED_DISCRIMINATOR)) return decodeFixPostedEvent(data)
  if (matches(EVENT_INTENT_CANCELLED_DISCRIMINATOR)) return decodeIntentCancelledEvent(data)
  if (matches(EVENT_INTENT_CREATED_DISCRIMINATOR)) return decodeIntentCreatedEvent(data)
  if (matches(EVENT_INTENT_EXECUTED_DISCRIMINATOR)) return decodeIntentExecutedEvent(data)
  if (matches(EVENT_INTENT_EXPIRED_DISCRIMINATOR)) return decodeIntentExpiredEvent(data)
  if (matches(EVENT_MARKETS_SET_DISCRIMINATOR)) return decodeMarketsSetEvent(data)
  if (matches(EVENT_PAIR_MINTED_DISCRIMINATOR)) return decodePairMintedEvent(data)
  if (matches(EVENT_PAIR_REDEEMED_DISCRIMINATOR)) return decodePairRedeemedEvent(data)
  if (matches(EVENT_POSITION_CLOSED_DISCRIMINATOR)) return decodePositionClosedEvent(data)
  if (matches(EVENT_POSITION_OPENED_DISCRIMINATOR)) return decodePositionOpenedEvent(data)
  if (matches(EVENT_SERIES_LISTED_DISCRIMINATOR)) return decodeSeriesListedEvent(data)
  if (matches(EVENT_SETTLED_TOKENS_DISCRIMINATOR)) return decodeSettledTokensEvent(data)
  if (matches(EVENT_UNSTREAMED_DISCRIMINATOR)) return decodeUnstreamedEvent(data)
  throw new Error(`unknown event discriminator: [${Array.from(disc).join(', ')}]`)
}

/**
 * Optional filter values for AgentTrade log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type AgentTradeFilters = {
  allowance?: Address | null
  owner?: Address | null
  agent?: Address | null
  series?: Address | null
  side?: number | null
  q?: bigint | null
  spent?: bigint | null
  position?: Address | null
}

export const encodeAgentTradeSubkeys = (filters: AgentTradeFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for AgentTrade; provide a single filter row')
  }
  const allowanceComparers: SolanaValueComparatorJson[] = []
  const ownerComparers: SolanaValueComparatorJson[] = []
  const agentComparers: SolanaValueComparatorJson[] = []
  const seriesComparers: SolanaValueComparatorJson[] = []
  const sideComparers: SolanaValueComparatorJson[] = []
  const qComparers: SolanaValueComparatorJson[] = []
  const spentComparers: SolanaValueComparatorJson[] = []
  const positionComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.allowance != null) {
      allowanceComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.allowance)),
      })
    }
    if (f.owner != null) {
      ownerComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.owner)),
      })
    }
    if (f.agent != null) {
      agentComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.agent)),
      })
    }
    if (f.series != null) {
      seriesComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.series)),
      })
    }
    if (f.side != null) {
      sideComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.side)),
      })
    }
    if (f.q != null) {
      qComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.q)),
      })
    }
    if (f.spent != null) {
      spentComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.spent)),
      })
    }
    if (f.position != null) {
      positionComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.position)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (allowanceComparers.length > 0) {
    subkeys.push({ path: ['Allowance'], comparers: allowanceComparers })
  }
  if (ownerComparers.length > 0) {
    subkeys.push({ path: ['Owner'], comparers: ownerComparers })
  }
  if (agentComparers.length > 0) {
    subkeys.push({ path: ['Agent'], comparers: agentComparers })
  }
  if (seriesComparers.length > 0) {
    subkeys.push({ path: ['Series'], comparers: seriesComparers })
  }
  if (sideComparers.length > 0) {
    subkeys.push({ path: ['Side'], comparers: sideComparers })
  }
  if (qComparers.length > 0) {
    subkeys.push({ path: ['Q'], comparers: qComparers })
  }
  if (spentComparers.length > 0) {
    subkeys.push({ path: ['Spent'], comparers: spentComparers })
  }
  if (positionComparers.length > 0) {
    subkeys.push({ path: ['Position'], comparers: positionComparers })
  }
  return subkeys
}

/**
 * Optional filter values for AllowanceCreated log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type AllowanceCreatedFilters = {
  allowance?: Address | null
  owner?: Address | null
  agent?: Address | null
  budget?: bigint | null
  capPerTrade?: bigint | null
  tradesPerDay?: number | null
  endTs?: bigint | null
}

export const encodeAllowanceCreatedSubkeys = (filters: AllowanceCreatedFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for AllowanceCreated; provide a single filter row')
  }
  const allowanceComparers: SolanaValueComparatorJson[] = []
  const ownerComparers: SolanaValueComparatorJson[] = []
  const agentComparers: SolanaValueComparatorJson[] = []
  const budgetComparers: SolanaValueComparatorJson[] = []
  const capPerTradeComparers: SolanaValueComparatorJson[] = []
  const tradesPerDayComparers: SolanaValueComparatorJson[] = []
  const endTsComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.allowance != null) {
      allowanceComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.allowance)),
      })
    }
    if (f.owner != null) {
      ownerComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.owner)),
      })
    }
    if (f.agent != null) {
      agentComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.agent)),
      })
    }
    if (f.budget != null) {
      budgetComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.budget)),
      })
    }
    if (f.capPerTrade != null) {
      capPerTradeComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.capPerTrade)),
      })
    }
    if (f.tradesPerDay != null) {
      tradesPerDayComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.tradesPerDay)),
      })
    }
    if (f.endTs != null) {
      endTsComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.endTs)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (allowanceComparers.length > 0) {
    subkeys.push({ path: ['Allowance'], comparers: allowanceComparers })
  }
  if (ownerComparers.length > 0) {
    subkeys.push({ path: ['Owner'], comparers: ownerComparers })
  }
  if (agentComparers.length > 0) {
    subkeys.push({ path: ['Agent'], comparers: agentComparers })
  }
  if (budgetComparers.length > 0) {
    subkeys.push({ path: ['Budget'], comparers: budgetComparers })
  }
  if (capPerTradeComparers.length > 0) {
    subkeys.push({ path: ['CapPerTrade'], comparers: capPerTradeComparers })
  }
  if (tradesPerDayComparers.length > 0) {
    subkeys.push({ path: ['TradesPerDay'], comparers: tradesPerDayComparers })
  }
  if (endTsComparers.length > 0) {
    subkeys.push({ path: ['EndTs'], comparers: endTsComparers })
  }
  return subkeys
}

/**
 * Optional filter values for AllowanceRevoked log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type AllowanceRevokedFilters = {
  allowance?: Address | null
  owner?: Address | null
  agent?: Address | null
  refund?: bigint | null
}

export const encodeAllowanceRevokedSubkeys = (filters: AllowanceRevokedFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for AllowanceRevoked; provide a single filter row')
  }
  const allowanceComparers: SolanaValueComparatorJson[] = []
  const ownerComparers: SolanaValueComparatorJson[] = []
  const agentComparers: SolanaValueComparatorJson[] = []
  const refundComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.allowance != null) {
      allowanceComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.allowance)),
      })
    }
    if (f.owner != null) {
      ownerComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.owner)),
      })
    }
    if (f.agent != null) {
      agentComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.agent)),
      })
    }
    if (f.refund != null) {
      refundComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.refund)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (allowanceComparers.length > 0) {
    subkeys.push({ path: ['Allowance'], comparers: allowanceComparers })
  }
  if (ownerComparers.length > 0) {
    subkeys.push({ path: ['Owner'], comparers: ownerComparers })
  }
  if (agentComparers.length > 0) {
    subkeys.push({ path: ['Agent'], comparers: agentComparers })
  }
  if (refundComparers.length > 0) {
    subkeys.push({ path: ['Refund'], comparers: refundComparers })
  }
  return subkeys
}

/**
 * Optional filter values for AllowanceUpdated log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type AllowanceUpdatedFilters = {
  allowance?: Address | null
  owner?: Address | null
  agent?: Address | null
  added?: bigint | null
  budget?: bigint | null
  escrow?: bigint | null
  capPerTrade?: bigint | null
  tradesPerDay?: number | null
  endTs?: bigint | null
}

export const encodeAllowanceUpdatedSubkeys = (filters: AllowanceUpdatedFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for AllowanceUpdated; provide a single filter row')
  }
  const allowanceComparers: SolanaValueComparatorJson[] = []
  const ownerComparers: SolanaValueComparatorJson[] = []
  const agentComparers: SolanaValueComparatorJson[] = []
  const addedComparers: SolanaValueComparatorJson[] = []
  const budgetComparers: SolanaValueComparatorJson[] = []
  const escrowComparers: SolanaValueComparatorJson[] = []
  const capPerTradeComparers: SolanaValueComparatorJson[] = []
  const tradesPerDayComparers: SolanaValueComparatorJson[] = []
  const endTsComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.allowance != null) {
      allowanceComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.allowance)),
      })
    }
    if (f.owner != null) {
      ownerComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.owner)),
      })
    }
    if (f.agent != null) {
      agentComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.agent)),
      })
    }
    if (f.added != null) {
      addedComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.added)),
      })
    }
    if (f.budget != null) {
      budgetComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.budget)),
      })
    }
    if (f.escrow != null) {
      escrowComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.escrow)),
      })
    }
    if (f.capPerTrade != null) {
      capPerTradeComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.capPerTrade)),
      })
    }
    if (f.tradesPerDay != null) {
      tradesPerDayComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.tradesPerDay)),
      })
    }
    if (f.endTs != null) {
      endTsComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.endTs)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (allowanceComparers.length > 0) {
    subkeys.push({ path: ['Allowance'], comparers: allowanceComparers })
  }
  if (ownerComparers.length > 0) {
    subkeys.push({ path: ['Owner'], comparers: ownerComparers })
  }
  if (agentComparers.length > 0) {
    subkeys.push({ path: ['Agent'], comparers: agentComparers })
  }
  if (addedComparers.length > 0) {
    subkeys.push({ path: ['Added'], comparers: addedComparers })
  }
  if (budgetComparers.length > 0) {
    subkeys.push({ path: ['Budget'], comparers: budgetComparers })
  }
  if (escrowComparers.length > 0) {
    subkeys.push({ path: ['Escrow'], comparers: escrowComparers })
  }
  if (capPerTradeComparers.length > 0) {
    subkeys.push({ path: ['CapPerTrade'], comparers: capPerTradeComparers })
  }
  if (tradesPerDayComparers.length > 0) {
    subkeys.push({ path: ['TradesPerDay'], comparers: tradesPerDayComparers })
  }
  if (endTsComparers.length > 0) {
    subkeys.push({ path: ['EndTs'], comparers: endTsComparers })
  }
  return subkeys
}

/**
 * Optional filter values for ApprovalClosed log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type ApprovalClosedFilters = {
  approval?: Address | null
  allowance?: Address | null
}

export const encodeApprovalClosedSubkeys = (filters: ApprovalClosedFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for ApprovalClosed; provide a single filter row')
  }
  const approvalComparers: SolanaValueComparatorJson[] = []
  const allowanceComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.approval != null) {
      approvalComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.approval)),
      })
    }
    if (f.allowance != null) {
      allowanceComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.allowance)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (approvalComparers.length > 0) {
    subkeys.push({ path: ['Approval'], comparers: approvalComparers })
  }
  if (allowanceComparers.length > 0) {
    subkeys.push({ path: ['Allowance'], comparers: allowanceComparers })
  }
  return subkeys
}

/**
 * Optional filter values for ApprovalExecuted log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type ApprovalExecutedFilters = {
  approval?: Address | null
  allowance?: Address | null
  owner?: Address | null
  series?: Address | null
  side?: number | null
  q?: bigint | null
  spent?: bigint | null
  position?: Address | null
}

export const encodeApprovalExecutedSubkeys = (filters: ApprovalExecutedFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for ApprovalExecuted; provide a single filter row')
  }
  const approvalComparers: SolanaValueComparatorJson[] = []
  const allowanceComparers: SolanaValueComparatorJson[] = []
  const ownerComparers: SolanaValueComparatorJson[] = []
  const seriesComparers: SolanaValueComparatorJson[] = []
  const sideComparers: SolanaValueComparatorJson[] = []
  const qComparers: SolanaValueComparatorJson[] = []
  const spentComparers: SolanaValueComparatorJson[] = []
  const positionComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.approval != null) {
      approvalComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.approval)),
      })
    }
    if (f.allowance != null) {
      allowanceComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.allowance)),
      })
    }
    if (f.owner != null) {
      ownerComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.owner)),
      })
    }
    if (f.series != null) {
      seriesComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.series)),
      })
    }
    if (f.side != null) {
      sideComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.side)),
      })
    }
    if (f.q != null) {
      qComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.q)),
      })
    }
    if (f.spent != null) {
      spentComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.spent)),
      })
    }
    if (f.position != null) {
      positionComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.position)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (approvalComparers.length > 0) {
    subkeys.push({ path: ['Approval'], comparers: approvalComparers })
  }
  if (allowanceComparers.length > 0) {
    subkeys.push({ path: ['Allowance'], comparers: allowanceComparers })
  }
  if (ownerComparers.length > 0) {
    subkeys.push({ path: ['Owner'], comparers: ownerComparers })
  }
  if (seriesComparers.length > 0) {
    subkeys.push({ path: ['Series'], comparers: seriesComparers })
  }
  if (sideComparers.length > 0) {
    subkeys.push({ path: ['Side'], comparers: sideComparers })
  }
  if (qComparers.length > 0) {
    subkeys.push({ path: ['Q'], comparers: qComparers })
  }
  if (spentComparers.length > 0) {
    subkeys.push({ path: ['Spent'], comparers: spentComparers })
  }
  if (positionComparers.length > 0) {
    subkeys.push({ path: ['Position'], comparers: positionComparers })
  }
  return subkeys
}

/**
 * Optional filter values for ApprovalRequested log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type ApprovalRequestedFilters = {
  approval?: Address | null
  allowance?: Address | null
  owner?: Address | null
  agent?: Address | null
  series?: Address | null
  side?: number | null
  q?: bigint | null
  maxPrice?: number | null
  expiresTs?: bigint | null
}

export const encodeApprovalRequestedSubkeys = (filters: ApprovalRequestedFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for ApprovalRequested; provide a single filter row')
  }
  const approvalComparers: SolanaValueComparatorJson[] = []
  const allowanceComparers: SolanaValueComparatorJson[] = []
  const ownerComparers: SolanaValueComparatorJson[] = []
  const agentComparers: SolanaValueComparatorJson[] = []
  const seriesComparers: SolanaValueComparatorJson[] = []
  const sideComparers: SolanaValueComparatorJson[] = []
  const qComparers: SolanaValueComparatorJson[] = []
  const maxPriceComparers: SolanaValueComparatorJson[] = []
  const expiresTsComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.approval != null) {
      approvalComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.approval)),
      })
    }
    if (f.allowance != null) {
      allowanceComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.allowance)),
      })
    }
    if (f.owner != null) {
      ownerComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.owner)),
      })
    }
    if (f.agent != null) {
      agentComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.agent)),
      })
    }
    if (f.series != null) {
      seriesComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.series)),
      })
    }
    if (f.side != null) {
      sideComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.side)),
      })
    }
    if (f.q != null) {
      qComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.q)),
      })
    }
    if (f.maxPrice != null) {
      maxPriceComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.maxPrice)),
      })
    }
    if (f.expiresTs != null) {
      expiresTsComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.expiresTs)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (approvalComparers.length > 0) {
    subkeys.push({ path: ['Approval'], comparers: approvalComparers })
  }
  if (allowanceComparers.length > 0) {
    subkeys.push({ path: ['Allowance'], comparers: allowanceComparers })
  }
  if (ownerComparers.length > 0) {
    subkeys.push({ path: ['Owner'], comparers: ownerComparers })
  }
  if (agentComparers.length > 0) {
    subkeys.push({ path: ['Agent'], comparers: agentComparers })
  }
  if (seriesComparers.length > 0) {
    subkeys.push({ path: ['Series'], comparers: seriesComparers })
  }
  if (sideComparers.length > 0) {
    subkeys.push({ path: ['Side'], comparers: sideComparers })
  }
  if (qComparers.length > 0) {
    subkeys.push({ path: ['Q'], comparers: qComparers })
  }
  if (maxPriceComparers.length > 0) {
    subkeys.push({ path: ['MaxPrice'], comparers: maxPriceComparers })
  }
  if (expiresTsComparers.length > 0) {
    subkeys.push({ path: ['ExpiresTs'], comparers: expiresTsComparers })
  }
  return subkeys
}

/**
 * Optional filter values for Claimed log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type ClaimedFilters = {
  series?: Address | null
  position?: Address | null
  payee?: Address | null
  amount?: bigint | null
  owedTotal?: bigint | null
  k?: number | null
}

export const encodeClaimedSubkeys = (filters: ClaimedFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for Claimed; provide a single filter row')
  }
  const seriesComparers: SolanaValueComparatorJson[] = []
  const positionComparers: SolanaValueComparatorJson[] = []
  const payeeComparers: SolanaValueComparatorJson[] = []
  const amountComparers: SolanaValueComparatorJson[] = []
  const owedTotalComparers: SolanaValueComparatorJson[] = []
  const kComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.series != null) {
      seriesComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.series)),
      })
    }
    if (f.position != null) {
      positionComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.position)),
      })
    }
    if (f.payee != null) {
      payeeComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.payee)),
      })
    }
    if (f.amount != null) {
      amountComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.amount)),
      })
    }
    if (f.owedTotal != null) {
      owedTotalComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.owedTotal)),
      })
    }
    if (f.k != null) {
      kComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.k)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (seriesComparers.length > 0) {
    subkeys.push({ path: ['Series'], comparers: seriesComparers })
  }
  if (positionComparers.length > 0) {
    subkeys.push({ path: ['Position'], comparers: positionComparers })
  }
  if (payeeComparers.length > 0) {
    subkeys.push({ path: ['Payee'], comparers: payeeComparers })
  }
  if (amountComparers.length > 0) {
    subkeys.push({ path: ['Amount'], comparers: amountComparers })
  }
  if (owedTotalComparers.length > 0) {
    subkeys.push({ path: ['OwedTotal'], comparers: owedTotalComparers })
  }
  if (kComparers.length > 0) {
    subkeys.push({ path: ['K'], comparers: kComparers })
  }
  return subkeys
}

/**
 * Optional filter values for CreReportReceived log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type CreReportReceivedFilters = {
  gpu?: Address | null
  forwarderState?: Address | null
}

export const encodeCreReportReceivedSubkeys = (filters: CreReportReceivedFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for CreReportReceived; provide a single filter row')
  }
  const gpuComparers: SolanaValueComparatorJson[] = []
  const forwarderStateComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.gpu != null) {
      gpuComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.gpu)),
      })
    }
    if (f.forwarderState != null) {
      forwarderStateComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.forwarderState)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (gpuComparers.length > 0) {
    subkeys.push({ path: ['Gpu'], comparers: gpuComparers })
  }
  if (forwarderStateComparers.length > 0) {
    subkeys.push({ path: ['ForwarderState'], comparers: forwarderStateComparers })
  }
  return subkeys
}

/**
 * Optional filter values for FaucetDripped log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type FaucetDrippedFilters = {
  recipient?: Address | null
  amount?: bigint | null
  lamports?: bigint | null
}

export const encodeFaucetDrippedSubkeys = (filters: FaucetDrippedFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for FaucetDripped; provide a single filter row')
  }
  const recipientComparers: SolanaValueComparatorJson[] = []
  const amountComparers: SolanaValueComparatorJson[] = []
  const lamportsComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.recipient != null) {
      recipientComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.recipient)),
      })
    }
    if (f.amount != null) {
      amountComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.amount)),
      })
    }
    if (f.lamports != null) {
      lamportsComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.lamports)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (recipientComparers.length > 0) {
    subkeys.push({ path: ['Recipient'], comparers: recipientComparers })
  }
  if (amountComparers.length > 0) {
    subkeys.push({ path: ['Amount'], comparers: amountComparers })
  }
  if (lamportsComparers.length > 0) {
    subkeys.push({ path: ['Lamports'], comparers: lamportsComparers })
  }
  return subkeys
}

/**
 * Optional filter values for FaucetParamsSet log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type FaucetParamsSetFilters = {
  dripAmount?: bigint | null
  dripLamports?: bigint | null
  dripPeriodSecs?: number | null
  faucetCapTotal?: bigint | null
}

export const encodeFaucetParamsSetSubkeys = (filters: FaucetParamsSetFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for FaucetParamsSet; provide a single filter row')
  }
  const dripAmountComparers: SolanaValueComparatorJson[] = []
  const dripLamportsComparers: SolanaValueComparatorJson[] = []
  const dripPeriodSecsComparers: SolanaValueComparatorJson[] = []
  const faucetCapTotalComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.dripAmount != null) {
      dripAmountComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.dripAmount)),
      })
    }
    if (f.dripLamports != null) {
      dripLamportsComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.dripLamports)),
      })
    }
    if (f.dripPeriodSecs != null) {
      dripPeriodSecsComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.dripPeriodSecs)),
      })
    }
    if (f.faucetCapTotal != null) {
      faucetCapTotalComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.faucetCapTotal)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (dripAmountComparers.length > 0) {
    subkeys.push({ path: ['DripAmount'], comparers: dripAmountComparers })
  }
  if (dripLamportsComparers.length > 0) {
    subkeys.push({ path: ['DripLamports'], comparers: dripLamportsComparers })
  }
  if (dripPeriodSecsComparers.length > 0) {
    subkeys.push({ path: ['DripPeriodSecs'], comparers: dripPeriodSecsComparers })
  }
  if (faucetCapTotalComparers.length > 0) {
    subkeys.push({ path: ['FaucetCapTotal'], comparers: faucetCapTotalComparers })
  }
  return subkeys
}

/**
 * Optional filter values for FixApplied log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type FixAppliedFilters = {
  series?: Address | null
  k?: number | null
  day?: number | null
  x?: number | null
  c?: number | null
}

export const encodeFixAppliedSubkeys = (filters: FixAppliedFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for FixApplied; provide a single filter row')
  }
  const seriesComparers: SolanaValueComparatorJson[] = []
  const kComparers: SolanaValueComparatorJson[] = []
  const dayComparers: SolanaValueComparatorJson[] = []
  const xComparers: SolanaValueComparatorJson[] = []
  const cComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.series != null) {
      seriesComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.series)),
      })
    }
    if (f.k != null) {
      kComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.k)),
      })
    }
    if (f.day != null) {
      dayComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.day)),
      })
    }
    if (f.x != null) {
      xComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.x)),
      })
    }
    if (f.c != null) {
      cComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.c)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (seriesComparers.length > 0) {
    subkeys.push({ path: ['Series'], comparers: seriesComparers })
  }
  if (kComparers.length > 0) {
    subkeys.push({ path: ['K'], comparers: kComparers })
  }
  if (dayComparers.length > 0) {
    subkeys.push({ path: ['Day'], comparers: dayComparers })
  }
  if (xComparers.length > 0) {
    subkeys.push({ path: ['X'], comparers: xComparers })
  }
  if (cComparers.length > 0) {
    subkeys.push({ path: ['C'], comparers: cComparers })
  }
  return subkeys
}

/**
 * Optional filter values for FixCarried log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type FixCarriedFilters = {
  gpu?: Address | null
  day?: number | null
  value?: number | null
}

export const encodeFixCarriedSubkeys = (filters: FixCarriedFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for FixCarried; provide a single filter row')
  }
  const gpuComparers: SolanaValueComparatorJson[] = []
  const dayComparers: SolanaValueComparatorJson[] = []
  const valueComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.gpu != null) {
      gpuComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.gpu)),
      })
    }
    if (f.day != null) {
      dayComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.day)),
      })
    }
    if (f.value != null) {
      valueComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.value)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (gpuComparers.length > 0) {
    subkeys.push({ path: ['Gpu'], comparers: gpuComparers })
  }
  if (dayComparers.length > 0) {
    subkeys.push({ path: ['Day'], comparers: dayComparers })
  }
  if (valueComparers.length > 0) {
    subkeys.push({ path: ['Value'], comparers: valueComparers })
  }
  return subkeys
}

/**
 * Optional filter values for FixPosted log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type FixPostedFilters = {
  gpu?: Address | null
  day?: number | null
  value?: number | null
  status?: number | null
  flags?: number | null
  n?: number | null
  fresh?: number | null
  heldMask?: number | null
}

export const encodeFixPostedSubkeys = (filters: FixPostedFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for FixPosted; provide a single filter row')
  }
  const gpuComparers: SolanaValueComparatorJson[] = []
  const dayComparers: SolanaValueComparatorJson[] = []
  const valueComparers: SolanaValueComparatorJson[] = []
  const statusComparers: SolanaValueComparatorJson[] = []
  const flagsComparers: SolanaValueComparatorJson[] = []
  const nComparers: SolanaValueComparatorJson[] = []
  const freshComparers: SolanaValueComparatorJson[] = []
  const heldMaskComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.gpu != null) {
      gpuComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.gpu)),
      })
    }
    if (f.day != null) {
      dayComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.day)),
      })
    }
    if (f.value != null) {
      valueComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.value)),
      })
    }
    if (f.status != null) {
      statusComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.status)),
      })
    }
    if (f.flags != null) {
      flagsComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.flags)),
      })
    }
    if (f.n != null) {
      nComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.n)),
      })
    }
    if (f.fresh != null) {
      freshComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.fresh)),
      })
    }
    if (f.heldMask != null) {
      heldMaskComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.heldMask)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (gpuComparers.length > 0) {
    subkeys.push({ path: ['Gpu'], comparers: gpuComparers })
  }
  if (dayComparers.length > 0) {
    subkeys.push({ path: ['Day'], comparers: dayComparers })
  }
  if (valueComparers.length > 0) {
    subkeys.push({ path: ['Value'], comparers: valueComparers })
  }
  if (statusComparers.length > 0) {
    subkeys.push({ path: ['Status'], comparers: statusComparers })
  }
  if (flagsComparers.length > 0) {
    subkeys.push({ path: ['Flags'], comparers: flagsComparers })
  }
  if (nComparers.length > 0) {
    subkeys.push({ path: ['N'], comparers: nComparers })
  }
  if (freshComparers.length > 0) {
    subkeys.push({ path: ['Fresh'], comparers: freshComparers })
  }
  if (heldMaskComparers.length > 0) {
    subkeys.push({ path: ['HeldMask'], comparers: heldMaskComparers })
  }
  return subkeys
}

/**
 * Optional filter values for IntentCancelled log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type IntentCancelledFilters = {
  intent?: Address | null
  owner?: Address | null
  series?: Address | null
  refund?: bigint | null
}

export const encodeIntentCancelledSubkeys = (filters: IntentCancelledFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for IntentCancelled; provide a single filter row')
  }
  const intentComparers: SolanaValueComparatorJson[] = []
  const ownerComparers: SolanaValueComparatorJson[] = []
  const seriesComparers: SolanaValueComparatorJson[] = []
  const refundComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.intent != null) {
      intentComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.intent)),
      })
    }
    if (f.owner != null) {
      ownerComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.owner)),
      })
    }
    if (f.series != null) {
      seriesComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.series)),
      })
    }
    if (f.refund != null) {
      refundComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.refund)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (intentComparers.length > 0) {
    subkeys.push({ path: ['Intent'], comparers: intentComparers })
  }
  if (ownerComparers.length > 0) {
    subkeys.push({ path: ['Owner'], comparers: ownerComparers })
  }
  if (seriesComparers.length > 0) {
    subkeys.push({ path: ['Series'], comparers: seriesComparers })
  }
  if (refundComparers.length > 0) {
    subkeys.push({ path: ['Refund'], comparers: refundComparers })
  }
  return subkeys
}

/**
 * Optional filter values for IntentCreated log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type IntentCreatedFilters = {
  intent?: Address | null
  owner?: Address | null
  series?: Address | null
  side?: number | null
  q?: bigint | null
  triggerKind?: number | null
  triggerValue?: number | null
  maxPrice?: number | null
  expiry?: bigint | null
  createdDay?: number | null
  escrow?: bigint | null
}

export const encodeIntentCreatedSubkeys = (filters: IntentCreatedFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for IntentCreated; provide a single filter row')
  }
  const intentComparers: SolanaValueComparatorJson[] = []
  const ownerComparers: SolanaValueComparatorJson[] = []
  const seriesComparers: SolanaValueComparatorJson[] = []
  const sideComparers: SolanaValueComparatorJson[] = []
  const qComparers: SolanaValueComparatorJson[] = []
  const triggerKindComparers: SolanaValueComparatorJson[] = []
  const triggerValueComparers: SolanaValueComparatorJson[] = []
  const maxPriceComparers: SolanaValueComparatorJson[] = []
  const expiryComparers: SolanaValueComparatorJson[] = []
  const createdDayComparers: SolanaValueComparatorJson[] = []
  const escrowComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.intent != null) {
      intentComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.intent)),
      })
    }
    if (f.owner != null) {
      ownerComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.owner)),
      })
    }
    if (f.series != null) {
      seriesComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.series)),
      })
    }
    if (f.side != null) {
      sideComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.side)),
      })
    }
    if (f.q != null) {
      qComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.q)),
      })
    }
    if (f.triggerKind != null) {
      triggerKindComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.triggerKind)),
      })
    }
    if (f.triggerValue != null) {
      triggerValueComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.triggerValue)),
      })
    }
    if (f.maxPrice != null) {
      maxPriceComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.maxPrice)),
      })
    }
    if (f.expiry != null) {
      expiryComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.expiry)),
      })
    }
    if (f.createdDay != null) {
      createdDayComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.createdDay)),
      })
    }
    if (f.escrow != null) {
      escrowComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.escrow)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (intentComparers.length > 0) {
    subkeys.push({ path: ['Intent'], comparers: intentComparers })
  }
  if (ownerComparers.length > 0) {
    subkeys.push({ path: ['Owner'], comparers: ownerComparers })
  }
  if (seriesComparers.length > 0) {
    subkeys.push({ path: ['Series'], comparers: seriesComparers })
  }
  if (sideComparers.length > 0) {
    subkeys.push({ path: ['Side'], comparers: sideComparers })
  }
  if (qComparers.length > 0) {
    subkeys.push({ path: ['Q'], comparers: qComparers })
  }
  if (triggerKindComparers.length > 0) {
    subkeys.push({ path: ['TriggerKind'], comparers: triggerKindComparers })
  }
  if (triggerValueComparers.length > 0) {
    subkeys.push({ path: ['TriggerValue'], comparers: triggerValueComparers })
  }
  if (maxPriceComparers.length > 0) {
    subkeys.push({ path: ['MaxPrice'], comparers: maxPriceComparers })
  }
  if (expiryComparers.length > 0) {
    subkeys.push({ path: ['Expiry'], comparers: expiryComparers })
  }
  if (createdDayComparers.length > 0) {
    subkeys.push({ path: ['CreatedDay'], comparers: createdDayComparers })
  }
  if (escrowComparers.length > 0) {
    subkeys.push({ path: ['Escrow'], comparers: escrowComparers })
  }
  return subkeys
}

/**
 * Optional filter values for IntentExecuted log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type IntentExecutedFilters = {
  intent?: Address | null
  owner?: Address | null
  series?: Address | null
  executor?: Address | null
  side?: number | null
  position?: Address | null
  fixDay?: number | null
  fixValue?: number | null
  spent?: bigint | null
  q?: bigint | null
  refund?: bigint | null
}

export const encodeIntentExecutedSubkeys = (filters: IntentExecutedFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for IntentExecuted; provide a single filter row')
  }
  const intentComparers: SolanaValueComparatorJson[] = []
  const ownerComparers: SolanaValueComparatorJson[] = []
  const seriesComparers: SolanaValueComparatorJson[] = []
  const executorComparers: SolanaValueComparatorJson[] = []
  const sideComparers: SolanaValueComparatorJson[] = []
  const positionComparers: SolanaValueComparatorJson[] = []
  const fixDayComparers: SolanaValueComparatorJson[] = []
  const fixValueComparers: SolanaValueComparatorJson[] = []
  const spentComparers: SolanaValueComparatorJson[] = []
  const qComparers: SolanaValueComparatorJson[] = []
  const refundComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.intent != null) {
      intentComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.intent)),
      })
    }
    if (f.owner != null) {
      ownerComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.owner)),
      })
    }
    if (f.series != null) {
      seriesComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.series)),
      })
    }
    if (f.executor != null) {
      executorComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.executor)),
      })
    }
    if (f.side != null) {
      sideComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.side)),
      })
    }
    if (f.position != null) {
      positionComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.position)),
      })
    }
    if (f.fixDay != null) {
      fixDayComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.fixDay)),
      })
    }
    if (f.fixValue != null) {
      fixValueComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.fixValue)),
      })
    }
    if (f.spent != null) {
      spentComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.spent)),
      })
    }
    if (f.q != null) {
      qComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.q)),
      })
    }
    if (f.refund != null) {
      refundComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.refund)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (intentComparers.length > 0) {
    subkeys.push({ path: ['Intent'], comparers: intentComparers })
  }
  if (ownerComparers.length > 0) {
    subkeys.push({ path: ['Owner'], comparers: ownerComparers })
  }
  if (seriesComparers.length > 0) {
    subkeys.push({ path: ['Series'], comparers: seriesComparers })
  }
  if (executorComparers.length > 0) {
    subkeys.push({ path: ['Executor'], comparers: executorComparers })
  }
  if (sideComparers.length > 0) {
    subkeys.push({ path: ['Side'], comparers: sideComparers })
  }
  if (positionComparers.length > 0) {
    subkeys.push({ path: ['Position'], comparers: positionComparers })
  }
  if (fixDayComparers.length > 0) {
    subkeys.push({ path: ['FixDay'], comparers: fixDayComparers })
  }
  if (fixValueComparers.length > 0) {
    subkeys.push({ path: ['FixValue'], comparers: fixValueComparers })
  }
  if (spentComparers.length > 0) {
    subkeys.push({ path: ['Spent'], comparers: spentComparers })
  }
  if (qComparers.length > 0) {
    subkeys.push({ path: ['Q'], comparers: qComparers })
  }
  if (refundComparers.length > 0) {
    subkeys.push({ path: ['Refund'], comparers: refundComparers })
  }
  return subkeys
}

/**
 * Optional filter values for IntentExpired log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type IntentExpiredFilters = {
  intent?: Address | null
  owner?: Address | null
  series?: Address | null
  refund?: bigint | null
}

export const encodeIntentExpiredSubkeys = (filters: IntentExpiredFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for IntentExpired; provide a single filter row')
  }
  const intentComparers: SolanaValueComparatorJson[] = []
  const ownerComparers: SolanaValueComparatorJson[] = []
  const seriesComparers: SolanaValueComparatorJson[] = []
  const refundComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.intent != null) {
      intentComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.intent)),
      })
    }
    if (f.owner != null) {
      ownerComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.owner)),
      })
    }
    if (f.series != null) {
      seriesComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.series)),
      })
    }
    if (f.refund != null) {
      refundComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.refund)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (intentComparers.length > 0) {
    subkeys.push({ path: ['Intent'], comparers: intentComparers })
  }
  if (ownerComparers.length > 0) {
    subkeys.push({ path: ['Owner'], comparers: ownerComparers })
  }
  if (seriesComparers.length > 0) {
    subkeys.push({ path: ['Series'], comparers: seriesComparers })
  }
  if (refundComparers.length > 0) {
    subkeys.push({ path: ['Refund'], comparers: refundComparers })
  }
  return subkeys
}

/**
 * Optional filter values for MarketsSet log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type MarketsSetFilters = {
  series?: Address | null
  longMarket?: Address | null
  shortMarket?: Address | null
}

export const encodeMarketsSetSubkeys = (filters: MarketsSetFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for MarketsSet; provide a single filter row')
  }
  const seriesComparers: SolanaValueComparatorJson[] = []
  const longMarketComparers: SolanaValueComparatorJson[] = []
  const shortMarketComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.series != null) {
      seriesComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.series)),
      })
    }
    if (f.longMarket != null) {
      longMarketComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.longMarket)),
      })
    }
    if (f.shortMarket != null) {
      shortMarketComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.shortMarket)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (seriesComparers.length > 0) {
    subkeys.push({ path: ['Series'], comparers: seriesComparers })
  }
  if (longMarketComparers.length > 0) {
    subkeys.push({ path: ['LongMarket'], comparers: longMarketComparers })
  }
  if (shortMarketComparers.length > 0) {
    subkeys.push({ path: ['ShortMarket'], comparers: shortMarketComparers })
  }
  return subkeys
}

/**
 * Optional filter values for PairMinted log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type PairMintedFilters = {
  series?: Address | null
  owner?: Address | null
  q?: bigint | null
  amount?: bigint | null
}

export const encodePairMintedSubkeys = (filters: PairMintedFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for PairMinted; provide a single filter row')
  }
  const seriesComparers: SolanaValueComparatorJson[] = []
  const ownerComparers: SolanaValueComparatorJson[] = []
  const qComparers: SolanaValueComparatorJson[] = []
  const amountComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.series != null) {
      seriesComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.series)),
      })
    }
    if (f.owner != null) {
      ownerComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.owner)),
      })
    }
    if (f.q != null) {
      qComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.q)),
      })
    }
    if (f.amount != null) {
      amountComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.amount)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (seriesComparers.length > 0) {
    subkeys.push({ path: ['Series'], comparers: seriesComparers })
  }
  if (ownerComparers.length > 0) {
    subkeys.push({ path: ['Owner'], comparers: ownerComparers })
  }
  if (qComparers.length > 0) {
    subkeys.push({ path: ['Q'], comparers: qComparers })
  }
  if (amountComparers.length > 0) {
    subkeys.push({ path: ['Amount'], comparers: amountComparers })
  }
  return subkeys
}

/**
 * Optional filter values for PairRedeemed log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type PairRedeemedFilters = {
  series?: Address | null
  owner?: Address | null
  q?: bigint | null
  amount?: bigint | null
}

export const encodePairRedeemedSubkeys = (filters: PairRedeemedFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for PairRedeemed; provide a single filter row')
  }
  const seriesComparers: SolanaValueComparatorJson[] = []
  const ownerComparers: SolanaValueComparatorJson[] = []
  const qComparers: SolanaValueComparatorJson[] = []
  const amountComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.series != null) {
      seriesComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.series)),
      })
    }
    if (f.owner != null) {
      ownerComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.owner)),
      })
    }
    if (f.q != null) {
      qComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.q)),
      })
    }
    if (f.amount != null) {
      amountComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.amount)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (seriesComparers.length > 0) {
    subkeys.push({ path: ['Series'], comparers: seriesComparers })
  }
  if (ownerComparers.length > 0) {
    subkeys.push({ path: ['Owner'], comparers: ownerComparers })
  }
  if (qComparers.length > 0) {
    subkeys.push({ path: ['Q'], comparers: qComparers })
  }
  if (amountComparers.length > 0) {
    subkeys.push({ path: ['Amount'], comparers: amountComparers })
  }
  return subkeys
}

/**
 * Optional filter values for PositionClosed log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type PositionClosedFilters = {
  series?: Address | null
  position?: Address | null
  kind?: number | null
}

export const encodePositionClosedSubkeys = (filters: PositionClosedFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for PositionClosed; provide a single filter row')
  }
  const seriesComparers: SolanaValueComparatorJson[] = []
  const positionComparers: SolanaValueComparatorJson[] = []
  const kindComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.series != null) {
      seriesComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.series)),
      })
    }
    if (f.position != null) {
      positionComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.position)),
      })
    }
    if (f.kind != null) {
      kindComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.kind)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (seriesComparers.length > 0) {
    subkeys.push({ path: ['Series'], comparers: seriesComparers })
  }
  if (positionComparers.length > 0) {
    subkeys.push({ path: ['Position'], comparers: positionComparers })
  }
  if (kindComparers.length > 0) {
    subkeys.push({ path: ['Kind'], comparers: kindComparers })
  }
  return subkeys
}

/**
 * Optional filter values for PositionOpened log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type PositionOpenedFilters = {
  series?: Address | null
  position?: Address | null
  owner?: Address | null
  payee?: Address | null
  side?: number | null
  q?: bigint | null
  paidNow?: bigint | null
}

export const encodePositionOpenedSubkeys = (filters: PositionOpenedFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for PositionOpened; provide a single filter row')
  }
  const seriesComparers: SolanaValueComparatorJson[] = []
  const positionComparers: SolanaValueComparatorJson[] = []
  const ownerComparers: SolanaValueComparatorJson[] = []
  const payeeComparers: SolanaValueComparatorJson[] = []
  const sideComparers: SolanaValueComparatorJson[] = []
  const qComparers: SolanaValueComparatorJson[] = []
  const paidNowComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.series != null) {
      seriesComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.series)),
      })
    }
    if (f.position != null) {
      positionComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.position)),
      })
    }
    if (f.owner != null) {
      ownerComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.owner)),
      })
    }
    if (f.payee != null) {
      payeeComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.payee)),
      })
    }
    if (f.side != null) {
      sideComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.side)),
      })
    }
    if (f.q != null) {
      qComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.q)),
      })
    }
    if (f.paidNow != null) {
      paidNowComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.paidNow)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (seriesComparers.length > 0) {
    subkeys.push({ path: ['Series'], comparers: seriesComparers })
  }
  if (positionComparers.length > 0) {
    subkeys.push({ path: ['Position'], comparers: positionComparers })
  }
  if (ownerComparers.length > 0) {
    subkeys.push({ path: ['Owner'], comparers: ownerComparers })
  }
  if (payeeComparers.length > 0) {
    subkeys.push({ path: ['Payee'], comparers: payeeComparers })
  }
  if (sideComparers.length > 0) {
    subkeys.push({ path: ['Side'], comparers: sideComparers })
  }
  if (qComparers.length > 0) {
    subkeys.push({ path: ['Q'], comparers: qComparers })
  }
  if (paidNowComparers.length > 0) {
    subkeys.push({ path: ['PaidNow'], comparers: paidNowComparers })
  }
  return subkeys
}

/**
 * Optional filter values for SeriesListed log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type SeriesListedFilters = {
  series?: Address | null
  gpu?: Address | null
  month?: number | null
  floor?: number | null
  cap?: number | null
  x0?: number | null
  bandGrade?: number | null
  n?: number | null
  startDay?: number | null
}

export const encodeSeriesListedSubkeys = (filters: SeriesListedFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for SeriesListed; provide a single filter row')
  }
  const seriesComparers: SolanaValueComparatorJson[] = []
  const gpuComparers: SolanaValueComparatorJson[] = []
  const monthComparers: SolanaValueComparatorJson[] = []
  const floorComparers: SolanaValueComparatorJson[] = []
  const capComparers: SolanaValueComparatorJson[] = []
  const x0Comparers: SolanaValueComparatorJson[] = []
  const bandGradeComparers: SolanaValueComparatorJson[] = []
  const nComparers: SolanaValueComparatorJson[] = []
  const startDayComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.series != null) {
      seriesComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.series)),
      })
    }
    if (f.gpu != null) {
      gpuComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.gpu)),
      })
    }
    if (f.month != null) {
      monthComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.month)),
      })
    }
    if (f.floor != null) {
      floorComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.floor)),
      })
    }
    if (f.cap != null) {
      capComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.cap)),
      })
    }
    if (f.x0 != null) {
      x0Comparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.x0)),
      })
    }
    if (f.bandGrade != null) {
      bandGradeComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.bandGrade)),
      })
    }
    if (f.n != null) {
      nComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.n)),
      })
    }
    if (f.startDay != null) {
      startDayComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.startDay)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (seriesComparers.length > 0) {
    subkeys.push({ path: ['Series'], comparers: seriesComparers })
  }
  if (gpuComparers.length > 0) {
    subkeys.push({ path: ['Gpu'], comparers: gpuComparers })
  }
  if (monthComparers.length > 0) {
    subkeys.push({ path: ['Month'], comparers: monthComparers })
  }
  if (floorComparers.length > 0) {
    subkeys.push({ path: ['Floor'], comparers: floorComparers })
  }
  if (capComparers.length > 0) {
    subkeys.push({ path: ['Cap'], comparers: capComparers })
  }
  if (x0Comparers.length > 0) {
    subkeys.push({ path: ['X0'], comparers: x0Comparers })
  }
  if (bandGradeComparers.length > 0) {
    subkeys.push({ path: ['BandGrade'], comparers: bandGradeComparers })
  }
  if (nComparers.length > 0) {
    subkeys.push({ path: ['N'], comparers: nComparers })
  }
  if (startDayComparers.length > 0) {
    subkeys.push({ path: ['StartDay'], comparers: startDayComparers })
  }
  return subkeys
}

/**
 * Optional filter values for SettledTokens log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type SettledTokensFilters = {
  series?: Address | null
  owner?: Address | null
  side?: number | null
  q?: bigint | null
  amount?: bigint | null
}

export const encodeSettledTokensSubkeys = (filters: SettledTokensFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for SettledTokens; provide a single filter row')
  }
  const seriesComparers: SolanaValueComparatorJson[] = []
  const ownerComparers: SolanaValueComparatorJson[] = []
  const sideComparers: SolanaValueComparatorJson[] = []
  const qComparers: SolanaValueComparatorJson[] = []
  const amountComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.series != null) {
      seriesComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.series)),
      })
    }
    if (f.owner != null) {
      ownerComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.owner)),
      })
    }
    if (f.side != null) {
      sideComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.side)),
      })
    }
    if (f.q != null) {
      qComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.q)),
      })
    }
    if (f.amount != null) {
      amountComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.amount)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (seriesComparers.length > 0) {
    subkeys.push({ path: ['Series'], comparers: seriesComparers })
  }
  if (ownerComparers.length > 0) {
    subkeys.push({ path: ['Owner'], comparers: ownerComparers })
  }
  if (sideComparers.length > 0) {
    subkeys.push({ path: ['Side'], comparers: sideComparers })
  }
  if (qComparers.length > 0) {
    subkeys.push({ path: ['Q'], comparers: qComparers })
  }
  if (amountComparers.length > 0) {
    subkeys.push({ path: ['Amount'], comparers: amountComparers })
  }
  return subkeys
}

/**
 * Optional filter values for Unstreamed log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type UnstreamedFilters = {
  series?: Address | null
  position?: Address | null
  owner?: Address | null
  q?: bigint | null
  repaid?: bigint | null
}

export const encodeUnstreamedSubkeys = (filters: UnstreamedFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for Unstreamed; provide a single filter row')
  }
  const seriesComparers: SolanaValueComparatorJson[] = []
  const positionComparers: SolanaValueComparatorJson[] = []
  const ownerComparers: SolanaValueComparatorJson[] = []
  const qComparers: SolanaValueComparatorJson[] = []
  const repaidComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.series != null) {
      seriesComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.series)),
      })
    }
    if (f.position != null) {
      positionComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.position)),
      })
    }
    if (f.owner != null) {
      ownerComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.owner)),
      })
    }
    if (f.q != null) {
      qComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.q)),
      })
    }
    if (f.repaid != null) {
      repaidComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(prepareSubkeyValue(f.repaid)),
      })
    }
  }
  const subkeys: SolanaSubkeyConfigJson[] = []
  if (seriesComparers.length > 0) {
    subkeys.push({ path: ['Series'], comparers: seriesComparers })
  }
  if (positionComparers.length > 0) {
    subkeys.push({ path: ['Position'], comparers: positionComparers })
  }
  if (ownerComparers.length > 0) {
    subkeys.push({ path: ['Owner'], comparers: ownerComparers })
  }
  if (qComparers.length > 0) {
    subkeys.push({ path: ['Q'], comparers: qComparers })
  }
  if (repaidComparers.length > 0) {
    subkeys.push({ path: ['Repaid'], comparers: repaidComparers })
  }
  return subkeys
}

export class Embr {
  readonly programId: Uint8Array

  // The program ID is baked into the IDL, so it defaults to the generated
  // const - unlike EVM bindings where the address is a runtime value.
  constructor(
    private readonly client: SolanaClient,
    programId: string | Uint8Array = EMBR_PROGRAM_ID,
  ) {
    this.programId = typeof programId === 'string' ? solanaAddressToBytes(programId) : programId
  }

  /**
   * Publishes a pre-encoded Borsh payload through the CRE signer to this
   * program's on_report entrypoint via the keystone-forwarder.
   *
   * remainingAccounts must follow the keystone-forwarder account layout:
   *   - Index 0: forwarderState – the forwarder program's state account.
   *   - Index 1: forwarderAuthority – PDA derived from seeds
   *     ["forwarder", forwarderState, receiverProgram] under the forwarder program ID.
   *   - Index 2+: receiver-specific accounts required by the target program.
   *
   * The full account list is hashed (via calculateAccountsHash) into the report.
   * The on-chain forwarder strips indices 0 and 1 before CPI-ing into the
   * receiver, so they must be present and correctly ordered.
   */
  writeReport(
    runtime: Runtime<unknown>,
    payload: Uint8Array,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    const report = runtime
      .report(
        prepareSolanaReportRequest(
          encodeForwarderReport({
            accountHash: calculateAccountsHash(remainingAccounts),
            payload,
          }),
        ),
      )
      .result()

    return this.client
      .writeReport(runtime, {
        remainingAccounts: solanaAccountMetasToJson(remainingAccounts),
        receiver: bytesToHex(this.programId),
        computeConfig,
        report,
      })
      .result()
  }

  /**
   * Publishes a Borsh Vec of pre-encoded element payloads (mirrors Go's
   * WriteReportFromBorshEncodedVec). Each element must already be fully
   * serialized for one Vec item on the wire.
   */
  writeReportFromBorshEncodedVec(
    runtime: Runtime<unknown>,
    elementPayloads: Uint8Array[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, encodeBorshVecU32(elementPayloads), remainingAccounts, computeConfig)
  }

  writeReportFromAgentAllowance(
    runtime: Runtime<unknown>,
    input: AgentAllowance,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(agentAllowanceCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromAgentAllowances(
    runtime: Runtime<unknown>,
    inputs: AgentAllowance[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(agentAllowanceCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromAgentTrade(
    runtime: Runtime<unknown>,
    input: AgentTrade,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(agentTradeCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromAgentTrades(
    runtime: Runtime<unknown>,
    inputs: AgentTrade[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(agentTradeCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromAllowanceCreated(
    runtime: Runtime<unknown>,
    input: AllowanceCreated,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(allowanceCreatedCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromAllowanceCreateds(
    runtime: Runtime<unknown>,
    inputs: AllowanceCreated[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(allowanceCreatedCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromAllowanceRevoked(
    runtime: Runtime<unknown>,
    input: AllowanceRevoked,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(allowanceRevokedCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromAllowanceRevokeds(
    runtime: Runtime<unknown>,
    inputs: AllowanceRevoked[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(allowanceRevokedCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromAllowanceUpdated(
    runtime: Runtime<unknown>,
    input: AllowanceUpdated,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(allowanceUpdatedCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromAllowanceUpdateds(
    runtime: Runtime<unknown>,
    inputs: AllowanceUpdated[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(allowanceUpdatedCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromApproval(
    runtime: Runtime<unknown>,
    input: Approval,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(approvalCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromApprovals(
    runtime: Runtime<unknown>,
    inputs: Approval[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(approvalCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromApprovalClosed(
    runtime: Runtime<unknown>,
    input: ApprovalClosed,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(approvalClosedCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromApprovalCloseds(
    runtime: Runtime<unknown>,
    inputs: ApprovalClosed[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(approvalClosedCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromApprovalExecuted(
    runtime: Runtime<unknown>,
    input: ApprovalExecuted,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(approvalExecutedCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromApprovalExecuteds(
    runtime: Runtime<unknown>,
    inputs: ApprovalExecuted[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(approvalExecutedCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromApprovalRequested(
    runtime: Runtime<unknown>,
    input: ApprovalRequested,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(approvalRequestedCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromApprovalRequesteds(
    runtime: Runtime<unknown>,
    inputs: ApprovalRequested[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(approvalRequestedCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromClaimed(
    runtime: Runtime<unknown>,
    input: Claimed,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(claimedCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromClaimeds(
    runtime: Runtime<unknown>,
    inputs: Claimed[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(claimedCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromConfig(
    runtime: Runtime<unknown>,
    input: Config,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(configCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromConfigs(
    runtime: Runtime<unknown>,
    inputs: Config[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(configCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromFixReport(
    runtime: Runtime<unknown>,
    input: FixReport,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(fixReportCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromFixReports(
    runtime: Runtime<unknown>,
    inputs: FixReport[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(fixReportCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromCreReportReceived(
    runtime: Runtime<unknown>,
    input: CreReportReceived,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(creReportReceivedCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromCreReportReceiveds(
    runtime: Runtime<unknown>,
    inputs: CreReportReceived[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(creReportReceivedCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromExec(
    runtime: Runtime<unknown>,
    input: Exec,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(execCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromExecs(
    runtime: Runtime<unknown>,
    inputs: Exec[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(execCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromFaucetDripped(
    runtime: Runtime<unknown>,
    input: FaucetDripped,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(faucetDrippedCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromFaucetDrippeds(
    runtime: Runtime<unknown>,
    inputs: FaucetDripped[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(faucetDrippedCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromFaucetParamsSet(
    runtime: Runtime<unknown>,
    input: FaucetParamsSet,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(faucetParamsSetCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromFaucetParamsSets(
    runtime: Runtime<unknown>,
    inputs: FaucetParamsSet[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(faucetParamsSetCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromFaucetUser(
    runtime: Runtime<unknown>,
    input: FaucetUser,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(faucetUserCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromFaucetUsers(
    runtime: Runtime<unknown>,
    inputs: FaucetUser[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(faucetUserCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromFix(
    runtime: Runtime<unknown>,
    input: Fix,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(fixCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromFixs(
    runtime: Runtime<unknown>,
    inputs: Fix[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(fixCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromFixApplied(
    runtime: Runtime<unknown>,
    input: FixApplied,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(fixAppliedCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromFixApplieds(
    runtime: Runtime<unknown>,
    inputs: FixApplied[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(fixAppliedCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromFixCarried(
    runtime: Runtime<unknown>,
    input: FixCarried,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(fixCarriedCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromFixCarrieds(
    runtime: Runtime<unknown>,
    inputs: FixCarried[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(fixCarriedCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromFixPosted(
    runtime: Runtime<unknown>,
    input: FixPosted,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(fixPostedCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromFixPosteds(
    runtime: Runtime<unknown>,
    inputs: FixPosted[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(fixPostedCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromGpuIndex(
    runtime: Runtime<unknown>,
    input: GpuIndex,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(gpuIndexCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromGpuIndexs(
    runtime: Runtime<unknown>,
    inputs: GpuIndex[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(gpuIndexCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromInitializeParams(
    runtime: Runtime<unknown>,
    input: InitializeParams,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(initializeParamsCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromInitializeParamss(
    runtime: Runtime<unknown>,
    inputs: InitializeParams[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(initializeParamsCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromIntent(
    runtime: Runtime<unknown>,
    input: Intent,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(intentCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromIntents(
    runtime: Runtime<unknown>,
    inputs: Intent[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(intentCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromIntentCancelled(
    runtime: Runtime<unknown>,
    input: IntentCancelled,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(intentCancelledCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromIntentCancelleds(
    runtime: Runtime<unknown>,
    inputs: IntentCancelled[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(intentCancelledCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromIntentCreated(
    runtime: Runtime<unknown>,
    input: IntentCreated,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(intentCreatedCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromIntentCreateds(
    runtime: Runtime<unknown>,
    inputs: IntentCreated[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(intentCreatedCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromIntentExecuted(
    runtime: Runtime<unknown>,
    input: IntentExecuted,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(intentExecutedCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromIntentExecuteds(
    runtime: Runtime<unknown>,
    inputs: IntentExecuted[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(intentExecutedCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromIntentExpired(
    runtime: Runtime<unknown>,
    input: IntentExpired,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(intentExpiredCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromIntentExpireds(
    runtime: Runtime<unknown>,
    inputs: IntentExpired[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(intentExpiredCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromMarketsSet(
    runtime: Runtime<unknown>,
    input: MarketsSet,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(marketsSetCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromMarketsSets(
    runtime: Runtime<unknown>,
    inputs: MarketsSet[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(marketsSetCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromPairMinted(
    runtime: Runtime<unknown>,
    input: PairMinted,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(pairMintedCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromPairMinteds(
    runtime: Runtime<unknown>,
    inputs: PairMinted[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(pairMintedCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromPairRedeemed(
    runtime: Runtime<unknown>,
    input: PairRedeemed,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(pairRedeemedCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromPairRedeemeds(
    runtime: Runtime<unknown>,
    inputs: PairRedeemed[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(pairRedeemedCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromPosition(
    runtime: Runtime<unknown>,
    input: Position,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(positionCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromPositions(
    runtime: Runtime<unknown>,
    inputs: Position[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(positionCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromPositionClosed(
    runtime: Runtime<unknown>,
    input: PositionClosed,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(positionClosedCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromPositionCloseds(
    runtime: Runtime<unknown>,
    inputs: PositionClosed[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(positionClosedCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromPositionOpened(
    runtime: Runtime<unknown>,
    input: PositionOpened,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(positionOpenedCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromPositionOpeneds(
    runtime: Runtime<unknown>,
    inputs: PositionOpened[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(positionOpenedCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromSeries(
    runtime: Runtime<unknown>,
    input: Series,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(seriesCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromSeriess(
    runtime: Runtime<unknown>,
    inputs: Series[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(seriesCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromSeriesListed(
    runtime: Runtime<unknown>,
    input: SeriesListed,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(seriesListedCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromSeriesListeds(
    runtime: Runtime<unknown>,
    inputs: SeriesListed[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(seriesListedCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromSettledTokens(
    runtime: Runtime<unknown>,
    input: SettledTokens,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(settledTokensCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromSettledTokenss(
    runtime: Runtime<unknown>,
    inputs: SettledTokens[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(settledTokensCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  writeReportFromUnstreamed(
    runtime: Runtime<unknown>,
    input: Unstreamed,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(unstreamedCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromUnstreameds(
    runtime: Runtime<unknown>,
    inputs: Unstreamed[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(unstreamedCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  /**
   * Registers a typed log trigger for AgentTrade events. The trigger
   * output is adapted to the decoded AgentTrade data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerAgentTradeLog(
    filterName: string,
    filters: AgentTradeFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<AgentTrade>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'AgentTrade',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodeAgentTradeSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeAgentTradeEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for AllowanceCreated events. The trigger
   * output is adapted to the decoded AllowanceCreated data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerAllowanceCreatedLog(
    filterName: string,
    filters: AllowanceCreatedFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<AllowanceCreated>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'AllowanceCreated',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodeAllowanceCreatedSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeAllowanceCreatedEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for AllowanceRevoked events. The trigger
   * output is adapted to the decoded AllowanceRevoked data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerAllowanceRevokedLog(
    filterName: string,
    filters: AllowanceRevokedFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<AllowanceRevoked>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'AllowanceRevoked',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodeAllowanceRevokedSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeAllowanceRevokedEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for AllowanceUpdated events. The trigger
   * output is adapted to the decoded AllowanceUpdated data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerAllowanceUpdatedLog(
    filterName: string,
    filters: AllowanceUpdatedFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<AllowanceUpdated>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'AllowanceUpdated',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodeAllowanceUpdatedSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeAllowanceUpdatedEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for ApprovalClosed events. The trigger
   * output is adapted to the decoded ApprovalClosed data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerApprovalClosedLog(
    filterName: string,
    filters: ApprovalClosedFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<ApprovalClosed>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'ApprovalClosed',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodeApprovalClosedSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeApprovalClosedEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for ApprovalExecuted events. The trigger
   * output is adapted to the decoded ApprovalExecuted data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerApprovalExecutedLog(
    filterName: string,
    filters: ApprovalExecutedFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<ApprovalExecuted>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'ApprovalExecuted',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodeApprovalExecutedSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeApprovalExecutedEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for ApprovalRequested events. The trigger
   * output is adapted to the decoded ApprovalRequested data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerApprovalRequestedLog(
    filterName: string,
    filters: ApprovalRequestedFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<ApprovalRequested>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'ApprovalRequested',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodeApprovalRequestedSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeApprovalRequestedEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for Claimed events. The trigger
   * output is adapted to the decoded Claimed data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerClaimedLog(
    filterName: string,
    filters: ClaimedFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<Claimed>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'Claimed',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodeClaimedSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeClaimedEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for CreReportReceived events. The trigger
   * output is adapted to the decoded CreReportReceived data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerCreReportReceivedLog(
    filterName: string,
    filters: CreReportReceivedFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<CreReportReceived>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'CreReportReceived',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodeCreReportReceivedSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeCreReportReceivedEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for FaucetDripped events. The trigger
   * output is adapted to the decoded FaucetDripped data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerFaucetDrippedLog(
    filterName: string,
    filters: FaucetDrippedFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<FaucetDripped>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'FaucetDripped',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodeFaucetDrippedSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeFaucetDrippedEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for FaucetParamsSet events. The trigger
   * output is adapted to the decoded FaucetParamsSet data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerFaucetParamsSetLog(
    filterName: string,
    filters: FaucetParamsSetFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<FaucetParamsSet>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'FaucetParamsSet',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodeFaucetParamsSetSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeFaucetParamsSetEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for FixApplied events. The trigger
   * output is adapted to the decoded FixApplied data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerFixAppliedLog(
    filterName: string,
    filters: FixAppliedFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<FixApplied>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'FixApplied',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodeFixAppliedSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeFixAppliedEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for FixCarried events. The trigger
   * output is adapted to the decoded FixCarried data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerFixCarriedLog(
    filterName: string,
    filters: FixCarriedFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<FixCarried>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'FixCarried',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodeFixCarriedSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeFixCarriedEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for FixPosted events. The trigger
   * output is adapted to the decoded FixPosted data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerFixPostedLog(
    filterName: string,
    filters: FixPostedFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<FixPosted>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'FixPosted',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodeFixPostedSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeFixPostedEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for IntentCancelled events. The trigger
   * output is adapted to the decoded IntentCancelled data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerIntentCancelledLog(
    filterName: string,
    filters: IntentCancelledFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<IntentCancelled>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'IntentCancelled',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodeIntentCancelledSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeIntentCancelledEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for IntentCreated events. The trigger
   * output is adapted to the decoded IntentCreated data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerIntentCreatedLog(
    filterName: string,
    filters: IntentCreatedFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<IntentCreated>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'IntentCreated',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodeIntentCreatedSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeIntentCreatedEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for IntentExecuted events. The trigger
   * output is adapted to the decoded IntentExecuted data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerIntentExecutedLog(
    filterName: string,
    filters: IntentExecutedFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<IntentExecuted>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'IntentExecuted',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodeIntentExecutedSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeIntentExecutedEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for IntentExpired events. The trigger
   * output is adapted to the decoded IntentExpired data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerIntentExpiredLog(
    filterName: string,
    filters: IntentExpiredFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<IntentExpired>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'IntentExpired',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodeIntentExpiredSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeIntentExpiredEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for MarketsSet events. The trigger
   * output is adapted to the decoded MarketsSet data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerMarketsSetLog(
    filterName: string,
    filters: MarketsSetFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<MarketsSet>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'MarketsSet',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodeMarketsSetSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeMarketsSetEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for PairMinted events. The trigger
   * output is adapted to the decoded PairMinted data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerPairMintedLog(
    filterName: string,
    filters: PairMintedFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<PairMinted>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'PairMinted',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodePairMintedSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodePairMintedEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for PairRedeemed events. The trigger
   * output is adapted to the decoded PairRedeemed data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerPairRedeemedLog(
    filterName: string,
    filters: PairRedeemedFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<PairRedeemed>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'PairRedeemed',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodePairRedeemedSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodePairRedeemedEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for PositionClosed events. The trigger
   * output is adapted to the decoded PositionClosed data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerPositionClosedLog(
    filterName: string,
    filters: PositionClosedFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<PositionClosed>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'PositionClosed',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodePositionClosedSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodePositionClosedEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for PositionOpened events. The trigger
   * output is adapted to the decoded PositionOpened data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerPositionOpenedLog(
    filterName: string,
    filters: PositionOpenedFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<PositionOpened>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'PositionOpened',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodePositionOpenedSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodePositionOpenedEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for SeriesListed events. The trigger
   * output is adapted to the decoded SeriesListed data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerSeriesListedLog(
    filterName: string,
    filters: SeriesListedFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<SeriesListed>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'SeriesListed',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodeSeriesListedSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeSeriesListedEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for SettledTokens events. The trigger
   * output is adapted to the decoded SettledTokens data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerSettledTokensLog(
    filterName: string,
    filters: SettledTokensFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<SettledTokens>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'SettledTokens',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodeSettledTokensSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeSettledTokensEvent(log.data),
    }))
  }

  /**
   * Registers a typed log trigger for Unstreamed events. The trigger
   * output is adapted to the decoded Unstreamed data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerUnstreamedLog(
    filterName: string,
    filters: UnstreamedFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<Unstreamed>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'Unstreamed',
      contractIdlJson: EMBR_IDL_BASE64,
      subkeys: encodeUnstreamedSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeUnstreamedEvent(log.data),
    }))
  }
}
