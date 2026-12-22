import { artifacts, ethers, network } from "hardhat";
import fs from "node:fs";
import path from "node:path";

interface DeployedAddressEntry {
  address: string;
  deployBlock: number;
}

type AddressBook = Record<string, DeployedAddressEntry>;

function readAddressBook(file: string): AddressBook {
  if (!fs.existsSync(file)) return {};
  const book: unknown = JSON.parse(fs.readFileSync(file, "utf-8"));
  if (!book || typeof book !== "object" || Array.isArray(book)) {
    throw new Error("Invalid deployment address book: expected a chain ID map.");
  }
  for (const [id, entry] of Object.entries(book as AddressBook)) {
    if (!/^\d+$/.test(id) || !entry || !ethers.isAddress(entry.address) ||
        !Number.isSafeInteger(entry.deployBlock) || entry.deployBlock < 0) {
      throw new Error(`Invalid deployment entry for chain ${id}.`);
    }
  }
  return book as AddressBook;
}

function writeJson(file: string, value: unknown): void {
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, "utf-8");
  fs.renameSync(temporary, file);
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error: unknown) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    // EPERM means the process exists but belongs to another user; ESRCH means no such process
    return code === "EPERM";
  }
}

function acquireDeployLock(lockPath: string): void {
  try {
    fs.writeFileSync(lockPath, `${process.pid}\n`, { flag: "wx" });
    return;
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException | null)?.code !== "EEXIST") {
      throw error;
    }
  }

  // Lock already exists: check whether the owning PID is still alive or stale (e.g. after Ctrl+C / crash)
  let existingPid = 0;
  try {
    existingPid = Number.parseInt(fs.readFileSync(lockPath, "utf-8").trim(), 10);
  } catch {
    existingPid = 0;
  }

  if (isProcessAlive(existingPid)) {
    throw new Error(
      `Another deployment process (PID ${existingPid}) is already running. Wait for it to finish before deploying again.`,
    );
  }

  // Reclaim stale lock file
  fs.rmSync(lockPath, { force: true });
  fs.writeFileSync(lockPath, `${process.pid}\n`, { flag: "wx" });
}

async function main(): Promise<void> {
  const webContractsDir = path.resolve(__dirname, "../../../apps/web/src/contracts");
  fs.mkdirSync(webContractsDir, { recursive: true });
  const addressesPath = path.join(webContractsDir, "addresses.json");
  const lock = path.join(webContractsDir, ".deploy.lock");
  acquireDeployLock(lock);
  try {
    await deployAndExport(webContractsDir, addressesPath, readAddressBook(addressesPath));
  } finally {
    fs.rmSync(lock, { force: true });
  }
}

async function deployAndExport(webContractsDir: string, addressesPath: string, addressBook: AddressBook): Promise<void> {
  const signers = await ethers.getSigners();
  const deployer = signers[0];
  if (!deployer) {
    throw new Error(
      `No deployer account configured for network "${network.name}". Set DEPLOYER_PRIVATE_KEY in packages/contracts/.env.`,
    );
  }

  const networkInfo = await ethers.provider.getNetwork();
  const chainId = networkInfo.chainId.toString();
  const balance = await ethers.provider.getBalance(deployer.address);

  console.log(`Deploying Fundora to network "${network.name}" (chainId: ${chainId})...`);
  console.log(`Deployer: ${deployer.address} (balance: ${ethers.formatEther(balance)} ETH)`);

  if (balance === 0n) {
    throw new Error(
      `Deployer account ${deployer.address} has 0 ETH on "${network.name}". Fund it with testnet ETH first.`,
    );
  }

  const FundoraFactory = await ethers.getContractFactory("Fundora");
  const fundora = await FundoraFactory.deploy();
  const deployTx = fundora.deploymentTransaction();
  await fundora.waitForDeployment();

  const contractAddress = await fundora.getAddress();
  const receipt = deployTx ? await deployTx.wait() : null;
  const deployBlock = receipt?.blockNumber ?? (await ethers.provider.getBlockNumber());

  console.log(`Fundora deployed at: ${contractAddress}`);
  console.log(`Deployment block:    ${deployBlock}`);

  const artifact = await artifacts.readArtifact("Fundora");
  const abiPath = path.join(webContractsDir, "abi.json");

  addressBook[chainId] = {
    address: contractAddress,
    deployBlock,
  };

  writeJson(abiPath, artifact.abi);
  writeJson(addressesPath, addressBook);

  console.log(`Exported ABI to:       ${abiPath}`);
  console.log(`Updated addresses at:  ${addressesPath}`);

  if (chainId === "11155111") {
    console.log(
      `\nVerify on Sepolia Etherscan:\n  npx --workspace @fundora/contracts hardhat verify --network sepolia ${contractAddress}`,
    );
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
