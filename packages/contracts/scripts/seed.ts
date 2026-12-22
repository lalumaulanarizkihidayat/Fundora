import { ethers } from "hardhat";
import fs from "node:fs";
import path from "node:path";

interface DeployedAddressEntry {
  address: string;
  deployBlock: number;
}

type AddressBook = Record<string, DeployedAddressEntry>;

async function main(): Promise<void> {
  const networkInfo = await ethers.provider.getNetwork();
  const chainId = networkInfo.chainId.toString();

  if (chainId !== "31337") {
    throw new Error(`Seed script only runs on Hardhat local chain (31337), got ${chainId}.`);
  }

  const addressesPath = path.resolve(__dirname, "../../../apps/web/src/contracts/addresses.json");
  if (!fs.existsSync(addressesPath)) {
    throw new Error("addresses.json not found. Run `npm run contracts:deploy:local` first.");
  }

  const addressBook = JSON.parse(fs.readFileSync(addressesPath, "utf-8")) as AddressBook;
  const localEntry = addressBook[chainId];
  if (!localEntry?.address) {
    throw new Error("Local deployment entry (31337) not found. Deploy to localhost first.");
  }

  const [creator1, creator2, donor1, donor2, donor3] = await ethers.getSigners();
  const deployedCode = await ethers.provider.getCode(localEntry.address);
  if (deployedCode === "0x") {
    throw new Error(
      `No contract bytecode found at ${localEntry.address} on localhost. Did you restart the Hardhat node? Run \`npm run contracts:deploy:local\` first.`,
    );
  }

  const fundora = await ethers.getContractAt("Fundora", localEntry.address);

  const existingCount = await fundora.campaignCount();
  if (existingCount > 0n) {
    console.log(
      `Contract already has ${existingCount.toString()} campaign(s). Skipping duplicate seed.`,
    );
    return;
  }

  console.log(`Seeding sample campaigns on Fundora (${localEntry.address})...`);

  // 1. Education — Active (70% funded, 14 days)
  await (
    await fundora
      .connect(creator1)
      .createCampaign(
        "Beasiswa Bootcamp Blockchain Mahasiswa",
        "Program pelatihan intensif Solidity, keamanan smart contract, dan pengembangan dApp gratis untuk 30 mahasiswa teknik informatika di Indonesia.",
        "education",
        "",
        ethers.parseEther("0.5"),
        14n,
      )
  ).wait();
  await (await fundora.connect(donor1).donate(1n, { value: ethers.parseEther("0.2") })).wait();
  await (await fundora.connect(donor2).donate(1n, { value: ethers.parseEther("0.15") })).wait();

  // 2. Environment — Active & already over-funded (125%, 3 days — ready for Withdraw after time-travel)
  await (
    await fundora
      .connect(creator1)
      .createCampaign(
        "Panel Surya Sekolah Dasar Pesisir",
        "Pemasangan panel surya 2 kWp dan baterai penyimpan daya untuk membantu ruang belajar dan komputer sekolah dasar di wilayah kepulauan.",
        "environment",
        "",
        ethers.parseEther("0.2"),
        3n,
      )
  ).wait();
  await (await fundora.connect(donor2).donate(2n, { value: ethers.parseEther("0.15") })).wait();
  await (await fundora.connect(donor3).donate(2n, { value: ethers.parseEther("0.1") })).wait();

  // 3. Health — Active (below target, 3 days — ready for Failed/Refund after time-travel)
  await (
    await fundora
      .connect(creator2)
      .createCampaign(
        "Pengadaan Alat Cek Kesehatan Posyandu",
        "Pembelian tensimeter digital, timbangan bayi, dan alat cek gula darah untuk 5 posyandu desa dengan laporan pengadaan terbuka.",
        "health",
        "",
        ethers.parseEther("2.0"),
        3n,
      )
  ).wait();
  await (await fundora.connect(donor1).donate(3n, { value: ethers.parseEther("0.15") })).wait();

  // 4. Technology — Active (fresh campaign, 30 days)
  await (
    await fundora
      .connect(creator2)
      .createCampaign(
        "Perangkat Sensor Kualitas Udara Open-Source",
        "Pengembangan 10 node sensor PM2.5 berbasis mikrokontroler open-source yang mempublikasikan data kualitas udara kampus secara real-time.",
        "technology",
        "",
        ethers.parseEther("0.8"),
        30n,
      )
  ).wait();
  await (await fundora.connect(donor3).donate(4n, { value: ethers.parseEther("0.05") })).wait();

  // 5. Social — Cancelled (ready immediately for Refund testing)
  await (
    await fundora
      .connect(creator1)
      .createCampaign(
        "Perpustakaan Keliling Akhir Pekan (Dibatalkan)",
        "Kampanye uji coba untuk mendemonstrasikan mekanisme pembatalan kampanye dan pengembalian dana mandiri (pull refund) oleh donor.",
        "social",
        "",
        ethers.parseEther("0.3"),
        10n,
      )
  ).wait();
  await (await fundora.connect(donor1).donate(5n, { value: ethers.parseEther("0.08") })).wait();
  await (await fundora.connect(creator1).cancelCampaign(5n)).wait();

  console.log("Seed complete! Created 5 sample campaigns.");
  console.log(`  Creator #1: ${creator1.address}`);
  console.log(`  Creator #2: ${creator2.address}`);
  console.log(`  Donor   #1: ${donor1.address} (has refundable donation on campaign #5)`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
