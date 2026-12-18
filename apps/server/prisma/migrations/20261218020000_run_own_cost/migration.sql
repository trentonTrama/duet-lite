-- Runs saved before duet-lite counted each run's own cost kept the CLI's figure, which on a resumed session can
-- carry on from the session's earlier runs. Where a run's figure is at least its session's run before it, the
-- earlier figure was carried over: take it away, so adding runs up counts each dollar once. Worked out from the
-- figures as they were, before any is changed. Runs saved since keep `cliTotals`, and are left alone.
CREATE TEMP TABLE "RunOwnCost" AS
SELECT "id", "costUsd" - "before" AS "own"
FROM (
  SELECT r."id", r."costUsd", (
    SELECT p."costUsd" FROM "Run" p
    WHERE p."sessionId" = r."sessionId" AND p."id" < r."id" AND p."costUsd" IS NOT NULL
    ORDER BY p."id" DESC
    LIMIT 1
  ) AS "before"
  FROM "Run" r
  WHERE r."sessionId" IS NOT NULL AND r."costUsd" IS NOT NULL AND r."cliTotals" IS NULL
) AS "figures"
WHERE "before" IS NOT NULL AND "before" <= "costUsd";

UPDATE "Run" SET "costUsd" = (SELECT "own" FROM "RunOwnCost" o WHERE o."id" = "Run"."id")
WHERE "id" IN (SELECT "id" FROM "RunOwnCost");

DROP TABLE "RunOwnCost";
