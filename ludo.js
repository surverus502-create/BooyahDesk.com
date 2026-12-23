// ============================================================================
// BooyahDesk - Real-Time 1v1 Ludo Game Module (Others -> Ludo)
// Pure Vanilla ES Module + Firebase Firestore Transactions
// ============================================================================

export const DEFAULT_LUDO_COMMISSION_PERCENT = 10;

export const DEFAULT_LUDO_TIERS = [
  { id: "newbie", name: "Newbie", betAmount: 10, winAmount: 18, active: true, order: 1 },
  { id: "rookie", name: "Rookie", betAmount: 25, winAmount: 45, active: true, order: 2 },
  { id: "primary", name: "Primary", betAmount: 50, winAmount: 90, active: true, order: 3 },
  { id: "master", name: "Master", betAmount: 100, winAmount: 180, active: true, order: 4 },
  { id: "epic", name: "Epic", betAmount: 250, winAmount: 450, active: true, order: 5 },
  { id: "lord", name: "Lord", betAmount: 500, winAmount: 900, active: true, order: 6 },
  { id: "king", name: "King", betAmount: 1000, winAmount: 1800, active: true, order: 7 },
  { id: "legend", name: "Legend", betAmount: 2500, winAmount: 4500, active: true, order: 8 }
];

const MATCHMAKING_DURATION_MS = 60000;
const STAKING_DEADLINE_MS = 12000;
const TURN_DURATION_MS = 20000;
const LUDO_BUILD_VERSION = "v121";

// 52 outer track coordinates [row, col] clockwise around 15x15 Ludo board
// Index 0 = [13,6] (P1 Red Bottom-Left Start), Index 26 = [1,8] (P2 Emerald Top-Right Start)
const OUTER_TRACK_COORDS = [
  [13, 6], [12, 6], [11, 6], [10, 6], [9, 6], // 0..4
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0], // 5..10
  [7, 0], // 11
  [6, 0], [6, 1], [6, 2], [6, 3], [6, 4], [6, 5], // 12..17
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6], // 18..23
  [0, 7], // 24
  [0, 8], // 25
  [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], // 26..30
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14], // 31..36
  [7, 14], // 37
  [8, 14], [8, 13], [8, 12], [8, 11], [8, 10], [8, 9], // 38..43
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8], // 44..49
  [14, 7], // 50
  [14, 6]  // 51
];

const SAFE_GLOBAL_INDICES = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

const P1_HOME_LANE = [
  [13, 7], [12, 7], [11, 7], [10, 7], [9, 7]
];
const P2_HOME_LANE = [
  [1, 7], [2, 7], [3, 7], [4, 7], [5, 7]
];

const P1_YARD_SLOTS = [
  [10.7, 1.7], [10.7, 3.8], [12.8, 1.7], [12.8, 3.8]
];
const P2_YARD_SLOTS = [
  [1.7, 10.7], [1.7, 12.8], [3.8, 10.7], [3.8, 12.8]
];

const P1_GOAL_SLOTS = [
  [8.05, 6.45], [8.05, 7.55], [7.65, 7.0], [8.35, 7.0]
];
const P2_GOAL_SLOTS = [
  [5.95, 6.45], [5.95, 7.55], [6.35, 7.0], [5.65, 7.0]
];

const DICE_PIPS_MAP = {
  0: [],
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8]
};

let ctxRef = null;
const ludoState = {
  screen: "lobby", // 'lobby' | 'matching' | 'reconnecting' | 'playing' | 'finished'
  searchingTier: null,
  queueExpiresAtMs: 0,
  myQueueCreatedAtMs: 0,
  queueUnsub: null,
  queuePoolUnsub: null,
  matchmakingSessionId: 0,
  matchAttemptBusy: false,
  latestQueueCandidates: [],
  candidateCooldownMap: new Map(),
  candidateFirstSeenMap: new Map(),
  lastPoolFallbackScanAtMs: 0,
  mmStatusMsg: "",
  mmLastErrToastAtMs: 0,
  mmErrorReport: null,
  matchId: "",
  matchData: null,
  matchUnsub: null,
  tickTimer: null,
  heartbeatTimer: null,
  reconnectTimer: null,
  isRollingAnim: false,
  actionBusy: false,
  cornerMenuOpen: false,
  leaveConfirmOpen: false,
  claimedMatchIds: new Set(),
  refundedMatchIds: new Set(),
  stakingInFlightIds: new Set(),
  lastTimeoutSeqAttempt: -1,
  lastTimeoutAttemptAtMs: 0,
  lastTurnMsg: "",
  boardHtmlCacheMatchId: "",
  resultHtmlCacheMatchId: "",
  needsLobbyScrollToBottom: true,
  lastCountdownTickSec: -1,
  lastWinSfxAtMs: 0,
  lastLoseSfxAtMs: 0,
  lastMatchFoundSfxAtMs: 0,
  lastMatchStartSfxAtMs: 0,
  winFlightTriggeredMatchIds: new Set(),
  balanceAnimActive: false,
  balanceAnimRaf: 0,
  suppressNextTapClick: false
};

function getEsc() {
  return ctxRef?.helpers?.esc || ((s) => String(s || ""));
}

function getSafePhoto(raw) {
  const s = String(raw || "").trim();
  if (s && (s.startsWith("data:image/") || /^https?:\/\//i.test(s))) {
    return s;
  }
  return "";
}

function getLudoAppLogoUrl() {
  const getter = ctxRef?.helpers?.getEffectiveAppLogoUrl;
  if (typeof getter === "function") return getter();
  const raw = String(ctxRef?.state?.appConfig?.appLogoUrl || "").trim();
  const safe = ctxRef?.helpers?.sanitizeSafeUrl ? ctxRef.helpers.sanitizeSafeUrl(raw, true) : getSafePhoto(raw);
  return safe || "./icon.svg";
}

function ensureLudoAudioCtx() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!playLudoSfx._ctx) {
      playLudoSfx._ctx = new AudioCtx();
    }
    const ac = playLudoSfx._ctx;
    if (ac.state === "suspended") {
      ac.resume().catch(() => {});
    }
    return ac;
  } catch {
    return null;
  }
}

function playLudoSfx(kind = "step", opts = {}) {
  try {
    const ac = ensureLudoAudioCtx();
    if (!ac) return;
    const now = ac.currentTime;

    const tone = (freq, startOffset, dur, vol = 0.12, type = "triangle", endFreq = null, cutoff = 2800) => {
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      const filter = ac.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(cutoff, now + startOffset);
      osc.type = type;
      const t0 = now + startOffset;
      osc.frequency.setValueAtTime(freq, t0);
      if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + dur);
      gain.gain.setValueAtTime(0.0008, t0);
      gain.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.012, dur * 0.3));
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ac.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.025);
    };

    if (kind === "tap") {
      tone(540, 0, 0.048, 0.085, "sine", 740, 2200);
    } else if (kind === "select") {
      tone(440, 0, 0.06, 0.095, "triangle", 660, 2800);
      tone(880, 0.04, 0.085, 0.08, "sine", 1174.66, 3400);
    } else if (kind === "tick") {
      const urgent = Boolean(opts?.urgent);
      if (urgent) {
        tone(1120, 0, 0.032, 0.07, "triangle", 760, 2600);
        tone(1480, 0.015, 0.028, 0.035, "sine", 980, 3200);
      } else {
        tone(880, 0, 0.026, 0.05, "sine", 620, 2100);
      }
    } else if (kind === "matchmaking") {
      tone(392, 0, 0.1, 0.08, "sine", 523.25);
      tone(587.33, 0.09, 0.14, 0.085, "triangle", 659.25);
    } else if (kind === "match_found") {
      const tMs = Date.now();
      if (tMs - ludoState.lastMatchFoundSfxAtMs < 1000) return;
      ludoState.lastMatchFoundSfxAtMs = tMs;
      tone(523.25, 0, 0.09, 0.11, "triangle");
      tone(659.25, 0.075, 0.12, 0.12, "sine", 783.99);
    } else if (kind === "match_start") {
      const tMs = Date.now();
      if (tMs - ludoState.lastMatchStartSfxAtMs < 1200) return;
      ludoState.lastMatchStartSfxAtMs = tMs;
      tone(440, 0, 0.09, 0.11, "triangle");
      tone(554.37, 0.075, 0.09, 0.11, "triangle");
      tone(659.25, 0.15, 0.1, 0.12, "triangle");
      tone(880, 0.23, 0.22, 0.14, "sine", 1046.5, 3600);
    } else if (kind === "dice") {
      tone(270, 0, 0.04, 0.08, "triangle", 410);
      tone(390, 0.05, 0.04, 0.085, "triangle", 540);
      tone(510, 0.1, 0.045, 0.09, "triangle", 660);
      tone(690, 0.155, 0.075, 0.105, "sine", 840);
    } else if (kind === "step") {
      const hopIdx = Number(opts?.hopIndex || 0);
      const pitchBoost = Math.min(180, hopIdx * 28);
      tone(460 + pitchBoost, 0, 0.052, 0.09, "sine", 660 + pitchBoost, 2400);
    } else if (kind === "capture") {
      tone(820, 0, 0.085, 0.135, "sawtooth", 210, 2600);
      tone(520, 0.07, 0.11, 0.12, "triangle", 880, 3200);
      tone(1046.5, 0.15, 0.15, 0.11, "sine", 1174.66, 3600);
    } else if (kind === "home") {
      tone(523.25, 0, 0.1, 0.11, "triangle");
      tone(659.25, 0.075, 0.1, 0.11, "triangle");
      tone(783.99, 0.15, 0.2, 0.13, "sine", 1046.5);
    } else if (kind === "coin") {
      const pitchShift = (Number(opts?.index || 0) % 4) * 65;
      tone(1174.66 + pitchShift, 0, 0.065, 0.065, "sine", 1567.98 + pitchShift, 4200);
      tone(1567.98 + pitchShift, 0.035, 0.08, 0.045, "triangle", 2093, 4400);
    } else if (kind === "win") {
      const tMs = Date.now();
      if (tMs - ludoState.lastWinSfxAtMs < 1500) return;
      ludoState.lastWinSfxAtMs = tMs;
      tone(523.25, 0, 0.11, 0.12, "triangle");
      tone(659.25, 0.09, 0.11, 0.12, "triangle");
      tone(783.99, 0.18, 0.12, 0.13, "triangle");
      tone(1046.5, 0.27, 0.22, 0.14, "sine", 1174.66, 3800);
      tone(1318.5, 0.39, 0.36, 0.15, "sine", 1567.98, 4200);
    } else if (kind === "lose") {
      const tMs = Date.now();
      if (tMs - ludoState.lastLoseSfxAtMs < 1500) return;
      ludoState.lastLoseSfxAtMs = tMs;
      tone(440, 0, 0.15, 0.1, "triangle", 392, 2200);
      tone(349.23, 0.14, 0.16, 0.095, "triangle", 311.13, 2000);
      tone(293.66, 0.29, 0.28, 0.09, "sine", 220, 1800);
    }
  } catch {
    // Ignore audio context errors
  }
}

function playTokenStepSequence(stepsCount = 1, followSfx = "") {
  const hops = Math.min(6, Math.max(1, Math.round(Number(stepsCount) || 1)));
  for (let i = 0; i < hops; i++) {
    setTimeout(() => playLudoSfx("step", { hopIndex: i }), i * 60);
  }
  if (followSfx) {
    setTimeout(() => playLudoSfx(followSfx), hops * 60 + 25);
  }
}

export function buildLudoTierMap(tiers) {
  const map = {};
  (Array.isArray(tiers) ? tiers : DEFAULT_LUDO_TIERS).forEach((t, idx) => {
    const id = String(t?.id || `tier_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
    if (!id) return;
    const rawWin = t?.winAmount;
    const winNum = rawWin !== undefined && rawWin !== null && rawWin !== "" ? Number(rawWin) : 18;
    map[id] = {
      id,
      name: String(t?.name || id).slice(0, 40),
      betAmount: Math.max(5, Math.round(Number(t?.betAmount ?? 10))),
      winAmount: Math.max(0, Math.round(Number.isFinite(winNum) ? winNum : 18)),
      active: t?.active !== false
    };
  });
  return map;
}

export function getConfiguredLudoTiers(appConfig) {
  const raw = Array.isArray(appConfig?.ludoTiers) && appConfig.ludoTiers.length
    ? appConfig.ludoTiers
    : DEFAULT_LUDO_TIERS;
  return raw
    .map((t, idx) => {
      const rawWin = t?.winAmount;
      const winNum = rawWin !== undefined && rawWin !== null && rawWin !== "" ? Number(rawWin) : 18;
      return {
        id: String(t?.id || `tier_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || `tier_${idx + 1}`,
        name: String(t?.name || `Tier ${idx + 1}`).slice(0, 40),
        betAmount: Math.max(5, Math.round(Number(t?.betAmount ?? 10))),
        winAmount: Math.max(0, Math.round(Number.isFinite(winNum) ? winNum : 18)),
        active: t?.active !== false,
        order: Number(t?.order ?? idx + 1)
      };
    })
    .sort((a, b) => a.order - b.order);
}

export function getLudoCommissionPercent(appConfig) {
  const pct = Number(appConfig?.ludoCommissionPercent ?? DEFAULT_LUDO_COMMISSION_PERCENT);
  return Number.isFinite(pct) ? Math.min(50, Math.max(0, pct)) : DEFAULT_LUDO_COMMISSION_PERCENT;
}

function getCryptoDiceRoll() {
  if (window.crypto && window.crypto.getRandomValues) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return (arr[0] % 6) + 1;
  }
  return Math.floor(Math.random() * 6) + 1;
}

function getTokenGlobalIndex(playerKey, pos) {
  if (pos < 0 || pos > 50) return -1;
  const offset = playerKey === "p1" ? 0 : 26;
  return (offset + pos) % 52;
}

function getLegalMoveIndices(tokensArr, diceVal) {
  if (!Array.isArray(tokensArr) || diceVal < 1 || diceVal > 6) return [];
  const res = [];
  for (let i = 0; i < 4; i++) {
    const pos = Number(tokensArr[i] ?? -1);
    if (pos === -1 && diceVal === 6) {
      res.push(i);
    } else if (pos >= 0 && pos + diceVal <= 56) {
      res.push(i);
    }
  }
  return res;
}

function getRawBoardCoords(playerKey, tokenIdx, pos) {
  if (pos < 0) {
    const slots = playerKey === "p1" ? P1_YARD_SLOTS : P2_YARD_SLOTS;
    return slots[tokenIdx] || slots[0];
  }
  if (pos <= 50) {
    const gIdx = getTokenGlobalIndex(playerKey, pos);
    return OUTER_TRACK_COORDS[gIdx] || [7, 7];
  }
  if (pos <= 55) {
    const lane = playerKey === "p1" ? P1_HOME_LANE : P2_HOME_LANE;
    return lane[pos - 51] || [7, 7];
  }
  const goals = playerKey === "p1" ? P1_GOAL_SLOTS : P2_GOAL_SLOTS;
  return goals[tokenIdx] || goals[0];
}

function renderMiniAvatar(profileLike) {
  const esc = getEsc();
  const buildAvatarInnerHtml = ctxRef?.helpers?.buildAvatarInnerHtml;
  if (typeof buildAvatarInnerHtml === "function") {
    return buildAvatarInnerHtml(profileLike);
  }
  const photo = getSafePhoto(profileLike?.photoURL);
  if (photo) {
    return `<img src="${esc(photo)}" alt="${esc(profileLike?.name || "Player")}" referrerpolicy="no-referrer" onerror="this.remove();" />`;
  }
  return esc(String(profileLike?.name || "P").trim().charAt(0).toUpperCase() || "P");
}

function getLudoPrimeLevel(uid, fallbackObj = null) {
  const { state, helpers } = ctxRef || {};
  const resolveFn = helpers?.resolveUserPrimeLevel || ((v) => Number(v?.prime_level ?? v ?? 0));
  let lvl = resolveFn(fallbackObj || 0);
  if (uid && state?.user?.uid === uid && state?.profile) {
    lvl = Math.max(lvl, resolveFn(state.profile));
  }
  const cached = uid ? state?.publicProfileCache?.[uid] : null;
  if (cached) lvl = Math.max(lvl, resolveFn(cached));
  return lvl;
}

function renderLudoPrime10FrameHtml(uid, fallbackObj = null) {
  const esc = getEsc();
  const safeUid = String(uid || "").trim();
  const lvl = getLudoPrimeLevel(safeUid, fallbackObj);
  const svg = lvl >= 10 && ctxRef?.helpers?.getPrime10FrameSvg ? ctxRef.helpers.getPrime10FrameSvg() : "";
  return `<span class="prime10-avatar-frame is-global is-ludo${lvl >= 10 ? "" : " hidden"}" data-ludo-p10-uid="${esc(safeUid)}" aria-hidden="true">${svg}</span>`;
}

function hydrateLudoPrimeFrames(uids = []) {
  const { db, firestore, state, helpers } = ctxRef || {};
  if (!db || !firestore?.doc || !firestore?.getDoc || !state) return;
  const unique = [...new Set(uids.map((u) => String(u || "").trim()).filter(Boolean))];
  if (!state.publicProfileCache) state.publicProfileCache = {};
  if (!state.publicProfileFetchAttempted) state.publicProfileFetchAttempted = {};
  const applyUidFrame = (uid) => {
    const lvl = getLudoPrimeLevel(uid);
    if (lvl < 10) return;
    document.querySelectorAll(`[data-ludo-p10-uid="${uid.replace(/"/g, "")}"]`).forEach((el) => {
      if (!el.innerHTML.trim() && helpers?.getPrime10FrameSvg) {
        el.innerHTML = helpers.getPrime10FrameSvg();
      }
      el.classList.remove("hidden");
      el.parentElement?.classList.add("has-prime10-frame");
    });
  };
  unique.forEach(async (uid) => {
    if (state.publicProfileCache[uid]) {
      applyUidFrame(uid);
      return;
    }
    if (state.publicProfileFetchAttempted[uid]) return;
    state.publicProfileFetchAttempted[uid] = true;
    try {
      const snap = await firestore.getDoc(firestore.doc(db, "leaderboard", uid));
      if (snap.exists()) {
        state.publicProfileCache[uid] = snap.data();
        applyUidFrame(uid);
      }
    } catch {}
  });
}

