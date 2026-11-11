import { runUserScript } from "./sandbox/runUserScript.js";

const input = { name: "Asha", email: "asha@example.com", password: "secret" };

async function main() {
  console.log("1) Good script (keep only name + email):");
  console.log(
    await runUserScript("return { name: input.name, email: input.email };", input),
  );

  console.log("\n2) Infinite loop (should time out):");
  console.log(await runUserScript("while (true) {}", input, { timeoutMs: 300 }));

  console.log("\n3) Try to read server secrets (should fail):");
  console.log(await runUserScript("return process.env;", input));
}

main();
