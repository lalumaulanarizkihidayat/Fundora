// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title Fundora
 * @notice Decentralized all-or-nothing Ethereum crowdfunding contract with pull-based refunds.
 * @dev Campaign metadata is stored concisely on-chain for MVP reliability without backend dependencies.
 *      There is intentionally no admin or owner role that can access or redirect campaign funds.
 */
contract Fundora is ReentrancyGuard {
    /*//////////////////////////////////////////////////////////////
                                CONSTANTS
    //////////////////////////////////////////////////////////////*/

    uint256 public constant MIN_GOAL = 0.01 ether;
    uint256 public constant MIN_DONATION = 0.001 ether;
    uint256 public constant MIN_DURATION_DAYS = 1;
    uint256 public constant MAX_DURATION_DAYS = 90;
    uint256 public constant MAX_TITLE_LENGTH = 100;
    uint256 public constant MAX_DESCRIPTION_LENGTH = 500;
    uint256 public constant MAX_CATEGORY_LENGTH = 32;
    uint256 public constant MAX_IMAGE_URL_LENGTH = 250;
    uint256 public constant MAX_PAGE_LIMIT = 50;

    /*//////////////////////////////////////////////////////////////
                                 TYPES
    //////////////////////////////////////////////////////////////*/

    enum Status {
        Active,
        Successful,
        Failed,
        Cancelled,
        Withdrawn
    }

    struct Campaign {
        address creator;
        bool cancelled;
        bool withdrawn;
        uint256 goal;
        uint256 deadline;
        uint256 totalRaised;
        uint256 balance;
        string title;
        string description;
        string category;
        string imageUrl;
    }

    struct CampaignView {
        uint256 id;
        address creator;
        string title;
        string description;
        string category;
        string imageUrl;
        uint256 goal;
        uint256 deadline;
        uint256 totalRaised;
        uint256 balance;
        Status status;
    }

    /*//////////////////////////////////////////////////////////////
                                STORAGE
    //////////////////////////////////////////////////////////////*/

    uint256 public campaignCount;
    mapping(uint256 => Campaign) private campaigns;
    mapping(uint256 => mapping(address => uint256)) public donations;

    /*//////////////////////////////////////////////////////////////
                                 EVENTS
    //////////////////////////////////////////////////////////////*/

    event CampaignCreated(
        uint256 indexed id,
        address indexed creator,
        string title,
        string category,
        uint256 goal,
        uint256 deadline
    );

    event Donated(
        uint256 indexed id,
        address indexed donor,
        uint256 amount,
        uint256 totalRaised
    );

    event Withdrawn(
        uint256 indexed id,
        address indexed creator,
        uint256 amount
    );

    event Refunded(
        uint256 indexed id,
        address indexed donor,
        uint256 amount
    );

    event CampaignCancelled(
        uint256 indexed id,
        address indexed creator
    );

    /*//////////////////////////////////////////////////////////////
                             CUSTOM ERRORS
    //////////////////////////////////////////////////////////////*/

    error CampaignNotFound();
    error CampaignNotActive();
    error CampaignNotSuccessful();
    error RefundNotAvailable();
    error NothingToRefund();
    error NotCreator();
    error InvalidTitle();
    error InvalidDescription();
    error InvalidCategory();
    error InvalidImageUrl();
    error GoalTooLow();
    error InvalidDuration();
    error DonationTooLow();
    error TransferFailed();

    /*//////////////////////////////////////////////////////////////
                           EXTERNAL FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Creates a new all-or-nothing crowdfunding campaign.
     * @param title Campaign title (1 to 100 bytes).
     * @param description Concise campaign description (1 to 500 bytes).
     * @param category Campaign category identifier (1 to 32 bytes).
     * @param imageUrl Optional external image URL (0 to 250 bytes).
     * @param goal Funding goal in wei (at least MIN_GOAL).
     * @param durationDays Campaign duration in days (1 to 90).
     * @return id Newly assigned 1-based campaign ID.
     */
    function createCampaign(
        string calldata title,
        string calldata description,
        string calldata category,
        string calldata imageUrl,
        uint256 goal,
        uint256 durationDays
    ) external returns (uint256 id) {
        _validateCampaignInputs(title, description, category, imageUrl, goal, durationDays);

        id = ++campaignCount;
        uint256 deadline = block.timestamp + (durationDays * 1 days);

        Campaign storage campaign = campaigns[id];
        campaign.creator = msg.sender;
        campaign.goal = goal;
        campaign.deadline = deadline;
        campaign.title = title;
        campaign.description = description;
        campaign.category = category;
        campaign.imageUrl = imageUrl;

        emit CampaignCreated(id, msg.sender, title, category, goal, deadline);
    }

    /**
     * @notice Contributes native ETH to an active campaign.
     * @dev Over-funding before the deadline and repeated donations are permitted.
     * @param id Target campaign ID.
     */
    function donate(uint256 id) external payable {
        if (getStatus(id) != Status.Active) revert CampaignNotActive();
        if (msg.value < MIN_DONATION) revert DonationTooLow();

        Campaign storage campaign = campaigns[id];
        donations[id][msg.sender] += msg.value;
        campaign.totalRaised += msg.value;
        campaign.balance += msg.value;

        emit Donated(id, msg.sender, msg.value, campaign.totalRaised);
    }

    /**
     * @notice Withdraws all raised funds to the campaign creator once successful.
     * @dev Uses Checks-Effects-Interactions and ReentrancyGuard.
     * @param id Target campaign ID.
     */
    function withdraw(uint256 id) external nonReentrant {
        if (id == 0 || id > campaignCount) revert CampaignNotFound();

        Campaign storage campaign = campaigns[id];
        if (msg.sender != campaign.creator) revert NotCreator();
        if (getStatus(id) != Status.Successful) revert CampaignNotSuccessful();

        uint256 amount = campaign.balance;
        campaign.withdrawn = true;
        campaign.balance = 0;

        (bool ok, ) = payable(campaign.creator).call{value: amount}("");
        if (!ok) revert TransferFailed();

        emit Withdrawn(id, campaign.creator, amount);
    }

    /**
     * @notice Claims a full pull-based refund of the caller's donations for a failed or cancelled campaign.
     * @dev Uses Checks-Effects-Interactions and ReentrancyGuard.
     * @param id Target campaign ID.
     */
    function refund(uint256 id) external nonReentrant {
        Status status = getStatus(id);
        if (status != Status.Failed && status != Status.Cancelled) {
            revert RefundNotAvailable();
        }

        uint256 amount = donations[id][msg.sender];
        if (amount == 0) revert NothingToRefund();

        Campaign storage campaign = campaigns[id];
        donations[id][msg.sender] = 0;
        campaign.balance -= amount;

        (bool ok, ) = payable(msg.sender).call{value: amount}("");
        if (!ok) revert TransferFailed();

        emit Refunded(id, msg.sender, amount);
    }

    /**
     * @notice Cancels an active campaign so donors can immediately claim refunds.
     * @param id Target campaign ID.
     */
    function cancelCampaign(uint256 id) external {
        if (id == 0 || id > campaignCount) revert CampaignNotFound();

        Campaign storage campaign = campaigns[id];
        if (msg.sender != campaign.creator) revert NotCreator();
        if (getStatus(id) != Status.Active) revert CampaignNotActive();

        campaign.cancelled = true;

        emit CampaignCancelled(id, campaign.creator);
    }

    /*//////////////////////////////////////////////////////////////
                             VIEW FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @notice Returns the derived lifecycle status of a campaign.
     * @param id Target campaign ID.
     * @return Current campaign Status enum value.
     */
    function getStatus(uint256 id) public view returns (Status) {
        if (id == 0 || id > campaignCount) revert CampaignNotFound();

        Campaign storage campaign = campaigns[id];
        if (campaign.withdrawn) return Status.Withdrawn;
        if (campaign.cancelled) return Status.Cancelled;
        if (block.timestamp < campaign.deadline) return Status.Active;
        if (campaign.totalRaised >= campaign.goal) return Status.Successful;
        return Status.Failed;
    }

    /**
     * @notice Returns complete details and derived status of a single campaign.
     * @param id Target campaign ID.
     * @return CampaignView struct containing campaign data and derived status.
     */
    function getCampaign(uint256 id) external view returns (CampaignView memory) {
        if (id == 0 || id > campaignCount) revert CampaignNotFound();
        return _toCampaignView(id);
    }

    /**
     * @notice Returns a paginated list of campaigns ordered by ascending campaign ID.
     * @param offset Zero-based starting index (offset 0 starts from campaign ID 1).
     * @param limit Maximum number of campaigns to return (clamped to MAX_PAGE_LIMIT).
     * @return result Array of CampaignView structs.
     */
    function getCampaigns(
        uint256 offset,
        uint256 limit
    ) external view returns (CampaignView[] memory result) {
        uint256 total = campaignCount;
        if (offset >= total || limit == 0) {
            return new CampaignView[](0);
        }

        uint256 cappedLimit = limit > MAX_PAGE_LIMIT ? MAX_PAGE_LIMIT : limit;
        uint256 remaining = total - offset;
        uint256 count = remaining < cappedLimit ? remaining : cappedLimit;

        result = new CampaignView[](count);
        for (uint256 i = 0; i < count; i++) {
            result[i] = _toCampaignView(offset + i + 1);
        }
    }

    /**
     * @notice Returns the refundable/recorded donation amount of a donor for a campaign.
     * @param id Target campaign ID.
     * @param donor Donor wallet address.
     * @return Contribution amount in wei (0 if none or already refunded).
     */
    function donationOf(uint256 id, address donor) external view returns (uint256) {
        return donations[id][donor];
    }

    /*//////////////////////////////////////////////////////////////
                           INTERNAL HELPERS
    //////////////////////////////////////////////////////////////*/

    function _validateCampaignInputs(
        string calldata title,
        string calldata description,
        string calldata category,
        string calldata imageUrl,
        uint256 goal,
        uint256 durationDays
    ) internal pure {
        if (bytes(title).length == 0 || bytes(title).length > MAX_TITLE_LENGTH) {
            revert InvalidTitle();
        }
        if (bytes(description).length == 0 || bytes(description).length > MAX_DESCRIPTION_LENGTH) {
            revert InvalidDescription();
        }
        if (bytes(category).length == 0 || bytes(category).length > MAX_CATEGORY_LENGTH) {
            revert InvalidCategory();
        }
        if (bytes(imageUrl).length > MAX_IMAGE_URL_LENGTH) {
            revert InvalidImageUrl();
        }
        if (goal < MIN_GOAL) {
            revert GoalTooLow();
        }
        if (durationDays < MIN_DURATION_DAYS || durationDays > MAX_DURATION_DAYS) {
            revert InvalidDuration();
        }
    }

    function _toCampaignView(uint256 id) internal view returns (CampaignView memory) {
        Campaign storage campaign = campaigns[id];
        return CampaignView({
            id: id,
            creator: campaign.creator,
            title: campaign.title,
            description: campaign.description,
            category: campaign.category,
            imageUrl: campaign.imageUrl,
            goal: campaign.goal,
            deadline: campaign.deadline,
            totalRaised: campaign.totalRaised,
            balance: campaign.balance,
            status: getStatus(id)
        });
    }
}
