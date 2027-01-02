/* ============================================================
   DAILY PACK SETTINGS: change anything here, nothing else needs editing.
   After changing RATES, EXCHANGE or CARDS_PER_PACK, re-run test/simulate.mjs
   to see how long the binder takes to fill.
   ============================================================ */
const CONFIG = {
  GAME_NAME: "Playbook",     // the collecting side. The hoop game's own name is GAME, below.
  CARDS_PER_PACK: 5,
  // Pull rates per card, in percent. They must add up to 100.
  RATES: { base: 54, uncommon: 27, rare: 13, legendary: 5, story: 1 },
  // Only these come in a foil version, and FOIL is how many of them in a hundred do. Rares, legendaries and Storybook cards have one version each, with a shine of their own.
  FOIL_IN: ["base", "uncommon"],
  FOIL: 5,
  // Spares of one rarity needed for a one-card pack of the same rarity. The card is random, so it may be another spare.
  EXCHANGE: { base: 10, uncommon: 6, rare: 4, legendary: 2 },
  // The chance, in percent, that a swap gives a card one rarity up. For legendaries that's a Storybook card you don't have.
  SWAP_UP: 10,
  SUBSCRIBER_EXTRA_PACK: true, // for paid subscribers
  TIME_ZONE: "America/Chicago", // a new day starts at midnight here
  FIRST_SEASON: "2027-Q1",    // days before this quarter count toward it (a preseason)
  // Rewards for coming back, all in the game only. foil counts every day the daily pack is opened. The track counts days in a row: packs says which day brings which one-card pack, and after the last day it starts again.
  STREAK: { foil: 7, days: 14, packs: { 4: "uncommonPack", 9: "rarePack", 14: "legendPack" } },
  // The game and the weekly leaderboard. How it plays is in src/round.js.
  GAME: "Shot Clock",
  // Each player's best score of each day goes on the board, so seven a week at most. Nothing is added up. Packs go by a player's highest place, once.
  // For each place down to "to": bonus packs of five cards, then one-card packs, Storybook, legendary or rare.
  BOARD: { show: 25, packs: [{ to: 1, packs: 3, tales: 1 }, { to: 3, packs: 2, legends: 1 }, { to: 10, packs: 1, rares: 1 }, { to: 25, packs: 1 }] },
  // Survival, the daily challenge. Everyone gets the same run that day. tries: how many count. clear: clear this many stages for a foil pack, once a day.
  // top: this many places on the day's board get one more after midnight, and so do the day's best Shot Clock scores from clockFrom on. most: how many of those one player can get for one day.
  // The stages themselves are SURVIVAL in src/round.js. from: the day it opens on the live site. Until then there is one Shot Clock, with no modes to pick. The private preview always shows both.
  DAILY: { from: "2027-01-04", tries: 3, clear: 1, top: 3, clockFrom: "2027-01-04", most: 1 },
  // High scores from before this day don't count. Shot Clock went from 15-second quarters to 10 the night before.
  SCORES_FROM: "2027-01-01",
  // Sharing a score or a card (live site only). The link's page is /s/<code> and its preview is a picture drawn in src/share.js. Nothing is given for sharing or posting.
  // friend: bonus packs for both players when someone new opens a first pack from a reader's link. Each reader gets it once a week at most.
  SHARE: { friend: 1 },
  // Accounts (live site only). Where "Log in" sends people: the Tome page whose Play button carries their subscription.
  ACCOUNTS: false,            // build.py turns this on for the live site
  LOGIN_URL: "https://read.tomecollective.com/p/daily-pack",
  HOME_URL: "https://www.tomecollective.com", // where the Home button goes
  JOIN_URL: "https://read.tomecollective.com/subscribe",
  SHOW_TEST_TOOLS: true,      // set to false (or delete the marked block) before this goes public
};
const MODES = { clock: "Top score mode", survival: "Survival mode" }; // the two ways to play Shot Clock
const RARITIES = ["base", "uncommon", "rare", "legendary"];
const RARITY = {
  base:      { label: "Base",       color: "#F4E3B5", pips: 1 },
  uncommon:  { label: "Uncommon",   color: "#4FD6A0", pips: 2 },
  rare:      { label: "Rare",       color: "#9C8BFF", pips: 3 },
  legendary: { label: "Legendary", color: "#FFB515", pips: 4 },
  story:     { label: "Storybook", color: "#FF6F91", pips: 1 }, // the special cards below: outside the 120, one design each
};
/* The 30 cards. The card shows only the city; "what" is a note for us and never appears on the page.
   a = main color, b = light color, c and d = accents, bg and bg2 = card backgrounds.
   hr shifts the rare coloring around the color wheel (allC: accents too).            */
