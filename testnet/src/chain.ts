// Acesso à testnet: contas descartáveis, envio de transações e registro do que foi publicado.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import {
  Address, Asset, BASE_FEE, Horizon, Keypair, Networks, Operation, TransactionBuilder,
  contract, hash, rpc, xdr,
} from "@stellar/stellar-sdk";

export const RPC_URL = "https://soroban-testnet.stellar.org";
export const PASSPHRASE = Networks.TESTNET;
export const server = new rpc.Server(RPC_URL);
export const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");

/** Unidade de 7 casas decimais usada pelos ativos clássicos. */
export const units = (n: number): bigint => BigInt(Math.round(n * 1e7));

export const ROLES = ["admin", "issuer", "lender", "borrower", "liquidator", "oracle"] as const;
export type Role = (typeof ROLES)[number];
export type Accounts = Record<Role, Keypair>;

const root = new URL("../", import.meta.url);
const KEYS_FILE = new URL(".keys/testnet.json", root);
const DEPLOY_FILE = new URL("deployments/testnet.json", root);

export async function loadAccounts(): Promise<Accounts> {
  const secrets: Partial<Record<Role, string>> =
    existsSync(KEYS_FILE) ? JSON.parse(readFileSync(KEYS_FILE, "utf8")) : {};
  for (const role of ROLES) secrets[role] ??= Keypair.random().secret();
  mkdirSync(new URL(".", KEYS_FILE), { recursive: true });
  writeFileSync(KEYS_FILE, JSON.stringify(secrets, null, 2), { mode: 0o600 });
  const accounts = Object.fromEntries(
    ROLES.map((r) => [r, Keypair.fromSecret(secrets[r]!)]),
  ) as Accounts;
  await Promise.all(ROLES.map((r) => fundIfMissing(accounts[r].publicKey())));
  return accounts;
}

async function fundIfMissing(id: string): Promise<void> {
  try {
    await horizon.loadAccount(id);
  } catch {
    await horizon.friendbot(id).call();
  }
}

export interface Deployment {
  network: "testnet";
  contracts: Record<string, string>;
  wasm: Record<string, string>;
  pools: PoolRecord[];
}
export interface PoolRecord {
  id: string;
  createdAt: string;
  txs: Record<string, string>;
}

export function readDeployment(): Deployment {
  if (!existsSync(DEPLOY_FILE)) return { network: "testnet", contracts: {}, wasm: {}, pools: [] };
  return JSON.parse(readFileSync(DEPLOY_FILE, "utf8")) as Deployment;
}
export function writeDeployment(d: Deployment): void {
  writeFileSync(DEPLOY_FILE, JSON.stringify(d, null, 2) + "\n");
}

const clientOptions = (signer: Keypair) => ({
  rpcUrl: RPC_URL,
  networkPassphrase: PASSPHRASE,
  publicKey: signer.publicKey(),
  ...contract.basicNodeSigner(signer, PASSPHRASE),
});

type Method = (args?: object) => Promise<contract.AssembledTransaction<unknown>>;

/** Chama um método, assina com `signer` e devolve o resultado e o hash. */
export async function invoke<T = unknown>(
  signer: Keypair, contractId: string, method: string, args?: object,
): Promise<{ result: T; hash: string }> {
  const client = await contract.Client.from({ contractId, ...clientOptions(signer) });
  const fn = (client as unknown as Record<string, Method>)[method];
  if (!fn) throw new Error(`${contractId} não tem o método ${method}`);
  const tx = await fn(args);
  const sent = await tx.signAndSend();
  return { result: sent.result as T, hash: sent.sendTransactionResponse?.hash ?? "" };
}

/** Lê sem enviar transação. */
export async function read<T = unknown>(
  reader: Keypair, contractId: string, method: string, args?: object,
): Promise<T> {
  const client = await contract.Client.from({ contractId, ...clientOptions(reader) });
  const fn = (client as unknown as Record<string, Method>)[method];
  if (!fn) throw new Error(`${contractId} não tem o método ${method}`);
  return (await fn(args)).result as T;
}

/** Publica uma instância de um wasm que já está na rede. */
export async function deployFromHash(
  deployer: Keypair, wasmHash: string, salt: Buffer, args: object | null,
): Promise<string> {
  const tx = await contract.Client.deploy(args as never, {
    ...clientOptions(deployer), wasmHash: Buffer.from(wasmHash, "hex"), salt,
  });
  const { result } = await tx.signAndSend();
  return result.options.contractId;
}

/** Endereço que `deployFromHash` vai gerar, conhecido antes da publicação. */
export function futureContractId(deployer: string, salt: Buffer): string {
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(Buffer.from(PASSPHRASE)),
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({
          address: Address.fromString(deployer).toScAddress(), salt,
        }),
      ),
    }),
  );
  return Address.contract(hash(preimage.toXDR())).toString();
}

export async function classic(
  source: Keypair, ops: xdr.Operation[], cosigners: Keypair[] = [],
): Promise<string> {
  const account = await horizon.loadAccount(source.publicKey());
  const builder = new TransactionBuilder(account, {
    fee: String(Number(BASE_FEE) * 10), networkPassphrase: PASSPHRASE,
  });
  for (const op of ops) builder.addOperation(op);
  const tx = builder.setTimeout(60).build();
  tx.sign(source, ...cosigners);
  return (await horizon.submitTransaction(tx)).hash;
}

/** Publica o SAC do ativo, se ainda não existir, e devolve o endereço. */
export async function deploySac(source: Keypair, asset: Asset): Promise<string> {
  const id = asset.contractId(PASSPHRASE);
  try {
    await server.getContractData(id, xdr.ScVal.scvLedgerKeyContractInstance());
    return id;
  } catch {
    const account = await server.getAccount(source.publicKey());
    const tx = new TransactionBuilder(account, { fee: "1000000", networkPassphrase: PASSPHRASE })
      .addOperation(Operation.createStellarAssetContract({ asset }))
      .setTimeout(60).build();
    const ready = await server.prepareTransaction(tx);
    ready.sign(source);
    const sent = await server.sendTransaction(ready);
    const done = await server.pollTransaction(sent.hash, { attempts: 30 });
    if (done.status !== "SUCCESS") throw new Error(`SAC de ${asset.getCode()}: ${done.status}`);
    return id;
  }
}
