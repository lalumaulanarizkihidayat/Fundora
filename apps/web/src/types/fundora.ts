export enum CampaignStatus {
  Active = 0,
  Successful = 1,
  Failed = 2,
  Cancelled = 3,
  Withdrawn = 4,
}

export type CampaignCategory =
  | "education"
  | "health"
  | "social"
  | "technology"
  | "environment"
  | "other";

export interface Campaign {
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
  status: CampaignStatus;
}

export interface DonationRecord {
  campaignId: bigint;
  donor: string;
  amount: bigint;
  totalRaised: bigint;
  blockNumber: number;
  logIndex: number;
  txHash: string;
  timestamp?: number;
}

export interface DeployedContractEntry {
  address: string;
  deployBlock: number;
}
