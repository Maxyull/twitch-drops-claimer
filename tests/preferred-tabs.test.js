// The farming tabs themselves: ranking alone is not enough, a tab already running
// is kept from one pass to the next.

import test from "node:test";
import assert from "node:assert/strict";

import { parseCampaign } from "../src/lib/campaigns.js";
import { campaignNode } from "./fixtures.js";

const tabs = new Map();
let nextTab = 100;
const zones = { local: {}, session: {} };
const area = (zone) => ({
  async get(keys) {
    const list = typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
    return structuredClone(Object.fromEntries(list.filter((k) => k in zones[zone]).map((k) => [k, zones[zone][k]])));
  },
  async set(values) {
    Object.assign(zones[zone], structuredClone(values));
  },
  async remove(key) {
    delete zones[zone][key];
  },
});

globalThis.chrome = {
  storage: { local: area("local"), session: area("session") },
  windows: {
    getAll: async () => [{ id: 1, type: "normal" }],
    getLastFocused: async () => ({ id: 1, type: "normal" }),
    create: async () => ({ id: 1 }),
    update: async () => {},
  },
  tabs: {
    query: async () => [],
    get: async (id) => {
      if (!tabs.has(id)) throw new Error("no tab");
      return tabs.get(id);
    },
    create: async (props) => {
      const tab = { id: nextTab++, ...props };
      tabs.set(tab.id, tab);
      return tab;
    },
    update: async (id, props) => Object.assign(tabs.get(id) ?? {}, props),
    remove: async (id) => void tabs.delete(id),
  },
};

/** Channels Twitch reports as live. */
let live = new Set();
globalThis.fetch = async (_url, { body }) => {
  const { variables } = JSON.parse(body);
  const users = (variables.logins ?? []).map((login) => ({
    id: login,
    login,
    stream: live.has(login) ? { id: `s-${login}` } : null,
  }));
  return { ok: true, status: 200, json: async () => ({ data: { users } }) };
};

const farm = await import("../src/background/farm.js");
const store = await import("../src/lib/storage.js");

const campaign = (id, slug, channel) =>
  parseCampaign(
    campaignNode({
      id,
      game: { id: slug, slug, displayName: slug },
      allow: { isEnabled: true, channels: [{ id: channel, name: channel }] },
    }),
  );

const settings = { enabled: true, farmDrops: true, autoDiscover: true, farmTabs: 2, priority: "endingSoon", campaignBlacklist: [], focusCampaigns: [] };
const farmed = async () => (await store.getState()).dropTabs.map((e) => e.campaignId);

test.beforeEach(async () => {
  zones.local = {};
  zones.session = {
    gqlHeaders: { headers: { authorization: "x", "client-integrity": "y" }, at: Date.now() },
  };
  tabs.clear();
  await store.setCampaigns([campaign("other", "rust", "rustlive"), campaign("bdo", "black-desert", "bdolive")]);
});

test("Black Desert going live takes over the tabs of the other games", async () => {
  live = new Set(["rustlive"]);
  await farm.ensureDropsTabs(settings);
  assert.deepEqual(await farmed(), ["other"]);

  live = new Set(["rustlive", "bdolive"]);
  await farm.ensureDropsTabs(settings);
  assert.deepEqual(await farmed(), ["bdo"]);
  assert.equal(tabs.size, 1, "the other game's tab is closed, not left running");
});

test("the other games come back once Black Desert is offline", async () => {
  live = new Set(["rustlive", "bdolive"]);
  await farm.ensureDropsTabs(settings);
  assert.deepEqual(await farmed(), ["bdo"]);

  live = new Set(["rustlive"]);
  await farm.ensureDropsTabs(settings);
  assert.deepEqual(await farmed(), ["other"]);
});

test("a forced pass also prefers Black Desert", async () => {
  live = new Set(["rustlive", "bdolive"]);
  await farm.ensureDropsTabs(settings, { force: true });
  assert.deepEqual(await farmed(), ["bdo"]);
});
