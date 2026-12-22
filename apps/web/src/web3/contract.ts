import {
  BrowserProvider,
  Contract,
  EventLog,
  JsonRpcProvider,
  Interface,
  type TransactionReceipt,
  type ContractTransactionResponse,
  type DeferredTopicFilter,
} from "ethers";
import fundoraAbi from "../contracts/abi.json";
import { CampaignStatus, type Campaign, type DonationRecord } from "../types/fundora";
import { getDeployedContract, getNetworkConfig } from "./config";
import { formatEth } from "../utils/format";
import { getEthereumProvider, readConnectedWallet } from "./wallet";

interface RawCampaignStruct {
  id: bigint;
  creator: string;
  title: string;
  description: string;
  category: string;
  imageUrl: string;
  goal: bigint;
  deadline: bigint;
  totalRaised: bigint;
  balance: bigint;
  status: bigint;
}

const readProviderCache = new Map<number, JsonRpcProvider>();
const blockTimestampCache = new Map<string, number>();
const fundoraInterface = new Interface(fundoraAbi);

const RPC_CONCURRENCY = 5;

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) {
    return [];
  }
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      results[current] = await worker(items[current]!);
    }
  });

  await Promise.all(runners);
  return results;
}

function isNetworkFailure(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const err = error as { code?: unknown; message?: unknown };
  const msg = typeof err.message === "string" ? err.message.toLowerCase() : "";
  return (
    err.code === "NETWORK_ERROR" ||
    err.code === "TIMEOUT" ||
    msg.includes("econnrefused") ||
    msg.includes("failed to fetch") ||
    msg.includes("could not detect network") ||
    msg.includes("429") ||
    msg.includes("too many requests")
  );
}

function getReadProvider(chainId: number): JsonRpcProvider {
  const cached = readProviderCache.get(chainId);
  if (cached) {
    return cached;
  }

  const net = getNetworkConfig(chainId);
  if (!net) {
    throw new Error(`Jaringan ${chainId} tidak dikonfigurasi.`);
  }

  const provider = new JsonRpcProvider(net.rpcUrl, chainId, {
    staticNetwork: true,
    cacheTimeout: 0,
  });
  readProviderCache.set(chainId, provider);
  return provider;
}

function getReadOnlyContract(chainId: number): {
  contract: Contract;
  provider: JsonRpcProvider;
  deployBlock: number;
} {
  const deployed = getDeployedContract(chainId);
  if (!deployed) {
    throw new Error(`Kontrak Fundora belum di-deploy pada chainId ${chainId}.`);
  }
  const provider = getReadProvider(chainId);
  const contract = new Contract(deployed.address, fundoraAbi, provider);
  return { contract, provider, deployBlock: deployed.deployBlock };
}

async function getWritableContract(
  expectedChainId: number,
  account: string,
  requiredValueWei = 0n,
): Promise<Contract> {
  const ethereum = getEthereumProvider();
  if (!ethereum) {
    throw new Error("MetaMask belum terpasang di browser Anda.");
  }

  const deployed = getDeployedContract(expectedChainId);
  if (!deployed) {
    throw new Error("Kontrak Fundora tidak tersedia pada jaringan yang dipilih.");
  }

  const browserProvider = new BrowserProvider(ethereum);
  const network = await browserProvider.getNetwork();
  if (Number(network.chainId) !== expectedChainId) {
    throw new Error("Jaringan MetaMask tidak sesuai. Silakan pindah jaringan terlebih dahulu.");
  }

  const wallet = await readConnectedWallet();
  if (wallet.chainId !== expectedChainId || wallet.account !== account) {
    throw new Error("Akun atau jaringan MetaMask telah berubah. Periksa kembali kampanye Anda.");
  }
  const signer = await browserProvider.getSigner(account);

  // Guard against restarted local Hardhat nodes (empty contract) and insufficient ETH before signing
  const [contractCode, signerBalance] = await Promise.all([
    browserProvider.getCode(deployed.address),
    browserProvider.getBalance(signer.address),
  ]);

  if (contractCode === "0x") {
    throw new Error(
      "Kontrak Fundora belum ditemukan pada alamat deployment di jaringan MetaMask.",
    );
  }

  if (signerBalance === 0n) {
    throw new Error(
      "Saldo ETH di wallet Anda 0 ETH pada jaringan ini. Impor akun uji Hardhat ke MetaMask (atau isi Sepolia ETH) untuk membayar gas.",
    );
  }

  if (requiredValueWei > 0n && signerBalance <= requiredValueWei) {
    throw new Error(
      `Saldo ETH di wallet Anda (${formatEth(signerBalance)} ETH) tidak mencukupi untuk nominal ${formatEth(requiredValueWei)} ETH beserta biaya gas.`,
    );
  }

  return new Contract(deployed.address, fundoraAbi, signer);
}

