// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IAgentIdentityCheck {
    function isActiveAgent(uint256 agentId) external view returns (bool);
}

interface ITaskRegistryCheck {
    function getTaskOutcomeData(
        uint256 taskId
    ) external view returns (uint256 assignedAgentId, uint8 status, bool verified);
}

/**
 * @title AgentReputation
 * @notice On-chain verifiable reputation ledger strictly gated by verified task outcomes.
 */
contract AgentReputation is AccessControl, ReentrancyGuard {
    bytes32 public constant REPUTATION_UPDATER_ROLE =
        keccak256("REPUTATION_UPDATER_ROLE");

    uint256 public constant BASE_REPUTATION = 50;
    uint256 public constant MAX_REPUTATION = 100;

    struct ReputationState {
        uint256 score;
        uint256 successfulTasks;
        uint256 failedTasks;
        uint256 verifiedTasks;
        bool initialized;
    }

    struct ReputationEntry {
        uint256 taskId;
        int256 scoreDelta;
        uint256 newScore;
        bool success;
        string reason;
        uint256 timestamp;
    }

    IAgentIdentityCheck public immutable agentIdentity;
    ITaskRegistryCheck public immutable taskRegistry;

    mapping(uint256 => ReputationState) private _scores;
    mapping(uint256 => ReputationEntry[]) private _history;
    mapping(uint256 => bool) public processedTasks;

    event ReputationUpdated(
        uint256 indexed agentId,
        uint256 indexed taskId,
        bool success,
        int256 scoreDelta,
        uint256 newScore,
        string reason,
        uint256 timestamp
    );

    error InactiveAgent(uint256 agentId);
    error InvalidScoreDelta(int256 delta);
    error TaskAlreadyProcessed(uint256 taskId);
    error TaskAgentMismatch(uint256 taskId, uint256 expectedAgentId);
    error TaskNotVerifiedOrFinalized(uint256 taskId, uint8 status, bool verified);

    constructor(
        address admin,
        address agentIdentityAddress,
        address taskRegistryAddress
    ) {
        agentIdentity = IAgentIdentityCheck(agentIdentityAddress);
        taskRegistry = ITaskRegistryCheck(taskRegistryAddress);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(REPUTATION_UPDATER_ROLE, admin);
    }

    function recordOutcome(
        uint256 agentId,
        uint256 taskId,
        bool success,
        int256 scoreDelta,
        string calldata reason
    ) external onlyRole(REPUTATION_UPDATER_ROLE) nonReentrant {
        if (!agentIdentity.isActiveAgent(agentId)) revert InactiveAgent(agentId);
        if (processedTasks[taskId]) revert TaskAlreadyProcessed(taskId);
        if (scoreDelta == 0 || scoreDelta < -25 || scoreDelta > 25) {
            revert InvalidScoreDelta(scoreDelta);
        }
        if (success && scoreDelta < 0) revert InvalidScoreDelta(scoreDelta);
        if (!success && scoreDelta > 0) revert InvalidScoreDelta(scoreDelta);

        (uint256 assignedAgentId, uint8 taskStatus, bool verified) = taskRegistry
            .getTaskOutcomeData(taskId);
        if (assignedAgentId != agentId) {
            revert TaskAgentMismatch(taskId, assignedAgentId);
        }

        // TaskStatus: 3 = Verified, 4 = Failed
        if (success && (!verified || taskStatus != 3)) {
            revert TaskNotVerifiedOrFinalized(taskId, taskStatus, verified);
        }
        if (!success && taskStatus != 4) {
            revert TaskNotVerifiedOrFinalized(taskId, taskStatus, verified);
        }

        processedTasks[taskId] = true;

        ReputationState storage state = _scores[agentId];
        if (!state.initialized) {
            state.score = BASE_REPUTATION;
            state.initialized = true;
        }

        int256 nextScore = int256(state.score) + scoreDelta;
        if (nextScore < 0) nextScore = 0;
        if (nextScore > int256(MAX_REPUTATION)) nextScore = int256(MAX_REPUTATION);

        state.score = uint256(nextScore);
        if (success) {
            state.successfulTasks += 1;
            state.verifiedTasks += 1;
        } else {
            state.failedTasks += 1;
        }

        _history[agentId].push(
            ReputationEntry({
                taskId: taskId,
                scoreDelta: scoreDelta,
                newScore: state.score,
                success: success,
                reason: reason,
                timestamp: block.timestamp
            })
        );

        emit ReputationUpdated(
            agentId,
            taskId,
            success,
            scoreDelta,
            state.score,
            reason,
            block.timestamp
        );
    }

    function getReputation(
        uint256 agentId
    )
        external
        view
        returns (
            uint256 score,
            uint256 successfulTasks,
            uint256 failedTasks,
            uint256 verifiedTasks,
            bool initialized
        )
    {
        ReputationState storage state = _scores[agentId];
        uint256 effectiveScore = state.initialized ? state.score : BASE_REPUTATION;
        return (
            effectiveScore,
            state.successfulTasks,
            state.failedTasks,
            state.verifiedTasks,
            state.initialized
        );
    }

    function getReputationHistory(
        uint256 agentId
    ) external view returns (ReputationEntry[] memory) {
        return _history[agentId];
    }
}
