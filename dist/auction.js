(() => {
  "use strict";

  const UNIT = 1 / 4294967296;
  const LEGACY_TARGETS = [1 / 6, 1 / 2, 5 / 6];

  function mix32(value) {
    value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
    value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
    return (value ^ (value >>> 16)) >>> 0;
  }

  function hashSeed(seed) {
    let hash = 0x811c9dc5;
    for (const character of String(seed)) {
      hash = Math.imul(hash ^ character.codePointAt(0), 0x01000193);
    }
    return mix32(hash);
  }

  function validatedBoard(regions, allowEmpty) {
    if (!Array.isArray(regions) || (!allowEmpty && regions.length === 0)) {
      throw new RangeError("The auction needs at least one region.");
    }
    const board = new Array(regions.length);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const region of regions) {
      const { id, x, y, tone, contrast, edge, neighbors } = region;
      if (!Number.isInteger(id) || id < 0 || id >= board.length || board[id]) {
        throw new RangeError("Region IDs must be unique integers starting at zero.");
      }
      if (![x, y].every(Number.isFinite) ||
          ![tone, contrast, edge].every(v => Number.isFinite(v) && v >= 0 && v <= 1)) {
        throw new RangeError("Regions need finite positions and statistics between zero and one.");
      }
      if (!Array.isArray(neighbors) || neighbors.some(n => !Number.isInteger(n) || n < 0 || n >= board.length)) {
        throw new RangeError("Each neighbor must refer to a region on this plate.");
      }
      board[id] = { id, x, y, tone, contrast, edge, neighbors: [...new Set(neighbors)].filter(n => n !== id) };
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
    for (const region of board) {
      region.x = maxX === minX ? 0.5 : (region.x - minX) / (maxX - minX);
      region.y = maxY === minY ? 0.5 : (region.y - minY) / (maxY - minY);
    }
    return board;
  }

  function rankDetail(board) {
    if (!board.length) return 0;
    for (const region of board) {
      // Treat differences smaller than one image level as a single detail reading.
      region.detailBin = Math.round(255 * (0.5 * region.edge + 0.35 * region.contrast + 0.15 * region.tone));
    }
    const ranked = board.slice().sort((a, b) => a.detailBin - b.detailBin);
    for (let start = 0; start < ranked.length;) {
      let end = start + 1;
      while (end < ranked.length && ranked[end].detailBin === ranked[start].detailBin) end++;
      const percentile = (start + end) / (2 * ranked.length);
      for (let i = start; i < end; i++) ranked[i].detailRank = percentile;
      start = end;
    }
    // On almost uniform paper, personal preferences carry more weight. On a
    // truly flat plate, all families receive exactly the same detail valuation.
    return Math.min(1, (ranked[ranked.length - 1].detailBin - ranked[0].detailBin) / 12);
  }

  function makeShapeTeams(options, seedHash, population) {
    const marks = options.markCoverages ?? [options.markCoverage ?? 0.5];
    if (!Array.isArray(marks) || (options.markKeys != null &&
        (!Array.isArray(options.markKeys) || options.markKeys.length !== marks.length))) {
      throw new RangeError("Each selected mark needs one coverage and one team key.");
    }
    const keys = marks.map((_, i) => String(options.markKeys?.[i] ?? i));
    if (new Set(keys).size !== keys.length) throw new RangeError("Selected mark team keys must be unique.");
    const scale = Number.isFinite(options.markScale) ? Math.max(0.5, Math.min(3, options.markScale)) : 1;
    const profiles = [];
    function add(key, coverage, screenTarget) {
      const hash = mix32(hashSeed(key) ^ seedHash);
      const angle = 2 * Math.PI * mix32(hash ^ 0xb6ec3855) * UNIT;
      const direction = 2 * Math.PI * 1.25;
      profiles.push({
        key, hash, coverage,
        detail: screenTarget ?? mix32(hash ^ 0x17d08f4c) * UNIT,
        x: direction * Math.cos(angle), y: direction * Math.sin(angle),
        phase: 2 * Math.PI * mix32(hash ^ 0x438905c1) * UNIT
      });
    }
    if (options.includeScreens) {
      ["Dot","Hatch","Stair"].forEach((key, i) => add("screen/" + key, null, LEGACY_TARGETS[i]));
    }
    marks.forEach((value, slot) => {
      const ink = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0.5;
      // Preserve each mark's measured density even where large impressions overlap.
      const scaledInk = 0.65 * ink + 0.35 * Math.min(1, ink * scale * scale);
      add("mark/" + keys[slot], scaledInk);
    });
    if (!profiles.length || profiles.length > population) {
      throw new RangeError("Select at least one team and give every team at least one bidder.");
    }
    return profiles;
  }

  // The mean distance between a fixed preference and uniform samples is
  // removed so an agent with a middle preference gets no built-in bonus.
  function affinity(preference, value) {
    return preference ** 2 + (1 - preference) ** 2 - 2 * Math.abs(preference - value);
  }

  function shapePrice(profile, region, detailWeight, neighbors) {
    const place = Math.cos(profile.x * region.x + profile.y * region.y + profile.phase);
    const local = mix32(profile.hash ^ mix32(region.id)) * UNIT - 0.5;
    const ink = profile.coverage === null ? 0 : affinity(profile.coverage, region.tone);
    return 41 + 5 * place + 4.5 * detailWeight * affinity(profile.detail, region.detailRank)
      + 4 * ink + 8 * local + 1.8 * Math.min(2, neighbors);
  }

  function run(regions, population, seed = 0, options = {}) {
    const shapeTeams = options.shapeTeams === true;
    const single = options.singleImpression === true;
    const minimum = shapeTeams ? 1 : 3;
    if (!Number.isInteger(population) || population < minimum || population > 25000) {
      throw new RangeError("Population must be a whole number between " + minimum + " and 25,000.");
    }
    // Three-agent callers keep their original families. A four-way match
    // always puts at least one bidder behind each of the four screens.
    const fourWay = !shapeTeams && population >= 4;
    const markScale = Number.isFinite(options.markScale) ? Math.max(0.5, Math.min(1.5, options.markScale)) : 1;
    const coverages = fourWay && options.markCoverages?.length ? options.markCoverages : [options.markCoverage];
    const stampTargets = coverages.map(value => {
      const coverage = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0.5;
      return 0.29 + 0.17 * Math.min(1, coverage * markScale * markScale);
    });
    const detailTargets = fourWay ? [0.125, 0.625, 0.875, stampTargets[0]] : LEGACY_TARGETS;
    if (single && regions?.length > population) {
      throw new RangeError("A one-vector auction needs at least one agent per vector site.");
    }
    const board = validatedBoard(regions, shapeTeams || single);
    const detailWeight = rankDetail(board);
    const seedHash = hashSeed(seed);
    const profiles = shapeTeams ? makeShapeTeams(options, seedHash, population) : null;
    const teamCount = profiles ? profiles.length : detailTargets.length;
    // Keep agent identities with the same artworks when the user reorders slots.
    const seats = Array.from({length:teamCount}, (_, index) => index);
    if (profiles) {
      seats.sort((a, b) => {
        if (a === b) return 0;
        return profiles[a].key < profiles[b].key ? -1 : 1;
      });
    }
    let state = seedHash;
    function draw() {
      state = (state + 0x9e3779b9) >>> 0;
      return mix32(state) * UNIT;
    }

    const order = board.map(region => region.id);
    for (let i = order.length - 1; i > 0; i--) {
      const other = Math.floor(draw() * (i + 1));
      [order[i], order[other]] = [order[other], order[i]];
    }

    // A one-vector bidder has a single 100-credit purse and retires on purchase.
    // Repeat bidders protect one credit for each remaining round.
    const initialCredits = single ? 100 : board.length + 100 + Math.ceil(54 * board.length / population);
    const credits = new Int32Array(population).fill(initialCredits);
    const points = new Int32Array(population);
    const wins = new Int32Array(population);
    const families = new Uint16Array(population);
    const teamAgents = new Array(teamCount).fill(0);
    const favoriteTone = new Float32Array(population);
    const focusX = new Float32Array(population);
    const focusY = new Float32Array(population);
    const appetite = new Float32Array(population);
    const bidders = new Uint16Array(population);
    const familyOffset = Math.floor(draw() * teamCount);
    for (let agent = 0; agent < population; agent++) {
      bidders[agent] = agent;
      families[agent] = seats[(agent + familyOffset) % teamCount];
      teamAgents[families[agent]]++;
      favoriteTone[agent] = draw();
      focusX[agent] = draw();
      focusY[agent] = draw();
      appetite[agent] = 0.9 + 0.2 * draw();
    }

    // In a one-impression auction, every active bidder still has its original
    // purse. Group nearby personal preferences to bound the best possible
    // offer, including the full seeded variation. Only a strictly lower
    // upper bound can skip a group, so equal bids still use the same tie keys.
    const grouped = single && population >= 1024 && teamCount * 160 <= population;
    let groups = [{bidders, length:population}];
    if (grouped) {
      const byKey = new Map();
      for (let agent = 0; agent < population; agent++) {
        const family = families[agent], tone = favoriteTone[agent];
        const x = focusX[agent], y = focusY[agent], multiplier = appetite[agent];
        const band = Math.max(0, Math.min(4, Math.floor((multiplier - .9) / .04)));
        const octant = (tone >= .5 ? 4 : 0) + (x >= .5 ? 2 : 0) + (y >= .5 ? 1 : 0);
        const key = (family * 5 + band) * 8 + octant;
        let group = byKey.get(key);
        if (!group) {
          group = {family, bidders:[], length:0, maxAppetite:0, minTone:1, maxTone:0,
            minX:1, maxX:0, minY:1, maxY:0};
          byKey.set(key, group);
        }
        group.bidders.push(agent);
        group.length++;
        group.maxAppetite = Math.max(group.maxAppetite, multiplier);
        group.minTone = Math.min(group.minTone, tone);
        group.maxTone = Math.max(group.maxTone, tone);
        group.minX = Math.min(group.minX, x);
        group.maxX = Math.max(group.maxX, x);
        group.minY = Math.min(group.minY, y);
        group.maxY = Math.max(group.maxY, y);
      }
      groups = [...byKey.values()].sort((a, b) => b.maxAppetite - a.maxAppetite);
    }

    const owners = new Array(board.length).fill(-1);
    const familyPoints = new Array(profiles ? teamCount : 4).fill(0);
    const moves = [];
    let tieRounds = 0;
    let winningAgents = 0;
    let leader = -1;
    let active = population;
    let bidCount = 0;
    const championSalt = mix32(seedHash ^ 0x4f1bbcdc);

    const fit = options.teamColorFit;
    const teamBids = fit ? new Float64Array(teamCount) : null;
    const friendly = new Uint16Array(teamCount);
    for (let round = 0; round < order.length; round++) {
      const region = board[order[round]];
      friendly.fill(0);
      for (const neighbor of region.neighbors) {
        const owner = owners[neighbor];
        if (owner >= 0) friendly[owner]++;
      }
      if (fourWay) {
        // Bid for the mark that would print at this region's mean darkness.
        const slot = Math.min(stampTargets.length-1, Math.floor(region.tone * stampTargets.length));
        detailTargets[3] = stampTargets[slot];
      }
      // A distant pigment can cost up to 70 credits. Color is evaluated once
      // for the whole team before its individual agents submit personal bids.
      if (teamBids) {
        for (let family = 0; family < teamCount; family++) {
          const regional = shapePrice(profiles[family], region, detailWeight, friendly[family]);
          teamBids[family] = regional - 70 * (1 - fit(region.id, family));
        }
      }
      const base = teamBids ?? (profiles ? profiles.map((profile, family) => shapePrice(profile, region, detailWeight, friendly[family])
          + (options.toneStrategies ? 16 * affinity(profile.coverage,region.tone) : 0))
        : detailTargets.map((target, family) =>
        44 - 32 * detailWeight * Math.min(1, 1.8 * Math.abs(region.detailRank - target))
          + 3 * Math.min(2, friendly[family])
      ));
      const unplayed = single ? 0 : order.length - round - 1;
      const variationSalt = Math.floor(draw() / UNIT);
      const tieSalt = Math.floor(draw() / UNIT);
      let winner = -1;
      let winningBid = -1;
      let winningKey = -1;
      let winnerSlot = -1, winnerGroup;
      let runnerUp = -1;
      let runnerUpBid = -1;
      let runnerUpKey = -1;

      // Snapshot auction. No score, ownership, or purse changes during this loop.
      bidCount += active;
      for (const group of groups) {
        if (grouped) {
          const toneGap = Math.max(0, group.minTone - region.tone, region.tone - group.maxTone);
          const dx = Math.max(0, group.minX - region.x, region.x - group.maxX);
          const dy = Math.max(0, group.minY - region.y, region.y - group.maxY);
          const maximum = base[group.family] + 17 * (1 - toneGap) + 18 * (1 - .5 * (dx + dy)) + 12;
          if (Math.max(1, Math.round(group.maxAppetite * maximum)) < runnerUpBid) continue;
        }
        for (let slot = 0; slot < group.length; slot++) {
          const agent = group.bidders[slot];
          const toneFit = 1 - Math.abs(favoriteTone[agent] - region.tone);
          const distance = Math.abs(focusX[agent] - region.x) + Math.abs(focusY[agent] - region.y);
          const variation = mix32(agent ^ variationSalt) * UNIT;
          const valuation = base[families[agent]] + 17 * toneFit + 18 * (1 - 0.5 * distance) + 12 * variation;
          const bid = Math.min(credits[agent] - unplayed, Math.max(1, Math.round(appetite[agent] * valuation)));
          // Most bids will never enter the top two and need no tiebreak draw.
          if (bid < runnerUpBid) continue;
          // mix32 is a permutation, so every tied agent has a unique seeded rank.
          const key = mix32(agent ^ tieSalt);
          if (bid > winningBid || (bid === winningBid && key > winningKey)) {
            runnerUp = winner;
            runnerUpBid = winningBid;
            runnerUpKey = winningKey;
            winner = agent;
            winningBid = bid;
            winningKey = key;
            winnerSlot = slot;
            winnerGroup = group;
          } else if (bid > runnerUpBid || (bid === runnerUpBid && key > runnerUpKey)) {
            runnerUp = agent;
            runnerUpBid = bid;
            runnerUpKey = key;
          }
        }
      }

      const family = families[winner];
      const colorPoints = fit ? Math.round(4 * fit(region.id, family)) : 0;
      const award = 1 + Math.round(4 * region.contrast) + Math.min(2, friendly[family]) + colorPoints;
      owners[region.id] = family;
      credits[winner] -= winningBid;
      points[winner] += award;
      familyPoints[family] += award;
      if (wins[winner]++ === 0) winningAgents++;
      if (winningBid === runnerUpBid) tieRounds++;
      if (leader < 0 || points[winner] > points[leader] ||
          (points[winner] === points[leader] && (wins[winner] > wins[leader] ||
          (wins[winner] === wins[leader] && mix32(winner ^ championSalt) > mix32(leader ^ championSalt))))) {
        leader = winner;
      }
      moves.push({
        region: region.id, agent: winner, family, bid: winningBid, runnerUp, runnerUpBid,
        runnerUpFamily: runnerUp < 0 ? -1 : families[runnerUp], points: award,
        ...(fit ? {colorPoints} : {leaders: familyPoints.slice()}),
        ...(single ? {vector: region.id, bidders: active} : {})
      });
      // Removal follows scoring, after all remaining agents submitted a bid.
      if (single) {
        active--;
        winnerGroup.bidders[winnerSlot] = winnerGroup.bidders[--winnerGroup.length];
      }
    }

    return {
      moves, owners,
      summary: {
        agents: population, rounds: order.length, bids: bidCount, familyPoints,
        champion: leader < 0 ? null : { agent: leader, family: families[leader], points: points[leader] },
        winningAgents, tieRounds, initialCredits, teamAgents
      }
    };
  }

  globalThis.PlateAuction = { run };
})();