function updateTopBar() {
  const { state } = ctxRef;
  const avatarEl = document.getElementById("ludoTopAvatar");
  const nameEl = document.getElementById("ludoTopName");
  const balEl = document.getElementById("ludoTopBalanceVal");

  if (!state.user || !state.profile) {
    if (avatarEl) avatarEl.textContent = "G";
    if (nameEl) nameEl.textContent = "লগইন করুন";
    if (balEl && !ludoState.balanceAnimActive) balEl.textContent = "0";
    const topP10Empty = document.getElementById("ludoTopPrime10Frame");
    if (topP10Empty) {
      topP10Empty.classList.add("hidden");
      topP10Empty.parentElement?.classList.remove("has-prime10-frame");
    }
    return;
  }

  const p = state.profile;
  const totalBal = Math.max(0, Math.round(Number(p.depositBalance || 0) + Number(p.winningBalance || 0)));
  if (avatarEl) {
    avatarEl.innerHTML = renderMiniAvatar(p);
  }
  const { helpers } = ctxRef;
  const pLvl = helpers?.resolveUserPrimeLevel ? helpers.resolveUserPrimeLevel(p) : Number(p.prime_level || 0);
  const topP10El = document.getElementById("ludoTopPrime10Frame");
  if (topP10El) {
    if (pLvl >= 10 && helpers?.getPrime10FrameSvg) {
      if (!topP10El.innerHTML.trim()) topP10El.innerHTML = helpers.getPrime10FrameSvg();
      topP10El.classList.remove("hidden");
      topP10El.parentElement?.classList.add("has-prime10-frame");
    } else {
      topP10El.classList.add("hidden");
      topP10El.parentElement?.classList.remove("has-prime10-frame");
    }
  }
  const primeBadgeEl = document.getElementById("ludoTopPrimeBadge");
  if (primeBadgeEl) {
    const isEquipped = p.primeBadgeEquipped !== false;
    if (pLvl >= 7 && isEquipped && helpers?.getPrimeCrestSvg) {
      const pMeta = helpers?.getPrimeTierMeta ? helpers.getPrimeTierMeta(pLvl) : { color: "#f59e0b", glow: "rgba(245,158,11,0.45)" };
      primeBadgeEl.className = `prime-corner-badge is-xs tier-${pLvl}`;
      primeBadgeEl.style.setProperty("--prime-color", pMeta.color);
      primeBadgeEl.style.setProperty("--prime-glow", pMeta.glow);
      primeBadgeEl.innerHTML = helpers.getPrimeCrestSvg(pLvl);
      primeBadgeEl.classList.remove("hidden");
    } else {
      primeBadgeEl.classList.add("hidden");
    }
  }
  if (nameEl) {
    nameEl.textContent = p.name || p.ign || p.username || "Player";
  }
  if (balEl && !ludoState.balanceAnimActive) {
    balEl.textContent = totalBal.toLocaleString("en-US");
  }
}

function stopLudoTimers() {
  if (ludoState.tickTimer) {
    clearInterval(ludoState.tickTimer);
    ludoState.tickTimer = null;
  }
  if (ludoState.heartbeatTimer) {
    clearInterval(ludoState.heartbeatTimer);
    ludoState.heartbeatTimer = null;
  }
  if (ludoState.reconnectTimer) {
    clearTimeout(ludoState.reconnectTimer);
    ludoState.reconnectTimer = null;
  }
}

function clearQueueListener() {
  if (typeof ludoState.queueUnsub === "function") {
    ludoState.queueUnsub();
    ludoState.queueUnsub = null;
  }
  if (typeof ludoState.queuePoolUnsub === "function") {
    ludoState.queuePoolUnsub();
    ludoState.queuePoolUnsub = null;
  }
  ludoState.latestQueueCandidates = [];
  ludoState.matchAttemptBusy = false;
  ludoState.candidateCooldownMap.clear();
  ludoState.candidateFirstSeenMap.clear();
  ludoState.lastPoolFallbackScanAtMs = 0;
  ludoState.mmStatusMsg = "";
}

function clearMatchListener() {
  if (typeof ludoState.matchUnsub === "function") {
    ludoState.matchUnsub();
    ludoState.matchUnsub = null;
  }
}

export function cleanupLudoResources() {
  stopLudoTimers();
  clearQueueListener();
  clearMatchListener();
  if (ludoState.balanceAnimRaf) {
    cancelAnimationFrame(ludoState.balanceAnimRaf);
    ludoState.balanceAnimRaf = 0;
  }
  ludoState.balanceAnimActive = false;
  document.getElementById("ludoCoinFlightLayer")?.remove();
  ludoState.matchmakingSessionId += 1;
  ludoState.screen = "lobby";
  ludoState.searchingTier = null;
  ludoState.queueExpiresAtMs = 0;
  ludoState.myQueueCreatedAtMs = 0;
  ludoState.lastCountdownTickSec = -1;
  ludoState.matchId = "";
  ludoState.matchData = null;
  ludoState.isRollingAnim = false;
  ludoState.actionBusy = false;
  ludoState.cornerMenuOpen = false;
  ludoState.leaveConfirmOpen = false;
  document.getElementById("view-ludo")?.classList.remove("is-match-playing");
  ludoState.lastTimeoutSeqAttempt = -1;
  ludoState.lastTimeoutAttemptAtMs = 0;
  ludoState.lastTurnMsg = "";
  ludoState.boardHtmlCacheMatchId = "";
  ludoState.resultHtmlCacheMatchId = "";
  ludoState.needsLobbyScrollToBottom = true;
}

function getActiveLudoCacheKey(uid) {
  return uid ? `bd_active_ludo_${uid}` : "";
}

function saveActiveLudoMatchCache(uid, matchId) {
  try {
    const key = getActiveLudoCacheKey(uid);
    if (key && matchId) localStorage.setItem(key, matchId);
  } catch {
    // Ignore storage unavailability
  }
}

function clearActiveLudoMatchCache(uid) {
  try {
    const key = getActiveLudoCacheKey(uid);
    if (key) localStorage.removeItem(key);
  } catch {
    // Ignore storage unavailability
  }
}

async function deleteOwnQueueEntry() {
  const { db, fs, state } = ctxRef;
  if (!state.user) return;
  try {
    await fs.deleteDoc(fs.doc(db, "ludo_queue", state.user.uid));
  } catch {
    // Ignore already deleted queue entries
  }
}

function startLobbyView() {
  stopLudoTimers();
  clearQueueListener();
  clearMatchListener();
  if (ludoState.balanceAnimRaf) {
    cancelAnimationFrame(ludoState.balanceAnimRaf);
    ludoState.balanceAnimRaf = 0;
  }
  ludoState.balanceAnimActive = false;
  document.getElementById("ludoCoinFlightLayer")?.remove();
  ludoState.screen = "lobby";
  ludoState.searchingTier = null;
  ludoState.lastCountdownTickSec = -1;
  ludoState.matchId = "";
  ludoState.matchData = null;
  ludoState.cornerMenuOpen = false;
  ludoState.leaveConfirmOpen = false;
  ludoState.actionBusy = false;
  ludoState.resultHtmlCacheMatchId = "";
  ludoState.mmErrorReport = null;
  ludoState.needsLobbyScrollToBottom = true;
  renderLudoView();
}

async function cancelMatchmaking(reasonToast = "") {
  ludoState.matchmakingSessionId += 1;
  stopLudoTimers();
  clearQueueListener();
  await deleteOwnQueueEntry();
  ludoState.searchingTier = null;
  ludoState.queueExpiresAtMs = 0;
  ludoState.myQueueCreatedAtMs = 0;
  ludoState.lastCountdownTickSec = -1;
  ludoState.screen = "lobby";
  ludoState.actionBusy = false;
  ludoState.mmErrorReport = null;
  ludoState.needsLobbyScrollToBottom = true;
  if (reasonToast) ctxRef.helpers.showToast(reasonToast, "info");
  renderLudoView();
}

function setMatchmakingStatusMsg(text) {
  ludoState.mmStatusMsg = String(text || "");
  const el = document.getElementById("ludoMmStatusMsg");
  if (el && ludoState.matchData?.status !== "staking") {
    el.textContent = ludoState.mmStatusMsg || "একই টিয়ারে প্রতিপক্ষ খোঁজা হচ্ছে...";
  }
}

function filterWaitingTierCandidates(docs, tier, myUid, nowMs = Date.now()) {
  const { db, fs } = ctxRef;
  const active = [];
  let otherTierCount = 0;
  for (const d of docs) {
    const entry = d && typeof d.data === "function" ? { id: d.id, ...d.data() } : d;
    if (!entry || !entry.uid || entry.uid === myUid) continue;
    const expMs = Number(entry.expiresAtMs || 0);
    // Only prune clearly stale docs (3+ min past expiry) so phone clock skew never deletes a live player
    if (expMs > 0 && nowMs > expMs + 180000) {
      fs.deleteDoc(fs.doc(db, "ludo_queue", entry.uid)).catch(() => {});
      continue;
    }
    if (entry.status !== "waiting") continue;
    if (entry.tierId === tier.id && Number(entry.betAmount) === Number(tier.betAmount)) {
      active.push(entry);
    } else if (expMs === 0 || expMs > nowMs - 30000) {
      otherTierCount += 1;
    }
  }
  active.sort((a, b) => {
    const diff = Number(b.updatedAtMs || b.createdAtMs || 0) - Number(a.updatedAtMs || a.createdAtMs || 0);
    if (diff !== 0) return diff;
    return String(a.uid).localeCompare(String(b.uid));
  });
  return { active, otherTierCount };
}

function finalizeMatchedSession(matchId, sessionId, deleteQueue = false) {
  if (!matchId || sessionId !== ludoState.matchmakingSessionId) return;
  ludoState.matchmakingSessionId += 1;
  ludoState.actionBusy = false;
  ludoState.mmErrorReport = null;
  clearQueueListener();
  stopLudoTimers();
  playLudoSfx("match_found");
  if (deleteQueue) {
    deleteOwnQueueEntry();
  }
  attachMatchListener(matchId, true);
}

async function processWaitingCandidates(tier, sessionId, { fromQueue = true, forceImmediate = false } = {}) {
  const { state, helpers } = ctxRef;
  if (
    !state.user ||
    sessionId !== ludoState.matchmakingSessionId ||
    ludoState.screen !== "matching" ||
    ludoState.matchData?.status === "staking" ||
    ludoState.matchAttemptBusy
  ) {
    return "";
  }

  const nowMs = Date.now();
  const { active: candidates, otherTierCount } = filterWaitingTierCandidates(
    ludoState.latestQueueCandidates,
    tier,
    state.user.uid,
    nowMs
  );
  if (!candidates.length) {
    if (otherTierCount > 0) {
      setMatchmakingStatusMsg(`একই টিয়ারে প্রতিপক্ষ খোঁজা হচ্ছে... (অন্য টিয়ারে ${otherTierCount} জন অপেক্ষায়)`);
    } else {
      setMatchmakingStatusMsg("একই টিয়ারে প্রতিপক্ষ খোঁজা হচ্ছে...");
    }
    return "";
  }

  setMatchmakingStatusMsg(`প্রতিপক্ষ পাওয়া গেছে (${candidates.length} জন)! সংযুক্ত হচ্ছে...`);
  ludoState.matchAttemptBusy = true;
  try {
    let lastErrLabel = "";
    for (const cand of candidates) {
      if (sessionId !== ludoState.matchmakingSessionId || ludoState.screen !== "matching") return "";
      const cooldownUntil = Number(ludoState.candidateCooldownMap.get(cand.uid) || 0);
      if (cooldownUntil > nowMs) continue;

      // Deterministic symmetry breaking when both players join within the same second:
      // newer waiter (or lexicographically larger uid on exact tie) initiates immediately;
      // older waiter waits 1.2s local elapsed time as fallback in case the newer client lags.
      if (fromQueue && !forceImmediate) {
        if (!ludoState.candidateFirstSeenMap.has(cand.uid)) {
          ludoState.candidateFirstSeenMap.set(cand.uid, nowMs);
        }
        const firstSeenAt = Number(ludoState.candidateFirstSeenMap.get(cand.uid) || nowMs);
        const myCreated = Number(ludoState.myQueueCreatedAtMs || nowMs);
        const candCreated = Number(cand.createdAtMs || 0);
        const iShouldInitiate =
          myCreated > candCreated || (myCreated === candCreated && state.user.uid > cand.uid);
        if (!iShouldInitiate && nowMs - firstSeenAt < 1200) {
          continue;
        }
      }

      try {
        const res = await attemptMatchWithCandidate(cand, tier, { deleteOwnQueue: fromQueue });
        if (res?.alreadyMatchedId) {
          finalizeMatchedSession(res.alreadyMatchedId, sessionId, true);
          return res.alreadyMatchedId;
        }
        if (res?.matchId) {
          finalizeMatchedSession(res.matchId, sessionId, false);
          return res.matchId;
        }
      } catch (err) {
        const code = err?.code || "";
        const msg = String(err?.message || "");
        lastErrLabel = code || msg || "error";
        if (code === "permission-denied") {
          ludoState.candidateCooldownMap.set(cand.uid, Date.now() + 4500);
          const report = err?.ludoErrorReport || {
            title: "ম্যাচ তৈরির অনুমতি পাওয়া যায়নি (Rules Block)",
            stage: "ম্যাচ তৈরি (ludo_matches / ludo_queue)",
            cause: "ফায়ারস্টোর সিকিউরিটি রুলস লেনদেনটি আটকে দিয়েছে।",
            action: "নিচের টেকনিক্যাল রিপোর্টটি কপি করে পাঠান।",
            tech: `${LUDO_BUILD_VERSION} | stage:match_create | code:${code} | ${err?.ludoDiagRef || "no-diag"}`
          };
          setUrgentMmError(report);
          console.warn("Ludo matchmaking permission-denied:", cand.uid, msg, report.tech);
          if (Date.now() - ludoState.mmLastErrToastAtMs > 8000) {
            ludoState.mmLastErrToastAtMs = Date.now();
            helpers.showToast(`🚨 ${report.title}: ${report.cause}`, "error");
          }
        } else if (msg === "NO_BALANCE") {
          helpers.showToast(`এই ম্যাচ খেলতে কমপক্ষে ৳${tier.betAmount} ব্যালেন্স প্রয়োজন।`, "error");
          cancelMatchmaking();
          return "";
        } else {
          // Transient contention or candidate just got matched — short cooldown then retry if still waiting
          ludoState.candidateCooldownMap.set(cand.uid, Date.now() + 1500);
          console.warn("Ludo matchmaking candidate retry:", cand.uid, lastErrLabel);
        }
      }
    }

    if (lastErrLabel) {
      setMatchmakingStatusMsg(`প্রতিপক্ষ পাওয়া গেছে, কিন্তু সংযোগে বাধা পড়েছে (${lastErrLabel}) — আবার চেষ্টা হচ্ছে...`);
    }
    return "";
  } finally {
    ludoState.matchAttemptBusy = false;
  }
}

async function startTierMatchmaking(tier) {
  const { db, fs, state, helpers } = ctxRef;
  if (!state.user || !state.profile) {
    helpers.openAuthModal("login");
    return;
  }
  if (!helpers.isUserPhoneVerified(state.profile)) {
    helpers.openPhoneVerifyModal(() => startTierMatchmaking(tier));
    return;
  }
  if (state.profile.banned) {
    helpers.showToast("আপনার অ্যাকাউন্টটি ব্যান করা আছে।", "error");
    return;
  }
  if (state.appConfig?.ludoEnabled === false) {
    helpers.showToast("লুডু গেম সাময়িকভাবে বন্ধ আছে।", "info");
    return;
  }
  if (ludoState.actionBusy && ludoState.screen === "matching") {
    return;
  }

  const totalBal = Number(state.profile.depositBalance || 0) + Number(state.profile.winningBalance || 0);
  if (totalBal < tier.betAmount) {
    helpers.showToast(`এই ম্যাচ খেলতে কমপক্ষে ৳${tier.betAmount} ব্যালেন্স প্রয়োজন।`, "error");
    return;
  }

  // Clear any leftover queue listeners before starting a new search
  clearQueueListener();
  stopLudoTimers();
  const sessionId = ++ludoState.matchmakingSessionId;

  // First ensure player isn't already in an active match
  const existingActive = await findMyUnfinishedLudoMatch();
  if (sessionId !== ludoState.matchmakingSessionId) return;
  if (existingActive) {
    resumeMatchWithReconnectOverlay(existingActive.id, existingActive);
    return;
  }

  const startMs = Date.now();
  ludoState.searchingTier = tier;
  ludoState.myQueueCreatedAtMs = startMs;
  ludoState.queueExpiresAtMs = startMs + MATCHMAKING_DURATION_MS;
  ludoState.screen = "matching";
  ludoState.actionBusy = true;
  ludoState.latestQueueCandidates = [];
  ludoState.candidateCooldownMap.clear();
  ludoState.lastPoolFallbackScanAtMs = startMs;
  ludoState.mmErrorReport = null;
  renderLudoView();

  try {
    // 1. Register own queue entry immediately so any opponent clicking in the same second can see us right away
    const myAvatarPhoto = getSafePhoto(state.profile.photoURL);
    await fs.setDoc(fs.doc(db, "ludo_queue", state.user.uid), {
      uid: state.user.uid,
      tierId: tier.id,
      tierName: String(tier.name || "Tier").slice(0, 40),
      betAmount: Number(tier.betAmount),
      winAmount: Number(tier.winAmount),
      name: String(state.profile.name || state.profile.ign || "Player").slice(0, 80),
      photoURL: myAvatarPhoto.slice(0, 150000),
      avatarId: String(state.profile.avatarId || "initial").slice(0, 24),
      status: "waiting",
      matchId: "",
      matchedWithUid: "",
      createdAtMs: startMs,
      expiresAtMs: ludoState.queueExpiresAtMs,
      updatedAtMs: startMs
    });

    if (sessionId !== ludoState.matchmakingSessionId) {
      await deleteOwnQueueEntry();
      return;
    }

    ludoState.actionBusy = false;
    playLudoSfx("matchmaking");

    // 2. Listen to OWN queue doc (in case opponent matches us first)
    attachOwnQueueListener(sessionId);

    // 3. Listen to LIVE waiting queue pool (catches simultaneous joins within milliseconds!)
    attachQueuePoolListener(tier, sessionId);

    // 4. Also perform one immediate server-fresh scan so existing waiters pair instantly
    const qSnap = await fs.getDocs(
      fs.query(
        fs.collection(db, "ludo_queue"),
        fs.where("status", "==", "waiting"),
        fs.limit(100)
      )
    );
    if (sessionId !== ludoState.matchmakingSessionId) return;
    ludoState.latestQueueCandidates = qSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const matchedId = await processWaitingCandidates(tier, sessionId, { fromQueue: true, forceImmediate: true });
    if (matchedId || sessionId !== ludoState.matchmakingSessionId) return;

    startMatchmakingTicker(tier, sessionId);
  } catch (err) {
    if (sessionId !== ludoState.matchmakingSessionId) return;
    ludoState.actionBusy = false;
    clearQueueListener();
    await deleteOwnQueueEntry();
    ludoState.screen = "lobby";
    helpers.showToast("ম্যাচমেকিং শুরু করা যায়নি: " + (err?.message || "ত্রুটি"), "error");
    renderLudoView();
  }
}

