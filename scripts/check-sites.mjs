import { checkSites } from "./lib/check-sites.mjs";
try {
  const { desk, banks } = await checkSites();
  console.log(
    "Validated " +
      desk.id +
      " and " +
      banks.length +
      " banks: " +
      banks.map((b) => b.id).join(", "),
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
