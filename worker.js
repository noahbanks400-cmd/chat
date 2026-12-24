import { DurableObject } from "cloudflare:workers";

import MENU from "./menu.txt";
import { RegExpMatcher, englishDataset, englishRecommendedTransformers } from "obscenity";

const data = englishDataset.build();
// everyday words the filter would otherwise block by mistake
const SAFE = ["assess", "asset", "assign", "assist", "associat", "assum", "assembl", "assert", "assort", "assur"];
const matcher = new RegExpMatcher({ ...data, whitelistedTerms: [...(data.whitelistedTerms || []), ...SAFE], ...englishRecommendedTransformers });
const HURTFUL = /\b(kys|kill (yo)?urself|go die|nobody (likes|loves) (you|u)|i hate (you|u)|(you|u|ur|you're|youre)( are| r)?( so)? (ugly|stupid|dumb|worthless|useless|trash|a loser|an idiot))\b/i;
// daily quests and shop prices: change the numbers here
const QUESTS = [["visit", "Open the chat today", 1, 10], ["msg", "Send 10 messages", 10, 20], ["call", "Join a voice call", 1, 15], ["file", "Send a file", 1, 15]];
const SHOP = { "deco:pink": 60, "deco:sky": 60, "banner:night": 80, "effect:candy": 120 };
const BOOST = 100;
// lucky roll: [name, colour 1, colour 2]
const ROLL_COST = 0, MYTHIC_ODDS = 137500;
const WEEKLY = [["Bubblegum", "ff79c6", "8be9fd"], ["Lava", "ff3d00", "ffd166"], ["Toxic", "39ff14", "0b6e4f"], ["Royal", "7c4dff", "ffd700"], ["Frost", "e0f7ff", "4fc3f7"], ["Peach", "ffb38a", "ff5f8f"], ["Midnight", "304ffe", "00e5ff"], ["Ember", "ff6d00", "8b0000"]];
const MONTHLY = [["January Beach", "00d4ff", "ffe29a"], ["February Hearts", "ff4d6d", "ffb3c1"], ["March Harvest", "d98c1f", "8d5524"], ["April Rain", "6ea8fe", "b8c0ff"], ["May Maple", "c1440e", "ffb000"], ["June Snowfall", "ffffff", "9ad1ff"], ["July Campfire", "ff7b00", "5a189a"], ["August Wattle", "ffd60a", "70a200"], ["September Blossom", "ffafcc", "a2d2ff"], ["October Pumpkin", "ff7518", "6a0dad"], ["November Jacaranda", "9d7bff", "d0b3ff"], ["December Holly", "d00000", "2dc653"]];
// accessories that sit on your profile picture: [name, emoji code or "snow"], one row per month
const HATS = [
  [["Fireworks", "1f386"], ["Beach Umbrella", "1f3d6"], ["Ice Cream", "1f366"]],
  [["Love Arrow", "1f498"], ["Rose", "1f339"], ["Chocolate", "1f36b"]],
  [["Autumn Leaf", "1f342"], ["Harvest Wheat", "1f33e"], ["Mushroom", "1f344"]],
  [["Bunny", "1f430"], ["Easter Egg", "1f95a"], ["Umbrella", "2614"]],
  [["Maple Leaf", "1f341"], ["Tulip", "1f337"], ["Warm Cocoa", "2615"]],
  [["Scarf", "1f9e3"], ["Snowflake", "2744"], ["Mittens", "1f9e4"]],
  [["Campfire", "1f525"], ["Cosy Yarn", "1f9f6"], ["Hot Soup", "1f372"]],
  [["Blossom", "1f33c"], ["Koala", "1f428"], ["Busy Bee", "1f41d"]],
  [["Cherry Blossom", "1f338"], ["Butterfly", "1f98b"], ["Rainbow", "1f308"]],
  [["Pumpkin", "1f383"], ["Ghost", "1f47b"], ["Bat", "1f987"]],
  [["Purple Heart", "1f49c"], ["Grad Cap", "1f393"], ["Hibiscus", "1f33a"]],
  [["Little Present", "1f381"], ["Christmas Tree", "1f384"], ["Snow Pile", "snow"]],
];
// Australian seasons, starting with summer
const SEASONS = [["Summer Sun", "ffbe0b", "fb5607"], ["Autumn Leaves", "bc6c25", "ffd166"], ["Winter Aurora", "80ffdb", "5e60ce"], ["Spring Bloom", "ff8fab", "80ed99"]];
const MYTHICS = [["Mythic Solar Flare", "fff200", "ff0054"], ["Mythic Golden Dusk", "ffd700", "ff6b00"], ["Mythic Polar Star", "ffffff", "7b2cff"], ["Mythic Prism", "00f5d4", "f15bb5"]];

// luck potions: mythic odds are divided by "luck", cosmetic chances multiplied by "drops"
const POTIONS = {
  clover: { name: "Clover Sip", cost: 150, hours: 1, luck: 2, drops: 1.5 },
  star: { name: "Star Brew", cost: 500, hours: 6, luck: 5, drops: 2 },
  moon: { name: "Moon Elixir", cost: 1200, hours: 24, luck: 25, drops: 3 },
  golden: { name: "Golden Potion", cost: 3000 }, // one roll, 1 in 2 chance of the Chat+ token
};

function rotation() {
  const now = new Date(), month = now.getUTCMonth();
  const week = Math.floor((Math.floor(now / 86400000) + 3) / 7); // changes every Monday
  const season = Math.floor(((month + 1) % 12) / 3);
  const make = ([name, a, b], kind, tier) => ({ id: `${kind}:${tier === "mythic" ? "m" : "x"}-${a}-${b}`, name: name + (kind === "deco" ? " ring" : " name"), tier });
  const both = (item, tier) => [make(item, "deco", tier), make(item, "effect", tier)];
  return {
    weekly: both(WEEKLY[week % WEEKLY.length], "weekly"),
    monthly: [...both(MONTHLY[month], "monthly"), ...HATS[month].map(([name, code]) => ({ id: "deco:h-" + code, name, tier: "monthly" }))],
    seasonal: both(SEASONS[season], "seasonal"),
    mythic: both(MYTHICS[season], "mythic"),
  };
}

function random(limit) {
  const max = Math.floor(4294967296 / limit) * limit;
  let n;
  do n = crypto.getRandomValues(new Uint32Array(1))[0]; while (n >= max);
  return n % limit;
}

const CHANNELS = ["general", "games", "memes", "help"];

const MAX = 10 * 1024 * 1024, PART = 1024 * 1024;
const CORS = { "Access-Control-Allow-Origin": "*" };

async function hashPid(token) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token || crypto.randomUUID()));
  return [...new Uint8Array(hash)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// private page for the person selling Chat+
const ADMIN = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Chat+ admin</title>
<body style="font:16px system-ui;padding:16px;background:#161b2b;color:#eef0f7"><h1>Chat+ admin</h1><input id="k" type="password" placeholder="Admin password"> <button id="go">Show requests</button><div id="out"></div>
<script>
const out = document.getElementById("out");
async function load(action = "list", pid = "") {
  const res = await fetch("/admin/api?action=" + action + "&pid=" + pid, { method: "POST", headers: { "x-key": encodeURIComponent(document.getElementById("k").value) } });
  if (!res.ok) return (out.textContent = "Wrong password, or ADMIN_KEY is not set.");
  const list = await res.json();
  out.replaceChildren(...list.map((r) => {
    const p = document.createElement("p"), b = document.createElement("button");
    p.textContent = r.name + " · ID " + r.pid.slice(0, 6) + " · " + (r.plus ? "MEMBER " : "code " + r.code + " ");
    b.textContent = r.plus ? "Remove membership" : "Delete request";
    b.onclick = () => load("remove", r.pid);
    p.append(b);
    return p;
  }));
  if (!list.length) out.textContent = "No requests yet.";
}
document.getElementById("go").onclick = () => load();
</script>`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const room = url.searchParams.get("room");
    const global = () => env.ROOMS.get(env.ROOMS.idFromName("@global"));
    if (url.pathname === "/admin") return new Response(ADMIN, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    if (url.pathname === "/admin/api") {
      const given = request.headers.get("x-key") || (await request.text());
      if (!env.ADMIN_KEY || given !== encodeURIComponent(env.ADMIN_KEY)) return new Response("No", { status: 403, headers: CORS });
      return Response.json(await global().admin(url.searchParams.get("action"), url.searchParams.get("pid"), Number(url.searchParams.get("hours")), (url.searchParams.get("reason") || "").slice(0, 200)), { headers: CORS });
    }
    if (url.pathname === "/account" && request.method === "POST") {
      const body = await request.text();
      if (body.length > 100000) return new Response("Too big", { status: 413, headers: CORS });
      let input;
      try { input = JSON.parse(body); } catch { return new Response("Bad", { status: 400, headers: CORS }); }
      return Response.json(await global().account(input), { headers: CORS });
    }
    if (url.pathname === "/shop" && request.method === "POST") {
      const q = url.searchParams;
      const who = await global().who(q.get("token"));
      if (!who) return new Response("Log in first", { status: 403, headers: CORS });
      return Response.json(await global().shop(who.pid, q.get("action"), q.get("item")), { headers: CORS });
    }
    if (url.pathname === "/plus" && request.method === "POST") {
      const q = url.searchParams;
      const who = await global().who(q.get("token"));
      if (!who) return new Response("Log in first", { status: 403, headers: CORS });
      const result = await global().membership(q.get("action"), who.pid, who.name, (q.get("code") || "").trim().toUpperCase());
      return Response.json(result, { headers: CORS });
    }
    if (room?.startsWith("@")) return new Response("Not found", { status: 404 });
    if (!room) {
      if (new URL(request.url).pathname === "/menu.js") return new Response(MENU, { headers: { "Content-Type": "text/javascript; charset=utf-8" } });
      return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Chat</title><body style="background:#10131f"><script src="/menu.js"></script>', { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
    return env.ROOMS.get(env.ROOMS.idFromName(room.slice(0, 60))).fetch(request);
  },
};

export class ChatRoom extends DurableObject {
  // the next three run only on the "@global" object, which keeps memberships
  async who(session) {
    const s = await this.ctx.storage.get("sess:" + session);
    const a = s && (await this.ctx.storage.get("acct:" + s.pid));
    return a && a.ver === s.ver && !(a.banned > Date.now()) ? { pid: a.pid, name: a.name } : null;
  }

  async account({ action, session, username, password, newPassword, data, oldToken }) {
    const store = this.ctx.storage;
    const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const hash = async (text, salt) => {
      const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(text), "PBKDF2", false, ["deriveBits"]);
      return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 100000 }, key, 256));
    };
    const fail = (error) => ({ ok: false, error });
    const name = String(username || "").trim();
    const goodName = /^[A-Za-z0-9_.\- ]{3,20}$/.test(name);
    const badPassword = (p) => typeof p !== "string" || p.length < 8 || p.length > 100;
    const open = async (a) => {
      const token = hex(crypto.getRandomValues(new Uint8Array(24)));
      await store.put("sess:" + token, { pid: a.pid, ver: a.ver });
      return { ok: true, session: token, pid: a.pid, name: a.name, data: a.data };
    };
    if (action === "create") {
      if (!goodName) return fail("Usernames are 3 to 20 letters, numbers or spaces.");
      if (badPassword(password)) return fail("Passwords need at least 8 characters.");
      const salt = crypto.randomUUID();
      const passwordHash = await hash(password, salt);
      if (await store.get("user:" + name.toLowerCase())) return fail("That username is taken.");
      // the first account on a device keeps the servers it already owned
      let pid = await hashPid(oldToken);
      if (await store.get("acct:" + pid)) pid = await hashPid();
      const a = { pid, name, salt, hash: passwordHash, ver: 1, fails: 0, until: 0, data: {} };
      await store.put({ ["acct:" + pid]: a, ["user:" + name.toLowerCase()]: pid });
      return open(a);
    }
    if (action === "login") {
      const a = await store.get("acct:" + (await store.get("user:" + name.toLowerCase())));
      if (!a) return fail("Wrong username or password.");
      if (a.until > Date.now()) return fail("Too many tries. Wait 5 minutes.");
      if ((await hash(String(password), a.salt)) !== a.hash) {
        a.fails++;
        if (a.fails >= 5) { a.fails = 0; a.until = Date.now() + 5 * 60000; }
        await store.put("acct:" + a.pid, a);
        return fail("Wrong username or password.");
      }
      a.fails = 0;
      await store.put("acct:" + a.pid, a);
      if (a.banned > Date.now()) return fail((a.banned > 4e12 ? "This account is banned." : "Banned until " + new Date(a.banned).toUTCString()) + (a.reason ? " Reason: " + a.reason : ""));
      return open(a);
    }
    const me = await this.who(session);
    if (!me) return { ok: false, expired: true, error: "Please log in again." };
    const a = await store.get("acct:" + me.pid);
    if (action === "logout") {
      await store.delete("sess:" + session);
      return { ok: true };
    }
    if (action === "inbox") {
      const from = [...(await store.list({ prefix: "unread:" + a.pid + ":" })).keys()].map((k) => k.split(":")[2]);
      return { ok: true, from };
    }
    if (action === "read") {
      await store.delete("unread:" + a.pid + ":" + username);
      return { ok: true };
    }
    if (action === "unfriend") {
      await store.delete("pal:" + [a.pid, String(username)].sort().join(":"));
      return { ok: true };
    }
    if (action === "save" && data && typeof data === "object") a.data = data;
    if (action === "rename") {
      if (!goodName) return fail("Usernames are 3 to 20 letters, numbers or spaces.");
      const owner = await store.get("user:" + name.toLowerCase());
      if (owner && owner !== a.pid) return fail("That username is taken.");
      await store.delete("user:" + a.name.toLowerCase());
      await store.put("user:" + name.toLowerCase(), a.pid);
      a.name = name;
    }
    if (action === "password") {
      if (badPassword(newPassword)) return fail("Passwords need at least 8 characters.");
      if ((await hash(String(password), a.salt)) !== a.hash) return fail("Current password is wrong.");
      a.salt = crypto.randomUUID();
      a.hash = await hash(newPassword, a.salt);
      a.ver++;
      await store.put("acct:" + a.pid, a);
      return open(a);
    }
    await store.put("acct:" + a.pid, a);
    return { ok: true, session, pid: a.pid, name: a.name, data: a.data };
  }

  async isPlus(pid) {
    return !!(await this.ctx.storage.get("plus:" + pid));
  }

  async membership(action, pid, name, code) {
    const key = "req:" + pid;
    let req = await this.ctx.storage.get(key);
    if (action === "request" && !req) {
      const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      req = { pid, name, code: [...crypto.getRandomValues(new Uint8Array(8))].map((b) => letters[b % 32]).join("") };
      await this.ctx.storage.put(key, req);
    }
    if (action === "claim" && req && req.code === code) await this.ctx.storage.put("plus:" + pid, true);
    return { plus: await this.isPlus(pid), requested: !!req };
  }

  room(name) {
    return this.env.ROOMS.get(this.env.ROOMS.idFromName(name));
  }

  // direct messages: only friends can open one
  async pal(a, b) {
    await this.ctx.storage.put("pal:" + [a, b].sort().join(":"), true);
  }

  async openDm(a, b) {
    if (!(await this.ctx.storage.get("pal:" + [a, b].sort().join(":")))) {
      const x = await this.ctx.storage.get("acct:" + a), y = await this.ctx.storage.get("acct:" + b);
      const lists = (from, pid) => String(from?.data?.chatMenuFriends || "").includes(`"${pid}"`);
      if (!lists(x, b) || !lists(y, a)) return false;
    }
    await this.ctx.storage.put("dm:" + [a, b].sort().join(":"), true);
    await this.ctx.storage.delete("unread:" + a + ":" + b);
    return true;
  }

  async unread(to, from) {
    await this.ctx.storage.put("unread:" + to + ":" + from, true);
  }

  async purse(pid) {
    const day = new Date().toISOString().slice(0, 10);
    const p = (await this.ctx.storage.get("wal:" + pid)) || { coins: 0, items: [] };
    if (p.day !== day) {
      // daily streak: 5 coins per day in a row, up to 35
      const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
      p.streak = p.day === yesterday ? (p.streak || 0) + 1 : 1;
      p.coins += Math.min(p.streak, 7) * 5;
      Object.assign(p, { day, have: {}, claimed: {} });
    }
    return p;
  }

  async quest(pid, kind) {
    const p = await this.purse(pid);
    p.have[kind] = (p.have[kind] || 0) + 1;
    await this.ctx.storage.put("wal:" + pid, p);
  }

  async shop(pid, action, item) {
    const p = await this.purse(pid);
    p.have.visit = 1;
    const q = QUESTS.find((x) => x[0] === item);
    if (action === "claim" && q && !p.claimed[item] && (p.have[item] || 0) >= q[2]) {
      p.claimed[item] = true;
      p.coins += q[3];
    }
    if (action === "buy" && SHOP[item] && !p.items.includes(item) && p.coins >= SHOP[item]) {
      p.coins -= SHOP[item];
      p.items.push(item);
    }
    let won = "";
    const now = rotation();
    const active = () => (p.potion?.until > Date.now() ? POTIONS[p.potion.id] : null);
    if (p.tokens > 0 && action === "tokencoins") {
      p.tokens--;
      p.coins += 100000;
      won = "Token exchanged for 100,000 chat coins.";
    }
    if (p.tokens > 0 && action === "tokenacc" && !p.items.includes("deco:h-token")) {
      p.tokens--;
      p.items.push("deco:h-token");
      (p.names ||= {})["deco:h-token"] = "Golden Token";
      won = "You got the exclusive Golden Token accessory!";
    }
    if (p.tokens > 0 && action === "gift") {
      const friend = await this.ctx.storage.get("user:" + String(item || "").trim().toLowerCase());
      if (!friend) won = "No account has that username.";
      else if (await this.isPlus(friend)) won = "They already have Chat+.";
      else {
        p.tokens--;
        await this.ctx.storage.put("plus:" + friend, true);
        won = "Gift sent! They now have Chat+.";
      }
    }
    const potion = action === "potion" && POTIONS[item];
    if (potion) {
      if (p.coins < potion.cost) won = "Not enough coins yet.";
      else if (item === "golden" && p.golden) won = "You already have a Golden Potion. Roll to use it.";
      else if (potion.hours && active()) won = "Wait for your current potion to run out first.";
      else {
        p.coins -= potion.cost;
        if (item === "golden") p.golden = true;
        else p.potion = { id: item, until: Date.now() + potion.hours * 3600000 };
        won = item === "golden" ? "Golden Potion ready: it is used on your next roll." : potion.name + " is active!";
      }
    }
    if (action === "roll" && Date.now() - (p.lastRoll || 0) < 3000) won = "Wait a few seconds between rolls.";
    else if (action === "roll") {
      p.lastRoll = Date.now();
      p.names ||= {};
      const give = (item) => {
        if (p.items.includes(item.id)) return "You already have " + item.name + ".";
        p.items.push(item.id);
        p.names[item.id] = item.name;
        return "You got " + item.name + "!";
      };
      const pickOne = (list) => list[random(list.length)];
      const boost = active();
      const golden = !!p.golden;
      p.golden = false;
      if (golden ? random(2) === 0 : random(Math.round(MYTHIC_ODDS / (boost?.luck || 1))) === 0) {
        // the jackpot: free Chat+ and a mythic cosmetic. Members keep the token to use how they like
        const member = await this.isPlus(pid);
        if (member) p.tokens = (p.tokens || 0) + 1;
        else await this.ctx.storage.put("plus:" + pid, true);
        won = "JACKPOT! A Chat+ token: " + (member ? "choose what to do with it above. " : "Chat+ is now yours for free. ") + give(pickOne(now.mythic));
      } else {
        const r = random(100) / (boost?.drops || 1);
        won = r < 5 ? give(pickOne(now.weekly)) : r < 25 ? give(pickOne(now.monthly)) : r < 35 ? give(pickOne(now.seasonal)) : "No cosmetic this time.";
        if (golden) won = "Golden Potion used, no token this time. " + won;
      }
    }
    await this.ctx.storage.put("wal:" + pid, p);
    return { won, streak: p.streak || 1, tokens: p.tokens || 0, potions: POTIONS, golden: !!p.golden, active: active() ? { name: active().name, until: p.potion.until } : null, rotation: now, names: p.names || {}, cost: ROLL_COST, odds: MYTHIC_ODDS, coins: p.coins, items: p.items, prices: SHOP, boost: BOOST,
      quests: QUESTS.map(([id, label, need, reward]) => ({ id, label, need, reward, have: Math.min(need, p.have[id] || 0), claimed: !!p.claimed[id] })) };
  }

  async owned(pid) {
    return (await this.purse(pid)).items;
  }

  async spend(pid) {
    const p = await this.purse(pid);
    if (p.coins < BOOST) return false;
    p.coins -= BOOST;
    await this.ctx.storage.put("wal:" + pid, p);
    return true;
  }

  hub() {
    return this.env.ROOMS.get(this.env.ROOMS.idFromName("@global"));
  }

  async boosts() {
    return ((await this.ctx.storage.get("boosts")) || []).filter((until) => until > Date.now());
  }

  async register(name, owner) {
    await this.ctx.storage.put("srv:" + name, owner);
  }

  async isMod(pid) {
    const a = await this.ctx.storage.get("acct:" + pid);
    return !!a?.mod;
  }

  async admin(action, pid, hours, reason) {
    const store = this.ctx.storage;
    if (action === "bless") {
      const amount = Math.floor(hours);
      if (amount > 0 && amount <= 1000000 && (await store.get("acct:" + pid))) {
        const p = await this.purse(pid);
        p.coins += amount;
        await store.put("wal:" + pid, p);
      }
      action = "users";
    }
    if (action === "giveplus" || action === "takeplus") {
      if (action === "takeplus") await store.delete("plus:" + pid);
      else if (await store.get("acct:" + pid)) await store.put("plus:" + pid, true);
      action = "users";
    }
    if (action === "mod" || action === "unmod") {
      const a = await store.get("acct:" + pid);
      if (a) await store.put("acct:" + pid, { ...a, mod: action === "mod" });
      action = "users";
    }
    if (action === "ban" && !reason.trim()) action = "users";
    if (action === "ban" || action === "unban") {
      const a = await store.get("acct:" + pid);
      if (a) {
        a.reason = action === "unban" ? "" : reason.trim();
        a.banned = action === "unban" ? 0 : hours > 0 ? Date.now() + hours * 3600000 : 8e12;
        await store.put("acct:" + pid, a);
        if (action === "ban") {
          for (const key of (await store.list({ prefix: "srv:" })).keys()) await this.room(key.slice(4)).eject(pid);
          for (const key of (await store.list({ prefix: "dm:" })).keys()) if (key.includes(pid)) await this.room(key).eject(pid);
        }
      }
      action = "users";
    }
    if (action === "users") {
      const all = [...(await store.list({ prefix: "acct:" })).values()];
      return Promise.all(all.map(async (a) => ({ pid: a.pid, name: a.name, banned: a.banned > Date.now() ? a.banned : 0, reason: a.reason || "", mod: !!a.mod, plus: await this.isPlus(a.pid), coins: (await this.purse(a.pid)).coins })));
    }
    if (action === "delserver") {
      await this.room(pid).wipe();
      await store.delete("srv:" + pid);
      action = "servers";
    }
    if (action === "servers") {
      const all = [...(await store.list({ prefix: "srv:" }))];
      return Promise.all(all.map(async ([key, owner]) => ({ name: key.slice(4), owner: (await store.get("acct:" + owner))?.name || "unknown", online: await this.room(key.slice(4)).online() })));
    }
    if (action === "remove") await this.ctx.storage.delete(["req:" + pid, "plus:" + pid]);
    const list = [...(await this.ctx.storage.list({ prefix: "req:" })).values()];
    return Promise.all(list.map(async (r) => ({ ...r, plus: await this.isPlus(r.pid) })));
  }

  online() {
    return new Set(this.live().map((s) => s.deserializeAttachment().pid)).size;
  }

  eject(pid) {
    for (const s of this.live()) {
      if (s.deserializeAttachment().pid !== pid) continue;
      this.drop(s);
      s.send('{"type":"banned"}');
      s.close(4003, "banned");
    }
  }

  async wipe() {
    for (const s of this.live()) {
      s.send('{"type":"deleted"}');
      s.close(4004, "deleted");
    }
    await this.ctx.storage.deleteAll();
  }

  plusFor(pid) {
    return this.env.ROOMS.get(this.env.ROOMS.idFromName("@global")).isPlus(pid);
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: { ...CORS, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type" } });
    }
    if (url.pathname === "/exists") return new Response((await this.ctx.storage.get("owner")) ? "yes" : "no", { headers: CORS });
    if (url.pathname === "/upload" && request.method === "POST") return this.upload(request, url);
    if (url.pathname === "/file") return this.download(url.searchParams.get("id"), request.headers.get("Range"));
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Not found", { status: 404 });
    const [client, server] = Object.values(new WebSocketPair());
    const account = await this.whoIs(url.searchParams.get("token"));
    if (!account) return new Response("Log in first", { status: 403 });
    const { pid } = account;
    const channel = (url.searchParams.get("channel") || "general").slice(0, 20);
    const name = account.name;
    const room = url.searchParams.get("room");
    const dm = room.startsWith("dm:") ? room.split(":").slice(1) : null;
    const global = this.env.ROOMS.get(this.env.ROOMS.idFromName("@global"));
    if (dm) {
      const other = dm.find((p) => p !== pid);
      if (dm.length !== 2 || !dm.includes(pid) || !other || room !== "dm:" + [...dm].sort().join(":") || !(await global.openDm(pid, other))) return new Response("Friends only", { status: 403 });
      await this.ctx.storage.put("dm", dm);
    }
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ id: crypto.randomUUID(), pid, channel, name, last: 0, call: false });
    if (((await this.ctx.storage.get("ban:" + pid)) || 0) > Date.now()) {
      server.send(JSON.stringify({ type: "kicked" }));
      server.close(4001, "kicked");
    } else if (channel === "-") {
      // a second connection used only for a voice call, so it survives switching servers
      server.send(JSON.stringify({ type: "you", pid }));
      this.calls();
    } else {
      if (!dm && !(await this.ctx.storage.get("owner"))) await this.ctx.storage.put("owner", pid);
      server.send(JSON.stringify({ type: "you", pid }));
      if (!dm) await global.register(url.searchParams.get("room").slice(0, 60), await this.ctx.storage.get("owner"));
      await this.hello(server, pid);
      for (const profile of (await this.ctx.storage.list({ prefix: "pr:" })).values()) server.send(JSON.stringify(profile));
      await this.history(server, channel);
      await this.people();
      this.calls();
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  async channels() {
    if (await this.ctx.storage.get("dm")) return ["general"];
    return (await this.ctx.storage.get("channels")) || CHANNELS;
  }

  async bad(text) {
    const mod = await this.ctx.storage.get("mod");
    if (!mod?.on) return false;
    const low = text.toLowerCase();
    return matcher.hasMatch(text) || HURTFUL.test(text) || mod.words.some((w) => low.includes(w));
  }

  async hello(ws, pid) {
    const say = (data) => ws.send(JSON.stringify(data));
    say({ type: "icon", icon: (await this.ctx.storage.get("icon")) || "" });
    say({ type: "boost", n: (await this.boosts()).length });
    say({ type: "channels", list: await this.channels() });
    say({ type: "settings", ...((await this.ctx.storage.get("mod")) || { on: false, words: [] }) });
    for (const [key, name] of await this.ctx.storage.list({ prefix: `fr:${pid}:` })) say({ type: "friendreq", pid: key.split(":")[2], name });
    for (const [key, name] of await this.ctx.storage.list({ prefix: `ok:${pid}:` })) {
      say({ type: "friend", pid: key.split(":")[2], name });
      await this.ctx.storage.delete(key);
    }
  }

  async removeFiles(list) {
    for (const { file } of list) {
      if (!file) continue;
      await this.ctx.storage.delete("m:" + file.id);
      for (let i = 0; i < file.parts; i++) await this.ctx.storage.delete(`f:${file.id}:${i}`);
    }
  }

  whoIs(session) {
    return this.env.ROOMS.get(this.env.ROOMS.idFromName("@global")).who(session);
  }

  live() {
    return this.ctx.getWebSockets().filter((s) => s.readyState === 1);
  }

  async people(skip) {
    const owner = await this.ctx.storage.get("owner");
    const muted = (await this.ctx.storage.get("muted")) || [];
    const list = new Map();
    for (const s of this.live()) {
      const a = s.deserializeAttachment();
      if (s !== skip) list.set(a.pid, { mod: await this.hub().isMod(a.pid), timeout: (await this.ctx.storage.get("to:" + a.pid)) > Date.now(), pid: a.pid, name: a.name, owner: a.pid === owner, muted: muted.includes(a.pid) });
    }
    this.send({ type: "people", list: [...list.values()] });
  }

  async upload(request, url) {
    const fail = (text, status) => new Response(text, { status, headers: CORS });
    const q = url.searchParams, store = this.ctx.storage;
    const pid = (await this.whoIs(q.get("token")))?.pid;
    const who = this.live().map((s) => s.deserializeAttachment()).find((a) => a.pid === pid);
    if (!who) return fail("Not connected", 403);
    if (((await store.get("muted")) || []).includes(pid) || (await store.get("to:" + pid)) > Date.now()) return fail("You are muted or timed out", 403);
    const id = q.get("id") || "", size = Number(q.get("size")), part = Number(q.get("part"));
    if (!/^[0-9a-f-]{36}$/.test(id) || !(size > 0) || (await store.get("m:" + id))) return fail("Bad upload", 400);
    const parts = Math.ceil(size / PART);
    let pending = await store.get("u:" + id);
    if (pending && (pending.pid !== pid || pending.size !== size)) return fail("Bad upload", 400);
    if (!pending) {
      if (size > ((await this.plusFor(pid)) ? 20 * MAX : (await this.boosts()).length ? 2.5 * MAX : MAX)) return fail("File too big", 413);
      if (await this.bad(q.get("name") || "")) return fail("Blocked by moderation", 400);
      // clear out unfinished uploads so they do not fill your storage
      let mine = 0;
      for (const [key, old] of await store.list({ prefix: "u:" })) {
        if (Date.now() - old.time > 3600000) await this.discard(key.slice(2), Math.ceil(old.size / PART));
        else if (old.pid === pid) mine++;
      }
      if (mine >= 3) return fail("Too many unfinished uploads, try again later", 429);
      pending = { pid, size, time: Date.now() };
      await store.put("u:" + id, pending);
    }
    if (!q.get("done")) {
      if (!(Number.isInteger(part) && part >= 0 && part < parts)) return fail("Bad part", 400);
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.length !== Math.min(PART, size - part * PART)) return fail("Bad part size", 400);
      await store.put(`f:${id}:${part}`, bytes);
      return new Response("ok", { headers: CORS });
    }
    for (let i = 0; i < parts; i++) if (!(await store.get(`f:${id}:${i}`))) return fail("Part missing", 409);
    const file = { id, size, parts, name: (q.get("name") || "file").slice(0, 80), type: (q.get("type") || "application/octet-stream").slice(0, 100) };
    await store.put("m:" + id, file);
    await store.delete("u:" + id);
    await this.hub().quest(pid, "file");
    await this.post((q.get("channel") || "general").slice(0, 20), { pid, user: who.name, text: "", file, time: Date.now() });
    return new Response("ok", { headers: CORS });
  }

  async discard(id, parts) {
    for (let i = 0; i < parts; i++) await this.ctx.storage.delete(`f:${id}:${i}`);
    await this.ctx.storage.delete("u:" + id);
  }

  async download(id, range) {
    const store = this.ctx.storage;
    const file = await store.get("m:" + id);
    if (!file) return new Response("Gone", { status: 404, headers: CORS });
    const size = file.size || (file.parts - 1) * PART + (await store.get(`f:${id}:${file.parts - 1}`)).length;
    const media = /^(image\/(png|jpe?g|gif|webp)|video\/|audio\/)/.test(file.type);
    const headers = {
      ...CORS,
      "Content-Type": media ? file.type : "application/octet-stream",
      "Content-Disposition": `${media ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "X-Content-Type-Options": "nosniff",
      "Accept-Ranges": "bytes",
    };
    let start = 0, end = size - 1, status = 200;
    const m = /^bytes=(\d*)-(\d*)$/.exec(range || "");
    if (m && (m[1] || m[2])) {
      start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
      if (m[1] && m[2]) end = Math.min(end, Number(m[2]));
      if (start > end) return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
      status = 206;
      headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
    }
    // send one piece at a time so a big file never has to fit in memory
    const { readable, writable } = new FixedLengthStream(end - start + 1);
    const writer = writable.getWriter();
    (async () => {
      for (let i = Math.floor(start / PART); i * PART <= end; i++) {
        const chunk = await store.get(`f:${id}:${i}`);
        await writer.write(chunk.subarray(Math.max(0, start - i * PART), Math.min(chunk.length, end - i * PART + 1)));
      }
      await writer.close();
    })().catch((e) => writer.abort(e));
    return new Response(readable, { status, headers });
  }
  async post(channel, message) {
    const key = "history:" + channel;
    message.id = crypto.randomUUID();
    const history = (await this.ctx.storage.get(key)) || [];
    history.push(message);
    while (history.length > 50) {
      const old = history.shift().file;
      if (!old) continue;
      await this.ctx.storage.delete("m:" + old.id);
      for (let i = 0; i < old.parts; i++) await this.ctx.storage.delete(`f:${old.id}:${i}`);
    }
    await this.ctx.storage.put(key, history);
    this.send(message, (a) => a.channel === channel);
    const dm = await this.ctx.storage.get("dm");
    const other = dm?.find((p) => p !== message.pid);
    if (other && !this.live().some((s) => s.deserializeAttachment().pid === other && s.deserializeAttachment().channel !== "-")) await this.env.ROOMS.get(this.env.ROOMS.idFromName("@global")).unread(other, message.pid);
  }

  send(data, match = () => true) {
    for (const s of this.live()) {
      if (!match(s.deserializeAttachment())) continue;
      try { s.send(JSON.stringify(data)); } catch {}
    }
  }

  calls(skip) {
    const list = this.live().filter((s) => s !== skip).map((s) => s.deserializeAttachment()).filter((a) => a.call);
    this.send({ type: "call", list: list.map(({ id, pid, name, micOff, deaf, screen }) => ({ id, pid, name, micOff, deaf, screen })) });
  }

  async history(ws, channel) {
    ws.send(JSON.stringify({ type: "history", channel, list: (await this.ctx.storage.get("history:" + channel)) || [] }));
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== "string" || raw.length > 30000 || ws.readyState !== 1) return;
    let data;
    try { data = JSON.parse(raw); } catch { return; }
    if (data?.type === "ping") return ws.send('{"type":"pong"}');
    const me = ws.deserializeAttachment();
    const muted = (await this.ctx.storage.get("muted")) || [];
    if (data?.type === "signal") return me.call && this.send({ type: "signal", from: me.id, data: data.data }, (a) => a.id === data.to && a.call);
    if (data?.type === "leave") return this.drop(ws);
    if (data?.type === "mute" || data?.type === "kick") {
      if (me.pid !== (await this.ctx.storage.get("owner")) || data.pid === me.pid) return;
      const targets = this.live().filter((s) => s.deserializeAttachment().pid === data.pid);
      const mute = data.type === "mute" && !muted.includes(data.pid);
      if (data.type === "mute") await this.ctx.storage.put("muted", mute ? [...muted, data.pid] : muted.filter((p) => p !== data.pid));
      else await this.ctx.storage.put("ban:" + data.pid, Date.now() + 10 * 60 * 1000);
      for (const s of targets) {
        if (mute || data.type === "kick") this.drop(s);
        s.send(JSON.stringify({ type: data.type === "kick" ? "kicked" : mute ? "muted" : "unmuted" }));
        if (data.type === "kick") s.close(4001, "kicked");
      }
      return this.people();
    }
    const store = this.ctx.storage;
    const to = String(data?.to || "");
    const tell = (pid, msg) => this.send(msg, (a) => a.pid === pid);
    if (data?.type === "befriend" && /^[0-9a-f]{16}$/.test(to) && to !== me.pid) {
      if (await store.get(`fr:${me.pid}:${to}`)) data.type = "accept";
      else {
        await store.put(`fr:${to}:${me.pid}`, me.name);
        return tell(to, { type: "friendreq", pid: me.pid, name: me.name });
      }
    }
    if (data?.type === "accept" || data?.type === "decline") {
      const name = await store.get(`fr:${me.pid}:${to}`);
      if (!name) return;
      await store.delete(`fr:${me.pid}:${to}`);
      if (data.type === "decline") return;
      await this.env.ROOMS.get(this.env.ROOMS.idFromName("@global")).pal(me.pid, to);
      tell(me.pid, { type: "friend", pid: to, name });
      if (this.live().some((s) => s.deserializeAttachment().pid === to)) return tell(to, { type: "friend", pid: me.pid, name: me.name });
      return store.put(`ok:${to}:${me.pid}`, me.name);
    }
    if (["addchannel", "delchannel", "mod", "icon"].includes(data?.type)) {
      if (me.pid !== (await store.get("owner"))) return;
      if (data.type === "icon") {
        const icon = String(data.icon || "");
        if (icon && (icon.length > 20000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(icon))) return;
        await store.put("icon", icon);
        return this.send({ type: "icon", icon });
      }
      if (data.type === "mod") {
        const mod = { on: !!data.on, words: (Array.isArray(data.words) ? data.words : []).map((w) => String(w).trim().toLowerCase().slice(0, 30)).filter(Boolean).slice(0, 100) };
        await store.put("mod", mod);
        return this.send({ type: "settings", ...mod });
      }
      let list = await this.channels();
      const channel = String(data.name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 20);
      if (!channel) return;
      if (data.type === "addchannel") {
        if (list.includes(channel) || list.length >= ((await this.plusFor(me.pid)) ? 50 : (await this.boosts()).length ? 35 : 20) || (await this.bad(channel))) return;
        list = [...list, channel];
      } else {
        if (channel === "general" || !list.includes(channel)) return;
        list = list.filter((c) => c !== channel);
        await this.removeFiles((await store.get("history:" + channel)) || []);
        await store.delete("history:" + channel);
      }
      await store.put("channels", list);
      return this.send({ type: "channels", list });
    }
    if (data?.type === "channel") {
      const channel = String(data.channel).slice(0, 20);
      ws.serializeAttachment({ ...me, channel });
      return this.history(ws, channel);
    }
    if (data?.type === "profile") {
      const avatar = String(data.avatar || "");
      let name = me.name;
      if (await this.bad(name)) name = "Guest";
      const plus = await this.plusFor(me.pid);
      const owned = await this.hub().owned(me.pid);
      const pick = (value, list, kind) => ((plus && list.includes(value)) || owned.includes(kind + ":" + value) ? value : "");
      const profile = { type: "profile", plus, effect: pick(data.effect, ["gold", "rainbow", "neon", "fire", "ocean"], "effect"), deco: pick(data.deco, ["gold", "fire", "ice", "purple", "emerald"], "deco"), pid: me.pid, name, bio: (await this.bad(String(data.bio || ""))) ? "" : String(data.bio || "").slice(0, plus ? 500 : 150),
        banner: pick(data.banner, ["sunset", "ocean", "galaxy", "forest"], "banner"),
        avatar: /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(avatar) && avatar.length < 20000 ? avatar : "" };
      for (const s of this.live()) {
        const a = s.deserializeAttachment();
      }
      await this.ctx.storage.put("pr:" + me.pid, profile);
      this.send(profile);
      this.calls();
      return this.people();
    }
    if (data?.type === "state") {
      if (!me.call) return;
      ws.serializeAttachment({ ...me, micOff: !!data.micOff, deaf: !!data.deaf, screen: !!data.screen });
      return this.calls();
    }
    if (data?.type === "timeout") {
      const owner = await store.get("owner");
      const mod = await this.hub().isMod(me.pid);
      // moderators and owners can time people out, but not each other
      if ((await store.get("dm")) || (!mod && me.pid !== owner) || to === me.pid || to === owner || (await this.hub().isMod(to))) return;
      const minutes = [0, 5, 60, 1440].includes(data.minutes) ? data.minutes : 5;
      const until = minutes ? Date.now() + minutes * 60000 : 0;
      await store.put("to:" + to, until);
      for (const s of this.live()) {
        if (s.deserializeAttachment().pid !== to) continue;
        if (until) this.drop(s);
        s.send(JSON.stringify({ type: "timedout", until }));
      }
      return this.people();
    }
    const until = await store.get("to:" + me.pid);
    if (until > Date.now()) return ws.send(JSON.stringify({ type: "timedout", until }));
    if (muted.includes(me.pid)) return ws.send(JSON.stringify({ type: "muted" }));
    if (data?.type === "join") {
      const ids = this.live().map((s) => s.deserializeAttachment()).filter((a) => a.call && a.id !== me.id).map((a) => a.id);
      if (ids.length >= 5) return ws.send(JSON.stringify({ type: "full" }));
      for (const s of this.live()) if (s !== ws && s.deserializeAttachment().pid === me.pid) this.drop(s);
      ws.serializeAttachment({ ...me, call: true, micOff: !!data.micOff, deaf: !!data.deaf, screen: !!data.screen });
      ws.send(JSON.stringify({ type: "peers", ids }));
      await this.hub().quest(me.pid, "call");
      return this.calls();
    }
    if (data?.type === "boost") {
      if ((await store.get("dm")) || !(await this.hub().spend(me.pid))) return ws.send('{"type":"noboost"}');
      const list = [...(await this.boosts()), Date.now() + 30 * 86400000];
      await store.put("boosts", list);
      return this.send({ type: "boost", n: list.length });
    }
    if (data?.type === "typing") return this.send({ type: "typing", name: me.name }, (a) => a.channel === me.channel && a.pid !== me.pid);
    if (data?.type === "react" || data?.type === "del") {
      const key = "history:" + me.channel;
      const history = (await store.get(key)) || [];
      const i = history.findIndex((m) => m.id && m.id === data.id);
      if (i < 0) return;
      const message = history[i];
      if (data.type === "del") {
        if (message.pid !== me.pid && me.pid !== (await store.get("owner")) && ((await store.get("dm")) || !(await this.hub().isMod(me.pid)))) return;
        history.splice(i, 1);
        await this.removeFiles([message]);
        await store.put(key, history);
        return this.send({ type: "gone", id: message.id }, (a) => a.channel === me.channel);
      }
      if (!["👍", "❤️", "😂", "😮", "🎉"].includes(data.emoji)) return;
      message.reactions ||= {};
      const who = message.reactions[data.emoji] || [];
      message.reactions[data.emoji] = who.includes(me.pid) ? who.filter((p) => p !== me.pid) : [...who, me.pid];
      if (!message.reactions[data.emoji].length) delete message.reactions[data.emoji];
      await store.put(key, history);
      return this.send({ type: "update", message }, (a) => a.channel === me.channel);
    }
    let text = String(data?.text || "");
    if (text.length > 500 && !(await this.plusFor(me.pid))) text = text.slice(0, 500);
    text = text.slice(0, 2000);
    if (!text || Date.now() - me.last < 700) return;
    ws.serializeAttachment({ ...me, last: Date.now() });
    if (await this.bad(text)) return ws.send('{"type":"blocked"}');
    if (!(await this.channels()).includes(me.channel)) return;
    await this.post(me.channel, { pid: me.pid, user: me.name, text, time: Date.now() });
    await this.hub().quest(me.pid, "msg");
  }

  drop(ws, closed) {
    const me = ws.deserializeAttachment();
    if (!me.call) return;
    ws.serializeAttachment({ ...me, call: false });
    this.send({ type: "left", id: me.id });
    this.calls(closed ? ws : null);
  }

  async webSocketClose(ws) { try { ws.close(1000); } catch {} this.drop(ws, true); await this.people(ws); }
  webSocketError(ws) { this.drop(ws, true); }
}