/**
 * Queries contract logs in adaptive block chunks to avoid RPC eth_getLogs range limits
 * on public Sepolia / Alchemy / Infura endpoints.
 */
async function queryFilterChunked(
  contract: Contract,
  provider: JsonRpcProvider,
  filter: DeferredTopicFilter,
  startBlock: number,
): Promise<EventLog[]> {
  const latestBlock = await provider.getBlockNumber();
  const safeStart = Math.max(0, startBlock);
  if (safeStart > latestBlock) {
    return [];
  }

  const collected: EventLog[] = [];
  let cursor = safeStart;
  let chunkSize = 40_000;
  const minChunkSize = 1;
  const maxChunks = 80;
  let chunksProcessed = 0;

  while (cursor <= latestBlock) {
    if (chunksProcessed >= maxChunks) {
      throw new Error("Rentang blok log terlalu besar untuk dimuat oleh server RPC.");
    }
    const toBlock = Math.min(latestBlock, cursor + chunkSize - 1);
    try {
      const logs = await contract.queryFilter(filter, cursor, toBlock);
      for (const log of logs) {
        if (log instanceof EventLog) {
          collected.push(log);
        }
      }
      cursor = toBlock + 1;
      chunksProcessed++;
    } catch (error: unknown) {
      if (!isNetworkFailure(error) && chunkSize > minChunkSize) {
        if (toBlock === cursor) throw error;
        chunkSize = Math.max(minChunkSize, Math.floor((toBlock - cursor + 1) / 2));
        continue;
      }
      throw error;
    }
  }

  return collected;
}

// Solidity strings are byte sequences. Ethers may defer a decoding error until field access.
function readMetadata(raw: RawCampaignStruct, key: "title" | "description" | "category" | "imageUrl", fallback: string): string {
  try {
    return raw[key];
  } catch {
    return fallback;
  }
}

function mapCampaign(raw: RawCampaignStruct): Campaign {
  return {
    id: raw.id,
    creator: raw.creator,
    title: readMetadata(raw, "title", "Judul tidak terbaca"),
    description: readMetadata(raw, "description", "Deskripsi tidak terbaca."),
    category: readMetadata(raw, "category", "other"),
    imageUrl: readMetadata(raw, "imageUrl", ""),
    goal: raw.goal,
    deadline: raw.deadline,
    totalRaised: raw.totalRaised,
    balance: raw.balance,
    status: Number(raw.status) as CampaignStatus,
  };
}

export async function fetchWalletBalance(chainId: number, address: string): Promise<bigint> {
  const provider = getReadProvider(chainId);
  return provider.getBalance(address);
}