function setUrgentMmError(report) {
  ludoState.mmErrorReport = report || null;
  const host = document.getElementById("ludoMmUrgentErrHost");
  if (host) {
    host.innerHTML = renderUrgentMmErrorHtml();
  }
}

function renderUrgentMmErrorHtml() {
  const r = ludoState.mmErrorReport;
  if (!r) return "";
  const esc = getEsc();
  return `
    <div class="ludo-mm-urgent-err" role="alert">
      <div class="ludo-mm-urgent-head">🚨 ${esc(r.title || "ম্যাচ সংযোগে জরুরি সমস্যা")}</div>
      <div class="ludo-mm-urgent-line"><strong>কোথায় আটকাচ্ছে:</strong> ${esc(r.stage || "অজানা ধাপ")}</div>
      <div class="ludo-mm-urgent-line"><strong>আসল কারণ:</strong> ${esc(r.cause || "সার্ভার অনুমতি দেয়নি")}</div>
      <div class="ludo-mm-urgent-line"><strong>করণীয়:</strong> ${esc(r.action || "পেজ রিফ্রেশ করে আবার চেষ্টা করুন।")}</div>
      <div class="ludo-mm-urgent-tech">${esc(r.tech || "")}</div>
      <button type="button" id="ludoCopyDiagBtn" class="ludo-mm-copy-btn">রিপোর্ট কপি করুন</button>
    </div>
  `;
}

async function diagnoseLudoFailure({ stage, err, cand = null, tier = null, userData = null, matchId = "", includeDeleteOwn = false }) {
  const { db, fs, state } = ctxRef;
  const code = String(err?.code || "unknown");
  const rawMsg = String(err?.message || "");
  const isDenied = code === "permission-denied" || rawMsg.toLowerCase().includes("permission");
  const myUid = state.user?.uid || "";
  const bet = Number(tier?.betAmount || 0);
  const winAmt = Number(tier?.winAmount || 0);
  const commPct = getLudoCommissionPercent(state.appConfig);
  const checks = [];
  const findings = [];
  let hostName = "";
  try { hostName = location.host || ""; } catch {}

  // 1. Check user doc & basic update permission
  let uCheck = "unknown";
  let liveUser = userData;
  if (myUid) {
    try {
      const uSnap = await fs.getDoc(fs.doc(db, "users", myUid));
      if (!uSnap.exists()) {
        uCheck = "MISSING";
        findings.push("আপনার ইউজার প্রোফাইল সার্ভারে পাওয়া যায়নি।");
      } else {
        liveUser = uSnap.data();
        if (liveUser.banned === true) {
          uCheck = "BANNED";
          findings.push("আপনার অ্যাকাউন্টটি ব্যান করা আছে।");
        } else if (bet > 0 && (Number(liveUser.depositBalance || 0) + Number(liveUser.winningBalance || 0)) < bet) {
          uCheck = "LOW_BAL";
          findings.push(`ব্যালেন্স কম (আছে ৳${Number(liveUser.depositBalance || 0) + Number(liveUser.winningBalance || 0)}, দরকার ৳${bet})।`);
        } else {
          uCheck = `ok(dep:${liveUser.depositBalance ?? 0},win:${liveUser.winningBalance ?? 0})`;
        }
      }
    } catch (eU) {
      uCheck = `ERR:${eU?.code || "fail"}`;
      findings.push("ইউজার প্রোফাইল পড়া যায়নি (ইন্টারনেট বা রুলস সমস্যা)।");
    }

    try {
      await fs.updateDoc(fs.doc(db, "users", myUid), { updatedAt: fs.serverTimestamp() });
      checks.push("uWrite:ok");
    } catch (eUW) {
      checks.push(`uWrite:${eUW?.code || "fail"}`);
      if (String(eUW?.code || "").includes("permission")) {
        findings.push("আপনার users প্রোফাইল আপডেট করতে রুলস অনুমতি দিচ্ছে না।");
      }
    }
  }

  // 2. Check tier settings in app_config/public
  let tmCheck = "skip";
  if (tier?.id) {
    try {
      const cfgSnap = await fs.getDoc(fs.doc(db, "app_config", "public"));
      if (!cfgSnap.exists()) {
        tmCheck = "nocfg";
      } else {
        const entry = cfgSnap.data()?.ludoTierMap?.[tier.id];
        if (!entry) {
          tmCheck = "missing";
          findings.push(`সার্ভারে '${tier.id}' টিয়ারের কনফিগ পাওয়া যায়নি।`);
        } else if (entry.active !== true) {
          tmCheck = "inactive";
          findings.push(`'${tier.name || tier.id}' টিয়ারটি অ্যাডমিন প্যানেলে বন্ধ করা আছে।`);
        } else if (Number(entry.betAmount) !== bet || Number(entry.winAmount) !== winAmt) {
          tmCheck = `mismatch(${entry.betAmount}/${entry.winAmount}!=${bet}/${winAmt})`;
          findings.push(`সার্ভারের টিয়ার অ্যামাউন্ট (৳${entry.betAmount}/৳${entry.winAmount}) আর আপনার স্ক্রিনের (৳${bet}/৳${winAmt}) মিলছে না — Admin → Ludo Settings থেকে Save দিন অথবা পেজ রিফ্রেশ করুন।`);
        } else {
          tmCheck = "ok";
        }
      }
    } catch (eC) {
      tmCheck = `ERR:${eC?.code || "fail"}`;
    }
  }

  // 3. Check opponent & own queue doc
  let qCheck = "skip";
  if (cand?.uid) {
    try {
      const qSnap = await fs.getDoc(fs.doc(db, "ludo_queue", cand.uid));
      if (!qSnap.exists()) {
        qCheck = "gone";
        findings.push("প্রতিপক্ষ কিউ থেকে বেরিয়ে গেছেন বা অন্য ম্যাচে ঢুকে গেছেন।");
      } else {
        const qd = qSnap.data();
        if (qd.status !== "waiting") {
          qCheck = `status:${qd.status}`;
          findings.push(`প্রতিপক্ষ আর waiting অবস্থায় নেই (বর্তমান অবস্থা: ${qd.status})।`);
        } else if (tier && (qd.tierId !== tier.id || Number(qd.betAmount) !== bet)) {
          qCheck = `tier:${qd.tierId}/${qd.betAmount}`;
          findings.push(`প্রতিপক্ষ ভিন্ন টিয়ারে/বেটে (${qd.tierId} ৳${qd.betAmount}) আছেন।`);
        } else {
          qCheck = `ok(${qd.tierId}/${qd.betAmount}/${qd.winAmount})`;
        }
      }
    } catch (eQ) {
      qCheck = `ERR:${eQ?.code || "fail"}`;
    }
  }

  let mQCheck = "skip";
  if (myUid && stage === "match_create") {
    try {
      const mySnap = await fs.getDoc(fs.doc(db, "ludo_queue", myUid));
      mQCheck = mySnap.exists() ? `${mySnap.data()?.status || "?"}` : "gone";
      if (!mySnap.exists()) {
        findings.push("আপনার নিজের কিউ এন্ট্রি মুছে গেছে — আবার স্টার্ট করুন।");
      }
    } catch (eM) {
      mQCheck = `ERR:${eM?.code || "fail"}`;
    }
  }

  // 4. Check match doc & exact rule-mirror checks when failing during P1 bet confirm
  let mCheck = "skip";
  let ruleMirror = "";
  if (matchId && stage === "p1_stake") {
    try {
      const mSnap = await fs.getDoc(fs.doc(db, "ludo_matches", matchId));
      if (!mSnap.exists()) {
        mCheck = "gone";
        findings.push("ম্যাচ ডকুমেন্টটি পাওয়া যায়নি।");
      } else {
        const md = mSnap.data();
        mCheck = `${md.status}(p1:${md.p1Paid ? 1 : 0},p2:${md.p2Paid ? 1 : 0},bet:${md.betAmount})`;
        if (md.status !== "staking") {
          findings.push(`ম্যাচটি আর staking অবস্থায় নেই (${md.status})।`);
        } else if (md.p1Paid === true) {
          findings.push("আপনার বেট আগেই কনফার্ম হয়ে গেছে।");
        }
        const fails = [];
        if (md.p1Uid !== myUid) fails.push("m.p1!=me");
        if (md.p1Uid === md.p2Uid) fails.push("m.sameUid");
        if (md.id !== matchId) fails.push("m.id!=key");
        if (typeof md.betAmount !== "number" || md.betAmount < 5 || md.betAmount > 50000) fails.push("m.betRange");
        if (typeof md.winAmount !== "number" || md.winAmount < 0 || md.winAmount > md.betAmount * 2 || md.winAmount > 100000) fails.push("m.winRange");
        if (typeof md.commissionPercent !== "number" || md.commissionPercent < 0 || md.commissionPercent > 50) fails.push("m.comm");
        if (md.p2Paid !== true) fails.push("m.p2Paid!=1");
        if (md.payoutClaimed !== false) fails.push("m.pc!=0");
        if (md.turnUid !== md.p1Uid && md.turnUid !== md.p2Uid) fails.push("m.turnUid");
        if (md.turnPhase !== "roll" && md.turnPhase !== "move") fails.push("m.turnPhase");
        if (typeof md.p1Photo === "string" && md.p1Photo.length > 150000) fails.push("m.p1PhLen");
        if (typeof md.p2Photo === "string" && md.p2Photo.length > 150000) fails.push("m.p2PhLen");
        if (typeof md.p1Name !== "string" || md.p1Name.length < 1 || md.p1Name.length > 80) fails.push("m.p1Name");
        if (typeof md.p2Name !== "string" || md.p2Name.length < 1 || md.p2Name.length > 80) fails.push("m.p2Name");
        if (typeof md.tierName !== "string" || md.tierName.length < 1 || md.tierName.length > 40) fails.push("m.tierName");
        if (liveUser) {
          if (liveUser.banned !== false) fails.push(`u.ban=${String(liveUser.banned)}`);
          if (typeof liveUser.numericId !== "number" || liveUser.numericId < 100000) fails.push(`u.nid=${String(liveUser.numericId)}`);
          if (typeof liveUser.matchesPlayed !== "number" || liveUser.matchesPlayed < 0) fails.push(`u.mp=${String(liveUser.matchesPlayed)}`);
          if ("lifetime_spent" in liveUser && (typeof liveUser.lifetime_spent !== "number" || liveUser.lifetime_spent < 0)) fails.push(`u.ls=${typeof liveUser.lifetime_spent}`);
          if ("prime_level" in liveUser && (typeof liveUser.prime_level !== "number" || liveUser.prime_level < 0 || liveUser.prime_level > 10)) fails.push(`u.pl=${String(liveUser.prime_level)}`);
          if ("lastLudoBetAmount" in liveUser && (typeof liveUser.lastLudoBetAmount !== "number" || liveUser.lastLudoBetAmount < 0 || liveUser.lastLudoBetAmount > 50000)) fails.push(`u.lbA=${String(liveUser.lastLudoBetAmount)}`);
          if ("lastLudoBetMatchId" in liveUser && liveUser.lastLudoBetMatchId === matchId) fails.push("u.sameLastBet");
          const primeP = ctxRef.helpers?.buildPrimeSpendPatch ? ctxRef.helpers.buildPrimeSpendPatch(liveUser, Number(md.betAmount || 0)).patch : {};
          const exSpent = (typeof liveUser.lifetime_spent === "number" && liveUser.lifetime_spent >= 0) ? liveUser.lifetime_spent : 0;
          const exLvl = (typeof liveUser.prime_level === "number" && liveUser.prime_level >= 0 && liveUser.prime_level <= 10) ? liveUser.prime_level : 0;
          if (typeof primeP.lifetime_spent === "number" && (primeP.lifetime_spent - exSpent) > Number(md.betAmount || 0) + 0.01) fails.push("p.spentDelta");
          ruleMirror = `ls:${liveUser.lifetime_spent ?? "u"}/${primeP.lifetime_spent ?? "-"} pl:${exLvl}->${primeP.prime_level ?? "-"} mp:${liveUser.matchesPlayed ?? "u"} lbA:${liveUser.lastLudoBetAmount ?? "u"}`;
        }
        if (fails.length) {
          ruleMirror = `FAIL[${fails.join(",")}] ${ruleMirror}`.trim();
          findings.push(`ডাটা ভ্যালিডেশনে ত্রুটি ধরা পড়েছে: ${fails.join(", ")}`);
        }
      }
    } catch (eMatch) {
      mCheck = `ERR:${eMatch?.code || "fail"}`;
    }
  }

  const stageLabelMap = {
    match_create: "ম্যাচ তৈরি (users + ludo_matches + ludo_queue)",
    p1_stake: "P1 বেট কনফার্ম (users + ludo_matches active)",
    queue_start: "কিউ-তে জয়েন (ludo_queue create)",
    queue_pool: "প্রতিপক্ষ খোঁজা (ludo_queue listener)"
  };
  const stageLabel = stageLabelMap[stage] || stage;

  let title = "ম্যাচ সংযোগে বাধা পড়েছে";
  let cause = findings[0] || "";
  let action = "নিচের 'রিপোর্ট কপি করুন' বাটনে চাপ দিয়ে রিপোর্টটি পাঠিয়ে দিন।";

  if (!cause) {
    if (isDenied) {
      title = "ফায়ারস্টোর রুলস অনুমতি দেয়নি (permission-denied)";
      if (stage === "match_create") {
        cause = "ইউজার প্রোফাইল, টিয়ার সেটিংস ও প্রতিপক্ষের কিউ ঠিক আছে—কিন্তু সার্ভারের 'ludo_matches' তৈরি বা 'lastLudoBetMatchId' রুলস চেক আটকে গেছে।";
        action = "নিশ্চিত করুন দুটি ফোনই একই নতুন ভার্সনে (v121) আছে; তারপর রিপোর্টটি কপি করে পাঠান।";
      } else if (stage === "p1_stake") {
        cause = "ম্যাচ তৈরি হয়েছে, কিন্তু আপনার P1 বেট কনফার্ম ট্রানজ্যাকশনটি সার্ভারে আটকে গেছে।";
        action = "নিচের রিপোর্টটি কপি করে পাঠিয়ে দিন — এতে আসল কারণ স্পষ্ট দেখা যাবে।";
      } else if (stage === "queue_pool") {
        cause = "অপেক্ষমাণ প্লেয়ারদের তালিকা পড়ার অনুমতি (ludo_queue list) পাওয়া যায়নি।";
      } else {
        cause = "সার্ভারের সিকিউরিটি রুলস এই অপারেশনটি বাতিল করেছে।";
      }
    } else if (code === "unavailable" || code === "deadline-exceeded" || rawMsg.toLowerCase().includes("offline")) {
      title = "ইন্টারনেট বা সার্ভার সংযোগ সমস্যা";
      cause = "ফায়ারবেস সার্ভারের সাথে যোগাযোগ বিচ্ছিন্ন হয়েছে বা টাইমআউট হয়েছে।";
      action = "ইন্টারনেট/ওয়াই-ফাই চেক করে পেজ রিফ্রেশ দিন।";
    } else if (code === "failed-precondition" || code === "aborted") {
      title = "একই সময়ে দুইজনের ক্লিক সংঘর্ষ (Retry needed)";
      cause = "দুইজন প্লেয়ার ঠিক একই মিলিসেকেন্ডে একই ম্যাচ আপডেট করার চেষ্টা করায় সার্ভার একটি বাতিল করেছে।";
      action = "কয়েক সেকেন্ড অপেক্ষা করুন, স্বয়ংক্রিয়ভাবে আবার চেষ্টা হবে।";
    } else {
      cause = rawMsg || `এরর কোড: ${code}`;
    }
  } else if (isDenied) {
    title = "ম্যাচ সংযোগে রুলস ব্লক (permission-denied)";
  }

  const tech = [
    LUDO_BUILD_VERSION,
    `host:${hostName || "?"}`,
    `stage:${stage}`,
    `code:${code}`,
    `u:${uCheck}`,
    ...checks,
    `tm:${tmCheck}`,
    `q:${qCheck}`,
    `mq:${mQCheck}`,
    `m:${mCheck}`,
    ruleMirror || null,
    `adm:${state.isAdmin ? 1 : 0}`,
    `dq:${includeDeleteOwn ? 1 : 0}`,
    `bet:${bet}/win:${winAmt}/c:${commPct}`,
    `lastBet:${liveUser?.lastLudoBetMatchId ? "set" : "none"}`
  ].filter(Boolean).join(" | ");

  return { title, stage: stageLabel, cause, action, tech };
}