const CAST = [
  // Northeast
  { id:"bos", city:"Boston",        what:"four-leaf clover",  a:"#4DB65C", b:"#9BE08A", c:"#FFD23F", d:"#2F7F45", bg:"#FFC1CF", bg2:"#BFE3FF", hr:130 },
  { id:"bkn", city:"Brooklyn",      what:"hoop and net",      a:"#FFFFFF", b:"#D9EEF5", c:"#F2673A", d:"#5C7FA8", bg:"#A8E6C1", bg2:"#FFC2D4", hr:-60, allC:true },
  { id:"nyc", city:"New York",      what:"big apple",         a:"#E9454B", b:"#FF9C93", c:"#58B948", d:"#7A4A24", bg:"#BDEBD6", bg2:"#FFE08A", hr:-90 },
  { id:"phi", city:"Philadelphia",  what:"cracked bell",      a:"#C9853C", b:"#F3C77F", c:"#8A5A2C", d:"#7A4A24", bg:"#7FE0D0", bg2:"#FFB59E", hr:200 },
  { id:"tor", city:"Toronto",       what:"small dinosaur",    a:"#5DB85A", b:"#D9F0A3", c:"#F29A3A", d:"#2F7F45", bg:"#FFCF7A", bg2:"#B7D7FF", hr:80 },
  // Great Lakes
  { id:"chi", city:"Chicago",       what:"bull",              a:"#8A5638", b:"#F1DDBF", c:"#FFC93C", d:"#4A2D20", bg:"#A9DDF3", bg2:"#FFD98A", hr:-120 },
  { id:"cle", city:"Cleveland",     what:"plumed hat and swords", a:"#7C5AA6", b:"#B79BD8", c:"#FF7E9D", d:"#C9D6DB", bg:"#FFE08A", bg2:"#A5EBC3", hr:-90 },
  { id:"det", city:"Detroit",       what:"muscle car",        a:"#FF8A2A", b:"#FFE0B0", c:"#FFF3B0", d:"#C9D6DB", bg:"#B9A4F5", bg2:"#A5EBC3", hr:-90 },
  { id:"ind", city:"Indiana",       what:"race car",          a:"#E8505B", b:"#FFFFFF", c:"#3CC2B5", d:"#C9D6DB", bg:"#BDE58C", bg2:"#FFD0A0", hr:-70 },
  { id:"mke", city:"Milwaukee",     what:"stag",              a:"#B97745", b:"#F7DDB8", c:"#8C5A35", d:"#5B3A26", bg:"#9AD4F0", bg2:"#F9C4D8", hr:-110 },
  // Southeast
  { id:"atl", city:"Atlanta",       what:"hawk",              a:"#A9623A", b:"#F6DFC0", c:"#FFC93C", d:"#6B3A24", bg:"#A6E3E9", bg2:"#D6C2FF", hr:-120 },
  { id:"clt", city:"Charlotte",     what:"hornet",            a:"#FFC933", b:"#E8F7FF", c:"#4A3427", d:"#FF9A2E", bg:"#FFB9C9", bg2:"#B8E8A0", hr:-65 },
  { id:"mia", city:"Miami",         what:"flame",             a:"#FF6B3D", b:"#FFD84D", c:"#FFA02E", d:"#FFF3B8", bg:"#8FE3E0", bg2:"#D6C2FF", hr:160, allC:true },
  { id:"orl", city:"Orlando",       what:"top hat and wand",         a:"#5A3F7E", b:"#FFFFFF", c:"#FF6F9C", d:"#FFD94A", bg:"#A5E8C8", bg2:"#FFD9A0", hr:70 },
  { id:"dcx", city:"Washington",    what:"wizard hat",        a:"#5B63C9", b:"#A9B0F5", c:"#FFD94A", d:"#FF9CC2", bg:"#FFC98F", bg2:"#BFEFD8", hr:80 },
  // Mountains and north
  { id:"den", city:"Denver",        what:"gold nugget",       a:"#FFC02E", b:"#FFE98F", c:"#E8960F", d:"#9A5B34", bg:"#C9B0F2", bg2:"#9DE5C8", hr:250, allC:true },
  { id:"msp", city:"Minnesota",     what:"wolf on a log",     a:"#8E99A8", b:"#FFFFFF", c:"#A8683C", d:"#5D6675", bg:"#FFCF7A", bg2:"#FFB9CF", hr:60, keepB:true },
  { id:"okc", city:"Oklahoma City", what:"storm cloud",       a:"#8C86A8", b:"#C9C4DE", c:"#FFE04A", d:"#7CC7E8", bg:"#A8EBC8", bg2:"#FFC2B0", hr:-70 },
  { id:"pdx", city:"Portland",      what:"trail sign", a:"#B9793F", b:"#E9B878", c:"#FFD94A", d:"#4E8F5B", bg:"#A9D9F5", bg2:"#FFD0B0", hr:170 },
  { id:"slc", city:"Utah",          what:"saxophone",         a:"#FFB93B", b:"#FFE59A", c:"#FFFFFF", d:"#C67A14", bg:"#FF9F90", bg2:"#BFE3FF", hr:150 },
  // West coast
  { id:"sfo", city: "Bay Area",      what:"warrior helmet",    a:"#C9A063", b:"#F2DCA6", c:"#EF5B5B", d:"#8B6A3A", bg:"#F5B5D8", bg2:"#A9E6DC", hr:170 },
  { id:"lax", city:"Los Angeles",   what:"clipper ship",      a:"#A5623A", b:"#FFF8E4", c:"#3FA6C9", d:"#7A4A24", bg:"#FFDF7E", bg2:"#FFB9A8", hr:180, keepB:true },
  { id:"hwd", city:"Los Angeles",   what:"lake with a canoe", a:"#38AFC4", b:"#A6E9EE", c:"#E9573F", d:"#3F9A63", bg:"#FFC3A0", bg2:"#D3EE9A", hr:140 },
  { id:"phx", city:"Phoenix",       what:"sun and cactus",    a:"#FFC933", b:"#FFE98F", c:"#FF9A2E", d:"#3F9F74", bg:"#8FD8F0", bg2:"#FFC0B8", hr:-70 },
  { id:"sac", city:"Sacramento",    what:"crown",             a:"#FFC93C", b:"#FFE98F", c:"#E8505B", d:"#35A98F", bg:"#9DDDE8", bg2:"#FFC4B8", hr:110 },
  // Southwest
  { id:"dal", city:"Dallas",        what:"wild horse",        a:"#C98A52", b:"#F4D2A5", c:"#5B3A26", d:"#3E291D", bg:"#A9E6DC", bg2:"#FFD27F", hr:-120 },
  { id:"hou", city:"Houston",       what:"rocket",            a:"#F7F7F2", b:"#CFE3EA", c:"#F2803A", d:"#3CB9C9", bg:"#B7A5F2", bg2:"#C5EF95", hr:150, allC:true },
  { id:"mem", city:"Memphis",       what:"grizzly bear",      a:"#8F5A34", b:"#E3B98A", c:"#FFFFFF", d:"#5A3620", bg:"#C8EC8A", bg2:"#FFC98F", hr:255 },
  { id:"nol", city:"New Orleans",   what:"pelican",           a:"#FFFFFF", b:"#D5DEE6", c:"#FF9A2E", d:"#5F6B7A", bg:"#FFB9DD", bg2:"#A9E6DC", hr:150, allC:true, keepB:true },
  { id:"sat", city:"San Antonio",   what:"cowboy boot and spur",     a:"#B26A3C", b:"#E8B27A", c:"#C9D6DB", d:"#6E3F22", bg:"#9BE3D3", bg2:"#FFD98A", hr:160 },
];
CAST.sort((x, y) => x.city < y.city ? -1 : x.city > y.city ? 1 : 0); // the binder and the card numbers run from A to Z
/* Five special cards a season: full-art matchups that mark a real game. Facts only: two cities and a date, never who won.
   Each one has its own drawing in src/art.js under the same id. A new season needs five new lines here and five new drawings.
   sb is the card's own SB number. It never starts over: the secret card is SB-6, so the next season runs from SB-7 to SB-12.
   A card marks a game that was played before its season starts. Dates checked January 1, 2027, at nba.com and espn.com. */
