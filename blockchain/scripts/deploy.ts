import * as fs from "fs";
import * as path from "path";
import { ethers, network, artifacts } from "hardhat";

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log(`Deploying BlockMind contracts to '${network.name}' with ${deployer.address}`);

  const AgentIdentityFactory = await ethers.getContractFactory("AgentIdentity");
  const agentIdentity = await AgentIdentityFactory.deploy(deployer.address);
  await agentIdentity.waitForDeployment();
  const agentIdentityAddress = await agentIdentity.getAddress();

  const TaskRegistryFactory = await ethers.getContractFactory("TaskRegistry");
  const taskRegistry = await TaskRegistryFactory.deploy(
    deployer.address,
    agentIdentityAddress
  );
  await taskRegistry.waitForDeployment();
  const taskRegistryAddress = await taskRegistry.getAddress();

  const AgentReputationFactory = await ethers.getContractFactory("AgentReputation");
  const agentReputation = await AgentReputationFactory.deploy(
    deployer.address,
    agentIdentityAddress,
    taskRegistryAddress
  );
  await agentReputation.waitForDeployment();
  const agentReputationAddress = await agentReputation.getAddress();

  const chainNetwork = await ethers.provider.getNetwork();
  const deployment = {
    network: network.name,
    chainId: Number(chainNetwork.chainId),
    deployer: deployer.address,
    deployedAt: new Date().toISOString(),
    contracts: {
      AgentIdentity: agentIdentityAddress,
      TaskRegistry: taskRegistryAddress,
      AgentReputation: agentReputationAddress,
    },
  };

  // Write deployment manifest
  const deploymentsDir = path.resolve(__dirname, "../deployments");
  fs.mkdirSync(deploymentsDir, { recursive: true });
  fs.writeFileSync(
    path.join(deploymentsDir, `${network.name}.json`),
    JSON.stringify(deployment, null, 2)
  );

  // Export clean ABIs to backend & frontend
  const backendAbiDir = path.resolve(__dirname, "../../backend/app/blockchain/abis");
  const frontendAbiDir = path.resolve(__dirname, "../../frontend/src/blockchain/abis");
  fs.mkdirSync(backendAbiDir, { recursive: true });
  fs.mkdirSync(frontendAbiDir, { recursive: true });

  for (const name of ["AgentIdentity", "TaskRegistry", "AgentReputation"]) {
    const artifact = await artifacts.readArtifact(name);
    const abiPayload = JSON.stringify({ abi: artifact.abi }, null, 2);
    fs.writeFileSync(path.join(backendAbiDir, `${name}.json`), abiPayload);
    fs.writeFileSync(path.join(frontendAbiDir, `${name}.json`), abiPayload);
  }

  console.log("Deployment complete:", deployment.contracts);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
