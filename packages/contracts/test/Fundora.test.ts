import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import type { Fundora } from "../typechain-types";

const DAY = 24 * 60 * 60;

enum Status {
  Active = 0,
  Successful = 1,
  Failed = 2,
  Cancelled = 3,
  Withdrawn = 4,
}

describe("Fundora", function () {
  async function deployFundoraFixture() {
    const [creator, donor1, donor2, donor3, other] = await ethers.getSigners();
    const FundoraFactory = await ethers.getContractFactory("Fundora");
    const fundora = (await FundoraFactory.deploy()) as unknown as Fundora;
    await fundora.waitForDeployment();

    return { fundora, creator, donor1, donor2, donor3, other };
  }

  async function createDefaultCampaign(
    fundora: Fundora,
    signer: Awaited<ReturnType<typeof ethers.getSigners>>[number],
    overrides?: {
      title?: string;
      description?: string;
      category?: string;
      imageUrl?: string;
      goal?: bigint;
      durationDays?: bigint;
    },
  ) {
    const title = overrides?.title ?? "Beasiswa Mahasiswa Blockchain";
    const description =
      overrides?.description ??
      "Penggalangan dana terbuka untuk membantu mahasiswa belajar Web3 dan Solidity secara gratis.";
    const category = overrides?.category ?? "education";
    const imageUrl = overrides?.imageUrl ?? "https://example.com/campaign.jpg";
    const goal = overrides?.goal ?? ethers.parseEther("1");
    const durationDays = overrides?.durationDays ?? 7n;

    const tx = await fundora
      .connect(signer)
      .createCampaign(title, description, category, imageUrl, goal, durationDays);
    await tx.wait();

    const id = await fundora.campaignCount();
    return { id, title, description, category, imageUrl, goal, durationDays, tx };
  }

  describe("createCampaign", function () {
    it("creates a campaign with valid fields and emits CampaignCreated", async function () {
      const { fundora, creator } = await loadFixture(deployFundoraFixture);
      const goal = ethers.parseEther("1.5");
      const durationDays = 10n;

      const latestBefore = await time.latest();
      const expectedDeadline = BigInt(latestBefore + 1) + durationDays * BigInt(DAY);

      await time.setNextBlockTimestamp(latestBefore + 1);
      await expect(
        fundora
          .connect(creator)
          .createCampaign(
            "Solar Panel Desa",
            "Menyediakan panel surya untuk sekolah dasar terpencil di Nusa Tenggara.",
            "environment",
            "https://example.com/solar.png",
            goal,
            durationDays,
          ),
      )
        .to.emit(fundora, "CampaignCreated")
        .withArgs(1n, creator.address, "Solar Panel Desa", "environment", goal, expectedDeadline);

      expect(await fundora.campaignCount()).to.equal(1n);

      const campaign = await fundora.getCampaign(1n);
      expect(campaign.id).to.equal(1n);
      expect(campaign.creator).to.equal(creator.address);
      expect(campaign.title).to.equal("Solar Panel Desa");
      expect(campaign.description).to.equal(
        "Menyediakan panel surya untuk sekolah dasar terpencil di Nusa Tenggara.",
      );
      expect(campaign.category).to.equal("environment");
      expect(campaign.imageUrl).to.equal("https://example.com/solar.png");
      expect(campaign.goal).to.equal(goal);
      expect(campaign.deadline).to.equal(expectedDeadline);
      expect(campaign.totalRaised).to.equal(0n);
      expect(campaign.balance).to.equal(0n);
      expect(campaign.status).to.equal(Status.Active);
    });

    it("allows empty imageUrl and exact boundary lengths/durations (1 and 90 days)", async function () {
      const { fundora, creator } = await loadFixture(deployFundoraFixture);

      await createDefaultCampaign(fundora, creator, {
        title: "t".repeat(100),
        description: "d".repeat(500),
        category: "c".repeat(32),
        imageUrl: "",
        durationDays: 1n,
        goal: ethers.parseEther("0.01"),
      });
      await createDefaultCampaign(fundora, creator, {
        imageUrl: "a".repeat(250),
        durationDays: 90n,
      });

      expect(await fundora.campaignCount()).to.equal(2n);
      const first = await fundora.getCampaign(1n);
      expect(first.title.length).to.equal(100);
      expect(first.description.length).to.equal(500);
      expect(first.category.length).to.equal(32);
      expect(first.imageUrl).to.equal("");
      expect((await fundora.getCampaign(2n)).imageUrl.length).to.equal(250);
    });

    it("enforces UTF-8 byte length limit for multi-byte characters in title", async function () {
      const { fundora, creator } = await loadFixture(deployFundoraFixture);
      // 26 four-byte emojis = 104 UTF-8 bytes (> 100 bytes even though 26 grapheme clusters)
      const multiByteTitle = "🚀".repeat(26);

      await expect(
        fundora
          .connect(creator)
          .createCampaign(
            multiByteTitle,
            "Valid description text",
            "education",
            "",
            ethers.parseEther("1"),
            7n,
          ),
      ).to.be.revertedWithCustomError(fundora, "InvalidTitle");
    });

    it("reverts with InvalidTitle when empty or > 100 bytes", async function () {
      const { fundora, creator } = await loadFixture(deployFundoraFixture);

      await expect(
        fundora
          .connect(creator)
          .createCampaign("", "Valid description text", "education", "", ethers.parseEther("1"), 7n),
      ).to.be.revertedWithCustomError(fundora, "InvalidTitle");

      await expect(
        fundora
          .connect(creator)
          .createCampaign(
            "a".repeat(101),
            "Valid description text",
            "education",
            "",
            ethers.parseEther("1"),
            7n,
          ),
      ).to.be.revertedWithCustomError(fundora, "InvalidTitle");
    });

    it("reverts with InvalidDescription when empty or > 500 bytes", async function () {
      const { fundora, creator } = await loadFixture(deployFundoraFixture);

      await expect(
        fundora
          .connect(creator)
          .createCampaign("Valid Title", "", "education", "", ethers.parseEther("1"), 7n),
      ).to.be.revertedWithCustomError(fundora, "InvalidDescription");

      await expect(
        fundora
          .connect(creator)
          .createCampaign(
            "Valid Title",
            "d".repeat(501),
            "education",
            "",
            ethers.parseEther("1"),
            7n,
          ),
      ).to.be.revertedWithCustomError(fundora, "InvalidDescription");
    });

    it("reverts with InvalidCategory when empty or > 32 bytes", async function () {
      const { fundora, creator } = await loadFixture(deployFundoraFixture);

      await expect(
        fundora
          .connect(creator)
          .createCampaign("Valid Title", "Valid description", "", "", ethers.parseEther("1"), 7n),
      ).to.be.revertedWithCustomError(fundora, "InvalidCategory");

      await expect(
        fundora
          .connect(creator)
          .createCampaign(
            "Valid Title",
            "Valid description",
            "c".repeat(33),
            "",
            ethers.parseEther("1"),
            7n,
          ),
      ).to.be.revertedWithCustomError(fundora, "InvalidCategory");
    });

    it("reverts with InvalidImageUrl when > 250 bytes", async function () {
      const { fundora, creator } = await loadFixture(deployFundoraFixture);

      await expect(
        fundora
          .connect(creator)
          .createCampaign(
            "Valid Title",
            "Valid description",
            "education",
            "https://example.com/" + "x".repeat(231),
            ethers.parseEther("1"),
            7n,
          ),
      ).to.be.revertedWithCustomError(fundora, "InvalidImageUrl");
    });

    it("reverts with GoalTooLow when goal < 0.01 ETH", async function () {
      const { fundora, creator } = await loadFixture(deployFundoraFixture);

      await expect(
        fundora
          .connect(creator)
          .createCampaign(
            "Valid Title",
            "Valid description",
            "education",
            "",
            ethers.parseEther("0.0099"),
            7n,
          ),
      ).to.be.revertedWithCustomError(fundora, "GoalTooLow");
    });

    it("reverts with InvalidDuration when duration is 0 or > 90 days", async function () {
      const { fundora, creator } = await loadFixture(deployFundoraFixture);

      await expect(
        fundora
          .connect(creator)
          .createCampaign("Valid Title", "Valid description", "education", "", ethers.parseEther("1"), 0n),
      ).to.be.revertedWithCustomError(fundora, "InvalidDuration");

      await expect(
        fundora
          .connect(creator)
          .createCampaign(
            "Valid Title",
            "Valid description",
            "education",
            "",
            ethers.parseEther("1"),
            91n,
          ),
      ).to.be.revertedWithCustomError(fundora, "InvalidDuration");
    });
  });

  describe("donate", function () {
    it("accepts donations, accumulates repeated donations, allows creator self-donation and over-funding", async function () {
      const { fundora, creator, donor1 } = await loadFixture(deployFundoraFixture);
      const { id } = await createDefaultCampaign(fundora, creator, {
        goal: ethers.parseEther("0.5"),
      });

      const firstDonation = ethers.parseEther("0.3");
      const secondDonation = ethers.parseEther("0.4");
      const selfDonation = ethers.parseEther("0.1");

      await expect(fundora.connect(donor1).donate(id, { value: firstDonation }))
        .to.emit(fundora, "Donated")
        .withArgs(id, donor1.address, firstDonation, firstDonation);

      await expect(fundora.connect(donor1).donate(id, { value: secondDonation }))
        .to.emit(fundora, "Donated")
        .withArgs(id, donor1.address, secondDonation, firstDonation + secondDonation);

      await expect(fundora.connect(creator).donate(id, { value: selfDonation }))
        .to.emit(fundora, "Donated")
        .withArgs(id, creator.address, selfDonation, firstDonation + secondDonation + selfDonation);

      expect(await fundora.donationOf(id, donor1.address)).to.equal(firstDonation + secondDonation);
      expect(await fundora.donationOf(id, creator.address)).to.equal(selfDonation);

      const campaign = await fundora.getCampaign(id);
      expect(campaign.totalRaised).to.equal(ethers.parseEther("0.8"));
      expect(campaign.balance).to.equal(ethers.parseEther("0.8"));
      expect(campaign.status).to.equal(Status.Active);
    });

    it("accepts exact minimum donation (0.001 ETH)", async function () {
      const { fundora, creator, donor1 } = await loadFixture(deployFundoraFixture);
      const { id } = await createDefaultCampaign(fundora, creator);
      const minDonation = ethers.parseEther("0.001");

      await expect(fundora.connect(donor1).donate(id, { value: minDonation }))
        .to.emit(fundora, "Donated")
        .withArgs(id, donor1.address, minDonation, minDonation);
      expect(await fundora.donationOf(id, donor1.address)).to.equal(minDonation);
    });

    it("reverts with DonationTooLow when below 0.001 ETH", async function () {
      const { fundora, creator, donor1 } = await loadFixture(deployFundoraFixture);
      const { id } = await createDefaultCampaign(fundora, creator);

      await expect(
        fundora.connect(donor1).donate(id, { value: ethers.parseEther("0.0009") }),
      ).to.be.revertedWithCustomError(fundora, "DonationTooLow");
    });

    it("reverts with CampaignNotFound for id 0 or id > campaignCount", async function () {
      const { fundora, donor1 } = await loadFixture(deployFundoraFixture);

      await expect(
        fundora.connect(donor1).donate(0n, { value: ethers.parseEther("0.01") }),
      ).to.be.revertedWithCustomError(fundora, "CampaignNotFound");

      await expect(
        fundora.connect(donor1).donate(99n, { value: ethers.parseEther("0.01") }),
      ).to.be.revertedWithCustomError(fundora, "CampaignNotFound");
    });

    it("reverts with CampaignNotActive after deadline or after cancellation", async function () {
      const { fundora, creator, donor1 } = await loadFixture(deployFundoraFixture);
      const c1 = await createDefaultCampaign(fundora, creator, { durationDays: 2n });
      const c2 = await createDefaultCampaign(fundora, creator, { durationDays: 5n });

      await fundora.connect(creator).cancelCampaign(c2.id);
      await expect(
        fundora.connect(donor1).donate(c2.id, { value: ethers.parseEther("0.01") }),
      ).to.be.revertedWithCustomError(fundora, "CampaignNotActive");

      await time.increase(2 * DAY);
      await expect(
        fundora.connect(donor1).donate(c1.id, { value: ethers.parseEther("0.01") }),
      ).to.be.revertedWithCustomError(fundora, "CampaignNotActive");
    });

    it("rejects direct ETH transfers without calling donate", async function () {
      const { fundora, donor1 } = await loadFixture(deployFundoraFixture);

      await expect(
        donor1.sendTransaction({
          to: await fundora.getAddress(),
          value: ethers.parseEther("0.1"),
        }),
      ).to.be.reverted;
    });
  });

  describe("withdraw", function () {
    it("allows creator to withdraw full balance after deadline when goal met", async function () {
      const { fundora, creator, donor1, donor2 } = await loadFixture(deployFundoraFixture);
      const { id } = await createDefaultCampaign(fundora, creator, {
        goal: ethers.parseEther("1"),
        durationDays: 3n,
      });

      await fundora.connect(donor1).donate(id, { value: ethers.parseEther("0.6") });
      await fundora.connect(donor2).donate(id, { value: ethers.parseEther("0.7") });
      await time.increase(3 * DAY);

      const expectedAmount = ethers.parseEther("1.3");
      const balanceBefore = await ethers.provider.getBalance(creator.address);

      const tx = await fundora.connect(creator).withdraw(id);
      const receipt = await tx.wait();
      const gasCost = receipt!.gasUsed * receipt!.gasPrice;

      await expect(tx).to.emit(fundora, "Withdrawn").withArgs(id, creator.address, expectedAmount);

      const balanceAfter = await ethers.provider.getBalance(creator.address);
      expect(balanceAfter - balanceBefore + gasCost).to.equal(expectedAmount);

      const campaign = await fundora.getCampaign(id);
      expect(campaign.balance).to.equal(0n);
      expect(campaign.totalRaised).to.equal(expectedAmount);
      expect(campaign.status).to.equal(Status.Withdrawn);
    });

    it("reverts with CampaignNotFound and NotCreator", async function () {
      const { fundora, creator, donor1 } = await loadFixture(deployFundoraFixture);
      const { id } = await createDefaultCampaign(fundora, creator, {
        goal: ethers.parseEther("0.1"),
        durationDays: 1n,
      });

      await expect(fundora.connect(creator).withdraw(0n)).to.be.revertedWithCustomError(
        fundora,
        "CampaignNotFound",
      );
      await expect(fundora.connect(creator).withdraw(99n)).to.be.revertedWithCustomError(
        fundora,
        "CampaignNotFound",
      );

      await fundora.connect(donor1).donate(id, { value: ethers.parseEther("0.1") });
      await time.increase(DAY);

      await expect(fundora.connect(donor1).withdraw(id)).to.be.revertedWithCustomError(
        fundora,
        "NotCreator",
      );
    });

    it("reverts with CampaignNotSuccessful before deadline, when failed, cancelled, or double-withdrawn", async function () {
      const { fundora, creator, donor1 } = await loadFixture(deployFundoraFixture);

      // 1. Before deadline even though goal reached
      const c1 = await createDefaultCampaign(fundora, creator, {
        goal: ethers.parseEther("0.5"),
        durationDays: 5n,
      });
      await fundora.connect(donor1).donate(c1.id, { value: ethers.parseEther("0.5") });
      await expect(fundora.connect(creator).withdraw(c1.id)).to.be.revertedWithCustomError(
        fundora,
        "CampaignNotSuccessful",
      );

      // 2. Cancelled campaign
      const c2 = await createDefaultCampaign(fundora, creator, {
        goal: ethers.parseEther("0.1"),
        durationDays: 5n,
      });
      await fundora.connect(donor1).donate(c2.id, { value: ethers.parseEther("0.2") });
      await fundora.connect(creator).cancelCampaign(c2.id);
      await expect(fundora.connect(creator).withdraw(c2.id)).to.be.revertedWithCustomError(
        fundora,
        "CampaignNotSuccessful",
      );

      // 3. Failed campaign (deadline passed, goal unmet)
      const c3 = await createDefaultCampaign(fundora, creator, {
        goal: ethers.parseEther("2"),
        durationDays: 5n,
      });
      await fundora.connect(donor1).donate(c3.id, { value: ethers.parseEther("0.2") });

      await time.increase(5 * DAY);
      await expect(fundora.connect(creator).withdraw(c3.id)).to.be.revertedWithCustomError(
        fundora,
        "CampaignNotSuccessful",
      );

      // 4. Double-withdraw on c1
      await fundora.connect(creator).withdraw(c1.id);
      await expect(fundora.connect(creator).withdraw(c1.id)).to.be.revertedWithCustomError(
        fundora,
        "CampaignNotSuccessful",
      );
    });

    it("reverts with TransferFailed if creator contract rejects ETH and keeps state intact", async function () {
      const { fundora, donor1 } = await loadFixture(deployFundoraFixture);
      const RejectingFactory = await ethers.getContractFactory("RejectingReceiver");
      const rejecting = await RejectingFactory.deploy(await fundora.getAddress());
      await rejecting.waitForDeployment();

      await rejecting.createCampaign(ethers.parseEther("0.2"), 1n);
      const id = await fundora.campaignCount();

      await fundora.connect(donor1).donate(id, { value: ethers.parseEther("0.2") });
      await time.increase(DAY);

      await expect(rejecting.triggerWithdraw(id)).to.be.revertedWithCustomError(
        fundora,
        "TransferFailed",
      );

      const campaign = await fundora.getCampaign(id);
      expect(campaign.balance).to.equal(ethers.parseEther("0.2"));
      expect(campaign.status).to.equal(Status.Successful);
    });
  });

  describe("refund", function () {
    it("allows independent donors to refund on Failed campaign without mutating totalRaised", async function () {
      const { fundora, creator, donor1, donor2 } = await loadFixture(deployFundoraFixture);
      const { id } = await createDefaultCampaign(fundora, creator, {
        goal: ethers.parseEther("5"),
        durationDays: 3n,
      });

      const d1Amount = ethers.parseEther("0.4");
      const d2Amount = ethers.parseEther("0.6");
      await fundora.connect(donor1).donate(id, { value: d1Amount });
      await fundora.connect(donor2).donate(id, { value: d2Amount });

      await time.increase(3 * DAY);
      expect(await fundora.getStatus(id)).to.equal(Status.Failed);

      const balBefore1 = await ethers.provider.getBalance(donor1.address);
      const tx1 = await fundora.connect(donor1).refund(id);
      const rec1 = await tx1.wait();
      const gas1 = rec1!.gasUsed * rec1!.gasPrice;
      const balAfter1 = await ethers.provider.getBalance(donor1.address);

      await expect(tx1).to.emit(fundora, "Refunded").withArgs(id, donor1.address, d1Amount);
      expect(balAfter1 - balBefore1 + gas1).to.equal(d1Amount);
      expect(await fundora.donationOf(id, donor1.address)).to.equal(0n);
      expect((await fundora.getCampaign(id)).balance).to.equal(d2Amount);
      expect((await fundora.getCampaign(id)).totalRaised).to.equal(d1Amount + d2Amount);

      await expect(fundora.connect(donor2).refund(id))
        .to.emit(fundora, "Refunded")
        .withArgs(id, donor2.address, d2Amount);

      expect((await fundora.getCampaign(id)).balance).to.equal(0n);
      expect((await fundora.getCampaign(id)).totalRaised).to.equal(d1Amount + d2Amount);
    });

    it("allows refund on Cancelled campaign even when goal was already reached", async function () {
      const { fundora, creator, donor1 } = await loadFixture(deployFundoraFixture);
      const { id } = await createDefaultCampaign(fundora, creator, {
        goal: ethers.parseEther("0.5"),
        durationDays: 7n,
      });

      const amount = ethers.parseEther("0.8");
      await fundora.connect(donor1).donate(id, { value: amount });
      await fundora.connect(creator).cancelCampaign(id);

      await expect(fundora.connect(donor1).refund(id))
        .to.emit(fundora, "Refunded")
        .withArgs(id, donor1.address, amount);

      expect(await fundora.donationOf(id, donor1.address)).to.equal(0n);
      expect((await fundora.getCampaign(id)).balance).to.equal(0n);
    });

    it("reverts with RefundNotAvailable on Active, Successful, and Withdrawn campaigns", async function () {
      const { fundora, creator, donor1 } = await loadFixture(deployFundoraFixture);
      const { id } = await createDefaultCampaign(fundora, creator, {
        goal: ethers.parseEther("0.2"),
        durationDays: 2n,
      });

      await fundora.connect(donor1).donate(id, { value: ethers.parseEther("0.2") });

      // Active
      await expect(fundora.connect(donor1).refund(id)).to.be.revertedWithCustomError(
        fundora,
        "RefundNotAvailable",
      );

      // Successful
      await time.increase(2 * DAY);
      await expect(fundora.connect(donor1).refund(id)).to.be.revertedWithCustomError(
        fundora,
        "RefundNotAvailable",
      );

      // Withdrawn
      await fundora.connect(creator).withdraw(id);
      await expect(fundora.connect(donor1).refund(id)).to.be.revertedWithCustomError(
        fundora,
        "RefundNotAvailable",
      );
    });

    it("reverts with CampaignNotFound and NothingToRefund (non-donor & double-refund)", async function () {
      const { fundora, creator, donor1, other } = await loadFixture(deployFundoraFixture);
      const { id } = await createDefaultCampaign(fundora, creator, {
        goal: ethers.parseEther("2"),
        durationDays: 1n,
      });

      await expect(fundora.connect(donor1).refund(0n)).to.be.revertedWithCustomError(
        fundora,
        "CampaignNotFound",
      );
      await expect(fundora.connect(donor1).refund(99n)).to.be.revertedWithCustomError(
        fundora,
        "CampaignNotFound",
      );

      await fundora.connect(donor1).donate(id, { value: ethers.parseEther("0.1") });
      await time.increase(DAY);

      // Non-donor
      await expect(fundora.connect(other).refund(id)).to.be.revertedWithCustomError(
        fundora,
        "NothingToRefund",
      );

      // Double-refund
      await fundora.connect(donor1).refund(id);
      await expect(fundora.connect(donor1).refund(id)).to.be.revertedWithCustomError(
        fundora,
        "NothingToRefund",
      );
    });

    it("reverts with TransferFailed if donor contract rejects ETH on refund", async function () {
      const { fundora, creator } = await loadFixture(deployFundoraFixture);
      const RejectingFactory = await ethers.getContractFactory("RejectingReceiver");
      const rejecting = await RejectingFactory.deploy(await fundora.getAddress());
      await rejecting.waitForDeployment();

      const { id } = await createDefaultCampaign(fundora, creator, {
        goal: ethers.parseEther("2"),
        durationDays: 1n,
      });

      await rejecting.donate(id, { value: ethers.parseEther("0.1") });
      await time.increase(DAY);

      await expect(rejecting.triggerRefund(id)).to.be.revertedWithCustomError(
        fundora,
        "TransferFailed",
      );
      expect(await fundora.donationOf(id, await rejecting.getAddress())).to.equal(
        ethers.parseEther("0.1"),
      );
    });
  });

  describe("cancelCampaign", function () {
    it("allows creator to cancel active campaign and emits CampaignCancelled", async function () {
      const { fundora, creator } = await loadFixture(deployFundoraFixture);
      const { id } = await createDefaultCampaign(fundora, creator);

      await expect(fundora.connect(creator).cancelCampaign(id))
        .to.emit(fundora, "CampaignCancelled")
        .withArgs(id, creator.address);

      expect(await fundora.getStatus(id)).to.equal(Status.Cancelled);
    });

    it("reverts with CampaignNotFound, NotCreator, and CampaignNotActive", async function () {
      const { fundora, creator, other } = await loadFixture(deployFundoraFixture);
      const c1 = await createDefaultCampaign(fundora, creator, { durationDays: 1n });
      const c2 = await createDefaultCampaign(fundora, creator, { durationDays: 2n });

      await expect(fundora.connect(creator).cancelCampaign(0n)).to.be.revertedWithCustomError(
        fundora,
        "CampaignNotFound",
      );
      await expect(fundora.connect(creator).cancelCampaign(99n)).to.be.revertedWithCustomError(
        fundora,
        "CampaignNotFound",
      );
      await expect(fundora.connect(other).cancelCampaign(c1.id)).to.be.revertedWithCustomError(
        fundora,
        "NotCreator",
      );

      // Already cancelled
      await fundora.connect(creator).cancelCampaign(c1.id);
      await expect(fundora.connect(creator).cancelCampaign(c1.id)).to.be.revertedWithCustomError(
        fundora,
        "CampaignNotActive",
      );

      // After deadline
      await time.increase(2 * DAY);
      await expect(fundora.connect(creator).cancelCampaign(c2.id)).to.be.revertedWithCustomError(
        fundora,
        "CampaignNotActive",
      );
    });
  });

  describe("view functions (getStatus, getCampaign, getCampaigns)", function () {
    it("handles exact deadline boundary and reverts getCampaign/getStatus for invalid id", async function () {
      const { fundora, creator, donor1 } = await loadFixture(deployFundoraFixture);
      const { id } = await createDefaultCampaign(fundora, creator, {
        goal: ethers.parseEther("0.5"),
        durationDays: 2n,
      });

      await expect(fundora.getStatus(0n)).to.be.revertedWithCustomError(
        fundora,
        "CampaignNotFound",
      );
      await expect(fundora.getStatus(99n)).to.be.revertedWithCustomError(
        fundora,
        "CampaignNotFound",
      );
      await expect(fundora.getCampaign(0n)).to.be.revertedWithCustomError(
        fundora,
        "CampaignNotFound",
      );
      await expect(fundora.getCampaign(99n)).to.be.revertedWithCustomError(
        fundora,
        "CampaignNotFound",
      );

      const campaign = await fundora.getCampaign(id);
      await fundora.connect(donor1).donate(id, { value: ethers.parseEther("0.5") });

      // 1 second before deadline -> Active
      await time.increaseTo(campaign.deadline - 1n);
      expect(await fundora.getStatus(id)).to.equal(Status.Active);

      // Exact deadline -> Successful (block.timestamp >= deadline)
      await time.increaseTo(campaign.deadline);
      expect(await fundora.getStatus(id)).to.equal(Status.Successful);
    });

    it("paginates campaigns properly and clamps limit to MAX_PAGE_LIMIT (50)", async function () {
      const { fundora, creator } = await loadFixture(deployFundoraFixture);

      // Empty when no campaigns
      expect(await fundora.getCampaigns(0n, 10n)).to.have.lengthOf(0);

      for (let i = 0; i < 55; i++) {
        await createDefaultCampaign(fundora, creator, {
          title: `Campaign #${i + 1}`,
        });
      }

      // Limit > 50 clamped to 50
      const page1 = await fundora.getCampaigns(0n, 100n);
      expect(page1).to.have.lengthOf(50);
      expect(page1[0].id).to.equal(1n);
      expect(page1[49].id).to.equal(50n);

      // Remaining 5 items
      const page2 = await fundora.getCampaigns(50n, 10n);
      expect(page2).to.have.lengthOf(5);
      expect(page2[0].id).to.equal(51n);
      expect(page2[4].id).to.equal(55n);

      // Out-of-range offset or zero limit returns empty
      expect(await fundora.getCampaigns(55n, 10n)).to.have.lengthOf(0);
      expect(await fundora.getCampaigns(0n, 0n)).to.have.lengthOf(0);
    });
  });

  describe("Security: Reentrancy protection", function () {
    it("blocks reentrancy attempt on refund", async function () {
      const { fundora, creator, donor1 } = await loadFixture(deployFundoraFixture);
      const AttackerFactory = await ethers.getContractFactory("ReentrancyAttacker");
      const attacker = await AttackerFactory.deploy(await fundora.getAddress());
      await attacker.waitForDeployment();

      const { id } = await createDefaultCampaign(fundora, creator, {
        goal: ethers.parseEther("5"),
        durationDays: 1n,
      });

      await fundora.connect(donor1).donate(id, { value: ethers.parseEther("2") });
      await attacker.donateTo(id, { value: ethers.parseEther("1") });

      await time.increase(DAY);

      await attacker.attackRefund(id);

      expect(await attacker.reentryAttempts()).to.equal(1n);
      expect(await attacker.lastReentrySucceeded()).to.equal(false);
      expect(await ethers.provider.getBalance(await attacker.getAddress())).to.equal(
        ethers.parseEther("1"),
      );
      expect(await ethers.provider.getBalance(await fundora.getAddress())).to.equal(
        ethers.parseEther("2"),
      );
      expect((await fundora.getCampaign(id)).balance).to.equal(ethers.parseEther("2"));
    });

    it("blocks reentrancy attempt on withdraw", async function () {
      const { fundora, donor1, donor2 } = await loadFixture(deployFundoraFixture);
      const AttackerFactory = await ethers.getContractFactory("ReentrancyAttacker");
      const attacker = await AttackerFactory.deploy(await fundora.getAddress());
      await attacker.waitForDeployment();

      // Create another unrelated campaign to hold extra ETH inside Fundora
      const otherCampaign = await createDefaultCampaign(fundora, donor2, {
        goal: ethers.parseEther("5"),
        durationDays: 10n,
      });
      await fundora.connect(donor2).donate(otherCampaign.id, { value: ethers.parseEther("3") });

      // Attacker creates campaign and receives 1 ETH
      await attacker.createTargetCampaign(ethers.parseEther("1"), 1n);
      const attackerCampaignId = await fundora.campaignCount();
      await fundora.connect(donor1).donate(attackerCampaignId, { value: ethers.parseEther("1") });

      await time.increase(DAY);

      await attacker.attackWithdraw(attackerCampaignId);

      expect(await attacker.reentryAttempts()).to.equal(1n);
      expect(await attacker.lastReentrySucceeded()).to.equal(false);
      expect(await ethers.provider.getBalance(await attacker.getAddress())).to.equal(
        ethers.parseEther("1"),
      );
      expect(await ethers.provider.getBalance(await fundora.getAddress())).to.equal(
        ethers.parseEther("3"),
      );
      expect((await fundora.getCampaign(attackerCampaignId)).status).to.equal(Status.Withdrawn);
    });

    it("blocks cross-function reentrancy between refund and withdraw", async function () {
      const { fundora, creator, donor1 } = await loadFixture(deployFundoraFixture);
      const AttackerFactory = await ethers.getContractFactory("ReentrancyAttacker");
      const attacker = await AttackerFactory.deploy(await fundora.getAddress());
      await attacker.waitForDeployment();

      // Campaign 1 (created by attacker, will succeed)
      await attacker.createTargetCampaign(ethers.parseEther("1"), 1n);
      const successId = await fundora.campaignCount();
      await fundora.connect(donor1).donate(successId, { value: ethers.parseEther("1") });

      // Campaign 2 (created by creator, will fail; attacker donates 0.5 ETH)
      const failedCampaign = await createDefaultCampaign(fundora, creator, {
        goal: ethers.parseEther("5"),
        durationDays: 1n,
      });
      await attacker.donateTo(failedCampaign.id, { value: ethers.parseEther("0.5") });

      await time.increase(DAY);

      // Try re-entering withdraw(successId) during refund(failedCampaign.id)
      await attacker.attackCrossRefundToWithdraw(failedCampaign.id, successId);
      expect(await attacker.reentryAttempts()).to.equal(1n);
      expect(await attacker.lastReentrySucceeded()).to.equal(false);
      expect((await fundora.getCampaign(successId)).status).to.equal(Status.Successful);

      // Campaign 3 (cancelled; attacker donates 0.2 ETH) to test withdraw -> refund reentrancy
      const cancelledCampaign = await createDefaultCampaign(fundora, creator, {
        goal: ethers.parseEther("2"),
        durationDays: 5n,
      });
      await attacker.donateTo(cancelledCampaign.id, { value: ethers.parseEther("0.2") });
      await fundora.connect(creator).cancelCampaign(cancelledCampaign.id);

      // Try re-entering refund(cancelledCampaign.id) during withdraw(successId)
      await attacker.attackCrossWithdrawToRefund(successId, cancelledCampaign.id);
      expect(await attacker.reentryAttempts()).to.equal(1n);
      expect(await attacker.lastReentrySucceeded()).to.equal(false);
      expect(await fundora.donationOf(cancelledCampaign.id, await attacker.getAddress())).to.equal(
        ethers.parseEther("0.2"),
      );
    });
  });

  describe("Invariants", function () {
    it("reconciles campaign and donor balances after each seeded lifecycle action", async function () {
      const { fundora, creator, donor1, donor2, donor3 } = await loadFixture(deployFundoraFixture);
      const donors = [donor1, donor2, donor3];
      const address = await fundora.getAddress();
      let seed = 1729;
      const choose = (count: number): number => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return Math.floor((seed / 2 ** 32) * count);
      };
      const ids: bigint[] = [];
      for (let i = 0; i < 4; i++) {
        const { id } = await createDefaultCampaign(fundora, creator, {
          goal: ethers.parseEther("0.01"), durationDays: BigInt(i + 1),
        });
        ids.push(id);
      }
      for (let step = 0; step < 48; step++) {
        const id = ids[choose(ids.length)];
        const donor = donors[choose(donors.length)];
        const status = Number(await fundora.getStatus(id));
        if (step % 10 === 9) {
          await time.increase(DAY);
        } else if (status === Status.Active) {
          if (choose(12) === 0) {
            await fundora.connect(creator).cancelCampaign(id);
          } else {
            const value = ethers.parseEther("0.001") * BigInt(choose(8) + 1);
            await fundora.connect(donor).donate(id, { value });
          }
        } else if (status === Status.Successful) {
          await fundora.connect(creator).withdraw(id);
        } else if ((status === Status.Failed || status === Status.Cancelled) &&
                   await fundora.donationOf(id, donor.address) > 0n) {
          await fundora.connect(donor).refund(id);
        }

        let total = 0n;
        for (const campaignId of ids) {
          const campaign = await fundora.getCampaign(campaignId);
          const amounts = await Promise.all(donors.map((d) => fundora.donationOf(campaignId, d.address)));
          const expected = campaign.status === BigInt(Status.Withdrawn)
            ? 0n : amounts.reduce((sum, value) => sum + value, 0n);
          expect(campaign.balance).to.equal(expected);
          total += campaign.balance;
        }
        expect(await ethers.provider.getBalance(address)).to.equal(total);
      }
    });

    it("preserves balance accounting invariants across mixed lifecycle operations", async function () {
      const { fundora, creator, donor1, donor2, donor3 } = await loadFixture(deployFundoraFixture);
      const donors = [creator, donor1, donor2, donor3];

      // Create 4 campaigns covering all terminal states
      const cSuccess = await createDefaultCampaign(fundora, creator, {
        title: "Success Campaign",
        goal: ethers.parseEther("0.5"),
        durationDays: 2n,
      });
      const cFail = await createDefaultCampaign(fundora, creator, {
        title: "Failed Campaign",
        goal: ethers.parseEther("3"),
        durationDays: 2n,
      });
      const cCancel = await createDefaultCampaign(fundora, donor1, {
        title: "Cancelled Campaign",
        goal: ethers.parseEther("1"),
        durationDays: 5n,
      });
      const cActive = await createDefaultCampaign(fundora, donor2, {
        title: "Still Active Campaign",
        goal: ethers.parseEther("2"),
        durationDays: 15n,
      });

      const ids = [cSuccess.id, cFail.id, cCancel.id, cActive.id];

      // Mixed donations
      await fundora.connect(donor1).donate(cSuccess.id, { value: ethers.parseEther("0.3") });
      await fundora.connect(donor2).donate(cSuccess.id, { value: ethers.parseEther("0.4") });
      await fundora.connect(donor1).donate(cFail.id, { value: ethers.parseEther("0.25") });
      await fundora.connect(donor3).donate(cFail.id, { value: ethers.parseEther("0.5") });
      await fundora.connect(donor2).donate(cCancel.id, { value: ethers.parseEther("0.8") });
      await fundora.connect(donor3).donate(cCancel.id, { value: ethers.parseEther("0.3") });
      await fundora.connect(creator).donate(cActive.id, { value: ethers.parseEther("0.2") });

      // Cancel cCancel while active
      await fundora.connect(donor1).cancelCampaign(cCancel.id);

      // Partial refund on cancelled campaign
      await fundora.connect(donor2).refund(cCancel.id);

      // Advance time by 3 days: cSuccess -> Successful, cFail -> Failed, cActive -> Active
      await time.increase(3 * DAY);

      // Withdraw cSuccess and partial refund on cFail
      await fundora.connect(creator).withdraw(cSuccess.id);
      await fundora.connect(donor1).refund(cFail.id);

      // Check invariants across all campaigns
      let sumBalances = 0n;
      for (const id of ids) {
        const campaign = await fundora.getCampaign(id);
        sumBalances += campaign.balance;

        let sumDonations = 0n;
        for (const donor of donors) {
          sumDonations += await fundora.donationOf(id, donor.address);
        }

        if (campaign.status === BigInt(Status.Withdrawn)) {
          expect(campaign.balance).to.equal(0n);
        } else {
          expect(sumDonations).to.equal(campaign.balance);
        }
      }

      const contractEthBalance = await ethers.provider.getBalance(await fundora.getAddress());
      expect(contractEthBalance).to.be.greaterThanOrEqual(sumBalances);
      expect(contractEthBalance).to.equal(sumBalances);
    });

    it("keeps campaign accounting intact under forced ETH injection and preserves immutable fields", async function () {
      const { fundora, creator, donor1 } = await loadFixture(deployFundoraFixture);
      const goal = ethers.parseEther("0.5");
      const { id } = await createDefaultCampaign(fundora, creator, {
        goal,
        durationDays: 2n,
      });

      const initial = await fundora.getCampaign(id);
      await fundora.connect(donor1).donate(id, { value: goal });

      // Simulate forced ETH (e.g. via selfdestruct / coinbase) bypassing donate()
      const fundoraAddr = await fundora.getAddress();
      const forcedExtra = ethers.parseEther("10");
      await ethers.provider.send("hardhat_setBalance", [
        fundoraAddr,
        ethers.toBeHex(goal + forcedExtra),
      ]);

      await time.increase(2 * DAY);

      // Creator withdraw must transfer only campaign.balance (0.5 ETH), not forced ETH
      const balBefore = await ethers.provider.getBalance(creator.address);
      const tx = await fundora.connect(creator).withdraw(id);
      const receipt = await tx.wait();
      const gasCost = receipt!.gasUsed * receipt!.gasPrice;
      const balAfter = await ethers.provider.getBalance(creator.address);

      expect(balAfter - balBefore + gasCost).to.equal(goal);

      const after = await fundora.getCampaign(id);
      expect(after.balance).to.equal(0n);
      // Invariant #1: contract balance >= sum(campaign.balance)
      expect(await ethers.provider.getBalance(fundoraAddr)).to.equal(forcedExtra);
      // Invariant #5: creator, goal, deadline are immutable
      expect(after.creator).to.equal(initial.creator);
      expect(after.goal).to.equal(initial.goal);
      expect(after.deadline).to.equal(initial.deadline);
    });
  });
});
