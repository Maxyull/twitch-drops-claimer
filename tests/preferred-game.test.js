import test from "node:test";
import assert from "node:assert/strict";

import { isPreferredGame, parseCampaign, rankCampaigns } from "../src/lib/campaigns.js";
import { campaignNode, DAY } from "./fixtures.js";

const now = Date.now();
const campaign = (id, slug, endsIn = DAY) =>
  parseCampaign(
    campaignNode({
      id,
      endAt: new Date(now + endsIn).toISOString(),
      game: { id: slug, slug, displayName: slug },
    }),
  );
const ids = (list) => list.map((c) => c.id);

test("only the PC game is preferred", () => {
  assert.equal(isPreferredGame(campaign("a", "black-desert")), true);
  assert.equal(isPreferredGame(campaign("b", "black-desert-mobile")), false);
  assert.equal(isPreferredGame(null), false);
});

test("Black Desert comes before a game that expires sooner", () => {
  const list = [campaign("autre", "rust", DAY), campaign("bdo", "black-desert", 5 * DAY)];
  assert.deepEqual(ids(rankCampaigns(list, { now })), ["bdo", "autre"]);
});

test("Black Desert comes before another game's focused campaign and a random draw", () => {
  const list = [campaign("autre", "rust"), campaign("bdo", "black-desert")];
  const options = { now, focus: ["autre"], randomAfterFocus: true, random: () => 0 };
  assert.deepEqual(ids(rankCampaigns(list, options)), ["bdo", "autre"]);
});

test("focus still orders the campaigns inside Black Desert", () => {
  const list = [campaign("tot", "black-desert", DAY), campaign("choisie", "black-desert", 5 * DAY)];
  assert.deepEqual(ids(rankCampaigns(list, { now, focus: ["choisie"] })), ["choisie", "tot"]);
});

test("a blacklisted Black Desert campaign stays discarded", () => {
  const list = [campaign("autre", "rust"), campaign("bdo", "black-desert")];
  assert.deepEqual(ids(rankCampaigns(list, { now, blacklist: ["bdo"] })), ["autre"]);
});
