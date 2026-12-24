// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/AccessControl.sol";

/**
 * @title AgentIdentity
 * @notice On-chain identity registry for BlockMind autonomous AI agents.
 */
contract AgentIdentity is AccessControl {
    bytes32 public constant OPERATOR_ROLE = keccak256("OPERATOR_ROLE");

    struct AgentRecord {
        uint256 agentId;
        address owner;
        string name;
        string role;
        bytes32 capabilitiesHash;
        uint256 registeredAt;
        bool active;
    }

    uint256 private _nextAgentId = 1;
    mapping(uint256 => AgentRecord) private _agents;
    mapping(bytes32 => bool) private _nameTaken;
    mapping(address => uint256[]) private _ownerAgents;

    event AgentRegistered(
        uint256 indexed agentId,
        address indexed owner,
        string name,
        string role,
        bytes32 capabilitiesHash,
        uint256 timestamp
    );

    event AgentMetadataUpdated(
        uint256 indexed agentId,
        string name,
        string role,
        bytes32 capabilitiesHash,
        bool active,
        uint256 timestamp
    );

    error InvalidOwner();
    error InvalidInput(string field);
    error AgentNotFound(uint256 agentId);
    error DuplicateAgentIdentity(string name);
    error UnauthorizedAgentUpdate(address caller, uint256 agentId);

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(OPERATOR_ROLE, admin);
    }

    function registerAgent(
        address owner,
        string calldata name,
        string calldata role,
        bytes32 capabilitiesHash
    ) external returns (uint256) {
        if (owner == address(0)) revert InvalidOwner();
        if (owner != msg.sender && !hasRole(OPERATOR_ROLE, msg.sender)) {
            revert UnauthorizedAgentUpdate(msg.sender, 0);
        }
        if (bytes(name).length < 2 || bytes(name).length > 120) {
            revert InvalidInput("name");
        }
        if (bytes(role).length < 2 || bytes(role).length > 64) {
            revert InvalidInput("role");
        }

        bytes32 nameKey = _normalizeKey(name);
        if (_nameTaken[nameKey]) {
            revert DuplicateAgentIdentity(name);
        }

        uint256 agentId = _nextAgentId++;
        _nameTaken[nameKey] = true;

        _agents[agentId] = AgentRecord({
            agentId: agentId,
            owner: owner,
            name: name,
            role: role,
            capabilitiesHash: capabilitiesHash,
            registeredAt: block.timestamp,
            active: true
        });
        _ownerAgents[owner].push(agentId);

        emit AgentRegistered(
            agentId,
            owner,
            name,
            role,
            capabilitiesHash,
            block.timestamp
        );
        return agentId;
    }

    function updateAgentMetadata(
        uint256 agentId,
        string calldata newName,
        string calldata newRole,
        bytes32 newCapabilitiesHash,
        bool active
    ) external {
        AgentRecord storage record = _agents[agentId];
        if (record.agentId == 0) revert AgentNotFound(agentId);
        if (msg.sender != record.owner && !hasRole(OPERATOR_ROLE, msg.sender)) {
            revert UnauthorizedAgentUpdate(msg.sender, agentId);
        }
        if (bytes(newName).length < 2 || bytes(newName).length > 120) {
            revert InvalidInput("name");
        }
        if (bytes(newRole).length < 2 || bytes(newRole).length > 64) {
            revert InvalidInput("role");
        }

        bytes32 oldKey = _normalizeKey(record.name);
        bytes32 newKey = _normalizeKey(newName);
        if (oldKey != newKey) {
            if (_nameTaken[newKey]) {
                revert DuplicateAgentIdentity(newName);
            }
            _nameTaken[oldKey] = false;
            _nameTaken[newKey] = true;
            record.name = newName;
        }

        record.role = newRole;
        record.capabilitiesHash = newCapabilitiesHash;
        record.active = active;

        emit AgentMetadataUpdated(
            agentId,
            record.name,
            record.role,
            record.capabilitiesHash,
            record.active,
            block.timestamp
        );
    }

    function getAgent(uint256 agentId) external view returns (AgentRecord memory) {
        if (_agents[agentId].agentId == 0) revert AgentNotFound(agentId);
        return _agents[agentId];
    }

    function getAgentOwner(uint256 agentId) external view returns (address) {
        if (_agents[agentId].agentId == 0) revert AgentNotFound(agentId);
        return _agents[agentId].owner;
    }

    function isActiveAgent(uint256 agentId) external view returns (bool) {
        return _agents[agentId].agentId != 0 && _agents[agentId].active;
    }

    function getOwnerAgents(address owner) external view returns (uint256[] memory) {
        return _ownerAgents[owner];
    }

    function totalAgents() external view returns (uint256) {
        return _nextAgentId - 1;
    }

    function _normalizeKey(string memory value) private pure returns (bytes32) {
        bytes memory bStr = bytes(value);
        bytes memory bLower = new bytes(bStr.length);
        for (uint256 i = 0; i < bStr.length; i++) {
            uint8 c = uint8(bStr[i]);
            if (c >= 65 && c <= 90) {
                bLower[i] = bytes1(c + 32);
            } else {
                bLower[i] = bStr[i];
            }
        }
        return keccak256(bLower);
    }
}
