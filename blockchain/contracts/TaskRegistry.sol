// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IAgentIdentity {
    function isActiveAgent(uint256 agentId) external view returns (bool);
    function getAgentOwner(uint256 agentId) external view returns (address);
}

/**
 * @title TaskRegistry
 * @notice Stores verifiable metadata & cryptographic hashes for BlockMind tasks (no confidential text on-chain).
 */
contract TaskRegistry is AccessControl, ReentrancyGuard {
    bytes32 public constant OPERATOR_ROLE = keccak256("OPERATOR_ROLE");
    bytes32 public constant VERIFIER_ROLE = keccak256("VERIFIER_ROLE");

    enum TaskStatus {
        Created,
        Assigned,
        Completed,
        Verified,
        Failed
    }

    struct TaskRecord {
        uint256 taskId;
        address creator;
        uint256 assignedAgentId;
        uint256 externalTaskId;
        bytes32 specHash;
        bytes32 resultHash;
        TaskStatus status;
        bool verified;
        uint256 createdAt;
        uint256 completedAt;
    }

    IAgentIdentity public immutable agentIdentity;
    uint256 private _nextTaskId = 1;
    mapping(uint256 => TaskRecord) private _tasks;

    event TaskCreated(
        uint256 indexed taskId,
        address indexed creator,
        uint256 externalTaskId,
        bytes32 specHash,
        uint256 timestamp
    );

    event TaskAssigned(
        uint256 indexed taskId,
        uint256 indexed agentId,
        uint256 timestamp
    );

    event TaskCompleted(
        uint256 indexed taskId,
        uint256 indexed agentId,
        bytes32 resultHash,
        uint256 timestamp
    );

    event TaskVerified(
        uint256 indexed taskId,
        uint256 indexed agentId,
        bool approved,
        uint256 timestamp
    );

    error InvalidHash();
    error TaskNotFound(uint256 taskId);
    error InactiveOrMissingAgent(uint256 agentId);
    error UnauthorizedTaskAction(address caller, uint256 taskId);
    error InvalidTaskTransition(TaskStatus currentStatus);

    constructor(address admin, address agentIdentityAddress) {
        agentIdentity = IAgentIdentity(agentIdentityAddress);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(OPERATOR_ROLE, admin);
        _grantRole(VERIFIER_ROLE, admin);
    }

    function createTask(
        bytes32 specHash,
        uint256 externalTaskId
    ) external nonReentrant returns (uint256) {
        if (specHash == bytes32(0)) revert InvalidHash();

        uint256 taskId = _nextTaskId++;
        _tasks[taskId] = TaskRecord({
            taskId: taskId,
            creator: msg.sender,
            assignedAgentId: 0,
            externalTaskId: externalTaskId,
            specHash: specHash,
            resultHash: bytes32(0),
            status: TaskStatus.Created,
            verified: false,
            createdAt: block.timestamp,
            completedAt: 0
        });

        emit TaskCreated(taskId, msg.sender, externalTaskId, specHash, block.timestamp);
        return taskId;
    }

    function assignAgent(uint256 taskId, uint256 agentId) external nonReentrant {
        TaskRecord storage task = _tasks[taskId];
        if (task.taskId == 0) revert TaskNotFound(taskId);
        if (msg.sender != task.creator && !hasRole(OPERATOR_ROLE, msg.sender)) {
            revert UnauthorizedTaskAction(msg.sender, taskId);
        }
        if (task.status != TaskStatus.Created && task.status != TaskStatus.Assigned) {
            revert InvalidTaskTransition(task.status);
        }
        if (!agentIdentity.isActiveAgent(agentId)) {
            revert InactiveOrMissingAgent(agentId);
        }

        task.assignedAgentId = agentId;
        task.status = TaskStatus.Assigned;

        emit TaskAssigned(taskId, agentId, block.timestamp);
    }

    function recordCompletion(
        uint256 taskId,
        bytes32 resultHash
    ) external nonReentrant {
        TaskRecord storage task = _tasks[taskId];
        if (task.taskId == 0) revert TaskNotFound(taskId);
        if (task.status != TaskStatus.Assigned) {
            revert InvalidTaskTransition(task.status);
        }
        if (resultHash == bytes32(0)) revert InvalidHash();

        address agentOwner = agentIdentity.getAgentOwner(task.assignedAgentId);
        if (
            msg.sender != task.creator &&
            msg.sender != agentOwner &&
            !hasRole(OPERATOR_ROLE, msg.sender)
        ) {
            revert UnauthorizedTaskAction(msg.sender, taskId);
        }

        task.resultHash = resultHash;
        task.status = TaskStatus.Completed;
        task.completedAt = block.timestamp;

        emit TaskCompleted(taskId, task.assignedAgentId, resultHash, block.timestamp);
    }

    function verifyTask(uint256 taskId, bool approved) external nonReentrant {
        TaskRecord storage task = _tasks[taskId];
        if (task.taskId == 0) revert TaskNotFound(taskId);
        if (msg.sender != task.creator && !hasRole(VERIFIER_ROLE, msg.sender)) {
            revert UnauthorizedTaskAction(msg.sender, taskId);
        }
        if (task.status != TaskStatus.Completed) {
            revert InvalidTaskTransition(task.status);
        }

        task.verified = approved;
        task.status = approved ? TaskStatus.Verified : TaskStatus.Failed;

        emit TaskVerified(taskId, task.assignedAgentId, approved, block.timestamp);
    }

    function getTask(uint256 taskId) external view returns (TaskRecord memory) {
        if (_tasks[taskId].taskId == 0) revert TaskNotFound(taskId);
        return _tasks[taskId];
    }

    function getTaskOutcomeData(
        uint256 taskId
    ) external view returns (uint256 assignedAgentId, uint8 status, bool verified) {
        TaskRecord storage task = _tasks[taskId];
        if (task.taskId == 0) revert TaskNotFound(taskId);
        return (task.assignedAgentId, uint8(task.status), task.verified);
    }

    function isTaskVerified(uint256 taskId) external view returns (bool) {
        return _tasks[taskId].taskId != 0 && _tasks[taskId].verified;
    }

    function totalTasks() external view returns (uint256) {
        return _nextTaskId - 1;
    }
}
