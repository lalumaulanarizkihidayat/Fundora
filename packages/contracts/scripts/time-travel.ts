import { ethers } from "hardhat";

const DAY_SECONDS = 24 * 60 * 60;

async function main(): Promise<void> {
  const networkInfo = await ethers.provider.getNetwork();
  if (networkInfo.chainId !== 31337n) {
    throw new Error("time-travel.ts is only allowed on Hardhat local chain (31337).");
  }

  const rawDays = process.env.DAYS ?? "4";
  const days = Number(rawDays);
  if (!Number.isFinite(days) || days <= 0) {
    throw new Error(`Invalid DAYS value "${rawDays}". Provide a positive number, e.g. DAYS=4.`);
  }

  const seconds = Math.floor(days * DAY_SECONDS);
  if (seconds < 1) {
    throw new Error(`DAYS value "${rawDays}" is too small (less than 1 second).`);
  }
  const blockBefore = await ethers.provider.getBlock("latest");

  if (!blockBefore || !Number.isSafeInteger(seconds) ||
      blockBefore.timestamp + seconds >= 8_640_000_000_000) {
    throw new Error("Requested time is outside the supported date range.");
  }
  await ethers.provider.send("evm_increaseTime", [seconds]);
  await ethers.provider.send("evm_mine", []);

  const blockAfter = await ethers.provider.getBlock("latest");

  console.log(`Fast-forwarded local blockchain by ${days} day(s) (${seconds}s).`);
  console.log(
    `  Before: ${blockBefore ? new Date(blockBefore.timestamp * 1000).toISOString() : "unknown"}`,
  );
  console.log(
    `  After:  ${blockAfter ? new Date(blockAfter.timestamp * 1000).toISOString() : "unknown"}`,
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
