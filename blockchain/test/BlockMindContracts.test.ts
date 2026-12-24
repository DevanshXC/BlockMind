import { expect } from "chai";
import { ethers } from "hardhat";

describe("BlockMind Smart Contracts (Phase 6)", function () {
  async function deployFixture() {
    const [admin, alice, bob, unauthorized] = await ethers.getSigners();

    const AgentIdentity = await ethers.getContractFactory("AgentIdentity");
    const identity = await AgentIdentity.deploy(admin.address);

    const TaskRegistry = await ethers.getContractFactory("TaskRegistry");
    const registry = await TaskRegistry.deploy(
      admin.address,
      await identity.getAddress()
    );

    const AgentReputation = await ethers.getContractFactory("AgentReputation");
    const reputation = await AgentReputation.deploy(
      admin.address,
      await identity.getAddress(),
      await registry.getAddress()
    );

    return { identity, registry, reputation, admin, alice, bob, unauthorized };
  }

  it("registers all 5 agent roles and prevents duplicate identity registration", async function () {
    const { identity, alice, bob } = await deployFixture();
    const capHash = ethers.keccak256(ethers.toUtf8Bytes("Analysis,Reporting"));

    const roles = [
      ["Aetheris-R1", "Research"],
      ["Synthetix-C4", "Coding"],
      ["Sentinel-S9", "Security"],
      ["Quantora-F2", "Financial"],
      ["Nexus-Prime", "Coordinator"],
    ];

    for (let i = 0; i < roles.length; i++) {
      const [name, role] = roles[i];
      await expect(
        identity.connect(alice).registerAgent(alice.address, name, role, capHash)
      ).to.emit(identity, "AgentRegistered");
    }

    expect(await identity.totalAgents()).to.equal(5n);
    const agent1 = await identity.getAgent(1n);
    expect(agent1.name).to.equal("Aetheris-R1");
    expect(agent1.owner).to.equal(alice.address);

    // Case-insensitive duplicate prevention
    await expect(
      identity.connect(bob).registerAgent(bob.address, "aetheris-r1", "Research", capHash)
    ).to.be.revertedWithCustomError(identity, "DuplicateAgentIdentity");
  });

  it("allows owner metadata updates and blocks unauthorized updates", async function () {
    const { identity, alice, unauthorized } = await deployFixture();
    const capHash = ethers.keccak256(ethers.toUtf8Bytes("CodeGen"));

    await identity
      .connect(alice)
      .registerAgent(alice.address, "Synthetix-C4", "Coding", capHash);

    await expect(
      identity
        .connect(unauthorized)
        .updateAgentMetadata(1n, "Hijacked", "Coding", capHash, true)
    ).to.be.revertedWithCustomError(identity, "UnauthorizedAgentUpdate");

    const updatedHash = ethers.keccak256(ethers.toUtf8Bytes("CodeGen,Solidity"));
    await expect(
      identity
        .connect(alice)
        .updateAgentMetadata(1n, "Synthetix-C5", "Coding", updatedHash, true)
    ).to.emit(identity, "AgentMetadataUpdated");

    expect((await identity.getAgent(1n)).name).to.equal("Synthetix-C5");
  });

  it("handles task creation, assignment, completion, verification, and gated reputation", async function () {
    const { identity, registry, reputation, admin, alice, unauthorized } =
      await deployFixture();
    const capHash = ethers.keccak256(ethers.toUtf8Bytes("SecurityAudit"));

    await identity
      .connect(alice)
      .registerAgent(alice.address, "Sentinel-S9", "Security", capHash);

    const specHash = ethers.keccak256(ethers.toUtf8Bytes("Audit Task Spec #101"));
    await expect(registry.connect(alice).createTask(specHash, 101n)).to.emit(
      registry,
      "TaskCreated"
    );

    // Reject assigning non-existent agent
    await expect(
      registry.connect(alice).assignAgent(1n, 999n)
    ).to.be.revertedWithCustomError(registry, "InactiveOrMissingAgent");

    await expect(registry.connect(alice).assignAgent(1n, 1n)).to.emit(
      registry,
      "TaskAssigned"
    );

    // Cannot verify before completion
    await expect(
      registry.connect(alice).verifyTask(1n, true)
    ).to.be.revertedWithCustomError(registry, "InvalidTaskTransition");

    // Reject empty resultHash
    await expect(
      registry.connect(alice).recordCompletion(1n, ethers.ZeroHash)
    ).to.be.revertedWithCustomError(registry, "InvalidHash");

    const resultHash = ethers.keccak256(ethers.toUtf8Bytes("Final Audit Result"));
    await expect(
      registry.connect(alice).recordCompletion(1n, resultHash)
    ).to.emit(registry, "TaskCompleted");

    // Cannot update reputation before verification!
    await expect(
      reputation
        .connect(admin)
        .recordOutcome(1n, 1n, true, 5n, "Unverified attempt")
    ).to.be.revertedWithCustomError(reputation, "TaskNotVerifiedOrFinalized");

    // Verify task
    await expect(registry.connect(alice).verifyTask(1n, true)).to.emit(
      registry,
      "TaskVerified"
    );

    // Unauthorized user cannot update reputation
    await expect(
      reputation
        .connect(unauthorized)
        .recordOutcome(1n, 1n, true, 5n, "Unauthorized inflate")
    ).to.be.reverted;

    // Authorized reputation update succeeds
    await expect(
      reputation
        .connect(admin)
        .recordOutcome(1n, 1n, true, 8n, "Verified security audit")
    ).to.emit(reputation, "ReputationUpdated");

    const [score, succ, fail, verifiedCount] = await reputation.getReputation(1n);
    expect(score).to.equal(58n);
    expect(succ).to.equal(1n);
    expect(fail).to.equal(0n);
    expect(verifiedCount).to.equal(1n);

    // Prevent duplicate reputation reward for the same task
    await expect(
      reputation
        .connect(admin)
        .recordOutcome(1n, 1n, true, 8n, "Duplicate replay")
    ).to.be.revertedWithCustomError(reputation, "TaskAlreadyProcessed");
  });

  it("enforces score bounds, zero-address guards, and failed verification paths", async function () {
    const { identity, registry, reputation, admin, alice, unauthorized } =
      await deployFixture();
    const capHash = ethers.keccak256(ethers.toUtf8Bytes("Security"));

    // Zero address rejected on AgentIdentity
    await expect(
      identity.connect(alice).registerAgent(ethers.ZeroAddress, "BadAgent", "Security", capHash)
    ).to.be.revertedWithCustomError(identity, "InvalidOwner");

    await identity.connect(alice).registerAgent(alice.address, "GuardAgent", "Security", capHash);
    const specHash = ethers.keccak256(ethers.toUtf8Bytes("Task #202"));
    await registry.connect(alice).createTask(specHash, 202n);
    await registry.connect(alice).assignAgent(1n, 1n);
    await registry.connect(alice).recordCompletion(
      1n,
      ethers.keccak256(ethers.toUtf8Bytes("Incomplete work"))
    );

    // Non-creator / non-verifier cannot verify
    await expect(
      registry.connect(unauthorized).verifyTask(1n, false)
    ).to.be.revertedWithCustomError(registry, "UnauthorizedTaskAction");

    // Reject deliverable (TaskStatus.Failed = 4)
    await registry.connect(alice).verifyTask(1n, false);

    // Bounds & sign checks on AgentReputation
    await expect(
      reputation.connect(admin).recordOutcome(1n, 1n, false, 0n, "Zero delta")
    ).to.be.revertedWithCustomError(reputation, "InvalidScoreDelta");
    await expect(
      reputation.connect(admin).recordOutcome(1n, 1n, false, -30n, "Excessive penalty")
    ).to.be.revertedWithCustomError(reputation, "InvalidScoreDelta");
    await expect(
      reputation.connect(admin).recordOutcome(1n, 1n, false, 5n, "Positive on failure")
    ).to.be.revertedWithCustomError(reputation, "InvalidScoreDelta");

    // Valid negative reputation update after rejected task
    await expect(
      reputation.connect(admin).recordOutcome(1n, 1n, false, -10n, "Failed deliverable")
    ).to.emit(reputation, "ReputationUpdated");

    const [score, succ, fail, verifiedCount] = await reputation.getReputation(1n);
    expect(score).to.equal(40n);
    expect(succ).to.equal(0n);
    expect(fail).to.equal(1n);
    expect(verifiedCount).to.equal(0n);
  });
});
