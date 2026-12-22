import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import path from "node:path";
import { createServer as createHttpServer } from "node:http";
import { fileURLToPath } from "node:url";
import { Interface, parseEther } from "ethers";
import { createServer } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, "..");

let viteServer;
let sanitize;
let format;
let validators;
let errors;
let fundoraTypes;
let abiJson;

before(async () => {
  viteServer = await createServer({
    root: webRoot,
    logLevel: "error",
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: { server: createHttpServer() }, watch: null },
    appType: "custom",
  });

  [sanitize, format, validators, errors, fundoraTypes, abiJson] = await Promise.all([
    viteServer.ssrLoadModule("/src/utils/sanitize.ts"),
    viteServer.ssrLoadModule("/src/utils/format.ts"),
    viteServer.ssrLoadModule("/src/utils/validators.ts"),
    viteServer.ssrLoadModule("/src/web3/errors.ts"),
    viteServer.ssrLoadModule("/src/types/fundora.ts"),
    viteServer.ssrLoadModule("/src/contracts/abi.json"),
  ]);
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

test("sanitize: escapeHtml neutralizes XSS characters", () => {
  const payload = `<img src=x onerror="alert('xss')">&`;
  assert.equal(
    sanitize.escapeHtml(payload),
    "&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt;&amp;",
  );
});

test("sanitize: sanitizeImageUrl allows only http(s) and blocks dangerous schemes", () => {
  assert.equal(sanitize.sanitizeImageUrl(""), null);
  assert.equal(sanitize.sanitizeImageUrl("   "), null);
  assert.equal(sanitize.sanitizeImageUrl("javascript:alert(1)"), null);
  assert.equal(sanitize.sanitizeImageUrl("data:image/svg+xml,<svg/>"), null);
  assert.equal(sanitize.sanitizeImageUrl("vbscript:msgbox(1)"), null);
  assert.equal(sanitize.sanitizeImageUrl("not-a-url"), null);
  assert.equal(
    sanitize.sanitizeImageUrl("  https://example.com/banner.png  "),
    "https://example.com/banner.png",
  );
  assert.equal(
    sanitize.sanitizeImageUrl("http://localhost:8080/a.jpg"),
    "http://localhost:8080/a.jpg",
  );
});

test("sanitize: utf8ByteLength counts UTF-8 bytes accurately", () => {
  assert.equal(sanitize.utf8ByteLength("Fundora"), 7);
  assert.equal(sanitize.utf8ByteLength("🚀"), 4);
  assert.equal(sanitize.utf8ByteLength("🚀".repeat(26)), 104);
});

test("format: formatEth handles zero, normal values, and tiny wei accurately", () => {
  assert.equal(format.formatEth(0n), "0");
  assert.equal(format.formatEth(parseEther("1.5")), "1.5");
  assert.equal(format.formatEth(parseEther("0.05")), "0.05");
  assert.equal(format.formatEth(parseEther("1.234567")), "1.2345");
  assert.equal(format.formatEth(parseEther("0.00001")), "< 0.0001");
  assert.equal(format.formatEth(1n), "< 0.0001");
});

test("format: calculateProgressPercent never rounds up to 100% while raised < goal", () => {
  assert.equal(format.calculateProgressPercent(0n, parseEther("1")), 0);
  assert.equal(format.calculateProgressPercent(1n, parseEther("10")), 0.1);
  // 99.999% funded must stay capped at 99.9% until goal is actually met
  assert.equal(format.calculateProgressPercent(99_999n, 100_000n), 99.9);
  assert.equal(format.calculateProgressPercent(parseEther("1"), parseEther("1")), 100);
  assert.equal(format.calculateProgressPercent(parseEther("1.25"), parseEther("1")), 125);
});

test("format: formatCampaignTimeLabel respects Cancelled and terminal statuses", () => {
  const { CampaignStatus } = fundoraTypes;
  const futureDeadline = 2_000_000_000n;
  const now = 1_999_900_000;

  assert.equal(
    format.formatCampaignTimeLabel(CampaignStatus.Cancelled, futureDeadline, now),
    "Dibatalkan",
  );
  assert.equal(
    format.formatCampaignTimeLabel(CampaignStatus.Withdrawn, futureDeadline, now),
    "Dana dicairkan",
  );
  assert.equal(
    format.formatCampaignTimeLabel(CampaignStatus.Successful, futureDeadline, now),
    "Target tercapai",
  );
  assert.equal(
    format.formatCampaignTimeLabel(CampaignStatus.Failed, futureDeadline, now),
    "Waktu berakhir",
  );
  assert.match(
    format.formatCampaignTimeLabel(CampaignStatus.Active, futureDeadline, now),
    /hari .* jam lagi/,
  );
  assert.equal(
    format.formatCampaignTimeLabel(CampaignStatus.Active, BigInt(now + 45), now),
    "45 detik lagi",
  );
  assert.equal(
    format.formatCampaignTimeLabel(CampaignStatus.Active, BigInt(now + 14 * 86400), now),
    "14 hari lagi",
  );
  assert.equal(
    format.formatCampaignTimeLabel(CampaignStatus.Active, BigInt(now + 2 * 3600), now),
    "2 jam lagi",
  );
  assert.equal(format.formatTimeLeft(BigInt(now + 10), Number.NaN), "Waktu tidak valid");
  assert.equal(format.formatDateTime(9_999_999_999_999n), "Tanggal tidak valid");
  assert.equal(format.formatDateTime(Number.NaN), "Tanggal tidak valid");
});

test("validators: validateCreateCampaignForm validates all contract boundaries", () => {
  const validResult = validators.validateCreateCampaignForm({
    title: "Beasiswa Blockchain Mahasiswa",
    description: "Program pelatihan Solidity dan dApp terbuka untuk mahasiswa Indonesia.",
    category: "education",
    imageUrl: "",
    goalEth: "0,5",
    durationDays: "14",
  });
  assert.equal(validResult.valid, true);
  assert.equal(validResult.data.goalWei, parseEther("0.5"));
  assert.equal(validResult.data.durationDays, 14n);

  const invalidResult = validators.validateCreateCampaignForm({
    title: "🚀", // four UTF-8 bytes
    description: "Terlalu pendek",
    category: "invalid-cat",
    imageUrl: "javascript:alert(1)",
    goalEth: "0.005",
    durationDays: "91",
  });
  assert.equal(invalidResult.valid, false);
  assert.ok(invalidResult.errors.title);
  assert.ok(invalidResult.errors.description);
  assert.ok(invalidResult.errors.category);
  assert.ok(invalidResult.errors.imageUrl);
  assert.ok(invalidResult.errors.goalEth);
  assert.ok(invalidResult.errors.durationDays);

  // Reject > 18 decimal places
  const tooManyDecimals = validators.validateCreateCampaignForm({
    title: "Judul Valid Kampanye",
    description: "Deskripsi kampanye yang cukup panjang dan jelas sekali.",
    category: "health",
    imageUrl: "",
    goalEth: "0.0000000000000000001",
    durationDays: "7",
  });
  assert.equal(tooManyDecimals.valid, false);
  assert.match(tooManyDecimals.errors.goalEth, /18 angka/);

  // Normalized image URL byte counter matches validation
  assert.equal(
    validators.measureNormalizedImageUrlBytes("https://example.com"),
    new TextEncoder().encode("https://example.com/").length,
  );
});

test("validators: validateDonationAmount supports Indonesian commas and enforces minimum", () => {
  const ok = validators.validateDonationAmount("0,001");
  assert.equal(ok.valid, true);
  assert.equal(ok.data, parseEther("0.001"));

  const tooLow = validators.validateDonationAmount("0.0009");
  assert.equal(tooLow.valid, false);
  assert.match(tooLow.errors.amount, /0\.001 ETH/);

  const invalid = validators.validateDonationAmount("abc");
  assert.equal(invalid.valid, false);
});

test("errors: mapWeb3Error decodes Solidity custom error selectors and wallet/RPC errors", () => {
  const iface = new Interface(abiJson.default ?? abiJson);

  // Selector decoding (even when deeply nested inside provider error)
  const notCreatorData = iface.encodeErrorResult("NotCreator", []);
  assert.equal(
    errors.mapWeb3Error({ info: { error: { data: notCreatorData } } }),
    "Hanya pembuat kampanye yang dapat melakukan tindakan ini.",
  );

  const donationLowData = iface.encodeErrorResult("DonationTooLow", []);
  assert.equal(
    errors.mapWeb3Error({ data: donationLowData }),
    "Nominal donasi minimal adalah 0.001 ETH.",
  );

  const reentrancyData = iface.encodeErrorResult("ReentrancyGuardReentrantCall", []);
  assert.match(errors.mapWeb3Error({ data: reentrancyData }), /keamanan kontrak/i);

  // Wallet & RPC errors
  assert.equal(
    errors.mapWeb3Error({ code: "ACTION_REJECTED" }),
    "Transaksi dibatalkan di MetaMask.",
  );
  assert.equal(
    errors.mapWeb3Error({ code: 4001 }),
    "Transaksi dibatalkan di MetaMask.",
  );
  assert.match(
    errors.mapWeb3Error({ code: "INSUFFICIENT_FUNDS" }),
    /Saldo ETH di wallet tidak mencukupi/,
  );
  // Hardhat JSON-RPC nested "enough funds" & "Nonce too high" errors via MetaMask
  assert.match(
    errors.mapWeb3Error({
      code: "UNKNOWN_ERROR",
      info: {
        error: {
          code: -32603,
          data: {
            originalError: {
              message: "Sender doesn't have enough funds to send tx. The max upfront cost is: 1000 and the sender's balance is: 0.",
            },
          },
        },
      },
    }),
    /Saldo ETH di wallet tidak mencukupi/,
  );
  assert.match(
    errors.mapWeb3Error({
      code: "UNKNOWN_ERROR",
      info: {
        error: {
          code: -32603,
          data: {
            originalError: {
              message: "Nonce too high. Expected nonce to be 0 but got 4.",
            },
          },
        },
      },
    }),
    /Clear activity tab data/,
  );
  assert.match(
    errors.mapWeb3Error({ info: { error: { code: -32002, message: "Request already pending" } } }),
    /menunggu konfirmasi/,
  );
  assert.match(
    errors.mapWeb3Error({ code: "BAD_DATA", message: 'could not decode result data (value="0x")' }, "read"),
    /belum ditemukan.*di-deploy/i,
  );
  assert.match(
    errors.mapWeb3Error({ message: "HTTP 429 Too Many Requests" }, "read"),
    /sibuk/i,
  );
  assert.match(
    errors.mapWeb3Error(new Error("Unknown failure"), "read"),
    /Gagal memuat data dari blockchain/,
  );
  assert.match(
    errors.mapWeb3Error(new Error("Rentang blok log terlalu besar untuk dimuat oleh server RPC."), "read"),
    /Rentang blok log terlalu besar/,
  );
  assert.match(
    errors.mapWeb3Error(new Error("Blok terbaru belum tersedia."), "read"),
    /Blok terbaru belum tersedia/,
  );
  assert.match(
    errors.mapWeb3Error(new Error("Unknown failure"), "tx"),
    /memproses transaksi/,
  );
});

test("validators: UTF-8 limits and uint256 goals match the form specification", () => {
  const input = {
    title: "ééa", description: "é".repeat(10), category: "other",
    imageUrl: "", goalEth: "1000001", durationDays: "1",
  };
  assert.equal(validators.validateCreateCampaignForm(input).valid, true);
  assert.equal(validators.validateCreateCampaignForm({ ...input, description: "é".repeat(9) }).valid, false);
  assert.equal(validators.validateDonationAmount((2n ** 256n).toString()).valid, false);
  assert.equal(sanitize.sanitizeImageUrl("https:example.com"), null);
});

test("wallet: adding a chain also selects it if the wallet kept its prior network", async (t) => {
  const wallet = await viteServer.ssrLoadModule("/src/web3/wallet.ts");
  const calls = [];
  let switches = 0;
  globalThis.window = { ethereum: { request: async ({ method }) => {
    calls.push(method);
    if (method === "wallet_switchEthereumChain" && switches++ === 0) {
      throw { code: -32603, data: { originalError: { code: 4902 } } };
    }
    if (method === "eth_chainId") return "0x1";
    return null;
  } } };
  t.after(() => { delete globalThis.window; });
  await wallet.switchMetaMaskChain(31337);
  assert.deepEqual(calls, ["wallet_switchEthereumChain", "wallet_addEthereumChain", "eth_chainId", "wallet_switchEthereumChain"]);
});

test("wallet: unknown or malformed chain IDs block writes and snapshots survive account changes", async (t) => {
  const wallet = await viteServer.ssrLoadModule("/src/web3/wallet.ts");
  const store = await viteServer.ssrLoadModule("/src/state/store.ts");
  globalThis.window = { ethereum: { request: async () => "0x7a69invalid" } };
  t.after(() => { delete globalThis.window; store.updateWalletState(null, null); });
  assert.equal(await wallet.readWalletChainId(), null);
  const account = "0x1111111111111111111111111111111111111111";
  store.updateWalletState(account, 31337);
  const original = store.getState();
  store.updateWalletState(account, null);
  assert.equal(store.isWrongNetwork(store.getState()), true);
  assert.equal(original.walletChainId, 31337);
  assert.equal(store.isWrongNetwork(original), false);
});

test("transactions: a created campaign ID must come from the configured contract", async () => {
  const { createdCampaignId } = await viteServer.ssrLoadModule("/src/web3/contract.ts");
  const config = await viteServer.ssrLoadModule("/src/web3/config.ts");
  const address = config.getDeployedContract(31337).address;
  const other = "0x1111111111111111111111111111111111111111";
  const iface = new Interface(abiJson.default);
  const event = iface.encodeEventLog(iface.getEvent("CampaignCreated"), [4n, other, "Test", "health", 100n, 20n]);
  assert.equal(createdCampaignId({ logs: [{ ...event, address: other }] }, 31337), null);
  assert.equal(
    createdCampaignId({ logs: [{ topics: ["0xdeadbeef"], data: "0x", address }] }, 31337),
    null,
  );
  assert.equal(createdCampaignId({ logs: [{ ...event, address }] }, 31337), 4n);
});

test("donations summary: short-circuits cleanly when campaign list is empty", async () => {
  const { fetchUserDonationsSummary } = await viteServer.ssrLoadModule("/src/web3/contract.ts");
  const result = await fetchUserDonationsSummary(
    31337,
    "0x1111111111111111111111111111111111111111",
    [],
  );
  assert.deepEqual(result, { items: [], logsDegraded: false });
});