async function attemptMatchWithCandidate(cand, tier, { deleteOwnQueue = false } = {}) {
  const { db, fs, state } = ctxRef;
  const matchId = `lm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const commPct = getLudoCommissionPercent(state.appConfig);
  const myPhoto = getSafePhoto(state.profile.photoURL).slice(0, 150000);
  const myName = String(state.profile.name || state.profile.ign || "Player").slice(0, 80);
  const safeTierName = String(tier.name || "Tier").slice(0, 40);
  const txId = `tx_ludo_bet_${matchId}_${state.user.uid.slice(0, 6)}`;

  let lastUserData = null;
  let savedTxPayload = null;

  const execMatchTx = async (includeTxDoc) => {
    let alreadyMatchedId = "";
    savedTxPayload = null;
    await fs.runTransaction(db, async (tx) => {
      alreadyMatchedId = "";
      const nowMs = Date.now();
      const qRef = fs.doc(db, "ludo_queue", cand.uid);
      const uRef = fs.doc(db, "users", state.user.uid);
      const mRef = fs.doc(db, "ludo_matches", matchId);
      const myQRef = deleteOwnQueue ? fs.doc(db, "ludo_queue", state.user.uid) : null;

      const reads = [tx.get(qRef), tx.get(uRef)];
      if (myQRef) reads.push(tx.get(myQRef));
      const snaps = await Promise.all(reads);
      const qSnap = snaps[0];
      const uSnap = snaps[1];
      const myQSnap = myQRef ? snaps[2] : null;

      // Atomically guard our own queue doc so simultaneous mutual attempts can NEVER double-match
      if (myQRef) {
        if (!myQSnap || !myQSnap.exists()) {
          throw new Error("Own queue cancelled");
        }
        const myQData = myQSnap.data();
        if (myQData.status === "matched" && myQData.matchId) {
          alreadyMatchedId = myQData.matchId;
          return;
        }
        if (myQData.status !== "waiting") {
          throw new Error("Own queue unavailable");
        }
      }

      if (!qSnap.exists()) throw new Error("Queue expired");
      const qData = qSnap.data();
      if (
        qData.status !== "waiting" ||
        qData.tierId !== tier.id ||
        Number(qData.betAmount) !== Number(tier.betAmount) ||
        (Number(qData.expiresAtMs || 0) > 0 && Number(qData.expiresAtMs || 0) <= nowMs - 120000)
      ) {
        throw new Error("Candidate unavailable");
      }
      if (!uSnap.exists()) throw new Error("Profile not found");
      const uData = uSnap.data();
      lastUserData = uData;
      let depBal = Number(uData.depositBalance || 0);
      let winBal = Number(uData.winningBalance || 0);
      if (depBal + winBal < tier.betAmount) {
        throw new Error("NO_BALANCE");
      }

      if (depBal >= tier.betAmount) {
        depBal -= tier.betAmount;
      } else {
        const rem = tier.betAmount - depBal;
        depBal = 0;
        winBal -= rem;
      }
      depBal = Math.max(0, Math.round(depBal * 100) / 100);
      winBal = Math.max(0, Math.round(winBal * 100) / 100);

      const primePatch = ctxRef.helpers?.buildPrimeSpendPatch ? ctxRef.helpers.buildPrimeSpendPatch(uData, tier.betAmount).patch : {};
      tx.update(uRef, {
        depositBalance: depBal,
        winningBalance: winBal,
        matchesPlayed: Number(uData.matchesPlayed || 0) + 1,
        lastLudoBetMatchId: matchId,
        lastLudoBetAmount: Number(tier.betAmount),
        ...primePatch,
        updatedAt: fs.serverTimestamp()
      });

      const txPayload = {
        id: txId,
        uid: state.user.uid,
        type: "ludo_bet",
        ludoMatchId: matchId,
        amount: -Number(tier.betAmount),
        title: `Ludo ${safeTierName} এন্ট্রি বেট`.slice(0, 150),
        description: `${cand.name || "Opponent"}-এর সাথে ১v১ লুডু`,
        createdAtMs: nowMs,
        createdAt: fs.serverTimestamp()
      };
      savedTxPayload = txPayload;
      if (includeTxDoc) {
        tx.set(fs.doc(db, "transactions", txId), txPayload);
      }

      tx.set(mRef, {
        id: matchId,
        tierId: tier.id,
        tierName: safeTierName,
        betAmount: Number(tier.betAmount),
        winAmount: Number(tier.winAmount),
        commissionPercent: commPct,
        p1Uid: cand.uid,
        p1Name: String(cand.name || "Player 1").slice(0, 80),
        p1Photo: getSafePhoto(cand.photoURL).slice(0, 150000),
        p1AvatarId: String(cand.avatarId || "initial").slice(0, 24),
        p2Uid: state.user.uid,
        p2Name: myName,
        p2Photo: myPhoto,
        p2AvatarId: String(state.profile.avatarId || "initial").slice(0, 24),
        p1Paid: false,
        p2Paid: true,
        stakingDeadlineMs: nowMs + STAKING_DEADLINE_MS,
        status: "staking",
        turnUid: cand.uid,
        turnPhase: "roll",
        diceValue: 0,
        consecutiveSixes: 0,
        turnSequence: 0,
        turnStartedAtMs: nowMs,
        turnDeadlineMs: nowMs + TURN_DURATION_MS,
        p1LastSeenMs: nowMs,
        p2LastSeenMs: nowMs,
        tokens: {
          p1: [-1, -1, -1, -1],
          p2: [-1, -1, -1, -1]
        },
        winnerUid: "",
        forfeitBy: "",
        finishReason: "",
        payoutClaimed: false,
        createdAtMs: nowMs,
        updatedAtMs: nowMs
      });

      tx.update(qRef, {
        status: "matched",
        matchId,
        matchedWithUid: state.user.uid,
        updatedAtMs: nowMs
      });

      if (myQRef) {
        tx.delete(myQRef);
      }
    });
    return alreadyMatchedId;
  };

  try {
    const alreadyMatchedId = await execMatchTx(true);
    return alreadyMatchedId ? { alreadyMatchedId } : { matchId };
  } catch (err) {
    if (err?.code !== "permission-denied") {
      throw err;
    }
    // Retry escrow-atomic 4-doc transaction (excluding audit tx row) to stay under Enterprise rule-evaluation overhead
    try {
      const alreadyMatchedId = await execMatchTx(false);
      if (!alreadyMatchedId && savedTxPayload) {
        fs.setDoc(fs.doc(db, "transactions", txId), savedTxPayload).catch((eTx) => {
          console.warn("Ludo post-match tx log warning:", eTx?.code || eTx?.message);
        });
      }
      return alreadyMatchedId ? { alreadyMatchedId } : { matchId };
    } catch (err2) {
      if (err2?.code === "permission-denied") {
        try {
          const report = await diagnoseLudoFailure({
            stage: "match_create",
            err: err2,
            cand,
            tier,
            userData: lastUserData,
            includeDeleteOwn: deleteOwnQueue
          });
          err2.ludoErrorReport = report;
          err2.ludoDiagRef = report.tech;
        } catch {
          err2.ludoDiagRef = `${LUDO_BUILD_VERSION}|diag-err`;
        }
      }
      throw err2;
    }
  }
}

function attachOwnQueueListener(sessionId = ludoState.matchmakingSessionId) {
  const { db, fs, state, helpers } = ctxRef;
  if (typeof ludoState.queueUnsub === "function") {
    ludoState.queueUnsub();
    ludoState.queueUnsub = null;
  }
  if (!state.user) return;

  ludoState.queueUnsub = fs.onSnapshot(
    fs.doc(db, "ludo_queue", state.user.uid),
    (snap) => {
      if (sessionId !== ludoState.matchmakingSessionId) return;
      if (!snap.exists()) return;
      const data = snap.data();
      if (data.status === "matched" && data.matchId) {
        finalizeMatchedSession(data.matchId, sessionId, true);
      }
    },
    (err) => helpers.handleFirestoreError(err, "get", `ludo_queue/${state.user?.uid || ""}`)
  );
}

function attachQueuePoolListener(tier, sessionId = ludoState.matchmakingSessionId) {
  const { db, fs, state } = ctxRef;
  if (typeof ludoState.queuePoolUnsub === "function") {
    ludoState.queuePoolUnsub();
    ludoState.queuePoolUnsub = null;
  }
  if (!state.user) return;

  ludoState.queuePoolUnsub = fs.onSnapshot(
    fs.query(
      fs.collection(db, "ludo_queue"),
      fs.where("status", "==", "waiting"),
      fs.limit(100)
    ),
    (snap) => {
      if (sessionId !== ludoState.matchmakingSessionId) return;
      ludoState.latestQueueCandidates = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      processWaitingCandidates(tier, sessionId, { fromQueue: true, forceImmediate: false });
    },
    async (err) => {
      const code = err?.code || err?.message || "listener-error";
      console.warn("Ludo queue pool listener warning:", code);
      setMatchmakingStatusMsg(`সার্ভার সংযোগে সমস্যা (${code}) — আবার চেষ্টা হচ্ছে...`);
      if (code === "permission-denied") {
        try {
          const report = await diagnoseLudoFailure({ stage: "queue_pool", err, tier });
          setUrgentMmError(report);
        } catch {}
      }
    }
  );
}

function startMatchmakingTicker(tier = ludoState.searchingTier, sessionId = ludoState.matchmakingSessionId) {
  stopLudoTimers();
  ludoState.lastCountdownTickSec = Math.ceil(Math.max(0, ludoState.queueExpiresAtMs - Date.now()) / 1000) + 1;
  ludoState.tickTimer = setInterval(() => {
    if (sessionId !== ludoState.matchmakingSessionId || ludoState.screen !== "matching") return;
    if (ludoState.matchData?.status === "staking") return;
    const nowMs = Date.now();
    const remMs = Math.max(0, ludoState.queueExpiresAtMs - nowMs);
    const remSec = Math.ceil(remMs / 1000);
    const secEl = document.getElementById("ludoMmCountdownSec");
    if (secEl) secEl.textContent = String(remSec);
    if (remSec > 0 && remSec !== ludoState.lastCountdownTickSec) {
      ludoState.lastCountdownTickSec = remSec;
      const ringEl = secEl?.closest(".ludo-mm-countdown-ring");
      if (ringEl) {
        ringEl.classList.toggle("is-urgent", remSec <= 10);
        ringEl.classList.remove("is-tick-pulse");
        void ringEl.offsetWidth;
        ringEl.classList.add("is-tick-pulse");
      }
      playLudoSfx("tick", { urgent: remSec <= 10 });

      // Retry pairing locally from already-streamed candidates (handles 1.2s symmetry fallback & cooldown retries with 0 extra reads)
      if (tier && ludoState.latestQueueCandidates.length > 0 && !ludoState.matchAttemptBusy) {
        processWaitingCandidates(tier, sessionId, { fromQueue: true, forceImmediate: false });
      }
    }

    // Light safety fallback rescan every 8s in case mobile long-polling drops a snapshot event
    if (tier && remMs > 3000 && !ludoState.matchAttemptBusy && nowMs - ludoState.lastPoolFallbackScanAtMs >= 8000) {
      ludoState.lastPoolFallbackScanAtMs = nowMs;
      const { db, fs } = ctxRef;
      fs.getDocs(
        fs.query(
          fs.collection(db, "ludo_queue"),
          fs.where("status", "==", "waiting"),
          fs.limit(100)
        )
      )
        .then((qSnap) => {
          if (sessionId !== ludoState.matchmakingSessionId || ludoState.screen !== "matching") return;
          ludoState.latestQueueCandidates = qSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
          processWaitingCandidates(tier, sessionId, { fromQueue: true, forceImmediate: true });
        })
        .catch(() => {});
    }

    if (remMs <= 0) {
      cancelMatchmaking("৬০ সেকেন্ডে কোনো প্রতিপক্ষ পাওয়া যায়নি। আবার চেষ্টা করুন।");
    }
  }, 180);
}

async function stakeAsPlayerOne(matchId) {
  if (ludoState.stakingInFlightIds.has(matchId)) return;
  ludoState.stakingInFlightIds.add(matchId);
  const { db, fs, state, helpers } = ctxRef;

  const txId = `tx_ludo_bet_${matchId}_${state.user.uid.slice(0, 6)}`;
  let savedTxPayload = null;
  const execStakeTx = async (includeTxDoc, includeExtras = true) => {
    savedTxPayload = null;
    await fs.runTransaction(db, async (tx) => {
      const mRef = fs.doc(db, "ludo_matches", matchId);
      const uRef = fs.doc(db, "users", state.user.uid);
      const [mSnap, uSnap] = await Promise.all([tx.get(mRef), tx.get(uRef)]);
      if (!mSnap.exists() || !uSnap.exists()) return;
      const m = mSnap.data();
      if (m.status !== "staking" || m.p1Uid !== state.user.uid || m.p1Paid === true) return;

      const uData = uSnap.data();
      let depBal = Number(uData.depositBalance || 0);
      let winBal = Number(uData.winningBalance || 0);
      const bet = Number(m.betAmount || 0);
      if (depBal + winBal < bet) {
        throw new Error("ম্যাচ শুরু করতে পর্যাপ্ত ব্যালেন্স নেই!");
      }
      if (depBal >= bet) {
        depBal -= bet;
      } else {
        const rem = bet - depBal;
        depBal = 0;
        winBal -= rem;
      }
      depBal = Math.max(0, Math.round(depBal * 100) / 100);
      winBal = Math.max(0, Math.round(winBal * 100) / 100);

      const nowMs = Date.now();
      const userPatch = {
        depositBalance: depBal,
        winningBalance: winBal,
        lastLudoBetMatchId: matchId,
        lastLudoBetAmount: bet,
        updatedAt: fs.serverTimestamp()
      };
      if (includeExtras) {
        const primePatch = ctxRef.helpers?.buildPrimeSpendPatch ? ctxRef.helpers.buildPrimeSpendPatch(uData, bet).patch : {};
        userPatch.matchesPlayed = Number(uData.matchesPlayed || 0) + 1;
        Object.assign(userPatch, primePatch);
      }
      tx.update(uRef, userPatch);

      const txPayload = {
        id: txId,
        uid: state.user.uid,
        type: "ludo_bet",
        ludoMatchId: matchId,
        amount: -bet,
        title: `Ludo ${m.tierName} এন্ট্রি বেট`.slice(0, 150),
        description: `${m.p2Name || "Opponent"}-এর সাথে ১v১ লুডু`,
        createdAtMs: nowMs,
        createdAt: fs.serverTimestamp()
      };
      savedTxPayload = txPayload;
      if (includeTxDoc) {
        tx.set(fs.doc(db, "transactions", txId), txPayload);
      }

      tx.update(mRef, {
        p1Paid: true,
        status: "active",
        startedAtMs: nowMs,
        turnStartedAtMs: nowMs,
        turnDeadlineMs: nowMs + TURN_DURATION_MS,
        p1LastSeenMs: nowMs,
        updatedAtMs: nowMs
      });
    });
  };

  try {
    try {
      await execStakeTx(true, true);
    } catch (err) {
      if (err?.code !== "permission-denied") throw err;
      try {
        await execStakeTx(false, true);
      } catch (err2) {
        if (err2?.code !== "permission-denied") throw err2;
        await execStakeTx(false, false);
      }
      if (savedTxPayload) {
        fs.setDoc(fs.doc(db, "transactions", txId), savedTxPayload).catch(() => {});
      }
    }
  } catch (err) {
    const code = err?.code ? ` (${err.code})` : "";
    try {
      const report = await diagnoseLudoFailure({
        stage: "p1_stake",
        err,
        tier: ludoState.searchingTier || ludoState.matchData,
        matchId
      });
      setUrgentMmError(report);
      helpers.showToast(`🚨 ${report.title}: ${report.cause}`, "error");
    } catch {
      helpers.showToast("বেট কনফার্ম ব্যর্থ: " + (err?.message || "ত্রুটি") + code, "error");
    }
  } finally {
    ludoState.stakingInFlightIds.delete(matchId);
  }
}

async function refundUnstakedPlayerTwo(matchId) {
  if (ludoState.refundedMatchIds.has(matchId)) return;
  ludoState.refundedMatchIds.add(matchId);
  const { db, fs, state, helpers } = ctxRef;

  const txId = `tx_ludo_ref_${matchId}_${state.user.uid.slice(0, 6)}`;
  let savedTxPayload = null;
  const execRefundTx = async (includeTxDoc) => {
    savedTxPayload = null;
    await fs.runTransaction(db, async (tx) => {
      const mRef = fs.doc(db, "ludo_matches", matchId);
      const uRef = fs.doc(db, "users", state.user.uid);
      const [mSnap, uSnap] = await Promise.all([tx.get(mRef), tx.get(uRef)]);
      if (!mSnap.exists() || !uSnap.exists()) return;
      const m = mSnap.data();
      if (m.status !== "staking" || m.p1Paid !== false || m.p2Paid !== true || m.p2Uid !== state.user.uid) return;
      const nowMs = Date.now();
      if (nowMs < Number(m.stakingDeadlineMs || 0)) return;

      const uData = uSnap.data();
      const bet = Number(m.betAmount || 0);

      tx.update(mRef, {
        status: "cancelled",
        finishReason: "unstaked_timeout",
        finishedAtMs: nowMs,
        updatedAtMs: nowMs
      });

      tx.update(uRef, {
        depositBalance: Math.round((Number(uData.depositBalance || 0) + bet) * 100) / 100,
        lastLudoRefundMatchId: matchId,
        updatedAt: fs.serverTimestamp()
      });

      const txPayload = {
        id: txId,
        uid: state.user.uid,
        type: "ludo_refund",
        ludoMatchId: matchId,
        amount: bet,
        title: `Ludo বেট রিফান্ড (${m.tierName})`.slice(0, 150),
        description: "প্রতিপক্ষ সংযোগ না হওয়ায় বেট ফেরত",
        createdAtMs: nowMs,
        createdAt: fs.serverTimestamp()
      };
      savedTxPayload = txPayload;
      if (includeTxDoc) {
        tx.set(fs.doc(db, "transactions", txId), txPayload);
      }
    });
  };

  try {
    try {
      await execRefundTx(true);
    } catch (err) {
      if (err?.code !== "permission-denied") throw err;
      await execRefundTx(false);
      if (savedTxPayload) {
        fs.setDoc(fs.doc(db, "transactions", txId), savedTxPayload).catch(() => {});
      }
    }

    helpers.showToast("প্রতিপক্ষ ম্যাচ শুরু করতে না পারায় আপনার বেট ফেরত দেওয়া হয়েছে।", "info");
    startLobbyView();
  } catch (err) {
    ludoState.refundedMatchIds.delete(matchId);
    console.warn("Ludo P2 refund failed:", err);
    const nowMs = Date.now();
    if (nowMs - Number(ludoState.refundErrToastAtMs || 0) > 8000) {
      ludoState.refundErrToastAtMs = nowMs;
      const code = err?.code ? ` (${err.code})` : "";
      helpers.showToast(`বেট রিফান্ডে সমস্যা হয়েছে${code} — একটু পর আবার চেষ্টা করা হবে।`, "error");
    }
  }
}

async function claimLudoWinPayout(matchId) {
  if (ludoState.claimedMatchIds.has(matchId)) return;
  ludoState.claimedMatchIds.add(matchId);
  const { db, fs, state, helpers } = ctxRef;

  const txId = `tx_ludo_win_${matchId}_${state.user.uid.slice(0, 6)}`;
  let savedTxPayload = null;
  let creditedAmt = 0;
  const execClaimTx = async (includeTxDoc) => {
    savedTxPayload = null;
    creditedAmt = 0;
    await fs.runTransaction(db, async (tx) => {
      const mRef = fs.doc(db, "ludo_matches", matchId);
      const uRef = fs.doc(db, "users", state.user.uid);
      const [mSnap, uSnap] = await Promise.all([tx.get(mRef), tx.get(uRef)]);
      if (!mSnap.exists() || !uSnap.exists()) return;
      const m = mSnap.data();
      if (
        m.status !== "finished" ||
        m.payoutClaimed === true ||
        m.winnerUid !== state.user.uid ||
        m.p1Paid !== true ||
        m.p2Paid !== true
      ) {
        return;
      }

      const uData = uSnap.data();
      if (uData.lastLudoClaimMatchId === matchId) return;

      const winAmt = Math.max(0, Number(m.winAmount || 0));
      const nowMs = Date.now();
      creditedAmt = winAmt;

      tx.update(mRef, {
        payoutClaimed: true,
        payoutClaimedAtMs: nowMs,
        updatedAtMs: nowMs
      });

      tx.update(uRef, {
        winningBalance: Math.round((Number(uData.winningBalance || 0) + winAmt) * 100) / 100,
        totalEarned: Math.round((Number(uData.totalEarned || 0) + winAmt) * 100) / 100,
        totalWins: Number(uData.totalWins || 0) + 1,
        lastLudoClaimMatchId: matchId,
        updatedAt: fs.serverTimestamp()
      });

      const txPayload = {
        id: txId,
        uid: state.user.uid,
        type: "ludo_win",
        ludoMatchId: matchId,
        amount: winAmt,
        title: `Ludo ${m.tierName} জয়!`.slice(0, 150),
        description: `Winning Balance-এ ৳${winAmt} যুক্ত হয়েছে`,
        createdAtMs: nowMs,
        createdAt: fs.serverTimestamp()
      };
      savedTxPayload = txPayload;
      if (includeTxDoc) {
        tx.set(fs.doc(db, "transactions", txId), txPayload);
      }
    });
  };

  try {
    try {
      await execClaimTx(true);
    } catch (err) {
      if (err?.code !== "permission-denied") throw err;
      await execClaimTx(false);
      if (savedTxPayload) {
        fs.setDoc(fs.doc(db, "transactions", txId), savedTxPayload).catch(() => {});
      }
    }

    if (creditedAmt > 0) {
      playLudoSfx("win");
      helpers.showToast(`অভিনন্দন! লুডু জিতে ৳${creditedAmt} Winning Balance-এ যুক্ত হয়েছে!`, "success");
    }
  } catch (err) {
    ludoState.claimedMatchIds.delete(matchId);
    console.warn("Ludo payout claim retry needed:", err);
  }
}

function attachMatchListener(matchId, showMatchFoundFirst = false) {
  const { db, fs, state, helpers } = ctxRef;
  clearMatchListener();
  stopLudoTimers();
  ludoState.matchId = matchId;
  ludoState.boardHtmlCacheMatchId = "";
  ludoState.lastTimeoutSeqAttempt = -1;
  ludoState.lastTimeoutAttemptAtMs = 0;
  saveActiveLudoMatchCache(state.user?.uid, matchId);

  ludoState.matchUnsub = fs.onSnapshot(
    fs.doc(db, "ludo_matches", matchId),
    (snap) => {
      if (!snap.exists()) {
        clearActiveLudoMatchCache(state.user?.uid);
        startLobbyView();
        return;
      }
      const m = { id: snap.id, ...snap.data() };
      const prevMatch = ludoState.matchData;
      const prevStatus = prevMatch?.status;
      ludoState.matchData = m;

      if (m.status === "staking") {
        // Show matched opponent card briefly while bet settles atomically
        ludoState.screen = showMatchFoundFirst ? "matching" : "reconnecting";
        if (m.p1Uid === state.user?.uid && m.p1Paid === false) {
          stakeAsPlayerOne(matchId);
        }
        if (!ludoState.tickTimer) {
          startMatchTickers();
        }
        renderLudoView();
        return;
      }

      if (m.status === "cancelled") {
        clearActiveLudoMatchCache(state.user?.uid);
        helpers.showToast("লুডু ম্যাচটি বাতিল হয়েছে।", "info");
        startLobbyView();
        return;
      }

      if (m.status === "active") {
        if (prevMatch && prevMatch.id === m.id && prevStatus === "active" && Number(m.turnSequence) !== Number(prevMatch.turnSequence)) {
          const actedByOpp = prevMatch.turnUid !== state.user?.uid;
          if (actedByOpp) {
            const p1Old = Array.isArray(prevMatch.tokens?.p1) ? prevMatch.tokens.p1 : [];
            const p2Old = Array.isArray(prevMatch.tokens?.p2) ? prevMatch.tokens.p2 : [];
            const p1New = Array.isArray(m.tokens?.p1) ? m.tokens.p1 : [];
            const p2New = Array.isArray(m.tokens?.p2) ? m.tokens.p2 : [];

            const myKey = state.user?.uid === m.p1Uid ? "p1" : "p2";
            const myOld = myKey === "p1" ? p1Old : p2Old;
            const myNew = myKey === "p1" ? p1New : p2New;
            const oppOld = myKey === "p1" ? p2Old : p1Old;
            const oppNew = myKey === "p1" ? p2New : p1New;

            let movedSteps = 0;
            for (let i = 0; i < 4; i++) {
              const oPrev = Number(oppOld[i] ?? -1);
              const oNext = Number(oppNew[i] ?? -1);
              if (oNext !== oPrev) {
                movedSteps = oPrev === -1 ? 1 : Math.max(1, oNext - oPrev);
                break;
              }
            }

            const wasCaptured = myNew.some((pos, i) => Number(myOld[i] ?? -1) >= 0 && Number(pos) === -1);
            const oppReachedHome = oppNew.some((pos, i) => Number(oppOld[i] ?? -1) < 56 && Number(pos) === 56);

            if (movedSteps > 0) {
              playTokenStepSequence(movedSteps, wasCaptured ? "capture" : oppReachedHome ? "home" : "");
            } else if (wasCaptured) {
              playLudoSfx("capture");
            } else if (oppReachedHome) {
              playLudoSfx("home");
            } else if (m.turnPhase === "move" || Number(m.diceValue || 0) > 0) {
              playLudoSfx("dice");
            }
          }
        }

        if (ludoState.screen !== "playing") {
          ludoState.screen = "playing";
          if (prevStatus !== "active") {
            playLudoSfx("match_start");
            ludoState.lastTurnMsg = m.turnUid === state.user?.uid
              ? "ম্যাচ শুরু! আপনার চাল — ডাইস রোল করুন।"
              : "ম্যাচ শুরু! প্রতিপক্ষের চালের জন্য অপেক্ষা করুন।";
          }
          startMatchTickers();
        }
        renderLudoView();
        return;
      }

      if (m.status === "finished") {
        clearActiveLudoMatchCache(state.user?.uid);
        stopLudoTimers();
        ludoState.screen = "finished";
        ludoState.cornerMenuOpen = false;
        ludoState.leaveConfirmOpen = false;
        if (prevStatus === "active") {
          if (m.winnerUid === state.user?.uid) {
            playLudoSfx("win");
          } else {
            playLudoSfx("lose");
          }
        }
        if (m.winnerUid === state.user?.uid && m.payoutClaimed === false) {
          claimLudoWinPayout(matchId);
        } else if (m.winnerUid !== state.user?.uid) {
          ludoState.lastTurnMsg = m.forfeitBy === state.user?.uid
            ? "আপনি ম্যাচ থেকে Leave করেছেন।"
            : "প্রতিপক্ষ ম্যাচটি জিতে নিয়েছে।";
        }
        renderLudoView();
      }
    },
    (err) => helpers.handleFirestoreError(err, "get", `ludo_matches/${matchId}`)
  );

  // If P1 doesn't stake in 6s, auto-refund P2 cleanly
  if (showMatchFoundFirst) {
    startMatchTickers();
  }
}

function startMatchTickers() {
  stopLudoTimers();

  ludoState.tickTimer = setInterval(() => {
    const m = ludoState.matchData;
    const { state } = ctxRef;
    if (!m || !state.user) return;

    if (m.status === "staking") {
      if (m.p2Uid === state.user.uid && m.p1Paid === false && Date.now() >= Number(m.stakingDeadlineMs || 0) + 800) {
        refundUnstakedPlayerTwo(m.id);
      }
      return;
    }

    if (m.status !== "active") return;

    const nowMs = Date.now();
    const deadlineMs = Number(m.turnDeadlineMs || nowMs + TURN_DURATION_MS);
    const remMs = Math.max(0, deadlineMs - nowMs);
    const remSec = Math.ceil(remMs / 1000);
    const deg = Math.round((remMs / TURN_DURATION_MS) * 360);

    const isP1Turn = m.turnUid === m.p1Uid;
    const amP1 = state.user.uid === m.p1Uid;
    const oppKey = amP1 ? "p2" : "p1";
    const myKey = amP1 ? "p1" : "p2";
    const activeRole = isP1Turn === amP1 ? "my" : "opp";

    const timerEl = document.getElementById(activeRole === "my" ? "ludoMyTurnSec" : "ludoOppTurnSec");
    const ringEl = document.getElementById(activeRole === "my" ? "ludoMyAvatarRing" : "ludoOppAvatarRing");
    const otherTimerEl = document.getElementById(activeRole === "my" ? "ludoOppTurnSec" : "ludoMyTurnSec");
    const otherRingEl = document.getElementById(activeRole === "my" ? "ludoOppAvatarRing" : "ludoMyAvatarRing");

    if (timerEl) {
      timerEl.textContent = `${remSec}s`;
      timerEl.classList.add("is-active");
    }
    if (ringEl) ringEl.style.setProperty("--turn-deg", `${deg}deg`);
    if (otherTimerEl) {
      otherTimerEl.textContent = "";
      otherTimerEl.classList.remove("is-active");
    }
    if (otherRingEl) otherRingEl.style.setProperty("--turn-deg", "0deg");

    // Check if opponent's online status changed
    const oppSeen = Number(m[`${oppKey}LastSeenMs`] || m.updatedAtMs || 0);
    const offline = nowMs - oppSeen > 18000;
    document.getElementById("ludoOppOfflineDot")?.classList.toggle("is-visible", offline);

    // Turn timeout: pass turn to opponent (never forfeit on disconnect! Retry on slight clock skew)
    const waitGrace = m.turnUid === state.user.uid ? 1500 : 750;
    const canRetryTimeout =
      ludoState.lastTimeoutSeqAttempt !== m.turnSequence ||
      nowMs - Number(ludoState.lastTimeoutAttemptAtMs || 0) >= 1600;
    if (remMs <= 0 && nowMs >= deadlineMs + waitGrace && canRetryTimeout) {
      ludoState.lastTimeoutSeqAttempt = m.turnSequence;
      ludoState.lastTimeoutAttemptAtMs = nowMs;
      advanceTimedOutTurn(m.id, m.turnSequence);
    }
    void myKey;
  }, 350);

  // Periodic light heartbeat so reconnect/online indicator stays fresh
  ludoState.heartbeatTimer = setInterval(async () => {
    const m = ludoState.matchData;
    const { db, fs, state } = ctxRef;
    if (!m || m.status !== "active" || !state.user || state.activeView !== "ludo") return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    const field = state.user.uid === m.p1Uid ? "p1LastSeenMs" : state.user.uid === m.p2Uid ? "p2LastSeenMs" : "";
    if (!field) return;
    const nowMs = Date.now();
    try {
      await fs.updateDoc(fs.doc(db, "ludo_matches", m.id), {
        [field]: nowMs,
        updatedAtMs: nowMs
      });
    } catch {
      // Non-critical heartbeat
    }
  }, 8500);
}

async function advanceTimedOutTurn(matchId, expectedSeq) {
  const { db, fs, state } = ctxRef;
  if (!state.user) return;
  try {
    await fs.runTransaction(db, async (tx) => {
      const mRef = fs.doc(db, "ludo_matches", matchId);
      const snap = await tx.get(mRef);
      if (!snap.exists()) return;
      const m = snap.data();
      if (m.status !== "active" || Number(m.turnSequence) !== Number(expectedSeq)) return;
      const nowMs = Date.now();
      if (nowMs < Number(m.turnDeadlineMs || 0)) return;

      const nextTurnUid = m.turnUid === m.p1Uid ? m.p2Uid : m.p1Uid;
      tx.update(mRef, {
        turnUid: nextTurnUid,
        turnPhase: "roll",
        diceValue: 0,
        consecutiveSixes: 0,
        turnSequence: Number(m.turnSequence || 0) + 1,
        turnStartedAtMs: nowMs,
        turnDeadlineMs: nowMs + TURN_DURATION_MS,
        updatedAtMs: nowMs
      });
    });
    ludoState.lastTurnMsg = "সময় শেষ! চাল প্রতিপক্ষের কাছে গেছে।";
  } catch {
    // Another client advanced it first
  }
}

async function handleDiceRoll() {
  const m = ludoState.matchData;
  const { db, fs, state, helpers } = ctxRef;
  if (!m || !state.user || ludoState.actionBusy) return;
  if (m.status !== "active" || m.turnUid !== state.user.uid || m.turnPhase !== "roll") return;

  ludoState.actionBusy = true;
  ludoState.isRollingAnim = true;
  playLudoSfx("dice");
  renderDiceControlState();

  const roll = getCryptoDiceRoll();
  await new Promise((r) => setTimeout(r, 340));

  try {
    const myKey = state.user.uid === m.p1Uid ? "p1" : "p2";
    const oppUid = myKey === "p1" ? m.p2Uid : m.p1Uid;
    let outcomeMsg = "";

    await fs.runTransaction(db, async (tx) => {
      const mRef = fs.doc(db, "ludo_matches", m.id);
      const snap = await tx.get(mRef);
      if (!snap.exists()) return;
      const cur = snap.data();
      if (cur.status !== "active" || cur.turnUid !== state.user.uid || cur.turnPhase !== "roll") return;

      const nowMs = Date.now();
      const myTokens = Array.isArray(cur.tokens?.[myKey]) ? cur.tokens[myKey] : [-1, -1, -1, -1];
      const prevSixes = Number(cur.consecutiveSixes || 0);
      const threeSixes = roll === 6 && prevSixes >= 2;
      const legal = threeSixes ? [] : getLegalMoveIndices(myTokens, roll);
      const seenField = myKey === "p1" ? "p1LastSeenMs" : "p2LastSeenMs";

      if (threeSixes) {
        outcomeMsg = "টানা ৩ বার ৬! চাল প্রতিপক্ষের কাছে গেছে।";
        tx.update(mRef, {
          turnUid: oppUid,
          turnPhase: "roll",
          diceValue: 0,
          consecutiveSixes: 0,
          turnSequence: Number(cur.turnSequence || 0) + 1,
          turnStartedAtMs: nowMs,
          turnDeadlineMs: nowMs + TURN_DURATION_MS,
          [seenField]: nowMs,
          updatedAtMs: nowMs
        });
      } else if (legal.length === 0) {
        outcomeMsg = `ডাইস উঠেছে ${roll} — কোনো বৈধ চাল নেই।`;
        tx.update(mRef, {
          turnUid: oppUid,
          turnPhase: "roll",
          diceValue: roll,
          consecutiveSixes: 0,
          turnSequence: Number(cur.turnSequence || 0) + 1,
          turnStartedAtMs: nowMs,
          turnDeadlineMs: nowMs + TURN_DURATION_MS,
          [seenField]: nowMs,
          updatedAtMs: nowMs
        });
      } else {
        outcomeMsg = `ডাইস উঠেছে ${roll}! হাইলাইট করা টোকেন চালুন।`;
        tx.update(mRef, {
          turnPhase: "move",
          diceValue: roll,
          consecutiveSixes: roll === 6 ? prevSixes + 1 : 0,
          turnSequence: Number(cur.turnSequence || 0) + 1,
          turnStartedAtMs: nowMs,
          turnDeadlineMs: nowMs + TURN_DURATION_MS,
          [seenField]: nowMs,
          updatedAtMs: nowMs
        });
      }
    });

    if (outcomeMsg) ludoState.lastTurnMsg = outcomeMsg;
  } catch (err) {
    helpers.showToast("ডাইস রোল ব্যর্থ: " + (err?.message || ""), "error");
  } finally {
    ludoState.isRollingAnim = false;
    ludoState.actionBusy = false;
    renderLudoView();
  }
}

async function handleTokenMove(tokenIdx) {
  const m = ludoState.matchData;
  const { db, fs, state, helpers } = ctxRef;
  if (!m || !state.user || ludoState.actionBusy) return;
  if (m.status !== "active" || m.turnUid !== state.user.uid || m.turnPhase !== "move") return;

  const myKey = state.user.uid === m.p1Uid ? "p1" : "p2";
  const oppKey = myKey === "p1" ? "p2" : "p1";
  const oppUid = myKey === "p1" ? m.p2Uid : m.p1Uid;
  const diceVal = Number(m.diceValue || 0);
  const myTokensCheck = Array.isArray(m.tokens?.[myKey]) ? m.tokens[myKey] : [-1, -1, -1, -1];
  const legal = getLegalMoveIndices(myTokensCheck, diceVal);
  if (!legal.includes(tokenIdx)) return;

  ludoState.actionBusy = true;
  let capturedSound = false;
  let homeSound = false;
  let wonNow = false;
  let movedStepsCount = 1;

  try {
    await fs.runTransaction(db, async (tx) => {
      const mRef = fs.doc(db, "ludo_matches", m.id);
      const snap = await tx.get(mRef);
      if (!snap.exists()) return;
      const cur = snap.data();
      if (cur.status !== "active" || cur.turnUid !== state.user.uid || cur.turnPhase !== "move") return;

      const curDice = Number(cur.diceValue || 0);
      const myArr = [...(cur.tokens?.[myKey] || [-1, -1, -1, -1])];
      const oppArr = [...(cur.tokens?.[oppKey] || [-1, -1, -1, -1])];

      const oldPos = Number(myArr[tokenIdx] ?? -1);
      if (oldPos === -1 && curDice !== 6) return;
      if (oldPos >= 0 && oldPos + curDice > 56) return;

      const nextPos = oldPos === -1 ? 0 : oldPos + curDice;
      movedStepsCount = oldPos === -1 ? 1 : Math.max(1, nextPos - oldPos);
      myArr[tokenIdx] = nextPos;

      // Check capture on non-safe outer track squares (0..50)
      let captured = false;
      if (nextPos >= 0 && nextPos <= 50) {
        const gIdx = getTokenGlobalIndex(myKey, nextPos);
        if (gIdx >= 0 && !SAFE_GLOBAL_INDICES.has(gIdx)) {
          for (let j = 0; j < 4; j++) {
            const oPos = Number(oppArr[j] ?? -1);
            if (oPos >= 0 && oPos <= 50 && getTokenGlobalIndex(oppKey, oPos) === gIdx) {
              oppArr[j] = -1;
              captured = true;
            }
          }
        }
      }

      const reachedGoal = nextPos === 56;
      const allHome = myArr.every((v) => Number(v) === 56);
      const nowMs = Date.now();
      const nextTokens = myKey === "p1" ? { p1: myArr, p2: oppArr } : { p1: oppArr, p2: myArr };
      const seenField = myKey === "p1" ? "p1LastSeenMs" : "p2LastSeenMs";

      capturedSound = captured;
      homeSound = reachedGoal;
      wonNow = allHome;

      if (allHome) {
        tx.update(mRef, {
          tokens: nextTokens,
          turnPhase: "roll",
          diceValue: 0,
          consecutiveSixes: 0,
          turnSequence: Number(cur.turnSequence || 0) + 1,
          status: "finished",
          finishReason: "board_win",
          winnerUid: state.user.uid,
          finishedAtMs: nowMs,
          [seenField]: nowMs,
          updatedAtMs: nowMs
        });
      } else {
        const bonusTurn = curDice === 6 || captured || reachedGoal;
        const nextTurnUid = bonusTurn ? state.user.uid : oppUid;
        tx.update(mRef, {
          tokens: nextTokens,
          turnUid: nextTurnUid,
          turnPhase: "roll",
          diceValue: 0,
          consecutiveSixes: bonusTurn ? Number(cur.consecutiveSixes || 0) : 0,
          turnSequence: Number(cur.turnSequence || 0) + 1,
          turnStartedAtMs: nowMs,
          turnDeadlineMs: nowMs + TURN_DURATION_MS,
          [seenField]: nowMs,
          updatedAtMs: nowMs
        });
      }
    });

    if (wonNow) {
      ludoState.lastTurnMsg = "সব ৪টি টোকেন হোমে পৌঁছেছে — আপনি বিজয়ী!";
      playTokenStepSequence(movedStepsCount, "win");
    } else if (capturedSound) {
      ludoState.lastTurnMsg = "চমৎকার! প্রতিপক্ষের টোকেন কেটে বোনাস চাল পেয়েছেন।";
      playTokenStepSequence(movedStepsCount, "capture");
    } else if (homeSound) {
      ludoState.lastTurnMsg = "টোকেন হোমে পৌঁছেছে! বোনাস চাল পেয়েছেন।";
      playTokenStepSequence(movedStepsCount, "home");
    } else if (diceVal === 6) {
      ludoState.lastTurnMsg = "৬-এর জন্য আরও একটি বোনাস চাল! ডাইস রোল করুন।";
      playTokenStepSequence(movedStepsCount, "");
    } else {
      ludoState.lastTurnMsg = "চাল সম্পন্ন হয়েছে — প্রতিপক্ষের পালা।";
      playTokenStepSequence(movedStepsCount, "");
    }
  } catch (err) {
    helpers.showToast("চাল দিতে সমস্যা হয়েছে: " + (err?.message || ""), "error");
  } finally {
    ludoState.actionBusy = false;
    renderLudoView();
  }
}

async function confirmLeaveActiveMatch() {
  const m = ludoState.matchData;
  const { db, fs, state, helpers } = ctxRef;
  if (!m || m.status !== "active" || !state.user || ludoState.actionBusy) return;

  ludoState.actionBusy = true;
  try {
    const oppUid = state.user.uid === m.p1Uid ? m.p2Uid : m.p1Uid;
    const nowMs = Date.now();
    await fs.updateDoc(fs.doc(db, "ludo_matches", m.id), {
      status: "finished",
      finishReason: "leave",
      forfeitBy: state.user.uid,
      winnerUid: oppUid,
      finishedAtMs: nowMs,
      updatedAtMs: nowMs
    });
    ludoState.cornerMenuOpen = false;
    ludoState.leaveConfirmOpen = false;
    helpers.showToast("আপনি ম্যাচ Leave করেছেন। প্রতিপক্ষ বিজয়ী ঘোষণা হয়েছে।", "info");
  } catch (err) {
    helpers.showToast("Leave করতে সমস্যা হয়েছে: " + (err?.message || ""), "error");
  } finally {
    ludoState.actionBusy = false;
    renderLudoView();
  }
}

async function fetchAllLudoMatchesByField(fieldName, uid) {
  const { db, fs } = ctxRef;
  const rows = [];
  let cursor = null;
  for (let page = 0; page < 10; page++) {
    const constraints = [
      fs.where(fieldName, "==", uid),
      fs.limit(50)
    ];
    if (cursor && typeof fs.startAfter === "function") {
      constraints.push(fs.startAfter(cursor));
    }
    const snap = await fs.getDocs(fs.query(fs.collection(db, "ludo_matches"), ...constraints));
    if (snap.empty) break;
    snap.docs.forEach((d) => rows.push({ id: d.id, ...d.data() }));
    if (snap.docs.length < 50 || typeof fs.startAfter !== "function") break;
    cursor = snap.docs[snap.docs.length - 1];
  }
  return rows;
}

async function findMyUnfinishedLudoMatch() {
  const { db, fs, state } = ctxRef;
  if (!state.user) return null;
  const uid = state.user.uid;
  try {
    // Fast-path: check locally cached active match ID first
    let cachedMatchId = "";
    try {
      cachedMatchId = localStorage.getItem(getActiveLudoCacheKey(uid)) || "";
    } catch {
      cachedMatchId = "";
    }
    if (cachedMatchId) {
      try {
        const cSnap = await fs.getDoc(fs.doc(db, "ludo_matches", cachedMatchId));
        if (cSnap.exists()) {
          const cm = { id: cSnap.id, ...cSnap.data() };
          if (cm.status === "active" || (cm.status === "staking" && Date.now() < Number(cm.stakingDeadlineMs || 0) + 2000)) {
            return cm;
          }
          if (cm.status === "finished" && cm.winnerUid === uid && cm.payoutClaimed === false) {
            claimLudoWinPayout(cm.id);
          } else if (
            cm.status === "staking" &&
            cm.p2Uid === uid &&
            cm.p1Paid === false &&
            cm.p2Paid === true &&
            Date.now() >= Number(cm.stakingDeadlineMs || 0)
          ) {
            refundUnstakedPlayerTwo(cm.id);
          }
        }
        clearActiveLudoMatchCache(uid);
      } catch {
        // Fall through to full paginated query
      }
    }

    const [p1Rows, p2Rows] = await Promise.all([
      fetchAllLudoMatchesByField("p1Uid", uid),
      fetchAllLudoMatchesByField("p2Uid", uid)
    ]);
    const uniqueMap = new Map();
    [...p1Rows, ...p2Rows].forEach((m) => uniqueMap.set(m.id, m));
    const all = Array.from(uniqueMap.values()).sort(
      (a, b) => Number(b.updatedAtMs || b.createdAtMs || 0) - Number(a.updatedAtMs || a.createdAtMs || 0)
    );
    const nowMs = Date.now();

    // Auto-claim unclaimed wins, auto-refund expired unstaked P2 matches, and prune >24h finished docs
    for (const m of all) {
      if (m.status === "finished" && m.winnerUid === uid && m.payoutClaimed === false) {
        claimLudoWinPayout(m.id);
      } else if (
        m.status === "staking" &&
        m.p2Uid === uid &&
        m.p1Paid === false &&
        m.p2Paid === true &&
        nowMs >= Number(m.stakingDeadlineMs || 0) + 2000
      ) {
        refundUnstakedPlayerTwo(m.id);
      } else if (
        (m.status === "finished" || m.status === "cancelled") &&
        (m.status === "cancelled" || m.payoutClaimed === true || m.winnerUid !== uid) &&
        Number(m.finishedAtMs || 0) > 0 &&
        nowMs - Number(m.finishedAtMs || 0) >= 86460000
      ) {
        fs.deleteDoc(fs.doc(db, "ludo_matches", m.id)).catch(() => {});
      }
    }

    const active = all.find(
      (m) => m.status === "active" || (m.status === "staking" && nowMs < Number(m.stakingDeadlineMs || 0) + 2000)
    );
    if (active) {
      saveActiveLudoMatchCache(uid, active.id);
    } else {
      clearActiveLudoMatchCache(uid);
    }
    return active || null;
  } catch {
    return null;
  }
}

function resumeMatchWithReconnectOverlay(matchId, initialData = null) {
  const { state, helpers } = ctxRef;
  if (!state.user) return;
  if (initialData) ludoState.matchData = initialData;
  ludoState.matchId = matchId;
  ludoState.screen = "reconnecting";

  if (state.activeView !== "ludo" && state.activeView !== "admin") {
    helpers.navigateTo("ludo");
  } else {
    renderLudoView();
  }

  if (ludoState.reconnectTimer) clearTimeout(ludoState.reconnectTimer);
  ludoState.reconnectTimer = setTimeout(() => {
    attachMatchListener(matchId, false);
  }, 850);
}

export async function checkAndResumeActiveLudoMatch() {
  if (!ctxRef?.state?.user) return;
  if (ludoState.matchId && (ludoState.screen === "playing" || ludoState.screen === "reconnecting")) return;
  const active = await findMyUnfinishedLudoMatch();
  if (active) {
    resumeMatchWithReconnectOverlay(active.id, active);
  }
}

function renderDicePipsHtml(val) {
  const active = new Set(DICE_PIPS_MAP[val] || []);
  let html = "";
  for (let i = 0; i < 9; i++) {
    html += `<span class="ludo-dice-pip${active.has(i) ? " on" : ""}"></span>`;
  }
  return html;
}

function renderDiceControlState() {
  const m = ludoState.matchData;
  const { state } = ctxRef;
  if (!m || !state.user) return;
  const cube = document.getElementById("ludoDiceCube");
  const btn = document.getElementById("ludoDiceRollBtn");
  const isMyTurn = m.turnUid === state.user.uid;
  const canRoll = m.status === "active" && isMyTurn && m.turnPhase === "roll" && !ludoState.actionBusy;
  const isMovePhase = m.status === "active" && isMyTurn && m.turnPhase === "move";

  if (cube) {
    cube.classList.toggle("is-rolling", ludoState.isRollingAnim);
    cube.innerHTML = renderDicePipsHtml(ludoState.isRollingAnim ? 5 : Number(m.diceValue || 0));
  }
  if (btn) {
    btn.disabled = !canRoll;
    btn.classList.toggle("is-can-roll", canRoll && !ludoState.isRollingAnim);
    btn.classList.toggle("is-move-phase", isMovePhase);
    btn.classList.toggle("is-rolling", ludoState.isRollingAnim);
  }
}

function buildBoardStaticGridHtml(isFlipped) {
  const p1LaneSet = new Set(P1_HOME_LANE.map(([r, c]) => `${r},${c}`));
  const p2LaneSet = new Set(P2_HOME_LANE.map(([r, c]) => `${r},${c}`));
  const p1StartCoord = OUTER_TRACK_COORDS[0];
  const p2StartCoord = OUTER_TRACK_COORDS[26];
  const starSet = new Set(
    [8, 13, 21, 34, 39, 47].map((idx) => `${OUTER_TRACK_COORDS[idx][0]},${OUTER_TRACK_COORDS[idx][1]}`)
  );

  // Decorative inactive home lanes (top-left player -> row 7 col 1..5, bottom-right -> row 7 col 9..13)
  const decoGSet = new Set([[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]].map(([r, c]) => `${r},${c}`));
  const decoYSet = new Set([[7, 9], [7, 10], [7, 11], [7, 12], [7, 13]].map(([r, c]) => `${r},${c}`));

  let cellsHtml = "";
  for (let dr = 0; dr < 15; dr++) {
    for (let dc = 0; dc < 15; dc++) {
      // Skip the 4 corner 6x6 yards and 3x3 center goal
      const inTL = dr < 6 && dc < 6;
      const inTR = dr < 6 && dc >= 9;
      const inBL = dr >= 9 && dc < 6;
      const inBR = dr >= 9 && dc >= 9;
      const inCenter = dr >= 6 && dr <= 8 && dc >= 6 && dc <= 8;
      if (inTL || inTR || inBL || inBR || inCenter) continue;

      const r = isFlipped ? 14 - dr : dr;
      const c = isFlipped ? 14 - dc : dc;
      const key = `${r},${c}`;

      let cls = "ludo-cell";
      if (r === p1StartCoord[0] && c === p1StartCoord[1]) cls += " is-p1-start";
      else if (r === p2StartCoord[0] && c === p2StartCoord[1]) cls += " is-p2-start";
      else if (p1LaneSet.has(key)) cls += " is-p1-lane";
      else if (p2LaneSet.has(key)) cls += " is-p2-lane";
      else if (starSet.has(key)) cls += " is-safe-star";
      else if (decoGSet.has(key)) cls += " is-deco-g-lane";
      else if (decoYSet.has(key)) cls += " is-deco-y-lane";

      cellsHtml += `<div class="${cls}" style="grid-row:${dr + 1};grid-column:${dc + 1};"></div>`;
    }
  }

  const bottomYardClass = isFlipped ? "ludo-yard ludo-yard-p1" : "ludo-yard ludo-yard-p1";
  const bottomYardStyle = isFlipped ? "background:#10b981;" : "";
  const topYardStyle = isFlipped ? "background:#ef4444;" : "";
  const centerStyle = isFlipped
    ? "background:conic-gradient(from 45deg, #ef4444 0deg 90deg, #334155 90deg 180deg, #10b981 180deg 270deg, #334155 270deg 360deg);"
    : "";

  const esc = getEsc();
  const logoSrc = getLudoAppLogoUrl();
  return `
    <div class="ludo-yard ludo-yard-deco-tl"><div class="ludo-yard-inner"><span>1v1</span></div></div>
    <div class="ludo-yard ludo-yard-p2" style="${topYardStyle}">
      <div class="ludo-yard-inner">
        <div class="ludo-yard-slot"></div><div class="ludo-yard-slot"></div>
        <div class="ludo-yard-slot"></div><div class="ludo-yard-slot"></div>
      </div>
    </div>
    <div class="${bottomYardClass}" style="${bottomYardStyle}">
      <div class="ludo-yard-inner">
        <div class="ludo-yard-slot"></div><div class="ludo-yard-slot"></div>
        <div class="ludo-yard-slot"></div><div class="ludo-yard-slot"></div>
      </div>
    </div>
    <div class="ludo-yard ludo-yard-deco-br"><div class="ludo-yard-inner"><span>HOME</span></div></div>
    <div class="ludo-home-center" style="${centerStyle}">
      <div class="ludo-home-center-badge">
        <span class="ludo-home-brand-name" data-i18n-skip="true">BooyahDesk</span>
        <img src="${esc(logoSrc)}" alt="BooyahDesk" class="ludo-home-brand-logo" />
      </div>
    </div>
    ${cellsHtml}
    <div id="ludoTokensOverlay" class="ludo-tokens-overlay"></div>
  `;
}

function renderTokensOnBoard(m, myKey, isFlipped) {
  const overlay = document.getElementById("ludoTokensOverlay");
  if (!overlay) return;
  const { state } = ctxRef;
  const isMyTurn = m.status === "active" && m.turnUid === state.user?.uid;
  const isMovePhase = isMyTurn && m.turnPhase === "move";
  const diceVal = Number(m.diceValue || 0);
  const myTokens = m.tokens?.[myKey] || [-1, -1, -1, -1];
  const legalSet = isMovePhase ? new Set(getLegalMoveIndices(myTokens, diceVal)) : new Set();

  const allTokens = [];
  ["p1", "p2"].forEach((pk) => {
    const arr = Array.isArray(m.tokens?.[pk]) ? m.tokens[pk] : [-1, -1, -1, -1];
    arr.forEach((pos, idx) => {
      const [rawR, rawC] = getRawBoardCoords(pk, idx, Number(pos));
      const dispR = isFlipped ? 14 - rawR : rawR;
      const dispC = isFlipped ? 14 - rawC : rawC;
      const coordKey = Number(pos) >= 0 && Number(pos) < 56 ? `${dispR.toFixed(1)},${dispC.toFixed(1)}` : `slot_${pk}_${idx}`;
      allTokens.push({ pk, idx, pos: Number(pos), dispR, dispC, coordKey });
    });
  });

  // Group overlapping tokens on track squares for crisp visibility
  const groups = new Map();
  allTokens.forEach((tk) => {
    if (!groups.has(tk.coordKey)) groups.set(tk.coordKey, []);
    groups.get(tk.coordKey).push(tk);
  });

  const offsets = [
    [0, 0],
    [-1.15, -1.15],
    [1.15, 1.15],
    [-1.15, 1.15],
    [1.15, -1.15],
    [0, -1.4],
    [0, 1.4],
    [-1.4, 0]
  ];

  let existingBtns = overlay.querySelectorAll(".ludo-token-btn[data-tok-key]");
  if (existingBtns.length !== 8) {
    let initHtml = "";
    allTokens.forEach((tk) => {
      initHtml += `
        <button
          type="button"
          class="ludo-token-btn is-${tk.pk}"
          data-tok-key="${tk.pk}_${tk.idx}"
          data-ludo-token-idx="${tk.pk === myKey ? tk.idx : ""}"
          aria-label="${tk.pk === myKey ? `Your token ${tk.idx + 1}` : `Opponent token ${tk.idx + 1}`}"
        ></button>
      `;
    });
    overlay.innerHTML = initHtml;
    existingBtns = overlay.querySelectorAll(".ludo-token-btn[data-tok-key]");
  }

  const btnByKey = new Map();
  existingBtns.forEach((b) => btnByKey.set(b.dataset.tokKey, b));

  allTokens.forEach((tk) => {
    const grp = groups.get(tk.coordKey) || [tk];
    const gPos = grp.indexOf(tk);
    const [dx, dy] = grp.length > 1 ? (offsets[gPos + 1] || [0, 0]) : [0, 0];

    const leftPct = ((tk.dispC + 0.5) / 15) * 100 + dx;
    const topPct = ((tk.dispR + 0.5) / 15) * 100 + dy;
    const playable = tk.pk === myKey && legalSet.has(tk.idx) && !ludoState.actionBusy;
    const homeDone = tk.pos === 56;

    const btn = btnByKey.get(`${tk.pk}_${tk.idx}`);
    if (!btn) return;
    btn.style.left = `${leftPct.toFixed(2)}%`;
    btn.style.top = `${topPct.toFixed(2)}%`;
    btn.classList.toggle("is-playable", playable);
    btn.classList.toggle("is-home-done", homeDone);
    if (playable) btn.removeAttribute("tabindex");
    else btn.setAttribute("tabindex", "-1");
  });
}

function animateTopBalanceCountUp(fromBal, toBal, durationMs = 700) {
  const balEl = document.getElementById("ludoTopBalanceVal");
  const pillEl = document.querySelector("#view-ludo .ludo-top-balance");
  if (!balEl) return;

  if (ludoState.balanceAnimRaf) {
    cancelAnimationFrame(ludoState.balanceAnimRaf);
    ludoState.balanceAnimRaf = 0;
  }

  ludoState.balanceAnimActive = true;
  if (pillEl) pillEl.classList.add("is-coin-receiving");
  const startTime = performance.now();

  const step = (now) => {
    const t = Math.min(1, (now - startTime) / Math.max(120, durationMs));
    const eased = 1 - Math.pow(1 - t, 3);
    const val = Math.round(fromBal + (toBal - fromBal) * eased);
    balEl.textContent = Math.max(0, val).toLocaleString("en-US");
    if (t < 1) {
      ludoState.balanceAnimRaf = requestAnimationFrame(step);
    } else {
      ludoState.balanceAnimRaf = 0;
      ludoState.balanceAnimActive = false;
      setTimeout(() => pillEl?.classList.remove("is-coin-receiving"), 420);
      updateTopBar();
    }
  };
  ludoState.balanceAnimRaf = requestAnimationFrame(step);
}

function launchWinCoinFlightAnimation(m) {
  const { state } = ctxRef;
  const potEl = document.getElementById("ludoResultPot");
  const targetBox = document.querySelector("#view-ludo .ludo-top-balance");
  const balEl = document.getElementById("ludoTopBalanceVal");
  if (!potEl || !targetBox || !balEl) return;

  const winAmt = Math.max(0, Math.round(Number(m?.winAmount || 0)));
  const currentProfileBal = Math.max(
    0,
    Math.round(Number(state.profile?.depositBalance || 0) + Number(state.profile?.winningBalance || 0))
  );
  const alreadyCredited = Boolean(m?.payoutClaimed || state.profile?.lastLudoClaimMatchId === m?.id);
  const targetBal = alreadyCredited ? currentProfileBal : currentProfileBal + winAmt;
  const fromBal = alreadyCredited ? Math.max(0, currentProfileBal - winAmt) : currentProfileBal;

  if (alreadyCredited && fromBal < targetBal) {
    balEl.textContent = fromBal.toLocaleString("en-US");
  }

  const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reducedMotion) {
    animateTopBalanceCountUp(fromBal, targetBal, 350);
    return;
  }

  document.getElementById("ludoCoinFlightLayer")?.remove();
  const layer = document.createElement("div");
  layer.id = "ludoCoinFlightLayer";
  layer.className = "ludo-coin-flight-layer";
  document.body.appendChild(layer);

  const potRect = potEl.getBoundingClientRect();
  const targetRect = targetBox.getBoundingClientRect();
  const startX = potRect.left + potRect.width / 2;
  const startY = potRect.top + potRect.height / 2;
  const endX = targetRect.left + targetRect.width * 0.62;
  const endY = targetRect.top + targetRect.height / 2;

  const coinCount = 12;
  const staggerMs = 52;
  const flightMs = 680;
  let maxFinishMs = 0;

  for (let i = 0; i < coinCount; i++) {
    const coin = document.createElement("span");
    coin.className = "ludo-flying-coin";
    coin.textContent = "৳";
    const jitterX = (Math.random() - 0.5) * 44;
    const jitterY = (Math.random() - 0.5) * 26;
    const x0 = startX + jitterX;
    const y0 = startY + jitterY;
    const dx = endX - x0;
    const dy = endY - y0;
    const delay = 140 + i * staggerMs;
    maxFinishMs = Math.max(maxFinishMs, delay + flightMs);

    coin.style.left = `${x0}px`;
    coin.style.top = `${y0}px`;
    layer.appendChild(coin);

    const midX = dx * 0.42 + (i % 2 === 0 ? -36 : 36);
    const midY = dy * 0.36 - 48;

    coin.animate(
      [
        { transform: "translate(-50%, -50%) scale(0.45) rotate(-18deg)", opacity: 0 },
        { transform: "translate(-50%, -50%) scale(1.14) rotate(0deg)", opacity: 1, offset: 0.16 },
        { transform: `translate(calc(-50% + ${midX}px), calc(-50% + ${midY}px)) scale(1.02) rotate(160deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.32) rotate(320deg)`, opacity: 0 }
      ],
      {
        duration: flightMs,
        delay,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        fill: "forwards"
      }
    );

    if (i % 2 === 0) {
      setTimeout(() => playLudoSfx("coin", { index: i }), delay + flightMs - 110);
    }
  }

  setTimeout(() => {
    potEl.classList.add("is-drained");
    animateTopBalanceCountUp(fromBal, targetBal, Math.max(480, coinCount * staggerMs + 160));
  }, 140 + flightMs - 160);

  setTimeout(() => {
    layer.remove();
  }, maxFinishMs + 120);
}

export function renderLudoView() {
  if (!ctxRef) return;
  updateTopBar();
  const stage = document.getElementById("ludoMainStage");
  if (!stage) return;

  const { state, helpers } = ctxRef;
  const esc = getEsc();
  const ludoSection = document.getElementById("view-ludo");
  const isPlayingActive = ludoState.screen === "playing" && Boolean(ludoState.matchData);
  ludoSection?.classList.toggle("is-match-playing", isPlayingActive);

  if (ludoState.screen !== "playing") {
    ludoState.boardHtmlCacheMatchId = "";
    ludoState.cornerMenuOpen = false;
  }
  if (ludoState.screen !== "finished") {
    ludoState.resultHtmlCacheMatchId = "";
  }

  if (ludoState.screen === "reconnecting") {
    stage.innerHTML = `
      <div class="ludo-reconnect-card">
        <div class="ludo-spinner" aria-hidden="true"></div>
        <h3 style="margin:0 0 6px;font-size:18px;color:var(--text-primary);">Reconnecting...</h3>
        <p style="margin:0;font-size:13px;color:var(--text-secondary);">আপনার চলমান লুডু ম্যাচে পুনরায় সংযুক্ত করা হচ্ছে। অনুগ্রহ করে অপেক্ষা করুন...</p>
      </div>
    `;
    return;
  }

  if (ludoState.screen === "matching") {
    const tier = ludoState.searchingTier || ludoState.matchData || {};
    const m = ludoState.matchData;
    const isMatched = Boolean(m && m.status === "staking");
    const amP1 = isMatched && m.p1Uid === state.user?.uid;
    const oppName = isMatched ? (amP1 ? m.p2Name : m.p1Name) : "অপেক্ষমাণ...";
    const oppPhoto = isMatched ? (amP1 ? m.p2Photo : m.p1Photo) : "";
    const oppAvatarId = isMatched ? (amP1 ? m.p2AvatarId : m.p1AvatarId) : "initial";
    const remSec = Math.max(0, Math.ceil((ludoState.queueExpiresAtMs - Date.now()) / 1000));

    const oppUid = isMatched ? (amP1 ? m.p2Uid : m.p1Uid) : "";
    const myMmLvl = getLudoPrimeLevel(state.user?.uid || "", state.profile);
    const oppMmLvl = isMatched ? getLudoPrimeLevel(oppUid) : 0;

    stage.innerHTML = `
      <div class="ludo-matchmaking-card">
        <div class="ludo-mm-tier-line">${esc(tier.name || tier.tierName || "Ludo")} · Bet ৳${Number(tier.betAmount || 0)} · Win ৳${Number(tier.winAmount || 0)} · <span class="ludo-mm-ver">${LUDO_BUILD_VERSION}</span></div>
        <div class="ludo-mm-vs-row">
          <div class="ludo-mm-player">
            <div class="avatar-prime-wrap${myMmLvl >= 10 ? " has-prime10-frame" : ""}">
              <div class="ludo-mm-avatar">${renderMiniAvatar(state.profile || { name: "You" })}</div>
              ${renderLudoPrime10FrameHtml(state.user?.uid || "", state.profile)}
            </div>
            <span class="ludo-mm-pname">${esc(state.profile?.name || "You")}</span>
          </div>

          <div class="ludo-mm-countdown-ring${remSec <= 10 && !isMatched ? " is-urgent" : ""}">
            <strong id="ludoMmCountdownSec" class="ludo-mm-countdown-sec">${isMatched ? "✓" : remSec}</strong>
            <span class="ludo-mm-countdown-lbl">${isMatched ? "Match" : "sec"}</span>
          </div>

          <div class="ludo-mm-player">
            <div class="avatar-prime-wrap${oppMmLvl >= 10 ? " has-prime10-frame" : ""}">
              <div class="ludo-mm-avatar${isMatched ? "" : " is-mystery"}">
                ${isMatched ? renderMiniAvatar({ name: oppName, photoURL: oppPhoto, avatarId: oppAvatarId }) : "?"}
              </div>
              ${isMatched ? renderLudoPrime10FrameHtml(oppUid) : ""}
            </div>
            <span class="ludo-mm-pname">${esc(oppName)}</span>
          </div>
        </div>
        <p id="ludoMmStatusMsg" class="ludo-mm-status-msg">
          ${isMatched
            ? `প্রতিপক্ষ পাওয়া গেছে! ৳${Number(tier.betAmount || 0)} বেট কেটে বোর্ড চালু হচ্ছে...`
            : esc(ludoState.mmStatusMsg || "একই টিয়ারে প্রতিপক্ষ খোঁজা হচ্ছে...")}
        </p>
        <div id="ludoMmUrgentErrHost">${renderUrgentMmErrorHtml()}</div>
        ${isMatched ? "" : `<button type="button" id="ludoCancelQueueBtn" class="btn btn-secondary btn-sm">বাতিল করুন</button>`}
      </div>
    `;
    if (isMatched && oppUid) hydrateLudoPrimeFrames([oppUid]);
    return;
  }

  if (ludoState.screen === "playing" && ludoState.matchData) {
    const m = ludoState.matchData;
    const amP1 = m.p1Uid === state.user?.uid;
    const myKey = amP1 ? "p1" : "p2";
    const oppKey = amP1 ? "p2" : "p1";
    const isFlipped = !amP1;
    const isMyTurn = m.turnUid === state.user?.uid;

    const myName = String((amP1 ? m.p1Name : m.p2Name) || state.profile?.username || state.profile?.name || "You").trim();
    const myPhoto = amP1 ? m.p1Photo : m.p2Photo;
    const myAvatarId = amP1 ? m.p1AvatarId : m.p2AvatarId;
    const oppName = String((amP1 ? m.p2Name : m.p1Name) || "Opponent").trim();
    const oppPhoto = amP1 ? m.p2Photo : m.p1Photo;
    const oppAvatarId = amP1 ? m.p2AvatarId : m.p1AvatarId;

    const myColorClass = myKey === "p1" ? "is-p1" : "is-p2";
    const oppColorClass = oppKey === "p1" ? "is-p1" : "is-p2";
    const oppOffline = Date.now() - Number(m[`${oppKey}LastSeenMs`] || m.updatedAtMs || 0) > 18000;
    const winFmt = Number(m.winAmount || 0).toLocaleString("en-US");

    const myUid = amP1 ? m.p1Uid : m.p2Uid;
    const oppUid = amP1 ? m.p2Uid : m.p1Uid;
    const myPrimeLvl = getLudoPrimeLevel(myUid, state.profile);
    const oppPrimeLvl = getLudoPrimeLevel(oppUid);

    if (ludoState.boardHtmlCacheMatchId !== m.id || !document.getElementById("ludoBoardGrid")) {
      ludoState.boardHtmlCacheMatchId = m.id;
      stage.innerHTML = `
        <div class="ludo-arena-wrap">
          <!-- Clean Compact Top Area: Left Player Avatar, Center Total Winning Prize ONLY, Right Opponent Avatar + Corner Menu Arrow -->
          <div class="ludo-match-top-bar">
            <div id="ludoMyHud" class="ludo-corner-player is-left${isMyTurn ? " is-turn" : ""}">
              <div id="ludoMyAvatarRing" class="ludo-corner-avatar-ring ${myColorClass}${myPrimeLvl >= 10 ? " has-prime10-frame" : ""}">
                <div class="ludo-corner-avatar">${renderMiniAvatar({ name: myName, photoURL: myPhoto, avatarId: myAvatarId })}</div>
                ${renderLudoPrime10FrameHtml(myUid, state.profile)}
                <span class="ludo-corner-color-dot ${myColorClass}" aria-hidden="true"></span>
                <span id="ludoMyTurnSec" class="ludo-corner-turn-sec tabular"></span>
              </div>
              <span class="ludo-corner-uname" data-i18n-skip="true" title="${esc(myName)}">${esc(myName)}</span>
            </div>

            <div class="ludo-top-prize" aria-label="উইনিং প্রাইজ">
              <span class="ludo-top-prize-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/>
                  <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/>
                  <path d="M4 22h16"/>
                  <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/>
                  <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/>
                  <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>
                </svg>
              </span>
              <div class="ludo-top-prize-copy">
                <span class="ludo-top-prize-lbl">উইনিং প্রাইজ</span>
                <strong class="ludo-top-prize-val tabular">৳${winFmt}</strong>
              </div>
            </div>

            <div class="ludo-corner-right-group">
              <div id="ludoOppHud" class="ludo-corner-player is-right${!isMyTurn ? " is-turn" : ""}">
                <div id="ludoOppAvatarRing" class="ludo-corner-avatar-ring ${oppColorClass}${oppPrimeLvl >= 10 ? " has-prime10-frame" : ""}">
                  <div class="ludo-corner-avatar">${renderMiniAvatar({ name: oppName, photoURL: oppPhoto, avatarId: oppAvatarId })}</div>
                  ${renderLudoPrime10FrameHtml(oppUid)}
                  <span class="ludo-corner-color-dot ${oppColorClass}" aria-hidden="true"></span>
                  <span id="ludoOppOfflineDot" class="ludo-corner-offline-dot${oppOffline ? " is-visible" : ""}" title="Disconnected" aria-hidden="true"></span>
                  <span id="ludoOppTurnSec" class="ludo-corner-turn-sec tabular"></span>
                </div>
                <span class="ludo-corner-uname" data-i18n-skip="true" title="${esc(oppName)}">${esc(oppName)}</span>
              </div>

              <div class="ludo-corner-menu-wrap">
                <button type="button" id="ludoCornerMenuBtn" class="ludo-corner-menu-btn" aria-haspopup="menu" aria-expanded="false" aria-label="ম্যাচের অপশন">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <polyline points="6 9 12 15 18 9"/>
                  </svg>
                </button>
                <div id="ludoCornerPopover" class="ludo-corner-popover hidden" role="menu">
                  <button type="button" id="ludoMenuLeaveBtn" class="ludo-popover-item is-danger" role="menuitem">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
                      <polyline points="16 17 21 12 16 7"/>
                      <line x1="21" y1="12" x2="9" y2="12"/>
                    </svg>
                    <span>Leave</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- 15x15 Interactive Board -->
          <div class="ludo-board-frame">
            <div id="ludoBoardGrid" class="ludo-board-grid">
              ${buildBoardStaticGridHtml(isFlipped)}
            </div>
          </div>

          <!-- Centered Dice Dock Directly Below the Board -->
          <div class="ludo-dice-dock">
            <button type="button" id="ludoDiceRollBtn" class="ludo-dice-btn">
              <span id="ludoDiceCube" class="ludo-dice-cube"></span>
              <span id="ludoDiceBtnLabel" class="ludo-dice-btn-label"></span>
            </button>
            <div id="ludoTurnHint" class="ludo-turn-hint"></div>
          </div>

          <!-- Step 2: Large Confirmation Modal for Leaving Match -->
          <div id="ludoLeaveModalOverlay" class="ludo-leave-modal-overlay hidden" role="dialog" aria-modal="true" aria-labelledby="ludoLeaveModalTitle">
            <div class="ludo-leave-modal-card">
              <div class="ludo-leave-modal-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
                  <line x1="12" y1="9" x2="12" y2="13"/>
                  <line x1="12" y1="17" x2="12.01" y2="17"/>
                </svg>
              </div>
              <h3 id="ludoLeaveModalTitle" class="ludo-leave-modal-title">ম্যাচ Leave করবেন?</h3>
              <p class="ludo-leave-modal-desc">এখন Leave করলে আপনি হেরে যাবেন, আপনার বেট ৳${Number(m.betAmount || 0)} কাটা থাকবে এবং প্রতিপক্ষ বিজয়ী হবে।</p>
              <div class="ludo-leave-modal-actions">
                <button type="button" id="ludoLeaveCancelBtn" class="btn btn-secondary ludo-leave-modal-btn">বাতিল করুন</button>
                <button type="button" id="ludoLeaveConfirmBtn" class="btn btn-danger ludo-leave-modal-btn">Leave</button>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    // In-place smooth HUD & token state updates (zero board rebuild flicker)
    document.getElementById("ludoOppHud")?.classList.toggle("is-turn", !isMyTurn);
    document.getElementById("ludoMyHud")?.classList.toggle("is-turn", isMyTurn);
    document.getElementById("ludoOppOfflineDot")?.classList.toggle("is-visible", oppOffline);

    const diceLblEl = document.getElementById("ludoDiceBtnLabel");
    if (diceLblEl) {
      diceLblEl.textContent = isMyTurn
        ? (m.turnPhase === "roll" ? "Roll" : `Rolled ${Number(m.diceValue || 0)}`)
        : "Wait";
    }
    const hintEl = document.getElementById("ludoTurnHint");
    if (hintEl) {
      hintEl.textContent = ludoState.lastTurnMsg || (isMyTurn ? "আপনার চাল।" : "প্রতিপক্ষের চালের অপেক্ষায়...");
    }

    const menuBtn = document.getElementById("ludoCornerMenuBtn");
    const popoverEl = document.getElementById("ludoCornerPopover");
    if (menuBtn) {
      menuBtn.classList.toggle("is-open", ludoState.cornerMenuOpen);
      menuBtn.setAttribute("aria-expanded", ludoState.cornerMenuOpen ? "true" : "false");
    }
    if (popoverEl) {
      popoverEl.classList.toggle("hidden", !ludoState.cornerMenuOpen);
    }

    document.getElementById("ludoLeaveModalOverlay")?.classList.toggle("hidden", !ludoState.leaveConfirmOpen);

    renderDiceControlState();
    renderTokensOnBoard(m, myKey, isFlipped);
    hydrateLudoPrimeFrames([myUid, oppUid]);
    return;
  }

  if (ludoState.screen === "finished" && ludoState.matchData) {
    const m = ludoState.matchData;
    const isWin = m.winnerUid === state.user?.uid;
    const winnerName = m.winnerUid === m.p1Uid ? m.p1Name : m.p2Name;
    const winnerPhoto = m.winnerUid === m.p1Uid ? m.p1Photo : m.p2Photo;
    const winnerAvatarId = m.winnerUid === m.p1Uid ? m.p1AvatarId : m.p2AvatarId;
    const reasonText = m.finishReason === "leave"
      ? (isWin ? "প্রতিপক্ষ ম্যাচ থেকে Leave করায় আপনি জিতেছেন!" : "আপনি ম্যাচ থেকে Leave করেছেন।")
      : (isWin ? "সব ৪টি টোকেন হোমে পৌঁছে দিয়ে আপনি জিতেছেন!" : `${winnerName} সব টোকেন হোমে পৌঁছে দিয়ে জিতেছে।`);
    const payoutStatusText = isWin
      ? (m.payoutClaimed ? "Winning Balance-এ যুক্ত হয়েছে ✓" : "Winning Balance-এ যুক্ত হচ্ছে...")
      : "হারানো বেট ফেরতযোগ্য নয়।";

    if (ludoState.resultHtmlCacheMatchId !== m.id || !document.getElementById("ludoResultCard")) {
      ludoState.resultHtmlCacheMatchId = m.id;
      stage.innerHTML = `
        <div id="ludoResultCard" class="ludo-result-card ${isWin ? "is-win" : "is-lose"}">
          <div class="ludo-result-headline ${isWin ? "is-win" : "is-lose"}" data-i18n-skip="true">
            ${isWin ? "YOU WIN" : "YOU LOSE"}
          </div>
          <p class="ludo-result-sub">${isWin ? "অভিনন্দন! ম্যাচ বিজয়" : "পরবর্তী ম্যাচে আবার চেষ্টা করুন"}</p>

          <div class="avatar-prime-wrap${getLudoPrimeLevel(m.winnerUid, isWin ? state.profile : null) >= 10 ? " has-prime10-frame" : ""}" style="margin:0 auto 12px;">
            <div class="ludo-mm-avatar ludo-result-avatar${isWin ? " is-win" : " is-lose"}" style="margin:0;">
              ${renderMiniAvatar({ name: winnerName, photoURL: winnerPhoto, avatarId: winnerAvatarId })}
            </div>
            ${renderLudoPrime10FrameHtml(m.winnerUid, isWin ? state.profile : null)}
          </div>

          <div id="ludoResultPot" class="ludo-result-pot ${isWin ? "is-win" : "is-lose"}">
            <span class="ludo-result-pot-lbl">${isWin ? "Center Prize Pool" : "Match Entry"}</span>
            <div class="ludo-result-amount tabular ${isWin ? "is-win" : "is-loss"}">
              ${isWin ? `+৳${Number(m.winAmount || 0).toLocaleString("en-US")}` : `-৳${Number(m.betAmount || 0).toLocaleString("en-US")}`}
            </div>
          </div>

          <p class="row-sub" style="margin:0 0 6px;">${esc(reasonText)}</p>
          <p id="ludoResultPayoutStatus" class="row-sub" style="margin:0 0 16px;">${payoutStatusText}</p>
          <button type="button" id="ludoBackToLobbyBtn" class="btn btn-primary btn-full">লুডু লবিতে ফিরুন</button>
        </div>
      `;
      if (m.winnerUid) hydrateLudoPrimeFrames([m.winnerUid]);

      if (isWin && !ludoState.winFlightTriggeredMatchIds.has(m.id)) {
        ludoState.winFlightTriggeredMatchIds.add(m.id);
        playLudoSfx("win");
        requestAnimationFrame(() => launchWinCoinFlightAnimation(m));
      } else if (!isWin) {
        playLudoSfx("lose");
      }
    } else {
      const statusEl = document.getElementById("ludoResultPayoutStatus");
      if (statusEl) statusEl.textContent = payoutStatusText;
    }
    return;
  }

  // Default: Lobby (Ordered Legend at top -> Newbie at bottom; opens scrolled to Newbie at bottom)
  const ascendingTiers = getConfiguredLudoTiers(state.appConfig).filter((t) => t.active !== false);
  const tiers = [...ascendingTiers].reverse();
  const isEnabled = state.appConfig?.ludoEnabled !== false;
  const commPct = getLudoCommissionPercent(state.appConfig);

  if (state.activeView !== "ludo") {
    ludoState.needsLobbyScrollToBottom = true;
    return;
  }

  if (!isEnabled) {
    stage.dataset.lobbySig = "disabled";
    stage.innerHTML = `
      <div class="diamond-unavailable-box" style="margin:auto 0;">
        <h3>লুডু গেম সাময়িকভাবে বন্ধ আছে</h3>
        <p>অ্যাডমিন সাময়িকভাবে লুডু ম্যাচ চালু বন্ধ রেখেছেন। কিছুক্ষণ পর আবার চেষ্টা করুন।</p>
      </div>
    `;
    return;
  }

  const getTierThemeKey = (tier, idx, total) => {
    const known = ["newbie", "rookie", "primary", "master", "epic", "lord", "king", "legend"];
    const idLower = String(tier.id || "").toLowerCase();
    const nameLower = String(tier.name || "").toLowerCase();
    for (const k of known) {
      if (idLower.includes(k) || nameLower.includes(k)) return k;
    }
    const fallbackOrder = [...known].reverse();
    return fallbackOrder[Math.min(fallbackOrder.length - 1, Math.floor((idx / Math.max(1, total)) * fallbackOrder.length))];
  };

  const renderTakaStackSvg = () => `
    <svg class="ludo-card-taka-svg" viewBox="0 0 64 56" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="takaGoldTop" x1="10" y1="6" x2="54" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#fef08a"/>
          <stop offset="50%" stop-color="#f59e0b"/>
          <stop offset="100%" stop-color="#b45309"/>
        </linearGradient>
        <linearGradient id="takaSideRim" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#92400e"/>
          <stop offset="50%" stop-color="#fbbf24"/>
          <stop offset="100%" stop-color="#78350f"/>
        </linearGradient>
      </defs>
      <!-- Back stack -->
      <ellipse cx="22" cy="42" rx="16" ry="6.5" fill="url(#takaSideRim)"/>
      <path d="M6 36 v6 c0 3.6 7.2 6.5 16 6.5 s16-2.9 16-6.5 v-6 Z" fill="url(#takaSideRim)"/>
      <ellipse cx="22" cy="36" rx="16" ry="6.5" fill="url(#takaGoldTop)" stroke="#fef3c7" stroke-width="0.9"/>
      <path d="M6 29 v6 c0 3.6 7.2 6.5 16 6.5 s16-2.9 16-6.5 v-6 Z" fill="url(#takaSideRim)"/>
      <ellipse cx="22" cy="29" rx="16" ry="6.5" fill="url(#takaGoldTop)" stroke="#fef3c7" stroke-width="0.9"/>
      <path d="M6 22 v6 c0 3.6 7.2 6.5 16 6.5 s16-2.9 16-6.5 v-6 Z" fill="url(#takaSideRim)"/>
      <ellipse cx="22" cy="22" rx="16" ry="6.5" fill="url(#takaGoldTop)" stroke="#fef3c7" stroke-width="0.9"/>
      <path d="M6 15 v6 c0 3.6 7.2 6.5 16 6.5 s16-2.9 16-6.5 v-6 Z" fill="url(#takaSideRim)"/>
      <ellipse cx="22" cy="15" rx="16" ry="6.5" fill="url(#takaGoldTop)" stroke="#fef3c7" stroke-width="1"/>
      <!-- Front standing Taka coin -->
      <circle cx="42" cy="34" r="15.5" fill="url(#takaSideRim)" stroke="#fef3c7" stroke-width="1.2"/>
      <circle cx="42" cy="34" r="12.5" fill="url(#takaGoldTop)" stroke="#78350f" stroke-width="1"/>
      <text x="42" y="39.5" text-anchor="middle" fill="#451a03" font-family="Outfit, sans-serif" font-size="16" font-weight="900">৳</text>
    </svg>
  `;

  const lobbySig = `${commPct}|${JSON.stringify(tiers)}`;
  if (stage.dataset.lobbySig !== lobbySig || !stage.querySelector(".ludo-tiers-tower")) {
    stage.dataset.lobbySig = lobbySig;
    stage.innerHTML = `
      <div class="ludo-lobby-intro">
        <div>
          <h2 class="ludo-lobby-heading">1v1 Ludo Match Tiers</h2>
          <p class="ludo-lobby-sub">নিচে টেনে উপরের বড় ম্যাচ দেখুন · যেকোনো কার্ডে ট্যাপ করুন</p>
        </div>
        <span class="ludo-lobby-fee tabular">ফি ${commPct}%</span>
      </div>

      <div class="ludo-tiers-tower">
        ${tiers.length === 0 ? `<p class="empty-msg">কোনো সক্রিয় টিয়ার পাওয়া যায়নি।</p>` : tiers.map((t, idx) => {
          const themeKey = getTierThemeKey(t, idx, tiers.length);
          const betFmt = Number(t.betAmount).toLocaleString("en-US");
          const winFmt = Number(t.winAmount).toLocaleString("en-US");
          return `
            <button type="button" class="ludo-tier-card is-tier-${esc(themeKey)}" data-ludo-tier-id="${esc(t.id)}">
              <span class="ludo-tier-crest">
                <span class="ludo-tier-crest-inner">${esc(t.name)}</span>
              </span>
              <div class="ludo-tier-face">
                <span class="ludo-tier-corners" aria-hidden="true"></span>
                <div class="ludo-tier-win-bar">
                  <div class="ludo-tier-taka-art">${renderTakaStackSvg()}</div>
                  <div class="ludo-tier-win-copy">
                    <span class="ludo-tier-bar-lbl">Win</span>
                    <strong class="ludo-tier-win-val tabular">৳${winFmt}</strong>
                  </div>
                </div>
                <div class="ludo-tier-bet-bar">
                  <span class="ludo-tier-bet-lbl">Bet</span>
                  <strong class="ludo-tier-bet-val tabular">৳${betFmt}</strong>
                </div>
                <div class="ludo-tier-footer-strip">
                  <span class="ludo-tier-rivet" aria-hidden="true"></span>
                  <span class="ludo-tier-footer-txt">1v1 Real-Time · Instant</span>
                  <span class="ludo-tier-rivet" aria-hidden="true"></span>
                </div>
              </div>
            </button>
          `;
        }).join("")}
      </div>
    `;
  }

  if (ludoState.needsLobbyScrollToBottom && stage.clientHeight > 0) {
    ludoState.needsLobbyScrollToBottom = false;
    stage.scrollTop = stage.scrollHeight;
    requestAnimationFrame(() => {
      if (ludoState.screen === "lobby" && state.activeView === "ludo") {
        stage.scrollTop = stage.scrollHeight;
      }
    });
  }
  void helpers;
}