export async function fetchAllCampaigns(chainId: number): Promise<{
  campaigns: Campaign[];
  chainTimestamp: number;
}> {
  const { contract, provider } = getReadOnlyContract(chainId);
  const latestBlock = await provider.getBlock("latest");
  if (!latestBlock) throw new Error("Blok terbaru belum tersedia.");
  const atBlock = { blockTag: latestBlock.number };
  const totalCount = await contract.getFunction("campaignCount")(atBlock) as bigint;

  const pageSize = 50n;
  const campaigns: Campaign[] = [];

  for (let offset = 0n; offset < totalCount; offset += pageSize) {
    const batch = (await contract.getFunction("getCampaigns")(
      offset,
      pageSize,
      atBlock,
    )) as RawCampaignStruct[];
    for (const item of batch) {
      campaigns.push(mapCampaign(item));
    }
  }

  // Sort newest campaign first for display
  campaigns.sort((a, b) => (b.id > a.id ? 1 : b.id < a.id ? -1 : 0));

  return {
    campaigns,
    chainTimestamp: latestBlock.timestamp,
  };
}

export async function fetchCampaignById(
  chainId: number,
  campaignId: bigint,
): Promise<{ campaign: Campaign; chainTimestamp: number }> {
  const { contract, provider } = getReadOnlyContract(chainId);
  const latestBlock = await provider.getBlock("latest");
  if (!latestBlock) throw new Error("Blok terbaru belum tersedia.");
  const raw = await contract.getFunction("getCampaign")(campaignId, {
    blockTag: latestBlock.number,
  }) as RawCampaignStruct;

  return {
    campaign: mapCampaign(raw),
    chainTimestamp: latestBlock.timestamp,
  };
}

export async function fetchDonationOf(
  chainId: number,
  campaignId: bigint,
  donorAddress: string,
): Promise<bigint> {
  const { contract } = getReadOnlyContract(chainId);
  return (await contract.getFunction("donationOf")(campaignId, donorAddress)) as bigint;
}

export async function fetchCampaignDonationHistory(
  chainId: number,
  campaignId: bigint,
): Promise<DonationRecord[]> {
  const { contract, provider, deployBlock } = getReadOnlyContract(chainId);
  const filter = contract.filters.Donated!(campaignId);
  const logs = await queryFilterChunked(contract, provider, filter, deployBlock);

  const records: DonationRecord[] = [];
  const uniqueBlocks = new Set<number>();

  for (const log of logs) {
    uniqueBlocks.add(log.blockNumber);
    records.push({
      campaignId: log.args[0] as bigint,
      donor: log.args[1] as string,
      amount: log.args[2] as bigint,
      totalRaised: log.args[3] as bigint,
      blockNumber: log.blockNumber,
      logIndex: log.index,
      txHash: log.transactionHash,
    });
  }

  // Fetch block timestamps with bounded concurrency and per-block caching to avoid RPC 429 limits
  const blockMap = new Map<number, number>();
  const missingBlocks: number[] = [];
  for (const blockNum of uniqueBlocks) {
    const cachedTs = blockTimestampCache.get(`${chainId}:${blockNum}`);
    if (cachedTs !== undefined) {
      blockMap.set(blockNum, cachedTs);
    } else {
      missingBlocks.push(blockNum);
    }
  }

  await mapWithConcurrency(missingBlocks, RPC_CONCURRENCY, async (blockNum) => {
    try {
      const block = await provider.getBlock(blockNum);
      if (block) {
        blockTimestampCache.set(`${chainId}:${blockNum}`, block.timestamp);
        blockMap.set(blockNum, block.timestamp);
      }
    } catch {
      // Leave timestamp undefined if RPC omits block
    }
  });

  for (const rec of records) {
    rec.timestamp = blockMap.get(rec.blockNumber);
  }

  // Newest donation first (blockNumber desc, then logIndex desc)
  records.sort((a, b) => b.blockNumber - a.blockNumber || b.logIndex - a.logIndex);
  return records;
}

export interface UserDonationSummary {
  campaign: Campaign;
  totalDonatedHistorical: bigint;
  refundableBalance: bigint;
}

