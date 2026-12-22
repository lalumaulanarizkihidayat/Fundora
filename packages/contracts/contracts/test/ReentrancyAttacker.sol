// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Fundora} from "../Fundora.sol";

/**
 * @title ReentrancyAttacker
 * @notice Test-only malicious contract attempting to re-enter Fundora.refund and Fundora.withdraw.
 */
contract ReentrancyAttacker {
    enum AttackMode {
        None,
        Refund,
        Withdraw,
        CrossRefundToWithdraw,
        CrossWithdrawToRefund
    }

    Fundora public immutable fundora;
    uint256 public targetCampaignId;
    uint256 public secondaryCampaignId;
    AttackMode public mode;
    uint256 public reentryAttempts;
    bool public lastReentrySucceeded;

    constructor(address fundoraAddress) {
        fundora = Fundora(fundoraAddress);
    }

    /**
     * @notice Creates a campaign with this attacker contract as the creator.
     */
    function createTargetCampaign(uint256 goal, uint256 durationDays) external returns (uint256) {
        targetCampaignId = fundora.createCampaign(
            "Attacker Campaign",
            "Campaign created by test attacker to test withdraw reentrancy.",
            "other",
            "",
            goal,
            durationDays
        );
        return targetCampaignId;
    }

    /**
     * @notice Donates ETH to a campaign on behalf of this attacker contract.
     */
    function donateTo(uint256 campaignId) external payable {
        targetCampaignId = campaignId;
        fundora.donate{value: msg.value}(campaignId);
    }

    /**
     * @notice Starts a refund reentrancy attack on targetCampaignId.
     */
    function attackRefund(uint256 campaignId) external {
        targetCampaignId = campaignId;
        mode = AttackMode.Refund;
        reentryAttempts = 0;
        lastReentrySucceeded = false;
        fundora.refund(campaignId);
        mode = AttackMode.None;
    }

    /**
     * @notice Starts a withdraw reentrancy attack on targetCampaignId.
     */
    function attackWithdraw(uint256 campaignId) external {
        targetCampaignId = campaignId;
        mode = AttackMode.Withdraw;
        reentryAttempts = 0;
        lastReentrySucceeded = false;
        fundora.withdraw(campaignId);
        mode = AttackMode.None;
    }

    /**
     * @notice Starts a cross-function reentrancy attack: calls refund(refundId) and tries to re-enter withdraw(withdrawId).
     */
    function attackCrossRefundToWithdraw(uint256 refundId, uint256 withdrawId) external {
        targetCampaignId = refundId;
        secondaryCampaignId = withdrawId;
        mode = AttackMode.CrossRefundToWithdraw;
        reentryAttempts = 0;
        lastReentrySucceeded = false;
        fundora.refund(refundId);
        mode = AttackMode.None;
    }

    /**
     * @notice Starts a cross-function reentrancy attack: calls withdraw(withdrawId) and tries to re-enter refund(refundId).
     */
    function attackCrossWithdrawToRefund(uint256 withdrawId, uint256 refundId) external {
        targetCampaignId = withdrawId;
        secondaryCampaignId = refundId;
        mode = AttackMode.CrossWithdrawToRefund;
        reentryAttempts = 0;
        lastReentrySucceeded = false;
        fundora.withdraw(withdrawId);
        mode = AttackMode.None;
    }

    receive() external payable {
        if (mode == AttackMode.None || reentryAttempts >= 2) {
            return;
        }
        reentryAttempts++;

        if (mode == AttackMode.Refund) {
            try fundora.refund(targetCampaignId) {
                lastReentrySucceeded = true;
            } catch {
                lastReentrySucceeded = false;
            }
        } else if (mode == AttackMode.Withdraw) {
            try fundora.withdraw(targetCampaignId) {
                lastReentrySucceeded = true;
            } catch {
                lastReentrySucceeded = false;
            }
        } else if (mode == AttackMode.CrossRefundToWithdraw) {
            try fundora.withdraw(secondaryCampaignId) {
                lastReentrySucceeded = true;
            } catch {
                lastReentrySucceeded = false;
            }
        } else if (mode == AttackMode.CrossWithdrawToRefund) {
            try fundora.refund(secondaryCampaignId) {
                lastReentrySucceeded = true;
            } catch {
                lastReentrySucceeded = false;
            }
        }
    }
}
