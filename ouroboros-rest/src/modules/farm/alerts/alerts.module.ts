/**
 * FG.3 ([#1846](https://github.com/NobuData/ouroboros/issues/1846)) — the runner-offline and
 * no-eligible-runner Needs-You cards. Imports the decisions module; nothing imports this one.
 */

import { Module } from "@nestjs/common";

import { DbModule } from "../../db/db.module";
import { DecisionsModule } from "../../decisions/decisions.module";
import { RunnerAlertsService } from "./runner-alerts.service";

@Module({
  imports: [DbModule, DecisionsModule],
  providers: [RunnerAlertsService],
})
export class FarmAlertsModule {}