export async function fetchUserDonationsSummary(
  chainId: number,
  donorAddress: string,
  allCampaigns: Campaign[],
): Promise<{ items: UserDonationSummary[]; logsDegraded: boolean }> {
  if (allCampaigns.length === 0) {
    return { items: [], logsDegraded: false };
  }

  const { contract, provider, deployBlock } = getReadOnlyContract(chainId);
  const historicalByCampaign = new Map<string, bigint>();
  let logsDegraded = false;

  try {
    const filter = contract.filters.Donated!(null, donorAddress);
    const logs = await queryFilterChunked(contract, provider, filter, deployBlock);
    for (const log of logs) {
      const idKey = (log.args[0] as bigint).toString();
      const amount = log.args[2] as bigint;
      historicalByCampaign.set(idKey, (historicalByCampaign.get(idKey) ?? 0n) + amount);
    }
  } catch {
    logsDegraded = true;
  }

  // Always verify on-chain donationOf across all campaigns when count is small (<= 30) or logs degraded
  // so newly confirmed donations never vanish if a public RPC's log index lags behind latest block.
  const summaries: UserDonationSummary[] = [];
  const candidates =
    logsDegraded || allCampaigns.length <= 30
      ? allCampaigns
      : allCampaigns.filter((campaign) => historicalByCampaign.has(campaign.id.toString()));
  await mapWithConcurrency(candidates, RPC_CONCURRENCY, async (campaign) => {
    const idKey = campaign.id.toString();
    const historical = historicalByCampaign.get(idKey) ?? 0n;
    const refundableBalance = await fetchDonationOf(chainId, campaign.id, donorAddress);

    if (historical > 0n || refundableBalance > 0n) {
      summaries.push({
        campaign,
        totalDonatedHistorical: historical > refundableBalance ? historical : refundableBalance,
        refundableBalance,
      });
    }
  });

  summaries.sort((a, b) =>
    b.campaign.id > a.campaign.id ? 1 : b.campaign.id < a.campaign.id ? -1 : 0,
  );
  return { items: summaries, logsDegraded };
}

export function createdCampaignId(receipt: TransactionReceipt, chainId: number): bigint | null {
  const address = getDeployedContract(chainId)?.address.toLowerCase();
  if (!address) return null;
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== address) continue;
    try {
      const parsed = fundoraInterface.parseLog(log);
      if (parsed?.name === "CampaignCreated") return parsed.args[0] as bigint;
    } catch {
      // Ignore unparseable or unrelated log entries
    }
  }
  return null;
}

export async function sendCreateCampaignTx(
  chainId: number,
  account: string,
  params: {
    title: string;
    description: string;
    category: string;
    imageUrl: string;
    goalWei: bigint;
    durationDays: bigint;
  },
): Promise<ContractTransactionResponse> {
  const contract = await getWritableContract(chainId, account);
  return contract.getFunction("createCampaign")(
    params.title, params.description, params.category, params.imageUrl,
    params.goalWei, params.durationDays, { chainId },
  );
}

export async function sendDonateTx(
  chainId: number,
  account: string,
  campaignId: bigint,
  amountWei: bigint,
): Promise<ContractTransactionResponse> {
  const contract = await getWritableContract(chainId, account, amountWei);
  return (await contract.getFunction("donate")(campaignId, {
    chainId,
    value: amountWei,
  })) as ContractTransactionResponse;
}

export async function sendWithdrawTx(
  chainId: number,
  account: string,
  campaignId: bigint,
): Promise<ContractTransactionResponse> {
  const contract = await getWritableContract(chainId, account);
  return (await contract.getFunction("withdraw")(campaignId, { chainId })) as ContractTransactionResponse;
}

export async function sendRefundTx(
  chainId: number,
  account: string,
  campaignId: bigint,
): Promise<ContractTransactionResponse> {
  const contract = await getWritableContract(chainId, account);
  return (await contract.getFunction("refund")(campaignId, { chainId })) as ContractTransactionResponse;
}

export async function sendCancelCampaignTx(
  chainId: number,
  account: string,
  campaignId: bigint,
): Promise<ContractTransactionResponse> {
  const contract = await getWritableContract(chainId, account);
  return (await contract.getFunction("cancelCampaign")(campaignId, { chainId })) as ContractTransactionResponse;
}
