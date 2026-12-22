# FUNDORA — Decentralized Crowdfunding Platform

![Solidity](https://img.shields.io/badge/Solidity-%5E0.8.24-363636?logo=solidity)
![OpenZeppelin](https://img.shields.io/badge/OpenZeppelin-ReentrancyGuard-4E5EE4)
![Hardhat](https://img.shields.io/badge/Hardhat-2.28-FFF100?logo=ethereum&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white)
![ethers.js](https://img.shields.io/badge/ethers.js-v6-2535A0)
![Coverage](https://img.shields.io/badge/Fundora.sol%20Coverage-100%25-10B981)
![License](https://img.shields.io/badge/License-MIT-0D9488)

**Fundora** adalah aplikasi terdesentralisasi (dApp) crowdfunding berbasis Ethereum yang menerapkan model **All-or-Nothing** dan mekanisme **Pull Refund** otomatis melalui smart contract Solidity. Seluruh dana dikunci di dalam smart contract tanpa peran admin maupun perantara kustodian sehingga setiap transaksi transparan dan dapat diverifikasi publik di blockchain.

---

## Ringkasan Masalah & Solusi

| Tantangan Crowdfunding Konvensional | Solusi di Fundora |
|---|---|
| Dana dipegang pihak ketiga terpusat (*custodial*) | Dana dikunci di smart contract `Fundora.sol` **tanpa peran admin/owner** |
| Aliran donasi sulit diaudit secara independen | Seluruh kampanye, donasi, pencairan, dan refund tercatat on-chain + event log |
| Pengembalian dana saat gagal bergantung kebijakan operator | **Pull Refund 100%** yang dapat diklaim langsung oleh setiap donor |
| Pencairan manual lambat & rawan manipulasi target | Parameter `goal`, `deadline`, dan `creator` bersifat **immutable** dan ditegakkan EVM |

---

## Fitur Utama (MVP)

- **Mode Read-Only & Integrasi MetaMask:** Pengunjung tanpa wallet tetap bisa menjelajahi kampanye, melihat statistik on-chain, dan memeriksa riwayat donasi; pengguna MetaMask dapat bertransaksi di **Hardhat Local (`31337`)** maupun **Ethereum Sepolia (`11155111`)**, lengkap dengan **NetworkGuard** dan tombol 1-klik **Ganti Akun**.
- **Buat Kampanye On-Chain (`createCampaign`):** Judul (maks 100 byte), deskripsi singkat (maks 500 byte), 6 kategori dengan cover gradien otomatis, URL gambar opsional (maks 250 byte), target ETH (min `0.01 ETH`), durasi (`1–90` hari), serta pratinjau kartu langsung (*live preview*).
- **Jelajah, Cari, Filter & Urutkan:** Pencarian instan berdasarkan judul, deskripsi, `#ID`, atau alamat creator; filter status & kategori; serta pengurutan (*Terbaru*, *Dana Terbanyak*, *Segera Berakhir*).
- **Donasi ETH Transparan (`donate`):** Minimal `0.001 ETH`, tombol nominal cepat (`0.01`, `0.05`, `0.1` ETH), mendukung donasi berulang & *over-funding* sebelum deadline, pre-check saldo ETH otomatis, dan riwayat donasi dari event `Donated`.
- **Pencairan Dana (`withdraw`):** Hanya dapat dipanggil oleh creator ketika `block.timestamp >= deadline` dan `totalRaised >= goal`.
- **Pembatalan & Pull Refund Mandiri (`cancelCampaign` & `refund`):** Creator dapat membatalkan kampanye aktif melalui modal konfirmasi; jika kampanye berstatus `Failed` atau `Cancelled`, tiap donor menarik sendiri 100% donasinya.
- **Dashboard Aktivitas Saya (`#/dashboard`):** Ringkasan metrik personal, tab **Kampanye Saya** (*Withdraw* / *Batalkan*) dan tab **Donasi Saya** (*Klaim Refund*).
- **Penerjemah Error Web3 ke Bahasa Indonesia:** Mendekode seluruh custom error Solidity, error MetaMask (`4001`, `4902`, `-32002`), nonce mismatch, hingga error RPC ke pesan yang ramah pengguna.

---

## Arsitektur & Alur Status Kampanye

### State Machine (`getStatus(id)`)

Status kampanye diturunkan secara deterministik melalui fungsi `view` sehingga tidak memerlukan transaksi `finalize()` ketika batas waktu terlewati:

```mermaid
stateDiagram-v2
    [*] --> Active: createCampaign()
    Active --> Cancelled: cancelCampaign() oleh Creator
    Active --> Successful: block.timestamp >= deadline && totalRaised >= goal
    Active --> Failed: block.timestamp >= deadline && totalRaised < goal
    Successful --> Withdrawn: withdraw() oleh Creator (100% saldo)
    Failed --> [*]: refund() mandiri oleh tiap Donor
    Cancelled --> [*]: refund() mandiri oleh tiap Donor
    Withdrawn --> [*]
```

### Arsitektur Sistem

```mermaid
flowchart LR
    subgraph Browser["Browser (Vite + Vanilla TS + ethers.js v6)"]
        RO["Read-Only Mode\nJsonRpcProvider"]
        WR["Write Mode\nBrowserProvider"]
    end
    MM["MetaMask Wallet\nEIP-1193"]
    SC["Smart Contract\nFundora.sol (EVM)"]
    EX["Sepolia Etherscan\nVerifikasi Publik"]

    RO -->|"eth_call / eth_getLogs"| SC
    WR -->|"Sign & Send Tx"| MM
    MM -->|"JSON-RPC"| SC
    SC -.->|"Tx Hash & Event Logs"| EX
```

---

## Tech Stack

| Lapisan | Teknologi |
|---|---|
| **Smart Contract** | Solidity `^0.8.24` (optimizer `runs: 200`), OpenZeppelin `ReentrancyGuard` |
| **Toolchain Kontrak** | Hardhat `2.28`, TypeScript, TypeChain, Chai, `hardhat-gas-reporter`, `solidity-coverage` |
| **Frontend** | Vite `6`, Vanilla TypeScript (`strict: true`), HTML5, CSS3 murni, `ethers.js` v6 |
| **Jaringan & Wallet** | Hardhat Local (`31337`), Ethereum Sepolia (`11155111`), MetaMask (`window.ethereum`) |
| **Pengujian** | Hardhat/Chai (34 test kontrak), `node:test` + Vite SSR loader (14 test frontend), ESLint 9 |

---

## Struktur Repositori

```text
Fundora/
├── README.md                            # Dokumentasi utama proyek
├── package.json                         # Konfigurasi npm workspaces & script root
├── packages/contracts/
│   ├── contracts/
│   │   ├── Fundora.sol                  # Smart contract utama
│   │   └── test/                        # ReentrancyAttacker.sol & RejectingReceiver.sol
│   ├── scripts/
│   │   ├── deploy.ts                    # Deploy + auto-export ABI & addresses.json
│   │   ├── seed.ts                      # Seed 5 kampanye contoh di Hardhat Local
│   │   └── time-travel.ts               # Majukan waktu blockchain lokal (+N hari)
│   ├── test/Fundora.test.ts             # 34 unit, security, reentrancy & invariant tests
│   └── hardhat.config.ts
└── apps/web/
    ├── index.html
    ├── src/
    │   ├── main.ts                      # Bootstrap SPA, hash router, sinkronisasi wallet
    │   ├── contracts/                   # abi.json & addresses.json (auto-generated)
    │   ├── components/                  # header, campaignCard, modal, toast
    │   ├── pages/                       # home, detail, create, dashboard
    │   ├── state/store.ts               # State global pub/sub & anti-race-condition
    │   ├── utils/                       # format, sanitize (anti-XSS), validators
    │   ├── web3/                        # config, wallet, contract, tx, errors
    │   └── styles/                      # tokens.css, base.css, components.css
    └── test/frontend.test.mjs           # 14 unit test frontend (tanpa dependensi tambahan)
```

---

## Quick Start (Pengembangan & Demo Lokal)

### Prasyarat
- **Node.js** `>= 20` dan **npm** `>= 10`
- Ekstensi browser **MetaMask** (opsional untuk mode read-only; wajib untuk transaksi)

### 1. Instalasi & Pengujian Awal
```bash
# Install seluruh dependensi workspace
npm ci

# Compile & jalankan seluruh unit test, coverage, lint, dan build
npm run contracts:compile
npm run contracts:test
npm run contracts:coverage
npm run web:test
npm run lint
npm run web:build
```

### 2. Jalankan Blockchain Lokal & Aplikasi Web
```bash
# Terminal 1 — Jalankan Hardhat local node (http://127.0.0.1:8545, chainId 31337)
npm run chain
```

```bash
# Terminal 2 — Deploy kontrak, isi 5 kampanye contoh, lalu jalankan Vite dev server
npm run contracts:deploy:local
npm run contracts:seed:local
npm run web:dev
```

Buka **`http://localhost:5173`** di browser.

### 3. Menghubungkan MetaMask ke Hardhat Local (`31337`)
1. Tambahkan jaringan kustom di MetaMask (atau klik tombol **Pindah ke Hardhat Local** di banner aplikasi):
   - **RPC URL:** `http://127.0.0.1:8545`
   - **Chain ID:** `31337`
   - **Currency Symbol:** `ETH`
2. Impor 1–2 private key akun uji dari output Terminal 1 (`npm run chain`), misalnya:
   - **Account #0** (`10000 ETH`) sebagai **Creator**
   - **Account #2** (`10000 ETH`) sebagai **Donor**
3. Gunakan tombol **Ganti Akun** di pojok kanan atas Fundora untuk berpindah peran Creator ↔ Donor dengan cepat.
4. Untuk menguji pencairan (`Withdraw`) dan refund pasca-deadline (`Failed`) tanpa menunggu berhari-hari, jalankan:
   ```bash
   npm run contracts:time-travel:local   # Default: maju +4 hari (atau DAYS=10 npm run ...)
   ```
   Lalu klik **Segarkan Status** di halaman kampanye.

> **Tips Troubleshooting Lokal:**
> - **Jangan pernah** mengirim ETH asli/mainnet ke akun uji bawaan Hardhat.
> - Jika `npm run chain` di-restart: jalankan ulang `npm run contracts:deploy:local` dan bersihkan nonce cache di MetaMask melalui **Settings → Advanced → Clear activity tab data**.
> - Untuk port lokal khusus, samakan `LOCAL_RPC_URL` (kontrak), `VITE_LOCAL_RPC_URL` (web), dan RPC jaringan di MetaMask.

---

## Deploy ke Ethereum Sepolia Testnet

1. Isi `SEPOLIA_RPC_URL`, `DEPLOYER_PRIVATE_KEY` *(gunakan akun testnet khusus)*, dan `ETHERSCAN_API_KEY` di `packages/contracts/.env`.
2. Deploy ke Sepolia (otomatis memperbarui `apps/web/src/contracts/addresses.json` tanpa menimpa jaringan lokal):
   ```bash
   npm run contracts:deploy:sepolia
   ```
3. Verifikasi kontrak di Sepolia Etherscan menggunakan perintah `hardhat verify` yang dicetak otomatis setelah deploy berhasil.

---

## Daftar Perintah Workspace

| Perintah | Deskripsi |
|---|---|
| `npm run chain` | Jalankan node Hardhat lokal (`127.0.0.1:8545`, `chainId: 31337`) |
| `npm run contracts:compile` | Compile Solidity & generate TypeChain typings |
| `npm run contracts:test` | Jalankan 34 unit, security & invariant tests smart contract |
| `npm run contracts:coverage` | Jalankan laporan coverage `solidity-coverage` |
| `npm run contracts:deploy:local` | Deploy ke localhost + auto-export ABI & alamat ke frontend |
| `npm run contracts:seed:local` | Buat 5 kampanye contoh & donasi awal di node lokal |
| `npm run contracts:time-travel:local` | Majukan timestamp node lokal (default `DAYS=4`) |
| `npm run contracts:deploy:sepolia` | Deploy ke Ethereum Sepolia + perbarui `addresses.json` |
| `npm run web:dev` | Jalankan Vite development server |
| `npm run web:test` | Jalankan 14 unit test utilitas, validasi, wallet & error frontend |
| `npm run web:build` | Type-check (`tsc --noEmit`) + production build Vite |
| `npm run lint` | Jalankan type-check & ESLint di seluruh workspace |

---

## Keamanan, Coverage & Laporan Gas Aktual

### Mitigasi Keamanan Utama
- **Reentrancy Protection:** Pola *Checks-Effects-Interactions (CEI)* + OpenZeppelin `ReentrancyGuard` pada `withdraw` dan `refund` (teruji terhadap *same-function* maupun *cross-function reentrancy*).
- **Akuntansi Terisolasi & Anti-Admin:** Tidak ada fungsi `owner`/admin dan tidak ada `receive()`/`fallback()`; pengiriman ETH paksa (mis. `selfdestruct`) tidak merusak akuntansi `balance` kampanye.
- **Anti-XSS & Proteksi Transaksi Frontend:** Render DOM berbasis `.textContent`, sanitasi skema URL gambar (`http://`/`https://` saja), verifikasi `chainId` & akun aktif sebelum sign, serta pre-check bytecode & saldo ETH.

### Hasil Pengujian & Coverage
- **Smart Contract Tests:** `34 passing` (mencakup seluruh 14 custom errors, batas UTF-8/durasi/nominal, *cross-function reentrancy*, *forced ETH*, *immutability*, serta uji invarian 48 langkah teracak deterministik).
- **Test Coverage `Fundora.sol`:** **100% Statements | 100% Branches | 100% Functions | 100% Lines**.
- **Frontend Unit Tests:** `14 passing` (sanitasi XSS, format ETH/progres/waktu, validasi form/donasi, dekoder error Solidity/MetaMask, perpindahan chain, dan ekstraksi ID event).

### Ringkasan Biaya Gas (`Solidity 0.8.24`, Optimizer `runs: 200`)

| Operasi | Min Gas | Max Gas | Rata-rata Gas |
|---|---:|---:|---:|
| Deploy `Fundora` | 1.330.797 | 1.330.797 | 1.330.797 |
| `createCampaign` | 275.945 | 664.201 | 291.307 |
| `donate` | 45.992 | 97.292 | 80.192 |
| `withdraw` | 47.504 | 47.504 | 47.504 |
| `refund` | 40.565 | 49.433 | 45.242 |
| `cancelCampaign` | 33.170 | 33.170 | 33.170 |

---