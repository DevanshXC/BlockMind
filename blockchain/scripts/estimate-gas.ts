import { ethers } from "hardhat";

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log(`Estimating BlockMind deployment gas using account ${deployer.address}`);

  const feeData = await ethers.provider.getFeeData();
  const gasPrice = feeData.gasPrice ?? ethers.parseUnits("20", "gwei");

  const AgentIdentity = await ethers.getContractFactory("AgentIdentity");
  const tx1 = await AgentIdentity.getDeployTransaction(deployer.address);
  const gas1 = await ethers.provider.estimateGas(tx1);
  const c1 = await AgentIdentity.deploy(deployer.address);
  const addr1 = await c1.getAddress();

  const TaskRegistry = await ethers.getContractFactory("TaskRegistry");
  const tx2 = await TaskRegistry.getDeployTransaction(deployer.address, addr1);
  const gas2 = await ethers.provider.estimateGas(tx2);
  const c2 = await TaskRegistry.deploy(deployer.address, addr1);
  const addr2 = await c2.getAddress();

  const AgentReputation = await ethers.getContractFactory("AgentReputation");
  const tx3 = await AgentReputation.getDeployTransaction(deployer.address, addr1, addr2);
  const gas3 = await ethers.provider.estimateGas(tx3);

  const totalGas = gas1 + gas2 + gas3;
  const totalCostEth = ethers.formatEther(totalGas * gasPrice);

  console.log("Estimated Deployment Gas:");
  console.log(`  AgentIdentity:   ${gas1.toString()} gas`);
  console.log(`  TaskRegistry:    ${gas2.toString()} gas`);
  console.log(`  AgentReputation: ${gas3.toString()} gas`);
  console.log(`  Total Gas:       ${totalGas.toString()} gas`);
  console.log(`  Est. Cost (@ ${ethers.formatUnits(gasPrice, "gwei")} gwei): ${totalCostEth} ETH`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
