// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Fundora} from "../Fundora.sol";

/**
 * @title RejectingReceiver
 * @notice Test-only contract that rejects incoming ETH transfers to verify TransferFailed behavior.
 */
contract RejectingReceiver {
    Fundora public immutable fundora;

    constructor(address fundoraAddress) {
        fundora = Fundora(fundoraAddress);
    }

    /**
     * @notice Creates a campaign with this rejecting contract as the creator.
     */
    function createCampaign(uint256 goal, uint256 durationDays) external returns (uint256) {
        return fundora.createCampaign(
            "Rejecting Creator",
            "Creator contract that always rejects ETH transfers on withdraw.",
            "other",
            "",
            goal,
            durationDays
        );
    }

    /**
     * @notice Donates ETH to a campaign so refund failure can also be tested.
     */
    function donate(uint256 id) external payable {
        fundora.donate{value: msg.value}(id);
    }

    /**
     * @notice Attempts to withdraw from a campaign as creator.
     */
    function triggerWithdraw(uint256 id) external {
        fundora.withdraw(id);
    }

    /**
     * @notice Attempts to refund from a campaign as donor.
     */
    function triggerRefund(uint256 id) external {
        fundora.refund(id);
    }

    receive() external payable {
        revert("ETH rejected");
    }
}
