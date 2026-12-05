// Code generated - DO NOT EDIT.
import {
  getArrayCodec,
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

export const CRE_RECEIVER_PROGRAM_ID = '8DqKWo8ihN85eKCWXMK9M3evbWS1yoohTRy33oPXs3G5'

export const CRE_RECEIVER_IDL = {"address":"8DqKWo8ihN85eKCWXMK9M3evbWS1yoohTRy33oPXs3G5","metadata":{"name":"cre_receiver","version":"0.1.0","spec":"0.1.0","description":"embr P1 prototype: receives Chainlink CRE reports from the Solana forwarder"},"instructions":[{"name":"init_fix","docs":["Admin: create the storage PDA for one gpu_id. Must exist before a report","arrives, because the forwarder never passes a signer that could pay rent."],"discriminator":[242,59,68,86,12,6,242,2],"accounts":[{"name":"admin","writable":true,"signer":true,"relations":["config"]},{"name":"config","pda":{"seeds":[{"kind":"const","value":[99,102,103]}]}},{"name":"fix","writable":true,"pda":{"seeds":[{"kind":"const","value":[102,105,120]},{"kind":"arg","path":"gpu_id"}]}},{"name":"system_program","address":"11111111111111111111111111111111"}],"args":[{"name":"gpu_id","type":{"array":["u8",8]}}]},{"name":"initialize","docs":["Creates the config PDA. `forwarder_authority` is the PDA the forwarder","signs with for THIS program (derive it off-chain from the forwarder","program id + forwarder state). Zero owner/name = do not check."],"discriminator":[175,175,109,31,13,152,155,237],"accounts":[{"name":"admin","writable":true,"signer":true},{"name":"config","writable":true,"pda":{"seeds":[{"kind":"const","value":[99,102,103]}]}},{"name":"system_program","address":"11111111111111111111111111111111"}],"args":[{"name":"forwarder_authority","type":"pubkey"},{"name":"workflow_owner","type":{"array":["u8",20]}},{"name":"workflow_name","type":{"array":["u8",10]}},{"name":"transmitter","type":"pubkey"}]},{"name":"on_report","docs":["Called by the forwarder through CPI."],"discriminator":[214,173,18,221,173,148,151,208],"accounts":[{"name":"state"},{"name":"forwarder_authority","docs":["PDA of the forwarder program, signed via invoke_signed."],"signer":true},{"name":"config","pda":{"seeds":[{"kind":"const","value":[99,102,103]}]}},{"name":"fix","writable":true,"pda":{"seeds":[{"kind":"const","value":[102,105,120]},{"kind":"account","path":"fix.gpu_id","account":"Fix"}]}},{"name":"instructions","address":"Sysvar1nstructions1111111111111111111111111"}],"args":[{"name":"metadata","type":"bytes"},{"name":"report","type":"bytes"}]},{"name":"set_expect","docs":["Admin: change the accepted forwarder authority and workflow identity."],"discriminator":[58,27,123,181,252,44,28,72],"accounts":[{"name":"admin","signer":true,"relations":["config"]},{"name":"config","writable":true,"pda":{"seeds":[{"kind":"const","value":[99,102,103]}]}}],"args":[{"name":"forwarder_authority","type":"pubkey"},{"name":"workflow_owner","type":{"array":["u8",20]}},{"name":"workflow_name","type":{"array":["u8",10]}},{"name":"transmitter","type":"pubkey"}]}],"accounts":[{"name":"Config","discriminator":[155,12,170,224,30,250,204,130]},{"name":"Fix","discriminator":[64,162,55,151,49,109,154,20]}],"events":[{"name":"ReportStored","discriminator":[190,24,184,50,213,51,23,5]}],"errors":[{"code":6000,"name":"WrongForwarder","msg":"forwarder_authority is not the configured forwarder PDA"},{"code":6001,"name":"BadMetadata","msg":"metadata shorter than 62 bytes"},{"code":6002,"name":"WrongWorkflowOwner","msg":"workflow owner mismatch"},{"code":6003,"name":"NameNeedsOwner","msg":"workflow name check requires an owner check"},{"code":6004,"name":"WrongWorkflowName","msg":"workflow name mismatch"},{"code":6005,"name":"BadReport","msg":"report payload could not be decoded"},{"code":6006,"name":"WrongGpu","msg":"report gpu_id does not match the fix account"},{"code":6007,"name":"WrongTransmitter","msg":"configured transmitter did not sign the forwarder instruction"}],"types":[{"name":"Config","type":{"kind":"struct","fields":[{"name":"admin","type":"pubkey"},{"name":"forwarder_authority","type":"pubkey"},{"name":"workflow_owner","type":{"array":["u8",20]}},{"name":"workflow_name","type":{"array":["u8",10]}},{"name":"transmitter","type":"pubkey"},{"name":"bump","type":"u8"}]}},{"name":"Fix","type":{"kind":"struct","fields":[{"name":"gpu_id","type":{"array":["u8",8]}},{"name":"day","type":"u32"},{"name":"n","type":"u8"},{"name":"values","type":{"array":["u32",16]}},{"name":"evidence_hash","type":{"array":["u8",32]}},{"name":"workflow_cid","type":{"array":["u8",32]}},{"name":"workflow_name","type":{"array":["u8",10]}},{"name":"workflow_owner","type":{"array":["u8",20]}},{"name":"report_id","type":{"array":["u8",2]}},{"name":"metadata_len","type":"u16"},{"name":"count","type":"u32"},{"name":"posted_ts","type":"i64"},{"name":"posted_slot","type":"u64"},{"name":"bump","type":"u8"}]}},{"name":"FixReport","docs":["The report payload the workflow Borsh-encodes (same shape embr::on_report uses)."],"type":{"kind":"struct","fields":[{"name":"gpu_id","type":{"array":["u8",8]}},{"name":"day","type":"u32"},{"name":"values","type":{"vec":"u32"}},{"name":"evidence_hash","type":{"array":["u8",32]}}]}},{"name":"ReportStored","docs":["Also keeps FixReport in the IDL so `cre generate-bindings solana` emits","`writeReportFromFixReport`."],"type":{"kind":"struct","fields":[{"name":"forwarder_authority","type":"pubkey"},{"name":"forwarder_state","type":"pubkey"},{"name":"workflow_cid","type":{"array":["u8",32]}},{"name":"workflow_name","type":{"array":["u8",10]}},{"name":"workflow_owner","type":{"array":["u8",20]}},{"name":"report_id","type":{"array":["u8",2]}},{"name":"report","type":{"defined":{"name":"FixReport"}}}]}}]} as const

// Base64 of the compact IDL JSON, passed to log triggers as contractIdlJson.
const CRE_RECEIVER_IDL_BASE64 = 'eyJhZGRyZXNzIjoiOERxS1dvOGloTjg1ZUtDV1hNSzlNM2V2YldTMXlvb2hUUnkzM29QWHMzRzUiLCJtZXRhZGF0YSI6eyJuYW1lIjoiY3JlX3JlY2VpdmVyIiwidmVyc2lvbiI6IjAuMS4wIiwic3BlYyI6IjAuMS4wIiwiZGVzY3JpcHRpb24iOiJlbWJyIFAxIHByb3RvdHlwZTogcmVjZWl2ZXMgQ2hhaW5saW5rIENSRSByZXBvcnRzIGZyb20gdGhlIFNvbGFuYSBmb3J3YXJkZXIifSwiaW5zdHJ1Y3Rpb25zIjpbeyJuYW1lIjoiaW5pdF9maXgiLCJkb2NzIjpbIkFkbWluOiBjcmVhdGUgdGhlIHN0b3JhZ2UgUERBIGZvciBvbmUgZ3B1X2lkLiBNdXN0IGV4aXN0IGJlZm9yZSBhIHJlcG9ydCIsImFycml2ZXMsIGJlY2F1c2UgdGhlIGZvcndhcmRlciBuZXZlciBwYXNzZXMgYSBzaWduZXIgdGhhdCBjb3VsZCBwYXkgcmVudC4iXSwiZGlzY3JpbWluYXRvciI6WzI0Miw1OSw2OCw4NiwxMiw2LDI0MiwyXSwiYWNjb3VudHMiOlt7Im5hbWUiOiJhZG1pbiIsIndyaXRhYmxlIjp0cnVlLCJzaWduZXIiOnRydWUsInJlbGF0aW9ucyI6WyJjb25maWciXX0seyJuYW1lIjoiY29uZmlnIiwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6Wzk5LDEwMiwxMDNdfV19fSx7Im5hbWUiOiJmaXgiLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6WzEwMiwxMDUsMTIwXX0seyJraW5kIjoiYXJnIiwicGF0aCI6ImdwdV9pZCJ9XX19LHsibmFtZSI6InN5c3RlbV9wcm9ncmFtIiwiYWRkcmVzcyI6IjExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExIn1dLCJhcmdzIjpbeyJuYW1lIjoiZ3B1X2lkIiwidHlwZSI6eyJhcnJheSI6WyJ1OCIsOF19fV19LHsibmFtZSI6ImluaXRpYWxpemUiLCJkb2NzIjpbIkNyZWF0ZXMgdGhlIGNvbmZpZyBQREEuIGBmb3J3YXJkZXJfYXV0aG9yaXR5YCBpcyB0aGUgUERBIHRoZSBmb3J3YXJkZXIiLCJzaWducyB3aXRoIGZvciBUSElTIHByb2dyYW0gKGRlcml2ZSBpdCBvZmYtY2hhaW4gZnJvbSB0aGUgZm9yd2FyZGVyIiwicHJvZ3JhbSBpZCArIGZvcndhcmRlciBzdGF0ZSkuIFplcm8gb3duZXIvbmFtZSA9IGRvIG5vdCBjaGVjay4iXSwiZGlzY3JpbWluYXRvciI6WzE3NSwxNzUsMTA5LDMxLDEzLDE1MiwxNTUsMjM3XSwiYWNjb3VudHMiOlt7Im5hbWUiOiJhZG1pbiIsIndyaXRhYmxlIjp0cnVlLCJzaWduZXIiOnRydWV9LHsibmFtZSI6ImNvbmZpZyIsIndyaXRhYmxlIjp0cnVlLCJwZGEiOnsic2VlZHMiOlt7ImtpbmQiOiJjb25zdCIsInZhbHVlIjpbOTksMTAyLDEwM119XX19LHsibmFtZSI6InN5c3RlbV9wcm9ncmFtIiwiYWRkcmVzcyI6IjExMTExMTExMTExMTExMTExMTExMTExMTExMTExMTExIn1dLCJhcmdzIjpbeyJuYW1lIjoiZm9yd2FyZGVyX2F1dGhvcml0eSIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJ3b3JrZmxvd19vd25lciIsInR5cGUiOnsiYXJyYXkiOlsidTgiLDIwXX19LHsibmFtZSI6IndvcmtmbG93X25hbWUiLCJ0eXBlIjp7ImFycmF5IjpbInU4IiwxMF19fSx7Im5hbWUiOiJ0cmFuc21pdHRlciIsInR5cGUiOiJwdWJrZXkifV19LHsibmFtZSI6Im9uX3JlcG9ydCIsImRvY3MiOlsiQ2FsbGVkIGJ5IHRoZSBmb3J3YXJkZXIgdGhyb3VnaCBDUEkuIl0sImRpc2NyaW1pbmF0b3IiOlsyMTQsMTczLDE4LDIyMSwxNzMsMTQ4LDE1MSwyMDhdLCJhY2NvdW50cyI6W3sibmFtZSI6InN0YXRlIn0seyJuYW1lIjoiZm9yd2FyZGVyX2F1dGhvcml0eSIsImRvY3MiOlsiUERBIG9mIHRoZSBmb3J3YXJkZXIgcHJvZ3JhbSwgc2lnbmVkIHZpYSBpbnZva2Vfc2lnbmVkLiJdLCJzaWduZXIiOnRydWV9LHsibmFtZSI6ImNvbmZpZyIsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOls5OSwxMDIsMTAzXX1dfX0seyJuYW1lIjoiZml4Iiwid3JpdGFibGUiOnRydWUsInBkYSI6eyJzZWVkcyI6W3sia2luZCI6ImNvbnN0IiwidmFsdWUiOlsxMDIsMTA1LDEyMF19LHsia2luZCI6ImFjY291bnQiLCJwYXRoIjoiZml4LmdwdV9pZCIsImFjY291bnQiOiJGaXgifV19fSx7Im5hbWUiOiJpbnN0cnVjdGlvbnMiLCJhZGRyZXNzIjoiU3lzdmFyMW5zdHJ1Y3Rpb25zMTExMTExMTExMTExMTExMTExMTExMTExMSJ9XSwiYXJncyI6W3sibmFtZSI6Im1ldGFkYXRhIiwidHlwZSI6ImJ5dGVzIn0seyJuYW1lIjoicmVwb3J0IiwidHlwZSI6ImJ5dGVzIn1dfSx7Im5hbWUiOiJzZXRfZXhwZWN0IiwiZG9jcyI6WyJBZG1pbjogY2hhbmdlIHRoZSBhY2NlcHRlZCBmb3J3YXJkZXIgYXV0aG9yaXR5IGFuZCB3b3JrZmxvdyBpZGVudGl0eS4iXSwiZGlzY3JpbWluYXRvciI6WzU4LDI3LDEyMywxODEsMjUyLDQ0LDI4LDcyXSwiYWNjb3VudHMiOlt7Im5hbWUiOiJhZG1pbiIsInNpZ25lciI6dHJ1ZSwicmVsYXRpb25zIjpbImNvbmZpZyJdfSx7Im5hbWUiOiJjb25maWciLCJ3cml0YWJsZSI6dHJ1ZSwicGRhIjp7InNlZWRzIjpbeyJraW5kIjoiY29uc3QiLCJ2YWx1ZSI6Wzk5LDEwMiwxMDNdfV19fV0sImFyZ3MiOlt7Im5hbWUiOiJmb3J3YXJkZXJfYXV0aG9yaXR5IiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6IndvcmtmbG93X293bmVyIiwidHlwZSI6eyJhcnJheSI6WyJ1OCIsMjBdfX0seyJuYW1lIjoid29ya2Zsb3dfbmFtZSIsInR5cGUiOnsiYXJyYXkiOlsidTgiLDEwXX19LHsibmFtZSI6InRyYW5zbWl0dGVyIiwidHlwZSI6InB1YmtleSJ9XX1dLCJhY2NvdW50cyI6W3sibmFtZSI6IkNvbmZpZyIsImRpc2NyaW1pbmF0b3IiOlsxNTUsMTIsMTcwLDIyNCwzMCwyNTAsMjA0LDEzMF19LHsibmFtZSI6IkZpeCIsImRpc2NyaW1pbmF0b3IiOls2NCwxNjIsNTUsMTUxLDQ5LDEwOSwxNTQsMjBdfV0sImV2ZW50cyI6W3sibmFtZSI6IlJlcG9ydFN0b3JlZCIsImRpc2NyaW1pbmF0b3IiOlsxOTAsMjQsMTg0LDUwLDIxMyw1MSwyMyw1XX1dLCJlcnJvcnMiOlt7ImNvZGUiOjYwMDAsIm5hbWUiOiJXcm9uZ0ZvcndhcmRlciIsIm1zZyI6ImZvcndhcmRlcl9hdXRob3JpdHkgaXMgbm90IHRoZSBjb25maWd1cmVkIGZvcndhcmRlciBQREEifSx7ImNvZGUiOjYwMDEsIm5hbWUiOiJCYWRNZXRhZGF0YSIsIm1zZyI6Im1ldGFkYXRhIHNob3J0ZXIgdGhhbiA2MiBieXRlcyJ9LHsiY29kZSI6NjAwMiwibmFtZSI6Ildyb25nV29ya2Zsb3dPd25lciIsIm1zZyI6IndvcmtmbG93IG93bmVyIG1pc21hdGNoIn0seyJjb2RlIjo2MDAzLCJuYW1lIjoiTmFtZU5lZWRzT3duZXIiLCJtc2ciOiJ3b3JrZmxvdyBuYW1lIGNoZWNrIHJlcXVpcmVzIGFuIG93bmVyIGNoZWNrIn0seyJjb2RlIjo2MDA0LCJuYW1lIjoiV3JvbmdXb3JrZmxvd05hbWUiLCJtc2ciOiJ3b3JrZmxvdyBuYW1lIG1pc21hdGNoIn0seyJjb2RlIjo2MDA1LCJuYW1lIjoiQmFkUmVwb3J0IiwibXNnIjoicmVwb3J0IHBheWxvYWQgY291bGQgbm90IGJlIGRlY29kZWQifSx7ImNvZGUiOjYwMDYsIm5hbWUiOiJXcm9uZ0dwdSIsIm1zZyI6InJlcG9ydCBncHVfaWQgZG9lcyBub3QgbWF0Y2ggdGhlIGZpeCBhY2NvdW50In0seyJjb2RlIjo2MDA3LCJuYW1lIjoiV3JvbmdUcmFuc21pdHRlciIsIm1zZyI6ImNvbmZpZ3VyZWQgdHJhbnNtaXR0ZXIgZGlkIG5vdCBzaWduIHRoZSBmb3J3YXJkZXIgaW5zdHJ1Y3Rpb24ifV0sInR5cGVzIjpbeyJuYW1lIjoiQ29uZmlnIiwidHlwZSI6eyJraW5kIjoic3RydWN0IiwiZmllbGRzIjpbeyJuYW1lIjoiYWRtaW4iLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoiZm9yd2FyZGVyX2F1dGhvcml0eSIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJ3b3JrZmxvd19vd25lciIsInR5cGUiOnsiYXJyYXkiOlsidTgiLDIwXX19LHsibmFtZSI6IndvcmtmbG93X25hbWUiLCJ0eXBlIjp7ImFycmF5IjpbInU4IiwxMF19fSx7Im5hbWUiOiJ0cmFuc21pdHRlciIsInR5cGUiOiJwdWJrZXkifSx7Im5hbWUiOiJidW1wIiwidHlwZSI6InU4In1dfX0seyJuYW1lIjoiRml4IiwidHlwZSI6eyJraW5kIjoic3RydWN0IiwiZmllbGRzIjpbeyJuYW1lIjoiZ3B1X2lkIiwidHlwZSI6eyJhcnJheSI6WyJ1OCIsOF19fSx7Im5hbWUiOiJkYXkiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoibiIsInR5cGUiOiJ1OCJ9LHsibmFtZSI6InZhbHVlcyIsInR5cGUiOnsiYXJyYXkiOlsidTMyIiwxNl19fSx7Im5hbWUiOiJldmlkZW5jZV9oYXNoIiwidHlwZSI6eyJhcnJheSI6WyJ1OCIsMzJdfX0seyJuYW1lIjoid29ya2Zsb3dfY2lkIiwidHlwZSI6eyJhcnJheSI6WyJ1OCIsMzJdfX0seyJuYW1lIjoid29ya2Zsb3dfbmFtZSIsInR5cGUiOnsiYXJyYXkiOlsidTgiLDEwXX19LHsibmFtZSI6IndvcmtmbG93X293bmVyIiwidHlwZSI6eyJhcnJheSI6WyJ1OCIsMjBdfX0seyJuYW1lIjoicmVwb3J0X2lkIiwidHlwZSI6eyJhcnJheSI6WyJ1OCIsMl19fSx7Im5hbWUiOiJtZXRhZGF0YV9sZW4iLCJ0eXBlIjoidTE2In0seyJuYW1lIjoiY291bnQiLCJ0eXBlIjoidTMyIn0seyJuYW1lIjoicG9zdGVkX3RzIiwidHlwZSI6Imk2NCJ9LHsibmFtZSI6InBvc3RlZF9zbG90IiwidHlwZSI6InU2NCJ9LHsibmFtZSI6ImJ1bXAiLCJ0eXBlIjoidTgifV19fSx7Im5hbWUiOiJGaXhSZXBvcnQiLCJkb2NzIjpbIlRoZSByZXBvcnQgcGF5bG9hZCB0aGUgd29ya2Zsb3cgQm9yc2gtZW5jb2RlcyAoc2FtZSBzaGFwZSBlbWJyOjpvbl9yZXBvcnQgdXNlcykuIl0sInR5cGUiOnsia2luZCI6InN0cnVjdCIsImZpZWxkcyI6W3sibmFtZSI6ImdwdV9pZCIsInR5cGUiOnsiYXJyYXkiOlsidTgiLDhdfX0seyJuYW1lIjoiZGF5IiwidHlwZSI6InUzMiJ9LHsibmFtZSI6InZhbHVlcyIsInR5cGUiOnsidmVjIjoidTMyIn19LHsibmFtZSI6ImV2aWRlbmNlX2hhc2giLCJ0eXBlIjp7ImFycmF5IjpbInU4IiwzMl19fV19fSx7Im5hbWUiOiJSZXBvcnRTdG9yZWQiLCJkb2NzIjpbIkFsc28ga2VlcHMgRml4UmVwb3J0IGluIHRoZSBJREwgc28gYGNyZSBnZW5lcmF0ZS1iaW5kaW5ncyBzb2xhbmFgIGVtaXRzIiwiYHdyaXRlUmVwb3J0RnJvbUZpeFJlcG9ydGAuIl0sInR5cGUiOnsia2luZCI6InN0cnVjdCIsImZpZWxkcyI6W3sibmFtZSI6ImZvcndhcmRlcl9hdXRob3JpdHkiLCJ0eXBlIjoicHVia2V5In0seyJuYW1lIjoiZm9yd2FyZGVyX3N0YXRlIiwidHlwZSI6InB1YmtleSJ9LHsibmFtZSI6IndvcmtmbG93X2NpZCIsInR5cGUiOnsiYXJyYXkiOlsidTgiLDMyXX19LHsibmFtZSI6IndvcmtmbG93X25hbWUiLCJ0eXBlIjp7ImFycmF5IjpbInU4IiwxMF19fSx7Im5hbWUiOiJ3b3JrZmxvd19vd25lciIsInR5cGUiOnsiYXJyYXkiOlsidTgiLDIwXX19LHsibmFtZSI6InJlcG9ydF9pZCIsInR5cGUiOnsiYXJyYXkiOlsidTgiLDJdfX0seyJuYW1lIjoicmVwb3J0IiwidHlwZSI6eyJkZWZpbmVkIjp7Im5hbWUiOiJGaXhSZXBvcnQifX19XX19XX0='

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

export type Config = {
  admin: Address
  forwarderAuthority: Address
  workflowOwner: number[]
  workflowName: number[]
  transmitter: Address
  bump: number
}

export const configCodec = getStructCodec([
  ['admin', getAddressCodec()],
  ['forwarderAuthority', getAddressCodec()],
  ['workflowOwner', getArrayCodec(getU8Codec(), { size: 20 })],
  ['workflowName', getArrayCodec(getU8Codec(), { size: 10 })],
  ['transmitter', getAddressCodec()],
  ['bump', getU8Codec()],
])

export type Fix = {
  gpuId: number[]
  day: number
  n: number
  values: number[]
  evidenceHash: number[]
  workflowCid: number[]
  workflowName: number[]
  workflowOwner: number[]
  reportId: number[]
  metadataLen: number
  count: number
  postedTs: bigint
  postedSlot: bigint
  bump: number
}

export const fixCodec = getStructCodec([
  ['gpuId', getArrayCodec(getU8Codec(), { size: 8 })],
  ['day', getU32Codec()],
  ['n', getU8Codec()],
  ['values', getArrayCodec(getU32Codec(), { size: 16 })],
  ['evidenceHash', getArrayCodec(getU8Codec(), { size: 32 })],
  ['workflowCid', getArrayCodec(getU8Codec(), { size: 32 })],
  ['workflowName', getArrayCodec(getU8Codec(), { size: 10 })],
  ['workflowOwner', getArrayCodec(getU8Codec(), { size: 20 })],
  ['reportId', getArrayCodec(getU8Codec(), { size: 2 })],
  ['metadataLen', getU16Codec()],
  ['count', getU32Codec()],
  ['postedTs', getI64Codec()],
  ['postedSlot', getU64Codec()],
  ['bump', getU8Codec()],
])

export type FixReport = {
  gpuId: number[]
  day: number
  values: number[]
  evidenceHash: number[]
}

export const fixReportCodec = getStructCodec([
  ['gpuId', getArrayCodec(getU8Codec(), { size: 8 })],
  ['day', getU32Codec()],
  ['values', getArrayCodec(getU32Codec(), { size: getU32Codec() })],
  ['evidenceHash', getArrayCodec(getU8Codec(), { size: 32 })],
])

export type ReportStored = {
  forwarderAuthority: Address
  forwarderState: Address
  workflowCid: number[]
  workflowName: number[]
  workflowOwner: number[]
  reportId: number[]
  report: FixReport
}

export const reportStoredCodec = getStructCodec([
  ['forwarderAuthority', getAddressCodec()],
  ['forwarderState', getAddressCodec()],
  ['workflowCid', getArrayCodec(getU8Codec(), { size: 32 })],
  ['workflowName', getArrayCodec(getU8Codec(), { size: 10 })],
  ['workflowOwner', getArrayCodec(getU8Codec(), { size: 20 })],
  ['reportId', getArrayCodec(getU8Codec(), { size: 2 })],
  ['report', fixReportCodec],
])

export const ACCOUNT_CONFIG_DISCRIMINATOR = new Uint8Array([155, 12, 170, 224, 30, 250, 204, 130])

/**
 * Decodes raw Config account data (with its 8-byte discriminator) into Config.
 * Pure helper - there is no read capability; obtain the account bytes elsewhere.
 */
export const decodeConfigAccount = (data: Uint8Array): Config =>
  configCodec.decode(expectDiscriminator('account Config', ACCOUNT_CONFIG_DISCRIMINATOR, data)) as Config

export const ACCOUNT_FIX_DISCRIMINATOR = new Uint8Array([64, 162, 55, 151, 49, 109, 154, 20])

/**
 * Decodes raw Fix account data (with its 8-byte discriminator) into Fix.
 * Pure helper - there is no read capability; obtain the account bytes elsewhere.
 */
export const decodeFixAccount = (data: Uint8Array): Fix =>
  fixCodec.decode(expectDiscriminator('account Fix', ACCOUNT_FIX_DISCRIMINATOR, data)) as Fix

export const EVENT_REPORT_STORED_DISCRIMINATOR = new Uint8Array([190, 24, 184, 50, 213, 51, 23, 5])

/**
 * Decodes raw ReportStored event data (with its 8-byte discriminator) into ReportStored.
 */
export const decodeReportStoredEvent = (data: Uint8Array): ReportStored =>
  reportStoredCodec.decode(expectDiscriminator('event ReportStored', EVENT_REPORT_STORED_DISCRIMINATOR, data)) as ReportStored

export const parseAnyAccount = (data: Uint8Array): Config | Fix => {
  const disc = data.subarray(0, DISCRIMINATOR_SIZE)
  const matches = (expected: Uint8Array) => expected.every((b, i) => disc[i] === b)
  if (matches(ACCOUNT_CONFIG_DISCRIMINATOR)) return decodeConfigAccount(data)
  if (matches(ACCOUNT_FIX_DISCRIMINATOR)) return decodeFixAccount(data)
  throw new Error(`unknown account discriminator: [${Array.from(disc).join(', ')}]`)
}

export const parseAnyEvent = (data: Uint8Array): ReportStored => {
  const disc = data.subarray(0, DISCRIMINATOR_SIZE)
  const matches = (expected: Uint8Array) => expected.every((b, i) => disc[i] === b)
  if (matches(EVENT_REPORT_STORED_DISCRIMINATOR)) return decodeReportStoredEvent(data)
  throw new Error(`unknown event discriminator: [${Array.from(disc).join(', ')}]`)
}

/**
 * Optional filter values for ReportStored log triggers. Set fields in one row to
 * AND those predicates. Multiple rows are OR alternatives, but current trigger
 * configuration supports only a single row. Leave unset for wildcard. Only top-level
 * scalar fields with supported subkey encodings are auto-filterable - nested
 * structs, vecs, arrays, bool, u128, and i128 need a manual SubkeyConfig.
 */
export type ReportStoredFilters = {
  forwarderAuthority?: Address | null
  forwarderState?: Address | null
}

export const encodeReportStoredSubkeys = (filters: ReportStoredFilters[]): SolanaSubkeyConfigJson[] => {
  if (filters.length > 1) {
    throw new Error('multiple filter rows are not supported for ReportStored; provide a single filter row')
  }
  const forwarderAuthorityComparers: SolanaValueComparatorJson[] = []
  const forwarderStateComparers: SolanaValueComparatorJson[] = []
  for (const f of filters) {
    if (f.forwarderAuthority != null) {
      forwarderAuthorityComparers.push({
        operator: 'COMPARISON_OPERATOR_EQ',
        value: bytesToBase64(solanaAddressToBytes(f.forwarderAuthority)),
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
  if (forwarderAuthorityComparers.length > 0) {
    subkeys.push({ path: ['ForwarderAuthority'], comparers: forwarderAuthorityComparers })
  }
  if (forwarderStateComparers.length > 0) {
    subkeys.push({ path: ['ForwarderState'], comparers: forwarderStateComparers })
  }
  return subkeys
}

export class CreReceiver {
  readonly programId: Uint8Array

  // The program ID is baked into the IDL, so it defaults to the generated
  // const - unlike EVM bindings where the address is a runtime value.
  constructor(
    private readonly client: SolanaClient,
    programId: string | Uint8Array = CRE_RECEIVER_PROGRAM_ID,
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

  writeReportFromReportStored(
    runtime: Runtime<unknown>,
    input: ReportStored,
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReport(runtime, new Uint8Array(reportStoredCodec.encode(input)), remainingAccounts, computeConfig)
  }

  writeReportFromReportStoreds(
    runtime: Runtime<unknown>,
    inputs: ReportStored[],
    remainingAccounts: SolanaAccountMeta[],
    computeConfig?: SolanaComputeConfig,
  ) {
    return this.writeReportFromBorshEncodedVec(
      runtime,
      inputs.map((input) => new Uint8Array(reportStoredCodec.encode(input))),
      remainingAccounts,
      computeConfig,
    )
  }

  /**
   * Registers a typed log trigger for ReportStored events. The trigger
   * output is adapted to the decoded ReportStored data alongside the raw log.
   * Pass opts.cpi for events emitted via Anchor's emit_cpi!.
   */
  logTriggerReportStoredLog(
    filterName: string,
    filters: ReportStoredFilters[] = [],
    opts?: SolanaLogTriggerOptions,
  ): Trigger<SolanaLog, SolanaDecodedLog<ReportStored>> {
    const config: SolanaFilterLogTriggerRequestJson = {
      name: filterName,
      address: bytesToBase64(this.programId),
      eventName: 'ReportStored',
      contractIdlJson: CRE_RECEIVER_IDL_BASE64,
      subkeys: encodeReportStoredSubkeys(filters),
    }
    if (opts?.cpi) {
      config.cpiFilterConfig = anchorCPILogTriggerConfig(this.programId)
    }
    return adaptTrigger(this.client.logTrigger(config), (log) => ({
      log,
      data: decodeReportStoredEvent(log.data),
    }))
  }
}
