const origin = process.env.BETTER_AUTH_URL ?? "http://127.0.0.1:3001";
const url = new URL("/readyz", origin);

try {
  const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
  const body = (await response.json()) as {
    ok?: boolean;
    postgres?: boolean;
    redis?: boolean;
    storage?: boolean;
  };
  if (!response.ok || !body.ok) {
    console.error(
      `KYTLab is not ready (${response.status}): postgres=${Boolean(body.postgres)} redis=${Boolean(body.redis)} storage=${Boolean(body.storage)}`,
    );
    process.exit(1);
  }
  console.log(
    `KYTLab is ready: postgres=${body.postgres} redis=${body.redis} storage=${body.storage}`,
  );
} catch (error) {
  console.error(
    `KYTLab readiness check failed: ${error instanceof Error ? error.message : "unknown error"}`,
  );
  process.exit(1);
}