const STORIES = [
  { id:"s1a", sb:1, season:"2027-Q1", title:"Opening Night",   cities:["Philadelphia", "New York"],     date:"October 20, 2026" },
  { id:"s1b", sb:2, season:"2027-Q1", title:"Mexico City",     cities:["Denver", "Indiana"],            date:"November 7, 2026" },
  { id:"s1c", sb:3, season:"2027-Q1", title:"Cup Final",       cities:["San Antonio", "Boston"],        date:"December 11, 2026" },
  { id:"s1d", sb:4, season:"2027-Q1", title:"Christmas Day",   cities:["San Antonio", "New York"],      date:"December 25, 2026" },
  { id:"s1g", sb:5, season:"2027-Q1", title:"Father and Son",  cities:["Philadelphia", "Los Angeles"],  date:"December 25, 2026" },
  /* Q2 2027, the first of five. The other four, SB-8 to SB-11, and a new secret card, SB-12, come before April 1. */
  { id:"s1e", sb:7, season:"2027-Q2", title:"Paris",           cities:["San Antonio", "New Orleans"],  date:"January 14, 2027" },
];
/* A card that changed seasons after the season began: a copy pulled before the change becomes the card that took its pocket. */
const MOVED = { "2027-Q1": { "s1e-story": "s1g-story" } };
/* The secret sixth Storybook card, earned by filling the binder: a stained glass window of five cities, a different five each season, drawn in src/glass.js.
   A full binder keeps the card of its own season. The other 25 cities follow, five a quarter, through Q2 2028. */
const SECRETS = [
  { id:"x1", sb:6, season:"2027-Q1", title:"The Atlantic Window", cities:["Boston", "Brooklyn", "New York", "Philadelphia", "Toronto"] },
];
