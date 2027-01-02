-- Explicitly opt into continuous leave balances; existing policy rows remain unchanged.
CREATE TYPE "LeaveBalanceBehavior" AS ENUM ('PERIOD_BASED', 'CONTINUOUS');
ALTER TABLE "LeavePolicy" ADD COLUMN "balanceBehavior" "LeaveBalanceBehavior";