export function initLudoModule(context) {
  ctxRef = context;

  const stage = document.getElementById("ludoMainStage");
  const exitBtn = document.getElementById("ludoExitBackBtn");
  const topProfile = document.getElementById("ludoTopProfile");
  const ludoSection = document.getElementById("view-ludo");

  ludoSection?.addEventListener("pointerdown", () => {
    ensureLudoAudioCtx();
  }, { passive: true });

  // Card touch/pointer color-shift press feedback + desktop mouse drag-to-scroll
  if (stage) {
    let dragActive = false;
    let dragStartY = 0;
    let dragStartScroll = 0;
    let didDragMove = false;
    let pressStartY = 0;
    let pressedCardEl = null;

    const clearPressedCard = () => {
      if (pressedCardEl) {
        pressedCardEl.classList.remove("is-pressed");
        pressedCardEl = null;
      }
    };

    stage.addEventListener("pointerdown", (e) => {
      const card = e.target.closest(".ludo-tier-card");
      if (card) {
        clearPressedCard();
        pressStartY = e.clientY;
        pressedCardEl = card;
        card.classList.add("is-pressed");
      }
      if (e.pointerType !== "mouse" || e.button !== 0 || ludoState.screen !== "lobby") return;
      dragActive = true;
      didDragMove = false;
      dragStartY = e.clientY;
      dragStartScroll = stage.scrollTop;
    });

    window.addEventListener("pointermove", (e) => {
      if (pressedCardEl && Math.abs(e.clientY - pressStartY) > 10) {
        clearPressedCard();
      }
      if (!dragActive) return;
      const dy = e.clientY - dragStartY;
      if (Math.abs(dy) > 6) {
        clearPressedCard();
        didDragMove = true;
        stage.classList.add("is-dragging-scroll");
        stage.scrollTop = dragStartScroll - dy;
      }
    });

    const endDrag = () => {
      clearPressedCard();
      if (!dragActive) return;
      dragActive = false;
      stage.classList.remove("is-dragging-scroll");
      if (didDragMove) {
        ludoState.suppressNextTapClick = true;
        setTimeout(() => {
          ludoState.suppressNextTapClick = false;
        }, 80);
      }
    };
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
  }

  topProfile?.addEventListener("click", () => {
    playLudoSfx("tap");
    if (!ctxRef.state.user) {
      ctxRef.helpers.openAuthModal("login");
    }
  });

  exitBtn?.addEventListener("click", () => {
    playLudoSfx("tap");
    if (ludoState.screen === "matching") {
      cancelMatchmaking("ম্যাচমেকিং বাতিল করা হয়েছে।");
      return;
    }
    if (ludoState.screen === "playing" && ludoState.matchData?.status === "active") {
      ludoState.leaveConfirmOpen = true;
      renderLudoView();
      return;
    }
    if (ludoState.screen === "finished") {
      startLobbyView();
      return;
    }
    ludoState.needsLobbyScrollToBottom = true;
    ctxRef.helpers.navigateTo("others");
  });

  stage?.addEventListener("click", (e) => {
    if (ludoState.suppressNextTapClick) return;

    const tierBtn = e.target.closest("[data-ludo-tier-id]");
    if (tierBtn) {
      playLudoSfx("select");
      const tiers = getConfiguredLudoTiers(ctxRef.state.appConfig);
      const found = tiers.find((t) => t.id === tierBtn.dataset.ludoTierId);
      if (found) startTierMatchmaking(found);
      return;
    }

    if (e.target.closest("#ludoCancelQueueBtn")) {
      playLudoSfx("tap");
      cancelMatchmaking("ম্যাচমেকিং বাতিল করা হয়েছে।");
      return;
    }

    if (e.target.closest("#ludoCopyDiagBtn")) {
      playLudoSfx("tap");
      const r = ludoState.mmErrorReport;
      if (r) {
        const text = `${r.title}\nকোথায় আটকাচ্ছে: ${r.stage}\nআসল কারণ: ${r.cause}\nকরণীয়: ${r.action}\n${r.tech}`;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text)
            .then(() => ctxRef.helpers.showToast("রিপোর্ট কপি হয়েছে!", "success"))
            .catch(() => ctxRef.helpers.showToast(text, "error"));
        } else {
          ctxRef.helpers.showToast("স্ক্রিনশট নিয়ে পাঠিয়ে দিন।", "info");
        }
      }
      return;
    }

    if (e.target.closest("#ludoDiceRollBtn")) {
      handleDiceRoll();
      return;
    }

    const tokenBtn = e.target.closest("[data-ludo-token-idx]");
    if (tokenBtn && tokenBtn.dataset.ludoTokenIdx !== "") {
      handleTokenMove(Number(tokenBtn.dataset.ludoTokenIdx));
      return;
    }

    if (e.target.closest("#ludoCornerMenuBtn")) {
      playLudoSfx("tap");
      ludoState.cornerMenuOpen = !ludoState.cornerMenuOpen;
      renderLudoView();
      return;
    }

    if (e.target.closest("#ludoMenuLeaveBtn")) {
      playLudoSfx("tap");
      ludoState.cornerMenuOpen = false;
      ludoState.leaveConfirmOpen = true;
      renderLudoView();
      return;
    }

    if (e.target.closest("#ludoLeaveCancelBtn") || e.target.id === "ludoLeaveModalOverlay") {
      playLudoSfx("tap");
      ludoState.leaveConfirmOpen = false;
      renderLudoView();
      return;
    }

    if (e.target.closest("#ludoLeaveConfirmBtn")) {
      playLudoSfx("tap");
      confirmLeaveActiveMatch();
      return;
    }

    if (e.target.closest("#ludoBackToLobbyBtn")) {
      playLudoSfx("tap");
      startLobbyView();
    }
  });

  document.addEventListener("pointerdown", (e) => {
    if (ludoState.cornerMenuOpen && !e.target.closest(".ludo-corner-menu-wrap")) {
      ludoState.cornerMenuOpen = false;
      renderLudoView();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (ludoState.leaveConfirmOpen) {
      ludoState.leaveConfirmOpen = false;
      renderLudoView();
    } else if (ludoState.cornerMenuOpen) {
      ludoState.cornerMenuOpen = false;
      renderLudoView();
    }
  });

  window.addEventListener("online", () => {
    if (ctxRef?.state?.user) {
      checkAndResumeActiveLudoMatch();
    }
  });
}
