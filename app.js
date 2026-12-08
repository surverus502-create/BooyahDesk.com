// ============================================================================
// BooyahDesk - Main Application Logic (Pure Vanilla ES Module + Firebase v10 CDN)
// Domain: https://booyahdesk.com
// ============================================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  collection,
  doc,
  getDoc,
  getDocFromCache,
  getDocs,
  getDocFromServer,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  onSnapshot,
  runTransaction,
  writeBatch,
  serverTimestamp,
  increment,
  enableNetwork
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig, BRAND_CONFIG } from "./firebase-config.js";
import {
  getAppLang,
  setAppLang,
  t,
  translateText,
  applyDomLanguage,
  syncLangSwitchButtons,
  startLanguageObserver
} from "./i18n.js";
import {
  DEFAULT_LUDO_COMMISSION_PERCENT,
  DEFAULT_LUDO_TIERS,
  buildLudoTierMap,
  getConfiguredLudoTiers,
  getLudoCommissionPercent,
  cleanupLudoResources,
  checkAndResumeActiveLudoMatch,
  renderLudoView,
  initLudoModule
} from "./ludo.js";

// Initialize Firebase with classic XHR long-polling (useFetchStreams: false) + memoryLocalCache
// Prevents 10s WebChannel/fetch-stream timeouts behind mobile ISPs/proxies and eliminates IndexedDB target-ID collisions
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const fsDbId = firebaseConfig.firestoreDatabaseId || undefined;
let db;
try {
  db = initializeFirestore(
    app,
    {
      experimentalForceLongPolling: true,
      useFetchStreams: false,
      localCache: memoryLocalCache()
    },
    fsDbId
  );
} catch {
  db = fsDbId ? getFirestore(app, fsDbId) : getFirestore(app);
}
const googleProvider = new GoogleAuthProvider();

function isOfflineFirestoreErr(err) {
  const code = String(err?.code || "").toLowerCase();
  const msg = String(err?.message || "").toLowerCase();
  return code === "unavailable" || msg.includes("the client is offline") || msg.includes("could not reach cloud firestore");
}

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getDocWithFallback(docRef, retries = 3) {
  let lastErr = null;
  for (let i = 0; i < retries; i++) {
    try {
      return await getDoc(docRef);
    } catch (err) {
      lastErr = err;
      if (!isOfflineFirestoreErr(err)) throw err;
      try {
        const cached = await getDocFromCache(docRef);
        if (cached && cached.exists()) return cached;
      } catch {
        // Ignore cache miss
      }
      if (i < retries - 1) {
        await sleepMs(750 * (i + 1));
      }
    }
  }
  throw lastErr;
}

// Validate Firestore connection on startup with single clean retry if initial stream stalls
async function testFirestoreConnection(attempt = 0) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  try {
    await getDocFromServer(doc(db, "app_config", "public"));
  } catch (err) {
    if (isOfflineFirestoreErr(err)) {
      if (attempt < 1 && (typeof navigator === "undefined" || navigator.onLine !== false)) {
        await sleepMs(1500);
        return testFirestoreConnection(attempt + 1);
      }
      if (typeof navigator === "undefined" || navigator.onLine !== false) {
        console.warn("Firestore connection delayed on startup; operating with cache until connected.");
      }
    }
  }
}
testFirestoreConnection();

let targetCollisionRecoveryTimer = null;

function isTargetIdCollisionErr(err) {
  const code = String(err?.code || "").toLowerCase();
  const msg = String(err?.message || "").toLowerCase();
  return code === "already-exists" || msg.includes("target id already exists");
}

function handleFirestoreError(error, operationType, path) {
  if (isOfflineFirestoreErr(error)) {
    console.warn(`Firestore offline retry (${operationType} ${path || ""}):`, error?.message || error);
    return;
  }
  if (isTargetIdCollisionErr(error)) {
    console.warn(`Firestore stream target collision (${operationType} ${path || ""}); recovering listeners.`);
    if (!targetCollisionRecoveryTimer) {
      targetCollisionRecoveryTimer = setTimeout(() => {
        targetCollisionRecoveryTimer = null;
        if (typeof attachPublicListeners === "function") attachPublicListeners();
        if (state?.user && typeof attachUserListeners === "function") attachUserListeners(state.user);
      }, 600);
    }
    return;
  }
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: auth.currentUser?.uid || null,
      email: auth.currentUser?.email || null,
      emailVerified: auth.currentUser?.emailVerified || false,
      isAnonymous: auth.currentUser?.isAnonymous || false,
      tenantId: auth.currentUser?.tenantId || null,
      providerInfo: auth.currentUser?.providerData?.map((p) => ({
        providerId: p.providerId,
        email: p.email
      })) || []
    }
  };
  console.error("Firestore Error:", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// ============================================================================
// Default Configuration & Starter Data
// ============================================================================
const DEFAULT_APP_CONFIG = {
  brandName: BRAND_CONFIG.brandName,
  appLogoUrl: "",
  maintenanceMode: false,
  maintenanceMessage: "সিস্টেম আরও উন্নত করার জন্য সাময়িক মেইনটেন্যান্স চলছে। কিছুক্ষণ পর আবার চেষ্টা করুন।",
  banners: [
    {
      id: "b1",
      imageUrl: "./hero-arena.jpg",
      title: "BooyahDesk মেগা টুর্নামেন্ট ২০২৬",
      subtitle: "প্রতিদিন BR, Lone Wolf ও Clash Squad খেলে জিতে নিন নগদ পুরস্কার!",
      linkTab: "matches"
    },
    {
      id: "b2",
      imageUrl: "./cat-cs.jpg",
      title: "ক্ল্যাশ স্কোয়াড ৪ বনাম ৪ চ্যালেঞ্জ",
      subtitle: "আপনার স্কোয়াড নিয়ে জয়েন করুন এবং প্রতি ম্যাচে ইনস্ট্যান্ট প্রাইজ জিতুন।",
      linkTab: "matches"
    }
  ],
  notice: {
    active: true,
    category: "urgent",
    text: "স্বাগতম BooyahDesk-এ! ম্যাচে জয়েন করার আগে Rules ভালোভাবে পড়ে নিন। হ্যাক বা টিমিং করলে অ্যাকাউন্ট স্থায়ীভাবে ব্যান করা হবে।"
  },
  popups: [
    {
      id: "p1",
      badge: "ঘোষণা",
      title: "ম্যাচ এর আগে Rules পড়ে নিন",
      message: "ম্যাচে জয়েন করার আগে সব নিয়ম পড়ুন।\nহ্যাক বা চিটিং করা সম্পূর্ণ নিষেধ।\nসততার সাথে খেলুন এবং মজা নিন।",
      imageUrl: "./popup-rules.jpg",
      ctaText: "ম্যাচ দেখুন",
      ctaTab: "matches",
      active: true,
      order: 1
    },
    {
      id: "p2",
      badge: "ওয়ালেট আপডেট",
      title: "bKash, Nagad ও Rocket-এ দ্রুত পেমেন্ট",
      message: "ডিপোজিট করার সময় সঠিক ১১ ডিজিটের মোবাইল নম্বর ও TrxID দিন।\nম্যাচ জেতার পর Winning Balance থেকে সরাসরি উইথড্র করতে পারবেন।",
      imageUrl: "./hero-arena.jpg",
      ctaText: "ওয়ালেট দেখুন",
      ctaTab: "wallet",
      active: true,
      order: 2
    }
  ],
  paymentMethods: {
    bkash: { number: "01700000000", type: "Personal", active: true },
    nagad: { number: "01800000000", type: "Personal", active: true },
    rocket: { number: "01900000000", type: "Personal", active: true }
  },
  limits: {
    minDeposit: 20,
    maxDeposit: 25000,
    minWithdraw: 50,
    maxWithdraw: 25000,
    maxWithdrawPerDay: 2,
    withdrawTimeEnabled: false,
    withdrawStartTime: "09:00",
    withdrawEndTime: "22:00",
    customChallengeCommissionPercent: 10,
    dailyBonusEnabled: true,
    dailyBonusAmount: 5,
    dailyBonusCooldownHours: 20,
    referralBonusAmount: 15
  },
  quests: [
    { id: "dq_play3", cycle: "daily", type: "matches_played", target: 3, reward: 5, title: "আজ ৩টি ম্যাচ খেলুন", desc: "যেকোনো ৩টি ম্যাচ খেললে ৳৫ বোনাস" },
    { id: "dq_squad_win1", cycle: "daily", type: "squad_wins", target: 1, reward: 10, title: "১টি স্কোয়াড ম্যাচ জিতুন", desc: "Squad ম্যাচে ১টি জয় পেলে ৳১০ বোনাস" },
    { id: "wq_refer1", cycle: "weekly", type: "referrals", target: 1, reward: 15, title: "সাপ্তাহিক রেফার ডাবল বোনাস", desc: "১ জন বন্ধু রেফার করলে অতিরিক্ত ৳১৫ বোনাস" },
    { id: "wq_kills10", cycle: "weekly", type: "kills", target: 10, reward: 20, title: "সাপ্তাহিক ১০ কিল চ্যালেঞ্জ", desc: "এই সপ্তাহে ১০টি কিল করলে ৳২০ বোনাস" }
  ],
  socialLinks: {
    whatsapp: "https://wa.me/8801700000000",
    facebook: "https://facebook.com",
    youtube: "https://youtube.com",
    instagram: "https://instagram.com",
    telegram: "https://t.me",
    tiktok: "",
    twitter: "",
    discord: "",
    privacyPolicyText:
      "BooyahDesk-এ অংশগ্রহণকারী সকল প্লেয়ারের তথ্য সুরক্ষিত রাখা হয়। কোনো প্রকার হ্যাক, ফাইল ইউজ, এমুলেটর (অনুমোদিত না হলে) বা ফেক TrxID ব্যবহার করলে অ্যাকাউন্ট ব্যান ও ব্যালেন্স বাজেয়াপ্ত করা হবে। ম্যাচ শুরুর ১০ মিনিট আগে Room ID ও Password দেওয়া হয়।"
  },
  privacyPolicy: {
    title: "Privacy Policy",
    lastUpdated: "November 2026",
    brandName: BRAND_CONFIG.brandName || "BooyahDesk",
    tagline:
      "Competitive mobile gaming tournaments in Bangladesh. Join daily matches, win prizes and withdraw easily.",
    introText:
      "This policy explains what information BooyahDesk collects when you use the app or the website, how it is used, who it is shared with, and the choices you have. By registering or using any part of the platform you agree to the practices described below.",
    sec1Title: "Information we collect",
    sec1Groups: [
      {
        heading: "Account information",
        items: [
          "Your name and the username you choose when registering",
          "The email address used to create your account",
          "Your password, stored only as a secure hash — the plain password is never stored",
          "A profile photo, if you upload one"
        ]
      },
      {
        heading: "Payment and wallet information",
        items: [
          "Deposit and withdrawal amounts and times",
          "The payment method (bKash, Nagad, Rocket) and the transaction ID you submit for a deposit",
          "The mobile or wallet number used for deposit and withdrawal requests",
          "Your wallet balance and prize transfer records",
          "Device push notification token, if you allow notifications"
        ]
      },
      {
        heading: "Match and activity information",
        items: [
          "Matches you join and the in-game player names (IGN / UID) you enter",
          "Results, kills, positions and prize amounts",
          "Messages you post in Community Chat or Challenge Chat"
        ]
      }
    ],
    sec2Title: "How we use your information",
    sec2Rows: [
      { purpose: "Creating your account and signing you in", infoUsed: "Name, username, email, password hash" },
      { purpose: "Processing deposits and withdrawals", infoUsed: "Payment details, wallet balance" },
      { purpose: "Running tournaments and publishing results", infoUsed: "Player names, match entries, kills and positions" },
      { purpose: "Paying out prizes", infoUsed: "Account, wallet balance, transaction records" },
      { purpose: "Answering questions in AI Support", infoUsed: "Your messages in that conversation" },
      { purpose: "Sending push notifications", infoUsed: "FCM device token (only if you allow it)" },
      { purpose: "Security and fraud prevention", infoUsed: "Account activity, login attempts" }
    ],
    sec3Title: "Who we share information with",
    sec3Items: [
      "Leaderboard rankings and published match result sheets display your in-game name (IGN), kills, wins and prize amounts.",
      "We do not sell, rent or trade your email address, password or private mobile numbers to third parties."
    ],
    sec4Title: "Data security",
    sec4Items: [
      "Passwords are securely hashed and never stored in plain text",
      "Authentication sessions use signed tokens protected against unauthorized cross-site access",
      "A fresh authenticated session token is used whenever you sign in",
      "All database reads and writes are validated by strict security rules",
      "Login, registration and password-reset requests are protected against abuse",
      "All connections use HTTPS",
      "Uploaded photos are checked for image type and limited in file size"
    ],
    sec4Alert:
      "No system is completely secure. If you think someone else has access to your account, change your password right away and contact support.",
    sec5Title: "Data retention",
    sec5Items: [
      "Your account information is kept for as long as your account is active.",
      "Transaction records are kept for accounting and to resolve disputes."
    ],
    sec6Title: "Your rights and choices",
    sec6Cards: [
      { title: "Access", desc: "See the information stored in your account on the Profile page." },
      { title: "Correction", desc: "Change your name or profile photo at any time from the Profile page." },
      { title: "AI Support history", desc: "Delete your AI Support conversation at any time from the AI Support page." },
      { title: "Notifications", desc: "Turn off push notifications at any time in your device settings." },
      { title: "Deletion", desc: "Ask for your account to be deleted by contacting us on Telegram or by email." }
    ],
    sec7Title: "Cookies and local storage",
    sec7Text:
      "BooyahDesk uses local browser storage and offline cache only to keep your signed-in state, language preference, and fast page loading.",
    sec8Title: "Changes to this policy",
    sec8Text:
      "We may update this Privacy Policy from time to time. When we do, we change the \"Last updated\" date at the top of this page. For significant changes we also send a notification in the app. Using the platform after a change is posted means you accept the updated policy.",
    sec9Title: "Contact us",
    contactPrompt: "Questions or requests about this policy can be sent to:",
    telegramUrl: "",
    contactEmail: "support@booyahdesk.com",
    supportPageLabel: "Support page",
    text:
      "This policy explains what information BooyahDesk collects when you use the app or the website, how it is used, who it is shared with, and the choices you have."
  },
  developerInfo: {
    title: "Developer Info",
    brandTitle: BRAND_CONFIG.brandName || "BooyahDesk",
    subtitle: "বাংলাদেশের নির্ভরযোগ্য Free Fire টুর্নামেন্ট, 1v1/4v4 কাস্টম চ্যালেঞ্জ ও ই-স্পোর্টস প্ল্যাটফর্ম।",
    developerName: "BooyahDesk Tech Team",
    platform: "BooyahDesk Esports Web & PWA",
    website: BRAND_CONFIG.domain || "https://booyahdesk.com",
    coreEngine: "Realtime Match Sync, Anti-Leak Room Delivery & Secure Wallet",
    version: "v2.6.0",
    contactEmail: "",
    extraHeading: "সুরক্ষা ও সহায়তা",
    extraText: "যেকোনো টেকনিক্যাল সমস্যা বা পরামর্শের জন্য প্রোফাইলের Support সেকশন থেকে সরাসরি যোগাযোগ করুন।"
  },
  topupEnabled: true,
  shopEnabled: true,
  customChallengeEnabled: true,
  ludoEnabled: true,
  ludoCommissionPercent: DEFAULT_LUDO_COMMISSION_PERCENT,
  ludoTiers: structuredClone(DEFAULT_LUDO_TIERS),
  ludoTierMap: buildLudoTierMap(DEFAULT_LUDO_TIERS),
  communityChatLogo: "",
  diamondPackages: [
    { id: "d115", name: "115 Diamonds", diamonds: 115, price: 85, badge: "Popular" },
    { id: "d240", name: "240 Diamonds", diamonds: 240, price: 175, badge: "" },
    { id: "d610", name: "610 Diamonds", diamonds: 610, price: 430, badge: "Best Value" },
    { id: "d1240", name: "1240 Diamonds", diamonds: 1240, price: 850, badge: "" },
    { id: "wk_mem", name: "Weekly Membership", diamonds: 450, price: 165, badge: "Hot" },
    { id: "mo_mem", name: "Monthly Membership", diamonds: 2600, price: 780, badge: "VIP" }
  ],
  shopProducts: [
    { id: "sp_lvl", name: "Level Up Pass", desc: "সব লেভেল ডায়মন্ড রিওয়ার্ড প্যাক", price: 190, badge: "Popular" },
    { id: "sp_evo7", name: "Evo Access (7 Days)", desc: "৭ দিনের ইভো গান অ্যাক্সেস পাস", price: 130, badge: "Hot" },
    { id: "sp_booyah", name: "Booyah Pass Card", desc: "সম্পূর্ণ সিজন বুইয়া পাস কার্ড", price: 280, badge: "Best Value" },
    { id: "sp_rename", name: "Name Change Card", desc: "ইন-গেম নিকনেম চেঞ্জ কার্ড", price: 120, badge: "" },
    { id: "sp_wklite", name: "Weekly Lite Membership", desc: "লাইট উইকলি ডায়মন্ড মেম্বারশিপ", price: 65, badge: "Value" }
  ],
  spinRewards: [
    { id: "sp1", label: "৳0", amount: 0, chance: 25 },
    { id: "sp2", label: "৳2", amount: 2, chance: 27 },
    { id: "sp3", label: "৳5", amount: 5, chance: 22 },
    { id: "sp4", label: "৳10", amount: 10, chance: 14 },
    { id: "sp5", label: "৳15", amount: 15, chance: 6 },
    { id: "sp6", label: "৳20", amount: 20, chance: 3 },
    { id: "sp7", label: "৳30", amount: 30, chance: 2 },
    { id: "sp8", label: "৳50", amount: 50, chance: 1 }
  ],
  faqs: [
    {
      id: "faq_1",
      question: "BooyahDesk-এ Free Fire টুর্নামেন্টে কীভাবে জয়েন করব?",
      answer: "BooyahDesk-এ লগইন করে BR Match, Clash Squad, Lone Wolf, Katana vs Katana, CS 2v2 বা Free Match থেকে পছন্দের ম্যাচ বেছে নিন, খালি স্লট সিলেক্ট করে শুধু আপনার Free Fire আইডির নাম (IGN) দিয়ে জয়েন কনফার্ম করুন।"
    },
    {
      id: "faq_2",
      question: "Custom Room ID ও Password কখন ও কোথায় পাওয়া যায়?",
      answer: "অ্যান্টি-লিক সুরক্ষার জন্য প্রতিটি ম্যাচ শুরুর ১০ মিনিট আগে জয়েন করা প্লেয়ারদের ম্যাচ কার্ডে Room ID দেখুন বাটনটি আনলক হয় এবং ইন-গেম রুম আইডি ও পাসওয়ার্ড দেখা যায়।"
    },
    {
      id: "faq_3",
      question: "bKash, Nagad ও Rocket দিয়ে ডিপোজিট এবং উইথড্র কীভাবে কাজ করে?",
      answer: "ওয়ালেট অপশন থেকে bKash, Nagad বা Rocket-এ Send Money করে TrxID সাবমিট করলে ডিপোজিট ব্যালেন্স যোগ হয়। ম্যাচ জিতে পাওয়া Winning Balance থেকে সরাসরি bKash, Nagad বা Rocket-এ টাকা উইথড্র করতে পারবেন।"
    },
    {
      id: "faq_4",
      question: "BooyahDesk-এ কি ফ্রি ম্যাচ, ডেইলি স্পিন ও ডায়মন্ড টপ-আপ সুবিধা আছে?",
      answer: "হ্যাঁ, BooyahDesk-এ পেইড ম্যাচের পাশাপাশি FREE এন্ট্রি ম্যাচ, ডেইলি লাকি স্পিন বোনাস, রেফারেল বোনাস এবং দ্রুত Free Fire Diamond Top-Up সুবিধা রয়েছে।"
    }
  ],
  fullGuides: [
    {
      id: "guide_1",
      title: "১. ওয়ালেট ও ডিপোজিট (Deposit / Winning)",
      body: "ওয়ালেট ট্যাবে গিয়ে অ্যাডমিনের bKash, Nagad বা Rocket নম্বরে Send Money করে TrxID ও প্রেরক নম্বর সাবমিট করুন। ডিপোজিট ব্যালেন্স দিয়ে ম্যাচ ও ডায়মন্ড কিনতে পারবেন, আর ম্যাচ জয়ের টাকা Winning Balance-এ জমা হবে যা সরাসরি উইথড্র করা যায়।",
      linkUrl: ""
    },
    {
      id: "guide_2",
      title: "২. ম্যাচে জয়েন ও স্থায়ী স্কোয়াড",
      body: "পছন্দের ক্যাটাগরি থেকে ম্যাচ সিলেক্ট করে খালি স্লট বাছাই করুন। প্রোফাইলের \"স্থায়ী স্কোয়াড\" ট্যাবে টিমমেটদের IGN ও UID সেভ রাখলে Duo/Squad ম্যাচে ১-ক্লিকে Auto-Fill করতে পারবেন।",
      linkUrl: ""
    },
    {
      id: "guide_3",
      title: "৩. Room ID ও Password পাওয়ার নিয়ম",
      body: "রুম লিক ঠেকাতে ম্যাচ শুরুর ঠিক ১০ মিনিট আগে Room ID ও Password আনলক হয় এবং নোটিফিকেশন পাঠানো হয়। নির্ধারিত স্লটে না বসলে কিক করা হতে পারে।",
      linkUrl: ""
    },
    {
      id: "guide_4",
      title: "৪. Fair Play ও রিপোর্ট সিস্টেম",
      body: "হ্যাক, ফাইল ইউজ বা টিমিং করলে সাথে সাথে অ্যাকাউন্ট ব্যান করা হয়। কোনো হ্যাকার দেখলে ম্যাচ কার্ডের \"Report\" বাটনে প্রমাণসহ রিপোর্ট করুন।",
      linkUrl: ""
    }
  ],
  gameRules: [
    {
      id: "rule_br_match",
      name: "BR MATCH",
      subtitle: "Game rules and regulations",
      imageUrl: "./cat-br.jpg",
      rules:
        "১. Solo, Duo বা Squad প্রতিটি ম্যাচে অবশ্যই নিজের নির্ধারিত স্লটে বসতে হবে।\n২. Solo ম্যাচে কোনোরকম টিমিং করা সম্পূর্ণ নিষিদ্ধ—প্রমাণিত হলে অ্যাকাউন্ট ব্যান ও পুরস্কার বাতিল হবে।\n৩. হ্যাক, ফাইল ইউজ, এমুলেটর (অনুমোদিত না হলে) বা বাগ অ্যাবিউজ করা যাবে না।\n৪. ম্যাচ শুরুর ১০ মিনিট আগে Room ID ও Password আনলক হয়; সময়মতো রুমে জয়েন করুন।\n৫. ম্যাচ শেষে সঠিক Free Fire ID Name ম্যাচ অনুযায়ী কিল ও প্রাইজ যোগ হবে।"
    },
    {
      id: "rule_clash_squad",
      name: "CLASH SQUAD",
      subtitle: "Game rules and regulations",
      imageUrl: "./cat-cs.jpg",
      rules:
        "১. Clash Squad ম্যাচে ম্যাচের নির্দিষ্ট সেটিংস ও গান রুলস মেনে খেলতে হবে।\n২. কোনো ধরনের হ্যাক, অটো-হেডশট, থার্ড-পার্টি স্ক্রিপ্ট বা মডিফায়েড APK ব্যবহার করা যাবে না।\n৩. রুম শুরু হওয়ার আগে ভুল স্লটে বসলে কিক করা হতে পারে।\n৪. ম্যাচ চলাকালীন স্ক্রিন রেকর্ডিং রাখা নিরাপদ, যাতে প্রয়োজনে প্রমাণ জমা দেওয়া যায়।"
    },
    {
      id: "rule_lone_wolf",
      name: "LONE WOLF",
      subtitle: "Game rules and regulations",
      imageUrl: "./cat-lonewolf.jpg",
      rules:
        "১. Lone Wolf (1v1 / 2v2) ম্যাচে ফ্রেন্ডলি টিমিং বা পয়েন্ট ফিক্সিং সম্পূর্ণ নিষিদ্ধ।\n২. নিষিদ্ধ কোনো গ্লিচ ব্যবহার করে ম্যাপের বাইরে যাওয়া বা ড্যামেজ এড়ানো যাবে না।\n৩. রেজাল্ট পাবলিশের আগে শত্রুপক্ষের বিরুদ্ধে কোনো অভিযোগ থাকলে ম্যাচের Report বাটন ব্যবহার করুন।"
    },
    {
      id: "rule_custom_challenge",
      name: "CUSTOM CHALLENGE",
      subtitle: "Game rules and regulations",
      imageUrl: "./hero-arena.jpg",
      rules:
        "১. Create / তৈরী সেকশনের 1v1, 2v2 ও 4v4 চ্যালেঞ্জে ক্রিয়েটর এবং অপোনেন্ট দুই পক্ষকেই নির্দিষ্ট নিয়ম মেনে খেলতে হবে।\n২. ম্যাচ শেষ হওয়ার পর বিজয়ী প্লেয়ারকে অবশ্যই স্পষ্ট উইনিং স্ক্রিনশট/ভিডিও প্রুফ আপলোড করতে হবে।\n৩. ভুয়া স্ক্রিনশট বা মিথ্যা প্রুফ জমা দিলে অ্যাকাউন্ট স্থায়ীভাবে ব্যান করা হবে।"
    }
  ],
  createMatchRules: {
    title: "Create Match Rules",
    subtitle: "1v1 / 2v2 / 4v4 কাস্টম চ্যালেঞ্জ নিয়মাবলী",
    rules:
      "১. Create / তৈরী সেকশনের 1v1, 2v2 ও 4v4 চ্যালেঞ্জে ক্রিয়েটর এবং অপোনেন্ট দুই পক্ষকেই নির্দিষ্ট নিয়ম মেনে খেলতে হবে।\n২. চ্যালেঞ্জ তৈরি করার সময় কাস্টম রুমের শর্ত (Limited Ammo, Gun, Character Skill ইত্যাদি) স্পষ্টভাবে উল্লেখ করতে হবে।\n৩. ম্যাচ শেষ হওয়ার পর বিজয়ী প্লেয়ারকে অবশ্যই স্পষ্ট উইনিং স্ক্রিনশট ও বিবরণ জমা দিতে হবে।\n৪. হ্যাক, বাগ অ্যাবিউজ, টিমিং বা ভুয়া স্ক্রিনশট জমা দিলে অ্যাকাউন্ট ব্যান ও পুরস্কার বাতিল করা হবে।"
  }
};

const STARTER_CATEGORIES = [
  { id: "br-match", name: "BR MATCH", subtitle: "ফ্রি ফায়ার | ফুল ম্যাপ | সোলো / ডুও / স্কোয়াড", imageUrl: "./cat-br.jpg", active: true, order: 1 },
  { id: "clash-squad", name: "CLASH SQUAD", subtitle: "৪ বনাম ৪ কাস্টম রুম | আনলিমিটেড অ্যামো", imageUrl: "./cat-cs.jpg", active: true, order: 2 },
  { id: "katana-vs-katana", name: "KATANA VS KATANA", subtitle: "স্পেশাল কাতানা চ্যালেঞ্জ | ক্লোজ ফাইট", imageUrl: "./cat-lonewolf.jpg", active: true, order: 3 },
  { id: "cs-2v2", name: "CS | 2V2", subtitle: "২ বনাম ২ ক্ল্যাশ স্কোয়াড | ফাস্ট ম্যাচ", imageUrl: "./cat-cs.jpg", active: true, order: 4 },
  { id: "lone-wolf", name: "LONE WOLF", subtitle: "ফ্রি ফায়ার | ১ বনাম ১ / ২ বনাম ২", imageUrl: "./cat-lonewolf.jpg", active: true, order: 5 },
  { id: "lose-to-win", name: "LOSE TO WIN", subtitle: "১ বনাম ১ স্পেশাল | হাই রিওয়ার্ড", imageUrl: "./cat-lonewolf.jpg", active: true, order: 6 },
  { id: "proleague-match", name: "PROLEAGUE MATCH", subtitle: "প্রো-লিগ স্কোয়াড টুর্নামেন্ট | মেগা প্রাইজ", imageUrl: "./cat-br.jpg", active: true, order: 7 },
  { id: "br-survival", name: "BR SURVIVAL", subtitle: "বিআর সার্ভাইভাল | কিল + বুইয়া রিওয়ার্ড", imageUrl: "./cat-br.jpg", active: true, order: 8 },
  { id: "free-match", name: "FREE MATCH", subtitle: "বিনামূল্যে জয়েন করুন | প্র্যাকটিস ও পুরস্কার", imageUrl: "./cat-cs.jpg", active: true, order: 9 }
];

// ============================================================================
// Application State
// ============================================================================
const state = {
  user: null,
  profile: null,
  isAdmin: false,
  isSuperAdmin: false,
  rootRevoked: false,
  rootStatusLoaded: false,
  delegatedAdminRole: null,
  adminRoles: [],
  adminUnlocked: false,
  unlockedPassHash: "",
  adminPasscode: "2026",
  activeView: "home",
  rulesReturnView: "profile",
  privacyReturnView: "home",
  chatReturnView: "home",
  selectedMatchId: "",
  matchDetailsReturnView: "matches",
  activeCategory: null,
  matchTab: "ongoing",
  matchStatusFilter: "all",
  questFilter: "all",
  challengeTab: "open",
  challengeFilter: "all",
  myChallengeTab: "created",
  adminChallengeFilter: "all",
  walletTab: "deposit",
  depositMethod: "bkash",
  withdrawMethod: "bkash",
  historyFilter: "all",
  profileTab: "overview",
  selectedDiamondPkgId: "",
  selectedShopProdId: "",
  lbMode: "monthly",
  referTab: "info",
  referReturnView: "home",
  adminTab: "categories",
  adminPageStack: [],
  adminMatchCategory: null,
  adminMatchFormOpen: false,
  adminContentAccordion: null,
  adminSettingsAccordion: null,
  authMode: "login",
  appConfig: structuredClone(DEFAULT_APP_CONFIG),
  categories: [],
  matches: [],
  customChallenges: [],
  liveFeed: [],
  myRegistrations: {},
  questClaims: {},
  referralEvents: [],
  roomCache: {},
  deposits: [],
  withdrawals: [],
  myTopupOrders: [],
  transactions: [],
  notifications: [],
  leaderboard: [],
  monthlyLeaderboard: [],
  referralLeaderboard: [],
  publicProfileCache: {},
  publicProfileFetchAttempted: {},
  promoCodes: [],
  adminDeposits: [],
  adminWithdrawals: [],
  adminTopups: [],
  adminDisputes: [],
  adminUsers: [],
  bookmarkedMatchIds: new Set(),
  remindedMatchIds: new Set(),
  heroIndex: 0,
  popupIndex: 0,
  popupDismissedThisSession: false,
  deferredInstallPrompt: null,
  chatUnsub: null,
  chatPollUnsub: null,
  admPollUnsub: null,
  challengeChatUnsub: null,
  unsubs: [],
  userUnsubs: [],
  adminUnsubs: []
};

try {
  const savedBookmarks = JSON.parse(localStorage.getItem("bd_match_reminders") || "[]");
  if (Array.isArray(savedBookmarks)) {
    state.bookmarkedMatchIds = new Set(savedBookmarks.map(String));
  }
} catch {
  // Ignore localStorage parse errors
}

// ============================================================================
// Helpers & Validators
// ============================================================================
const BD_PHONE_REGEX = /^01[3-9][0-9]{8}$/;

function esc(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function extractFriendlyErrorCode(err) {
  if (!err) return "";
  let code = String(err?.code || "").trim().toLowerCase();
  let msg = String(err?.message || (typeof err === "string" ? err : "") || "").trim();

  if (msg.startsWith("{") && msg.endsWith("}")) {
    try {
      const parsed = JSON.parse(msg);
      if (parsed && parsed.error) {
        msg = String(parsed.error);
      }
    } catch {
      // Ignore non-JSON
    }
  }

  if (!code) {
    const parenMatch = msg.match(/\(((?:auth|firestore|storage|functions)\/[a-z0-9-]+)\)/i);
    if (parenMatch) {
      code = parenMatch[1].toLowerCase();
    } else {
      const inlineMatch = msg.match(/\b((?:auth|firestore|storage|functions)\/[a-z0-9-]+)\b/i);
      if (inlineMatch) code = inlineMatch[1].toLowerCase();
    }
  }

  const lowerMsg = msg.toLowerCase();
  if (!code) {
    if (lowerMsg.includes("missing or insufficient permissions") || lowerMsg.includes("permission_denied")) {
      code = "permission-denied";
    } else if (lowerMsg.includes("the client is offline") || lowerMsg.includes("could not reach cloud firestore") || lowerMsg.includes("network error") || lowerMsg.includes("failed to fetch")) {
      code = "unavailable";
    } else if (lowerMsg.includes("deadline exceeded") || lowerMsg.includes("timed out")) {
      code = "deadline-exceeded";
    }
  }
  return code;
}

const FRIENDLY_ERROR_MAP = {
  "auth/too-many-requests": {
    bn: "অনেকবার ভুল বা অতিরিক্ত চেষ্টা করা হয়েছে! নিরাপত্তার কারণে সাময়িকভাবে ব্লক করা হয়েছে—কিছুক্ষণ পর আবার চেষ্টা করুন।",
    en: "Too many attempts in a short time. Please wait a few minutes and try again."
  },
  "auth/invalid-credential": {
    bn: "ইমেইল অথবা পাসওয়ার্ড ভুল হয়েছে। অনুগ্রহ করে সঠিক তথ্য দিয়ে আবার চেষ্টা করুন।",
    en: "Incorrect email or password. Please check your details and try again."
  },
  "auth/invalid-login-credentials": {
    bn: "ইমেইল অথবা পাসওয়ার্ড ভুল হয়েছে। অনুগ্রহ করে সঠিক তথ্য দিয়ে আবার চেষ্টা করুন।",
    en: "Incorrect email or password. Please check your details and try again."
  },
  "auth/wrong-password": {
    bn: "পাসওয়ার্ডটি ভুল হয়েছে। সঠিক পাসওয়ার্ড দিয়ে আবার চেষ্টা করুন।",
    en: "Incorrect password. Please check and try again."
  },
  "auth/user-not-found": {
    bn: "এই ইমেইলে কোনো অ্যাকাউন্ট খুঁজে পাওয়া যায়নি। নতুন অ্যাকাউন্ট খুলুন।",
    en: "No account found with this email address. Please create a new account."
  },
  "auth/email-already-in-use": {
    bn: "এই ইমেইল দিয়ে আগেই অ্যাকাউন্ট খোলা আছে। অনুগ্রহ করে লগইন করুন।",
    en: "This email is already registered. Please log in instead."
  },
  "auth/weak-password": {
    bn: "পাসওয়ার্ডটি দুর্বল। কমপক্ষে ৬ অক্ষরের শক্তিশালী পাসওয়ার্ড দিন।",
    en: "Password is too weak. Please use at least 6 characters."
  },
  "auth/invalid-email": {
    bn: "ইমেইল ঠিকানাটি সঠিক নয়। অনুগ্রহ করে একটি সঠিক ইমেইল লিখুন।",
    en: "Please enter a valid email address."
  },
  "auth/missing-password": {
    bn: "অনুগ্রহ করে পাসওয়ার্ড লিখুন।",
    en: "Please enter your password."
  },
  "auth/missing-email": {
    bn: "অনুগ্রহ করে ইমেইল ঠিকানা লিখুন।",
    en: "Please enter your email address."
  },
  "auth/network-request-failed": {
    bn: "ইন্টারনেট সংযোগে সমস্যা হয়েছে। নেটওয়ার্ক চেক করে আবার চেষ্টা করুন।",
    en: "Internet connection failed. Please check your network and try again."
  },
  "auth/popup-closed-by-user": {
    bn: "সাইন-ইন সম্পন্ন হওয়ার আগেই উইন্ডোটি বন্ধ করা হয়েছে।",
    en: "The sign-in window was closed before completion."
  },
  "auth/popup-blocked": {
    bn: "ব্রাউজার সাইন-ইন পপ-আপ ব্লক করেছে। পপ-আপ অনুমতি দিয়ে আবার চেষ্টা করুন।",
    en: "Sign-in popup was blocked by your browser. Please allow popups and try again."
  },
  "auth/cancelled-popup-request": {
    bn: "পূর্ববর্তী সাইন-ইন অনুরোধ বাতিল হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।",
    en: "Sign-in request was cancelled. Please try again."
  },
  "auth/requires-recent-login": {
    bn: "নিরাপত্তার জন্য একবার লগআউট করে পুনরায় লগইন করুন, তারপর আবার চেষ্টা করুন।",
    en: "For security, please log out and log back in before making this change."
  },
  "auth/user-disabled": {
    bn: "এই অ্যাকাউন্টটি সাময়িকভাবে বন্ধ রয়েছে। সাপোর্টে যোগাযোগ করুন।",
    en: "This account has been disabled. Please contact support."
  },
  "auth/operation-not-allowed": {
    bn: "এই লগইন মাধ্যমটি বর্তমানে চালু নেই।",
    en: "This sign-in method is currently unavailable."
  },
  "auth/account-exists-with-different-credential": {
    bn: "এই ইমেইল দিয়ে অন্য একটি মাধ্যমে অ্যাকাউন্ট খোলা আছে। সেই মাধ্যম দিয়ে লগইন করুন।",
    en: "An account already exists with this email via a different sign-in method."
  },
  "auth/expired-action-code": {
    bn: "ভেরিফিকেশন বা রিসেট লিংকের মেয়াদ শেষ হয়ে গেছে। নতুন লিংক পাঠান।",
    en: "This link has expired. Please request a new one."
  },
  "auth/invalid-action-code": {
    bn: "লিংকটি সঠিক নয় বা ইতিমধ্যেই ব্যবহৃত হয়ে গেছে।",
    en: "This link is invalid or has already been used."
  },
  "permission-denied": {
    bn: "এই কাজটি করার অনুমতি নেই অথবা আপনার লগইন সেশন যাচাই হয়নি।",
    en: "Permission denied. Please ensure you are logged into the right account."
  },
  "firestore/permission-denied": {
    bn: "এই কাজটি করার অনুমতি নেই অথবা আপনার লগইন সেশন যাচাই হয়নি।",
    en: "Permission denied. Please ensure you are logged into the right account."
  },
  "unavailable": {
    bn: "সার্ভারের সাথে সংযোগ পাওয়া যাচ্ছে না। ইন্টারনেট চেক করে একটু পর আবার চেষ্টা করুন।",
    en: "Connection unavailable. Please check your internet and try again."
  },
  "firestore/unavailable": {
    bn: "সার্ভারের সাথে সংযোগ পাওয়া যাচ্ছে না। ইন্টারনেট চেক করে একটু পর আবার চেষ্টা করুন।",
    en: "Connection unavailable. Please check your internet and try again."
  },
  "deadline-exceeded": {
    bn: "সময় বেশি লেগে যাওয়ায় কাজটি সম্পন্ন হয়নি। অনুগ্রহ করে আবার চেষ্টা করুন।",
    en: "Request timed out. Please try again."
  },
  "already-exists": {
    bn: "এই তথ্যটি ইতিমধ্যেই ব্যবহৃত বা সংরক্ষিত আছে।",
    en: "This record already exists."
  },
  "aborted": {
    bn: "একসাথে একাধিক অনুরোধ আসায় কাজটি সম্পন্ন হয়নি। অনুগ্রহ করে আবার চেষ্টা করুন।",
    en: "Too many simultaneous updates. Please try again."
  },
  "resource-exhausted": {
    bn: "অতিরিক্ত অনুরোধের কারণে সাময়িকভাবে সীমা পূর্ণ হয়েছে। একটু পর চেষ্টা করুন।",
    en: "Request limit reached temporarily. Please try again shortly."
  }
};

function sanitizeTechnicalErrorText(rawText, fallbackMsg = "", lang = "bn") {
  const txt = String(rawText || "").trim();
  if (!txt) return fallbackMsg || (lang === "en" ? "Something went wrong. Please try again." : "কিছু একটা সমস্যা হয়েছে, আবার চেষ্টা করুন।");

  const detectedCode = extractFriendlyErrorCode(txt);
  if (detectedCode && FRIENDLY_ERROR_MAP[detectedCode]) {
    return FRIENDLY_ERROR_MAP[detectedCode][lang] || FRIENDLY_ERROR_MAP[detectedCode].bn;
  }

  const lower = txt.toLowerCase();
  const containsSdkLeak =
    lower.includes("firebase") ||
    /\((?:auth|firestore|storage|functions)\/[a-z0-9-]+\)/i.test(txt) ||
    /\b(?:auth|firestore|storage|functions)\/[a-z0-9-]+\b/i.test(txt) ||
    (txt.startsWith("{") && lower.includes("\"operationtype\""));

  if (containsSdkLeak) {
    let cleaned = txt
      .replace(/FirebaseError:\s*/gi, "")
      .replace(/Firebase:\s*Error\s*/gi, "")
      .replace(/Firebase:\s*/gi, "")
      .replace(/\s*\((?:auth|firestore|storage|functions)\/[a-z0-9-]+\)\.?/gi, "")
      .replace(/\b(?:auth|firestore|storage|functions)\/[a-z0-9-]+\b/gi, "")
      .replace(/[:\-–—]+\s*$/, "")
      .trim();

    if (
      !cleaned ||
      cleaned.length < 4 ||
      /^error\.?$/i.test(cleaned) ||
      cleaned.startsWith("{") ||
      cleaned.toLowerCase().includes("firebase")
    ) {
      return fallbackMsg || (lang === "en" ? "Something went wrong. Please try again." : "কাজটি সম্পন্ন করা যায়নি, অনুগ্রহ করে আবার চেষ্টা করুন।");
    }
    return cleaned;
  }

  return txt;
}

function formatFriendlyError(err, fallbackMsg = "", lang = getAppLang()) {
  const activeLang = lang === "en" ? "en" : "bn";
  const code = extractFriendlyErrorCode(err);
  if (code && FRIENDLY_ERROR_MAP[code]) {
    return FRIENDLY_ERROR_MAP[code][activeLang] || FRIENDLY_ERROR_MAP[code].bn;
  }
  const rawMsg = String(err?.message || (typeof err === "string" ? err : "") || "").trim();
  if (rawMsg === "USERNAME_TAKEN") {
    return activeLang === "en"
      ? "This username is already taken. Please choose another username."
      : "এই ইউজারনেমটি ইতিমধ্যেই অন্য কেউ ব্যবহার করছে। অনুগ্রহ করে অন্য একটি ইউজারনেম দিন।";
  }
  if (rawMsg === "PHONE_TAKEN") {
    return activeLang === "en"
      ? "This mobile number is already linked to another account. Each number can only be used once."
      : "এই মোবাইল নম্বরটি ইতিমধ্যেই অন্য একটি অ্যাকাউন্টে ব্যবহার করা হয়েছে। একটি নম্বর কেবল একটি অ্যাকাউন্টেই ব্যবহারযোগ্য।";
  }
  if (rawMsg === "INVALID_BD_PHONE") {
    return activeLang === "en"
      ? "Please enter a valid 11-digit Bangladeshi mobile number (e.g. 017XXXXXXXX)."
      : "সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।";
  }
  if (!rawMsg) {
    const baseFallback = fallbackMsg || (activeLang === "en" ? "Something went wrong. Please try again." : "সমস্যা হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।");
    return translateText(baseFallback, activeLang);
  }
  const clean = sanitizeTechnicalErrorText(rawMsg, fallbackMsg, activeLang);
  return translateText(clean, activeLang);
}

const USERNAME_ALLOWED_REGEX = /^[a-zA-Z0-9_-]{3,32}$/;

function normalizeUsernameInput(raw) {
  const clean = String(raw || "").trim().replace(/^@+/, "");
  if (!clean) {
    return { valid: false, clean: "", lower: "", errorCode: "empty" };
  }
  if (clean.length < 3 || clean.length > 32) {
    return { valid: false, clean, lower: clean.toLowerCase(), errorCode: "length" };
  }
  if (!USERNAME_ALLOWED_REGEX.test(clean)) {
    return { valid: false, clean, lower: clean.toLowerCase(), errorCode: "chars" };
  }
  return { valid: true, clean, lower: clean.toLowerCase(), errorCode: "ok" };
}

function getUsernameFormatError(errorCode, lang = "bn") {
  const msgs = {
    empty: {
      en: "Please enter a username.",
      bn: "অনুগ্রহ করে একটি ইউজারনেম লিখুন।"
    },
    length: {
      en: "Username must be 3 to 32 characters long.",
      bn: "ইউজারনেম কমপক্ষে ৩ থেকে সর্বোচ্চ ৩২ অক্ষরের হতে হবে।"
    },
    chars: {
      en: "Username can only use English letters (a-z), numbers (0-9), underscore (_), and hyphen (-).",
      bn: "ইউজারনেমে শুধু ইংরেজি অক্ষর (a-z), সংখ্যা (0-9), আন্ডারস্কোর (_) এবং হাইফেন (-) ব্যবহার করা যাবে।"
    }
  };
  const entry = msgs[errorCode] || msgs.chars;
  return entry[lang] || entry.bn;
}

async function checkUsernameAvailability(rawOrClean, excludeUid = "") {
  const norm = normalizeUsernameInput(rawOrClean);
  if (!norm.valid) {
    return { available: false, taken: false, errorCode: norm.errorCode, clean: norm.clean, lower: norm.lower };
  }

  // 1. Authoritative check against /usernames/{lower}
  try {
    const unameRef = doc(db, "usernames", norm.lower);
    let snap = null;
    try {
      snap = await getDocFromServer(unameRef);
    } catch {
      snap = await getDoc(unameRef);
    }
    if (snap && snap.exists()) {
      const ownerUid = String(snap.data()?.uid || "");
      if (ownerUid && ownerUid !== excludeUid) {
        return { available: false, taken: true, clean: norm.clean, lower: norm.lower };
      }
    }
  } catch (err) {
    // Only fail closed on unexpected hard errors? Keep checking leaderboard fallback if offline, otherwise let claim transaction decide.
    if (!isOfflineFirestoreErr(err)) {
      console.warn("Username lock read check warning:", err?.code || err?.message);
    }
  }

  // 2. Legacy in-memory leaderboard cache check (case-insensitive)
  const cachedEntries = [
    ...(state.leaderboard || []),
    ...(state.monthlyLeaderboard || []),
    ...(state.referralLeaderboard || [])
  ];
  for (const entry of cachedEntries) {
    const entryUid = String(entry?.uid || entry?.id || "");
    if (excludeUid && entryUid === excludeUid) continue;
    const entryUname = String(entry?.username || "").trim().replace(/^@+/, "").toLowerCase();
    if (entryUname && entryUname === norm.lower) {
      return { available: false, taken: true, clean: norm.clean, lower: norm.lower };
    }
  }

  // 3. Direct Firestore leaderboard query fallback for older accounts outside top 200
  try {
    const variants = norm.clean === norm.lower ? [norm.clean] : [norm.clean, norm.lower];
    const lbSnap = await getDocs(query(collection(db, "leaderboard"), where("username", "in", variants), limit(3)));
    for (const d of lbSnap.docs) {
      const data = d.data() || {};
      const ownerUid = String(data.uid || d.id || "");
      if (excludeUid && ownerUid === excludeUid) continue;
      const foundLower = String(data.username || "").trim().replace(/^@+/, "").toLowerCase();
      if (foundLower === norm.lower) {
        return { available: false, taken: true, clean: norm.clean, lower: norm.lower };
      }
    }
  } catch {
    // Ignore if offline
  }

  return { available: true, taken: false, clean: norm.clean, lower: norm.lower };
}

async function claimUsernameLock(rawOrClean, uid, oldUsername = "") {
  const norm = normalizeUsernameInput(rawOrClean);
  if (!norm.valid || !uid) {
    throw new Error("INVALID_USERNAME");
  }
  const newRef = doc(db, "usernames", norm.lower);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(newRef);
    if (snap.exists()) {
      const existingUid = String(snap.data()?.uid || "");
      if (existingUid && existingUid !== uid) {
        throw new Error("USERNAME_TAKEN");
      }
    }
    tx.set(newRef, {
      uid,
      username: norm.clean,
      updatedAtMs: Date.now()
    });
  });

  const oldClean = String(oldUsername || "").trim().replace(/^@+/, "").toLowerCase();
  if (oldClean && oldClean !== norm.lower && USERNAME_ALLOWED_REGEX.test(oldClean)) {
    try {
      const oldRef = doc(db, "usernames", oldClean);
      const oldSnap = await getDoc(oldRef);
      if (oldSnap.exists() && String(oldSnap.data()?.uid || "") === uid) {
        await deleteDoc(oldRef);
      }
    } catch {
      // Non-critical cleanup if previous lock doesn't exist
    }
  }

  return { ok: true, username: norm.clean, lower: norm.lower };
}

function normalizeBdPhoneInput(raw) {
  const bnToEn = { "০": "0", "১": "1", "২": "2", "৩": "3", "৪": "4", "৫": "5", "৬": "6", "৭": "7", "৮": "8", "৯": "9" };
  let cleaned = String(raw || "")
    .trim()
    .replace(/[০-৯]/g, (ch) => bnToEn[ch] || ch)
    .replace(/[\s\-()]/g, "");
  if (cleaned.startsWith("+88")) cleaned = cleaned.slice(3);
  else if (cleaned.startsWith("8801") && cleaned.length === 13) cleaned = cleaned.slice(2);
  if (!cleaned) return { valid: false, phone: "", empty: true };
  if (!BD_PHONE_REGEX.test(cleaned)) return { valid: false, phone: cleaned, empty: false };
  return { valid: true, phone: cleaned, empty: false };
}

function isUserPhoneVerified(profile = state.profile) {
  if (!profile) return false;
  const norm = normalizeBdPhoneInput(profile.phone || "");
  return Boolean(profile.phoneVerified === true && norm.valid);
}

async function checkPhoneAvailability(rawPhone, excludeUid = "") {
  const norm = normalizeBdPhoneInput(rawPhone);
  if (!norm.valid) {
    return { available: false, taken: false, valid: false, phone: norm.phone };
  }
  try {
    const phoneRef = doc(db, "phone_numbers", norm.phone);
    let snap = null;
    try {
      snap = await getDocFromServer(phoneRef);
    } catch {
      snap = await getDoc(phoneRef);
    }
    if (snap && snap.exists()) {
      const ownerUid = String(snap.data()?.uid || "");
      if (ownerUid && ownerUid !== excludeUid) {
        return { available: false, taken: true, valid: true, phone: norm.phone };
      }
    }
  } catch (err) {
    if (!isOfflineFirestoreErr(err)) {
      console.warn("Phone lock read check warning:", err?.code || err?.message);
    }
  }
  return { available: true, taken: false, valid: true, phone: norm.phone };
}

async function cleanupOldPhoneNumberLock(oldPhone, uid, newPhone = "") {
  const oldNorm = normalizeBdPhoneInput(oldPhone);
  const newNorm = normalizeBdPhoneInput(newPhone);
  if (!uid || !oldNorm.valid || (newNorm.valid && oldNorm.phone === newNorm.phone)) return;
  try {
    const oldRef = doc(db, "phone_numbers", oldNorm.phone);
    const oldSnap = await getDoc(oldRef);
    if (oldSnap.exists() && String(oldSnap.data()?.uid || "") === uid) {
      await deleteDoc(oldRef);
    }
  } catch {
    // Non-critical cleanup if previous lock doesn't exist
  }
}

async function claimPhoneNumberLock(rawPhone, uid, oldPhone = "", options = {}) {
  const norm = normalizeBdPhoneInput(rawPhone);
  if (!norm.valid || !uid) {
    throw new Error("INVALID_BD_PHONE");
  }
  const newRef = doc(db, "phone_numbers", norm.phone);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(newRef);
    if (snap.exists()) {
      const existingUid = String(snap.data()?.uid || "");
      if (existingUid && existingUid !== uid) {
        throw new Error("PHONE_TAKEN");
      }
    }
    tx.set(newRef, {
      uid,
      phone: norm.phone,
      updatedAtMs: Date.now()
    });
  });

  if (!options?.deferOldCleanup) {
    await cleanupOldPhoneNumberLock(oldPhone, uid, norm.phone);
  }
  return { ok: true, phone: norm.phone };
}

let pendingPhoneVerifyAction = null;

function openPhoneVerifyModal(onSuccess = null) {
  if (!state.user || !state.profile) return openAuthModal("login");
  if (isUserPhoneVerified(state.profile)) {
    if (typeof onSuccess === "function") onSuccess();
    return;
  }
  pendingPhoneVerifyAction = typeof onSuccess === "function" ? onSuccess : null;
  const input = document.getElementById("pvPhoneInput");
  const errEl = document.getElementById("pvErrorMsg");
  const modalEl = document.getElementById("phoneVerifyModal");
  if (errEl) {
    errEl.textContent = "";
    errEl.classList.add("hidden");
  }
  if (input) {
    const existingNorm = normalizeBdPhoneInput(state.profile?.phone || "");
    input.value = existingNorm.valid ? existingNorm.phone : "";
  }
  openModal("phoneVerifyModal");
  if (modalEl) applyDomLanguage(modalEl, getAppLang());
  setTimeout(() => input?.focus(), 60);
}

function requireVerifiedPhone(onVerifiedCallback = null) {
  if (!state.user || !state.profile) {
    openAuthModal("login");
    return true;
  }
  if (!isUserPhoneVerified(state.profile)) {
    openPhoneVerifyModal(onVerifiedCallback);
    return true;
  }
  return false;
}

function setupPhoneVerifyModalHandlers() {
  const form = document.getElementById("phoneVerifyForm");
  if (!form || form.dataset.wired === "1") return;
  form.dataset.wired = "1";

  const modalEl = document.getElementById("phoneVerifyModal");
  modalEl?.addEventListener("click", (e) => {
    if (e.target === modalEl) closeModal("phoneVerifyModal");
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.user || !state.profile) return openAuthModal("login");
    const lang = getAppLang();
    if (isUserPhoneVerified(state.profile)) {
      closeModal("phoneVerifyModal");
      showToast(
        t(
          "ভেরিফাইড মোবাইল নম্বর পরিবর্তন করা যাবে না। জরুরি প্রয়োজনে অ্যাডমিনের সাথে যোগাযোগ করুন।",
          "Verified mobile number cannot be changed. Please contact Admin if needed.",
          lang
        ),
        "warning"
      );
      return;
    }
    const input = document.getElementById("pvPhoneInput");
    const errEl = document.getElementById("pvErrorMsg");
    const submitBtn = document.getElementById("pvSubmitBtn");
    const showErr = (msg) => {
      if (errEl) {
        errEl.textContent = msg;
        errEl.classList.remove("hidden");
      }
      showToast(msg, "error");
    };

    if (errEl) {
      errEl.textContent = "";
      errEl.classList.add("hidden");
    }

    const phoneNorm = normalizeBdPhoneInput(input?.value || "");
    if (!phoneNorm.valid) {
      input?.focus();
      return showErr(
        t(
          "সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।",
          "Please enter a valid 11-digit Bangladeshi mobile number (e.g. 017XXXXXXXX).",
          lang
        )
      );
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = t("যাচাই হচ্ছে...", "Verifying...", lang);
    }
    try {
      const prevPhone = state.profile.phone || "";
      await claimPhoneNumberLock(phoneNorm.phone, state.user.uid, prevPhone, { deferOldCleanup: true });
      await updateDoc(doc(db, "users", state.user.uid), {
        phone: phoneNorm.phone,
        phoneVerified: true,
        updatedAt: serverTimestamp()
      });
      await cleanupOldPhoneNumberLock(prevPhone, state.user.uid, phoneNorm.phone);
      state.profile = { ...state.profile, phone: phoneNorm.phone, phoneVerified: true };
      closeModal("phoneVerifyModal");
      renderProfileView();
      showToast(t("মোবাইল নম্বর সফলভাবে ভেরিফাই হয়েছে!", "Mobile number verified successfully!", lang), "success");
      const nextAct = pendingPhoneVerifyAction;
      pendingPhoneVerifyAction = null;
      if (typeof nextAct === "function") nextAct();
    } catch (err) {
      const msg = formatFriendlyError(
        err,
        t("নম্বর ভেরিফাই করা যায়নি। আবার চেষ্টা করুন।", "Could not verify number. Please try again.", lang),
        lang
      );
      showErr(msg);
      input?.focus();
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = "Verify Your Number";
      }
    }
  });
}

function showToast(message, type = "info") {
  const container = document.getElementById("toastContainer");
  if (!container) return;
  const lang = getAppLang();
  const sanitized = sanitizeTechnicalErrorText(
    message,
    t("কাজটি সম্পন্ন করা যায়নি, আবার চেষ্টা করুন।", "Something went wrong. Please try again.", lang),
    lang
  );
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = translateText(sanitized, lang);
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3600);
}

async function copyText(text, label = "কপি করা হয়েছে!") {
  try {
    await navigator.clipboard.writeText(String(text));
    showToast(label, "success");
  } catch {
    showToast("কপি করতে সমস্যা হয়েছে, ম্যানুয়ালি কপি করুন।", "warning");
  }
}

const ADMIN_PERMISSION_GROUPS = [
  {
    id: "full_control",
    title: "অ্যাডমিন কন্ট্রোল (Full Control)",
    items: [
      {
        key: "admin_control",
        icon: "👑",
        label: "অ্যাডমিন কন্ট্রোল (Full Control)",
        desc: "সর্বোচ্চ ক্ষমতা: সব সেকশন, পাসকোড ও যেকোনো অ্যাডমিন ইমেইল এডিট/ডিলিট"
      }
    ]
  },
  {
    id: "tournament",
    title: "টুর্নামেন্ট ও ম্যাচ কন্ট্রোল",
    items: [
      { key: "categories", icon: "🗂️", label: "ক্যাটাগরি", desc: "গেম ক্যাটাগরি যোগ, এডিট ও অর্ডার" },
      { key: "matches", icon: "🎮", label: "ম্যাচ ও রেজাল্ট", desc: "ম্যাচ তৈরি, Room ID, রেজাল্ট ও রিফান্ড" },
      { key: "challenges", icon: "⚔️", label: "কাস্টম চ্যালেঞ্জ", desc: "1v1/2v2/4v4 প্রুফ রিভিউ ও পেমেন্ট" },
      { key: "disputes", icon: "🚨", label: "ডিসপিউট ও রিপোর্ট", desc: "চিটিং ও নিয়ম ভঙ্গের অভিযোগ সমাধান" },
      { key: "rules", icon: "📜", label: "Rules কন্ট্রোল", desc: "Create Match ও গেম রুলস এডিট" },
      { key: "create_settings", icon: "⚡", label: "Create / তৈরী সেটিং", desc: "কাস্টম চ্যালেঞ্জ সিস্টেম On/Off" },
      { key: "ludo_settings", icon: "🎲", label: "লুডু গেম সেটিং", desc: "টিয়ার, বেট, উইন ও কমিশন % নিয়ন্ত্রণ" }
    ]
  },
  {
    id: "wallet",
    title: "ওয়ালেট, পেমেন্ট ও অর্ডার",
    items: [
      { key: "deposits", icon: "💳", label: "ডিপোজিট", desc: "ডিপোজিট রিকোয়েস্ট Approve / Reject" },
      { key: "withdrawals", icon: "💸", label: "উইথড্র", desc: "উইথড্র পেমেন্ট ও অটো রিফান্ড" },
      { key: "topups", icon: "💎", label: "টপ-আপ ও শপ অর্ডার", desc: "ডায়মন্ড ও শপ অর্ডার ডেলিভারি" },
      { key: "payment", icon: "🏦", label: "পেমেন্ট ও লিমিট", desc: "bKash, Nagad, Rocket ও সময়সীমা" },
      { key: "topup_settings", icon: "🛍️", label: "টপ-আপ ও শপ সেটিং", desc: "ডায়মন্ড প্যাক ও শপ প্রোডাক্ট" },
      { key: "users", icon: "👥", label: "ইউজার ম্যানেজমেন্ট", desc: "ইউজার তথ্য, ব্যালেন্স যোগ ও Ban/Unban" }
    ]
  },
  {
    id: "content",
    title: "অ্যাপ কনটেন্ট, সেটিংস ও তথ্য",
    items: [
      { key: "overview", icon: "📊", label: "ড্যাশবোর্ড ও ব্রডকাস্ট", desc: "লাইভ আয়-ব্যয় ও ব্রডকাস্ট মেসেজ" },
      { key: "content", icon: "🖼️", label: "স্লাইডার ও নোটিশ", desc: "নোটিশ বার, পপআপ ও ব্যানার স্লাইডার" },
      { key: "settings", icon: "⚙️", label: "সেটিংস ও প্রোমো", desc: "অ্যাপ লোগো, রেফার, ডেইলি বোনাস, স্পিন ও প্রোমো" },
      { key: "community_chat", icon: "💬", label: "কমিউনিটি চ্যাট", desc: "চ্যাট পোল তৈরি, লোগো ও মেসেজ নিয়ন্ত্রণ" },
      { key: "quests", icon: "🎯", label: "মিশন ও টাস্ক", desc: "ডেইলি ও সাপ্তাহিক মিশন নিয়ন্ত্রণ" },
      { key: "faqs", icon: "❓", label: "প্রশ্ন ও উত্তর (FAQ)", desc: "হোম FAQ প্রশ্নোত্তর যোগ ও এডিট" },
      { key: "guides", icon: "📘", label: "FULL GUIDE", desc: "টিউটোরিয়াল ও গাইড ম্যানেজমেন্ট" },
      { key: "support", icon: "🎧", label: "Support ও সোশ্যাল", desc: "অফিসিয়াল সাপোর্ট চ্যানেল ও লিংক" },
      { key: "privacy_policy", icon: "🔒", label: "Privacy Policy", desc: "নীতিমালা ও শর্তাবলী এডিটর" },
      { key: "developer_info", icon: "💻", label: "Developer Info", desc: "ABOUT → Developer Info কাস্টমাইজ" }
    ]
  },
  {
    id: "quick",
    title: "দ্রুত কন্ট্রোল ও সুইচ",
    items: [
      { key: "quick_controls", icon: "🎛️", label: "দ্রুত কন্ট্রোল সুইচ", desc: "হাব থেকে মেইনটেন্যান্স ও ডেইলি বোনাস টগল" }
    ]
  }
];

const ADMIN_ALL_PERMISSION_KEYS = ADMIN_PERMISSION_GROUPS.flatMap((g) => g.items.map((it) => it.key));

const ADMIN_PERMISSION_META = Object.fromEntries(
  ADMIN_PERMISSION_GROUPS.flatMap((g) => g.items.map((it) => [it.key, it]))
);

const ADMIN_PAGE_PERMISSION_MAP = {
  admin_access: "__super_admin__",
  overview: "overview",
  categories: "categories",
  category_form: "categories",
  matches: "matches",
  matches_cat: "matches",
  match_form: "matches",
  match_room: "matches",
  match_result: "matches",
  match_preview: "matches",
  match_roster: "matches",
  challenges: "challenges",
  challenge_room: "challenges",
  challenge_ban_refund: "challenges",
  disputes: "disputes",
  rules: "rules",
  rule_create_match: "rules",
  rule_form: "rules",
  create_settings: "create_settings",
  ludo_settings: "ludo_settings",
  deposits: "deposits",
  deposit_reject: "deposits",
  withdrawals: "withdrawals",
  topups: "topups",
  payment: "payment",
  topup_settings: "topup_settings",
  topup_packages: "topup_settings",
  topup_package_add: "topup_settings",
  shop_products: "topup_settings",
  shop_product_add: "topup_settings",
  users: "users",
  user_inspect: "users",
  user_add_balance: "users",
  content: "content",
  content_notice: "content",
  content_popup: "content",
  content_popup_form: "content",
  content_banner: "content",
  content_banner_form: "content",
  settings: "settings",
  settings_logo: "settings",
  settings_general: "settings",
  settings_daily_bonus: "settings",
  settings_spin: "settings",
  settings_promo: "settings",
  settings_passcode: "__super_admin__",
  community_chat: "community_chat",
  quests: "quests",
  quest_add: "quests",
  faqs: "faqs",
  faq_add: "faqs",
  guides: "guides",
  guide_add: "guides",
  support: "support",
  privacy_policy: "privacy_policy",
  developer_info: "developer_info",
  image_preview: "__any_admin__",
  text_preview: "__any_admin__",
  dev_preview: "__any_admin__"
};

function normalizeAdminEmailKey(email) {
  return String(email || "").trim().toLowerCase();
}

function generateRolePassSalt() {
  const bytes = new Uint8Array(12);
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hashRolePasscode(passcode, salt) {
  const raw = `${String(salt || "")}::${String(passcode || "")}`;
  if (typeof window !== "undefined" && window.crypto?.subtle) {
    const enc = new TextEncoder().encode(raw);
    const buf = await window.crypto.subtle.digest("SHA-256", enc);
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  let h1 = 0x811c9dc5;
  let h2 = 0xdeadbeef;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, "0") +
    (h2 >>> 0).toString(16).padStart(8, "0")
  ).repeat(4);
}

function isRootAdminEmail(user = state.user) {
  return Boolean(
    user &&
    user.email &&
    normalizeAdminEmailKey(user.email) === normalizeAdminEmailKey(BRAND_CONFIG.adminEmail) &&
    user.emailVerified === true
  );
}

function isActiveRootOwner(user = state.user) {
  return Boolean(
    isRootAdminEmail(user) &&
    state.rootStatusLoaded === true &&
    state.rootRevoked !== true &&
    !state.delegatedAdminRole
  );
}

function isStrictSuperAdminUser(user) {
  return isRootAdminEmail(user);
}

function isStrictAdminUser(user) {
  return isActiveRootOwner(user);
}

function getDelegatedGrantedList(role) {
  if (!role || role.active !== true) return [];
  if (Array.isArray(role.grantedList) && role.grantedList.length) {
    return role.grantedList.filter((k) => ADMIN_ALL_PERMISSION_KEYS.includes(k));
  }
  if (role.permissions && typeof role.permissions === "object") {
    return ADMIN_ALL_PERMISSION_KEYS.filter((k) => role.permissions[k] === true);
  }
  return [];
}

function syncComputedAdminState(user = state.user) {
  const isRootActive = isActiveRootOwner(user);
  if (isRootActive) {
    state.isSuperAdmin = true;
    state.isAdmin = true;
    return true;
  }

  const emailKey = normalizeAdminEmailKey(user?.email || "");
  const role = state.delegatedAdminRole;
  const granted = getDelegatedGrantedList(role);
  const hasDelegated = Boolean(
    user &&
    emailKey &&
    user.emailVerified === true &&
    role &&
    role.active === true &&
    normalizeAdminEmailKey(role.email) === emailKey &&
    granted.length > 0
  );
  state.isSuperAdmin = hasDelegated && granted.includes("admin_control");
  state.isAdmin = hasDelegated;
  if (!hasDelegated) {
    state.adminUnlocked = false;
    state.unlockedPassHash = "";
    state.adminPageStack = [];
    document.body.classList.remove("admin-fullscreen-active");
  }
  return hasDelegated;
}

function hasAdminPermission(permKey) {
  if (state.isSuperAdmin) return true;
  if (!state.isAdmin || !state.delegatedAdminRole || state.delegatedAdminRole.active !== true) return false;
  const granted = getDelegatedGrantedList(state.delegatedAdminRole);
  return granted.includes("admin_control") || granted.includes(permKey);
}

function hasAnyAdminPermission(keys = []) {
  if (state.isSuperAdmin) return true;
  return Array.isArray(keys) && keys.some((k) => hasAdminPermission(k));
}

function canAccessAdminPage(pageType) {
  const req = ADMIN_PAGE_PERMISSION_MAP[pageType];
  if (!req) return state.isSuperAdmin;
  if (req === "__super_admin__") return state.isSuperAdmin;
  if (req === "__any_admin__") return state.isAdmin;
  return hasAdminPermission(req);
}

function countRemainingFullControlAdmins(excludeEmailKey = "") {
  const excl = normalizeAdminEmailKey(excludeEmailKey);
  const rootEmail = normalizeAdminEmailKey(BRAND_CONFIG.adminEmail);
  const roles = Array.isArray(state.adminRoles) ? state.adminRoles : [];
  let count = roles.filter((r) => {
    const em = normalizeAdminEmailKey(r.email);
    return em !== excl && r.active === true && getDelegatedGrantedList(r).includes("admin_control");
  }).length;
  const rootManagedInRoles = roles.some((r) => normalizeAdminEmailKey(r.email) === rootEmail);
  if (!state.rootRevoked && !rootManagedInRoles && rootEmail !== excl) {
    count += 1;
  }
  return count;
}

function formatDateTimeBD(ms) {
  if (!ms) return { time: "--:--", date: "--/--/----", dateKey: "other" };
  const d = new Date(Number(ms));
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return { time, date: `${dd}-${mm}-${yyyy}`, dateKey: `${yyyy}-${mm}-${dd}` };
}

function formatCountdown(targetMs) {
  const diff = Number(targetMs) - Date.now();
  if (diff <= 0) return { ended: true, text: "00 : 00 : 00" };
  const totalSec = Math.floor(diff / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return {
    ended: false,
    text: `${String(hrs).padStart(2, "0")} : ${String(mins).padStart(2, "0")} : ${String(secs).padStart(2, "0")}`
  };
}

function getDateGroupLabel(dateKey, formattedDate) {
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const tom = new Date(now.getTime() + 86400000);
  const tomKey = `${tom.getFullYear()}-${String(tom.getMonth() + 1).padStart(2, "0")}-${String(tom.getDate()).padStart(2, "0")}`;
  if (dateKey === todayKey) return `আজকের ম্যাচ (${formattedDate})`;
  if (dateKey === tomKey) return `আগামীকালের ম্যাচ (${formattedDate})`;
  return `ম্যাচের সময়সূচি (${formattedDate})`;
}

function getBdPeriodInfo(ms = Date.now()) {
  const bdMs = Number(ms || Date.now()) + 6 * 3600 * 1000;
  const d = new Date(bdMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const dateKey = `${year}-${month}-${day}`;
  const jan1 = new Date(Date.UTC(year, 0, 1));
  const dayOfYear = Math.floor((d - jan1) / 86400000) + 1;
  const weekNum = String(Math.ceil((dayOfYear + jan1.getUTCDay()) / 7)).padStart(2, "0");
  return {
    dateKey,
    weekKey: `${year}-W${weekNum}`,
    hhmm: `${hh}:${mm}`,
    minutesNow: d.getUTCHours() * 60 + d.getUTCMinutes()
  };
}

let sharedAudioCtx = null;
const lastSoundPlayedAt = new Map();
const localCreatedNotifIds = new Set();

function ensureAudioContextUnlocked() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx) sharedAudioCtx = new AudioCtx();
    if (sharedAudioCtx.state === "suspended") {
      sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

window.addEventListener("pointerdown", () => ensureAudioContextUnlocked(), { passive: true });
window.addEventListener("keydown", () => ensureAudioContextUnlocked(), { passive: true });

function playReminderAlertSound(subtle = false) {
  try {
    const ctx = ensureAudioContextUnlocked();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = subtle ? [660, 880] : [659.25, 880, 1046.5];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.13);
      gain.gain.setValueAtTime(0.001, now + idx * 0.13);
      gain.gain.exponentialRampToValueAtTime(subtle ? 0.08 : 0.18, now + idx * 0.13 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.13 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.13);
      osc.stop(now + idx * 0.13 + 0.25);
    });
  } catch {
    // Ignore audio context restriction errors
  }
}

function playUiSound(kind = "notify") {
  try {
    const nowMs = Date.now();
    const prevMs = Number(lastSoundPlayedAt.get(kind) || 0);
    const cooldown = kind === "chat_send" ? 160 : 900;
    if (nowMs - prevMs < cooldown) return;
    if (kind === "notify" && nowMs - Number(lastSoundPlayedAt.get("deposit") || 0) < 1600) {
      return;
    }
    lastSoundPlayedAt.set(kind, nowMs);

    const ctx = ensureAudioContextUnlocked();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (kind === "chat_send") {
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = "sine";
      osc1.frequency.setValueAtTime(480, now);
      osc1.frequency.exponentialRampToValueAtTime(920, now + 0.075);
      gain1.gain.setValueAtTime(0.001, now);
      gain1.gain.exponentialRampToValueAtTime(0.16, now + 0.014);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.11);

      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = "triangle";
      osc2.frequency.setValueAtTime(1174.66, now + 0.045);
      gain2.gain.setValueAtTime(0.001, now + 0.045);
      gain2.gain.exponentialRampToValueAtTime(0.09, now + 0.06);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(now + 0.045);
      osc2.stop(now + 0.17);
      return;
    }

    const presets = {
      match_create: { freqs: [523.25, 659.25, 783.99, 1046.5], step: 0.085, dur: 0.22, vol: 0.16, type: "triangle" },
      join: { freqs: [587.33, 739.99, 880, 1174.66], step: 0.075, dur: 0.24, vol: 0.18, type: "triangle" },
      deposit: { freqs: [880, 1174.66, 1318.51, 1760], step: 0.065, dur: 0.28, vol: 0.22, type: "triangle" },
      notify: { freqs: [783.99, 1046.5], step: 0.11, dur: 0.22, vol: 0.15, type: "sine" }
    };
    const p = presets[kind] || presets.notify;
    p.freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = p.type;
      const t0 = now + idx * p.step;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.exponentialRampToValueAtTime(p.vol, t0 + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + p.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + p.dur + 0.02);
    });
  } catch {
    // Ignore audio context restriction errors
  }
}

let activeSpinAudioStops = [];

function stopActiveSpinSound() {
  if (!activeSpinAudioStops.length) return;
  const stops = activeSpinAudioStops;
  activeSpinAudioStops = [];
  stops.forEach((fn) => {
    try {
      fn();
    } catch {
      // Ignore already stopped audio nodes
    }
  });
}

function playSpinWheelSound(durationMs = 4550) {
  try {
    stopActiveSpinSound();
    const ctx = ensureAudioContextUnlocked();
    if (!ctx) return;

    const totalSec = Math.max(2, durationMs / 1000);
    const tickCount = 44;
    const baseTime = ctx.currentTime + 0.02;
    let prevOffset = -1;

    for (let i = 0; i < tickCount; i++) {
      const progress = i / tickCount;
      // Matches CSS ease-out wheel deceleration: fast ticks at start, slowing gradually near stop
      let offset = totalSec * (1 - Math.pow(1 - progress, 3.15));
      if (prevOffset >= 0 && offset - prevOffset < 0.045) {
        offset = prevOffset + 0.045;
      }
      if (offset > totalSec - 0.06) break;
      prevOffset = offset;

      const t0 = baseTime + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const freqStart = 1120 - progress * 240 + (i % 2 === 0 ? 70 : -40);

      osc.type = "triangle";
      osc.frequency.setValueAtTime(freqStart, t0);
      osc.frequency.exponentialRampToValueAtTime(290, t0 + 0.026);

      const peakVol = Math.max(0.08, 0.16 - progress * 0.04);
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.exponentialRampToValueAtTime(peakVol, t0 + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.032);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.036);

      activeSpinAudioStops.push(() => {
        osc.stop();
        osc.disconnect();
        gain.disconnect();
      });
    }
  } catch {
    // Ignore audio context restriction errors
  }
}

function playSpinOutcomeSound(won = false) {
  try {
    const ctx = ensureAudioContextUnlocked();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = won ? [587.33, 739.99, 880, 1174.66] : [523.25, 440];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t0 = now + idx * (won ? 0.07 : 0.1);
      osc.type = won ? "triangle" : "sine";
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.exponentialRampToValueAtTime(won ? 0.19 : 0.11, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + (won ? 0.28 : 0.2));
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.3);
    });
  } catch {
    // Ignore audio context restriction errors
  }
}

async function showMatchPushNotification(title, body, tag = "bd-reminder") {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === "function") {
        await reg.showNotification(title, {
          body,
          icon: "./pwa-192x192.png",
          badge: "./pwa-192x192.png",
          tag,
          vibrate: [200, 100, 200]
        });
        return;
      }
    }
    new Notification(title, { body, icon: "./pwa-192x192.png", tag });
  } catch {
    // Fallback safely
  }
}

async function requestNotificationPermissionPrompt(explicit = false) {
  if (!("Notification" in window)) {
    if (explicit) showToast("এই ব্রাউজার পুশ নোটিফিকেশন সাপোর্ট করে না।", "warning");
    return "unsupported";
  }
  if (Notification.permission === "granted") {
    if (explicit) showToast("পুশ নোটিফিকেশন আগে থেকেই চালু আছে!", "success");
    return "granted";
  }
  if (Notification.permission === "denied") {
    if (explicit) showToast("ব্রাউজার সেটিংস থেকে Notifications Allow করুন।", "warning");
    return "denied";
  }
  try {
    const res = await Notification.requestPermission();
    if (res === "granted") {
      showToast("লাইভ পুশ ও সাউন্ড নোটিফিকেশন চালু হয়েছে!", "success");
    } else if (explicit) {
      showToast("নোটিফিকেশন অনুমতি দেওয়া হয়নি।", "warning");
    }
    return res;
  } catch {
    return Notification.permission;
  }
}

function showJoinCelebrationOverlay(slotNum, matchTitle = "") {
  document.querySelector(".join-celebration-overlay")?.remove();
  const overlay = document.createElement("div");
  overlay.className = "join-celebration-overlay";
  overlay.innerHTML = `
    <div class="join-celebration-card" role="status" aria-live="polite">
      <div class="join-celebration-ring">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" class="join-celebration-check">
          <path d="M5 13l4 4L19 7" />
        </svg>
      </div>
      <h3 class="join-celebration-title">ম্যাচে জয়েন সফল!</h3>
      <p class="join-celebration-sub">${esc(matchTitle || "BooyahDesk Tournament")}</p>
      <span class="join-celebration-slot">স্লট #${esc(slotNum)} নিশ্চিত ✓</span>
    </div>
  `;
  const removeOverlay = () => overlay.remove();
  overlay.addEventListener("click", removeOverlay);
  document.body.appendChild(overlay);
  setTimeout(removeOverlay, 2400);
}

async function publishBroadcastNotification(title, message, type = "info") {
  if (!state.isAdmin) return;
  try {
    const nid = `notif_all_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    localCreatedNotifIds.add(nid);
    await setDoc(doc(db, "notifications", nid), {
      id: nid,
      uid: "ALL",
      title: String(title || "BooyahDesk আপডেট").slice(0, 120),
      message: String(message || "").slice(0, 260),
      type,
      read: false,
      createdAtMs: Date.now(),
      createdAt: serverTimestamp()
    });
  } catch {
    // Do not block primary admin write if broadcast fails
  }
}

// ============================================================================
// Navigation & Modals
// ============================================================================
const VIEW_SEO_META = {
  home: {
    title: "BooyahDesk – Free Fire টুর্নামেন্ট ও ই-স্পোর্টস প্ল্যাটফর্ম",
    desc: "BooyahDesk-এ প্রতিদিন Free Fire কাস্টম ম্যাচ, BR, Clash Squad ও Lone Wolf টুর্নামেন্ট খেলুন। ইনস্ট্যান্ট bKash, Nagad ও Rocket পেমেন্ট পান।"
  },
  matches: {
    title: "চলমান ও ফ্রি ফায়ার ম্যাচসমূহ | BooyahDesk",
    desc: "Free Fire BR, Clash Squad, Lone Wolf, Katana vs Katana ও Free ম্যাচের লাইভ কাউন্টডাউন, স্লট এবং Room ID দেখুন BooyahDesk-এ।"
  },
  "match-details": {
    title: "ম্যাচ ডিটেইলস ও স্লট লিস্ট | BooyahDesk",
    desc: "টুর্নামেন্টের বিস্তারিত সময়সূচি, প্রাইজ ডিস্ট্রিবিউশন, রুলস এবং অংশগ্রহণকারী প্লেয়ার লিস্ট দেখুন।"
  },
  challenges: {
    title: "1v1 ও 4v4 কাস্টম রুম চ্যালেঞ্জ | BooyahDesk",
    desc: "BooyahDesk-এ নিজের 1v1, 2v2 বা 4v4 কাস্টম চ্যালেঞ্জ তৈরি করুন বা অন্য প্লেয়ারের চ্যালেঞ্জ একসেপ্ট করে নগদ পুরস্কার জিতুন।"
  },
  leaderboard: {
    title: "টপ কিলার ও উইনার লিডারবোর্ড | BooyahDesk",
    desc: "BooyahDesk-এর সেরা Free Fire প্লেয়ার, সর্বোচ্চ কিল ও পুরস্কার বিজয়ীদের লাইভ র‍্যাংকিং ও লিডারবোর্ড দেখুন।"
  },
  wallet: {
    title: "ওয়ালেট, bKash/Nagad ডিপোজিট ও ডায়মন্ড স্টোর | BooyahDesk",
    desc: "bKash, Nagad ও Rocket-এ দ্রুত ডিপোজিট, উইনিং ব্যালেন্স উইথড্র এবং Free Fire ডায়মন্ড টপ-আপ করুন BooyahDesk ওয়ালেটে।"
  },
  profile: {
    title: "প্লেয়ার প্রোফাইল ও প্রোমো কোড | BooyahDesk",
    desc: "আপনার BooyahDesk গেমিং প্রোফাইল, ব্যালেন্স, প্রোমো কোড ও কমিউনিটি পরিচালনা করুন।"
  },
  others: {
    title: "Others – Top Up & Shop | BooyahDesk",
    desc: "BooyahDesk ডায়মন্ড টপ-আপ ও গেমিং প্রোডাক্ট শপ।"
  },
  topup: {
    title: "ডায়মন্ড টপ-আপ শপ | BooyahDesk",
    desc: "সরাসরি ওয়ালেট ব্যালেন্স থেকে Free Fire ডায়মন্ড ও মেম্বারশিপ অর্ডার করুন।"
  },
  shop: {
    title: "গেমিং প্রোডাক্ট শপ | BooyahDesk",
    desc: "Booyah Pass, Level Up Pass ও ইন-গেম আইটেম ব্রাউজ এবং অর্ডার করুন।"
  },
  rules: {
    title: "গেম রুলস ও নিয়মাবলী (Rules) | BooyahDesk",
    desc: "BooyahDesk-এর BR Match, Clash Squad, Lone Wolf ও Custom Challenge গেম রুলস দেখুন।"
  },
  refer: {
    title: "Refer & Earn — বন্ধুদের রেফার করুন | BooyahDesk",
    desc: "আপনার BooyahDesk রেফার কোড শেয়ার করে বন্ধুদের ইনভাইট করুন এবং প্রতিটি সফল রেফারে বোনাস ও লিডারবোর্ডে শীর্ষ স্থান অর্জন করুন।"
  },
  "community-chat": {
    title: "Community Chat | BooyahDesk",
    desc: "BooyahDesk-এর সকল খেলোয়াড়দের সাথে লাইভ কমিউনিটি চ্যাট করুন।"
  },
  privacy: {
    title: "Privacy Policy | BooyahDesk",
    desc: "BooyahDesk Privacy Policy — how we collect, use, protect, and manage your account and tournament data."
  },
  ludo: {
    title: "Ludo Game – 1v1 Cash Match | BooyahDesk",
    desc: "রিয়েল-টাইম 1v1 লুডু ম্যাচ খেলুন এবং সরাসরি Winning Balance-এ টাকা জিতুন।"
  },
  admin: {
    title: "অ্যাডমিন কন্ট্রোল প্যানেল | BooyahDesk",
    desc: "BooyahDesk ম্যাচ, ওয়ালেট, স্পিন এবং ইউজার ম্যানেজমেন্ট ড্যাশবোর্ড।"
  }
};

let activeChatRecorderCleanup = null;
let activeChallengeChatRecorderCleanup = null;

function cleanupCommunityChatResources() {
  if (typeof activeChatRecorderCleanup === "function") {
    activeChatRecorderCleanup();
    activeChatRecorderCleanup = null;
  }
  if (typeof state.chatUnsub === "function") {
    state.chatUnsub();
    state.chatUnsub = null;
  }
  if (typeof state.chatPollUnsub === "function") {
    state.chatPollUnsub();
    state.chatPollUnsub = null;
  }
}

function cleanupAdminChatPollListener() {
  if (typeof state.admPollUnsub === "function") {
    state.admPollUnsub();
    state.admPollUnsub = null;
  }
}

function cleanupChallengeChatResources() {
  if (typeof activeChallengeChatRecorderCleanup === "function") {
    activeChallengeChatRecorderCleanup();
    activeChallengeChatRecorderCleanup = null;
  }
  if (typeof state.challengeChatUnsub === "function") {
    state.challengeChatUnsub();
    state.challengeChatUnsub = null;
  }
}

function navigateTo(view) {
  if (view === "admin" && !state.isAdmin) {
    showToast("শুধুমাত্র অনুমোদিত অ্যাডমিন প্রবেশ করতে পারবেন।", "error");
    return;
  }
  const phoneGatedViews = ["wallet", "matches", "match-details", "challenges", "topup", "shop", "ludo"];
  if (phoneGatedViews.includes(view) && state.user && state.profile && !isUserPhoneVerified(state.profile)) {
    openPhoneVerifyModal(() => navigateTo(view));
    return;
  }
  const prevView = state.activeView;
  if (prevView === "community-chat" && view !== "community-chat") {
    cleanupCommunityChatResources();
  }
  if (prevView === "admin" && view !== "admin") {
    cleanupAdminChatPollListener();
  }
  state.activeView = view;
  document.body.dataset.view = view;
  if (view !== "admin") {
    closeAdminFullscreenTextEditor(false);
    document.body.classList.remove("admin-fullscreen-active");
  }
  const seo = VIEW_SEO_META[view] || VIEW_SEO_META.home;
  const activeLang = getAppLang();
  document.title = translateText(seo.title, activeLang);
  const descEl = document.querySelector('meta[name="description"]');
  if (descEl) descEl.setAttribute("content", translateText(seo.desc, activeLang));

  document.querySelectorAll(".view-section").forEach((sec) => {
    sec.classList.toggle("active", sec.id === `view-${view}`);
  });
  document.querySelectorAll(".bottom-nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.nav === view || (view === "match-details" && btn.dataset.nav === "matches"));
  });
  window.scrollTo({ top: 0, behavior: "smooth" });
  renderAll();
  if (view === "ludo" && state.user) {
    checkAndResumeActiveLudoMatch();
  }
}

function syncBodyModalOpenState() {
  const anyOpen = [...document.querySelectorAll(".modal-backdrop")].some(
    (el) => !el.classList.contains("hidden")
  );
  document.body.classList.toggle("modal-open", anyOpen);
}

function openModal(id) {
  const m = document.getElementById(id);
  if (m) m.classList.remove("hidden");
  syncBodyModalOpenState();
}

function closeModal(id) {
  const m = document.getElementById(id);
  if (m) m.classList.add("hidden");
  syncBodyModalOpenState();
  if (id === "infoModal") {
    stopActiveSpinSound();
    cleanupChallengeChatResources();
    const body = document.getElementById("infoModalBody");
    if (body) body.onclick = null;
    m?.querySelector(".modal-card")?.classList.remove("modal-lg");
  }
}

document.addEventListener("click", (e) => {
  const closeBtn = e.target.closest("[data-close-modal]");
  if (closeBtn) closeModal(closeBtn.dataset.closeModal);

  if (e.target && (e.target.id === "prizePoolModal" || e.target.id === "priceMoneyModal")) {
    closeModal(e.target.id);
  }

  const navBtn = e.target.closest("[data-nav]");
  if (navBtn) {
    if (navBtn.dataset.nav === "matches") {
      if (navBtn.classList.contains("bottom-nav-btn")) {
        state.activeCategory = null;
      }
      state.matchTab = "ongoing";
      state.matchStatusFilter = "upcoming";
    }
    navigateTo(navBtn.dataset.nav);
  }

  const openAuthBtn = e.target.closest("[data-open-auth]");
  if (openAuthBtn) openAuthModal(openAuthBtn.dataset.openAuth || "login");
});

const TOP_PRIZE_LABELS = [
  "Winner",
  "2nd Position",
  "3rd Position",
  "4th Position",
  "5th Position",
  "6th Position",
  "7th Position",
  "8th Position",
  "9th Position",
  "10th Position"
];

function getTopPrizeRankLabel(pos) {
  return TOP_PRIZE_LABELS[pos - 1] || `${pos}th Position`;
}

function generateMatchNumber() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function getMatchDisplayNumber(match) {
  if (match?.matchNumber && String(match.matchNumber).trim()) {
    return String(match.matchNumber).trim();
  }
  const raw = String(match?.id || "");
  const digits = raw.replace(/\D/g, "");
  if (digits.length >= 6) return digits.slice(-6);
  let hash = 216674;
  for (let i = 0; i < raw.length; i++) {
    hash = (hash * 33 + raw.charCodeAt(i)) % 900000;
  }
  return String(100000 + Math.abs(hash));
}

function inferPositionFromRankText(rankText) {
  const txt = String(rankText || "").toLowerCase().trim();
  if (!txt || txt.includes("per kill") || txt.includes("winner pool") || txt.includes("প্রাইজ পুল")) return 0;
  if (txt === "winner" || txt.includes("1st") || txt.includes("booyah")) return 1;
  const numMatch = txt.match(/(\d+)/);
  if (numMatch) {
    const n = Number(numMatch[1]);
    if (n >= 1 && n <= 10) return n;
  }
  return 0;
}

function normalizeTopPrizesList(list) {
  if (!Array.isArray(list)) return [];
  const byPos = new Map();
  list.forEach((item) => {
    const pos = Number(item?.position || inferPositionFromRankText(item?.rank));
    const amt = Math.round(Number(item?.amount || 0));
    if (pos >= 1 && pos <= 10 && Number.isFinite(amt) && amt > 0) {
      byPos.set(pos, { position: pos, rank: getTopPrizeRankLabel(pos), amount: amt });
    }
  });
  return [...byPos.values()].sort((a, b) => a.position - b.position);
}

function extractMatchTopPrizes(match) {
  if (Array.isArray(match?.topPrizes) && match.topPrizes.length) {
    return normalizeTopPrizesList(match.topPrizes);
  }
  if (Array.isArray(match?.prizeBreakdown) && match.prizeBreakdown.length) {
    return normalizeTopPrizesList(match.prizeBreakdown);
  }
  return [];
}

function syncPriceMoneyTriggerDisplay(topPrizes) {
  const hiddenEl = document.getElementById("admMTopPrizesJson");
  const btnEl = document.getElementById("admMPriceMoneyBtn");
  const labelEl = document.getElementById("admMPriceMoneyLabel");
  const clean = normalizeTopPrizesList(topPrizes);
  if (hiddenEl) hiddenEl.value = JSON.stringify(clean);
  if (!labelEl) return;
  if (!clean.length) {
    labelEl.textContent = "প্রাইজ মানি সেট করুন (১–১০ পজিশন)";
    btnEl?.classList.remove("has-values");
    return;
  }
  const preview = clean
    .slice(0, 3)
    .map((p) => `${p.position === 1 ? "Winner" : `${p.position}th`.replace("2th", "2nd").replace("3th", "3rd")}: ৳${p.amount}`)
    .join(" · ");
  const extra = clean.length > 3 ? ` +${clean.length - 3}টি` : "";
  labelEl.textContent = `${clean.length}টি পজিশন (${preview}${extra})`;
  btnEl?.classList.add("has-values");
}

function openPriceMoneyModal() {
  const grid = document.getElementById("priceMoneyInputsGrid");
  const hiddenEl = document.getElementById("admMTopPrizesJson");
  if (!grid || !hiddenEl) return;

  let current = [];
  try {
    current = normalizeTopPrizesList(JSON.parse(hiddenEl.value || "[]"));
  } catch {
    current = [];
  }
  const valMap = new Map(current.map((item) => [item.position, item.amount]));

  grid.innerHTML = Array.from({ length: 10 }, (_, idx) => {
    const pos = idx + 1;
    const label = getTopPrizeRankLabel(pos);
    const tierClass = pos <= 3 ? ` pm-tier-${pos}` : "";
    const existingVal = valMap.has(pos) ? String(valMap.get(pos)) : "";
    const badgeContent = pos === 1 ? "♛" : pos === 2 ? "2" : pos === 3 ? "3" : String(pos);
    return `
      <div class="pm-pos-row${tierClass}">
        <label class="pm-pos-head" for="pmPosInput${pos}">
          <span class="pm-pos-badge">${badgeContent}</span>
          <span>${esc(label)}</span>
        </label>
        <div class="pm-pos-input-wrap">
          <span class="pm-pos-currency">৳</span>
          <input id="pmPosInput${pos}" class="pm-pos-input" type="number" min="0" step="1" data-pm-pos="${pos}" placeholder="খালি (ঐচ্ছিক)" value="${esc(existingVal)}" />
        </div>
      </div>
    `;
  }).join("");

  const clearBtn = document.getElementById("pmClearAllBtn");
  const applyBtn = document.getElementById("pmApplyBtn");
  if (clearBtn) {
    clearBtn.onclick = () => {
      grid.querySelectorAll("[data-pm-pos]").forEach((inp) => {
        inp.value = "";
      });
    };
  }
  if (applyBtn) {
    applyBtn.onclick = () => {
      const nextList = [];
      grid.querySelectorAll("[data-pm-pos]").forEach((inp) => {
        const pos = Number(inp.dataset.pmPos);
        const raw = inp.value.trim();
        if (raw !== "") {
          const amt = Math.round(Number(raw));
          if (Number.isFinite(amt) && amt > 0) {
            nextList.push({ position: pos, rank: getTopPrizeRankLabel(pos), amount: amt });
          }
        }
      });
      syncPriceMoneyTriggerDisplay(nextList);
      closeModal("priceMoneyModal");
    };
  }

  openModal("priceMoneyModal");
}

function getPrizeRankVisualHtml(pos) {
  if (pos === 1) {
    return {
      tierClass: "pp-tier-1",
      subLabel: "Grand Champion",
      iconHtml: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 18h18v2H3v-2zm0-2l-1-9 5.5 4L12 4l4.5 7L22 7l-1 9H3z"/></svg>`
    };
  }
  if (pos === 2) {
    return {
      tierClass: "pp-tier-2",
      subLabel: "1st Runner-Up",
      iconHtml: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="14" r="6"/><path stroke-linecap="round" stroke-linejoin="round" d="M8.5 3h7l-1.8 5h-3.4L8.5 3z"/><path stroke-linecap="round" stroke-linejoin="round" d="M12 11.2l.8 1.6 1.7.2-1.2 1.2.3 1.7-1.6-.8-1.6.8.3-1.7-1.2-1.2 1.7-.2.8-1.6z"/></svg>`
    };
  }
  if (pos === 3) {
    return {
      tierClass: "pp-tier-3",
      subLabel: "2nd Runner-Up",
      iconHtml: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M12 3l6 2.5v5.8c0 4.3-2.6 7.9-6 9.7-3.4-1.8-6-5.4-6-9.7V5.5L12 3z"/><path stroke-linecap="round" stroke-linejoin="round" d="M9.8 11.5l1.5 1.5 3-3.2"/></svg>`
    };
  }
  return {
    tierClass: "",
    subLabel: "",
    iconHtml: `<span>#${pos}</span>`
  };
}

function getConfiguredGameRulesList() {
  return Array.isArray(state.appConfig?.gameRules) && state.appConfig.gameRules.length
    ? state.appConfig.gameRules
    : DEFAULT_APP_CONFIG.gameRules;
}

function syncAdminMatchRuleSelect(preferredRuleId = "", legacyRulesText = "") {
  const sel = document.getElementById("admMRuleSelect");
  const legacyEl = document.getElementById("admMLegacyRules");
  const hintEl = document.getElementById("admMRulePreviewHint");
  if (!sel) return;

  const rulesList = getConfiguredGameRulesList();
  let optsHtml = rulesList
    .map((r) => `<option value="${esc(r.id)}">${esc(r.name || "GAME RULES")}</option>`)
    .join("");

  let targetVal = "";
  if (preferredRuleId && rulesList.some((r) => r.id === preferredRuleId)) {
    targetVal = preferredRuleId;
  } else if (legacyRulesText) {
    const cleanLegacy = String(legacyRulesText).trim();
    const matched = rulesList.find((r) => String(r.rules || "").trim() === cleanLegacy);
    if (matched) {
      targetVal = matched.id;
    } else if (cleanLegacy) {
      optsHtml += `<option value="__legacy__">আগের সেভ করা রুলস (Custom)</option>`;
      targetVal = "__legacy__";
      if (legacyEl) legacyEl.value = cleanLegacy;
    }
  }

  if (!targetVal && rulesList.length) {
    const catId = document.getElementById("admMCat")?.value || "";
    const catObj = state.categories.find((c) => c.id === catId);
    const catName = String(catObj?.name || "").toLowerCase();
    const autoMatch = rulesList.find((r) => {
      const rName = String(r.name || "").toLowerCase();
      return (catName && (rName.includes(catName) || catName.includes(rName))) || (catId && String(r.id || "").includes(catId.replace("-", "_")));
    });
    targetVal = (autoMatch || rulesList[0]).id;
  }

  if (legacyEl && targetVal !== "__legacy__") legacyEl.value = "";
  sel.innerHTML = optsHtml;
  if (targetVal) sel.value = targetVal;

  if (hintEl) {
    const selectedRule = rulesList.find((r) => r.id === sel.value);
    const txt = sel.value === "__legacy__" ? (legacyEl?.value || "") : (selectedRule?.rules || "");
    const firstLine = String(txt).split("\n")[0].trim();
    hintEl.textContent = firstLine ? `প্রিভিউ: ${firstLine.slice(0, 85)}${firstLine.length > 85 ? "..." : ""}` : "";
  }
}

function openTournamentPrizePoolModal(match) {
  const body = document.getElementById("prizePoolModalBody");
  if (!body || !match) return;

  const matchNo = getMatchDisplayNumber(match);
  const topPrizes = extractMatchTopPrizes(match);
  const perKillAmt = Number(match.perKill || 0);
  const totalPrizeAmt = Number(match.totalPrize || 0);

  const ranksHtml = topPrizes.length
    ? topPrizes
        .map((item) => {
          const vis = getPrizeRankVisualHtml(item.position);
          return `
            <div class="pp-rank-row ${vis.tierClass}">
              <div class="pp-rank-left">
                <span class="pp-medal-badge">${vis.iconHtml}</span>
                <div class="pp-rank-info">
                  <span class="pp-rank-label">${esc(item.rank)}</span>
                  ${vis.subLabel ? `<span class="pp-rank-sub">${vis.subLabel}</span>` : ""}
                </div>
              </div>
              <strong class="pp-rank-amount tabular">${item.amount} Taka</strong>
            </div>
          `;
        })
        .join("")
    : `<div class="pp-empty-ranks">টপ পজিশন ভিত্তিক আলাদা প্রাইজ মানি সেট করা হয়নি।</div>`;

  body.innerHTML = `
    <div class="pp-hero-header">
      <div class="pp-trophy-emblem" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path stroke-linecap="round" stroke-linejoin="round" d="M8 21h8m-4-4v4m-4.5-9.5A4.5 4.5 0 0012 16a4.5 4.5 0 004.5-4.5V4h-9v7.5z"/>
          <path stroke-linecap="round" stroke-linejoin="round" d="M7.5 6H5a2 2 0 00-2 2v1a3 3 0 003 3h1.5M16.5 6H19a2 2 0 012 2v1a3 3 0 01-3 3h-1.5"/>
        </svg>
      </div>
      <div class="pp-header-copy">
        <h3 class="pp-title">Tournament Prize Pool</h3>
        <p class="pp-subtitle">
          <span class="pp-match-name">${esc(match.title || "Match")}</span>
          <span class="pp-sep">||</span>
          <span class="pp-match-no tabular">Match No.${esc(matchNo)}</span>
        </p>
      </div>
      <button type="button" class="pp-close-btn" data-close-modal="prizePoolModal" aria-label="বন্ধ করুন">&#10005;</button>
    </div>

    <div class="pp-body">
      <div class="pp-ranks-list">${ranksHtml}</div>

      <div class="pp-summary-footer">
        <div class="pp-summary-grid-2">
          <div class="pp-summary-chip">
            <span class="pp-summary-icon flame" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="currentColor">
                <path d="M13.5 2.2c.4 2.4-.5 4.3-2 5.9-.9.9-1.4 2-1.4 3.1 0 1.4.9 2.6 2.1 3 .2-1.5.9-2.8 2.1-3.8.5 1.7 1.7 2.9 1.7 4.9 0 2.9-2.3 5.2-5.2 5.2S5.5 18.2 5.5 15.1c0-3.2 2-6 4.7-7.9 1.6-1.1 2.8-2.8 3.3-5z"/>
              </svg>
            </span>
            <div class="pp-summary-chip-text">
              <span class="pp-summary-chip-label">Per Kill</span>
              <strong class="pp-summary-chip-val tabular">${perKillAmt} Taka</strong>
            </div>
          </div>

          <div class="pp-summary-chip pp-summary-total">
            <span class="pp-summary-icon pool" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M8 21h8m-4-4v4m-4.5-9.5A4.5 4.5 0 0012 16a4.5 4.5 0 004.5-4.5V4h-9v7.5z"/>
                <path stroke-linecap="round" stroke-linejoin="round" d="M7.5 6H5a2 2 0 00-2 2v1a3 3 0 003 3h1.5M16.5 6H19a2 2 0 012 2v1a3 3 0 01-3 3h-1.5"/>
              </svg>
            </span>
            <div class="pp-summary-chip-text">
              <span class="pp-summary-chip-label">Total Prize Pool</span>
              <strong class="pp-summary-chip-val tabular">${totalPrizeAmt} Taka</strong>
            </div>
          </div>
        </div>

        <button type="button" class="pp-done-btn" data-close-modal="prizePoolModal">ঠিক আছে</button>
      </div>
    </div>
  `;

  openModal("prizePoolModal");
}

// ============================================================================
// PWA Install & Offline Listeners
// ============================================================================
function setupPWA() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  const offlineBanner = document.getElementById("offlineBanner");
  let wasOffline = typeof navigator !== "undefined" && navigator.onLine === false;
  const syncOnline = () => {
    const isNowOnline = typeof navigator === "undefined" || navigator.onLine !== false;
    offlineBanner?.classList.toggle("hidden", isNowOnline);
    if (isNowOnline && wasOffline) {
      enableNetwork(db).catch(() => {});
    }
    wasOffline = !isNowOnline;
  };
  window.addEventListener("online", syncOnline);
  window.addEventListener("offline", syncOnline);
  syncOnline();

  const installBtn = document.getElementById("pwaInstallBtn");
  const profInstallBtn = document.getElementById("profInstallAppBtn");
  const isStandalone = () =>
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);

  const syncInstallUi = () => {
    const installed = isStandalone();
    if (installBtn) {
      installBtn.classList.toggle("hidden", installed);
    }
    if (profInstallBtn) {
      const subEl = profInstallBtn.querySelector(".profile-menu-text small");
      if (subEl) {
        subEl.textContent = installed
          ? "অ্যাপটি ইতিমধ্যে ইনস্টল করা আছে ✓"
          : "হোম স্ক্রিনে BooyahDesk অ্যাপ ইনস্টল করুন";
      }
    }
  };

  syncInstallUi();

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    syncInstallUi();
  });

  window.addEventListener("appinstalled", () => {
    state.deferredInstallPrompt = null;
    syncInstallUi();
    showToast("BooyahDesk অ্যাপ ইনস্টল সম্পন্ন হয়েছে!", "success");
  });

  const handleInstallTrigger = async () => {
    if (isStandalone()) {
      showToast("BooyahDesk ইতিমধ্যে আপনার হোম স্ক্রিনে ইনস্টল করা আছে!", "success");
      return;
    }
    if (state.deferredInstallPrompt) {
      try {
        await state.deferredInstallPrompt.prompt();
        const res = await state.deferredInstallPrompt.userChoice;
        if (res?.outcome === "accepted") {
          state.deferredInstallPrompt = null;
          syncInstallUi();
        }
        return;
      } catch {
        // Fall back to guided instructions below
      }
    }
    if (isIOS) {
      document.getElementById("infoModalTitle").textContent = "iPhone / iPad-এ ইনস্টল করুন";
      document.getElementById("infoModalBody").innerHTML = `
        <div class="stack-form">
          <p>১. Safari ব্রাউজারের নিচে থাকা <strong>Share</strong> বাটনে ট্যাপ করুন।</p>
          <p>২. নিচে স্ক্রল করে <strong>Add to Home Screen</strong> সিলেক্ট করুন।</p>
          <p>৩. উপরের ডানদিকে <strong>Add</strong> চাপলেই অ্যাপ আইকন হোম স্ক্রিনে যুক্ত হবে।</p>
        </div>
      `;
      openModal("infoModal");
      return;
    }
    document.getElementById("infoModalTitle").textContent = "অ্যাপ ইনস্টল করুন (PWA)";
    document.getElementById("infoModalBody").innerHTML = `
      <div class="stack-form">
        <p>১. আপনার ব্রাউজারের উপরের ডানদিকের <strong>মেনু (⋮)</strong> বা অ্যাড্রেস বারের <strong>Install</strong> আইকনে ট্যাপ করুন।</p>
        <p>২. তালিকা থেকে <strong>Install app</strong> অথবা <strong>Add to Home screen</strong> সিলেক্ট করুন।</p>
        <p>৩. কনফার্ম করলেই BooyahDesk ফোনের হোম স্ক্রিনে আলাদা অ্যাপের মতো যুক্ত হবে।</p>
      </div>
    `;
    openModal("infoModal");
  };

  installBtn?.addEventListener("click", handleInstallTrigger);
  profInstallBtn?.addEventListener("click", handleInstallTrigger);
}

// ============================================================================
// Firestore Realtime Public Listeners & Starter Auto-Seed
// ============================================================================
function attachPublicListeners() {
  state.unsubs.forEach((u) => u());
  state.unsubs = [];

  // 1. App Config
  const uConfig = onSnapshot(
    doc(db, "app_config", "public"),
    (snap) => {
      if (snap.exists()) {
        const raw = snap.data();
        state.appConfig = {
          ...structuredClone(DEFAULT_APP_CONFIG),
          ...raw,
          limits: {
            ...DEFAULT_APP_CONFIG.limits,
            ...(raw.limits || {})
          },
          socialLinks: {
            ...DEFAULT_APP_CONFIG.socialLinks,
            ...(raw.socialLinks || {})
          },
          privacyPolicy: {
            ...structuredClone(DEFAULT_APP_CONFIG.privacyPolicy),
            ...(raw.privacyPolicy || {}),
            title:
              !raw.privacyPolicy?.title || raw.privacyPolicy.title === "Privacy Policy & Fair Play Rules"
                ? "Privacy Policy"
                : raw.privacyPolicy.title,
            text:
              raw.privacyPolicy?.text ??
              raw.socialLinks?.privacyPolicyText ??
              DEFAULT_APP_CONFIG.privacyPolicy.text
          },
          developerInfo: {
            ...DEFAULT_APP_CONFIG.developerInfo,
            ...(raw.developerInfo || {})
          },
          createMatchRules: {
            ...DEFAULT_APP_CONFIG.createMatchRules,
            ...(raw.createMatchRules || {})
          },
          ludoEnabled: raw.ludoEnabled !== undefined ? Boolean(raw.ludoEnabled) : DEFAULT_APP_CONFIG.ludoEnabled,
          ludoCommissionPercent:
            raw.ludoCommissionPercent !== undefined && Number.isFinite(Number(raw.ludoCommissionPercent))
              ? Math.min(50, Math.max(0, Number(raw.ludoCommissionPercent)))
              : DEFAULT_APP_CONFIG.ludoCommissionPercent,
          ludoTiers:
            Array.isArray(raw.ludoTiers) && raw.ludoTiers.length
              ? raw.ludoTiers
              : structuredClone(DEFAULT_APP_CONFIG.ludoTiers),
          ludoTierMap:
            raw.ludoTierMap && typeof raw.ludoTierMap === "object" && Object.keys(raw.ludoTierMap).length
              ? raw.ludoTierMap
              : buildLudoTierMap(Array.isArray(raw.ludoTiers) && raw.ludoTiers.length ? raw.ludoTiers : DEFAULT_APP_CONFIG.ludoTiers)
        };
      } else {
        state.appConfig = structuredClone(DEFAULT_APP_CONFIG);
      }
      renderHeaderAndNotice();
      renderHeroSlider();
      renderHomeQuests();
      renderHomeFaqs();
      renderSocialLinks();
      renderHomeChatFab();
      renderWalletLimits();
      renderDiamondStore();
      renderShopStore();
      renderChallengesView();
      renderRulesView();
      renderPrivacyPolicyView();
      renderLudoView();
      renderAdminView(false);
      maybeShowAnnouncementPopup();
    },
    (err) => handleFirestoreError(err, "get", "app_config/public")
  );

  // 2. Categories
  const uCats = onSnapshot(
    collection(db, "categories"),
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => (a.order || 99) - (b.order || 99));
      state.categories = list.length ? list : STARTER_CATEGORIES;
      renderHomeCategories();
    },
    (err) => handleFirestoreError(err, "list", "categories")
  );

  // 3. Matches
  const uMatches = onSnapshot(
    collection(db, "matches"),
    (snap) => {
      state.matches = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (a.startTime || 0) - (b.startTime || 0));
      autoSyncExpiredMatchesToLive();
      if (state.isAdmin) sweepExpiredCompletedMatches();
      renderHomeCategories();
      renderMatchesView();
      renderLeaderboardView();
      renderAdminView();
    },
    (err) => handleFirestoreError(err, "list", "matches")
  );

  // 4. Public Leaderboard (Lifetime Top 200 + Monthly Top 100 + Top Referrers)
  const uLb = onSnapshot(
    query(collection(db, "leaderboard"), orderBy("totalEarned", "desc"), limit(200)),
    (snap) => {
      state.leaderboard = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderLeaderboardView();
      renderReferView();
      if (state.activeView === "match-details") renderMatchDetailsView();
    },
    (err) => handleFirestoreError(err, "list", "leaderboard")
  );

  const uLbMonthly = onSnapshot(
    query(collection(db, "leaderboard"), orderBy("monthlyEarned", "desc"), limit(100)),
    (snap) => {
      state.monthlyLeaderboard = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderLeaderboardView();
    },
    (err) => handleFirestoreError(err, "list", "leaderboard")
  );

  const uRefLb = onSnapshot(
    query(collection(db, "leaderboard"), orderBy("referralCount", "desc"), limit(50)),
    (snap) => {
      state.referralLeaderboard = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderReferView();
    },
    (err) => handleFirestoreError(err, "list", "leaderboard")
  );

  // 5. Public Live Social Feed (Non-PII ticker)
  const uLive = onSnapshot(
    query(collection(db, "live_feed"), orderBy("createdAtMs", "desc"), limit(20)),
    (snap) => {
      state.liveFeed = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderLiveSocialTicker();
    },
    (err) => handleFirestoreError(err, "list", "live_feed")
  );

  // 6. Custom 1v1 / 2v2 / 4v4 Challenges
  const uChallenges = onSnapshot(
    query(collection(db, "custom_challenges"), orderBy("createdAtMs", "desc"), limit(100)),
    (snap) => {
      state.customChallenges = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (state.isAdmin) sweepExpiredSettledChallenges();
      if (state.user) {
        sweepExpiredOpenChallenges();
        sweepExpiredNoRoomChallenges();
      }
      renderChallengesView();
      renderLeaderboardView();
      renderAdminView();
    },
    (err) => handleFirestoreError(err, "list", "custom_challenges")
  );

  state.unsubs.push(uConfig, uCats, uMatches, uLb, uLbMonthly, uRefLb, uLive, uChallenges);
}

async function seedDefaultsIfAdmin(user) {
  if (!state.isSuperAdmin || !user) return;
  try {
    const cfgRef = doc(db, "app_config", "public");
    const cfgSnap = await getDoc(cfgRef);
    if (!cfgSnap.exists()) {
      await setDoc(cfgRef, {
        ...DEFAULT_APP_CONFIG,
        updatedAt: serverTimestamp()
      });
    }

    const secretRef = doc(db, "admin_secrets", "config");
    const secretSnap = await getDoc(secretRef);
    if (!secretSnap.exists()) {
      await setDoc(secretRef, { passcode: "2026", updatedAt: serverTimestamp() });
      state.adminPasscode = "2026";
    } else {
      state.adminPasscode = secretSnap.data().passcode || "2026";
    }

    const catsSnap = await getDocs(collection(db, "categories"));
    if (catsSnap.empty) {
      const batch = writeBatch(db);
      STARTER_CATEGORIES.forEach((c) => {
        batch.set(doc(db, "categories", c.id), { ...c, createdAt: serverTimestamp() });
      });
      await batch.commit();
    }

    const matchesSnap = await getDocs(collection(db, "matches"));
    if (matchesSnap.empty) {
      const tomorrowEvening = Date.now() + 18 * 3600 * 1000;
      const sampleMatches = [
        {
          id: "sample-lw-1",
          matchNumber: "216671",
          categoryId: "lone-wolf",
          title: "লোন উলফ চ্যালেঞ্জ #০১",
          gameMode: "Solo",
          perspective: "TPP",
          map: "Bermuda",
          thumbnailUrl: "./cat-lonewolf.jpg",
          entryFee: 50,
          totalPrize: 160,
          perKill: 0,
          topPrizes: [{ position: 1, rank: "Winner", amount: 160 }],
          prizeBreakdown: [{ rank: "Winner", amount: 160 }],
          maxSlots: 4,
          filledSlots: 0,
          takenSlots: [],
          slotTeams: {},
          startTime: tomorrowEvening,
          status: "upcoming",
          rules: "শুধুমাত্র মোবাইল প্লেয়ার অনুমোদিত। কোনো হ্যাক, চিটিং বা টিমিং করা যাবে না। ম্যাচ শুরুর ১০ মিনিট আগে Room ID ও Password দেওয়া হবে।",
          results: []
        },
        {
          id: "sample-br-1",
          matchNumber: "216674",
          categoryId: "br-match",
          title: "বিআর সোলো সার্ভাইভাল #১০১",
          gameMode: "Solo",
          perspective: "TPP",
          map: "Bermuda",
          thumbnailUrl: "./cat-br.jpg",
          entryFee: 30,
          totalPrize: 900,
          perKill: 15,
          topPrizes: [
            { position: 1, rank: "Winner", amount: 300 },
            { position: 2, rank: "2nd Position", amount: 150 },
            { position: 3, rank: "3rd Position", amount: 80 }
          ],
          prizeBreakdown: [
            { rank: "Winner", amount: 300 },
            { rank: "2nd Position", amount: 150 },
            { rank: "3rd Position", amount: 80 }
          ],
          maxSlots: 48,
          filledSlots: 0,
          takenSlots: [],
          slotTeams: {},
          startTime: tomorrowEvening + 3600 * 1000,
          status: "upcoming",
          rules: "এমুলেটর নিষিদ্ধ। স্লট অনুযায়ী লবিতে অবস্থান করতে হবে।",
          results: []
        }
      ];
      for (const m of sampleMatches) {
        await setDoc(doc(db, "matches", m.id), { ...m, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        await setDoc(doc(db, "matches", m.id, "private", "room"), { roomId: "", roomPassword: "" });
      }
    }
  } catch (err) {
    console.warn("Seed check warning:", err);
  }
}

// ============================================================================
// Authentication & User Profile Bootstrapping
// ============================================================================
const ensureProfileInFlight = new Map();
let pendingRegistrationMeta = null;

async function ensureUserProfile(user, extraMeta = null, pendingRefCode = "") {
  if (!user || !user.uid) return null;

  let resolvedMeta = null;
  if (extraMeta && typeof extraMeta === "object") {
    resolvedMeta = extraMeta;
  } else if (typeof extraMeta === "string" && extraMeta.trim()) {
    resolvedMeta = { name: extraMeta.trim() };
  } else if (
    pendingRegistrationMeta &&
    Date.now() - Number(pendingRegistrationMeta.createdAtMs || 0) < 120000 &&
    (!user.email || pendingRegistrationMeta.email === String(user.email || "").toLowerCase())
  ) {
    resolvedMeta = pendingRegistrationMeta;
  }

  if (ensureProfileInFlight.has(user.uid)) {
    const existingTask = await ensureProfileInFlight.get(user.uid);
    if (resolvedMeta && state.profile && state.profile.uid === user.uid) {
      const updates = {};
      if (resolvedMeta.firstName && !state.profile.firstName) updates.firstName = resolvedMeta.firstName.slice(0, 40);
      if (resolvedMeta.lastName && !state.profile.lastName) updates.lastName = resolvedMeta.lastName.slice(0, 40);
      if (resolvedMeta.name && state.profile.name !== resolvedMeta.name) updates.name = resolvedMeta.name.slice(0, 80);
      if (resolvedMeta.username && state.profile.username !== resolvedMeta.username) {
        const normMetaU = normalizeUsernameInput(resolvedMeta.username);
        if (normMetaU.valid) {
          const claimed = await claimUsernameLock(normMetaU.clean, user.uid, state.profile.username).then(() => true).catch(() => false);
          if (claimed) updates.username = normMetaU.clean;
        }
      }
      if (resolvedMeta.phone && !isUserPhoneVerified(state.profile)) {
        const normMetaP = normalizeBdPhoneInput(resolvedMeta.phone);
        if (normMetaP.valid) {
          const claimedP = await claimPhoneNumberLock(normMetaP.phone, user.uid, state.profile.phone || "").then(() => true).catch(() => false);
          if (claimedP) {
            updates.phone = normMetaP.phone;
            updates.phoneVerified = true;
          }
        }
      }
      if (Object.keys(updates).length) {
        await updateDoc(doc(db, "users", user.uid), { ...updates, updatedAt: serverTimestamp() }).catch(() => {});
        await setDoc(doc(db, "leaderboard", user.uid), {
          name: updates.name || state.profile.name,
          username: updates.username || state.profile.username
        }, { merge: true }).catch(() => {});
        state.profile = { ...state.profile, ...updates };
        renderAll();
      }
      const refToApply = (pendingRefCode || resolvedMeta.refCode || "").trim().toUpperCase();
      if (refToApply && !state.profile.referredBy) {
        await applyReferralCode(refToApply, true).catch(() => {});
      }
    }
    return existingTask;
  }

  const task = (async () => {
    const userRef = doc(db, "users", user.uid);
    const existing = await getDocWithFallback(userRef, 3);

    if (!existing.exists()) {
      const counterRef = doc(db, "counters", "users");
      const numericId = await runTransaction(db, async (tx) => {
        const cSnap = await tx.get(counterRef);
        const next = cSnap.exists() ? (Number(cSnap.data().nextNumericId) || 100001) : 100001;
        tx.set(counterRef, { nextNumericId: next + 1 });
        return next;
      });

      const emailFallback = (user.email || "player@booyahdesk.com").split("@")[0];
      const metaFirst = String(resolvedMeta?.firstName || "").trim().slice(0, 40);
      const metaLast = String(resolvedMeta?.lastName || "").trim().slice(0, 40);
      const combinedName = [metaFirst, metaLast].filter(Boolean).join(" ").trim();
      const displayName = (resolvedMeta?.name || combinedName || user.displayName || emailFallback).slice(0, 80);

      const defaultHandle = `player_${numericId}`;
      const requestedNorm = normalizeUsernameInput(resolvedMeta?.username || "");
      let cleanUsername = requestedNorm.valid ? requestedNorm.clean : defaultHandle;
      let assignedFallbackDueToRace = false;

      try {
        await claimUsernameLock(cleanUsername, user.uid);
      } catch {
        cleanUsername = defaultHandle;
        assignedFallbackDueToRace = requestedNorm.valid;
        await claimUsernameLock(defaultHandle, user.uid).catch(() => {});
      }

      const requestedPhoneNorm = normalizeBdPhoneInput(resolvedMeta?.phone || "");
      let verifiedPhone = "";
      let phoneVerifiedFlag = false;
      let phoneRaceConflict = false;
      if (requestedPhoneNorm.valid) {
        try {
          await claimPhoneNumberLock(requestedPhoneNorm.phone, user.uid);
          verifiedPhone = requestedPhoneNorm.phone;
          phoneVerifiedFlag = true;
        } catch {
          phoneRaceConflict = true;
        }
      }

      const firstName = metaFirst || displayName.split(" ")[0] || "";
      const lastName = metaLast || displayName.split(" ").slice(1).join(" ") || "";
      const referralCode = `BD${numericId}`;
      const newProfile = {
        uid: user.uid,
        numericId,
        email: (user.email || "").slice(0, 160),
        emailVerified: Boolean(user.emailVerified),
        name: displayName,
        firstName,
        lastName,
        username: cleanUsername,
        ign: "",
        gameUid: "",
        phone: verifiedPhone,
        phoneVerified: phoneVerifiedFlag,
        photoURL: user.photoURL || "",
        coverUrl: "./hero-arena.jpg",
        avatarId: "initial",
        depositBalance: 0,
        winningBalance: 0,
        totalKills: 0,
        totalWins: 0,
        matchesPlayed: 0,
        totalEarned: 0,
        referralCode,
        referredBy: "",
        referralCount: 0,
        referralEarned: 0,
        lastDailyClaim: 0,
        lastSpinClaim: 0,
        banned: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };

      await setDoc(userRef, newProfile);
      await setDoc(doc(db, "leaderboard", user.uid), {
        uid: user.uid,
        numericId,
        name: displayName,
        username: cleanUsername,
        ign: "",
        photoURL: String(user.photoURL || "").slice(0, 150000),
        referralCode,
        referralCount: 0,
        referralEarned: 0,
        totalKills: 0,
        totalWins: 0,
        matchesPlayed: 0,
        totalEarned: 0,
        monthlyKey: getCurrentMonthKey(),
        monthlyEarned: 0,
        monthlyWins: 0,
        monthlyMatches: 0
      });

      state.user = auth.currentUser || user;
      state.profile = newProfile;

      if (assignedFallbackDueToRace) {
        showToast("আপনার দেওয়া ইউজারনেমটি ঠিক একই মুহূর্তে অন্য কেউ নিয়ে নেওয়ায় অস্থায়ী ইউজারনেম সেট করা হয়েছে—প্রোফাইল থেকে পরিবর্তন করতে পারবেন।", "warning");
      }
      if (phoneRaceConflict) {
        showToast("আপনার দেওয়া মোবাইল নম্বরটি অন্য অ্যাকাউন্টে ব্যবহৃত হওয়ায় নম্বরটি ভেরিফাই করা যায়নি। অনুগ্রহ করে নতুন নম্বর দিন।", "warning");
      }

      const codeToApply = (pendingRefCode || resolvedMeta?.refCode || localStorage.getItem("bd_pending_ref") || "").trim().toUpperCase();
      if (codeToApply) {
        localStorage.removeItem("bd_pending_ref");
        await applyReferralCode(codeToApply, true);
      }
      renderAll();
      return newProfile;
    } else {
      const d = existing.data();
      state.user = auth.currentUser || user;
      state.profile = d;
      if (d && d.username) {
        const curNorm = normalizeUsernameInput(d.username);
        if (curNorm.valid) {
          claimUsernameLock(curNorm.clean, user.uid).catch(() => {});
        }
      }
      if (d && d.phoneVerified === true && BD_PHONE_REGEX.test(String(d.phone || "").trim())) {
        claimPhoneNumberLock(d.phone, user.uid).catch(() => {});
      }
      if (d && d.banned === false && d.emailVerified !== Boolean(user.emailVerified)) {
        await updateDoc(userRef, {
          emailVerified: Boolean(user.emailVerified),
          updatedAt: serverTimestamp()
        });
      }
      renderAll();
      return d;
    }
  })().finally(() => {
    ensureProfileInFlight.delete(user.uid);
  });

  ensureProfileInFlight.set(user.uid, task);
  return task;
}

let didInitialLudoResumeCheckForUid = "";

function detachUserListeners() {
  cleanupCommunityChatResources();
  cleanupChallengeChatResources();
  cleanupLudoResources();
  didInitialLudoResumeCheckForUid = "";
  state.userUnsubs.forEach((u) => u());
  state.userUnsubs = [];
  state.adminUnsubs.forEach((u) => u());
  state.adminUnsubs = [];
  state.profile = null;
  state.myRegistrations = {};
  state.questClaims = {};
  state.referralEvents = [];
  state.roomCache = {};
  state.deposits = [];
  state.withdrawals = [];
  state.myTopupOrders = [];
  state.transactions = [];
  state.notifications = [];
  state.promoCodes = [];
  state.adminDeposits = [];
  state.adminWithdrawals = [];
  state.adminTopups = [];
  state.adminDisputes = [];
  state.adminUsers = [];
  state.adminRoles = [];
  state.delegatedAdminRole = null;
  state.rootRevoked = false;
  state.rootStatusLoaded = false;
  state.isSuperAdmin = false;
  state.isAdmin = false;
  state.adminUnlocked = false;
  state.unlockedPassHash = "";
  state.adminPageStack = [];
  document.body.classList.remove("admin-fullscreen-active");
}

function attachUserListeners(user) {
  const preservedProfile = state.profile && state.profile.uid === user.uid ? state.profile : null;
  detachUserListeners();
  if (preservedProfile) {
    state.profile = preservedProfile;
  }
  syncComputedAdminState(user);
  let refListenerCode = "";
  let refUnsub = null;
  let lastKnownDepositBal = null;
  let depStatusReady = false;
  const knownDepStatusMap = new Map();

  // User profile doc
  const uProf = onSnapshot(
    doc(db, "users", user.uid),
    (snap) => {
      if (snap.exists()) {
        const nextProfile = snap.data();
        const nextDepBal = Number(nextProfile.depositBalance || 0);
        if (lastKnownDepositBal !== null && nextDepBal > lastKnownDepositBal) {
          playUiSound("deposit");
        }
        lastKnownDepositBal = nextDepBal;
        state.profile = nextProfile;
        if (Array.isArray(state.profile.bookmarkedMatches)) {
          state.profile.bookmarkedMatches.forEach((id) => state.bookmarkedMatchIds.add(String(id)));
          try {
            localStorage.setItem("bd_match_reminders", JSON.stringify([...state.bookmarkedMatchIds]));
          } catch {}
        }
        const myRefCode = String(state.profile.referralCode || "").trim();
        if (myRefCode && myRefCode !== refListenerCode) {
          refListenerCode = myRefCode;
          if (refUnsub) refUnsub();
          refUnsub = onSnapshot(
            query(collection(db, "referral_events"), where("referrerCode", "==", myRefCode)),
            (rSnap) => {
              state.referralEvents = rSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
              syncUnclaimedReferrerRewards();
              syncUserToLeaderboard(user, state.profile);
              renderHomeQuests();
              renderProfileView();
              renderReferView();
            },
            (err) => handleFirestoreError(err, "list", "referral_events")
          );
          state.userUnsubs.push(() => {
            if (refUnsub) refUnsub();
          });
        }
        if (state.profile.banned) {
          showToast("আপনার অ্যাকাউন্টটি ব্যান করা হয়েছে। সাপোর্টে যোগাযোগ করুন।", "error");
        }
        syncUserToLeaderboard(user, nextProfile);
        renderAll();
        if (didInitialLudoResumeCheckForUid !== user.uid) {
          didInitialLudoResumeCheckForUid = user.uid;
          if (state.activeView !== "admin") {
            checkAndResumeActiveLudoMatch();
          }
        }
      } else if (!snap.metadata?.fromCache) {
        ensureUserProfile(user).catch(() => {});
      }
    },
    (err) => handleFirestoreError(err, "get", `users/${user.uid}`)
  );

  // User match registrations
  const uReg = onSnapshot(
    query(collection(db, "registrations"), where("uid", "==", user.uid)),
    (snap) => {
      const map = {};
      snap.docs.forEach((d) => {
        const data = d.data();
        if (data.status === "refunded") return;
        map[data.matchId] = { id: d.id, ...data };
      });
      state.myRegistrations = map;
      checkUpcomingMatchReminders();
      renderHomeQuests();
      renderMatchesView();
      renderProfileView();
    },
    (err) => handleFirestoreError(err, "list", "registrations")
  );

  // User quest claims
  const uQuests = onSnapshot(
    query(collection(db, "quest_claims"), where("uid", "==", user.uid)),
    (snap) => {
      const qMap = {};
      snap.docs.forEach((d) => {
        const data = d.data();
        qMap[`${data.questId}_${data.periodKey}`] = true;
      });
      state.questClaims = qMap;
      renderHomeQuests();
    },
    (err) => handleFirestoreError(err, "list", "quest_claims")
  );

  // User deposits
  const uDep = onSnapshot(
    query(collection(db, "deposits"), where("uid", "==", user.uid)),
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      if (!depStatusReady) {
        list.forEach((d) => knownDepStatusMap.set(d.id, d.status));
        depStatusReady = true;
      } else {
        let newlyApprovedAmt = 0;
        list.forEach((d) => {
          const prevStatus = knownDepStatusMap.get(d.id);
          if (d.status === "approved" && prevStatus && prevStatus !== "approved") {
            newlyApprovedAmt += Number(d.amount || 0);
          }
          knownDepStatusMap.set(d.id, d.status);
        });
        if (newlyApprovedAmt > 0) {
          playUiSound("deposit");
        }
      }
      state.deposits = list;
      sweepUserExpiredRecords();
      renderWalletHistory();
      renderHomeQuests();
    },
    (err) => handleFirestoreError(err, "list", "deposits")
  );

  // User withdrawals
  const uWd = onSnapshot(
    query(collection(db, "withdrawals"), where("uid", "==", user.uid)),
    (snap) => {
      state.withdrawals = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      sweepUserExpiredRecords();
      renderWalletLimits();
      renderWalletHistory();
    },
    (err) => handleFirestoreError(err, "list", "withdrawals")
  );

  // User transactions
  const uTx = onSnapshot(
    query(collection(db, "transactions"), where("uid", "==", user.uid)),
    (snap) => {
      state.transactions = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      sweepUserExpiredRecords();
      renderWalletHistory();
    },
    (err) => handleFirestoreError(err, "list", "transactions")
  );

  // User notifications (personal + ALL broadcasts via two statically-provable == queries)
  let personalNotifs = [];
  let broadcastNotifs = [];
  let personalReady = false;
  let broadcastReady = false;
  const seenNotifIds = new Set();

  const syncNotifications = () => {
    const mergedMap = new Map();
    [...personalNotifs, ...broadcastNotifs].forEach((n) => mergedMap.set(n.id, n));
    state.notifications = [...mergedMap.values()].sort(
      (a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0)
    );
    renderHeaderAndNotice();
  };

  const triggerIncomingNotifs = (list, isReady) => {
    if (!isReady) {
      list.forEach((n) => seenNotifIds.add(n.id));
      return true;
    }
    const now = Date.now();
    const fresh = [];
    list.forEach((n) => {
      if (!seenNotifIds.has(n.id)) {
        seenNotifIds.add(n.id);
        const isRecent = !n.createdAtMs || now - Number(n.createdAtMs) < 30 * 60 * 1000;
        if (isRecent && !localCreatedNotifIds.has(n.id) && !n.read) {
          fresh.push(n);
        }
      }
    });
    if (fresh.length) {
      const hasDepositCredit = fresh.some(
        (item) => String(item.id || "").startsWith("notif_dep_") || String(item.title || "").includes("ডিপোজিট সফল")
      );
      playUiSound(hasDepositCredit ? "deposit" : "notify");
      const latest = fresh.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))[0];
      showToast(`${latest.title}: ${latest.message}`, latest.type === "warning" ? "warning" : "info");
      fresh.slice(0, 3).forEach((item) => {
        showMatchPushNotification(
          item.title || "BooyahDesk নোটিফিকেশন",
          item.message || "",
          `bd-notif-${item.id}`
        );
      });
    }
    return true;
  };

  const uNotifPersonal = onSnapshot(
    query(collection(db, "notifications"), where("uid", "==", user.uid)),
    (snap) => {
      personalNotifs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      personalReady = triggerIncomingNotifs(personalNotifs, personalReady);
      syncNotifications();
    },
    (err) => handleFirestoreError(err, "list", "notifications")
  );

  const uNotifAll = onSnapshot(
    query(collection(db, "notifications"), where("uid", "==", "ALL")),
    (snap) => {
      broadcastNotifs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      broadcastReady = triggerIncomingNotifs(broadcastNotifs, broadcastReady);
      syncNotifications();
    },
    (err) => handleFirestoreError(err, "list", "notifications")
  );

  // User topup orders
  const uTopups = onSnapshot(
    query(collection(db, "topup_orders"), where("uid", "==", user.uid)),
    (snap) => {
      state.myTopupOrders = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      renderDiamondStore();
      renderWalletHistory();
    },
    (err) => handleFirestoreError(err, "list", "topup_orders")
  );

  state.userUnsubs.push(uProf, uReg, uQuests, uDep, uWd, uTx, uNotifPersonal, uNotifAll, uTopups);

  // Real-time Admin Role & Root Revocation Listeners (for all verified email accounts)
  const userEmailKey = normalizeAdminEmailKey(user.email || "");
  const isRootUser = isRootAdminEmail(user);
  let rootDefaultsSeeded = false;

  const handleRealtimeRoleStateUpdate = () => {
    const prevIsAdmin = state.isAdmin;
    const prevIsSuper = state.isSuperAdmin;
    const prevPermSig = getDelegatedGrantedList(state.delegatedAdminRole).slice().sort().join(",");

    syncComputedAdminState(user);

    const nextPermSig = getDelegatedGrantedList(state.delegatedAdminRole).slice().sort().join(",");
    const nextPassHash = state.delegatedAdminRole?.passHash || "";

    if (
      state.isAdmin &&
      state.adminUnlocked &&
      !isActiveRootOwner(user) &&
      state.unlockedPassHash &&
      nextPassHash &&
      state.unlockedPassHash !== nextPassHash
    ) {
      state.adminUnlocked = false;
      state.unlockedPassHash = "";
      state.adminPageStack = [];
      showToast("আপনার অ্যাডমিন পাসওয়ার্ড পরিবর্তন করা হয়েছে—নতুন পাসওয়ার্ড দিয়ে লগইন করুন।", "warning");
    }

    if (state.isAdmin) {
      if (!prevIsAdmin || prevIsSuper !== state.isSuperAdmin || prevPermSig !== nextPermSig) {
        attachAdminListeners();
      }
      if (state.isSuperAdmin && !rootDefaultsSeeded) {
        rootDefaultsSeeded = true;
        seedDefaultsIfAdmin(user).catch(() => {});
      }
      if (state.activeView === "admin" && Array.isArray(state.adminPageStack) && state.adminPageStack.length > 0) {
        const top = state.adminPageStack[state.adminPageStack.length - 1];
        if (!canAccessAdminPage(top.type)) {
          state.adminPageStack = [];
          showToast("এই সেকশনের অ্যাক্সেস সরিয়ে নেওয়া হয়েছে।", "warning");
        }
      }
    } else {
      state.adminUnsubs.forEach((u) => u());
      state.adminUnsubs = [];
      if (prevIsAdmin && state.activeView === "admin") {
        showToast("আপনার অ্যাডমিন অ্যাক্সেস বন্ধ বা প্রত্যাহার করা হয়েছে।", "warning");
        navigateTo("profile");
      }
    }
    renderAll();
  };

  if (isRootUser) {
    const uRootStatus = onSnapshot(
      doc(db, "admin_secrets", "root_status"),
      (snap) => {
        state.rootStatusLoaded = true;
        state.rootRevoked = snap.exists() && snap.data()?.rootRevoked === true;
        handleRealtimeRoleStateUpdate();
      },
      () => {
        state.rootStatusLoaded = true;
        handleRealtimeRoleStateUpdate();
      }
    );
    state.userUnsubs.push(uRootStatus);
  } else {
    state.rootStatusLoaded = true;
    state.rootRevoked = false;
  }

  if (userEmailKey && user.emailVerified === true) {
    const uMyRole = onSnapshot(
      doc(db, "admin_roles", userEmailKey),
      (snap) => {
        state.delegatedAdminRole = snap.exists() ? { id: snap.id, ...snap.data() } : null;
        handleRealtimeRoleStateUpdate();
      },
      () => {
        state.delegatedAdminRole = null;
        handleRealtimeRoleStateUpdate();
      }
    );
    state.userUnsubs.push(uMyRole);
  }

  if (state.isAdmin) {
    attachAdminListeners();
  }
}

function attachAdminListeners() {
  state.adminUnsubs.forEach((u) => u());
  state.adminUnsubs = [];
  if (!state.isAdmin) return;

  let admDepReady = false;
  const seenAdmDepIds = new Set();
  let admWdReady = false;
  const seenAdmWdIds = new Set();

  if (hasAnyAdminPermission(["deposits", "overview"])) {
    const uAdmDep = onSnapshot(
      collection(db, "deposits"),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
        if (!admDepReady) {
          list.forEach((d) => seenAdmDepIds.add(d.id));
          admDepReady = true;
        } else {
          const freshDeps = list.filter((d) => !seenAdmDepIds.has(d.id) && d.status === "pending");
          list.forEach((d) => seenAdmDepIds.add(d.id));
          if (freshDeps.length) {
            playUiSound("notify");
            freshDeps.slice(0, 2).forEach((d) => {
              const msg = `${d.userName || "প্লেয়ার"} ৳${d.amount} (${String(d.method || "").toUpperCase()}) ডিপোজিট পাঠিয়েছেন। TrxID: ${d.trxId || ""}`;
              showToast(`নতুন ডিপোজিট রিকোয়েস্ট: ৳${d.amount}`, "info");
              showMatchPushNotification("নতুন ডিপোজিট রিকোয়েস্ট!", msg, `adm-dep-${d.id}`);
            });
          }
        }
        state.adminDeposits = list;
        sweepAdminExpiredFinancialRecords();
        renderAdminView();
      },
      (err) => handleFirestoreError(err, "list", "deposits")
    );
    state.adminUnsubs.push(uAdmDep);
  } else {
    state.adminDeposits = [];
  }

  if (hasAnyAdminPermission(["withdrawals", "overview"])) {
    const uAdmWd = onSnapshot(
      collection(db, "withdrawals"),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
        if (!admWdReady) {
          list.forEach((w) => seenAdmWdIds.add(w.id));
          admWdReady = true;
        } else {
          const freshWds = list.filter((w) => !seenAdmWdIds.has(w.id) && w.status === "pending");
          list.forEach((w) => seenAdmWdIds.add(w.id));
          if (freshWds.length) {
            playUiSound("notify");
            freshWds.slice(0, 2).forEach((w) => {
              const msg = `${w.userName || "প্লেয়ার"} ৳${w.amount} (${String(w.method || "").toUpperCase()} - ${w.phone || ""}) উইথড্র চেয়েছেন।`;
              showToast(`নতুন উইথড্র রিকোয়েস্ট: ৳${w.amount}`, "warning");
              showMatchPushNotification("নতুন উইথড্র রিকোয়েস্ট!", msg, `adm-wd-${w.id}`);
            });
          }
        }
        state.adminWithdrawals = list;
        sweepAdminExpiredFinancialRecords();
        renderAdminView();
      },
      (err) => handleFirestoreError(err, "list", "withdrawals")
    );
    state.adminUnsubs.push(uAdmWd);
  } else {
    state.adminWithdrawals = [];
  }

  if (hasAnyAdminPermission(["topups", "overview"])) {
    const uAdmTopups = onSnapshot(
      collection(db, "topup_orders"),
      (snap) => {
        state.adminTopups = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
        renderAdminView();
      },
      (err) => handleFirestoreError(err, "list", "topup_orders")
    );
    state.adminUnsubs.push(uAdmTopups);
  } else {
    state.adminTopups = [];
  }

  if (hasAdminPermission("disputes")) {
    const uAdmDisputes = onSnapshot(
      collection(db, "disputes"),
      (snap) => {
        state.adminDisputes = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
        renderAdminView();
      },
      (err) => handleFirestoreError(err, "list", "disputes")
    );
    state.adminUnsubs.push(uAdmDisputes);
  } else {
    state.adminDisputes = [];
  }

  if (hasAnyAdminPermission(["users", "deposits", "withdrawals", "topups", "disputes", "matches", "challenges", "overview"])) {
    const uAdmUsers = onSnapshot(
      collection(db, "users"),
      (snap) => {
        state.adminUsers = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (a.numericId || 0) - (b.numericId || 0));
        renderAdminView();
      },
      (err) => handleFirestoreError(err, "list", "users")
    );
    state.adminUnsubs.push(uAdmUsers);
  } else {
    state.adminUsers = [];
  }

  if (hasAdminPermission("settings")) {
    const uAdmPromos = onSnapshot(
      collection(db, "promo_codes"),
      (snap) => {
        state.promoCodes = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        renderAdminView();
      },
      (err) => handleFirestoreError(err, "list", "promo_codes")
    );
    state.adminUnsubs.push(uAdmPromos);
  } else {
    state.promoCodes = [];
  }

  if (state.isSuperAdmin) {
    const uSecret = onSnapshot(
      doc(db, "admin_secrets", "config"),
      (snap) => {
        if (snap.exists()) {
          state.adminPasscode = snap.data().passcode || "2026";
        }
      },
      (err) => handleFirestoreError(err, "get", "admin_secrets/config")
    );
    const uAdmRoles = onSnapshot(
      collection(db, "admin_roles"),
      (snap) => {
        state.adminRoles = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (b.updatedAtMs || b.createdAtMs || 0) - (a.updatedAtMs || a.createdAtMs || 0));
        if (state.activeView === "admin") {
          const topType = state.adminPageStack?.[state.adminPageStack.length - 1]?.type || "hub";
          if (topType === "hub") {
            renderAdminView();
          } else if (topType === "admin_access" && typeof refreshAdminRolesListDom === "function") {
            refreshAdminRolesListDom();
          }
        }
      },
      (err) => handleFirestoreError(err, "list", "admin_roles")
    );
    state.adminUnsubs.push(uSecret, uAdmRoles);
  } else {
    state.adminRoles = [];
  }

  if (hasAdminPermission("challenges")) {
    let admChProofReady = false;
    const seenAdmChProofKeys = new Set();
    const uAdmChallenges = onSnapshot(
      query(collection(db, "custom_challenges"), orderBy("createdAtMs", "desc"), limit(120)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        const makeProofKey = (c) =>
          `${c.id}_${Number(c.creatorProof?.submittedAtMs || 0)}_${Number(c.opponentProof?.submittedAtMs || 0)}`;
        if (!admChProofReady) {
          list
            .filter((c) => c.status === "proof_submitted")
            .forEach((c) => seenAdmChProofKeys.add(makeProofKey(c)));
          admChProofReady = true;
        } else {
          const freshCompleted = list.filter(
            (c) => c.status === "proof_submitted" && !seenAdmChProofKeys.has(makeProofKey(c))
          );
          list
            .filter((c) => c.status === "proof_submitted")
            .forEach((c) => seenAdmChProofKeys.add(makeProofKey(c)));
          if (freshCompleted.length) {
            playUiSound("notify");
            freshCompleted.slice(0, 2).forEach((c) => {
              const msg = `${c.title} (${c.mode}) — ${c.creatorIgn || "Creator"} vs ${c.opponentIgn || "Opponent"} ফলাফল/সমস্যা প্রমাণ পাঠিয়েছে।`;
              showToast(`নতুন কাস্টম চ্যালেঞ্জ Completed মেসেজ!`, "info");
              showMatchPushNotification("নতুন কাস্টম চ্যালেঞ্জ প্রমাণ!", msg, `adm-ch-${c.id}-${Date.now()}`);
            });
          }
        }
        sweepExpiredSettledChallenges();
      },
      () => {}
    );
    state.adminUnsubs.push(uAdmChallenges);
  }

  setTimeout(() => {
    if (!state.isAdmin) return;
    sweepAdminExpiredCommunityChat();
    sweepExpiredCompletedMatches();
    sweepExpiredSettledChallenges();
  }, 2500);
}

const RETENTION_24H_MS = 24 * 60 * 60 * 1000;
const RETENTION_7D_MS = 7 * 24 * 60 * 60 * 1000;
const CHALLENGE_SETTLED_RETENTION_MS = 10 * 60 * 1000;
const CHALLENGE_PUBLIC_WINDOW_MS = 5 * 60 * 1000;
const CHALLENGE_REPUBLISH_GRACE_MS = 1 * 60 * 1000;
const CHALLENGE_NO_ROOM_TIMEOUT_MS = 15 * 60 * 1000;

function formatChallengeCountdownMmSs(remainingMs) {
  const totalSec = Math.max(0, Math.ceil(Number(remainingMs || 0) / 1000));
  const mm = Math.floor(totalSec / 60);
  const ss = totalSec % 60;
  return `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

function getChallengeTiming(c, nowMs = Date.now()) {
  if (!c || c.status !== "open" || (c.opponentUid && c.opponentUid !== "")) {
    return {
      phase: "inactive",
      remainingMs: 0,
      expiresAt: 0,
      graceExpiresAt: 0,
      republishCount: Number(c?.republishCount || 0)
    };
  }
  const republishCount = Number(c.republishCount || 0);
  const pubAt = Number(c.publishedAtMs || c.createdAtMs || 0) || nowMs;
  const expiresAt = Number(c.expiresAtMs || pubAt + CHALLENGE_PUBLIC_WINDOW_MS);
  const graceExpiresAt =
    republishCount >= 1
      ? expiresAt
      : Number(c.graceExpiresAtMs || expiresAt + CHALLENGE_REPUBLISH_GRACE_MS);

  if (nowMs < expiresAt) {
    return {
      phase: "public",
      remainingMs: expiresAt - nowMs,
      expiresAt,
      graceExpiresAt,
      republishCount
    };
  }
  if (republishCount === 0 && nowMs < graceExpiresAt) {
    return {
      phase: "grace",
      remainingMs: graceExpiresAt - nowMs,
      expiresAt,
      graceExpiresAt,
      republishCount
    };
  }
  return {
    phase: "expired",
    remainingMs: 0,
    expiresAt,
    graceExpiresAt,
    republishCount
  };
}

function getRetentionDocTimeMs(item) {
  if (!item) return 0;
  const rawMs = Number(item.createdAtMs || item.processedAtMs || 0);
  if (rawMs > 0) return rawMs;
  if (item.createdAt && typeof item.createdAt.toMillis === "function") return item.createdAt.toMillis();
  if (item.processedAt && typeof item.processedAt.toMillis === "function") return item.processedAt.toMillis();
  return 0;
}

function getTxRetentionMs(txItem) {
  const txType = String(txItem?.type || "").toLowerCase();
  const txId = String(txItem?.id || "");
  if (
    txType === "deposit" ||
    txType === "withdraw" ||
    txType === "topup" ||
    (txType === "refund" && txId.startsWith("tx_wdref_"))
  ) {
    return RETENTION_7D_MS;
  }
  return RETENTION_24H_MS;
}

function isTxExpired(txItem, nowMs = Date.now()) {
  const ts = getRetentionDocTimeMs(txItem);
  return ts > 0 && nowMs - ts >= getTxRetentionMs(txItem);
}

function isDepositOrWithdrawExpired(item, nowMs = Date.now()) {
  if (!item || item.status === "pending") return false;
  const ts = getRetentionDocTimeMs(item);
  return ts > 0 && nowMs - ts >= RETENTION_7D_MS;
}

function isMatchExpiredCompleted(m, nowMs = Date.now()) {
  if (!m || m.status !== "completed") return false;
  const doneAt =
    Number(m.completedAtMs || 0) ||
    (m.updatedAt && typeof m.updatedAt.toMillis === "function" ? m.updatedAt.toMillis() : 0) ||
    Number(m.startTime || 0);
  return doneAt > 0 && nowMs - doneAt >= RETENTION_24H_MS;
}

const autoDeletedChallengeIds = new Set();
const autoDeletedMatchIds = new Set();
const autoDeletedCommunityMsgIds = new Set();
const autoDeletedChallengeChatKeys = new Set();
const autoDeletedUserDocKeys = new Set();

async function sweepExpiredSettledChallenges() {
  if (!hasAdminPermission("challenges")) return;
  const now = Date.now();
  for (const c of state.customChallenges || []) {
    if (c.status !== "completed" && c.status !== "cancelled") continue;
    const resolvedAt =
      Number(c.resolvedAtMs || c.completedAtMs || 0) ||
      (c.updatedAt && typeof c.updatedAt.toMillis === "function" ? c.updatedAt.toMillis() : 0) ||
      Number(c.createdAtMs || 0);
    if (!resolvedAt || now - resolvedAt < CHALLENGE_SETTLED_RETENTION_MS) continue;
    if (autoDeletedChallengeIds.has(c.id)) continue;
    autoDeletedChallengeIds.add(c.id);
    try {
      await deleteDoc(doc(db, "custom_challenges", c.id, "private", "room")).catch(() => {});
      const chatSnap = await getDocs(collection(db, "custom_challenges", c.id, "chat")).catch(() => null);
      if (chatSnap && !chatSnap.empty) {
        const docs = chatSnap.docs;
        for (let i = 0; i < docs.length; i += 400) {
          const batch = writeBatch(db);
          docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
          await batch.commit().catch(() => {});
        }
      }
      await deleteDoc(doc(db, "custom_challenges", c.id));
    } catch {
      autoDeletedChallengeIds.delete(c.id);
    }
  }
}

async function sweepExpiredCompletedMatches() {
  if (!hasAdminPermission("matches")) return;
  const now = Date.now();
  for (const m of state.matches || []) {
    if (!isMatchExpiredCompleted(m, now)) continue;
    if (autoDeletedMatchIds.has(m.id)) continue;
    autoDeletedMatchIds.add(m.id);
    try {
      const regsSnap = await getDocs(query(collection(db, "registrations"), where("matchId", "==", m.id))).catch(() => null);
      if (regsSnap && !regsSnap.empty) {
        const docs = regsSnap.docs;
        for (let i = 0; i < docs.length; i += 400) {
          const batch = writeBatch(db);
          docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
          await batch.commit().catch(() => {});
        }
      }
      await deleteDoc(doc(db, "matches", m.id, "private", "room")).catch(() => {});
      await deleteDoc(doc(db, "matches", m.id));
    } catch {
      autoDeletedMatchIds.delete(m.id);
    }
  }
}

function sweepExpiredCommunityChatMsgs(msgs = []) {
  if (!state.user || !Array.isArray(msgs) || !msgs.length) return;
  const now = Date.now();
  const isChatMod = hasAdminPermission("community_chat");
  msgs.forEach((m) => {
    const ts = Number(m?.createdAtMs || 0);
    if (!m?.id || !ts || now - ts < RETENTION_24H_MS) return;
    if (!isChatMod && m.uid !== state.user.uid && now - ts < RETENTION_24H_MS) return;
    if (autoDeletedCommunityMsgIds.has(m.id)) return;
    autoDeletedCommunityMsgIds.add(m.id);
    deleteDoc(doc(db, "community_chat", m.id)).catch(() => {
      autoDeletedCommunityMsgIds.delete(m.id);
    });
  });
}

async function sweepAdminExpiredCommunityChat() {
  if (!hasAdminPermission("community_chat")) return;
  try {
    const cutoff = Date.now() - RETENTION_24H_MS;
    const oldSnap = await getDocs(
      query(collection(db, "community_chat"), where("createdAtMs", "<=", cutoff), limit(100))
    );
    if (oldSnap.empty) return;
    const batch = writeBatch(db);
    oldSnap.docs.forEach((d) => {
      autoDeletedCommunityMsgIds.add(d.id);
      batch.delete(d.ref);
    });
    await batch.commit();
  } catch {}
}

function sweepExpiredChallengeChatMsgs(cid, msgs = []) {
  if (!state.user || !cid || !Array.isArray(msgs) || !msgs.length) return;
  const now = Date.now();
  msgs.forEach((m) => {
    const ts = Number(m?.createdAtMs || 0);
    if (!m?.id || !ts || now - ts < RETENTION_24H_MS) return;
    const k = `${cid}_${m.id}`;
    if (autoDeletedChallengeChatKeys.has(k)) return;
    autoDeletedChallengeChatKeys.add(k);
    deleteDoc(doc(db, "custom_challenges", cid, "chat", m.id)).catch(() => {
      autoDeletedChallengeChatKeys.delete(k);
    });
  });
}

function sweepUserExpiredRecords() {
  if (!state.user) return;
  const now = Date.now();
  const expiredRefs = [];
  const trackDelete = (colName, id) => {
    const k = `${colName}_${id}`;
    if (autoDeletedUserDocKeys.has(k)) return false;
    autoDeletedUserDocKeys.add(k);
    expiredRefs.push({ key: k, ref: doc(db, colName, id) });
    return true;
  };

  (state.transactions || []).forEach((t) => {
    if (t?.id && isTxExpired(t, now)) trackDelete("transactions", t.id);
  });
  (state.deposits || []).forEach((d) => {
    if (d?.id && isDepositOrWithdrawExpired(d, now)) trackDelete("deposits", d.id);
  });
  (state.withdrawals || []).forEach((w) => {
    if (w?.id && isDepositOrWithdrawExpired(w, now)) trackDelete("withdrawals", w.id);
  });

  if (!expiredRefs.length) return;
  for (let i = 0; i < expiredRefs.length; i += 400) {
    const chunk = expiredRefs.slice(i, i + 400);
    const batch = writeBatch(db);
    chunk.forEach((item) => batch.delete(item.ref));
    batch.commit().catch(() => {
      chunk.forEach((item) => autoDeletedUserDocKeys.delete(item.key));
    });
  }
}

function sweepAdminExpiredFinancialRecords() {
  if (!state.isAdmin) return;
  const now = Date.now();
  const expiredRefs = [];
  const trackDelete = (colName, id) => {
    const k = `adm_${colName}_${id}`;
    if (autoDeletedUserDocKeys.has(k)) return;
    autoDeletedUserDocKeys.add(k);
    expiredRefs.push({ key: k, ref: doc(db, colName, id) });
  };
  if (hasAdminPermission("deposits")) {
    (state.adminDeposits || []).forEach((d) => {
      if (d?.id && isDepositOrWithdrawExpired(d, now)) trackDelete("deposits", d.id);
    });
  }
  if (hasAdminPermission("withdrawals")) {
    (state.adminWithdrawals || []).forEach((w) => {
      if (w?.id && isDepositOrWithdrawExpired(w, now)) trackDelete("withdrawals", w.id);
    });
  }
  if (!expiredRefs.length) return;
  for (let i = 0; i < expiredRefs.length; i += 400) {
    const chunk = expiredRefs.slice(i, i + 400);
    const batch = writeBatch(db);
    chunk.forEach((item) => batch.delete(item.ref));
    batch.commit().catch(() => {
      chunk.forEach((item) => autoDeletedUserDocKeys.delete(item.key));
    });
  }
}

const autoExpiringOpenChallengeIds = new Set();
let openChallengeSweepRunning = false;
let lastChallengePhaseSig = "";

async function autoExpireAndRefundChallenge(c) {
  if (!c?.id || !state.user) return false;
  const isOwnCreator = c.creatorUid === state.user.uid;
  if (!isOwnCreator && !hasAdminPermission("challenges")) return false;
  if (autoExpiringOpenChallengeIds.has(c.id)) return false;
  autoExpiringOpenChallengeIds.add(c.id);
  try {
    let refundedAmount = 0;
    let refundedTitle = String(c.title || "কাস্টম চ্যালেঞ্জ");
    let didRefund = false;

    await runTransaction(db, async (tx) => {
      const cRef = doc(db, "custom_challenges", c.id);
      const cSnap = await tx.get(cRef);
      if (!cSnap.exists()) return;
      const cData = cSnap.data();
      if (cData.status !== "open" || (cData.opponentUid && cData.opponentUid !== "")) return;

      const timingNow = getChallengeTiming(cData, Date.now());
      if (timingNow.phase !== "expired") return;
      if (!isOwnCreator && Date.now() < timingNow.graceExpiresAt + 15000) return;

      const uRef = doc(db, "users", cData.creatorUid);
      const uSnap = await tx.get(uRef);
      if (!uSnap.exists()) return;
      const uData = uSnap.data();

      const refundAmt = Number(cData.entryFee || 0);
      refundedAmount = refundAmt;
      refundedTitle = String(cData.title || refundedTitle);

      if (refundAmt > 0) {
        tx.update(uRef, {
          depositBalance: Number(uData.depositBalance || 0) + refundAmt,
          lastChallengeRefundId: c.id,
          updatedAt: serverTimestamp()
        });

        const txId = `tx_chexp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        tx.set(doc(db, "transactions", txId), {
          id: txId,
          uid: cData.creatorUid,
          challengeId: c.id,
          type: "refund",
          amount: refundAmt,
          title: `সময় শেষ রিফান্ড: ${refundedTitle}`.slice(0, 160),
          description: "নির্ধারিত সময়ের মধ্যে প্রতিপক্ষ না পাওয়ায় অটো ডিলিট ও রিফান্ড",
          balanceType: "deposit",
          createdAtMs: Date.now(),
          createdAt: serverTimestamp()
        });
      }

      tx.delete(doc(db, "custom_challenges", c.id, "private", "room"));
      tx.delete(cRef);
      didRefund = true;
    });

    if (didRefund && isOwnCreator) {
      showToast(`"${refundedTitle}"-এর সময় শেষ হওয়ায় ডিলিট হয়েছে এবং ৳${refundedAmount} ওয়ালেটে রিফান্ড করা হয়েছে!`, "info");
    }
    return didRefund;
  } catch {
    autoExpiringOpenChallengeIds.delete(c.id);
    return false;
  }
}

async function sweepExpiredOpenChallenges() {
  if (!state.user || openChallengeSweepRunning) return;
  const nowMs = Date.now();
  const candidates = (state.customChallenges || []).filter((c) => {
    if (!c || c.status !== "open" || (c.opponentUid && c.opponentUid !== "")) return false;
    const t = getChallengeTiming(c, nowMs);
    if (t.phase !== "expired") return false;
    if (c.creatorUid === state.user.uid) return true;
    return Boolean(hasAdminPermission("challenges") && nowMs >= t.graceExpiresAt + 15000);
  });
  if (!candidates.length) return;
  openChallengeSweepRunning = true;
  try {
    for (const c of candidates) {
      await autoExpireAndRefundChallenge(c);
    }
  } finally {
    openChallengeSweepRunning = false;
  }
}

const autoNoRoomExpiredIds = new Set();
let noRoomChallengeSweepRunning = false;

async function autoExpireNoRoomChallenge(c) {
  if (!c?.id || !state.user) return false;
  const isOpponent = Boolean(c.opponentUid && c.opponentUid === state.user.uid);
  const isCreator = c.creatorUid === state.user.uid;
  if (!isOpponent && !isCreator && !hasAdminPermission("challenges")) return false;
  if (autoNoRoomExpiredIds.has(c.id)) return false;
  autoNoRoomExpiredIds.add(c.id);
  try {
    let refundedAmount = 0;
    let refundedTitle = String(c.title || "কাস্টম চ্যালেঞ্জ");
    let didRefund = false;
    const chatSnap = await getDocs(collection(db, "custom_challenges", c.id, "chat")).catch(() => null);

    await runTransaction(db, async (tx) => {
      const cRef = doc(db, "custom_challenges", c.id);
      const roomRef = doc(db, "custom_challenges", c.id, "private", "room");
      const [cSnap, rSnap] = await Promise.all([tx.get(cRef), tx.get(roomRef)]);
      if (!cSnap.exists()) return;
      const cData = cSnap.data();
      if (cData.status !== "accepted" || !cData.opponentUid || cData.roomProvided === true) return;

      const accAt = Number(cData.acceptedAtMs || 0);
      if (!accAt || Date.now() < accAt + CHALLENGE_NO_ROOM_TIMEOUT_MS) return;

      const rData = rSnap.exists() ? rSnap.data() : null;
      if (rData && String(rData.roomId || "").trim() && String(rData.roomPassword || "").trim()) {
        return;
      }

      const refundAmt = Number(cData.entryFee || 0);
      const oppUid = String(cData.opponentUid);
      refundedAmount = refundAmt;
      refundedTitle = String(cData.title || refundedTitle);
      const nowTs = Date.now();

      if (refundAmt > 0) {
        tx.update(doc(db, "users", oppUid), {
          depositBalance: increment(refundAmt),
          lastChallengeRefundId: c.id,
          updatedAt: serverTimestamp()
        });

        const txId = `tx_chnoroom_${nowTs}_${Math.random().toString(36).slice(2, 6)}`;
        tx.set(doc(db, "transactions", txId), {
          id: txId,
          uid: oppUid,
          challengeId: c.id,
          type: "refund",
          amount: refundAmt,
          title: `কাস্টম চ্যালেঞ্জ রিফান্ড: ${refundedTitle}`.slice(0, 160),
          description: "ম্যাচ বাতিল হওয়ায় এন্ট্রি ফি রিফান্ড",
          balanceType: "deposit",
          createdAtMs: nowTs,
          createdAt: serverTimestamp()
        });

        const nid = `notif_chnoroom_${nowTs}_${oppUid.slice(0, 8)}_${Math.random().toString(36).slice(2, 5)}`;
        tx.set(doc(db, "notifications", nid), {
          id: nid,
          uid: oppUid,
          challengeId: c.id,
          title: "কাস্টম চ্যালেঞ্জ রিফান্ড",
          message: `"${refundedTitle}" বাতিল হওয়ায় ৳${refundAmt} আপনার ব্যালেন্সে রিফান্ড করা হয়েছে।`,
          type: "info",
          read: false,
          createdAtMs: nowTs,
          createdAt: serverTimestamp()
        });
      }

      tx.delete(roomRef);
      if (chatSnap && !chatSnap.empty) {
        chatSnap.docs.slice(0, 400).forEach((d) => tx.delete(d.ref));
      }
      tx.delete(cRef);
      didRefund = true;
    });

    if (didRefund && isOpponent) {
      showToast(`"${refundedTitle}" বাতিল হওয়ায় ৳${refundedAmount} আপনার ওয়ালেটে রিফান্ড করা হয়েছে!`, "info");
    }
    return didRefund;
  } catch {
    autoNoRoomExpiredIds.delete(c.id);
    return false;
  }
}

async function sweepExpiredNoRoomChallenges() {
  if (!state.user || noRoomChallengeSweepRunning) return;
  const nowMs = Date.now();
  const candidates = (state.customChallenges || []).filter((c) => {
    if (!c || c.status !== "accepted" || !c.opponentUid || c.roomProvided === true) return false;
    const accAt = Number(c.acceptedAtMs || 0);
    if (!accAt || nowMs < accAt + CHALLENGE_NO_ROOM_TIMEOUT_MS) return false;
    if (c.opponentUid === state.user.uid || c.creatorUid === state.user.uid) return true;
    return Boolean(hasAdminPermission("challenges"));
  });
  if (!candidates.length) return;
  noRoomChallengeSweepRunning = true;
  try {
    for (const c of candidates) {
      await autoExpireNoRoomChallenge(c);
    }
  } finally {
    noRoomChallengeSweepRunning = false;
  }
}

function tickChallengeCountdowns() {
  const nowMs = Date.now();
  const hasNoRoomDue =
    Boolean(state.user) &&
    (state.customChallenges || []).some((c) => {
      if (!c || c.status !== "accepted" || !c.opponentUid || c.roomProvided === true) return false;
      if (autoNoRoomExpiredIds.has(c.id)) return false;
      const accAt = Number(c.acceptedAtMs || 0);
      if (!accAt || nowMs < accAt + CHALLENGE_NO_ROOM_TIMEOUT_MS) return false;
      return (
        c.opponentUid === state.user.uid ||
        c.creatorUid === state.user.uid ||
        hasAdminPermission("challenges")
      );
    });
  if (hasNoRoomDue) {
    sweepExpiredNoRoomChallenges();
  }

  const openList = (state.customChallenges || []).filter(
    (c) => c && c.status === "open" && (!c.opponentUid || c.opponentUid === "")
  );

  document.querySelectorAll("[data-ch-countdown]").forEach((el) => {
    const targetMs = Number(el.dataset.chTargetMs || 0);
    const phase = el.dataset.chPhase || "public";
    const rem = Math.max(0, targetMs - nowMs);
    const prefix = phase === "grace" ? "⏳ " : "⏱ ";
    el.textContent = `${prefix}${formatChallengeCountdownMmSs(rem)}`;
    if (phase === "public") {
      el.classList.toggle("is-urgent", rem <= 60000);
    }
  });

  if (!openList.length) {
    lastChallengePhaseSig = "";
    return;
  }

  let hasExpiredToSweep = false;
  const sigParts = openList.map((c) => {
    const t = getChallengeTiming(c, nowMs);
    if (t.phase === "expired") hasExpiredToSweep = true;
    return `${c.id}:${t.phase}:${t.republishCount}`;
  });
  const nextSig = sigParts.join("|");
  const phaseChanged = Boolean(lastChallengePhaseSig && lastChallengePhaseSig !== nextSig);
  lastChallengePhaseSig = nextSig;

  if (hasExpiredToSweep) {
    sweepExpiredOpenChallenges();
  }
  if (phaseChanged && state.activeView === "challenges") {
    renderChallengesView();
  }
}

setInterval(tickChallengeCountdowns, 1000);

setInterval(() => {
  if (state.user) {
    sweepUserExpiredRecords();
    sweepExpiredOpenChallenges();
    sweepExpiredNoRoomChallenges();
  }
  if (state.isAdmin) {
    sweepExpiredSettledChallenges();
    sweepExpiredCompletedMatches();
    sweepAdminExpiredCommunityChat();
    sweepAdminExpiredFinancialRecords();
    const topAdmType = state.adminPageStack?.[state.adminPageStack.length - 1]?.type || "hub";
    if (state.activeView === "admin" && topAdmType === "challenges" && state.adminUnlocked) {
      renderAdminView();
    }
  }
}, 30000);

// ============================================================================
// Auth Modal & Actions
// ============================================================================
const EYE_OPEN_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`;
const EYE_CLOSED_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 19c-6.5 0-10-7-10-7a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 5c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="2" y1="2" x2="22" y2="22"/></svg>`;

function syncPasswordEyeButton(btn, visible) {
  if (!btn) return;
  btn.innerHTML = visible ? EYE_CLOSED_SVG : EYE_OPEN_SVG;
  btn.classList.toggle("is-visible", visible);
  btn.setAttribute("aria-pressed", visible ? "true" : "false");
  btn.setAttribute("aria-label", visible ? "Hide password" : "Show password");
}

function resetAuthPasswordVisibility() {
  document.querySelectorAll("[data-toggle-pass]").forEach((btn) => {
    const inputEl = document.getElementById(btn.dataset.togglePass);
    if (inputEl) inputEl.type = "password";
    syncPasswordEyeButton(btn, false);
  });
}

function openAuthModal(mode = "login") {
  state.authMode = mode;
  const isReg = mode === "register";
  const isForgot = mode === "forgot";
  const lang = getAppLang();
  const isEn = lang === "en";

  document.querySelectorAll("[data-auth-mode]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.authMode === mode);
    if (isEn) {
      if (btn.dataset.authMode === "login") btn.textContent = "Login";
      else if (btn.dataset.authMode === "register") btn.textContent = "Register";
      else if (btn.dataset.authMode === "forgot") btn.textContent = "Reset Password";
    } else {
      if (btn.dataset.authMode === "login") btn.textContent = "লগইন";
      else if (btn.dataset.authMode === "register") btn.textContent = "রেজিস্টার";
      else if (btn.dataset.authMode === "forgot") btn.textContent = "পাসওয়ার্ড রিসেট";
    }
  });

  document.getElementById("authFirstLastGroup")?.classList.toggle("hidden", !isReg);
  document.getElementById("authUsernameGroup")?.classList.toggle("hidden", !isReg);
  document.getElementById("authPhoneGroup")?.classList.toggle("hidden", !isReg);
  document.getElementById("authPasswordGroup")?.classList.toggle("hidden", isForgot);
  document.getElementById("authConfirmPasswordGroup")?.classList.toggle("hidden", !isReg);
  document.getElementById("authReferGroup")?.classList.toggle("hidden", !isReg);

  const fnInput = document.getElementById("authFirstNameInput");
  const lnInput = document.getElementById("authLastNameInput");
  const emInput = document.getElementById("authEmailInput");
  const unInput = document.getElementById("authUsernameInput");
  const phInput = document.getElementById("authPhoneInput");
  const pwInput = document.getElementById("authPasswordInput");
  const cpwInput = document.getElementById("authConfirmPasswordInput");

  if (fnInput) fnInput.required = isReg;
  if (lnInput) lnInput.required = isReg;
  if (unInput) unInput.required = isReg;
  if (phInput) phInput.required = isReg;
  if (pwInput) {
    pwInput.required = !isForgot;
    pwInput.autocomplete = isReg ? "new-password" : "current-password";
  }
  if (cpwInput) cpwInput.required = isReg;

  const googleTxtEl = document.getElementById("googleSignInBtnText");
  const dividerTxtEl = document.getElementById("authDividerText");
  const emailLblEl = document.getElementById("authEmailLabel");
  const pwLblEl = document.getElementById("authPasswordLabel");

  if (isEn) {
    if (googleTxtEl) googleTxtEl.textContent = isReg ? "Continue with Google" : "Sign in with Google";
    if (dividerTxtEl) dividerTxtEl.textContent = isReg ? "Or register with Email" : "Or continue with Email";
    if (emailLblEl) emailLblEl.textContent = "Email";
    if (emInput) emInput.placeholder = "Enter your email";
    if (pwLblEl) pwLblEl.textContent = "Password";
    if (pwInput) pwInput.placeholder = "At least 6 characters";
  } else {
    if (googleTxtEl) googleTxtEl.textContent = "Google দিয়ে সাইন-ইন করুন";
    if (dividerTxtEl) dividerTxtEl.textContent = "অথবা Email দিয়ে";
    if (emailLblEl) emailLblEl.textContent = "ইমেইল";
    if (emInput) emInput.placeholder = "name@gmail.com";
    if (pwLblEl) pwLblEl.textContent = "পাসওয়ার্ড";
    if (pwInput) pwInput.placeholder = "কমপক্ষে ৬ অক্ষর";
  }

  const titles = isEn
    ? { login: "BooyahDesk Login", register: "Create New Account", forgot: "Reset Password" }
    : { login: "BooyahDesk লগইন", register: "নতুন অ্যাকাউন্ট খুলুন", forgot: "পাসওয়ার্ড রিসেট করুন" };
  const submitTexts = isEn
    ? { login: "Log In", register: "Create Account", forgot: "Send Reset Link" }
    : { login: "লগইন করুন", register: "অ্যাকাউন্ট তৈরি করুন", forgot: "রিসেট লিংক পাঠান" };
  document.getElementById("authModalTitle").textContent = titles[mode] || titles.login;
  document.getElementById("authSubmitBtn").textContent = submitTexts[mode] || submitTexts.login;

  resetAuthPasswordVisibility();

  const pendingRef = localStorage.getItem("bd_pending_ref");
  if (pendingRef && isReg) {
    const refInput = document.getElementById("authReferInput");
    if (refInput) refInput.value = pendingRef;
  }

  openModal("authModal");
  applyDomLanguage(document.getElementById("authModal"), lang);
}

function setupAuthHandlers() {
  resetAuthPasswordVisibility();
  setupPhoneVerifyModalHandlers();

  document.querySelectorAll("[data-toggle-pass]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.dataset.togglePass;
      const inputEl = document.getElementById(targetId);
      if (!inputEl) return;
      const show = inputEl.type === "password";
      inputEl.type = show ? "text" : "password";
      syncPasswordEyeButton(btn, show);
    });
  });

  document.querySelectorAll("[data-auth-mode]").forEach((btn) => {
    btn.addEventListener("click", () => openAuthModal(btn.dataset.authMode));
  });

  document.getElementById("headerAuthBtn").addEventListener("click", () => {
    if (state.user) navigateTo("profile");
    else openAuthModal("login");
  });

  document.getElementById("googleSignInBtn").addEventListener("click", async () => {
    const lang = getAppLang();
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      await ensureUserProfile(cred.user);
      closeModal("authModal");
      showToast(t("সফলভাবে Google দিয়ে সাইন-ইন হয়েছে!", "Signed in with Google successfully!", lang), "success");
    } catch (err) {
      showToast(formatFriendlyError(err, t("Google সাইন-ইন সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।", "Google sign-in failed. Please try again.", lang), lang), "error");
    }
  });

  document.getElementById("authEmailForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const lang = getAppLang();
    const email = (document.getElementById("authEmailInput")?.value || "").trim();
    const password = document.getElementById("authPasswordInput")?.value || "";
    const confirmPassword = document.getElementById("authConfirmPasswordInput")?.value || "";
    const firstName = (document.getElementById("authFirstNameInput")?.value || "").trim().slice(0, 40);
    const lastName = (document.getElementById("authLastNameInput")?.value || "").trim().slice(0, 40);
    const rawUsername = (document.getElementById("authUsernameInput")?.value || "").trim();
    const rawPhone = (document.getElementById("authPhoneInput")?.value || "").trim();
    const refCode = (document.getElementById("authReferInput")?.value || "").trim().toUpperCase();
    const submitBtn = document.getElementById("authSubmitBtn");

    try {
      if (state.authMode === "login") {
        if (submitBtn) submitBtn.disabled = true;
        await signInWithEmailAndPassword(auth, email, password);
        closeModal("authModal");
        showToast(t("লগইন সফল হয়েছে!", "Logged in successfully!", lang), "success");
      } else if (state.authMode === "register") {
        if (!firstName) return showToast(t("অনুগ্রহ করে নামের প্রথম অংশ লিখুন।", "Please enter your first name.", lang), "warning");
        if (!lastName) return showToast(t("অনুগ্রহ করে নামের শেষ অংশ লিখুন।", "Please enter your last name.", lang), "warning");
        if (!email) return showToast(t("অনুগ্রহ করে ইমেইল ঠিকানা লিখুন।", "Please enter your email address.", lang), "warning");

        const unameNorm = normalizeUsernameInput(rawUsername);
        if (!unameNorm.valid) {
          document.getElementById("authUsernameInput")?.focus();
          return showToast(getUsernameFormatError(unameNorm.errorCode, lang), "warning");
        }
        const phoneNorm = normalizeBdPhoneInput(rawPhone);
        if (!phoneNorm.valid) {
          document.getElementById("authPhoneInput")?.focus();
          return showToast(
            t(
              "সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।",
              "Please enter a valid 11-digit Bangladeshi mobile number (e.g. 017XXXXXXXX).",
              lang
            ),
            "warning"
          );
        }
        if (password.length < 6) {
          return showToast(t("পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।", "Password must be at least 6 characters long.", lang), "warning");
        }
        if (password !== confirmPassword) {
          return showToast(t("পাসওয়ার্ড দুটি মেলেনি। কনফার্ম পাসওয়ার্ড চেক করুন।", "Passwords do not match. Please check Confirm Password.", lang), "warning");
        }

        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = t("তথ্য যাচাই হচ্ছে...", "Verifying details...", lang);
        }

        const [avail, phoneAvail] = await Promise.all([
          checkUsernameAvailability(unameNorm.clean),
          checkPhoneAvailability(phoneNorm.phone)
        ]);
        if (!avail.available) {
          document.getElementById("authUsernameInput")?.focus();
          showToast(t("এই ইউজারনেমটি ইতিমধ্যেই অন্য কেউ ব্যবহার করছে। অনুগ্রহ করে অন্য একটি ইউজারনেম দিন।", "This username is already taken. Please choose another username.", lang), "error");
          return;
        }
        if (!phoneAvail.available) {
          document.getElementById("authPhoneInput")?.focus();
          showToast(
            t(
              "এই মোবাইল নম্বরটি ইতিমধ্যেই অন্য একটি অ্যাকাউন্টে ব্যবহার করা হয়েছে। প্রতিটি নম্বর কেবল একটি অ্যাকাউন্টেই ব্যবহারযোগ্য।",
              "This mobile number is already linked to another account. Each number can only be used once.",
              lang
            ),
            "error"
          );
          return;
        }

        const fullName = `${firstName} ${lastName}`.trim().slice(0, 80);
        pendingRegistrationMeta = {
          email: email.toLowerCase(),
          firstName,
          lastName,
          name: fullName,
          username: unameNorm.clean,
          phone: phoneNorm.phone,
          refCode,
          createdAtMs: Date.now()
        };

        if (submitBtn) {
          submitBtn.textContent = t("অ্যাকাউন্ট তৈরি হচ্ছে...", "Creating Account...", lang);
        }

        const cred = await createUserWithEmailAndPassword(auth, email, password);
        state.user = cred.user;
        syncComputedAdminState(cred.user);
        await updateProfile(cred.user, { displayName: fullName }).catch(() => {});
        sendEmailVerification(cred.user).catch(() => {});
        await ensureUserProfile(
          cred.user,
          { firstName, lastName, name: fullName, username: unameNorm.clean, phone: phoneNorm.phone, refCode },
          refCode
        );
        pendingRegistrationMeta = null;
        document.getElementById("authEmailForm")?.reset();
        resetAuthPasswordVisibility();
        closeModal("authModal");
        renderAll();
        showToast(t("অ্যাকাউন্ট তৈরি হয়েছে! আপনি স্বয়ংক্রিয়ভাবে লগইন হয়ে গেছেন।", "Account created! You are now logged in automatically.", lang), "success");
      } else {
        if (submitBtn) submitBtn.disabled = true;
        await sendPasswordResetEmail(auth, email);
        showToast(t("পাসওয়ার্ড রিসেট লিংক আপনার ইমেইলে পাঠানো হয়েছে।", "Password reset link sent to your email.", lang), "success");
        openAuthModal("login");
      }
    } catch (err) {
      pendingRegistrationMeta = null;
      if (state.authMode === "register") {
        showToast(formatFriendlyError(err, t("রেজিস্ট্রেশন সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।", "Registration failed. Please try again.", lang), lang), "error");
      } else if (state.authMode === "forgot") {
        showToast(formatFriendlyError(err, t("পাসওয়ার্ড রিসেট লিংক পাঠানো যায়নি। ইমেইল চেক করে আবার চেষ্টা করুন।", "Could not send password reset link. Check your email and try again.", lang), lang), "error");
      } else {
        showToast(formatFriendlyError(err, t("লগইন করা যায়নি। ইমেইল ও পাসওয়ার্ড চেক করে আবার চেষ্টা করুন।", "Login failed. Check your email and password and try again.", lang), lang), "error");
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        const submitTexts = lang === "en"
          ? { login: "Log In", register: "Create Account", forgot: "Send Reset Link" }
          : { login: "লগইন করুন", register: "অ্যাকাউন্ট তৈরি করুন", forgot: "রিসেট লিংক পাঠান" };
        submitBtn.textContent = submitTexts[state.authMode] || submitTexts.login;
      }
    }
  });

  document.getElementById("logoutBtn")?.addEventListener("click", async () => {
    await signOut(auth);
    showToast(t("লগআউট সম্পন্ন হয়েছে।", "Logged out successfully."), "info");
    navigateTo("home");
  });
}

// ============================================================================
// Rendering: Header, Notice Bar, Hero Slider, Announcement Popup
// ============================================================================
function getEffectiveAppLogoUrl() {
  const raw = sanitizeSafeUrl(state.appConfig?.appLogoUrl || "", true);
  return raw || "./icon.svg";
}

function getEffectiveBrandName() {
  return String(state.appConfig?.brandName || BRAND_CONFIG.brandName || "BooyahDesk").trim() || "BooyahDesk";
}

function syncAppBrandDom() {
  const logoSrc = getEffectiveAppLogoUrl();
  const brandName = getEffectiveBrandName();

  const headerLogo = document.getElementById("headerBrandLogo");
  if (headerLogo) {
    headerLogo.src = logoSrc;
    headerLogo.alt = `${brandName} Logo`;
  }
  const headerName = document.getElementById("headerBrandName");
  if (headerName) headerName.textContent = brandName;

  const maintLogo = document.getElementById("maintenanceLogoImg");
  if (maintLogo) {
    maintLogo.src = logoSrc;
    maintLogo.alt = brandName;
  }

  document.querySelectorAll(".subpage-brand-logo").forEach((img) => {
    img.src = logoSrc;
    img.alt = brandName;
  });
  document.querySelectorAll(".subpage-brand-name").forEach((el) => {
    el.textContent = brandName;
  });
  document.querySelectorAll(".subpage-brand-badge").forEach((btn) => {
    btn.setAttribute("aria-label", `${brandName} Home`);
  });
  document.querySelectorAll(".ludo-home-brand-logo").forEach((img) => {
    img.src = logoSrc;
    img.alt = brandName;
  });

  const faviconEl = document.getElementById("appFaviconSvg");
  if (faviconEl) {
    faviconEl.href = logoSrc;
    if (logoSrc === "./icon.svg") {
      faviconEl.type = "image/svg+xml";
    } else {
      faviconEl.removeAttribute("type");
    }
  }
}

function renderHeaderAndNotice() {
  const cfg = state.appConfig;
  syncAppBrandDom();
  const maintOverlay = document.getElementById("maintenanceOverlay");
  const maintMsg = document.getElementById("maintenanceMessageText");
  const maintBtn = document.getElementById("maintenanceAdminBtn");

  if (cfg.maintenanceMode && !state.isAdmin) {
    maintMsg.textContent = cfg.maintenanceMessage || DEFAULT_APP_CONFIG.maintenanceMessage;
    maintOverlay.classList.remove("hidden");
    maintBtn.classList.remove("hidden");
  } else {
    maintOverlay.classList.add("hidden");
  }

  // Header chips
  const numChip = document.getElementById("headerNumericId");
  const walChip = document.getElementById("headerWalletChip");
  const walAmt = document.getElementById("headerWalletAmount");
  const bellBtn = document.getElementById("notifBellBtn");
  const unreadBadge = document.getElementById("notifUnreadBadge");
  const authBtn = document.getElementById("headerAuthBtn");
  const adminBtn = document.getElementById("adminHeaderBtn");

  if (state.user && state.profile) {
    numChip.textContent = `ID: #${state.profile.numericId}`;
    numChip.classList.remove("hidden");
    const totalBal = Number(state.profile.depositBalance || 0) + Number(state.profile.winningBalance || 0);
    walAmt.textContent = totalBal;
    walChip.classList.remove("hidden");
    bellBtn.classList.remove("hidden");
    authBtn.textContent = "প্রোফাইল";

    const unreadCount = state.notifications.filter((n) => !n.read && n.uid === state.user.uid).length;
    unreadBadge.textContent = unreadCount;
    unreadBadge.classList.toggle("hidden", unreadCount === 0);

    adminBtn.classList.toggle("hidden", !state.isAdmin);
  } else {
    numChip.classList.add("hidden");
    walChip.classList.add("hidden");
    bellBtn.classList.add("hidden");
    adminBtn.classList.add("hidden");
    authBtn.textContent = "লগইন";
  }

  // Notice Bar (Only shown on Home screen)
  const noticeBar = document.getElementById("noticeBar");
  const noticeTag = document.getElementById("noticeTag");
  const noticeText = document.getElementById("noticeText");
  const noticeTrack = document.getElementById("noticeTrack");

  if (state.activeView === "home" && cfg.notice && cfg.notice.active && cfg.notice.text) {
    noticeBar.classList.remove("hidden");
    const cat = cfg.notice.category || "general";
    const labels = { urgent: "জরুরি নোটিশ", warning: "সতর্ক বার্তা", general: "সাধারণ নোটিশ" };
    noticeTag.textContent = labels[cat] || "নোটিশ";
    noticeTag.className = `notice-tag ${cat}`;
    noticeText.textContent = cfg.notice.text;
    noticeTrack.classList.toggle("scrolling", cfg.notice.text.length > 42);
  } else {
    noticeBar.classList.add("hidden");
  }
}

function sanitizeSafeUrl(raw, allowDataImage = false) {
  const val = String(raw || "").trim();
  if (!val) return "";
  if (allowDataImage && /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(val)) {
    return val;
  }
  if (/^(javascript|data|vbscript):/i.test(val)) return "";
  if (/^(https?:\/\/|\/|\.\/|#)/i.test(val)) return val;
  return `https://${val}`;
}

function normalizeBannerUrl(raw) {
  return sanitizeSafeUrl(raw, false);
}

function sanitizeSafeAudioDataUrl(raw) {
  const val = String(raw || "").trim();
  if (!val) return "";
  if (/^data:audio\/(webm|ogg|mp4|mpeg|mp3|wav|aac|x-m4a)(?:;[a-z0-9.=+-]+)*;base64,[A-Za-z0-9+/=]+$/i.test(val)) {
    return val;
  }
  return "";
}

function openChatImageLightbox(rawSrc) {
  const safeSrc = sanitizeSafeUrl(rawSrc, true);
  if (!safeSrc) return;
  document.getElementById("chatImgLightboxOverlay")?.remove();
  const overlay = document.createElement("div");
  overlay.id = "chatImgLightboxOverlay";
  overlay.className = "chat-img-lightbox";
  overlay.innerHTML = `
    <button type="button" class="chat-img-lightbox-close" aria-label="Close">✕</button>
    <img src="${esc(safeSrc)}" alt="Chat Photo" referrerpolicy="no-referrer" />
  `;
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay || e.target.closest(".chat-img-lightbox-close")) {
      overlay.remove();
    }
  });
  document.body.appendChild(overlay);
}

function resolveAdminMediaValue(urlInputId, dataInputId, fallbackUrl) {
  const dataVal = document.getElementById(dataInputId)?.value.trim() || "";
  if (dataVal) {
    const cleanData = sanitizeSafeUrl(dataVal, true);
    if (cleanData) return cleanData;
  }
  const urlVal = document.getElementById(urlInputId)?.value.trim() || "";
  return sanitizeSafeUrl(urlVal, true) || fallbackUrl;
}

function populateAdminMediaField(urlInputId, dataInputId, previewImgId, clearBtnId, value, fallbackUrl) {
  const urlEl = document.getElementById(urlInputId);
  const dataEl = document.getElementById(dataInputId);
  const prevEl = document.getElementById(previewImgId);
  const clearEl = document.getElementById(clearBtnId);
  const raw = String(value || "").trim();
  const safe = sanitizeSafeUrl(raw, true);

  if (raw.startsWith("data:image/") && safe) {
    if (dataEl) dataEl.value = safe;
    if (urlEl) {
      urlEl.value = "";
      urlEl.placeholder = "ফাইল থেকে ছবি সেট আছে (অথবা URL লিখুন)";
    }
    if (prevEl) prevEl.src = safe;
    if (clearEl) clearEl.classList.remove("hidden");
  } else {
    if (dataEl) dataEl.value = "";
    if (urlEl) {
      urlEl.value = raw || fallbackUrl;
      urlEl.placeholder = `https://... বা ${fallbackUrl}`;
    }
    if (prevEl) prevEl.src = safe || fallbackUrl;
    if (clearEl) clearEl.classList.add("hidden");
  }
}

function wireAdminMediaField({
  urlInputId,
  dataInputId,
  fileInputId,
  previewImgId,
  clearBtnId,
  fallbackUrl,
  maxDim = 800,
  quality = 0.65,
  maxLength = 140000
}) {
  const urlEl = document.getElementById(urlInputId);
  const dataEl = document.getElementById(dataInputId);
  const fileEl = document.getElementById(fileInputId);
  const prevEl = document.getElementById(previewImgId);
  const clearEl = document.getElementById(clearBtnId);

  if (prevEl) {
    prevEl.onerror = () => {
      if (prevEl.src !== fallbackUrl) prevEl.src = fallbackUrl;
    };
  }

  fileEl?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFileToDataUrl(file, maxDim, quality, maxLength);
      if (dataEl) dataEl.value = compressed;
      if (urlEl) {
        urlEl.value = "";
        urlEl.placeholder = "ফাইল থেকে ছবি সেট আছে (অথবা URL লিখুন)";
      }
      if (prevEl) prevEl.src = compressed;
      if (clearEl) clearEl.classList.remove("hidden");
      showToast("ফাইল থেকে ছবি প্রস্তুত হয়েছে! এখন সেভ/যোগ করুন।", "success");
    } catch (err) {
      showToast(err.message || "ছবি আপলোড করা যায়নি।", "error");
    } finally {
      e.target.value = "";
    }
  });

  urlEl?.addEventListener("input", () => {
    const typed = urlEl.value.trim();
    if (typed) {
      if (dataEl) dataEl.value = "";
      if (clearEl) clearEl.classList.add("hidden");
    }
    const safeTyped = sanitizeSafeUrl(typed, true);
    if (prevEl) prevEl.src = safeTyped || fallbackUrl;
  });

  clearEl?.addEventListener("click", () => {
    populateAdminMediaField(urlInputId, dataInputId, previewImgId, clearBtnId, fallbackUrl, fallbackUrl);
    showToast("ছবি ডিফল্ট অবস্থায় রিসেট হয়েছে।", "info");
  });
}

let heroAutoTimer = null;
let lastHeroBannerKey = "";
let heroDidSwipe = false;

function stopHeroAutoTimer() {
  if (heroAutoTimer) {
    clearInterval(heroAutoTimer);
    heroAutoTimer = null;
  }
}

function updateHeroSliderPosition() {
  const track = document.getElementById("heroSliderTrack");
  const dots = document.getElementById("heroDots");
  if (!track) return;
  track.style.transform = `translateX(-${state.heroIndex * 100}%)`;
  if (dots) {
    dots.querySelectorAll(".slider-dot").forEach((d, i) => d.classList.toggle("active", i === state.heroIndex));
  }
}

function startHeroAutoTimer() {
  stopHeroAutoTimer();
  const banners = (state.appConfig.banners || []).filter((b) => b.imageUrl);
  if (banners.length > 1) {
    heroAutoTimer = setInterval(() => {
      state.heroIndex = (state.heroIndex + 1) % banners.length;
      updateHeroSliderPosition();
    }, 4500);
  }
}

const IN_APP_ACTION_OPTIONS = [
  { value: "matches", label: "ম্যাচসমূহ (Match)" },
  { value: "category", label: "ক্যাটাগরি (Category সিলেক্ট)" },
  { value: "deposit", label: "ডিপোজিট (Deposit)" },
  { value: "withdraw", label: "উইথড্র (Withdraw)" },
  { value: "refer", label: "রেফার ও বোনাস (Refer)" },
  { value: "rules", label: "গেম রুলস (Rules)" },
  { value: "leaderboard", label: "লিডারবোর্ড (Leaderboard)" },
  { value: "topup", label: "Top Up (ডায়মন্ড শপ)" },
  { value: "shop", label: "Shop (প্রোডাক্ট শপ)" },
  { value: "quests", label: "মিশন ও টাস্ক (Missions)" },
  { value: "full_guide", label: "FULL GUIDE (সম্পূর্ণ গাইড)" },
  { value: "challenges", label: "Create / তৈরী (কাস্টম চ্যালেঞ্জ)" },
  { value: "promo_code", label: "প্রোমো কোড (Promo Code)" },
  { value: "support", label: "সাপোর্ট (Support)" },
  { value: "daily_spin", label: "ডেইলি স্পিন (Daily Spin)" },
  { value: "wallet", label: "ওয়ালেট (Wallet)" },
  { value: "profile", label: "প্রোফাইল (Profile)" },
  { value: "home", label: "হোম (Home)" },
  { value: "none", label: "কোনো অ্যাকশন না" }
];

const IN_APP_ACTION_LABELS = Object.fromEntries(IN_APP_ACTION_OPTIONS.map((o) => [o.value, o.label]));

function buildInAppActionOptionsHtml(selectedVal = "matches") {
  return IN_APP_ACTION_OPTIONS.map(
    (opt) => `<option value="${esc(opt.value)}" ${selectedVal === opt.value ? "selected" : ""}>${esc(opt.label)}</option>`
  ).join("");
}

function buildCategorySelectOptionsHtml(selectedCatId = "") {
  const cats = (state.categories || []).length ? state.categories : STARTER_CATEGORIES;
  if (!cats.length) {
    return `<option value="">কোনো ক্যাটাগরি পাওয়া যায়নি</option>`;
  }
  return cats
    .map(
      (c) => `<option value="${esc(c.id)}" ${selectedCatId === c.id ? "selected" : ""}>${esc(c.name || c.id)}${c.active === false ? " (Hidden)" : ""}</option>`
    )
    .join("");
}

function formatInAppActionSummary(tab, catId = "") {
  const t = tab || "matches";
  if (t === "category") {
    const cat = (state.categories || []).find((c) => c.id === catId);
    return cat ? `ক্যাটাগরি: ${cat.name}` : "ক্যাটাগরি (Category)";
  }
  return IN_APP_ACTION_LABELS[t] || t;
}

function openFullGuideModal() {
  const guides = Array.isArray(state.appConfig.fullGuides)
    ? state.appConfig.fullGuides
    : DEFAULT_APP_CONFIG.fullGuides;
  document.getElementById("infoModalTitle").textContent = "BooyahDesk সম্পূর্ণ গাইড (FULL GUIDE)";
  document.getElementById("infoModalBody").innerHTML = guides.length
    ? `<div class="stack-form">
        ${guides
          .map((g) => {
            const safeLink = sanitizeSafeUrl(g.linkUrl || "");
            return `
            <div class="admin-item-card" style="margin:0;">
              <strong>${esc(g.title || "")}</strong>
              <p class="row-sub" style="margin-top:4px;white-space:pre-line;">${esc(g.body || "")}</p>
              ${safeLink ? `<div style="margin-top:8px;"><a href="${esc(safeLink)}" target="_blank" rel="noopener noreferrer" class="btn btn-sky btn-xs">ভিডিও / গাইড দেখুন &#8599;</a></div>` : ""}
            </div>`;
          })
          .join("")}
      </div>`
    : `<div class="empty-state">এই মুহূর্তে কোনো গাইড যুক্ত নেই।</div>`;
  openModal("infoModal");
}

function executeInAppTabAction(actionTab, catId = "") {
  const tab = String(actionTab || "").trim();
  if (!tab || tab === "none") return;

  if (tab === "matches") {
    state.activeCategory = null;
    state.matchTab = "ongoing";
    navigateTo("matches");
    return;
  }
  if (tab === "category") {
    const validCat = (state.categories || []).find((c) => c.id === catId);
    state.activeCategory = validCat ? validCat.id : (catId || null);
    state.matchTab = "ongoing";
    navigateTo("matches");
    return;
  }
  if (tab === "deposit" || tab === "withdraw") {
    state.walletTab = tab;
    navigateTo("wallet");
    document.querySelector(`[data-wallet-tab="${tab}"]`)?.click();
    return;
  }
  if (tab === "refer") {
    state.referReturnView = state.activeView && state.activeView !== "refer" ? state.activeView : "home";
    state.referTab = "info";
    navigateTo("refer");
    return;
  }
  if (tab === "rules") {
    state.rulesReturnView = state.activeView && state.activeView !== "rules" ? state.activeView : "home";
    navigateTo("rules");
    return;
  }
  if (tab === "quests") {
    renderHomeQuests();
    openModal("questsModal");
    return;
  }
  if (tab === "full_guide") {
    openFullGuideModal();
    return;
  }
  if (tab === "promo_code") {
    navigateTo("profile");
    setTimeout(() => {
      const inp = document.getElementById("promoCodeInput");
      if (inp) {
        inp.scrollIntoView({ behavior: "smooth", block: "center" });
        inp.focus();
      }
    }, 140);
    return;
  }
  if (tab === "support") {
    openDirectSupportModal();
    return;
  }
  if (tab === "daily_spin") {
    document.getElementById("openLuckySpinBtn")?.click();
    return;
  }
  navigateTo(tab);
}

function renderHeroSlider() {
  const banners = (state.appConfig.banners || []).filter((b) => b.imageUrl);
  const track = document.getElementById("heroSliderTrack");
  const dots = document.getElementById("heroDots");
  if (!track || !dots) return;

  if (!banners.length) {
    lastHeroBannerKey = "";
    stopHeroAutoTimer();
    track.innerHTML = "";
    dots.innerHTML = "";
    return;
  }

  if (state.heroIndex >= banners.length) state.heroIndex = 0;

  const key = JSON.stringify(banners);
  if (key !== lastHeroBannerKey) {
    lastHeroBannerKey = key;
    track.innerHTML = banners
      .map((b) => {
        const linkUrl = normalizeBannerUrl(b.linkUrl);
        const linkTab = b.linkTab && b.linkTab !== "none" ? b.linkTab : "";
        const linkCatId = linkTab === "category" ? (b.linkCatId || "") : "";
        const innerHtml = `
          <img src="${esc(b.imageUrl)}" alt="${esc(b.title || "BooyahDesk")}" draggable="false" referrerpolicy="no-referrer" />
          <div class="hero-slide-scrim">
            <h2>${esc(b.title || "BooyahDesk Esports")}</h2>
            <p>${esc(b.subtitle || "")}</p>
            ${linkUrl ? `<span class="hero-link-badge">ভিজিট লিংক &#8599;</span>` : ""}
          </div>`;
        if (linkUrl) {
          return `<a class="hero-slide" href="${esc(linkUrl)}" target="_blank" rel="noopener noreferrer" draggable="false">${innerHtml}</a>`;
        }
        return `<div class="hero-slide" ${linkTab ? `data-slide-tab="${esc(linkTab)}"` : ""} ${linkCatId ? `data-slide-cat="${esc(linkCatId)}"` : ""}>${innerHtml}</div>`;
      })
      .join("");

    dots.innerHTML = banners
      .map(
        (_, idx) => `<button type="button" class="slider-dot ${idx === state.heroIndex ? "active" : ""}" data-hero-dot="${idx}" aria-label="Slide ${idx + 1}"></button>`
      )
      .join("");
  }

  updateHeroSliderPosition();
  startHeroAutoTimer();
}

let lastPopupRenderKey = "";
let annDidSwipe = false;

function getActivePopups() {
  return (state.appConfig.popups || [])
    .filter((p) => p.active !== false)
    .sort((a, b) => (a.order || 0) - (b.order || 0));
}

function updatePopupSliderPosition() {
  const activePopups = getActivePopups();
  const track = document.getElementById("annSliderTrack");
  const dots = document.getElementById("annDots");
  if (!track || !activePopups.length) return;

  if (state.popupIndex >= activePopups.length) state.popupIndex = 0;
  if (state.popupIndex < 0) state.popupIndex = activePopups.length - 1;

  track.style.transform = `translateX(-${state.popupIndex * 100}%)`;
  if (dots) {
    dots.querySelectorAll(".ann-dot").forEach((d, i) => d.classList.toggle("active", i === state.popupIndex));
  }

  const prevBtn = document.getElementById("annPrevBtn");
  const nextBtn = document.getElementById("annNextBtn");
  if (prevBtn) prevBtn.disabled = activePopups.length <= 1;
  if (nextBtn) nextBtn.disabled = activePopups.length <= 1;

  const slide = activePopups[state.popupIndex];
  const linkUrl = normalizeBannerUrl(slide?.linkUrl);
  const ctaTab = slide?.ctaTab || "matches";
  const ctaCatId = ctaTab === "category" ? (slide?.ctaCatId || "") : "";
  const ctaLabel = slide?.ctaText || (linkUrl ? "লিংকে প্রবেশ করুন" : "ম্যাচ দেখুন");
  const actionLink = document.getElementById("annActionLink");
  const actionBtn = document.getElementById("annActionBtn");
  const ctaRow = document.getElementById("annCtaRow");

  if (actionLink && actionBtn && ctaRow) {
    if (linkUrl) {
      actionLink.href = linkUrl;
      actionLink.textContent = `${ctaLabel} \u2197`;
      actionLink.classList.remove("hidden");
      actionBtn.classList.add("hidden");
      ctaRow.classList.remove("single-cta");
    } else if (ctaTab && ctaTab !== "none") {
      actionBtn.textContent = ctaLabel;
      actionBtn.dataset.ctaTab = ctaTab;
      actionBtn.dataset.ctaCat = ctaCatId;
      actionBtn.classList.remove("hidden");
      actionLink.classList.add("hidden");
      ctaRow.classList.remove("single-cta");
    } else {
      actionLink.classList.add("hidden");
      actionBtn.classList.add("hidden");
      ctaRow.classList.add("single-cta");
    }
  }
}

function maybeShowAnnouncementPopup(force = false) {
  const activePopups = getActivePopups();
  if (!activePopups.length) return;
  if (!force && state.popupDismissedThisSession) return;

  if (state.popupIndex >= activePopups.length) state.popupIndex = 0;

  const track = document.getElementById("annSliderTrack");
  const dots = document.getElementById("annDots");
  if (track && dots) {
    const key = JSON.stringify(activePopups);
    if (key !== lastPopupRenderKey) {
      lastPopupRenderKey = key;
      track.innerHTML = activePopups
        .map((slide, idx) => {
          const linkUrl = normalizeBannerUrl(slide.linkUrl);
          const mediaInner = `
            <img src="${esc(slide.imageUrl || "./popup-rules.jpg")}" alt="${esc(slide.title || "BooyahDesk Announcement")}" draggable="false" referrerpolicy="no-referrer" />
            ${linkUrl ? `<span class="hero-link-badge ann-media-link-badge">লিংকে প্রবেশ করুন &#8599;</span>` : ""}`;
          const mediaBlock = linkUrl
            ? `<a class="announcement-media-wrap" href="${esc(linkUrl)}" target="_blank" rel="noopener noreferrer" draggable="false">${mediaInner}</a>`
            : `<div class="announcement-media-wrap">${mediaInner}</div>`;
          return `
          <div class="ann-slide">
            ${mediaBlock}
            <div class="announcement-body">
              <div class="ann-meta-row">
                <span class="ann-badge">${esc(slide.badge || "ঘোষণা")}</span>
                <span class="ann-counter tabular">${idx + 1}/${activePopups.length}</span>
              </div>
              <h3 class="ann-title">${esc(slide.title || "ঘোষণা")}</h3>
              <p class="ann-text">${esc(slide.message || "")}</p>
            </div>
          </div>`;
        })
        .join("");

      dots.innerHTML = activePopups
        .map(
          (_, i) => `<button type="button" class="ann-dot ${i === state.popupIndex ? "active" : ""}" data-ann-dot="${i}" aria-label="Popup Slide ${i + 1}"></button>`
        )
        .join("");
    }
  }

  updatePopupSliderPosition();
  openModal("announcementModal");
}

// ============================================================================
// Home Categories & Social Links
// ============================================================================
function renderHomeCategories() {
  const grid = document.getElementById("homeCategoryGrid");
  if (!grid) return;
  const activeCats = state.categories.filter((c) => c.active !== false);

  if (!activeCats.length) {
    grid.innerHTML = `<div class="empty-state">এখনো কোনো ক্যাটাগরি যোগ করা হয়নি।</div>`;
    return;
  }

  grid.innerHTML = activeCats
    .map((cat) => {
      const count = state.matches.filter((m) => {
        const st = getEffectiveMatchStatus(m);
        return m.categoryId === cat.id && (st === "upcoming" || st === "live");
      }).length;
      return `
      <button type="button" class="category-card" data-open-category="${esc(cat.id)}">
        <div class="category-thumb-wrap">
          <img src="${esc(cat.imageUrl || "./cat-br.jpg")}" alt="${esc(cat.name)}" referrerpolicy="no-referrer" />
        </div>
        <h3 class="category-name">${esc(cat.name)}</h3>
        <p class="category-count tabular">${count} টি ম্যাচ উপলব্ধ</p>
      </button>`;
    })
    .join("");
}

function renderSocialLinks() {
  const container = document.getElementById("socialLinksGrid");
  if (!container) return;
  const links = state.appConfig.socialLinks || DEFAULT_APP_CONFIG.socialLinks;
  const items = [
    { label: "Facebook পেজ", url: sanitizeSafeUrl(links.facebook || "") },
    { label: "Telegram চ্যানেল", url: sanitizeSafeUrl(links.telegram || "") },
    { label: "YouTube চ্যানেল", url: sanitizeSafeUrl(links.youtube || "") },
    { label: "WhatsApp সাপোর্ট", url: sanitizeSafeUrl(links.whatsapp || "") },
    { label: "Instagram", url: sanitizeSafeUrl(links.instagram || "") },
    { label: "TikTok", url: sanitizeSafeUrl(links.tiktok || "") },
    { label: "Twitter (X)", url: sanitizeSafeUrl(links.twitter || "") },
    { label: "Discord সার্ভার", url: sanitizeSafeUrl(links.discord || "") }
  ].filter((i) => Boolean(i.url));

  container.innerHTML = items
    .map(
      (i) =>
        `<a class="social-link-btn" href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">${esc(i.label)}</a>`
    )
    .join("");
}

function buildDefaultCommunityChatSvg() {
  return `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>
      <circle cx="9.5" cy="12" r="1" fill="currentColor" stroke="none"/>
      <circle cx="12.5" cy="12" r="1" fill="currentColor" stroke="none"/>
      <circle cx="15.5" cy="12" r="1" fill="currentColor" stroke="none"/>
    </svg>`;
}

function renderHomeChatFab() {
  const fab = document.getElementById("homeChatFab");
  if (!fab) return;
  const customLogo = sanitizeSafeUrl(state.appConfig?.communityChatLogo || "", true);
  if (customLogo) {
    fab.innerHTML = `<img src="${esc(customLogo)}" alt="Community Chat" referrerpolicy="no-referrer" />`;
  } else {
    fab.innerHTML = buildDefaultCommunityChatSvg();
  }
}

function renderHomeFaqs() {
  const listEl = document.getElementById("homeFaqList");
  if (!listEl) return;
  const faqs = Array.isArray(state.appConfig.faqs)
    ? state.appConfig.faqs
    : DEFAULT_APP_CONFIG.faqs;

  if (!faqs.length) {
    listEl.innerHTML = `<div class="empty-state">এই মুহূর্তে কোনো প্রশ্ন ও উত্তর যুক্ত নেই।</div>`;
    return;
  }

  listEl.innerHTML = faqs
    .map(
      (f) => `
    <details class="seo-faq-item">
      <summary>${esc(f.question || "")}</summary>
      <p>${esc(f.answer || "").replace(/\n/g, "<br>")}</p>
    </details>`
    )
    .join("");
}

// ============================================================================
// Live Social Proof Ticker (24h Recency + One-Time Per-User Playback Queue)
// ============================================================================
const LIVE_TICKER_RECENCY_MS = 24 * 60 * 60 * 1000;
const LIVE_TICKER_PRUNE_MS = 48 * 60 * 60 * 1000;
const LIVE_TICKER_MAX_SEEN = 150;

const liveTickerCtrl = {
  uid: "__init__",
  seenMap: new Map(),
  queue: [],
  activeItemId: "",
  passTimerId: null,
  animEndHandler: null,
  boundTrack: null,
  isHoverPaused: false,
  startedAtMs: 0,
  durationMs: 11000,
  remainingMs: 11000
};

function getLiveTickerStorageKey(uid) {
  return `bd_seen_live_feed_${uid || "guest"}`;
}

function pruneAndSaveSeenLiveMap(uid, map) {
  const now = Date.now();
  const kept = [];
  for (const [id, seenAt] of map.entries()) {
    const ts = Number(seenAt || 0);
    if (id && ts > 0 && now - ts <= LIVE_TICKER_PRUNE_MS) {
      kept.push([id, ts]);
    }
  }
  kept.sort((a, b) => b[1] - a[1]);
  const sliced = kept.slice(0, LIVE_TICKER_MAX_SEEN);
  const pruned = new Map(sliced);
  try {
    localStorage.setItem(getLiveTickerStorageKey(uid), JSON.stringify(sliced));
  } catch {
    // Ignore storage quota errors
  }
  return pruned;
}

function loadSeenLiveTickerMap(uid) {
  const map = new Map();
  try {
    const raw = localStorage.getItem(getLiveTickerStorageKey(uid));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        parsed.forEach((entry) => {
          if (Array.isArray(entry) && entry[0]) {
            map.set(String(entry[0]), Number(entry[1] || 0));
          } else if (typeof entry === "string") {
            map.set(entry, Date.now());
          }
        });
      }
    }
  } catch {
    // Ignore corrupt localStorage entries
  }
  return pruneAndSaveSeenLiveMap(uid, map);
}

function clearActiveLiveTickerTimerAndTrack() {
  if (liveTickerCtrl.passTimerId) {
    clearTimeout(liveTickerCtrl.passTimerId);
    liveTickerCtrl.passTimerId = null;
  }
  if (liveTickerCtrl.boundTrack && liveTickerCtrl.animEndHandler) {
    liveTickerCtrl.boundTrack.removeEventListener("animationend", liveTickerCtrl.animEndHandler);
  }
  liveTickerCtrl.animEndHandler = null;
  liveTickerCtrl.activeItemId = "";
  liveTickerCtrl.isHoverPaused = false;
}

function syncLiveTickerAuthScope(nextUid) {
  const scopedUid = String(nextUid || "").trim() || "guest";
  if (liveTickerCtrl.uid === scopedUid) return;
  clearActiveLiveTickerTimerAndTrack();
  liveTickerCtrl.uid = scopedUid;
  liveTickerCtrl.queue = [];
  liveTickerCtrl.seenMap = loadSeenLiveTickerMap(scopedUid);
  const wrap = document.getElementById("liveSocialTicker");
  const track = document.getElementById("liveSocialTickerTrack");
  if (wrap) wrap.classList.add("hidden");
  if (track) {
    track.classList.remove("single-pass");
    track.style.animationDuration = "";
    track.innerHTML = "";
  }
}

function bindLiveTickerHoverPauseOnce(track) {
  if (!track || track.dataset.tickerHoverBound === "1") return;
  track.dataset.tickerHoverBound = "1";

  const onPause = () => {
    if (!liveTickerCtrl.activeItemId || liveTickerCtrl.isHoverPaused) return;
    liveTickerCtrl.isHoverPaused = true;
    const elapsed = Math.max(0, Date.now() - liveTickerCtrl.startedAtMs);
    liveTickerCtrl.remainingMs = Math.max(400, liveTickerCtrl.remainingMs - elapsed);
    if (liveTickerCtrl.passTimerId) {
      clearTimeout(liveTickerCtrl.passTimerId);
      liveTickerCtrl.passTimerId = null;
    }
  };

  const onResume = () => {
    if (!liveTickerCtrl.activeItemId || !liveTickerCtrl.isHoverPaused) return;
    liveTickerCtrl.isHoverPaused = false;
    liveTickerCtrl.startedAtMs = Date.now();
    if (liveTickerCtrl.passTimerId) clearTimeout(liveTickerCtrl.passTimerId);
    liveTickerCtrl.passTimerId = setTimeout(() => {
      finishActiveLiveTickerItem();
    }, liveTickerCtrl.remainingMs + 700);
  };

  track.addEventListener("mouseenter", onPause);
  track.addEventListener("mouseleave", onResume);
  track.addEventListener("pointerdown", onPause, { passive: true });
  track.addEventListener("pointerup", onResume, { passive: true });
  track.addEventListener("pointercancel", onResume, { passive: true });
}

function finishActiveLiveTickerItem() {
  clearActiveLiveTickerTimerAndTrack();
  playNextLiveTickerItem();
}

function playNextLiveTickerItem() {
  const wrap = document.getElementById("liveSocialTicker");
  const track = document.getElementById("liveSocialTickerTrack");
  if (!wrap || !track) return;

  if (!liveTickerCtrl.queue.length) {
    wrap.classList.add("hidden");
    track.classList.remove("single-pass");
    track.style.animationDuration = "";
    track.innerHTML = "";
    return;
  }

  const item = liveTickerCtrl.queue.shift();
  if (!item || !item.id) {
    playNextLiveTickerItem();
    return;
  }

  liveTickerCtrl.seenMap.set(item.id, Date.now());
  liveTickerCtrl.seenMap = pruneAndSaveSeenLiveMap(liveTickerCtrl.uid, liveTickerCtrl.seenMap);
  liveTickerCtrl.activeItemId = item.id;
  liveTickerCtrl.boundTrack = track;
  liveTickerCtrl.isHoverPaused = false;

  bindLiveTickerHoverPauseOnce(track);

  const amt = Number(item.amount || 0);
  const icon = item.type === "withdraw" ? "💸" : item.type === "challenge" ? "⚔️" : "🏆";
  const singleItemHtml = `<span class="live-ticker-item">${icon} ${esc(item.text || "")} ${amt > 0 ? `<strong>৳${amt}</strong>` : ""}</span>`;

  const charLen = String(item.text || "").length + (amt > 0 ? 8 : 0);
  const durationSec = Math.max(9, Math.min(18, Math.round((8.5 + charLen * 0.095) * 10) / 10));
  const durationMs = Math.round(durationSec * 1000);
  liveTickerCtrl.durationMs = durationMs;
  liveTickerCtrl.remainingMs = durationMs;
  liveTickerCtrl.startedAtMs = Date.now();

  wrap.classList.remove("hidden");
  track.classList.remove("single-pass");
  track.innerHTML = singleItemHtml;
  track.style.animationDuration = `${durationSec}s`;
  void track.offsetWidth;
  track.classList.add("single-pass");

  const onAnimEnd = (ev) => {
    if (ev && ev.animationName && ev.animationName !== "liveSingleNotice") return;
    finishActiveLiveTickerItem();
  };
  liveTickerCtrl.animEndHandler = onAnimEnd;
  track.addEventListener("animationend", onAnimEnd, { once: true });

  liveTickerCtrl.passTimerId = setTimeout(() => {
    finishActiveLiveTickerItem();
  }, durationMs + 700);
}

function renderLiveSocialTicker() {
  const scopedUid = String(state.user?.uid || "").trim() || "guest";
  syncLiveTickerAuthScope(scopedUid);

  const wrap = document.getElementById("liveSocialTicker");
  const track = document.getElementById("liveSocialTickerTrack");
  if (!wrap || !track) return;

  const now = Date.now();
  const queuedIds = new Set(liveTickerCtrl.queue.map((q) => q.id));

  const freshRecentItems = (state.liveFeed || [])
    .filter((item) => {
      if (!item || !item.id) return false;
      const itemMs = getDocTimeMs(item);
      if (!itemMs) return false;
      const ageMs = now - itemMs;
      if (ageMs < -5 * 60 * 1000 || ageMs > LIVE_TICKER_RECENCY_MS) return false;
      if (liveTickerCtrl.seenMap.has(item.id)) return false;
      if (liveTickerCtrl.activeItemId === item.id || queuedIds.has(item.id)) return false;
      return true;
    })
    .sort((a, b) => getDocTimeMs(a) - getDocTimeMs(b));

  if (freshRecentItems.length) {
    liveTickerCtrl.queue.push(...freshRecentItems);
  }

  // Active-pass guard: never interrupt or restart an in-flight scrolling item on periodic renderAll()
  if (liveTickerCtrl.activeItemId) return;

  playNextLiveTickerItem();
}

function getDocTimeMs(docObj) {
  if (!docObj) return 0;
  if (typeof docObj.createdAtMs === "number" && docObj.createdAtMs > 0) return docObj.createdAtMs;
  if (docObj.createdAt && typeof docObj.createdAt.toMillis === "function") return docObj.createdAt.toMillis();
  return 0;
}

function computeQuestProgress(quest) {
  const period = getBdPeriodInfo();
  const isWeekly = quest.cycle === "weekly";
  const periodKey = isWeekly ? period.weekKey : period.dateKey;
  const matchPeriod = (ms) => {
    if (!ms) return false;
    const p = getBdPeriodInfo(ms);
    return isWeekly ? p.weekKey === period.weekKey : p.dateKey === period.dateKey;
  };

  let current = 0;
  const regs = Object.values(state.myRegistrations || {});

  if (quest.type === "matches_played") {
    current = regs.filter((r) => {
      if (r.status === "refunded") return false;
      const mObj = state.matches.find((m) => m.id === r.matchId);
      const ms = getDocTimeMs(r) || Number(mObj?.startTime || 0);
      return matchPeriod(ms);
    }).length;
  } else if (quest.type === "squad_wins") {
    current = regs.filter((r) => {
      if (r.status !== "completed" || Number(r.rank || 0) !== 1) return false;
      const mObj = state.matches.find((m) => m.id === r.matchId);
      const mode = r.gameMode || mObj?.gameMode || "";
      if (mode !== "Squad") return false;
      const ms = Number(r.completedAtMs || 0) || getDocTimeMs(r) || Number(mObj?.startTime || 0);
      return matchPeriod(ms);
    }).length;
  } else if (quest.type === "kills") {
    current = regs.reduce((sum, r) => {
      if (r.status !== "completed") return sum;
      const mObj = state.matches.find((m) => m.id === r.matchId);
      const ms = Number(r.completedAtMs || 0) || getDocTimeMs(r) || Number(mObj?.startTime || 0);
      return matchPeriod(ms) ? sum + Number(r.kills || 0) : sum;
    }, 0);
  } else if (quest.type === "referrals") {
    current = (state.referralEvents || []).filter((ev) => matchPeriod(Number(ev.createdAtMs || 0))).length;
  } else if (quest.type === "deposit_amount") {
    current = (state.deposits || []).reduce((sum, d) => {
      if (d.status !== "approved") return sum;
      const ms =
        Number(d.processedAtMs || 0) ||
        (d.processedAt && typeof d.processedAt.toMillis === "function" ? d.processedAt.toMillis() : 0) ||
        getDocTimeMs(d);
      return matchPeriod(ms) ? sum + Number(d.amount || 0) : sum;
    }, 0);
  }

  const target = Math.max(1, Number(quest.target || 1));
  const claimed = Boolean(state.questClaims?.[`${quest.id}_${periodKey}`]);
  const pct = Math.min(100, Math.round((current / target) * 100));
  return {
    current,
    target,
    pct,
    periodKey,
    claimed,
    ready: current >= target && !claimed
  };
}

function renderHomeQuests() {
  const quests = Array.isArray(state.appConfig.quests)
    ? state.appConfig.quests
    : DEFAULT_APP_CONFIG.quests;

  const readyDot = document.getElementById("questsReadyDot");
  if (readyDot) {
    const readyCount = state.user
      ? quests.reduce((acc, q) => acc + (computeQuestProgress(q).ready ? 1 : 0), 0)
      : 0;
    readyDot.textContent = String(readyCount);
    readyDot.classList.toggle("hidden", readyCount <= 0);
  }

  const grid = document.getElementById("homeQuestsGrid");
  if (!grid) return;

  const filtered = quests.filter((q) => state.questFilter === "all" || q.cycle === state.questFilter);
  if (!filtered.length) {
    grid.innerHTML = `<div class="empty-state">এই ফিল্টারে কোনো মিশন নেই।</div>`;
    return;
  }

  grid.innerHTML = filtered
    .map((q) => {
      const prog = state.user ? computeQuestProgress(q) : { current: 0, target: Math.max(1, Number(q.target || 1)), pct: 0, claimed: false, ready: false };
      const cycleLabel = q.cycle === "weekly" ? "সাপ্তাহিক" : "ডেইলি";
      const isDepositQuest = q.type === "deposit_amount";
      const curLabel = isDepositQuest ? `৳${Math.min(prog.current, prog.target)}` : `${Math.min(prog.current, prog.target)}`;
      const tgtLabel = isDepositQuest ? `৳${prog.target}` : `${prog.target}`;
      let actionHtml = "";
      if (!state.user) {
        actionHtml = `<button type="button" class="btn btn-outline btn-xs" data-open-auth="login">লগইন করে খেলুন</button>`;
      } else if (prog.claimed) {
        actionHtml = `<span class="status-label status-approved">ক্লেইম সম্পন্ন ✓</span>`;
      } else if (prog.ready) {
        actionHtml = `<button type="button" class="btn btn-emerald btn-xs" data-claim-quest="${esc(q.id)}">বোনাস নিন (+৳${Number(q.reward || 0)})</button>`;
      } else {
        actionHtml = `<span class="row-sub tabular">${curLabel}/${tgtLabel} সম্পন্ন</span>`;
      }

      return `
      <article class="quest-card ${prog.ready ? "ready" : ""}">
        <div class="quest-card-top">
          <div>
            <span class="quest-cycle-tag ${q.cycle === "weekly" ? "weekly" : ""}">${cycleLabel}</span>
            <h3 class="row-title">${esc(q.title)}</h3>
            <p class="row-sub">${esc(q.desc || "")}</p>
          </div>
          <span class="quest-reward-chip tabular">+৳${Number(q.reward || 0)}</span>
        </div>
        <div class="quest-progress-row">
          <div class="quest-progress-bar">
            <div class="quest-progress-fill" style="width:${prog.pct}%"></div>
          </div>
          ${actionHtml}
        </div>
      </article>`;
    })
    .join("");
}

async function claimQuestReward(questId) {
  if (!state.user || !state.profile) return openAuthModal("login");
  if (requireVerifiedPhone(() => claimQuestReward(questId))) return;
  if (state.profile.banned) return showToast("আপনার অ্যাকাউন্ট ব্যান অবস্থায় রয়েছে।", "error");

  const quests = Array.isArray(state.appConfig.quests)
    ? state.appConfig.quests
    : DEFAULT_APP_CONFIG.quests;
  const quest = quests.find((q) => q.id === questId);
  if (!quest) return;

  const prog = computeQuestProgress(quest);
  if (prog.claimed) return showToast("এই মিশনের বোনাস ইতিমধ্যে নেওয়া হয়েছে!", "warning");
  if (!prog.ready) return showToast("মিশন এখনো সম্পূর্ণ হয়নি!", "warning");

  const reward = Math.min(1000, Math.max(1, Number(quest.reward || 0)));
  const safeQid = String(quest.id).replace(/[^a-zA-Z0-9_\-]/g, "_").slice(0, 50);
  const safePeriod = String(prog.periodKey).replace(/[^a-zA-Z0-9_\-]/g, "_").slice(0, 30);
  const claimId = `${state.user.uid}_${safeQid}_${safePeriod}`;

  try {
    await runTransaction(db, async (tx) => {
      const uRef = doc(db, "users", state.user.uid);
      const claimRef = doc(db, "quest_claims", claimId);
      const [uSnap, cSnap] = await Promise.all([tx.get(uRef), tx.get(claimRef)]);

      if (!uSnap.exists()) throw new Error("ইউজার প্রোফাইল পাওয়া যায়নি।");
      if (cSnap.exists()) throw new Error("আপনি এই পিরিয়ডের বোনাস ইতিমধ্যে ক্লেইম করেছেন!");

      const uData = uSnap.data();
      tx.set(claimRef, {
        id: claimId,
        uid: state.user.uid,
        questId: safeQid,
        periodKey: safePeriod,
        reward,
        createdAtMs: Date.now(),
        createdAt: serverTimestamp()
      });
      tx.update(uRef, {
        depositBalance: Number(uData.depositBalance || 0) + reward,
        lastQuestClaimId: claimId,
        updatedAt: serverTimestamp()
      });

      const txId = `tx_quest_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      tx.set(doc(db, "transactions", txId), {
        id: txId,
        uid: state.user.uid,
        type: "quest_bonus",
        amount: reward,
        title: `মিশন বোনাস: ${quest.title}`,
        description: `${quest.cycle === "weekly" ? "সাপ্তাহিক" : "ডেইলি"} মিশন (${prog.periodKey})`,
        balanceType: "deposit",
        createdAtMs: Date.now(),
        createdAt: serverTimestamp()
      });
    });
    showToast(`অভিনন্দন! মিশন বোনাস ৳${reward} গেম ব্যালেন্সে যোগ হয়েছে!`, "success");
  } catch (err) {
    showToast(err.message || "মিশন বোনাস ক্লেইম ব্যর্থ হয়েছে।", "error");
  }
}

// ============================================================================
// Matches View, Countdown Timer & Join / Slot / Room Modals
// ============================================================================
function getEffectiveMatchStatus(m) {
  if (!m) return "upcoming";
  if (m.status === "upcoming" && Number(m.startTime || 0) > 0 && Date.now() >= Number(m.startTime)) {
    return "live";
  }
  return m.status || "upcoming";
}

const autoLiveSyncedIds = new Set();
const autoTransitionedUiIds = new Set();

async function autoSyncExpiredMatchesToLive() {
  if (!hasAdminPermission("matches")) return;
  const now = Date.now();
  const expiredUpcoming = state.matches.filter(
    (m) =>
      m.status === "upcoming" &&
      Number(m.startTime || 0) > 0 &&
      now >= Number(m.startTime) &&
      !autoLiveSyncedIds.has(m.id)
  );
  for (const m of expiredUpcoming) {
    autoLiveSyncedIds.add(m.id);
    try {
      await updateDoc(doc(db, "matches", m.id), {
        status: "live",
        updatedAt: serverTimestamp()
      });
    } catch (err) {
      autoLiveSyncedIds.delete(m.id);
      console.warn("Auto-live sync skipped:", err);
    }
  }
}

function renderMatchesView() {
  const container = document.getElementById("matchesListContainer");
  if (!container) return;

  document.querySelectorAll("[data-match-tab]").forEach((b) => {
    b.classList.toggle("active", b.dataset.matchTab === state.matchTab);
  });
  document.getElementById("matchStatusFilterRow")?.classList.toggle("hidden", state.matchTab !== "ongoing");
  document.querySelectorAll("[data-status-filter]").forEach((b) => {
    b.classList.toggle("active", b.dataset.statusFilter === state.matchStatusFilter);
  });

  const backBtn = document.getElementById("matchesBackBtn");
  const titleEl = document.getElementById("matchesPageTitle");
  const subEl = document.getElementById("matchesPageSubtitle");

  if (state.activeCategory) {
    const cat = state.categories.find((c) => c.id === state.activeCategory);
    titleEl.textContent = cat ? cat.name : "ম্যাচসমূহ";
    subEl.textContent = cat?.subtitle || "ফ্রি ফায়ার | কাস্টম রুম";
  } else {
    titleEl.textContent = "সকল ম্যাচ";
    subEl.textContent = "ফ্রি ফায়ার | কাস্টম রুম | রিয়েল-টাইম স্লট";
  }
  backBtn?.classList.remove("hidden");

  let list = state.matches.filter(
    (m) => getEffectiveMatchStatus(m) !== "cancelled" && !isMatchExpiredCompleted(m)
  );
  if (state.activeCategory) {
    list = list.filter((m) => m.categoryId === state.activeCategory);
  }

  if (state.matchTab === "my") {
    if (!state.user) {
      container.innerHTML = `
        <div class="empty-state">
          <p>আপনার জয়েন করা ম্যাচ দেখতে লগইন করুন।</p>
          <button type="button" class="btn btn-primary" data-open-auth="login">লগইন করুন</button>
        </div>`;
      return;
    }
    list = list.filter((m) => Boolean(state.myRegistrations[m.id]));
  } else if (state.matchTab === "bookmarked") {
    list = list.filter((m) => state.bookmarkedMatchIds.has(m.id));
  } else if (state.matchTab === "results") {
    list = list.filter((m) => getEffectiveMatchStatus(m) === "completed");
  } else {
    if (state.matchStatusFilter !== "all") {
      list = list.filter((m) => getEffectiveMatchStatus(m) === state.matchStatusFilter);
    } else {
      list = list.filter((m) => {
        const st = getEffectiveMatchStatus(m);
        return st === "upcoming" || st === "live";
      });
    }
  }

  if (!list.length) {
    container.innerHTML =
      state.matchTab === "bookmarked"
        ? `<div class="empty-state">আপনি এখনো কোনো ম্যাচে "আমাকে মনে করিয়ে দাও" বুকমার্ক সেট করেননি।</div>`
        : `<div class="empty-state">এই ফিল্টারে কোনো ম্যাচ পাওয়া যায়নি।</div>`;
    return;
  }

  const isResultsTab = state.matchTab === "results";
  list = [...list].sort((a, b) => {
    const ta = Number(a?.startTime || 0) > 0 ? Number(a.startTime) : Number.MAX_SAFE_INTEGER;
    const tb = Number(b?.startTime || 0) > 0 ? Number(b.startTime) : Number.MAX_SAFE_INTEGER;
    return isResultsTab ? tb - ta : ta - tb;
  });

  // Group by date
  const groups = {};
  list.forEach((m) => {
    const dt = formatDateTimeBD(m.startTime);
    if (!groups[dt.dateKey]) {
      groups[dt.dateKey] = { dateKey: dt.dateKey, label: getDateGroupLabel(dt.dateKey, dt.date), items: [] };
    }
    groups[dt.dateKey].items.push(m);
  });

  const sortedGroups = Object.values(groups).sort((a, b) =>
    isResultsTab ? b.dateKey.localeCompare(a.dateKey) : a.dateKey.localeCompare(b.dateKey)
  );

  container.innerHTML = sortedGroups
    .map(
      (grp) => `
      <h3 class="date-group-heading">${esc(grp.label)}</h3>
      <div class="matches-grid">
        ${grp.items.map((m) => renderMatchCardHTML(m)).join("")}
      </div>`
    )
    .join("");
}

function renderMatchCardHTML(m) {
  const dt = formatDateTimeBD(m.startTime);
  const filled = Number(m.filledSlots || 0);
  const max = Number(m.maxSlots || 48);
  const pct = max > 0 ? Math.min(100, Math.round((filled / max) * 100)) : 0;
  const reg = state.myRegistrations[m.id];
  const cd = formatCountdown(m.startTime);
  const effStatus = getEffectiveMatchStatus(m);

  const entryFeeVal = Math.max(0, Number(m.entryFee || 0));
  const isFreeMatch = entryFeeVal <= 0;
  const canJoinMatch = filled < max || hasOpenPartialSoloSlot(m, state.user?.uid || "");
  let mainBtn = "";
  if (!state.user) {
    mainBtn = `<button type="button" class="btn btn-sky btn-full" data-open-auth="login">লগইন প্রয়োজন</button>`;
  } else if (reg) {
    mainBtn = `<button type="button" class="btn btn-emerald btn-full" data-open-room="${esc(m.id)}">জয়েন করেছেন (স্লট #${reg.slotNumber}) · Room ID দেখুন</button>`;
  } else if (effStatus === "completed") {
    mainBtn = `<button type="button" class="btn btn-secondary btn-full" data-open-result="${esc(m.id)}">ম্যাচ ফলাফল দেখুন</button>`;
  } else if (effStatus === "live") {
    mainBtn = `<button type="button" class="btn btn-dark btn-full" disabled>ম্যাচ চলছে (LIVE)</button>`;
  } else if (!canJoinMatch) {
    mainBtn = `<button type="button" class="btn btn-dark btn-full" disabled>স্লট পূর্ণ</button>`;
  } else {
    mainBtn = `<button type="button" class="btn btn-primary btn-full" data-open-join="${esc(m.id)}">${isFreeMatch ? "জয়েন করুন (FREE)" : `জয়েন করুন (৳${entryFeeVal})`}</button>`;
  }

  let cdClass = "match-countdown-bar";
  let cdLabel = "ঘণ্টা মিনিট সেকেন্ড";
  let cdText = cd.text;
  if (effStatus === "live") {
    cdClass += " live";
    cdText = "ম্যাচ চলছে (LIVE)";
    cdLabel = "ইন-গেম রুম অ্যাক্টিভ";
  } else if (effStatus === "completed" || cd.ended) {
    cdClass += " ended";
    cdText = effStatus === "completed" ? "ম্যাচ সমাপ্ত" : "শুরু হওয়ার সময় হয়েছে";
    cdLabel = effStatus === "completed" ? "ফলাফল প্রকাশিত" : "রুম আপডেট চেক করুন";
  }

  const isBookmarked = state.bookmarkedMatchIds.has(m.id);

  return `
  <article class="match-card" data-open-match-details="${esc(m.id)}">
    <div class="match-card-top">
      <img src="${esc(m.thumbnailUrl || "./cat-br.jpg")}" alt="${esc(m.title)}" class="match-thumb" referrerpolicy="no-referrer" />
      <div class="match-head-info">
        <h4 class="match-title">${esc(m.title)}</h4>
        <p class="match-meta-line">${esc(dt.time)} | ${esc(dt.date)} · ${esc(m.map || "Bermuda")} · ${esc(m.perspective || "TPP")}</p>
      </div>
    </div>

    <div class="match-stats-3">
      <div class="match-stat-item">
        <span class="match-stat-label">এন্ট্রি ফি</span>
        <span class="match-stat-val tabular" style="${isFreeMatch ? "color:#10b981;" : ""}">${isFreeMatch ? "FREE" : entryFeeVal}</span>
      </div>
      <div class="match-stat-item">
        <span class="match-stat-label">পুরস্কার</span>
        <span class="match-stat-val tabular">${Number(m.totalPrize || 0)}</span>
      </div>
      <div class="match-stat-item">
        <span class="match-stat-label">পার কিল</span>
        <span class="match-stat-val tabular">${Number(m.perKill || 0)}</span>
      </div>
    </div>

    <div class="match-slot-controls">
      <button type="button" class="slot-info-btn" data-open-slots="${esc(m.id)}">বাকি স্লট (${Math.max(0, max - filled)})</button>
      <button type="button" class="prize-pool-img-btn" data-open-prize="${esc(m.id)}" aria-label="Prize Pool দেখুন">
        <img src="./prize-pool-btn.png" alt="Prize Pool" />
      </button>
      <span class="mode-badge">Type: ${esc(m.gameMode || "Solo")}${isRandomTeamMatch(m) ? ` (Solo/${esc(m.gameMode)})` : ""}</span>
    </div>

    <div class="slot-progress-bar">
      <div class="slot-progress-fill" style="width:${pct}%"></div>
      <span class="slot-progress-text tabular">${filled}/${max}</span>
    </div>

    <div class="match-card-actions">
      ${mainBtn}
      <button type="button" class="btn btn-outline" data-open-rules="${esc(m.id)}">Rules</button>
      ${normalizeBannerUrl(m.youtubeStreamUrl) ? `<a href="${esc(normalizeBannerUrl(m.youtubeStreamUrl))}" target="_blank" rel="noopener noreferrer" class="btn btn-sky btn-xs">Watch Live</a>` : ""}
      ${reg && (effStatus === "live" || effStatus === "completed") ? `<button type="button" class="btn btn-danger-outline btn-xs" data-open-dispute="${esc(m.id)}">Report</button>` : ""}
    </div>

    ${
      effStatus === "upcoming" || isBookmarked
        ? `<div class="match-reminder-row">
            <button type="button" class="reminder-btn ${isBookmarked ? "active" : ""}" data-toggle-reminder="${esc(m.id)}">
              <span>${isBookmarked ? "🔔" : "🔕"}</span>
              <span>${isBookmarked ? (effStatus === "upcoming" ? "রিমাইন্ডার সেট ✓" : "রিমাইন্ডার সরান ✓") : "আমাকে মনে করিয়ে দাও"}</span>
            </button>
            <span class="row-sub">${effStatus === "upcoming" ? "৫–১০ মিনিট আগে অ্যালার্ট" : "ম্যাচ সম্পন্ন"}</span>
          </div>`
        : ""
    }

    <div class="${cdClass}" data-countdown-target="${effStatus === "upcoming" ? m.startTime : 0}">
      <div class="countdown-digits">${esc(cdText)}</div>
      <div class="countdown-caption">${esc(cdLabel)}</div>
    </div>
  </article>`;
}

function formatMatchDetailsCountdownParts(targetMs) {
  const diff = Number(targetMs || 0) - Date.now();
  if (!Number.isFinite(diff) || diff <= 0) {
    return { ended: true, days: "00", hours: "00", mins: "00", secs: "00" };
  }
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return {
    ended: false,
    days: String(days).padStart(2, "0"),
    hours: String(hours).padStart(2, "0"),
    mins: String(mins).padStart(2, "0"),
    secs: String(secs).padStart(2, "0")
  };
}

function openMatchDetails(matchId) {
  if (!matchId) return;
  if (state.user && state.profile && !isUserPhoneVerified(state.profile)) {
    openPhoneVerifyModal(() => openMatchDetails(matchId));
    return;
  }
  const exists = state.matches.some((m) => m.id === matchId);
  if (!exists) {
    showToast("ম্যাচটি পাওয়া যায়নি।", "warning");
    return;
  }
  state.selectedMatchId = matchId;
  state.matchDetailsReturnView =
    state.activeView && state.activeView !== "match-details" ? state.activeView : "matches";
  navigateTo("match-details");
}

function getMatchModePlayerCount(gameMode) {
  const mode = String(gameMode || "Solo").trim().toLowerCase();
  if (mode === "squad" || mode.includes("squad") || mode === "4v4") return 4;
  if (mode === "duo" || mode.includes("duo") || mode === "2v2") return 2;
  return 1;
}

function findPublicUserByUid(uid) {
  const target = String(uid || "").trim();
  if (!target) return null;
  if (state.publicProfileCache?.[target]) return state.publicProfileCache[target];
  return (
    (state.leaderboard || []).find((u) => u.uid === target) ||
    (state.monthlyLeaderboard || []).find((u) => u.uid === target) ||
    (state.referralLeaderboard || []).find((u) => u.uid === target) ||
    null
  );
}

function findPublicUserByIgn(ign) {
  const needle = String(ign || "").trim().toLowerCase();
  if (!needle) return null;
  const pools = [
    ...(state.leaderboard || []),
    ...(state.monthlyLeaderboard || []),
    ...(state.referralLeaderboard || []),
    ...Object.values(state.publicProfileCache || {})
  ];
  return pools.find((u) => String(u?.ign || "").trim().toLowerCase() === needle) || null;
}

function extractSlotPlayerIgns(rawPlayers, rawTeam = "", maxCount = 4) {
  const list = Array.isArray(rawPlayers) ? rawPlayers : [];
  const cleaned = list
    .map((item) => {
      if (typeof item === "string") {
        const txt = item.trim();
        return txt && txt !== "[object Object]" ? txt : "";
      }
      if (item && typeof item === "object") {
        return String(item.ign || item.name || "").trim();
      }
      return "";
    })
    .filter(Boolean);
  if (!cleaned.length && rawTeam && rawTeam !== "[object Object]") {
    cleaned.push(String(rawTeam).trim());
  }
  return cleaned.slice(0, Math.max(1, Number(maxCount || 4)));
}

function calcJoinEntryFee(baseFee, gameMode = "Duo", isRandomSolo = false) {
  const fee = Math.max(0, Number(baseFee || 0));
  if (!isRandomSolo || fee <= 0) return fee;
  const divisor = Math.max(1, getMatchModePlayerCount(gameMode));
  return Math.round((fee / divisor) * 100) / 100;
}

function isRandomTeamMatch(match) {
  const mode = String(match?.gameMode || "").trim().toLowerCase();
  return (mode === "duo" || mode === "squad") && Boolean(match?.randomPlayer);
}

function isSlotOccupied(match, slotNum) {
  const key = String(slotNum);
  const takenSet = new Set((match?.takenSlots || []).map((n) => Number(n)));
  const slotTeams = match?.slotTeams || {};
  const slotProfiles = match?.slotProfiles || {};
  return takenSet.has(slotNum) || Boolean(slotTeams[key]) || Boolean(slotProfiles[key]);
}

function getPartialSoloSlotNumbers(match, excludeUid = "") {
  if (!isRandomTeamMatch(match)) return [];
  const max = Math.max(1, Number(match?.maxSlots || 48));
  const modeCount = getMatchModePlayerCount(match?.gameMode);
  const slotProfiles = match?.slotProfiles || {};
  const out = [];
  for (let s = 1; s <= max; s++) {
    const prof = slotProfiles[String(s)];
    if (!prof || prof.isPartialSolo !== true) continue;
    const members = Array.isArray(prof.members) ? prof.members : [];
    const activeCount = members.length > 0 ? members.length : Array.isArray(prof.players) ? prof.players.length : 0;
    if (activeCount >= 1 && activeCount < modeCount) {
      const alreadyInMembers = excludeUid && members.some((mb) => String(mb?.uid || "") === excludeUid);
      const alreadyLegacyOwner = excludeUid && !members.length && String(prof.uid || "") === excludeUid;
      if (!alreadyInMembers && !alreadyLegacyOwner) out.push(s);
    }
  }
  return out;
}

function hasOpenPartialSoloSlot(match, excludeUid = "") {
  return getPartialSoloSlotNumbers(match, excludeUid).length > 0;
}

function findParticipantLookupUser(uid, adminUsers = null) {
  const target = String(uid || "").trim();
  if (!target) return null;
  if (state.user?.uid === target && state.profile) return state.profile;
  if (Array.isArray(adminUsers) && adminUsers.length) {
    const foundAdmin = adminUsers.find((u) => u.uid === target);
    if (foundAdmin) return foundAdmin;
  }
  return findPublicUserByUid(target);
}

function buildSlotPlayerEntries(match, slotNum, { isMySlot = false, myReg = null, regsForSlot = [], adminUsers = null } = {}) {
  const key = String(slotNum);
  const rawProf = (match?.slotProfiles && typeof match.slotProfiles === "object" ? match.slotProfiles[key] : null) || null;
  const rawTeam = String((match?.slotTeams && match.slotTeams[key]) || "").trim();
  const modeCount = getMatchModePlayerCount(match?.gameMode);
  const missingUids = [];

  const queueIfMissing = (uid) => {
    const cleanUid = String(uid || "").trim();
    if (!cleanUid || Array.isArray(adminUsers)) return;
    if (state.user?.uid === cleanUid && state.profile) return;
    if (!state.publicProfileCache?.[cleanUid]) missingUids.push(cleanUid);
  };

  // Multi-member slot (e.g., Random Duo Solo auto-paired or partial solo waiting)
  if (Array.isArray(rawProf?.members) && rawProf.members.length > 0) {
    const entries = rawProf.members.slice(0, modeCount).map((mb, idx) => {
      const uid = String(mb?.uid || "").trim();
      const lookup = findParticipantLookupUser(uid, adminUsers);
      queueIfMissing(uid);
      const isSelf = Boolean(uid && state.user?.uid === uid && state.profile);
      const src = isSelf ? state.profile : lookup;
      const numId = mb?.numericId || src?.numericId || "";
      const name = String(src?.name || mb?.name || "Player").trim();
      const rawHandle = String(src?.username || mb?.username || (numId ? `player_${numId}` : "")).replace(/^@+/, "").trim();
      const fallbackHandle = name.toLowerCase().replace(/[^a-z0-9_]+/g, "").slice(0, 14) || `slot_${slotNum}`;
      const ign = String(mb?.ign || (isSelf ? myReg?.players?.[0]?.ign || myReg?.teamName : "") || src?.ign || name).trim();
      return {
        uid,
        name,
        username: rawHandle || fallbackHandle,
        numericId: numId,
        photoURL: String(src?.photoURL || mb?.photoURL || "").trim(),
        avatarId: String(src?.avatarId || mb?.avatarId || "initial").trim(),
        ign: ign || name,
        roleLabel: modeCount === 1 ? "Free Fire ID Name" : `Player ${idx + 1}`,
        isWaiting: false,
        isSelf
      };
    });

    const filledInSlot = entries.length;
    const isPartial = Boolean(rawProf?.isPartialSolo && entries.length < modeCount);
    while (isPartial && entries.length < modeCount) {
      entries.push({
        isWaiting: true,
        roleLabel: `Player ${entries.length + 1}`,
        ign: "র‍্যান্ডম পার্টনার অপেক্ষমাণ",
        username: "waiting_partner",
        numericId: ""
      });
    }
    return { entries, missingUids, isPartial, filledInSlot, modeCount };
  }

  // Fallback if multiple registration documents exist for the same slot (admin preview)
  if (Array.isArray(regsForSlot) && regsForSlot.length > 1) {
    const entries = regsForSlot.slice(0, modeCount).map((rItem, idx) => {
      const uid = String(rItem?.uid || "").trim();
      const lookup = findParticipantLookupUser(uid, adminUsers);
      queueIfMissing(uid);
      const isSelf = Boolean(uid && state.user?.uid === uid && state.profile);
      const src = isSelf ? state.profile : lookup;
      const numId = rItem?.userNumericId || src?.numericId || "";
      const name = String(src?.name || rItem?.userName || "Player").trim();
      const rawHandle = String(src?.username || (numId ? `player_${numId}` : "")).replace(/^@+/, "").trim();
      const ign = extractSlotPlayerIgns(rItem?.players, rItem?.teamName || src?.ign || name, 1)[0] || name;
      return {
        uid,
        name,
        username: rawHandle || `slot_${slotNum}`,
        numericId: numId,
        photoURL: String(src?.photoURL || "").trim(),
        avatarId: String(src?.avatarId || "initial").trim(),
        ign,
        roleLabel: `Player ${idx + 1}`,
        isWaiting: false,
        isSelf
      };
    });
    const filledInSlot = entries.length;
    const isPartial = Boolean(rawProf?.isPartialSolo && isRandomTeamMatch(match) && entries.length < modeCount);
    while (isPartial && entries.length < modeCount) {
      entries.push({
        isWaiting: true,
        roleLabel: `Player ${entries.length + 1}`,
        ign: "র‍্যান্ডম পার্টনার অপেক্ষমাণ",
        username: "waiting_partner",
        numericId: ""
      });
    }
    return { entries, missingUids, isPartial, filledInSlot, modeCount };
  }

  // Single-account slot (Solo, normal Duo, normal Squad) -> all IGN rows inherit the registering account's photo, @username, and ID code
  const singleReg = (Array.isArray(regsForSlot) && regsForSlot[0]) || (isMySlot ? myReg : null);
  const ownerUid = String((isMySlot ? state.user?.uid : "") || singleReg?.uid || rawProf?.uid || "").trim();
  const lookup = findParticipantLookupUser(ownerUid, adminUsers);
  queueIfMissing(ownerUid);

  let fallbackPublic = null;
  if (!lookup && (rawProf?.name || rawTeam)) {
    const needle = String(rawProf?.name || rawTeam).toLowerCase();
    const pools = [
      ...(Array.isArray(adminUsers) ? adminUsers : []),
      ...(state.leaderboard || []),
      ...(state.monthlyLeaderboard || []),
      ...(state.referralLeaderboard || []),
      ...Object.values(state.publicProfileCache || {})
    ];
    fallbackPublic =
      pools.find(
        (u) => String(u?.ign || "").toLowerCase() === needle || String(u?.name || "").toLowerCase() === needle
      ) || null;
  }

  const src = (isMySlot && state.profile ? state.profile : lookup) || fallbackPublic || {};
  const resolvedUid = ownerUid || src.uid || "";
  if (resolvedUid && !src.numericId) queueIfMissing(resolvedUid);
  const resolvedName = String(src.name || rawProf?.name || singleReg?.userName || rawTeam || src.ign || `Slot ${slotNum}`).trim();
  const numericId = rawProf?.numericId || src.numericId || singleReg?.userNumericId || "";
  const rawHandle = String(src.username || rawProf?.username || (numericId ? `player_${numericId}` : "")).replace(/^@+/, "").trim();
  const fallbackHandle = resolvedName.toLowerCase().replace(/[^a-z0-9_]+/g, "").slice(0, 14) || `slot_${slotNum}`;
  const ownerUsername = rawHandle || fallbackHandle;
  const ownerPhoto = String(src.photoURL || rawProf?.photoURL || "").trim();
  const ownerAvatarId = String(src.avatarId || rawProf?.avatarId || "initial").trim();

  const resolvedIgns = extractSlotPlayerIgns(
    Array.isArray(singleReg?.players) && singleReg.players.length ? singleReg.players : rawProf?.players,
    singleReg?.teamName || rawTeam || src.ign || resolvedName,
    modeCount
  );
  const finalIgns = resolvedIgns.length ? resolvedIgns : [resolvedName];

  const entries = finalIgns.map((ign, idx) => ({
    uid: resolvedUid,
    name: resolvedName,
    username: ownerUsername,
    numericId,
    photoURL: ownerPhoto,
    avatarId: ownerAvatarId,
    ign,
    roleLabel: modeCount === 1 ? "Free Fire ID Name" : `Player ${idx + 1}`,
    isWaiting: false,
    isSelf: Boolean(isMySlot || (resolvedUid && state.user?.uid === resolvedUid))
  }));

  const filledInSlot = entries.length;
  const isPartial = Boolean(rawProf?.isPartialSolo && isRandomTeamMatch(match) && entries.length < modeCount);
  while (isPartial && entries.length < modeCount) {
    entries.push({
      isWaiting: true,
      roleLabel: `Player ${entries.length + 1}`,
      ign: "র‍্যান্ডম পার্টনার অপেক্ষমাণ",
      username: "waiting_partner",
      numericId: ""
    });
  }

  return { entries, missingUids, isPartial, filledInSlot, modeCount };
}

function renderSlotPlayerRowHtml(entry) {
  if (entry.isWaiting) {
    return `
      <div class="md-slot-player-row waiting">
        <div class="md-subplayer-avatar waiting">?</div>
        <div class="md-subplayer-meta">
          <span class="md-subplayer-role">${esc(entry.roleLabel || "Player 2")}</span>
          <span class="md-subplayer-ign waiting">${esc(entry.ign || "র‍্যান্ডম পার্টনার অপেক্ষমাণ")}</span>
          <span class="md-subplayer-handle">Solo প্লেয়ার জয়েন করলে অটো-যুক্ত হবে</span>
        </div>
        <span class="md-subplayer-id waiting">WAIT</span>
      </div>`;
  }

  const avatarObj = {
    name: entry.name || entry.ign || "P",
    photoURL: entry.photoURL || "",
    avatarId: entry.avatarId || "initial"
  };
  const idText = entry.numericId ? `ID: #${entry.numericId}` : "";
  return `
    <div class="md-slot-player-row${entry.isSelf ? " self" : ""}">
      <div class="md-subplayer-avatar">${buildAvatarInnerHtml(avatarObj)}</div>
      <div class="md-subplayer-meta">
        <span class="md-subplayer-role">${esc(entry.roleLabel || "Player")}</span>
        <span class="md-subplayer-ign">${esc(entry.ign)}</span>
        <span class="md-subplayer-handle">@${esc(entry.username)}</span>
      </div>
      ${idText ? `<span class="md-subplayer-id tabular">${esc(idText)}</span>` : ""}
    </div>`;
}

let pendingParticipantFetch = false;
async function fetchMissingParticipantProfiles(uids = []) {
  const unique = [...new Set(uids.map((u) => String(u || "").trim()).filter(Boolean))].filter(
    (uid) => !state.publicProfileCache[uid] && !state.publicProfileFetchAttempted[uid]
  );
  if (!unique.length || pendingParticipantFetch) return;
  pendingParticipantFetch = true;
  unique.forEach((uid) => {
    state.publicProfileFetchAttempted[uid] = true;
  });
  let updated = false;
  try {
    await Promise.all(
      unique.slice(0, 24).map(async (uid) => {
        try {
          const snap = await getDoc(doc(db, "leaderboard", uid));
          if (snap.exists()) {
            state.publicProfileCache[uid] = snap.data();
            updated = true;
          }
        } catch {}
      })
    );
  } finally {
    pendingParticipantFetch = false;
  }
  if (updated) {
    if (state.activeView === "match-details") renderMatchDetailsView();
    else if (state.activeView === "challenges") renderChallengesView();
    else if (state.activeView === "admin") renderAdminView();
  }
}

function renderMatchDetailsView() {
  const container = document.getElementById("matchDetailsContainer");
  if (!container) return;
  if (state.activeView !== "match-details") return;

  const m = state.matches.find((x) => x.id === state.selectedMatchId);
  const topTitleEl = document.getElementById("matchDetailsTopTitle");
  const topSubEl = document.getElementById("matchDetailsTopSub");

  if (!m) {
    if (topTitleEl) topTitleEl.textContent = "Match Details";
    if (topSubEl) topSubEl.textContent = "ম্যাচ পাওয়া যায়নি";
    container.innerHTML = `<div class="empty-state">দুঃখিত, এই ম্যাচটি আর উপলব্ধ নেই।</div>`;
    return;
  }

  const dt = formatDateTimeBD(m.startTime);
  const filled = Number(m.filledSlots || 0);
  const max = Math.max(1, Number(m.maxSlots || 48));
  const openSlots = Math.max(0, max - filled);
  const canJoinOpenOrPartial = openSlots > 0 || hasOpenPartialSoloSlot(m, state.user?.uid || "");
  const effStatus = getEffectiveMatchStatus(m);
  const matchNo = getMatchDisplayNumber(m);
  const reg = state.myRegistrations[m.id];
  const entryFeeVal = Math.max(0, Number(m.entryFee || 0));
  const isFreeMatch = entryFeeVal <= 0;
  const totalPrizeVal = Math.max(0, Number(m.totalPrize || 0));
  const perKillVal = Math.max(0, Number(m.perKill || 0));
  const topPrizes = extractMatchTopPrizes(m);
  const linkedRule = m.ruleId ? getConfiguredGameRulesList().find((r) => r.id === m.ruleId) : null;
  const ruleBodyText = linkedRule?.rules || m.rules || "সততার সাথে খেলুন। হ্যাক, টিম-আপ বা এমুলেটর ব্যবহার সম্পূর্ণ নিষিদ্ধ।";
  const isBookmarked = state.bookmarkedMatchIds.has(m.id);

  if (topTitleEl) topTitleEl.textContent = m.title || "Match Details";
  if (topSubEl) topSubEl.textContent = `Match #${matchNo} · ${m.gameMode || "Solo"} · ${m.map || "Bermuda"}`;

  let badgeClass = "upcoming";
  let badgeText = "UPCOMING";
  if (effStatus === "completed") {
    badgeClass = "completed";
    badgeText = "COMPLETED";
  } else if (effStatus === "live") {
    badgeClass = "live";
    badgeText = "LIVE";
  } else if (!canJoinOpenOrPartial) {
    badgeClass = "full";
    badgeText = "FULL";
  }

  const cdParts = formatMatchDetailsCountdownParts(m.startTime);
  let countdownHtml = "";
  if (effStatus === "upcoming" && !cdParts.ended) {
    countdownHtml = `
      <div class="md-countdown-card">
        <div class="md-cd-head">
          <span class="md-cd-title">Starts in</span>
          <span class="md-cd-sub tabular">Match #${esc(matchNo)}</span>
        </div>
        <div class="md-cd-grid" data-md-countdown-target="${Number(m.startTime || 0)}">
          <div class="md-cd-box"><span class="md-cd-num md-cd-days">${cdParts.days}</span><span class="md-cd-unit">Days</span></div>
          <div class="md-cd-box"><span class="md-cd-num md-cd-hours">${cdParts.hours}</span><span class="md-cd-unit">Hours</span></div>
          <div class="md-cd-box"><span class="md-cd-num md-cd-mins">${cdParts.mins}</span><span class="md-cd-unit">Minutes</span></div>
          <div class="md-cd-box"><span class="md-cd-num md-cd-secs">${cdParts.secs}</span><span class="md-cd-unit">Seconds</span></div>
        </div>
      </div>`;
  } else if (effStatus === "live") {
    countdownHtml = `
      <div class="md-countdown-card">
        <div class="md-cd-status-banner">LIVE · ম্যাচটি এই মুহূর্তে চলছে (ইন-গেম রুম অ্যাক্টিভ)</div>
      </div>`;
  } else {
    countdownHtml = `
      <div class="md-countdown-card">
        <div class="md-cd-status-banner completed">${effStatus === "completed" ? "COMPLETED · ম্যাচটি সম্পন্ন হয়েছে এবং ফলাফল প্রকাশিত" : "শুরু হওয়ার সময় হয়ে গেছে — Room ID চেক করুন"}</div>
      </div>`;
  }

  const prizeRowsHtml = topPrizes.length
    ? topPrizes
        .map((item) => {
          const tierCls = item.position <= 3 ? ` tier-${item.position}` : "";
          const placeLabel =
            item.position === 1
              ? "1st Place (Winner)"
              : item.position === 2
              ? "2nd Place"
              : item.position === 3
              ? "3rd Place"
              : `${item.position}th Place`;
          return `
            <div class="md-prize-row${tierCls}">
              <div class="md-prize-left">
                <span class="md-prize-rank-dot">#${item.position}</span>
                <span>${esc(placeLabel)}</span>
              </div>
              <span class="md-prize-amt">${item.amount} ৳</span>
            </div>`;
        })
        .join("")
    : `
      <div class="md-prize-row tier-1">
        <div class="md-prize-left">
          <span class="md-prize-rank-dot">#1</span>
          <span>Winner Pool</span>
        </div>
        <span class="md-prize-amt">${totalPrizeVal} ৳</span>
      </div>`;

  const modeCount = getMatchModePlayerCount(m.gameMode);
  const canClickOpenSlot = Boolean(!reg && effStatus === "upcoming" && openSlots > 0);
  const missingPhotoUids = [];

  let teamsHtml = "";
  for (let slotNum = 1; slotNum <= max; slotNum++) {
    const isTaken = isSlotOccupied(m, slotNum);
    const isMySlot = Boolean(reg && Number(reg.slotNumber) === slotNum);

    if (isTaken) {
      const { entries, missingUids, isPartial, filledInSlot, modeCount: slotModeCount } = buildSlotPlayerEntries(m, slotNum, {
        isMySlot,
        myReg: reg
      });
      if (missingUids.length) missingPhotoUids.push(...missingUids);
      const playerRowsHtml = entries.map((entry) => renderSlotPlayerRowHtml(entry)).join("");

      teamsHtml += `
        <div class="md-team-card filled${isMySlot ? " mine" : ""}${isPartial ? " partial" : ""}">
          <div class="md-slot-head">
            <div class="md-team-left">
              <span class="md-team-num-badge">Slot #${slotNum}${isMySlot ? " (You)" : ""}</span>
            </div>
            <span class="md-slot-mode-meta">${esc(m.gameMode || "Solo")}${isPartial ? ` · ${filledInSlot}/${slotModeCount} Random` : ""}</span>
          </div>
          <div class="md-slot-players-list${modeCount > 1 ? " multi" : ""}">${playerRowsHtml}</div>
        </div>`;
    } else {
      teamsHtml += `
        <div class="md-team-card${canClickOpenSlot ? " open-clickable" : ""}" ${canClickOpenSlot ? `data-open-join="${esc(m.id)}" data-preselect-slot="${slotNum}" role="button" tabindex="0"` : ""}>
          <div class="md-team-left">
            <span class="md-team-num-badge">Slot #${slotNum}</span>
            <div class="md-player-avatar" aria-hidden="true">+</div>
            <div class="md-player-info">
              <span class="md-open-slot-label">Open slot</span>
              ${canClickOpenSlot ? `<span class="md-open-slot-sub">সরাসরি এই স্লটে জয়েন করুন</span>` : ""}
            </div>
          </div>
        </div>`;
    }
  }
  if (missingPhotoUids.length) {
    fetchMissingParticipantProfiles(missingPhotoUids);
  }

  let primaryBtn = "";
  if (!state.user) {
    primaryBtn = `<button type="button" class="btn btn-sky" data-open-auth="login">লগইন করে জয়েন করুন</button>`;
  } else if (reg) {
    primaryBtn = `<button type="button" class="btn btn-emerald" data-open-room="${esc(m.id)}">জয়েন করেছেন (Slot #${reg.slotNumber}) · Room ID দেখুন</button>`;
  } else if (effStatus === "completed") {
    primaryBtn = `<button type="button" class="btn btn-secondary" data-open-result="${esc(m.id)}">ম্যাচ ফলাফল দেখুন</button>`;
  } else if (effStatus === "live") {
    primaryBtn = `<button type="button" class="btn btn-dark" disabled>ম্যাচ চলছে (LIVE)</button>`;
  } else if (!canJoinOpenOrPartial) {
    primaryBtn = `<button type="button" class="btn btn-dark" disabled>স্লট পূর্ণ (Match Full)</button>`;
  } else {
    primaryBtn = `<button type="button" class="btn btn-primary" data-open-join="${esc(m.id)}">${isFreeMatch ? "জয়েন করুন (FREE)" : `জয়েন করুন (৳${entryFeeVal})`}</button>`;
  }

  const streamUrl = normalizeBannerUrl(m.youtubeStreamUrl);

  container.innerHTML = `
    <div class="md-hero-card">
      <div class="md-banner-wrap">
        <img src="${esc(m.thumbnailUrl || "./cat-br.jpg")}" alt="${esc(m.title)}" class="md-banner-img" referrerpolicy="no-referrer" />
        <div class="md-banner-scrim"></div>
        <div class="md-banner-top-bar">
          <span class="md-status-badge ${badgeClass}">${badgeText}</span>
          <span class="md-id-badge">#${esc(matchNo)}</span>
        </div>
      </div>

      <div class="md-head-body">
        <h2 class="md-match-title">${esc(m.title)}</h2>
        <div class="md-meta-row">
          <span class="md-meta-item">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <path stroke-linecap="round" stroke-linejoin="round" d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path stroke-linecap="round" stroke-linejoin="round" d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/>
            </svg>
            ${esc(m.gameMode || "Solo")} · ${esc(m.perspective || "TPP")}
          </span>
          <span class="md-meta-item">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <rect x="7" y="2" width="10" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/>
            </svg>
            Mobile
          </span>
          <span class="md-meta-item">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/>
            </svg>
            ${esc(m.map || "Bermuda")}
          </span>
        </div>

        <div class="md-stats-bar">
          <div class="md-stat-col">
            <span class="md-stat-k">Entry</span>
            <span class="md-stat-v ${isFreeMatch ? "entry-free" : ""}">${isFreeMatch ? "FREE" : `${entryFeeVal} ৳`}</span>
          </div>
          <div class="md-stat-col">
            <span class="md-stat-k">Prize Pool</span>
            <span class="md-stat-v prize">${totalPrizeVal} ৳</span>
          </div>
          <div class="md-stat-col">
            <span class="md-stat-k">Players</span>
            <span class="md-stat-v players">${filled}/${max}</span>
          </div>
        </div>
      </div>
    </div>

    <div class="md-schedule-card">
      <div class="md-sched-left">
        <span class="md-sched-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
          </svg>
        </span>
        <div class="md-sched-datetime">
          <span class="md-sched-date tabular">${esc(dt.date)} · ${esc(dt.time)}</span>
          <span class="md-sched-time">Match Schedule (BD Time)</span>
        </div>
      </div>
      <span class="md-slots-open-text ${!canJoinOpenOrPartial ? "full" : ""}">${openSlots > 0 && effStatus === "upcoming" ? `${openSlots} slots open` : canJoinOpenOrPartial && effStatus === "upcoming" ? "Random Solo Open" : effStatus === "completed" ? "Match Ended" : effStatus === "live" ? "Live Now" : "Match Full"}</span>
    </div>

    ${countdownHtml}

    <div class="md-section-card">
      <div class="md-sec-head">
        <h3 class="md-sec-title">Prize Distribution</h3>
        <span class="md-sec-right">${totalPrizeVal} ৳ total</span>
      </div>
      <div class="md-prize-list">
        ${prizeRowsHtml}
        <div class="md-prize-row per-kill">
          <div class="md-prize-left">
            <span class="md-prize-rank-dot">★</span>
            <span>Per Kill</span>
          </div>
          <span class="md-prize-amt">${perKillVal} ৳</span>
        </div>
      </div>
    </div>

    <details class="md-rules-accordion">
      <summary class="md-rules-summary">
        <span class="md-rules-summary-left">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" d="M12 3l7 3v5.5c0 4.5-3 8.4-7 10-4-1.6-7-5.5-7-10V6l7-3z"/>
          </svg>
          <span>Match Rules</span>
        </span>
        <span class="md-rules-chevron" aria-hidden="true">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3">
            <path stroke-linecap="round" stroke-linejoin="round" d="M6 9l6 6 6-6"/>
          </svg>
        </span>
      </summary>
      <div class="md-rules-body">${esc(ruleBodyText)}</div>
    </details>

    <div class="md-section-card">
      <div class="md-sec-head">
        <h3 class="md-sec-title">Participants</h3>
        <span class="md-sec-right">${filled}/${max} joined</span>
      </div>
      <div class="md-teams-grid">${teamsHtml}</div>
    </div>

    <div class="md-action-bar">
      ${primaryBtn}
      ${
        effStatus === "upcoming" || isBookmarked
          ? `<button type="button" class="btn btn-outline" data-toggle-reminder="${esc(m.id)}">${isBookmarked ? "🔔 রিমাইন্ডার সেট ✓" : "🔕 রিমাইন্ডার দিন"}</button>`
          : ""
      }
      ${streamUrl ? `<a href="${esc(streamUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-sky">Watch Live</a>` : ""}
      ${reg && (effStatus === "live" || effStatus === "completed") ? `<button type="button" class="btn btn-danger-outline" data-open-dispute="${esc(m.id)}">Report</button>` : ""}
    </div>
  `;
}

async function toggleMatchReminder(matchId) {
  const m = state.matches.find((x) => x.id === matchId);
  if (!m) return;
  const wasBookmarked = state.bookmarkedMatchIds.has(matchId);
  if (wasBookmarked) {
    state.bookmarkedMatchIds.delete(matchId);
    showToast(`"${m.title}" রিমাইন্ডার বন্ধ করা হয়েছে।`, "info");
  } else {
    state.bookmarkedMatchIds.add(matchId);
    playReminderAlertSound(true);
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission().catch(() => {});
    }
    showToast(`"${m.title}" বুকমার্ক হয়েছে! ম্যাচ শুরুর ৫–১০ মিনিট আগে নোটিফিকেশন ও সাউন্ড অ্যালার্ট পাবেন।`, "success");
  }

  const arr = [...state.bookmarkedMatchIds].slice(-50);
  state.bookmarkedMatchIds = new Set(arr);
  try {
    localStorage.setItem("bd_match_reminders", JSON.stringify(arr));
  } catch {}
  renderMatchesView();

  if (state.user && state.profile && !state.profile.banned) {
    try {
      await updateDoc(doc(db, "users", state.user.uid), {
        bookmarkedMatches: arr,
        updatedAt: serverTimestamp()
      });
    } catch (err) {
      console.warn("Bookmark sync skipped:", err);
    }
  }
}

function checkUpcomingMatchReminders() {
  const now = Date.now();
  state.matches.forEach((m) => {
    if (getEffectiveMatchStatus(m) !== "upcoming") return;
    const isJoined = Boolean(state.myRegistrations[m.id]);
    const isBookmarked = state.bookmarkedMatchIds.has(m.id);
    if (!isJoined && !isBookmarked) return;

    const diff = Number(m.startTime || 0) - now;
    if (diff <= 0) return;

    if (diff <= 5 * 60 * 1000 && !state.remindedMatchIds.has(`${m.id}_5m`)) {
      state.remindedMatchIds.add(`${m.id}_5m`);
      state.remindedMatchIds.add(`${m.id}_10m`);
      const mins = Math.max(1, Math.ceil(diff / 60000));
      const msg = `"${m.title}" আর মাত্র ${mins} মিনিট পর শুরু হবে! দ্রুত লবিতে প্রস্তুত হোন।`;
      playReminderAlertSound(false);
      showToast(`ম্যাচ অ্যালার্ট: ${msg}`, "warning");
      showMatchPushNotification("BooyahDesk ম্যাচ শুরু হচ্ছে!", msg, `match-5m-${m.id}`);
    } else if (diff <= 10 * 60 * 1000 && !state.remindedMatchIds.has(`${m.id}_10m`)) {
      state.remindedMatchIds.add(`${m.id}_10m`);
      const mins = Math.max(1, Math.ceil(diff / 60000));
      const msg = `"${m.title}" শুরু হতে আর মাত্র ${mins} মিনিট বাকি! Room ID/Pass চেক করুন।`;
      playReminderAlertSound(false);
      showToast(`ম্যাচ রিমাইন্ডার: ${msg}`, "warning");
      showMatchPushNotification("BooyahDesk ম্যাচ রিমাইন্ডার", msg, `match-10m-${m.id}`);
    }
  });
}

// Live 1-second countdown tick + auto Upcoming -> Live transition + 15-min reminder check
setInterval(() => {
  const now = Date.now();
  let newlyWentLive = false;

  state.matches.forEach((m) => {
    if (m.status === "upcoming" && Number(m.startTime || 0) > 0 && now >= Number(m.startTime)) {
      if (!autoTransitionedUiIds.has(m.id)) {
        autoTransitionedUiIds.add(m.id);
        newlyWentLive = true;
      }
    } else if (m.status === "upcoming" && Number(m.startTime || 0) > now) {
      autoTransitionedUiIds.delete(m.id);
      autoLiveSyncedIds.delete(m.id);
    }
  });

  document.querySelectorAll("[data-countdown-target]").forEach((el) => {
    const target = Number(el.dataset.countdownTarget);
    if (!target) return;
    const res = formatCountdown(target);
    const digitsEl = el.querySelector(".countdown-digits");
    if (digitsEl) digitsEl.textContent = res.text;
    if (res.ended) newlyWentLive = true;
  });

  document.querySelectorAll("[data-md-countdown-target]").forEach((el) => {
    const target = Number(el.dataset.mdCountdownTarget);
    if (!target) return;
    const parts = formatMatchDetailsCountdownParts(target);
    const dEl = el.querySelector(".md-cd-days");
    const hEl = el.querySelector(".md-cd-hours");
    const mEl = el.querySelector(".md-cd-mins");
    const sEl = el.querySelector(".md-cd-secs");
    if (dEl) dEl.textContent = parts.days;
    if (hEl) hEl.textContent = parts.hours;
    if (mEl) mEl.textContent = parts.mins;
    if (sEl) sEl.textContent = parts.secs;
    if (parts.ended) newlyWentLive = true;
  });

  if (newlyWentLive) {
    autoSyncExpiredMatchesToLive();
    renderMatchesView();
    if (state.activeView === "match-details") renderMatchDetailsView();
    renderHomeCategories();
    if (state.activeView === "admin") renderAdminView();
  }

  checkUpcomingMatchReminders();
}, 1000);

function openJoinMatchModal(matchId, preselectedSlot = null) {
  if (!state.user || !state.profile) return openAuthModal("login");
  if (requireVerifiedPhone(() => openJoinMatchModal(matchId, preselectedSlot))) return;
  if (state.profile.banned) return showToast("আপনার অ্যাকাউন্ট ব্যান অবস্থায় রয়েছে।", "error");

  const match = state.matches.find((m) => m.id === matchId);
  if (!match) return;
  if (getEffectiveMatchStatus(match) !== "upcoming") {
    return showToast("এই ম্যাচের সময় শুরু হয়ে গেছে (LIVE), এখন জয়েন করা যাবে না।", "warning");
  }

  const totalBal = Number(state.profile.depositBalance || 0) + Number(state.profile.winningBalance || 0);
  const fullFee = Math.max(0, Number(match.entryFee || 0));
  const modeCount = getMatchModePlayerCount(match.gameMode);
  const isRandomTeam = isRandomTeamMatch(match);
  const teamModeLabel = modeCount === 4 ? "Squad" : "Duo";
  const soloFeeNoteLabel = modeCount === 4 ? "১/৪ অংশ ফি" : "অর্ধেক ফি";
  const soloSplitFee = calcJoinEntryFee(fullFee, match.gameMode, true);
  const max = Math.max(1, Number(match.maxSlots || 48));
  const parsedPreSlot = preselectedSlot !== null && preselectedSlot !== undefined ? Number(preselectedSlot) : null;
  const lockedSlot =
    parsedPreSlot && Number.isInteger(parsedPreSlot) && parsedPreSlot >= 1 && parsedPreSlot <= max
      ? parsedPreSlot
      : null;

  const isSlotTaken = (s) => isSlotOccupied(match, s);
  if (lockedSlot && isSlotTaken(lockedSlot)) {
    showToast(`স্লট #${lockedSlot} ইতিমধ্যে বুক হয়ে গেছে। অনুগ্রহ করে অন্য একটি খালি স্লট বেছে নিন।`, "warning");
    if (state.activeView === "match-details") renderMatchDetailsView();
    return;
  }

  const openEmptySlots = [];
  for (let i = 1; i <= max; i++) {
    if (!isSlotTaken(i)) openEmptySlots.push(i);
  }
  const partialSoloSlots = getPartialSoloSlotNumbers(match, state.user.uid);
  if (openEmptySlots.length === 0 && (!isRandomTeam || partialSoloSlots.length === 0)) {
    showToast("সব স্লট পূর্ণ হয়ে গেছে!", "warning");
    return;
  }

  const canSelectTeamOption = !isRandomTeam || openEmptySlots.length > 0;
  let currentSubMode = isRandomTeam
    ? lockedSlot && canSelectTeamOption
      ? "team"
      : "solo"
    : modeCount === 1
    ? "solo"
    : "team";

  const getActiveFee = () => (isRandomTeam && currentSubMode === "solo" ? soloSplitFee : fullFee);
  const initialActiveFee = getActiveFee();
  const isFreeInitial = initialActiveFee <= 0;
  const isInsufficientInitial = !isFreeInitial && totalBal < initialActiveFee;

  const hasSavedSquad = Boolean(
    state.profile.permanentSquad &&
      (state.profile.permanentSquad.members || []).some((mb) => String(mb?.ign || "").trim())
  );

  let slotSelectionSectionHtml = "";
  if (lockedSlot) {
    slotSelectionSectionHtml = `
      <div class="md-slot-locked-banner">
        <span class="md-slot-locked-label">নির্বাচিত স্লট (লকড)</span>
        <strong class="md-slot-locked-num tabular">Slot #${lockedSlot}</strong>
      </div>`;
  } else {
    let slotTiles = "";
    for (let i = 1; i <= max; i++) {
      const taken = isSlotTaken(i);
      slotTiles += `<button type="button" class="slot-tile ${taken ? "taken" : ""}" ${taken ? "disabled" : ""} data-pick-slot="${i}">#${i}</button>`;
    }
    slotSelectionSectionHtml = `
      <p class="form-group"><label>খালি স্লট সিলেক্ট করুন:</label></p>
      <div class="slot-grid" id="joinSlotGrid">${slotTiles}</div>`;
  }

  const randomModeSwitchHtml = isRandomTeam
    ? `
      <div class="join-mode-switch" id="joinTeamModeSwitch">
        <button type="button" class="join-mode-pill ${currentSubMode === "solo" ? "active" : ""}" data-join-team-mode="solo">
          <span class="join-mode-check">${currentSubMode === "solo" ? "✓" : ""}</span>
          <span>Solo</span>
        </button>
        <button type="button" class="join-mode-pill ${currentSubMode === "team" ? "active" : ""}" data-join-team-mode="team" ${!canSelectTeamOption ? "disabled" : ""}>
          <span class="join-mode-check">${currentSubMode === "team" ? "✓" : ""}</span>
          <span>${esc(teamModeLabel)}</span>
        </button>
      </div>
      <p id="joinTotalFeeLine" class="join-total-fee-line">
        ${
          isFreeInitial
            ? `মোট এন্ট্রি ফি: <strong style="color:#10b981;">FREE</strong>`
            : currentSubMode === "solo"
            ? `মোট এন্ট্রি ফি: <strong class="tabular">৳${initialActiveFee}</strong> <span>(${soloFeeNoteLabel} · Solo)</span>`
            : `মোট এন্ট্রি ফি: <strong class="tabular">৳${initialActiveFee}</strong> <span>(পুরো স্লট · ${esc(teamModeLabel)})</span>`
        }
      </p>
      <div id="joinRandomSoloNote" class="join-random-note${currentSubMode === "solo" ? "" : " hidden"}">
        <strong>র‍্যান্ডম ম্যাচমেকিং:</strong> Solo সিলেক্ট করলে ${soloFeeNoteLabel} (<strong>${soloSplitFee <= 0 ? "FREE" : `৳${soloSplitFee}`}</strong>) লাগবে এবং অটোমেটিকভাবে অন্যান্য Solo প্লেয়ারদের সাথে ${esc(teamModeLabel)} স্লটে বা খালি স্লটে পেয়ার করা হবে।
      </div>`
    : "";

  const buildPlayerInputsHtml = (count, preservedIgns = []) => {
    let html = "";
    for (let p = 1; p <= count; p++) {
      const val =
        preservedIgns[p - 1] !== undefined
          ? preservedIgns[p - 1]
          : p === 1
          ? state.profile.ign || ""
          : "";
      html += `
        <div class="form-group">
          <label>প্লেয়ার ${p} Free Fire আইডির নাম (IGN)</label>
          <input class="join-ign-input" type="text" required value="${esc(val)}" placeholder="প্লেয়ার ${p}-এর Free Fire ID নাম লিখুন" />
        </div>`;
    }
    return html;
  };

  const initialPlayerCount = isRandomTeam ? (currentSubMode === "solo" ? 1 : modeCount) : modeCount;

  document.getElementById("joinModalTitle").textContent = `জয়েন: ${match.title}`;
  document.getElementById("joinModalBody").innerHTML = `
    <p class="card-desc">এন্ট্রি ফি: <strong id="joinEntryFeeDisplay">${isFreeInitial ? '<span style="color:#10b981;">FREE</span>' : `৳${initialActiveFee}`}</strong> · আপনার মোট ব্যালেন্স: <strong>৳${totalBal}</strong> (${esc(match.gameMode || "Solo")})</p>
    <p id="joinInsufficientHint" class="hint-text${isInsufficientInitial ? "" : " hidden"}" style="color:#f87171;">পর্যাপ্ত ব্যালেন্স নেই! দয়া করে আগে ওয়ালেটে ডিপোজিট করুন।</p>
    ${randomModeSwitchHtml}
    <div id="joinSlotSection" class="${isRandomTeam && currentSubMode === "solo" ? "hidden" : ""}">
      ${slotSelectionSectionHtml}
    </div>
    <form id="confirmJoinForm" class="stack-form">
      <input type="hidden" id="selectedSlotVal" value="${lockedSlot ? String(lockedSlot) : ""}" />
      <div id="joinSquadToolbar" class="${initialPlayerCount > 1 ? "" : "hidden"}" style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <label id="joinSquadToolbarLabel" style="font-size:12.5px;font-weight:600;color:var(--text-secondary);">প্লেয়ার তালিকা (${initialPlayerCount} জন)</label>
        ${hasSavedSquad ? `<button type="button" id="autoFillSquadBtn" class="btn btn-sky btn-xs">স্থায়ী স্কোয়াড Auto-Fill</button>` : ""}
      </div>
      <div id="joinPlayerInputsWrap" class="stack-form">
        ${buildPlayerInputsHtml(initialPlayerCount)}
      </div>
      <button type="submit" id="joinConfirmBtn" class="btn btn-primary btn-full" ${isInsufficientInitial ? "disabled" : ""}>কনফার্ম জয়েন (${isFreeInitial ? "FREE" : `৳${initialActiveFee}`})</button>
    </form>
  `;

  openModal("joinMatchModal");

  const syncJoinTeamModeUI = () => {
    if (!isRandomTeam) return;
    const isSoloSelected = currentSubMode === "solo";
    const targetCount = isSoloSelected ? 1 : modeCount;
    const activeFee = getActiveFee();
    const isActiveFree = activeFee <= 0;
    const insufficient = !isActiveFree && totalBal < activeFee;
    const prevValues = [...document.querySelectorAll("#joinPlayerInputsWrap .join-ign-input")].map((el) => el.value);

    document.querySelectorAll("#joinTeamModeSwitch [data-join-team-mode]").forEach((btn) => {
      const active = btn.dataset.joinTeamMode === currentSubMode;
      btn.classList.toggle("active", active);
      const chk = btn.querySelector(".join-mode-check");
      if (chk) chk.textContent = active ? "✓" : "";
    });

    const feeDisp = document.getElementById("joinEntryFeeDisplay");
    if (feeDisp) {
      feeDisp.innerHTML = isActiveFree ? '<span style="color:#10b981;">FREE</span>' : `৳${activeFee}`;
    }

    const totalFeeLine = document.getElementById("joinTotalFeeLine");
    if (totalFeeLine) {
      totalFeeLine.innerHTML = isActiveFree
        ? `মোট এন্ট্রি ফি: <strong style="color:#10b981;">FREE</strong>`
        : isSoloSelected
        ? `মোট এন্ট্রি ফি: <strong class="tabular">৳${activeFee}</strong> <span>(${soloFeeNoteLabel} · Solo)</span>`
        : `মোট এন্ট্রি ফি: <strong class="tabular">৳${activeFee}</strong> <span>(পুরো স্লট · ${esc(teamModeLabel)})</span>`;
    }

    document.getElementById("joinInsufficientHint")?.classList.toggle("hidden", !insufficient);

    const confirmBtn = document.getElementById("joinConfirmBtn");
    if (confirmBtn) {
      confirmBtn.disabled = insufficient;
      confirmBtn.textContent = `কনফার্ম জয়েন (${isActiveFree ? "FREE" : `৳${activeFee}`})`;
    }

    document.getElementById("joinRandomSoloNote")?.classList.toggle("hidden", !isSoloSelected);
    document.getElementById("joinSlotSection")?.classList.toggle("hidden", isSoloSelected);

    const toolbar = document.getElementById("joinSquadToolbar");
    if (toolbar) {
      toolbar.classList.toggle("hidden", targetCount <= 1);
      toolbar.style.display = targetCount > 1 ? "flex" : "none";
      const lbl = document.getElementById("joinSquadToolbarLabel");
      if (lbl) lbl.textContent = `প্লেয়ার তালিকা (${targetCount} জন)`;
    }

    const inputsWrap = document.getElementById("joinPlayerInputsWrap");
    if (inputsWrap) {
      inputsWrap.innerHTML = buildPlayerInputsHtml(targetCount, prevValues);
    }
  };

  if (isRandomTeam && currentSubMode === "solo") {
    const toolbar = document.getElementById("joinSquadToolbar");
    if (toolbar) toolbar.style.display = "none";
  }

  document.getElementById("joinTeamModeSwitch")?.addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-join-team-mode]");
    if (!btn || btn.disabled) return;
    const nextMode = btn.dataset.joinTeamMode;
    if (nextMode !== "solo" && nextMode !== "team") return;
    if (nextMode === currentSubMode) return;
    currentSubMode = nextMode;
    syncJoinTeamModeUI();
  });

  document.getElementById("autoFillSquadBtn")?.addEventListener("click", () => {
    const sq = state.profile?.permanentSquad || {};
    const members = sq.members || [];
    const ignEls = [...document.querySelectorAll(".join-ign-input")];
    const isFourSlotFormat = Number(sq.version || 0) >= 4 || members.length >= 4;
    if (isFourSlotFormat) {
      for (let idx = 0; idx < ignEls.length; idx++) {
        const val = String(members[idx]?.ign || (idx === 0 ? state.profile?.ign || "" : "")).trim();
        if (val) ignEls[idx].value = val;
      }
    } else {
      if (ignEls[0] && !ignEls[0].value.trim() && state.profile?.ign) {
        ignEls[0].value = state.profile.ign;
      }
      for (let idx = 1; idx < ignEls.length; idx++) {
        const m = members[idx - 1];
        if (m && m.ign) ignEls[idx].value = m.ign;
      }
    }
    showToast("স্থায়ী স্কোয়াড তথ্য Auto-Fill হয়েছে!", "success");
  });

  document.getElementById("joinSlotGrid")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-pick-slot]");
    if (!btn || btn.disabled) return;
    document.querySelectorAll("#joinSlotGrid .slot-tile").forEach((t) => t.classList.remove("selected"));
    btn.classList.add("selected");
    document.getElementById("selectedSlotVal").value = btn.dataset.pickSlot;
  });

  document.getElementById("confirmJoinForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const isRandomSoloSubmit = isRandomTeam && currentSubMode === "solo";
    const requiredPlayers = isRandomTeam ? (isRandomSoloSubmit ? 1 : modeCount) : modeCount;

    const chosenSlot = isRandomSoloSubmit ? null : lockedSlot || Number(document.getElementById("selectedSlotVal").value);
    if (!isRandomSoloSubmit && !chosenSlot) {
      return showToast("একটি খালি স্লট সিলেক্ট করুন।", "warning");
    }

    const ignInputs = [...document.querySelectorAll(".join-ign-input")]
      .slice(0, requiredPlayers)
      .map((i) => i.value.trim().slice(0, 40));
    if (ignInputs.length < requiredPlayers || ignInputs.some((ign) => !ign)) {
      return showToast("সব প্লেয়ারের Free Fire ID-এর নাম (IGN) দিন।", "warning");
    }
    const players = ignInputs.map((ign) => ({ ign, gameUid: "" }));
    const teamName = ignInputs[0].slice(0, 50);

    if (submitBtn) submitBtn.disabled = true;
    try {
      const assignedSlotNum = await runTransaction(db, async (tx) => {
        const uRef = doc(db, "users", state.user.uid);
        const mRef = doc(db, "matches", match.id);
        const regRef = doc(db, "registrations", `${state.user.uid}_${match.id}`);
        const lRef = doc(db, "leaderboard", state.user.uid);

        const [uSnap, mSnap, regSnap, lSnap] = await Promise.all([tx.get(uRef), tx.get(mRef), tx.get(regRef), tx.get(lRef)]);
        if (!uSnap.exists() || !mSnap.exists()) throw new Error("ম্যাচ বা ইউজার পাওয়া যায়নি।");
        if (regSnap.exists() && regSnap.data().status !== "refunded") {
          throw new Error("আপনি ইতিমধ্যে এই ম্যাচে জয়েন করেছেন!");
        }

        const uData = uSnap.data();
        const mData = mSnap.data();
        if (mData.status !== "upcoming" || (Number(mData.startTime || 0) > 0 && Date.now() >= Number(mData.startTime))) {
          throw new Error("এই ম্যাচের সময় শুরু হয়ে গেছে, এখন জয়েন করা যাবে না।");
        }
        const mModeLower = String(mData.gameMode || "").trim().toLowerCase();
        const isServerRandomMode = mModeLower === "duo" || mModeLower === "squad";
        if (isRandomSoloSubmit && (!isServerRandomMode || !mData.randomPlayer)) {
          throw new Error("এই ম্যাচে Random Player মোড চালু নেই।");
        }
        const mModeCount = getMatchModePlayerCount(mData.gameMode);

        const mMax = Math.max(1, Number(mData.maxSlots || 48));
        const taken = Array.isArray(mData.takenSlots) ? [...mData.takenSlots].map((n) => Number(n)) : [];
        const existingSlotTeams = { ...(mData.slotTeams || {}) };
        const existingSlotProfiles = { ...(mData.slotProfiles || {}) };

        const baseFeeVal = Number(mData.entryFee || 0);
        if (!Number.isFinite(baseFeeVal) || baseFeeVal < 0) throw new Error("ম্যাচ এন্ট্রি ফি সঠিক নয়।");
        const feeVal = isRandomSoloSubmit ? calcJoinEntryFee(baseFeeVal, mData.gameMode, true) : baseFeeVal;
        let depBal = Number(uData.depositBalance || 0);
        let winBal = Number(uData.winningBalance || 0);
        if (depBal + winBal < feeVal) throw new Error("পর্যাপ্ত ব্যালেন্স নেই!");

        if (depBal >= feeVal) {
          depBal -= feeVal;
        } else {
          const rem = feeVal - depBal;
          depBal = 0;
          winBal -= rem;
        }

        const rawPhoto = String(uData.photoURL || "").trim();
        const safePhotoUrl = /^https?:\/\//i.test(rawPhoto) && rawPhoto.length <= 450 ? rawPhoto : "";
        const memberName = String(uData.name || uData.ign || teamName || "Player").slice(0, 60);
        const memberHandle = String(uData.username || `player_${uData.numericId || ""}`).replace(/^@+/, "").slice(0, 40);
        const memberNumericId = Number(uData.numericId || 0);
        const myMemberObj = {
          uid: state.user.uid,
          numericId: memberNumericId,
          name: memberName,
          username: memberHandle,
          avatarId: String(uData.avatarId || "initial").slice(0, 24),
          photoURL: safePhotoUrl,
          ign: String(ignInputs[0] || "").slice(0, 40)
        };

        let finalSlotNum = chosenSlot;
        let nextFilledSlots = Number(mData.filledSlots || 0);
        let nextTaken = [...taken];
        let nextSlotTeams = { ...existingSlotTeams };
        let nextSlotProfiles = { ...existingSlotProfiles };
        let regTeamName = teamName;

        if (isRandomSoloSubmit) {
          if (!isServerRandomMode || !mData.randomPlayer) {
            throw new Error("এই ম্যাচে Random Player মোড চালু নেই।");
          }

          const partialCandidates = [];
          const emptyCandidates = [];
          for (let s = 1; s <= mMax; s++) {
            const k = String(s);
            const prof = existingSlotProfiles[k];
            const isOcc = taken.includes(s) || Boolean(existingSlotTeams[k]) || Boolean(prof);
            if (!isOcc) {
              emptyCandidates.push(s);
            } else if (prof && prof.isPartialSolo === true) {
              const membersArr = Array.isArray(prof.members) ? prof.members : [];
              const alreadyInside = membersArr.some((mb) => String(mb?.uid || "") === state.user.uid);
              if (membersArr.length >= 1 && membersArr.length < mModeCount && !alreadyInside) {
                partialCandidates.push(s);
              }
            }
          }

          if (partialCandidates.length > 0) {
            finalSlotNum = partialCandidates[Math.floor(Math.random() * partialCandidates.length)];
            const k = String(finalSlotNum);
            const prevProf = existingSlotProfiles[k] || {};
            const prevMembers = Array.isArray(prevProf.members) ? prevProf.members : [];
            const mergedMembers = [...prevMembers.slice(0, mModeCount - 1), myMemberObj];
            const mergedIgns = mergedMembers
              .map((mb) => String(mb.ign || mb.name || "").trim())
              .filter(Boolean)
              .slice(0, mModeCount);
            const stillPartial = mergedMembers.length < mModeCount;
            const pairTitle = mergedIgns.join(" & ").slice(0, 50) || teamName;
            nextSlotTeams[k] = pairTitle;
            nextSlotProfiles[k] = {
              ...prevProf,
              isPartialSolo: stillPartial,
              members: mergedMembers,
              players: mergedIgns,
              teamName: pairTitle
            };
            // filledSlots & takenSlots remain identical since slot was already counted on 1st Solo join
          } else if (emptyCandidates.length > 0 && nextFilledSlots < mMax) {
            finalSlotNum = emptyCandidates[Math.floor(Math.random() * emptyCandidates.length)];
            const k = String(finalSlotNum);
            nextTaken.push(finalSlotNum);
            nextFilledSlots += 1;
            nextSlotTeams[k] = teamName;
            nextSlotProfiles[k] = {
              ...myMemberObj,
              teamName: String(teamName || "").slice(0, 60),
              players: [ignInputs[0]],
              isPartialSolo: mModeCount > 1,
              members: [myMemberObj]
            };
          } else {
            throw new Error("সব স্লট পূর্ণ হয়ে গেছে!");
          }
        } else {
          if (
            taken.includes(finalSlotNum) ||
            Boolean(existingSlotTeams[String(finalSlotNum)]) ||
            Boolean(existingSlotProfiles[String(finalSlotNum)])
          ) {
            throw new Error("এই স্লটটি ইতিমধ্যে বুক হয়ে গেছে!");
          }
          if (nextFilledSlots >= mMax) throw new Error("সব স্লট পূর্ণ হয়ে গেছে!");
          nextTaken.push(finalSlotNum);
          nextFilledSlots += 1;
          nextSlotTeams[String(finalSlotNum)] = teamName;
          nextSlotProfiles[String(finalSlotNum)] = {
            ...myMemberObj,
            teamName: String(teamName || "").slice(0, 60),
            players: ignInputs.slice(0, requiredPlayers),
            isPartialSolo: false
          };
        }

        const nextMatchesPlayed = Number(uData.matchesPlayed || 0) + 1;
        const curMonth = getCurrentMonthKey();
        const lData = lSnap.exists() ? lSnap.data() : {};
        const nextMonthlyMatches = (lData.monthlyKey === curMonth ? Number(lData.monthlyMatches || 0) : 0) + 1;

        tx.update(uRef, {
          depositBalance: depBal,
          winningBalance: winBal,
          matchesPlayed: nextMatchesPlayed,
          updatedAt: serverTimestamp()
        });

        tx.set(
          lRef,
          {
            uid: state.user.uid,
            numericId: uData.numericId,
            name: uData.name || "Player",
            ign: uData.ign || ignInputs[0] || "",
            username: uData.username || `player_${uData.numericId}`,
            avatarId: uData.avatarId || "initial",
            photoURL: rawPhoto.slice(0, 145000),
            matchesPlayed: nextMatchesPlayed,
            monthlyKey: curMonth,
            monthlyMatches: nextMonthlyMatches
          },
          { merge: true }
        );

        tx.update(mRef, {
          filledSlots: nextFilledSlots,
          takenSlots: nextTaken,
          slotTeams: nextSlotTeams,
          slotProfiles: nextSlotProfiles,
          updatedAt: serverTimestamp()
        });

        tx.set(regRef, {
          id: `${state.user.uid}_${match.id}`,
          matchId: match.id,
          matchTitle: mData.title,
          categoryId: mData.categoryId,
          gameMode: mData.gameMode || "Solo",
          uid: state.user.uid,
          userNumericId: uData.numericId,
          userName: uData.name,
          slotNumber: finalSlotNum,
          teamName: regTeamName,
          players,
          entryFeePaid: feeVal,
          status: "joined",
          kills: 0,
          rank: 0,
          prizeWon: 0,
          createdAtMs: Date.now(),
          createdAt: serverTimestamp()
        });

        const txId = `tx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        tx.set(doc(db, "transactions", txId), {
          id: txId,
          uid: state.user.uid,
          type: "match_join",
          amount: -feeVal,
          title:
            feeVal <= 0
              ? `ম্যাচ জয়েন (FREE): ${mData.title}`
              : isRandomSoloSubmit
              ? `ম্যাচ জয়েন (Random Solo): ${mData.title}`
              : `ম্যাচ জয়েন: ${mData.title}`,
          description: `স্লট #${finalSlotNum} · ${ignInputs.join(", ").slice(0, 80)}`,
          balanceType: "deposit",
          createdAtMs: Date.now(),
          createdAt: serverTimestamp()
        });

        return finalSlotNum;
      });

      closeModal("joinMatchModal");
      playUiSound("join");
      showJoinCelebrationOverlay(assignedSlotNum, match.title);
      showToast(`সফলভাবে স্লট #${assignedSlotNum}-এ জয়েন হয়েছে!`, "success");
      requestNotificationPermissionPrompt(false);
    } catch (err) {
      showToast(err.message || "জয়েন করতে সমস্যা হয়েছে।", "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

async function openRoomDetailsModal(matchId) {
  const match = state.matches.find((m) => m.id === matchId);
  const reg = state.myRegistrations[matchId];
  if (!match || !reg) return;

  const msUntilStart = Number(match.startTime || 0) - Date.now();
  const isAntiLeakLocked = getEffectiveMatchStatus(match) === "upcoming" && msUntilStart > 10 * 60 * 1000 && !state.isAdmin;

  document.getElementById("infoModalTitle").textContent = "রুম আইডি ও পাসওয়ার্ড";
  if (isAntiLeakLocked) {
    const minsLeft = Math.ceil(msUntilStart / 60000);
    document.getElementById("infoModalBody").innerHTML = `
      <p class="card-desc">ম্যাচ: <strong>${esc(match.title)}</strong> · আপনার স্লট: <strong>#${reg.slotNumber}</strong></p>
      <div class="room-box">
        <p style="margin:0;font-weight:700;color:#fbbf24;">অ্যান্টি-লিক প্রোটেকশন সক্রিয়</p>
        <p class="row-sub" style="margin:4px 0 0;">রুম লিক ঠেকাতে ম্যাচ শুরুর <strong>১০ মিনিট আগে</strong> Room ID ও Password আনলক হবে। এখন ম্যাচ শুরু হতে প্রায় <strong>${minsLeft} মিনিট</strong> বাকি।</p>
      </div>
    `;
    openModal("infoModal");
    return;
  }

  document.getElementById("infoModalBody").innerHTML = `<p>লোড হচ্ছে...</p>`;
  openModal("infoModal");

  try {
    const snap = await getDoc(doc(db, "matches", matchId, "private", "room"));
    const data = snap.exists() ? snap.data() : { roomId: "", roomPassword: "" };
    const rid = data.roomId || "এখনো প্রকাশ করা হয়নি";
    const rpass = data.roomPassword || "এখনো প্রকাশ করা হয়নি";

    document.getElementById("infoModalBody").innerHTML = `
      <p class="card-desc">ম্যাচ: <strong>${esc(match.title)}</strong> · আপনার স্লট: <strong>#${reg.slotNumber}</strong></p>
      <div class="room-box">
        <div class="room-row">
          <div><span class="pay-label">Room ID</span><strong class="pay-number tabular">${esc(rid)}</strong></div>
          ${data.roomId ? `<button type="button" class="btn btn-outline btn-xs" id="copyRidBtn">কপি</button>` : ""}
        </div>
        <div class="room-row">
          <div><span class="pay-label">Room Password</span><strong class="pay-number tabular">${esc(rpass)}</strong></div>
          ${data.roomPassword ? `<button type="button" class="btn btn-outline btn-xs" id="copyRpassBtn">কপি</button>` : ""}
        </div>
      </div>
      <p class="hint-text">ম্যাচ শুরুর ১০ মিনিট আগে Room ID ও Password এখানে আপডেট করা হয়। সঠিক স্লটে বসুন।</p>
    `;

    document.getElementById("copyRidBtn")?.addEventListener("click", () => copyText(data.roomId, "Room ID কপি হয়েছে!"));
    document.getElementById("copyRpassBtn")?.addEventListener("click", () => copyText(data.roomPassword, "Password কপি হয়েছে!"));
  } catch (err) {
    document.getElementById("infoModalBody").innerHTML = `<p>রুম তথ্য লোড করা যায়নি।</p>`;
  }
}

function openDisputeModal(matchId) {
  if (!state.user || !state.profile) return openAuthModal("login");
  const match = state.matches.find((m) => m.id === matchId);
  if (!match) return;

  document.getElementById("infoModalTitle").textContent = "চিটিং / নিয়ম ভঙ্গ রিপোর্ট করুন";
  document.getElementById("infoModalBody").innerHTML = `
    <p class="card-desc">ম্যাচ: <strong>${esc(match.title)}</strong> — সঠিক প্রমাণসহ রিপোর্ট দিলে অ্যাডমিন দ্রুত ব্যবস্থা নেবেন।</p>
    <form id="disputeSubmitForm" class="stack-form">
      <div class="form-group">
        <label for="dispIgn">অভিযুক্ত প্লেয়ারের IGN (ইন-গেম নাম)</label>
        <input id="dispIgn" type="text" required maxlength="60" placeholder="যেমন: HACKER_BD" />
      </div>
      <div class="form-group">
        <label for="dispType">অভিযোগের ধরন</label>
        <select id="dispType">
          <option value="Hacker / Aimbot">Hacker / Aimbot / Wallhack</option>
          <option value="Emulator Player">Emulator Player</option>
          <option value="Teaming">Teaming</option>
          <option value="Bug / Glitch Abuse">Bug / Glitch Abuse</option>
          <option value="Other">অন্যান্য</option>
        </select>
      </div>
      <div class="form-group">
        <label for="dispProof">প্রমাণের লিংক (Screenshot / Video URL - ঐচ্ছিক)</label>
        <input id="dispProof" type="url" placeholder="https://..." />
      </div>
      <div class="form-group">
        <label for="dispDetails">বিস্তারিত বিবরণ</label>
        <textarea id="dispDetails" required placeholder="কীভাবে নিয়ম ভঙ্গ করেছে তা লিখুন..."></textarea>
      </div>
      <button type="submit" class="btn btn-danger btn-full">রিপোর্ট সাবমিট করুন</button>
    </form>
  `;
  openModal("infoModal");

  document.getElementById("disputeSubmitForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const suspectedIgn = document.getElementById("dispIgn").value.trim().slice(0, 60);
    const violationType = document.getElementById("dispType").value;
    const rawProofUrl = document.getElementById("dispProof").value.trim();
    const proofUrl = normalizeBannerUrl(rawProofUrl).slice(0, 300);
    const details = document.getElementById("dispDetails").value.trim();
    if (!suspectedIgn) return;
    if (rawProofUrl && !proofUrl) {
      return showToast("সঠিক প্রমাণ লিংক দিন (https://...)।", "warning");
    }

    if (submitBtn) submitBtn.disabled = true;
    try {
      const dispId = `disp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await setDoc(doc(db, "disputes", dispId), {
        id: dispId,
        uid: state.user.uid,
        userNumericId: state.profile.numericId,
        userName: state.profile.name,
        matchId: match.id,
        matchTitle: match.title,
        suspectedIgn,
        violationType,
        proofUrl,
        details,
        status: "open",
        adminNote: "",
        createdAtMs: Date.now(),
        createdAt: serverTimestamp()
      });
      closeModal("infoModal");
      showToast("আপনার রিপোর্ট অ্যাডমিনের কাছে পাঠানো হয়েছে!", "success");
    } catch (err) {
      showToast("রিপোর্ট পাঠাতে সমস্যা হয়েছে: " + err.message, "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

// ============================================================================
// Wallet Actions (Deposit, Withdraw, Daily Bonus, Refer, Promo)
// ============================================================================
function formatTime12HrBD(hhmm) {
  const parts = String(hhmm || "00:00").split(":");
  const hRaw = Number(parts[0]);
  const mRaw = Number(parts[1] || 0);
  const h = Number.isFinite(hRaw) ? ((hRaw % 24) + 24) % 24 : 0;
  const m = Number.isFinite(mRaw) ? Math.max(0, Math.min(59, mRaw)) : 0;

  let period = "রাত";
  if (h >= 4 && h < 6) period = "ভোর";
  else if (h >= 6 && h < 12) period = "সকাল";
  else if (h >= 12 && h < 15) period = "দুপুর";
  else if (h >= 15 && h < 18) period = "বিকাল";
  else if (h >= 18 && h < 20) period = "সন্ধ্যা";

  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${period} ${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} টা`;
}

function formatWithdrawWindowBD(startStr, endStr) {
  return `${formatTime12HrBD(startStr)} থেকে ${formatTime12HrBD(endStr)} পর্যন্ত`;
}

function getWithdrawEligibility() {
  const limits = state.appConfig.limits || DEFAULT_APP_CONFIG.limits;
  const maxPerDay = Number(limits.maxWithdrawPerDay ?? 2);
  const timeEnabled = Boolean(limits.withdrawTimeEnabled);
  const startStr = String(limits.withdrawStartTime || "09:00");
  const endStr = String(limits.withdrawEndTime || "22:00");
  const period = getBdPeriodInfo();

  const parseMin = (hhmm) => {
    const [h, m] = String(hhmm).split(":").map((x) => Number(x));
    if (Number.isNaN(h) || Number.isNaN(m)) return 0;
    return h * 60 + m;
  };

  const todayCount = (state.withdrawals || []).filter((w) => {
    if (w.status === "rejected") return false;
    const ms = Number(w.createdAtMs || 0);
    return ms > 0 && getBdPeriodInfo(ms).dateKey === period.dateKey;
  }).length;

  let timeAllowed = true;
  if (timeEnabled) {
    const startMin = parseMin(startStr);
    const endMin = parseMin(endStr);
    if (startMin <= endMin) {
      timeAllowed = period.minutesNow >= startMin && period.minutesNow <= endMin;
    } else {
      timeAllowed = period.minutesNow >= startMin || period.minutesNow <= endMin;
    }
  }

  const formattedWindow = formatWithdrawWindowBD(startStr, endStr);
  const limitAllowed = maxPerDay <= 0 || todayCount < maxPerDay;
  let blockReason = "";
  if (!timeAllowed) {
    blockReason = `এখন উইথড্র সময় বন্ধ রয়েছে। প্রতিদিন ${formattedWindow} (BD সময়) উইথড্র চালু থাকে।`;
  } else if (!limitAllowed) {
    blockReason = `আজকের দৈনিক উইথড্র লিমিট (${maxPerDay} বার) শেষ হয়ে গেছে। আগামীকাল আবার চেষ্টা করুন।`;
  }

  return {
    allowed: timeAllowed && limitAllowed,
    timeAllowed,
    limitAllowed,
    todayCount,
    maxPerDay,
    timeEnabled,
    startStr,
    endStr,
    formattedWindow,
    blockReason
  };
}

function renderWalletLimits() {
  const cfg = state.appConfig;
  const depM = cfg.paymentMethods[state.depositMethod] || { number: "01700000000", type: "Personal" };
  const labelMap = { bkash: "bKash", nagad: "Nagad", rocket: "Rocket" };

  const depLabel = document.getElementById("depositMethodLabel");
  const depNum = document.getElementById("depositAdminNumber");
  const depHint = document.getElementById("depositLimitHint");
  const wdHint = document.getElementById("withdrawLimitHint");
  const policyBox = document.getElementById("withdrawPolicyBox");
  const wdSubmitBtn = document.querySelector('#withdrawForm button[type="submit"]');

  if (depLabel) depLabel.textContent = `${labelMap[state.depositMethod]} ${depM.type || "Personal"} নম্বর`;
  if (depNum) depNum.textContent = depM.number || "01700000000";
  if (depHint) depHint.textContent = `সর্বনিম্ন ডিপোজিট ৳${cfg.limits.minDeposit} · সর্বোচ্চ ৳${cfg.limits.maxDeposit}`;
  if (wdHint) wdHint.textContent = `সর্বনিম্ন উইথড্র ৳${cfg.limits.minWithdraw} · সর্বোচ্চ ৳${cfg.limits.maxWithdraw} · শুধু Winning Balance থেকে`;

  if (policyBox) {
    const elig = getWithdrawEligibility();
    const limitTxt = elig.maxPerDay > 0 ? `আজকের উইথড্র: <strong>${elig.todayCount}/${elig.maxPerDay} বার</strong>` : "দৈনিক উইথড্র: সীমাহীন";
    const timeTxt = elig.timeEnabled
      ? `চালু থাকার সময়: <strong>${esc(elig.formattedWindow)}</strong>`
      : "সময়সীমা: <strong>২৪ ঘণ্টা খোলা</strong>";

    policyBox.classList.toggle("closed", !elig.allowed);
    policyBox.innerHTML = `
      <div>${limitTxt} · ${timeTxt}</div>
      ${elig.blockReason ? `<div><strong>⚠️ ${esc(elig.blockReason)}</strong></div>` : ""}
    `;
    if (wdSubmitBtn) wdSubmitBtn.disabled = !elig.allowed;
  }
}

function getCurrentMonthKey(ms = Date.now()) {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Dhaka",
      year: "numeric",
      month: "2-digit"
    }).formatToParts(new Date(ms));
    const y = parts.find((p) => p.type === "year")?.value || "2026";
    const m = parts.find((p) => p.type === "month")?.value || "01";
    return `${y}-${m}`;
  } catch {
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  }
}

function formatLbK(num) {
  const n = Math.max(0, Number(num || 0));
  if (n >= 1000) {
    return `৳${(n / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  }
  return `৳${Math.round(n)}`;
}

function formatLbFull(num) {
  const n = Math.max(0, Number(num || 0));
  return `৳${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

let _lastLbSyncSig = "";
function syncUserToLeaderboard(user, profile) {
  if (!user || !profile) return;
  const uid = user.uid;
  const name = String(profile.name || "Player").slice(0, 80);
  const ign = String(profile.ign || "").slice(0, 40);
  const username = String(profile.username || `player_${profile.numericId || ""}`).slice(0, 40);
  const photoURL = String(profile.photoURL || "").slice(0, 150000);
  const avatarId = String(profile.avatarId || "initial").slice(0, 24);
  const matchesPlayed = Number(profile.matchesPlayed || 0);
  const referralCode = String(profile.referralCode || (profile.numericId ? `BD${profile.numericId}` : "")).slice(0, 24);
  const referralCount = Math.max(0, Number(profile.referralCount || 0));
  const referralEarned = Math.max(0, Number(profile.referralEarned || 0));
  const sig = `${uid}|${name}|${ign}|${username}|${photoURL.length}|${avatarId}|${matchesPlayed}|${referralCode}|${referralCount}|${referralEarned}`;
  if (sig === _lastLbSyncSig) return;
  _lastLbSyncSig = sig;
  setDoc(
    doc(db, "leaderboard", uid),
    {
      uid,
      numericId: Number(profile.numericId || 0),
      name,
      ign,
      username,
      photoURL,
      avatarId,
      matchesPlayed,
      referralCode,
      referralCount,
      referralEarned
    },
    { merge: true }
  ).catch(() => {});
}

function renderWalletView() {
  const guestBox = document.getElementById("walletGuestPrompt");
  const authedBox = document.getElementById("walletAuthedContent");
  if (!state.user || !state.profile) {
    guestBox.classList.remove("hidden");
    authedBox.classList.add("hidden");
    return;
  }
  guestBox.classList.add("hidden");
  authedBox.classList.remove("hidden");

  const dep = Number(state.profile.depositBalance || 0);
  const win = Number(state.profile.winningBalance || 0);
  document.getElementById("walletDepositBal").textContent = dep;
  document.getElementById("walletWinningBal").textContent = win;
  document.getElementById("walletTotalBal").textContent = dep + win;
  document.getElementById("walletTotalEarned").textContent = Number(state.profile.totalEarned || 0);

  renderWalletLimits();
  renderWalletHistory();
}

function renderDiamondStore() {
  const guestBanner = document.getElementById("topupGuestBanner");
  if (guestBanner) guestBanner.classList.toggle("hidden", Boolean(state.user && state.profile));

  const grid = document.getElementById("diamondPackagesGrid");
  const pkgInput = document.getElementById("selectedDiamondPkgId");
  const submitBtn = document.getElementById("submitTopupBtn");
  const topupForm = document.getElementById("diamondTopupForm");
  const ordersList = document.getElementById("myTopupOrdersList");
  if (!grid || !pkgInput || !submitBtn) return;

  const isTopupEnabled = state.appConfig?.topupEnabled !== false;
  if (!isTopupEnabled) {
    if (topupForm) topupForm.classList.add("hidden");
    pkgInput.value = "";
    submitBtn.disabled = true;
    grid.innerHTML = `
      <div class="diamond-unavailable-box">
        <span class="diamond-unavailable-badge">NOT AVAILABLE</span>
        <h4>ডায়মন্ড টপ-আপ বর্তমানে বন্ধ রয়েছে</h4>
        <p>এই মুহূর্তে ডায়মন্ড ও মেম্বারশিপ টপ-আপ সেবা সাময়িকভাবে বন্ধ (Not Available) আছে। পুনরায় চালু হলে এখান থেকেই অর্ডার করতে পারবেন।</p>
      </div>
    `;
  } else {
    if (topupForm) topupForm.classList.remove("hidden");
    const pkgs = Array.isArray(state.appConfig?.diamondPackages)
      ? state.appConfig.diamondPackages
      : DEFAULT_APP_CONFIG.diamondPackages;

    if (!pkgs.length) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1 / -1;">বর্তমানে কোনো ডায়মন্ড অফার যুক্ত করা নেই।</div>`;
    } else {
      grid.innerHTML = pkgs
        .map(
          (pkg) => `
          <button type="button" class="diamond-pkg-card ${state.selectedDiamondPkgId === pkg.id ? "active" : ""}" data-pick-pkg="${esc(pkg.id)}">
            <span class="diamond-pkg-title">${esc(pkg.name)}</span>
            <span class="diamond-pkg-price tabular">৳${Number(pkg.price)}</span>
            ${pkg.badge ? `<span class="row-sub" style="color:#fbbf24;">${esc(pkg.badge)}</span>` : ""}
          </button>`
        )
        .join("");
    }

    const selectedPkg = pkgs.find((p) => p.id === state.selectedDiamondPkgId);
    pkgInput.value = selectedPkg ? selectedPkg.id : "";
    if (selectedPkg) {
      submitBtn.disabled = false;
      submitBtn.textContent = `অর্ডার করুন: ${selectedPkg.name} (৳${selectedPkg.price})`;
    } else {
      submitBtn.disabled = true;
      submitBtn.textContent = "প্যাকেজ সিলেক্ট করুন";
    }
  }

  if (ordersList) {
    if (!state.user || !state.profile) {
      ordersList.innerHTML = `<div class="empty-state">আপনার টপ-আপ অর্ডার হিস্ট্রি দেখতে লগইন করুন।</div>`;
    } else {
      const diamondOrders = state.myTopupOrders.filter(
        (o) => !String(o.packageId || "").startsWith("shop_") && o.orderType !== "shop"
      );
      if (!diamondOrders.length) {
        ordersList.innerHTML = `<div class="empty-state">এখনো কোনো ডায়মন্ড টপ-আপ অর্ডার নেই।</div>`;
      } else {
        ordersList.innerHTML = diamondOrders
          .map(
            (o) => `
            <div class="history-row">
              <div>
                <p class="row-title">${esc(o.packageName)}</p>
                <p class="row-sub">FF UID: ${esc(o.playerUid)}${o.adminNote ? ` · ${esc(o.adminNote)}` : ""}</p>
              </div>
              <div style="text-align:right">
                <strong class="tabular">৳${o.price}</strong><br/>
                <span class="status-label status-${o.status === "completed" ? "approved" : esc(o.status)}">${esc(o.status)}</span>
              </div>
            </div>`
          )
          .join("");
      }
    }
  }
}

function renderShopStore() {
  const guestBanner = document.getElementById("shopGuestBanner");
  if (guestBanner) guestBanner.classList.toggle("hidden", Boolean(state.user && state.profile));

  const grid = document.getElementById("shopProductsGrid");
  const prodInput = document.getElementById("selectedShopProdId");
  const submitBtn = document.getElementById("submitShopBtn");
  const shopForm = document.getElementById("shopOrderForm");
  const ordersList = document.getElementById("myShopOrdersList");
  if (!grid || !prodInput || !submitBtn) return;

  const isShopEnabled = state.appConfig?.shopEnabled !== false;
  if (!isShopEnabled) {
    if (shopForm) shopForm.classList.add("hidden");
    prodInput.value = "";
    submitBtn.disabled = true;
    grid.innerHTML = `
      <div class="diamond-unavailable-box">
        <span class="diamond-unavailable-badge">NOT AVAILABLE</span>
        <h4>শপ বর্তমানে বন্ধ রয়েছে</h4>
        <p>এই মুহূর্তে গেমিং প্রোডাক্ট শপ সাময়িকভাবে বন্ধ (Not Available) আছে। পুনরায় চালু হলে এখান থেকেই অর্ডার করতে পারবেন।</p>
      </div>
    `;
  } else {
    if (shopForm) shopForm.classList.remove("hidden");
    const prods = Array.isArray(state.appConfig?.shopProducts)
      ? state.appConfig.shopProducts
      : DEFAULT_APP_CONFIG.shopProducts;

    if (!prods.length) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1 / -1;">বর্তমানে কোনো শপ প্রোডাক্ট যুক্ত করা নেই।</div>`;
    } else {
      grid.innerHTML = prods
        .map(
          (prod) => `
          <button type="button" class="diamond-pkg-card ${state.selectedShopProdId === prod.id ? "active" : ""}" data-pick-shop="${esc(prod.id)}">
            <span class="diamond-pkg-title">${esc(prod.name)}</span>
            ${prod.desc ? `<span class="row-sub">${esc(prod.desc)}</span>` : ""}
            <span class="diamond-pkg-price tabular">৳${Number(prod.price)}</span>
            ${prod.badge ? `<span class="row-sub" style="color:#fbbf24;">${esc(prod.badge)}</span>` : ""}
          </button>`
        )
        .join("");
    }

    const selectedProd = prods.find((p) => p.id === state.selectedShopProdId);
    prodInput.value = selectedProd ? selectedProd.id : "";
    if (selectedProd) {
      submitBtn.disabled = false;
      submitBtn.textContent = `অর্ডার করুন: ${selectedProd.name} (৳${selectedProd.price})`;
    } else {
      submitBtn.disabled = true;
      submitBtn.textContent = "প্রোডাক্ট সিলেক্ট করুন";
    }
  }

  if (ordersList) {
    if (!state.user || !state.profile) {
      ordersList.innerHTML = `<div class="empty-state">আপনার শপ অর্ডার হিস্ট্রি দেখতে লগইন করুন।</div>`;
    } else {
      const shopOrders = state.myTopupOrders.filter(
        (o) => o.orderType === "shop" || String(o.packageId || "").startsWith("shop_")
      );
      if (!shopOrders.length) {
        ordersList.innerHTML = `<div class="empty-state">এখনো কোনো শপ অর্ডার নেই।</div>`;
      } else {
        ordersList.innerHTML = shopOrders
          .map(
            (o) => `
            <div class="history-row">
              <div>
                <p class="row-title">${esc(o.packageName)}</p>
                <p class="row-sub">FF UID: ${esc(o.playerUid)}${o.adminNote ? ` · ${esc(o.adminNote)}` : ""}</p>
              </div>
              <div style="text-align:right">
                <strong class="tabular">৳${o.price}</strong><br/>
                <span class="status-label status-${o.status === "completed" ? "approved" : esc(o.status)}">${esc(o.status)}</span>
              </div>
            </div>`
          )
          .join("");
      }
    }
  }
}

function renderWalletHistory() {
  const container = document.getElementById("walletHistoryList");
  if (!container) return;

  const nowMs = Date.now();
  let items = [];
  if (state.historyFilter === "deposits") {
    items = state.deposits
      .filter((d) => {
        if (d.status === "pending") return true;
        const ts = getRetentionDocTimeMs(d);
        return !ts || nowMs - ts < RETENTION_7D_MS;
      })
      .map((d) => ({
        title: `ডিপোজিট (${d.method.toUpperCase()}) · ${d.trxId}`,
        sub: `${d.senderPhone}${d.rejectReason ? ` · কারণ: ${d.rejectReason}` : ""}`,
        amount: `+৳${d.amount}`,
        status: d.status
      }));
  } else if (state.historyFilter === "withdrawals") {
    items = state.withdrawals
      .filter((w) => {
        if (w.status === "pending") return true;
        const ts = getRetentionDocTimeMs(w);
        return !ts || nowMs - ts < RETENTION_7D_MS;
      })
      .map((w) => ({
        title: w.accountType ? `উইথড্র (${w.method.toUpperCase()} - ${w.accountType})` : `উইথড্র (${w.method.toUpperCase()})`,
        sub: `${w.phone}${w.rejectReason ? ` · কারণ: ${w.rejectReason}` : ""}`,
        amount: `-৳${w.amount}`,
        status: w.status
      }));
  } else if (state.historyFilter === "topups") {
    items = state.myTopupOrders.map((o) => {
      const isShop = o.orderType === "shop" || String(o.packageId || "").startsWith("shop_");
      return {
        title: `${isShop ? "শপ" : "টপ-আপ"} · ${o.packageName}`,
        sub: `Player UID: ${o.playerUid}${o.adminNote ? ` · ${o.adminNote}` : ""}`,
        amount: `-৳${o.price}`,
        status: o.status === "completed" ? "approved" : o.status
      };
    });
  } else {
    items = state.transactions
      .filter((t) => !isTxExpired(t, nowMs))
      .map((t) => ({
        title: t.title,
        sub: t.description || "",
        amount: `${t.amount >= 0 ? "+" : ""}৳${t.amount}`,
        status: t.amount >= 0 ? "approved" : "pending"
      }));
  }

  if (!items.length) {
    container.innerHTML = `<div class="empty-state">কোনো হিস্ট্রি পাওয়া যায়নি।</div>`;
    return;
  }

  container.innerHTML = items
    .map(
      (i) => `
      <div class="history-row">
        <div>
          <p class="row-title">${esc(i.title)}</p>
          <p class="row-sub">${esc(i.sub)}</p>
        </div>
        <div style="text-align:right">
          <strong class="tabular">${esc(i.amount)}</strong><br/>
          <span class="status-label status-${esc(i.status)}">${esc(i.status)}</span>
        </div>
      </div>`
    )
    .join("");
}

let dailyClaimInFlight = false;
async function claimDailyBonus() {
  if (!state.user || !state.profile) return openAuthModal("login");
  if (requireVerifiedPhone(() => claimDailyBonus())) return;
  if (state.profile.banned) return showToast("আপনার অ্যাকাউন্ট ব্যান অবস্থায় রয়েছে।", "error");
  if (dailyClaimInFlight) return;
  const limits = state.appConfig.limits || DEFAULT_APP_CONFIG.limits;
  if (limits.dailyBonusEnabled === false) {
    return showToast("বর্তমানে ডেইলি বোনাস বন্ধ রয়েছে।", "warning");
  }
  const cooldownHours = Math.min(48, Math.max(1, Number(limits.dailyBonusCooldownHours ?? 20)));
  const cooldownMs = cooldownHours * 3600 * 1000;
  const lastLocal = Number(state.profile.lastDailyClaim || 0);
  if (Date.now() - lastLocal < cooldownMs) {
    const remHrs = Math.ceil((cooldownMs - (Date.now() - lastLocal)) / 3600000);
    return showToast(`আজকের ডেইলি বোনাস নেওয়া হয়েছে! আবার ${remHrs} ঘণ্টা পর ক্লেইম করতে পারবেন।`, "warning");
  }
  const amount = Math.min(1000, Math.max(0, Number(limits.dailyBonusAmount ?? 5)));
  if (amount <= 0) {
    return showToast("বর্তমানে ডেইলি বোনাসের পরিমাণ ৳০ নির্ধারিত রয়েছে।", "warning");
  }
  dailyClaimInFlight = true;
  try {
    await runTransaction(db, async (tx) => {
      const uRef = doc(db, "users", state.user.uid);
      const uSnap = await tx.get(uRef);
      if (!uSnap.exists()) throw new Error("ইউজার প্রোফাইল পাওয়া যায়নি।");
      const uData = uSnap.data();
      if (uData.banned === true) throw new Error("আপনার অ্যাকাউন্ট ব্যান অবস্থায় রয়েছে।");
      const lastServer = Number(uData.lastDailyClaim || 0);
      if (Date.now() - lastServer < cooldownMs) {
        const remHrs = Math.max(1, Math.ceil((cooldownMs - (Date.now() - lastServer)) / 3600000));
        throw new Error(`আজকের ডেইলি বোনাস নেওয়া হয়েছে! আবার ${remHrs} ঘণ্টা পর ক্লেইম করতে পারবেন।`);
      }
      const nowMs = Date.now();
      tx.update(uRef, {
        depositBalance: Number(uData.depositBalance || 0) + amount,
        lastDailyClaim: nowMs,
        updatedAt: serverTimestamp()
      });
      const txId = `tx_daily_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
      tx.set(doc(db, "transactions", txId), {
        id: txId,
        uid: state.user.uid,
        type: "daily_bonus",
        amount,
        title: "ডেইলি বোনাস ক্লেইম",
        description: `৳${amount} গেম ব্যালেন্সে যোগ হয়েছে`,
        balanceType: "deposit",
        createdAtMs: nowMs,
        createdAt: serverTimestamp()
      });
    });
    playUiSound("deposit");
    showToast(`ডেইলি বোনাস ৳${amount} যোগ হয়েছে!`, "success");
  } catch (err) {
    showToast(err.message || "বোনাস ক্লেইম ব্যর্থ হয়েছে।", "error");
  } finally {
    dailyClaimInFlight = false;
  }
}

let referInFlight = false;
async function verifyReferralCodeExists(cleanCode) {
  const inCache = [...(state.leaderboard || []), ...(state.referralLeaderboard || [])].some(
    (u) =>
      String(u.referralCode || "").toUpperCase() === cleanCode ||
      (u.numericId && `BD${u.numericId}` === cleanCode)
  );
  if (inCache) return true;
  try {
    const q1 = await getDocs(query(collection(db, "leaderboard"), where("referralCode", "==", cleanCode), limit(1)));
    if (!q1.empty) return true;
    const m = /^BD(\d+)$/.exec(cleanCode);
    if (m) {
      const q2 = await getDocs(query(collection(db, "leaderboard"), where("numericId", "==", Number(m[1])), limit(1)));
      if (!q2.empty) return true;
    }
  } catch {
    return true;
  }
  return false;
}

async function applyReferralCode(code, silent = false) {
  if (!state.user || !state.profile) return false;
  if (referInFlight) return false;
  if (state.profile.referredBy) {
    if (!silent) showToast("আপনি ইতিমধ্যে একটি রেফার কোড ব্যবহার করেছেন।", "warning");
    return false;
  }
  const cleanCode = String(code || "").trim().toUpperCase().replace(/[^A-Z0-9_\-]/g, "").slice(0, 24);
  const ownCode = String(state.profile.referralCode || `BD${state.profile.numericId || ""}`).toUpperCase();
  if (!cleanCode || cleanCode.length < 3 || cleanCode === ownCode) {
    if (!silent) showToast("সঠিক রেফার কোড দিন (নিজের কোড ব্যবহার করা যাবে না)।", "error");
    return false;
  }
  referInFlight = true;
  try {
    const existsCode = await verifyReferralCodeExists(cleanCode);
    if (!existsCode) {
      if (!silent) showToast("এই রেফার কোডটি সঠিক নয় বা কোনো প্লেয়ারের সাথে মিলছে না।", "error");
      return false;
    }
    const bonus = Math.min(500, Math.max(0, Number(state.appConfig.limits.referralBonusAmount ?? 15)));
    await runTransaction(db, async (tx) => {
      const uRef = doc(db, "users", state.user.uid);
      const evRef = doc(db, "referral_events", state.user.uid);
      const [uSnap, evSnap] = await Promise.all([tx.get(uRef), tx.get(evRef)]);
      if (!uSnap.exists()) throw new Error("ইউজার প্রোফাইল পাওয়া যায়নি।");
      const uData = uSnap.data();
      if (uData.referredBy || evSnap.exists()) {
        throw new Error("আপনি ইতিমধ্যে একটি রেফার কোড ব্যবহার করেছেন।");
      }
      if (cleanCode === uData.referralCode) {
        throw new Error("নিজের রেফার কোড ব্যবহার করা যাবে না।");
      }
      const nowMs = Date.now();
      tx.update(uRef, {
        referredBy: cleanCode,
        depositBalance: Number(uData.depositBalance || 0) + bonus,
        updatedAt: serverTimestamp()
      });
      const txId = `tx_ref_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
      tx.set(doc(db, "transactions", txId), {
        id: txId,
        uid: state.user.uid,
        type: "referral_bonus",
        amount: bonus,
        title: `রেফার বোনাস (${cleanCode})`,
        description: `৳${bonus} গেম ব্যালেন্সে যোগ হয়েছে`,
        balanceType: "deposit",
        createdAtMs: nowMs,
        createdAt: serverTimestamp()
      });
      tx.set(evRef, {
        id: state.user.uid,
        refereeUid: state.user.uid,
        referrerCode: cleanCode,
        bonusAmount: bonus,
        claimedByReferrer: false,
        createdAtMs: nowMs,
        createdAt: serverTimestamp()
      });
    });
    localStorage.removeItem("bd_pending_ref");
    state.profile = { ...state.profile, referredBy: cleanCode, depositBalance: Number(state.profile.depositBalance || 0) + bonus };
    renderAll();
    if (!silent) {
      playUiSound("deposit");
      showToast(`রেফার কোড সফল! ৳${bonus} বোনাস পেয়েছেন!`, "success");
    }
    return true;
  } catch (err) {
    if (!silent) showToast(err.message || "রেফার কোড প্রয়োগ করা যায়নি।", "error");
    return false;
  } finally {
    referInFlight = false;
  }
}

const referrerClaimInFlight = new Set();
let referrerSyncRunning = false;
async function syncUnclaimedReferrerRewards() {
  if (!state.user || !state.profile || state.profile.banned || referrerSyncRunning) return;
  const myRefCode = String(state.profile.referralCode || "").trim();
  if (!myRefCode) return;
  const pendingEvents = (state.referralEvents || []).filter(
    (ev) =>
      ev &&
      ev.id &&
      ev.claimedByReferrer !== true &&
      ev.refereeUid !== state.user.uid &&
      !referrerClaimInFlight.has(ev.id)
  );
  if (!pendingEvents.length) return;

  referrerSyncRunning = true;
  let totalCredited = 0;
  try {
    for (const ev of pendingEvents) {
      referrerClaimInFlight.add(ev.id);
      try {
        const creditedAmt = await runTransaction(db, async (tx) => {
          const uRef = doc(db, "users", state.user.uid);
          const evRef = doc(db, "referral_events", ev.id);
          const [uSnap, evSnap] = await Promise.all([tx.get(uRef), tx.get(evRef)]);
          if (!uSnap.exists() || !evSnap.exists()) return 0;
          const uData = uSnap.data();
          const evData = evSnap.data();
          if (
            uData.banned === true ||
            evData.claimedByReferrer === true ||
            evData.referrerCode !== uData.referralCode ||
            ev.id === state.user.uid
          ) {
            return 0;
          }
          const bonus = Math.min(500, Math.max(0, Number(evData.bonusAmount ?? state.appConfig.limits?.referralBonusAmount ?? 15)));
          const nowMs = Date.now();
          const nextRefCount = Number(uData.referralCount || 0) + 1;
          const nextRefEarned = Number(uData.referralEarned || 0) + bonus;
          tx.update(evRef, {
            claimedByReferrer: true,
            claimedAtMs: nowMs
          });
          tx.update(uRef, {
            depositBalance: Number(uData.depositBalance || 0) + bonus,
            referralCount: nextRefCount,
            referralEarned: nextRefEarned,
            lastReferralClaimUid: ev.id,
            updatedAt: serverTimestamp()
          });
          if (bonus > 0) {
            const txId = `tx_refwin_${nowMs}_${ev.id.slice(0, 6)}`;
            tx.set(doc(db, "transactions", txId), {
              id: txId,
              uid: state.user.uid,
              type: "referral_reward",
              amount: bonus,
              title: "বন্ধু রেফার রিওয়ার্ড",
              description: `একজন বন্ধু আপনার রেফার কোড ব্যবহার করেছেন (+৳${bonus})`,
              balanceType: "deposit",
              createdAtMs: nowMs,
              createdAt: serverTimestamp()
            });
          }
          return bonus;
        });
        if (creditedAmt > 0) {
          totalCredited += creditedAmt;
        }
      } catch (err) {
        console.warn("Referrer reward claim skipped:", err?.message || err);
      }
    }
    if (totalCredited > 0) {
      playUiSound("deposit");
      showToast(`নতুন রেফার সফল! ৳${totalCredited} বোনাস আপনার ব্যালেন্সে যোগ হয়েছে!`, "success");
    }
  } finally {
    referrerSyncRunning = false;
  }
}

function setupWalletForms() {
  document.querySelectorAll("[data-wallet-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.walletTab = btn.dataset.walletTab;
      document.querySelectorAll("[data-wallet-tab]").forEach((b) => b.classList.toggle("active", b === btn));
      document.querySelectorAll(".wallet-panel").forEach((p) => p.classList.toggle("active", p.id === `wallet-tab-${state.walletTab}`));
    });
  });

  document.querySelectorAll("#depositMethodSelector .method-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.depositMethod = btn.dataset.method;
      document.querySelectorAll("#depositMethodSelector .method-btn").forEach((b) => b.classList.toggle("active", b === btn));
      renderWalletLimits();
    });
  });

  document.querySelectorAll("#withdrawMethodSelector .method-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.withdrawMethod = btn.dataset.method;
      document.querySelectorAll("#withdrawMethodSelector .method-btn").forEach((b) => b.classList.toggle("active", b === btn));
    });
  });

  document.getElementById("copyDepositNumBtn").addEventListener("click", () => {
    const num = document.getElementById("depositAdminNumber").textContent;
    copyText(num, "পেমেন্ট নম্বর কপি হয়েছে!");
  });

  document.querySelectorAll("[data-history-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.historyFilter = btn.dataset.historyFilter;
      document.querySelectorAll("[data-history-filter]").forEach((b) => b.classList.toggle("active", b === btn));
      renderWalletHistory();
    });
  });

  // Diamond Package Selector & Order Form
  document.getElementById("diamondPackagesGrid")?.addEventListener("click", (e) => {
    const card = e.target.closest("[data-pick-pkg]");
    if (!card) return;
    state.selectedDiamondPkgId = card.dataset.pickPkg;
    renderDiamondStore();
  });

  document.getElementById("diamondTopupForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.user || !state.profile) return openAuthModal("login");
    if (requireVerifiedPhone()) return;
    if (state.profile.banned) return showToast("আপনার অ্যাকাউন্ট ব্যান অবস্থায় রয়েছে।", "error");
    if (state.appConfig?.topupEnabled === false) {
      return showToast("ডায়মন্ড শপ বর্তমানে বন্ধ রয়েছে (Not Available)।", "warning");
    }
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const pkgs = Array.isArray(state.appConfig?.diamondPackages)
      ? state.appConfig.diamondPackages
      : DEFAULT_APP_CONFIG.diamondPackages;
    const pkg = pkgs.find((p) => p.id === state.selectedDiamondPkgId);
    if (!pkg) return showToast("অনুগ্রহ করে একটি ডায়মন্ড প্যাকেজ সিলেক্ট করুন।", "warning");

    const playerUid = document.getElementById("topupPlayerUid").value.trim();
    if (playerUid.length < 4 || playerUid.length > 30) {
      return showToast("সঠিক Free Fire Player UID লিখুন।", "error");
    }

    const totalBal = Number(state.profile.depositBalance || 0) + Number(state.profile.winningBalance || 0);
    if (totalBal < pkg.price) {
      return showToast("পর্যাপ্ত ওয়ালেট ব্যালেন্স নেই! অনুগ্রহ করে ডিপোজিট করুন।", "error");
    }

    if (submitBtn) submitBtn.disabled = true;
    try {
      const orderId = `topup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await runTransaction(db, async (tx) => {
        const uRef = doc(db, "users", state.user.uid);
        const uSnap = await tx.get(uRef);
        const uData = uSnap.data();
        let depBal = Number(uData.depositBalance || 0);
        let winBal = Number(uData.winningBalance || 0);
        if (depBal + winBal < pkg.price) throw new Error("পর্যাপ্ত ব্যালেন্স নেই!");

        if (depBal >= pkg.price) {
          depBal -= pkg.price;
        } else {
          const rem = pkg.price - depBal;
          depBal = 0;
          winBal -= rem;
        }

        tx.update(uRef, {
          depositBalance: depBal,
          winningBalance: winBal,
          updatedAt: serverTimestamp()
        });

        tx.set(doc(db, "topup_orders", orderId), {
          id: orderId,
          uid: state.user.uid,
          userNumericId: uData.numericId,
          userName: uData.name,
          playerUid,
          packageId: pkg.id,
          packageName: pkg.name,
          diamonds: Number(pkg.diamonds || 0),
          price: Number(pkg.price),
          status: "pending",
          adminNote: "",
          createdAtMs: Date.now(),
          createdAt: serverTimestamp()
        });

        const txId = `tx_topup_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
        tx.set(doc(db, "transactions", txId), {
          id: txId,
          uid: state.user.uid,
          type: "topup",
          amount: -Number(pkg.price),
          title: `ডায়মন্ড শপ: ${pkg.name}`,
          description: `Player UID: ${playerUid}`,
          balanceType: "deposit",
          createdAtMs: Date.now(),
          createdAt: serverTimestamp()
        });
      });

      e.target.reset();
      state.selectedDiamondPkgId = "";
      renderDiamondStore();
      showToast(`${pkg.name} অর্ডার সফল হয়েছে! অ্যাডমিন ডেলিভারি কনফার্ম করবেন।`, "success");
    } catch (err) {
      showToast(err.message || "ডায়মন্ড অর্ডার ব্যর্থ হয়েছে।", "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  // Shop Product Selector & Order Form
  document.getElementById("shopProductsGrid")?.addEventListener("click", (e) => {
    const card = e.target.closest("[data-pick-shop]");
    if (!card) return;
    state.selectedShopProdId = card.dataset.pickShop;
    renderShopStore();
  });

  document.getElementById("shopOrderForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.user || !state.profile) return openAuthModal("login");
    if (requireVerifiedPhone()) return;
    if (state.profile.banned) return showToast("আপনার অ্যাকাউন্ট ব্যান অবস্থায় রয়েছে।", "error");
    if (state.appConfig?.shopEnabled === false) {
      return showToast("শপ বর্তমানে বন্ধ রয়েছে (Not Available)।", "warning");
    }
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const prods = Array.isArray(state.appConfig?.shopProducts)
      ? state.appConfig.shopProducts
      : DEFAULT_APP_CONFIG.shopProducts;
    const prod = prods.find((p) => p.id === state.selectedShopProdId);
    if (!prod) return showToast("অনুগ্রহ করে একটি প্রোডাক্ট সিলেক্ট করুন।", "warning");

    const playerUid = document.getElementById("shopPlayerUid").value.trim();
    if (playerUid.length < 4 || playerUid.length > 30) {
      return showToast("সঠিক Free Fire Player UID লিখুন।", "error");
    }

    const totalBal = Number(state.profile.depositBalance || 0) + Number(state.profile.winningBalance || 0);
    if (totalBal < prod.price) {
      return showToast("পর্যাপ্ত ওয়ালেট ব্যালেন্স নেই! অনুগ্রহ করে ডিপোজিট করুন।", "error");
    }

    if (submitBtn) submitBtn.disabled = true;
    try {
      const orderId = `shop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await runTransaction(db, async (tx) => {
        const uRef = doc(db, "users", state.user.uid);
        const uSnap = await tx.get(uRef);
        const uData = uSnap.data();
        let depBal = Number(uData.depositBalance || 0);
        let winBal = Number(uData.winningBalance || 0);
        if (depBal + winBal < prod.price) throw new Error("পর্যাপ্ত ব্যালেন্স নেই!");

        if (depBal >= prod.price) {
          depBal -= prod.price;
        } else {
          const rem = prod.price - depBal;
          depBal = 0;
          winBal -= rem;
        }

        tx.update(uRef, {
          depositBalance: depBal,
          winningBalance: winBal,
          updatedAt: serverTimestamp()
        });

        tx.set(doc(db, "topup_orders", orderId), {
          id: orderId,
          uid: state.user.uid,
          userNumericId: uData.numericId,
          userName: uData.name,
          playerUid,
          orderType: "shop",
          packageId: `shop_${prod.id}`,
          packageName: String(prod.name || "Shop Product").slice(0, 80),
          diamonds: 0,
          price: Number(prod.price),
          status: "pending",
          adminNote: "",
          createdAtMs: Date.now(),
          createdAt: serverTimestamp()
        });

        const txId = `tx_shop_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
        tx.set(doc(db, "transactions", txId), {
          id: txId,
          uid: state.user.uid,
          type: "topup",
          amount: -Number(prod.price),
          title: `শপ অর্ডার: ${prod.name}`,
          description: `Player UID: ${playerUid}`,
          balanceType: "deposit",
          createdAtMs: Date.now(),
          createdAt: serverTimestamp()
        });
      });

      e.target.reset();
      state.selectedShopProdId = "";
      renderShopStore();
      showToast(`${prod.name} অর্ডার সফল হয়েছে! অ্যাডমিন ডেলিভারি কনফার্ম করবেন।`, "success");
    } catch (err) {
      showToast(err.message || "শপ অর্ডার ব্যর্থ হয়েছে।", "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  // Deposit Form
  document.getElementById("depositForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.user || !state.profile) return openAuthModal("login");
    if (requireVerifiedPhone()) return;
    if (state.profile.banned) return showToast("আপনার অ্যাকাউন্ট ব্যান অবস্থায় রয়েছে।", "error");
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const amount = Number(document.getElementById("depAmount").value);
    const senderPhone = document.getElementById("depSenderPhone").value.trim();
    const trxId = document.getElementById("depTrxId").value.trim().toUpperCase().slice(0, 60);
    const { minDeposit, maxDeposit } = state.appConfig.limits;

    if (!BD_PHONE_REGEX.test(senderPhone)) {
      return showToast("সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।", "error");
    }
    if (!Number.isFinite(amount) || amount < minDeposit || amount > maxDeposit) {
      return showToast(`ডিপোজিট ৳${minDeposit} থেকে ৳${maxDeposit}-এর মধ্যে হতে হবে।`, "warning");
    }
    const safeTrxSlug = trxId.replace(/[^A-Z0-9_\-]/g, "");
    if (trxId.length < 4 || safeTrxSlug.length < 4) {
      return showToast("সঠিক Transaction ID দিন (ইংরেজি অক্ষর ও সংখ্যা)।", "error");
    }

    const trxKey = `${state.depositMethod}_${safeTrxSlug}`;
    if (submitBtn) submitBtn.disabled = true;
    try {
      const usedSnap = await getDoc(doc(db, "used_trx", trxKey));
      if (usedSnap.exists()) {
        return showToast("এই Transaction ID-টি ইতিমধ্যে ব্যবহার করা হয়েছে!", "error");
      }

      const depId = `dep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const batch = writeBatch(db);
      batch.set(doc(db, "used_trx", trxKey), {
        uid: state.user.uid,
        trxId: safeTrxSlug,
        method: state.depositMethod,
        createdAt: serverTimestamp()
      });
      batch.set(doc(db, "deposits", depId), {
        id: depId,
        uid: state.user.uid,
        userNumericId: state.profile.numericId,
        userName: state.profile.name,
        userEmail: state.profile.email,
        method: state.depositMethod,
        senderPhone,
        trxId: safeTrxSlug,
        amount,
        status: "pending",
        rejectReason: "",
        createdAtMs: Date.now(),
        createdAt: serverTimestamp()
      });
      await batch.commit();
      e.target.reset();
      showToast("ডিপোজিট রিকোয়েস্ট সাবমিট হয়েছে! অ্যাডমিন অনুমোদনের পর ব্যালেন্স যোগ হবে।", "success");
    } catch (err) {
      showToast("ডিপোজিট সাবমিট ব্যর্থ হয়েছে: " + err.message, "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  // Withdraw Form
  document.getElementById("withdrawForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.user || !state.profile) return openAuthModal("login");
    if (requireVerifiedPhone()) return;
    if (state.profile.banned) return showToast("আপনার অ্যাকাউন্ট ব্যান অবস্থায় রয়েছে।", "error");
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const elig = getWithdrawEligibility();
    if (!elig.allowed) {
      return showToast(elig.blockReason || "এই মুহূর্তে উইথড্র চালু নেই।", "warning");
    }
    const phone = document.getElementById("wdPhone").value.trim();
    const amount = Number(document.getElementById("wdAmount").value);
    const { minWithdraw, maxWithdraw } = state.appConfig.limits;

    if (!BD_PHONE_REGEX.test(phone)) {
      return showToast("সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (013–019...)।", "error");
    }
    if (!Number.isFinite(amount) || amount < minWithdraw || amount > maxWithdraw) {
      return showToast(`উইথড্র ৳${minWithdraw} থেকে ৳${maxWithdraw}-এর মধ্যে হতে হবে।`, "warning");
    }
    if (Number(state.profile.winningBalance || 0) < amount) {
      return showToast("আপনার উইনিং ব্যালেন্সে পর্যাপ্ত টাকা নেই!", "error");
    }

    if (submitBtn) submitBtn.disabled = true;
    try {
      const wdId = `wd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await runTransaction(db, async (tx) => {
        const uRef = doc(db, "users", state.user.uid);
        const uSnap = await tx.get(uRef);
        const curWin = Number(uSnap.data().winningBalance || 0);
        if (curWin < amount) throw new Error("পর্যাপ্ত উইনিং ব্যালেন্স নেই!");

        tx.update(uRef, {
          winningBalance: curWin - amount,
          updatedAt: serverTimestamp()
        });
        tx.set(doc(db, "withdrawals", wdId), {
          id: wdId,
          uid: state.user.uid,
          userNumericId: state.profile.numericId,
          userName: state.profile.name,
          userEmail: state.profile.email,
          method: state.withdrawMethod,
          phone,
          amount,
          status: "pending",
          rejectReason: "",
          createdAtMs: Date.now(),
          createdAt: serverTimestamp()
        });
        const txId = `tx_wd_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
        tx.set(doc(db, "transactions", txId), {
          id: txId,
          uid: state.user.uid,
          type: "withdraw",
          amount: -amount,
          title: `উইথড্র রিকোয়েস্ট (${state.withdrawMethod.toUpperCase()})`,
          description: `${phone}`,
          balanceType: "winning",
          createdAtMs: Date.now(),
          createdAt: serverTimestamp()
        });
      });
      e.target.reset();
      showToast("উইথড্র রিকোয়েস্ট সফলভাবে পাঠানো হয়েছে!", "success");
    } catch (err) {
      showToast(err.message || "উইথড্র রিকোয়েস্ট ব্যর্থ হয়েছে।", "error");
    } finally {
      if (submitBtn) submitBtn.disabled = !getWithdrawEligibility().allowed;
    }
  });

  // Promo Redeem Form (Profile View)
  document.getElementById("promoForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.user || !state.profile) return openAuthModal("login");
    if (requireVerifiedPhone()) return;
    if (state.profile.banned) return showToast("আপনার অ্যাকাউন্ট ব্যান অবস্থায় রয়েছে।", "error");
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const code = document.getElementById("promoCodeInput").value.trim().toUpperCase();
    if (!/^[A-Z0-9_\-]{2,40}$/.test(code)) {
      return showToast("সঠিক প্রোমো কোড দিন (ইংরেজি অক্ষর ও সংখ্যা)।", "warning");
    }

    if (submitBtn) submitBtn.disabled = true;
    try {
      await runTransaction(db, async (tx) => {
        const claimId = `${state.user.uid}_${code}`;
        const pRef = doc(db, "promo_codes", code);
        const claimRef = doc(db, "promo_claims", claimId);
        const uRef = doc(db, "users", state.user.uid);
        const [pSnap, cSnap, uSnap] = await Promise.all([tx.get(pRef), tx.get(claimRef), tx.get(uRef)]);

        if (!uSnap.exists()) throw new Error("ইউজার প্রোফাইল পাওয়া যায়নি।");
        if (uSnap.data().banned === true) throw new Error("আপনার অ্যাকাউন্ট ব্যান অবস্থায় রয়েছে।");
        if (!pSnap.exists() || !pSnap.data().active) throw new Error("প্রোমো কোডটি সঠিক নয় বা মেয়াদ শেষ!");
        if (cSnap.exists()) throw new Error("আপনি ইতিমধ্যে এই প্রোমো কোড ব্যবহার করেছেন!");
        const pData = pSnap.data();
        if (pData.usedCount >= pData.maxUses) throw new Error("এই প্রোমো কোডের লিমিট শেষ হয়ে গেছে!");

        const bonus = Math.min(500, Math.max(0, Number(pData.amount || 0)));
        const nowMs = Date.now();
        tx.update(pRef, { usedCount: Number(pData.usedCount || 0) + 1 });
        tx.set(claimRef, { uid: state.user.uid, code, amount: bonus, createdAtMs: nowMs, createdAt: serverTimestamp() });
        tx.update(uRef, {
          depositBalance: Number(uSnap.data().depositBalance || 0) + bonus,
          lastPromoClaimId: claimId,
          updatedAt: serverTimestamp()
        });
        const txId = `tx_promo_${nowMs}_${Math.random().toString(36).slice(2, 5)}`;
        tx.set(doc(db, "transactions", txId), {
          id: txId,
          uid: state.user.uid,
          type: "promo",
          amount: bonus,
          title: `প্রোমো কোড: ${code}`,
          description: `৳${bonus} গেম ব্যালেন্সে যোগ হয়েছে`,
          balanceType: "deposit",
          createdAtMs: nowMs,
          createdAt: serverTimestamp()
        });
      });
      e.target.reset();
      showToast("প্রোমো কোড রিডিম সফল হয়েছে!", "success");
    } catch (err) {
      showToast(err.message || "প্রোমো কোড রিডিম ব্যর্থ হয়েছে।", "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

// ============================================================================
// Leaderboard & Profile Views
// ============================================================================
function renderLeaderboardView() {
  const podiumEl = document.getElementById("leaderboardPodium");
  const yourRankEl = document.getElementById("leaderboardYourRank");
  const countPill = document.getElementById("leaderboardCountPill");
  const listEl = document.getElementById("leaderboardList");
  if (!podiumEl || !yourRankEl || !listEl) return;

  const mode = state.lbMode === "lifetime" ? "lifetime" : "monthly";
  document.querySelectorAll("[data-lb-mode]").forEach((b) => {
    b.classList.toggle("active", b.dataset.lbMode === mode);
  });

  const lbByUid = new Map();
  state.leaderboard.forEach((u) => {
    if (u?.uid) lbByUid.set(u.uid, u);
  });
  state.monthlyLeaderboard.forEach((u) => {
    if (u?.uid && !lbByUid.has(u.uid)) lbByUid.set(u.uid, u);
  });

  const curMonth = getCurrentMonthKey();
  const thirtyDaysAgo = Date.now() - 30 * 86400000;
  let rankedList = [];

  if (mode === "lifetime") {
    rankedList = state.leaderboard
      .map((u) => ({
        uid: u.uid,
        numericId: u.numericId || 0,
        name: u.name || "Player",
        ign: u.ign || "",
        username: u.username || "",
        photoURL: u.photoURL || "",
        avatarId: u.avatarId || "initial",
        earned: Number(u.totalEarned || 0),
        wins: Number(u.totalWins || 0),
        matches: Number(u.matchesPlayed || 0),
        kills: Number(u.totalKills || 0)
      }))
      .sort((a, b) => b.earned - a.earned || b.wins - a.wins || b.kills - a.kills)
      .slice(0, 200);
  } else {
    const monthlyMap = new Map();
    const upsertMonthly = (uid, seed = {}) => {
      if (!uid) return null;
      if (!monthlyMap.has(uid)) {
        const base = lbByUid.get(uid) || {};
        monthlyMap.set(uid, {
          uid,
          numericId: seed.numericId || base.numericId || 0,
          name: seed.name || base.name || "Player",
          ign: seed.ign || base.ign || "",
          username: seed.username || base.username || "",
          photoURL: seed.photoURL || base.photoURL || "",
          avatarId: seed.avatarId || base.avatarId || "initial",
          earned: 0,
          wins: 0,
          matches: Number(seed.matches ?? base.matchesPlayed ?? 0),
          hasDocMonthly: false
        });
      }
      return monthlyMap.get(uid);
    };

    [...state.monthlyLeaderboard, ...state.leaderboard].forEach((u) => {
      if (!u?.uid) return;
      const isCurrentMonthDoc = u.monthlyKey === curMonth || Number(u.lastEarnedAtMs || 0) >= thirtyDaysAgo;
      const mEarned = Number(u.monthlyEarned || 0);
      if (isCurrentMonthDoc && mEarned > 0) {
        const entry = upsertMonthly(u.uid, u);
        if (!entry.hasDocMonthly || mEarned > entry.earned) {
          entry.earned = mEarned;
          entry.wins = Number(u.monthlyWins || 0);
          entry.matches = Number(u.monthlyMatches || u.matchesPlayed || entry.matches || 0);
          entry.hasDocMonthly = true;
        }
      }
    });

    // Aggregate recent 30-day match payouts for users without an explicit monthlyEarned entry yet
    state.matches.forEach((m) => {
      if (m.status !== "completed" || Number(m.startTime || 0) < thirtyDaysAgo) return;
      (m.results || []).forEach((r) => {
        const prize = Number(r.prize || 0);
        if (!r.uid || prize <= 0) return;
        const base = lbByUid.get(r.uid);
        if (base && base.monthlyKey === curMonth) return;
        const entry = upsertMonthly(r.uid, { name: r.teamName, ign: r.teamName });
        if (entry && !entry.hasDocMonthly) {
          entry.earned += prize;
          if (Number(r.rank || 0) === 1) entry.wins += 1;
          entry.matches = Math.max(entry.matches, 1);
        }
      });
    });

    // Aggregate recent 30-day custom challenge payouts
    state.customChallenges.forEach((c) => {
      const doneAt = Number(c.completedAtMs || c.resolvedAtMs || 0);
      const prize = Number(c.winnerPrize || 0);
      if (c.status !== "completed" || !c.winnerUid || prize <= 0 || doneAt < thirtyDaysAgo) return;
      const base = lbByUid.get(c.winnerUid);
      if (base && base.monthlyKey === curMonth) return;
      const entry = upsertMonthly(c.winnerUid, { name: c.winnerIgn, ign: c.winnerIgn });
      if (entry && !entry.hasDocMonthly) {
        entry.earned += prize;
        entry.wins += 1;
        entry.matches = Math.max(entry.matches, 1);
      }
    });

    rankedList = Array.from(monthlyMap.values())
      .filter((u) => u.earned > 0)
      .sort((a, b) => b.earned - a.earned || b.wins - a.wins || b.matches - a.matches)
      .slice(0, 100);
  }

  // Render Top 3 Podium (#2 left, #1 center, #3 right)
  if (!rankedList.length) {
    podiumEl.innerHTML = `<div class="empty-state" style="margin:0 6px 18px;">${mode === "monthly" ? "এই মাসে এখনো কোনো প্রাইজ মানি জয়ীর রেকর্ড নেই।" : "এখনো কোনো উইনার রেকর্ড নেই।"}</div>`;
  } else {
    const podiumOrder = [
      { rank: 2, item: rankedList[1] || null },
      { rank: 1, item: rankedList[0] || null },
      { rank: 3, item: rankedList[2] || null }
    ];
    podiumEl.innerHTML = `
      <div class="lb-podium-grid">
        ${podiumOrder
          .map(({ rank, item }) => {
            if (!item) {
              return `
                <div class="lb-podium-col rank-${rank}" style="opacity:0.45;">
                  <div class="lb-podium-avatar">-</div>
                  <p class="lb-podium-name">---</p>
                  <p class="lb-podium-amount tabular">৳0</p>
                  <div class="lb-podium-pedestal">${rank}</div>
                </div>
              `;
            }
            const displayName = item.ign || item.name || "Player";
            return `
              <div class="lb-podium-col rank-${rank}">
                <div class="lb-podium-avatar">${buildAvatarInnerHtml(item)}</div>
                <p class="lb-podium-name" title="${esc(displayName)}">${esc(displayName)}</p>
                <p class="lb-podium-amount tabular">${formatLbK(item.earned)}</p>
                <div class="lb-podium-pedestal">${rank}</div>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  }

  // Render Your Rank Card
  if (state.user && state.profile) {
    const p = state.profile;
    const myIdx = rankedList.findIndex((u) => u.uid === state.user.uid);
    const myEntry = myIdx >= 0 ? rankedList[myIdx] : null;
    const myEarned = myEntry
      ? myEntry.earned
      : mode === "lifetime"
        ? Number(p.totalEarned || 0)
        : p.monthlyKey === curMonth
          ? Number(p.monthlyEarned || 0)
          : 0;
    const myMatches = myEntry ? myEntry.matches : Number(p.matchesPlayed || 0);
    const myWins = myEntry
      ? myEntry.wins
      : mode === "lifetime"
        ? Number(p.totalWins || 0)
        : p.monthlyKey === curMonth
          ? Number(p.monthlyWins || 0)
          : 0;

    yourRankEl.innerHTML = `
      <div class="lb-your-left">
        <div class="lb-your-avatar">${buildAvatarInnerHtml(p)}</div>
        <div class="lb-your-meta">
          <span class="lb-your-label">Your rank${mode === "monthly" ? " · Monthly" : " · Lifetime"}</span>
          <strong class="lb-your-status tabular">${myIdx >= 0 ? `#${myIdx + 1}` : "Not ranked yet"}</strong>
          <p class="lb-your-sub">${myIdx >= 0 ? `${esc(p.ign || p.name || "Player")} · Top ${mode === "monthly" ? "100" : "200"}` : "Win a prize in any match to join the leaderboard."}</p>
        </div>
      </div>
      <div class="lb-your-right">
        <strong class="lb-your-won tabular">${formatLbFull(myEarned)}</strong>
        <span class="lb-your-won-sub">Total won</span>
        <div class="lb-your-pills">
          <span class="lb-mini-pill tabular">${myMatches} matches</span>
          <span class="lb-mini-pill tabular">${myWins} wins</span>
        </div>
      </div>
    `;
  } else {
    yourRankEl.innerHTML = `
      <div class="lb-your-left">
        <div class="lb-your-avatar">?</div>
        <div class="lb-your-meta">
          <span class="lb-your-label">Your rank</span>
          <strong class="lb-your-status">Not ranked yet</strong>
          <p class="lb-your-sub">নিজের র‍্যাংক দেখতে BooyahDesk অ্যাকাউন্টে লগইন করুন।</p>
        </div>
      </div>
      <div class="lb-your-right">
        <button type="button" class="btn btn-primary btn-xs" data-open-auth="login">লগইন</button>
      </div>
    `;
  }

  if (countPill) {
    countPill.textContent = `${rankedList.length} ${rankedList.length === 1 ? "player" : "players"}`;
  }

  const remaining = rankedList.slice(3);
  if (!remaining.length) {
    listEl.innerHTML = `<div class="empty-state" style="margin:12px;">${
      rankedList.length === 0
        ? "এখনো কোনো র‍্যাংকিং ডেটা নেই।"
        : "শীর্ষ প্লেয়াররা উপরে পোডিয়ামে প্রদর্শিত হচ্ছে।"
    }</div>`;
  } else {
    listEl.innerHTML = remaining
      .map((u, i) => {
        const rankNum = i + 4;
        const isMe = Boolean(state.user && u.uid === state.user.uid);
        const displayName = u.ign || u.name || "Player";
        const handleTxt = u.username
          ? `@${String(u.username).replace(/^@+/, "")}`
          : u.numericId
            ? `@player_${u.numericId}`
            : "@player";
        return `
          <div class="lb-rank-item ${isMe ? "is-me" : ""}">
            <div class="lb-rank-left">
              <div class="lb-rank-num-box tabular">${rankNum}</div>
              <div class="lb-rank-avatar">${buildAvatarInnerHtml(u)}</div>
              <div class="lb-rank-info">
                <p class="lb-rank-name">${esc(displayName)}</p>
                <p class="lb-rank-handle">${esc(handleTxt)}</p>
                <p class="lb-rank-stats tabular">${u.matches} matches · ${u.wins} wins</p>
              </div>
            </div>
            <div class="lb-rank-right">
              <strong class="lb-rank-amount tabular">${formatLbFull(u.earned)}</strong>
              <span class="lb-rank-won-sub">Total won</span>
            </div>
          </div>
        `;
      })
      .join("");
  }
}

function getRankTier(totalEarned, totalWins) {
  if (totalEarned >= 5000 || totalWins >= 25) return "Grandmaster";
  if (totalEarned >= 2000 || totalWins >= 12) return "Heroic";
  if (totalEarned >= 800 || totalWins >= 5) return "Platinum";
  if (totalEarned >= 200 || totalWins >= 1) return "Gold";
  return "Silver";
}

const AVATAR_PRESET_CODES = {
  initial: null,
  ALOK: "AL",
  CHRONO: "CH",
  HAYATO: "HY",
  KELLY: "KL",
  K: "KB"
};

const AVATAR_PRESET_LABELS = [
  { id: "initial", label: "Default Initial" },
  { id: "ALOK", label: "DJ Alok" },
  { id: "CHRONO", label: "Chrono" },
  { id: "HAYATO", label: "Hayato" },
  { id: "KELLY", label: "Kelly" },
  { id: "K", label: "Captain Booyah" }
];

const COVER_PRESET_URLS = [
  "./hero-arena.jpg",
  "./cat-br.jpg",
  "./cat-cs.jpg",
  "./cat-lonewolf.jpg",
  "./popup-rules.jpg"
];

function buildAvatarInnerHtml(profileObj) {
  const p = profileObj || {};
  const photo = String(p.photoURL || "").trim();
  const fallbackTxt = AVATAR_PRESET_CODES[p.avatarId] || (p.name || "B")[0].toUpperCase();
  if (photo && (photo.startsWith("data:image/") || /^https?:\/\//i.test(photo))) {
    return `<img src="${esc(photo)}" alt="${esc(p.name || "Avatar")}" referrerpolicy="no-referrer" onerror="this.remove();" />`;
  }
  return esc(fallbackTxt);
}

function renderProfileView() {
  const guestBox = document.getElementById("profileGuestPrompt");
  const authedBox = document.getElementById("profileAuthedContent");
  if (!guestBox || !authedBox) return;

  if (!state.user || !state.profile) {
    guestBox.classList.remove("hidden");
    authedBox.classList.add("hidden");
    return;
  }
  guestBox.classList.add("hidden");
  authedBox.classList.remove("hidden");

  const p = state.profile;
  const bannerImg = document.getElementById("profileBannerImg");
  if (bannerImg) {
    const targetCover = String(p.coverUrl || "").trim() || "./hero-arena.jpg";
    if (bannerImg.getAttribute("src") !== targetCover) {
      bannerImg.src = targetCover;
    }
    bannerImg.onerror = () => {
      if (bannerImg.getAttribute("src") !== "./hero-arena.jpg") {
        bannerImg.src = "./hero-arena.jpg";
      }
    };
  }

  const avatarBox = document.getElementById("profileAvatarBox");
  if (avatarBox) {
    avatarBox.innerHTML = buildAvatarInnerHtml(p);
  }

  const displayNameEl = document.getElementById("profileDisplayName");
  if (displayNameEl) displayNameEl.textContent = p.name || "Demo User";

  const verifiedTick = document.getElementById("profileVerifiedIcon");
  if (verifiedTick) verifiedTick.classList.toggle("hidden", !state.user.emailVerified);

  const usernameLine = document.getElementById("profileUsernameLine");
  if (usernameLine) {
    const handle = p.username ? `@${String(p.username).replace(/^@+/, "")}` : `@player_${p.numericId}`;
    usernameLine.textContent = p.ign ? `${handle} · IGN: ${p.ign}` : handle;
  }

  const emailMetaEl = document.getElementById("profileEmailMetaLine");
  if (emailMetaEl) {
    emailMetaEl.textContent = `#${p.numericId} · ${p.email || ""}`;
  }

  const statMatchesEl = document.getElementById("statMatches");
  const statWinsEl = document.getElementById("statWins");
  const statBalanceEl = document.getElementById("statBalance");
  if (statMatchesEl) statMatchesEl.textContent = Number(p.matchesPlayed || 0).toLocaleString("en-US");
  if (statWinsEl) statWinsEl.textContent = Number(p.totalWins || 0).toLocaleString("en-US");
  if (statBalanceEl) {
    const totalBal = Number(p.depositBalance || 0) + Number(p.winningBalance || 0);
    statBalanceEl.textContent = `৳${totalBal.toLocaleString("en-US")}`;
  }

  const adminCard = document.getElementById("profileAdminCard");
  if (adminCard) adminCard.classList.toggle("hidden", !state.isAdmin);
}

function openAvatarAndCoverModal(initialFocus = "avatar") {
  if (!state.user || !state.profile) return openAuthModal("login");
  const p = state.profile;
  const currentCover = String(p.coverUrl || "./hero-arena.jpg");
  const currentAvatarId = p.avatarId || "initial";
  const hasPhoto = Boolean(String(p.photoURL || "").trim());

  document.getElementById("infoModalTitle").textContent =
    initialFocus === "cover" ? "ব্যানার ও অ্যাভাটার পরিবর্তন" : "অ্যাভাটার ও ব্যানার পরিবর্তন";
  document.getElementById("infoModalBody").innerHTML = `
    <div class="stack-form">
      <div class="card-surface" style="margin:0;padding:12px;">
        <h4 class="card-title" style="margin-bottom:8px;">প্রোফাইল অবতার (Avatar)</h4>
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:10px;flex-wrap:wrap;">
          <div class="profile-avatar-circle" id="modalAvatarPreview" style="width:62px;height:62px;margin:0;font-size:22px;">
            ${buildAvatarInnerHtml(p)}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;flex:1;">
            <label class="btn btn-sky btn-xs" style="cursor:pointer;">
              ছবি আপলোড করুন
              <input id="avatarFileInput" type="file" accept="image/*" style="display:none;" />
            </label>
            ${hasPhoto ? `<button type="button" id="removeAvatarPhotoBtn" class="btn btn-danger-outline btn-xs">ছবি রিমুভ</button>` : ""}
          </div>
        </div>
        <p class="row-sub" style="margin-bottom:6px;">অথবা গেম ক্যারেক্টার ব্যাজ বেছে নিন:</p>
        <div class="avatar-picker-grid">
          ${AVATAR_PRESET_LABELS.map(
            (av) => `
            <button type="button" class="avatar-preset-btn ${!hasPhoto && currentAvatarId === av.id ? "active" : ""}" data-pick-avatar="${esc(av.id)}">
              <strong>${esc(AVATAR_PRESET_CODES[av.id] || (p.name || "B")[0].toUpperCase())}</strong>
              <span>${esc(av.label)}</span>
            </button>`
          ).join("")}
        </div>
      </div>

      <div class="card-surface" style="margin:0;padding:12px;">
        <h4 class="card-title" style="margin-bottom:8px;">প্রোফাইল ব্যানার (Cover)</h4>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
          <span class="row-sub">কাস্টম ছবি বা রেডি গেমিং ব্যানার বাছুন</span>
          <label class="btn btn-outline btn-xs" style="cursor:pointer;">
            ব্যানার আপলোড
            <input id="coverFileInput" type="file" accept="image/*" style="display:none;" />
          </label>
        </div>
        <div class="cover-preset-grid">
          ${COVER_PRESET_URLS.map(
            (url) => `
            <button type="button" class="cover-preset-btn ${currentCover === url ? "active" : ""}" data-pick-cover="${esc(url)}">
              <img src="${esc(url)}" alt="Cover preset" />
            </button>`
          ).join("")}
        </div>
      </div>
    </div>
  `;
  openModal("infoModal");

  const saveAvatarPatch = async (patch, successMsg) => {
    try {
      await updateDoc(doc(db, "users", state.user.uid), { ...patch, updatedAt: serverTimestamp() });
      const lbPayload = {
        uid: state.user.uid,
        name: String(state.profile.name || "Player").slice(0, 80)
      };
      if ("photoURL" in patch) lbPayload.photoURL = String(patch.photoURL || "").slice(0, 150000);
      if ("avatarId" in patch) lbPayload.avatarId = String(patch.avatarId || "initial").slice(0, 24);
      await setDoc(doc(db, "leaderboard", state.user.uid), lbPayload, { merge: true });
      showToast(successMsg, "success");
      closeModal("infoModal");
    } catch (err) {
      showToast("আপডেট ব্যর্থ হয়েছে: " + (err.message || ""), "error");
    }
  };

  document.getElementById("avatarFileInput")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file, 240, 0.7, 140000);
      await saveAvatarPatch({ photoURL: dataUrl }, "নতুন প্রোফাইল ছবি সেভ হয়েছে!");
    } catch (err) {
      showToast(err.message || "ছবি আপলোড করা যায়নি।", "error");
    }
  });

  document.getElementById("removeAvatarPhotoBtn")?.addEventListener("click", async () => {
    await saveAvatarPatch({ photoURL: "", avatarId: "initial" }, "প্রোফাইল ছবি রিমুভ হয়েছে!");
  });

  document.querySelectorAll("[data-pick-avatar]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const avId = btn.dataset.pickAvatar || "initial";
      await saveAvatarPatch({ photoURL: "", avatarId: avId }, "অ্যাভাটার পরিবর্তন হয়েছে!");
    });
  });

  document.getElementById("coverFileInput")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file, 720, 0.68, 185000);
      await updateDoc(doc(db, "users", state.user.uid), { coverUrl: dataUrl, updatedAt: serverTimestamp() });
      showToast("প্রোফাইল ব্যানার আপডেট হয়েছে!", "success");
      closeModal("infoModal");
    } catch (err) {
      showToast(err.message || "ব্যানার আপলোড করা যায়নি।", "error");
    }
  });

  document.querySelectorAll("[data-pick-cover]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const coverUrl = btn.dataset.pickCover || "./hero-arena.jpg";
      try {
        await updateDoc(doc(db, "users", state.user.uid), { coverUrl, updatedAt: serverTimestamp() });
        showToast("প্রোফাইল ব্যানার পরিবর্তন হয়েছে!", "success");
        closeModal("infoModal");
      } catch (err) {
        showToast("ব্যানার পরিবর্তন ব্যর্থ: " + (err.message || ""), "error");
      }
    });
  });
}

function openEditInfoModal(initialTab = "info") {
  if (!state.user || !state.profile) return openAuthModal("login");
  const p = state.profile;
  const sq = p.permanentSquad || {};
  const members = sq.members || [];
  const activeTab = initialTab === "squad" ? "squad" : "info";

  document.getElementById("infoModalTitle").textContent = "Edit Info ও গেমিং প্রোফাইল";
  document.getElementById("infoModalBody").innerHTML = `
    <div class="segment-tabs" id="editInfoModalTabs" style="margin-bottom:14px;">
      <button type="button" class="segment-tab ${activeTab === "info" ? "active" : ""}" data-edit-tab="info">প্রোফাইল তথ্য</button>
      <button type="button" class="segment-tab ${activeTab === "squad" ? "active" : ""}" data-edit-tab="squad">স্থায়ী স্কোয়াড</button>
    </div>

    <div data-edit-panel="info" class="${activeTab === "info" ? "" : "hidden"}">
      <form id="profileEditForm" class="stack-form">
        <div class="form-grid-2">
          <div class="form-group">
            <label for="profFirstName">First Name</label>
            <input id="profFirstName" type="text" maxlength="40" value="${esc(p.firstName || "")}" placeholder="First Name" />
          </div>
          <div class="form-group">
            <label for="profLastName">Last Name</label>
            <input id="profLastName" type="text" maxlength="40" value="${esc(p.lastName || "")}" placeholder="Last Name" />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label for="profName">Display Name</label>
            <input id="profName" type="text" maxlength="80" required value="${esc(p.name || "")}" placeholder="আপনার নাম" />
          </div>
          <div class="form-group">
            <label for="profUsername">Username (@)</label>
            <input id="profUsername" type="text" required minlength="3" maxlength="32" value="${esc(p.username || "")}" placeholder="e.g. bd_sniper99" />
            <small class="row-sub" style="display:block;margin-top:4px;font-size:11px;">শুধু ইংরেজি অক্ষর, সংখ্যা, _ এবং - ব্যবহার করা যাবে (ইউজারনেম ইউনিক হতে হবে)।</small>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label for="profIgn">Free Fire ID Name</label>
            <input id="profIgn" type="text" maxlength="40" value="${esc(p.ign || "")}" placeholder="যেমন: BD_KING_FF" />
          </div>
          <div class="form-group">
            <label for="profGameUid">Free Fire Game UID</label>
            <input id="profGameUid" type="text" maxlength="30" value="${esc(p.gameUid || "")}" placeholder="যেমন: 1928374650" />
          </div>
        </div>
        <div class="form-group">
          <div class="prof-phone-label-row">
            <label for="profPhone">মোবাইল নম্বর (১১ ডিজিট BD)</label>
            <span id="profPhoneStatusBadge" class="phone-status-badge ${isUserPhoneVerified(p) ? "is-verified" : "is-unverified"}">${isUserPhoneVerified(p) ? "Verified ✓" : "ভেরিফাই বাকি"}</span>
          </div>
          <div class="prof-phone-verify-row">
            <input id="profPhone" type="tel" inputmode="numeric" maxlength="11" value="${esc(p.phone || "")}" placeholder="017XXXXXXXX" ${isUserPhoneVerified(p) ? 'readonly disabled class="prof-phone-locked-input"' : ""} />
            ${isUserPhoneVerified(p) ? "" : '<button type="button" id="profQuickVerifyPhoneBtn" class="btn btn-sky prof-phone-verify-btn">Verify করুন</button>'}
          </div>
          <small id="profPhoneHelpText" class="row-sub" style="display:block;margin-top:4px;font-size:11px;${isUserPhoneVerified(p) ? "color:#34d399;" : ""}">${
            isUserPhoneVerified(p)
              ? "ভেরিফাইড নম্বর লক করা আছে। জরুরি পরিবর্তনের জন্য অ্যাডমিনের সাথে যোগাযোগ করুন।"
              : "একটি মোবাইল নম্বর কেবল একটি অ্যাকাউন্টেই একবার ব্যবহার করা যাবে। ভেরিফাইয়ের পর আর পরিবর্তন করা যাবে না।"
          }</small>
        </div>
        <button type="submit" id="profSaveBtn" class="btn btn-primary btn-full">তথ্য সেভ করুন</button>
      </form>
    </div>

    <div data-edit-panel="squad" class="${activeTab === "squad" ? "" : "hidden"}">
      <p class="row-sub" style="margin-bottom:10px;">স্থায়ী স্কোয়াডের ৪ জন প্লেয়ারের Free Fire ID Name সেভ করে রাখলে Duo বা Squad ম্যাচে ১-ক্লিকে Auto-Fill করতে পারবেন।</p>
      <form id="permanentSquadForm" class="stack-form">
        <div class="form-group">
          <label for="sqIgn1">প্লেয়ার ১ Free Fire ID Name</label>
          <input id="sqIgn1" type="text" maxlength="40" value="${esc(Number(sq.version || 0) >= 4 || members.length >= 4 ? members[0]?.ign || p.ign || "" : p.ign || "")}" placeholder="প্লেয়ার ১-এর Free Fire ID Name লিখুন" />
        </div>
        <div class="form-group">
          <label for="sqIgn2">প্লেয়ার ২ Free Fire ID Name</label>
          <input id="sqIgn2" type="text" maxlength="40" value="${esc(Number(sq.version || 0) >= 4 || members.length >= 4 ? members[1]?.ign || "" : members[0]?.ign || "")}" placeholder="প্লেয়ার ২-এর Free Fire ID Name লিখুন" />
        </div>
        <div class="form-group">
          <label for="sqIgn3">প্লেয়ার ৩ Free Fire ID Name</label>
          <input id="sqIgn3" type="text" maxlength="40" value="${esc(Number(sq.version || 0) >= 4 || members.length >= 4 ? members[2]?.ign || "" : members[1]?.ign || "")}" placeholder="প্লেয়ার ৩-এর Free Fire ID Name লিখুন" />
        </div>
        <div class="form-group">
          <label for="sqIgn4">প্লেয়ার ৪ Free Fire ID Name</label>
          <input id="sqIgn4" type="text" maxlength="40" value="${esc(Number(sq.version || 0) >= 4 || members.length >= 4 ? members[3]?.ign || "" : members[2]?.ign || "")}" placeholder="প্লেয়ার ৪-এর Free Fire ID Name লিখুন" />
        </div>
        <button type="submit" class="btn btn-primary btn-full">স্কোয়াড সেভ করুন</button>
      </form>
    </div>
  `;
  openModal("infoModal");

  document.querySelectorAll("#editInfoModalTabs [data-edit-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const t = btn.dataset.editTab;
      document.querySelectorAll("#editInfoModalTabs [data-edit-tab]").forEach((b) => b.classList.toggle("active", b === btn));
      document.querySelectorAll("[data-edit-panel]").forEach((panel) => panel.classList.toggle("hidden", panel.dataset.editPanel !== t));
    });
  });

  document.getElementById("profQuickVerifyPhoneBtn")?.addEventListener("click", async () => {
    if (isUserPhoneVerified(state.profile || p)) {
      return showToast("ভেরিফাইড মোবাইল নম্বর পরিবর্তন করা যাবে না। জরুরি প্রয়োজনে অ্যাডমিনের সাথে যোগাযোগ করুন।", "warning");
    }
    const phoneInput = document.getElementById("profPhone");
    const badgeEl = document.getElementById("profPhoneStatusBadge");
    const helpEl = document.getElementById("profPhoneHelpText");
    const qBtn = document.getElementById("profQuickVerifyPhoneBtn");
    const phoneNorm = normalizeBdPhoneInput(phoneInput?.value || "");
    if (!phoneNorm.valid) {
      phoneInput?.focus();
      return showToast("সঠিক ১১ ডিজিটের BD মোবাইল নম্বর দিন (013–019...)।", "error");
    }
    if (qBtn) {
      qBtn.disabled = true;
      qBtn.textContent = "যাচাই হচ্ছে...";
    }
    try {
      const prevPhone = state.profile?.phone || "";
      await claimPhoneNumberLock(phoneNorm.phone, state.user.uid, prevPhone, { deferOldCleanup: true });
      await updateDoc(doc(db, "users", state.user.uid), {
        phone: phoneNorm.phone,
        phoneVerified: true,
        updatedAt: serverTimestamp()
      });
      await cleanupOldPhoneNumberLock(prevPhone, state.user.uid, phoneNorm.phone);
      state.profile = { ...state.profile, phone: phoneNorm.phone, phoneVerified: true };
      if (phoneInput) {
        phoneInput.value = phoneNorm.phone;
        phoneInput.readOnly = true;
        phoneInput.disabled = true;
        phoneInput.classList.add("prof-phone-locked-input");
      }
      if (badgeEl) {
        badgeEl.className = "phone-status-badge is-verified";
        badgeEl.textContent = "Verified ✓";
      }
      if (helpEl) {
        helpEl.style.color = "#34d399";
        helpEl.textContent = "ভেরিফাইড নম্বর লক করা আছে। জরুরি পরিবর্তনের জন্য অ্যাডমিনের সাথে যোগাযোগ করুন।";
      }
      qBtn?.remove();
      renderProfileView();
      showToast("মোবাইল নম্বর ভেরিফাই সম্পন্ন হয়েছে!", "success");
    } catch (err) {
      showToast(formatFriendlyError(err, "নম্বর ভেরিফাই করা যায়নি। আবার চেষ্টা করুন।", "bn"), "error");
      if (qBtn) {
        qBtn.disabled = false;
        qBtn.textContent = "Verify করুন";
      }
      phoneInput?.focus();
    }
  });

  document.getElementById("profileEditForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const currentProfile = state.profile || p;
    const phoneAlreadyLocked = isUserPhoneVerified(currentProfile);
    const lockedPhoneNorm = normalizeBdPhoneInput(currentProfile?.phone || "");
    const rawPhone = document.getElementById("profPhone").value.trim();
    const phoneNorm = phoneAlreadyLocked ? lockedPhoneNorm : normalizeBdPhoneInput(rawPhone);

    if (!phoneAlreadyLocked && !phoneNorm.empty && !phoneNorm.valid) {
      document.getElementById("profPhone")?.focus();
      return showToast("সঠিক ১১ ডিজিটের BD মোবাইল নম্বর দিন (013–019...)।", "error");
    }
    if (phoneAlreadyLocked && rawPhone && normalizeBdPhoneInput(rawPhone).phone !== lockedPhoneNorm.phone) {
      return showToast("ভেরিফাইড মোবাইল নম্বর পরিবর্তন করা যাবে না। জরুরি প্রয়োজনে অ্যাডমিনের সাথে যোগাযোগ করুন।", "warning");
    }

    const unameInputEl = document.getElementById("profUsername");
    const unameNorm = normalizeUsernameInput(unameInputEl?.value || "");
    if (!unameNorm.valid) {
      unameInputEl?.focus();
      return showToast(getUsernameFormatError(unameNorm.errorCode, "bn"), "warning");
    }

    const saveBtn = document.getElementById("profSaveBtn");
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = "যাচাই ও সেভ হচ্ছে...";
    }

    try {
      const avail = await checkUsernameAvailability(unameNorm.clean, state.user.uid);
      if (!avail.available) {
        unameInputEl?.focus();
        showToast("এই ইউজারনেমটি ইতিমধ্যেই অন্য কেউ ব্যবহার করছে। অনুগ্রহ করে অন্য একটি ইউজারনেম দিন।", "error");
        return;
      }

      const prevPhone = currentProfile?.phone || "";
      if (!phoneAlreadyLocked && phoneNorm.valid) {
        await claimPhoneNumberLock(phoneNorm.phone, state.user.uid, prevPhone, { deferOldCleanup: true });
      }

      await claimUsernameLock(unameNorm.clean, state.user.uid, p.username || "");

      const payload = {
        firstName: document.getElementById("profFirstName").value.trim().slice(0, 40),
        lastName: document.getElementById("profLastName").value.trim().slice(0, 40),
        name: document.getElementById("profName").value.trim().slice(0, 80) || "Player",
        username: unameNorm.clean,
        ign: document.getElementById("profIgn").value.trim().slice(0, 40),
        gameUid: document.getElementById("profGameUid").value.trim().slice(0, 30),
        phone: phoneAlreadyLocked ? lockedPhoneNorm.phone : (phoneNorm.valid ? phoneNorm.phone : ""),
        phoneVerified: phoneAlreadyLocked ? true : Boolean(phoneNorm.valid || currentProfile?.phoneVerified),
        updatedAt: serverTimestamp()
      };

      await updateDoc(doc(db, "users", state.user.uid), payload);
      if (!phoneAlreadyLocked && phoneNorm.valid) {
        await cleanupOldPhoneNumberLock(prevPhone, state.user.uid, phoneNorm.phone);
      }
      await setDoc(
        doc(db, "leaderboard", state.user.uid),
        {
          uid: state.user.uid,
          name: payload.name,
          ign: payload.ign,
          username: payload.username,
          photoURL: String(p.photoURL || "").slice(0, 150000),
          avatarId: String(p.avatarId || "initial").slice(0, 24)
        },
        { merge: true }
      );
      showToast("প্রোফাইল সফলভাবে আপডেট হয়েছে!", "success");
      closeModal("infoModal");
    } catch (err) {
      showToast(formatFriendlyError(err, "প্রোফাইল সেভ করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।", "bn"), "error");
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = "তথ্য সেভ করুন";
      }
    }
  });

  document.getElementById("permanentSquadForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const permanentSquad = {
      version: 4,
      teamName: "",
      members: [
        { ign: document.getElementById("sqIgn1").value.trim().slice(0, 40), uid: "" },
        { ign: document.getElementById("sqIgn2").value.trim().slice(0, 40), uid: "" },
        { ign: document.getElementById("sqIgn3").value.trim().slice(0, 40), uid: "" },
        { ign: document.getElementById("sqIgn4").value.trim().slice(0, 40), uid: "" }
      ]
    };
    try {
      await updateDoc(doc(db, "users", state.user.uid), { permanentSquad, updatedAt: serverTimestamp() });
      showToast("৪ জন প্লেয়ারের স্থায়ী স্কোয়াড তথ্য সেভ হয়েছে!", "success");
      closeModal("infoModal");
    } catch (err) {
      showToast(formatFriendlyError(err, "স্কোয়াড সেভ করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।", "bn"), "error");
    }
  });
}

function openReferModal() {
  state.referReturnView = state.activeView && state.activeView !== "refer" ? state.activeView : "home";
  state.referTab = "info";
  navigateTo("refer");
}

function renderReferView() {
  const infoPanel = document.getElementById("referTabInfoPanel");
  const lbPanel = document.getElementById("referTabLeaderboardPanel");
  if (!infoPanel || !lbPanel) return;

  const activeTab = state.referTab === "leaderboard" ? "leaderboard" : "info";
  document.querySelectorAll("[data-refer-tab]").forEach((btn) => {
    const isActive = btn.dataset.referTab === activeTab;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-selected", isActive ? "true" : "false");
  });
  infoPanel.classList.toggle("hidden", activeTab !== "info");
  lbPanel.classList.toggle("hidden", activeTab !== "leaderboard");

  const refBonus = Math.min(500, Math.max(0, Number(state.appConfig.limits?.referralBonusAmount ?? 15)));

  // 1. Refer Info Tab
  if (!state.user || !state.profile) {
    infoPanel.innerHTML = `
      <div class="refer-fz-hero">
        <div class="refer-fz-hero-copy">
          <span class="refer-fz-hero-kicker">INVITE &amp; WIN BONUS</span>
          <h3 class="refer-fz-hero-title">বন্ধুদের আমন্ত্রণ করুন ও আয় করুন</h3>
          <p class="refer-fz-hero-sub">প্রতিটি সফল রেফারে আপনি ও আপনার বন্ধু দুজনেই পাবেন <strong>৳${refBonus}</strong> গেম বোনাস!</p>
        </div>
        <div class="refer-fz-hero-emblem" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M12 8v13m0-13V6a2 2 0 112 2h-2zm0 0V5.5A2.5 2.5 0 109.5 8H12zm-7 4h14M5 12a2 2 0 110-4h14a2 2 0 110 4M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7"/>
          </svg>
        </div>
      </div>

      <div class="guest-lock-card">
        <h3>রেফার কোড পেতে লগইন করুন</h3>
        <p>আপনার পার্সোনাল রেফার কোড, ইনভাইট লিংক ও বোনাস ট্র্যাক করতে BooyahDesk অ্যাকাউন্টে লগইন বা রেজিস্টার করুন।</p>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary" data-open-auth="login">লগইন / রেজিস্টার</button>
          <button type="button" id="referGuestSeeLbBtn" class="btn btn-outline">Leaderboard দেখুন</button>
        </div>
      </div>
    `;
    document.getElementById("referGuestSeeLbBtn")?.addEventListener("click", () => {
      state.referTab = "leaderboard";
      renderReferView();
    });
  } else {
    const p = state.profile;
    const myRefCode = p.referralCode || `BD${p.numericId}`;
    const hasUsedRefer = Boolean(p.referredBy);
    const evList = state.referralEvents || [];
    const refCount = Math.max(Number(p.referralCount || 0), evList.length);
    const evEarned = evList.reduce((sum, ev) => sum + Number(ev.bonusAmount ?? refBonus), 0);
    const refEarned = Math.max(Number(p.referralEarned || 0), evEarned);
    const inviteLink = `${BRAND_CONFIG.domain}/?ref=${myRefCode}`;

    infoPanel.innerHTML = `
      <div class="refer-fz-hero">
        <div class="refer-fz-hero-copy">
          <span class="refer-fz-hero-kicker">INVITE &amp; WIN BONUS</span>
          <h3 class="refer-fz-hero-title">বন্ধুদের আমন্ত্রণ করুন ও আয় করুন</h3>
          <p class="refer-fz-hero-sub">প্রতিটি সফল রেফারে আপনি ও আপনার বন্ধু দুজনেই পাবেন <strong>৳${refBonus}</strong> গেম বোনাস!</p>
        </div>
        <div class="refer-fz-hero-emblem" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M12 8v13m0-13V6a2 2 0 112 2h-2zm0 0V5.5A2.5 2.5 0 109.5 8H12zm-7 4h14M5 12a2 2 0 110-4h14a2 2 0 110 4M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7"/>
          </svg>
        </div>
      </div>

      <div class="refer-fz-code-card">
        <span class="refer-fz-code-label">আপনার রেফার কোড (Tap to Copy)</span>
        <div class="refer-fz-code-row">
          <span id="referPageCodeVal" class="refer-fz-code-val tabular">${esc(myRefCode)}</span>
          <button type="button" id="referPageCopyBtn" class="refer-fz-copy-btn">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="9" y="9" width="13" height="13" rx="2"/>
              <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/>
            </svg>
            <span>Tap to Copy</span>
          </button>
        </div>
        <button type="button" id="referPageShareBtn" class="refer-fz-share-btn">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
            <circle cx="18" cy="5" r="3"/>
            <circle cx="6" cy="12" r="3"/>
            <circle cx="18" cy="19" r="3"/>
            <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/>
            <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>
          </svg>
          <span>Share with Friends</span>
        </button>
      </div>

      ${
        hasUsedRefer
          ? ""
          : `<div class="refer-fz-submit-card">
               <p class="refer-fz-submit-head">বন্ধুর রেফার কোড ব্যবহার করুন</p>
               <p class="refer-fz-submit-sub">একবারই প্রযোজ্য — সঠিক রেফার কোড সাবমিট করলে সাথে সাথে ৳${refBonus} গেম ব্যালেন্স পাবেন।</p>
               <form id="referPageApplyForm" class="refer-fz-submit-form">
                 <input id="referPageApplyInput" type="text" maxlength="24" required placeholder="রেফার কোড লিখুন (যেমন: BD100001)" aria-label="রেফার কোড" />
                 <button type="submit" id="referPageApplySubmitBtn">Submit</button>
               </form>
             </div>`
      }

      <div class="refer-fz-stats-grid">
        <div class="refer-fz-stat-card earned">
          <span class="refer-fz-stat-label">Total Earned</span>
          <strong class="refer-fz-stat-val tabular">৳${refEarned}</strong>
        </div>
        <div class="refer-fz-stat-card count">
          <span class="refer-fz-stat-label">Total Referrals</span>
          <strong class="refer-fz-stat-val tabular">${refCount}</strong>
        </div>
      </div>

      <div class="refer-fz-how-card">
        <h4>কিভাবে কাজ করে?</h4>
        <ol class="refer-fz-how-list">
          <li>আপনার রেফার কোড বা লিংক বন্ধুদের সাথে শেয়ার করুন।</li>
          <li>আপনার বন্ধু BooyahDesk-এ রেজিস্ট্রেশন বা Refer &amp; Earn পেজ থেকে আপনার কোড সাবমিট করবে।</li>
          <li>সাথে সাথেই আপনার ও বন্ধুর গেম ব্যালেন্সে ৳${refBonus} যোগ হবে এবং আপনার নাম রেফার লিডারবোর্ডে উঠবে!</li>
        </ol>
      </div>
    `;

    document.getElementById("referPageCopyBtn")?.addEventListener("click", (e) => {
      const btn = e.currentTarget;
      copyText(myRefCode, "রেফার কোড কপি হয়েছে!");
      btn.classList.add("copied");
      const labelSpan = btn.querySelector("span");
      if (labelSpan) labelSpan.textContent = "Copied ✓";
      setTimeout(() => {
        btn.classList.remove("copied");
        if (labelSpan) labelSpan.textContent = "Tap to Copy";
      }, 1600);
    });

    document.getElementById("referPageShareBtn")?.addEventListener("click", () => {
      const shareText = `BooyahDesk-এ Free Fire টুর্নামেন্ট খেলো! আমার রেফার কোড ${myRefCode} ব্যবহার করলেই পাবে ৳${refBonus} ফ্রি বোনাস।`;
      if (navigator.share) {
        navigator.share({ title: "BooyahDesk — Refer & Earn", text: shareText, url: inviteLink }).catch(() => {});
      } else {
        copyText(`${shareText} ${inviteLink}`, "ইনভাইট লিংক ও কোড কপি হয়েছে!");
      }
    });

    document.getElementById("referPageApplyForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (requireVerifiedPhone()) return;
      const input = document.getElementById("referPageApplyInput");
      const btn = document.getElementById("referPageApplySubmitBtn");
      const code = String(input?.value || "").trim().toUpperCase();
      if (!code) return;
      if (btn) btn.disabled = true;
      const ok = await applyReferralCode(code, false);
      if (!ok && btn) btn.disabled = false;
    });
  }

  // 2. Refer Leaderboard Tab
  const mergedMap = new Map();
  [...(state.referralLeaderboard || []), ...(state.leaderboard || [])].forEach((u) => {
    if (!u || !u.uid) return;
    const prev = mergedMap.get(u.uid) || {};
    mergedMap.set(u.uid, {
      ...prev,
      ...u,
      referralCount: Math.max(Number(prev.referralCount || 0), Number(u.referralCount || 0)),
      referralEarned: Math.max(Number(prev.referralEarned || 0), Number(u.referralEarned || 0))
    });
  });

  if (state.user && state.profile) {
    const p = state.profile;
    const evList = state.referralEvents || [];
    const myCount = Math.max(Number(p.referralCount || 0), evList.length);
    const myEarned = Math.max(
      Number(p.referralEarned || 0),
      evList.reduce((sum, ev) => sum + Number(ev.bonusAmount ?? refBonus), 0)
    );
    const existingMe = mergedMap.get(state.user.uid) || {};
    mergedMap.set(state.user.uid, {
      ...existingMe,
      uid: state.user.uid,
      numericId: p.numericId || existingMe.numericId || 0,
      name: p.name || existingMe.name || "Player",
      ign: p.ign || existingMe.ign || "",
      username: p.username || existingMe.username || "",
      photoURL: p.photoURL || existingMe.photoURL || "",
      avatarId: p.avatarId || existingMe.avatarId || "initial",
      referralCode: p.referralCode || existingMe.referralCode || `BD${p.numericId || ""}`,
      referralCount: Math.max(Number(existingMe.referralCount || 0), myCount),
      referralEarned: Math.max(Number(existingMe.referralEarned || 0), myEarned),
      totalEarned: Number(p.totalEarned || existingMe.totalEarned || 0)
    });
  }

  const rankedReferrers = Array.from(mergedMap.values())
    .filter((u) => Number(u.referralCount || 0) > 0 || Number(u.referralEarned || 0) > 0)
    .sort(
      (a, b) =>
        Number(b.referralCount || 0) - Number(a.referralCount || 0) ||
        Number(b.referralEarned || 0) - Number(a.referralEarned || 0) ||
        Number(b.totalEarned || 0) - Number(a.totalEarned || 0)
    )
    .slice(0, 50);

  lbPanel.innerHTML = `
    <div class="refer-lb-card">
      <div class="refer-lb-header">
        <h3>Top Referrers</h3>
        <span class="refer-lb-sub tabular">${rankedReferrers.length} জন</span>
      </div>
      ${
        rankedReferrers.length
          ? `<div class="refer-lb-list">
               ${rankedReferrers
                 .map((u, idx) => {
                   const rank = idx + 1;
                   const topCls = rank === 1 ? "top-1" : rank === 2 ? "top-2" : rank === 3 ? "top-3" : "";
                   const isMe = Boolean(state.user && u.uid === state.user.uid);
                   const count = Number(u.referralCount || 0);
                   const earned = Number(u.referralEarned || 0) || count * refBonus;
                   const subParts = [u.ign || (u.username ? `@${u.username}` : ""), u.referralCode || ""].filter(Boolean);
                   return `
                     <div class="refer-lb-row ${topCls} ${isMe ? "is-me" : ""}">
                       <div class="refer-lb-left">
                         <span class="refer-lb-rank">#${rank}</span>
                         <div class="refer-lb-avatar">${buildAvatarInnerHtml(u)}</div>
                         <div class="refer-lb-meta">
                           <span class="refer-lb-name">${esc(u.name || "Player")}${isMe ? " (আপনি)" : ""}</span>
                           <span class="refer-lb-subline">${esc(subParts.join(" · ") || "BooyahDesk Player")}</span>
                         </div>
                       </div>
                       <div class="refer-lb-right">
                         <strong class="refer-lb-earned tabular">৳${earned}</strong>
                         <span class="refer-lb-refs tabular">${count} রেফার</span>
                       </div>
                     </div>
                   `;
                 })
                 .join("")}
             </div>`
          : `<div class="empty-state">এখনো কোনো রেফারেল রেকর্ড নেই। প্রথম রেফার করে লিডারবোর্ডে এগিয়ে থাকুন!</div>`
      }
    </div>
  `;
}

function openChangePasswordModal() {
  if (!state.user || !state.profile) return openAuthModal("login");
  const isVerified = Boolean(state.user.emailVerified);
  const hasPasswordProvider = state.user.providerData?.some((pr) => pr.providerId === "password");

  document.getElementById("infoModalTitle").textContent = "Change Password ও সিকিউরিটি";
  document.getElementById("infoModalBody").innerHTML = `
    <div class="stack-form">
      <div class="admin-item-card" style="margin:0;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <div>
            <strong>ইমেইল ভেরিফিকেশন</strong>
            <p class="row-sub">${esc(state.user.email || "")}</p>
          </div>
          <span class="verify-badge ${isVerified ? "verified" : ""}">${isVerified ? "Verified Email" : "Email Unverified"}</span>
        </div>
        ${
          isVerified
            ? ""
            : `<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;">
                 <button type="button" id="sendVerifyEmailBtn" class="btn btn-sky btn-xs">Verify Email পাঠান</button>
                 <button type="button" id="refreshVerifyBtn" class="btn btn-outline btn-xs">চেক করুন</button>
               </div>`
        }
      </div>

      ${
        hasPasswordProvider
          ? `<form id="changePasswordForm" class="stack-form">
               <div class="form-group">
                 <label for="curPassInput">বর্তমান পাসওয়ার্ড</label>
                 <input id="curPassInput" type="password" required placeholder="বর্তমান পাসওয়ার্ড দিন" />
               </div>
               <div class="form-group">
                 <label for="newPassInput">নতুন পাসওয়ার্ড</label>
                 <input id="newPassInput" type="password" minlength="6" required placeholder="কমপক্ষে ৬ অক্ষরের নতুন পাসওয়ার্ড" />
               </div>
               <button type="submit" class="btn btn-primary btn-full">পাসওয়ার্ড আপডেট করুন</button>
             </form>`
          : `<div class="card-surface" style="margin:0;">
               <p class="row-sub">আপনি Google অ্যাকাউন্ট দিয়ে সাইন-ইন করেছেন, তাই পাসওয়ার্ড পরিবর্তনের প্রয়োজন নেই।</p>
             </div>`
      }
    </div>
  `;
  openModal("infoModal");

  document.getElementById("sendVerifyEmailBtn")?.addEventListener("click", async () => {
    try {
      await sendEmailVerification(state.user);
      showToast("ভেরিফিকেশন ইমেইল পাঠানো হয়েছে! ইনবক্স বা Spam চেক করুন।", "success");
    } catch (err) {
      showToast(formatFriendlyError(err, "ভেরিফিকেশন ইমেইল পাঠানো যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।", "bn"), "error");
    }
  });

  document.getElementById("refreshVerifyBtn")?.addEventListener("click", async () => {
    const wasVerified = Boolean(state.user?.emailVerified);
    await state.user.reload();
    syncComputedAdminState(auth.currentUser);
    if (!wasVerified && auth.currentUser?.emailVerified) {
      attachUserListeners(auth.currentUser);
    }
    await ensureUserProfile(auth.currentUser);
    renderAll();
    showToast(auth.currentUser.emailVerified ? "ইমেইল ভেরিফায়েড!" : "এখনো ভেরিফায়েড হয়নি।", "info");
    if (auth.currentUser.emailVerified) closeModal("infoModal");
  });

  document.getElementById("changePasswordForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const curPass = document.getElementById("curPassInput").value;
    const newPass = document.getElementById("newPassInput").value;
    if (newPass.length < 6) return showToast("নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।", "warning");
    try {
      const cred = EmailAuthProvider.credential(state.user.email, curPass);
      await reauthenticateWithCredential(state.user, cred);
      await updatePassword(state.user, newPass);
      showToast("পাসওয়ার্ড সফলভাবে আপডেট হয়েছে!", "success");
      closeModal("infoModal");
    } catch (err) {
      showToast(formatFriendlyError(err, "বর্তমান পাসওয়ার্ড ভুল হয়েছে। অনুগ্রহ করে সঠিক পাসওয়ার্ড দিন।", "bn"), "error");
    }
  });
}

function openCommunityChatPage() {
  if (!state.user || !state.profile) return openAuthModal("login");
  cleanupCommunityChatResources();

  if (state.activeView && state.activeView !== "community-chat") {
    state.chatReturnView = state.activeView;
  }
  navigateTo("community-chat");

  const hostEl = document.getElementById("communityChatPageHost");
  if (!hostEl) return;

  hostEl.innerHTML = `
    <div class="chat-modal-wrap">
      <div id="communityChatPollDock" class="chat-poll-dock hidden"></div>
      <div id="communityChatFeed" class="chat-modal-feed">
        <div class="empty-state">চ্যাট লোড হচ্ছে...</div>
      </div>
      <div id="chatPendingMediaBar" class="chat-pending-bar hidden"></div>
      <form id="communityChatForm" class="chat-compose-form">
        <label class="chat-tool-btn" for="chatImageInput" title="ছবি পাঠান" aria-label="ছবি পাঠান">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
        </label>
        <input id="chatImageInput" type="file" accept="image/*" class="hidden" />
        <button type="button" id="chatVoiceBtn" class="chat-tool-btn" title="ভয়েস মেসেজ রেকর্ড করুন" aria-label="ভয়েস মেসেজ রেকর্ড করুন">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>
        </button>
        <input id="communityChatInput" type="text" maxlength="300" placeholder="মেসেজ লিখুন বা ছবি/ভয়েস দিন..." autocomplete="off" />
        <button type="submit" id="communityChatSendBtn" class="btn btn-primary btn-sm">পাঠান</button>
      </form>
    </div>
  `;

  const pollDockEl = document.getElementById("communityChatPollDock");
  const feedEl = document.getElementById("communityChatFeed");
  const pendingBarEl = document.getElementById("chatPendingMediaBar");
  const imgInputEl = document.getElementById("chatImageInput");
  const voiceBtnEl = document.getElementById("chatVoiceBtn");
  const textInputEl = document.getElementById("communityChatInput");
  const sendBtnEl = document.getElementById("communityChatSendBtn");

  let pendingImageDataUrl = "";
  let mediaRecorder = null;
  let audioStream = null;
  let recTimerInterval = null;
  let recStartMs = 0;
  let recCancelRequested = false;

  const stopRecordingResources = (cancel = true) => {
    recCancelRequested = cancel;
    if (recTimerInterval) {
      clearInterval(recTimerInterval);
      recTimerInterval = null;
    }
    voiceBtnEl?.classList.remove("recording");
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      try {
        mediaRecorder.stop();
      } catch {}
    } else if (audioStream) {
      audioStream.getTracks().forEach((t) => t.stop());
      audioStream = null;
    }
  };

  activeChatRecorderCleanup = () => {
    stopRecordingResources(true);
  };

  const renderPendingBar = () => {
    if (!pendingBarEl) return;
    if (mediaRecorder && mediaRecorder.state === "recording") {
      const elapsedSec = Math.min(25, Math.floor((Date.now() - recStartMs) / 1000));
      const mm = Math.floor(elapsedSec / 60);
      const ss = String(elapsedSec % 60).padStart(2, "0");
      pendingBarEl.classList.remove("hidden");
      pendingBarEl.innerHTML = `
        <div class="chat-pending-left">
          <span class="chat-rec-dot"></span>
          <span>ভয়েস রেকর্ড হচ্ছে... <strong id="chatRecTimer" class="tabular">${mm}:${ss}</strong> / 0:25</span>
        </div>
        <div style="display:flex;gap:6px;flex-shrink:0;">
          <button type="button" id="chatRecSendBtn" class="btn btn-primary btn-xs">পাঠান</button>
          <button type="button" id="chatRecCancelBtn" class="btn btn-outline btn-xs">বাতিল</button>
        </div>
      `;
      document.getElementById("chatRecSendBtn")?.addEventListener("click", () => {
        ensureAudioContextUnlocked();
        stopRecordingResources(false);
      });
      document.getElementById("chatRecCancelBtn")?.addEventListener("click", () => {
        stopRecordingResources(true);
        renderPendingBar();
      });
      return;
    }

    if (pendingImageDataUrl) {
      pendingBarEl.classList.remove("hidden");
      pendingBarEl.innerHTML = `
        <div class="chat-pending-left">
          <img class="chat-pending-thumb" src="${esc(pendingImageDataUrl)}" alt="Preview" />
          <span>ছবি পাঠানোর জন্য প্রস্তুত (চাইলে ক্যাপশন লিখুন)</span>
        </div>
        <button type="button" id="chatPendingClearBtn" class="btn btn-outline btn-xs">বাতিল</button>
      `;
      document.getElementById("chatPendingClearBtn")?.addEventListener("click", () => {
        pendingImageDataUrl = "";
        renderPendingBar();
      });
      return;
    }

    pendingBarEl.classList.add("hidden");
    pendingBarEl.innerHTML = "";
  };

  let visiblePolls = [];
  const myPollVotes = {};
  let pollsCollapsed = false;
  let votingPollId = "";

  const renderPollDock = () => {
    if (!pollDockEl) return;
    if (!visiblePolls.length) {
      pollDockEl.classList.add("hidden");
      pollDockEl.innerHTML = "";
      return;
    }
    pollDockEl.classList.remove("hidden");

    const activeCount = visiblePolls.filter((p) => p.active === true).length;
    const headerNote = activeCount > 0 ? `${activeCount}টি চলমান` : "ফলাফল";
    const cardsHtml = pollsCollapsed
      ? ""
      : `<div class="chat-poll-list">${visiblePolls
          .map((poll) => {
            const opts = Array.isArray(poll.options) ? poll.options : [];
            const counts = poll.counts || {};
            const sumCounts = opts.reduce((acc, _, idx) => acc + Math.max(0, Math.trunc(Number(counts[String(idx)] || 0))), 0);
            const totalVotes = Math.max(Math.trunc(Number(poll.totalVotes || 0)), sumCounts);
            const myVoteState = myPollVotes[poll.id];
            const myOptIdx = myVoteState && typeof myVoteState.optionIndex === "number" ? myVoteState.optionIndex : null;
            const showResults = myOptIdx !== null || !poll.active || totalVotes > 0;
            const isBusy = votingPollId === poll.id;
            const isOpen = poll.active === true;

            const optsHtml = opts
              .map((optText, idx) => {
                const cnt = Math.max(0, Math.trunc(Number(counts[String(idx)] || 0)));
                const pct = totalVotes > 0 ? Math.round((cnt / totalVotes) * 100) : 0;
                const isSelected = myOptIdx === idx;
                return `
                  <button type="button"
                    class="chat-poll-opt-btn ${isSelected ? "is-voted" : ""} ${!isOpen ? "is-closed" : ""}"
                    data-poll-id="${esc(poll.id)}"
                    data-poll-opt="${idx}"
                    ${!isOpen || isBusy ? "disabled" : ""}>
                    <span class="chat-poll-opt-bar" style="width:${showResults ? pct : 0}%;"></span>
                    <span class="chat-poll-opt-content">
                      <span class="chat-poll-opt-label">
                        <span class="chat-poll-opt-check" aria-hidden="true">${isSelected ? "✓" : ""}</span>
                        <span>${esc(optText)}</span>
                      </span>
                      ${showResults ? `<span class="chat-poll-opt-stat tabular">${cnt} · ${pct}%</span>` : ""}
                    </span>
                  </button>
                `;
              })
              .join("");

            return `
              <div class="chat-poll-card ${!isOpen ? "is-closed" : ""}">
                <div class="chat-poll-card-top">
                  <span class="chat-poll-badge ${isOpen ? "is-live" : "is-ended"}">${isOpen ? "📊 পোল" : "ভোট বন্ধ"}</span>
                  <span class="chat-poll-meta">অ্যাডমিন · ${totalVotes} ভোট</span>
                </div>
                <div class="chat-poll-question">${esc(poll.question)}</div>
                <div class="chat-poll-options">${optsHtml}</div>
                <div class="chat-poll-foot">
                  ${
                    !isOpen
                      ? "অ্যাডমিন ভোট গ্রহণ বন্ধ করেছেন"
                      : myOptIdx !== null
                      ? "ভোট দেওয়া হয়েছে (চাইলে অন্য অপশনে পরিবর্তন করতে পারেন)"
                      : "পছন্দের অপশনে ট্যাপ করে ভোট দিন"
                  }
                </div>
              </div>
            `;
          })
          .join("")}</div>`;

    pollDockEl.innerHTML = `
      <div class="chat-poll-dock-head">
        <div class="chat-poll-dock-title">
          <span>📊 কমিউনিটি পোল</span>
          <span class="chat-poll-dock-pill">${esc(headerNote)}</span>
        </div>
        <button type="button" class="chat-poll-collapse-btn" data-toggle-poll-dock="1">
          ${pollsCollapsed ? "দেখুন ▼" : "লুকান ▲"}
        </button>
      </div>
      ${cardsHtml}
    `;
  };

  const qPolls = query(collection(db, "community_polls"), orderBy("createdAtMs", "desc"), limit(5));
  state.chatPollUnsub = onSnapshot(
    qPolls,
    (snap) => {
      const nowMs = Date.now();
      const rawPolls = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      visiblePolls = rawPolls
        .filter((p) => p.active === true || (Number(p.createdAtMs || 0) > 0 && nowMs - Number(p.createdAtMs) < RETENTION_24H_MS))
        .sort((a, b) => {
          if ((a.active === true) !== (b.active === true)) return a.active === true ? -1 : 1;
          return Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0);
        })
        .slice(0, 3);

      visiblePolls.forEach((p) => {
        if (!myPollVotes[p.id] && state.user?.uid) {
          myPollVotes[p.id] = { loaded: false, optionIndex: null };
          getDoc(doc(db, "community_polls", p.id, "votes", state.user.uid))
            .then((vSnap) => {
              myPollVotes[p.id] = {
                loaded: true,
                optionIndex: vSnap.exists() ? Math.trunc(Number(vSnap.data()?.optionIndex)) : null
              };
              renderPollDock();
            })
            .catch(() => {
              myPollVotes[p.id] = { loaded: true, optionIndex: null };
            });
        }
      });

      renderPollDock();
    },
    (err) => {
      console.warn("Community polls snapshot error:", err);
    }
  );

  pollDockEl?.addEventListener("click", async (ev) => {
    const toggleBtn = ev.target.closest("[data-toggle-poll-dock]");
    if (toggleBtn) {
      pollsCollapsed = !pollsCollapsed;
      renderPollDock();
      return;
    }

    const optBtn = ev.target.closest("[data-poll-opt]");
    if (!optBtn) return;
    if (state.profile?.banned) {
      return showToast("ব্যান করা অ্যাকাউন্ট থেকে ভোট দেওয়া যাবে না।", "error");
    }

    const pollId = String(optBtn.dataset.pollId || "");
    const optIdx = Math.trunc(Number(optBtn.dataset.pollOpt));
    if (!pollId || Number.isNaN(optIdx) || optIdx < 0 || optIdx > 5) return;
    if (votingPollId) return;

    const currentVoteIdx = myPollVotes[pollId]?.optionIndex;
    if (typeof currentVoteIdx === "number" && currentVoteIdx === optIdx) {
      return;
    }

    votingPollId = pollId;
    renderPollDock();
    try {
      const changed = await runTransaction(db, async (tx) => {
        const pollRef = doc(db, "community_polls", pollId);
        const voteRef = doc(db, "community_polls", pollId, "votes", state.user.uid);
        const [pollSnap, voteSnap] = await Promise.all([tx.get(pollRef), tx.get(voteRef)]);
        if (!pollSnap.exists()) throw new Error("পোলটি পাওয়া যায়নি বা মুছে ফেলা হয়েছে।");
        const pData = pollSnap.data();
        if (pData.active !== true) throw new Error("এই পোলে ভোট গ্রহণ বন্ধ করা হয়েছে।");
        const opts = Array.isArray(pData.options) ? pData.options : [];
        if (optIdx < 0 || optIdx >= opts.length) throw new Error("সঠিক অপশন সিলেক্ট করুন।");

        const oldIdx = voteSnap.exists() ? Math.trunc(Number(voteSnap.data()?.optionIndex)) : -1;
        if (oldIdx === optIdx) return false;

        const oldCounts = pData.counts || {};
        const nextCounts = {
          "0": Math.max(0, Math.trunc(Number(oldCounts["0"] || 0))),
          "1": Math.max(0, Math.trunc(Number(oldCounts["1"] || 0))),
          "2": Math.max(0, Math.trunc(Number(oldCounts["2"] || 0))),
          "3": Math.max(0, Math.trunc(Number(oldCounts["3"] || 0))),
          "4": Math.max(0, Math.trunc(Number(oldCounts["4"] || 0))),
          "5": Math.max(0, Math.trunc(Number(oldCounts["5"] || 0)))
        };
        if (oldIdx >= 0 && oldIdx <= 5) {
          const oldKey = String(oldIdx);
          nextCounts[oldKey] = Math.max(0, nextCounts[oldKey] - 1);
        }
        const newKey = String(optIdx);
        nextCounts[newKey] = nextCounts[newKey] + 1;

        const baseTotal = Math.max(0, Math.trunc(Number(pData.totalVotes || 0)));
        const nextTotal = oldIdx >= 0 ? baseTotal : baseTotal + 1;
        const nowMs = Date.now();

        tx.set(voteRef, {
          uid: state.user.uid,
          pollId,
          optionIndex: optIdx,
          votedAtMs: nowMs
        });
        tx.update(pollRef, {
          counts: nextCounts,
          totalVotes: nextTotal,
          updatedAtMs: nowMs,
          updatedAt: serverTimestamp()
        });
        return true;
      });

      myPollVotes[pollId] = { loaded: true, optionIndex: optIdx };
      if (changed) {
        playUiSound("notify");
      }
    } catch (err) {
      showToast("ভোট দিতে সমস্যা হয়েছে: " + (err.message || ""), "error");
    } finally {
      votingPollId = "";
      renderPollDock();
    }
  });

  const qChat = query(collection(db, "community_chat"), orderBy("createdAtMs", "desc"), limit(60));
  state.chatUnsub = onSnapshot(
    qChat,
    (snap) => {
      const nowMs = Date.now();
      const allMsgs = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => Number(a.createdAtMs || 0) - Number(b.createdAtMs || 0));
      const expiredMsgs = allMsgs.filter((m) => Number(m.createdAtMs || 0) > 0 && nowMs - Number(m.createdAtMs) >= RETENTION_24H_MS);
      if (expiredMsgs.length) sweepExpiredCommunityChatMsgs(expiredMsgs);
      const msgs = allMsgs.filter((m) => !m.createdAtMs || nowMs - Number(m.createdAtMs) < RETENTION_24H_MS);

      if (!feedEl) return;
      if (!msgs.length) {
        feedEl.innerHTML = `<div class="empty-state">গত ২৪ ঘণ্টায় কোনো মেসেজ নেই। প্রথম মেসেজটি আপনিই পাঠান!</div>`;
        return;
      }

      feedEl.innerHTML = msgs
        .map((m) => {
          const mine = m.uid === state.user.uid;
          const canDel = mine || hasAdminPermission("community_chat");
          const timeTxt = m.createdAtMs
            ? new Date(Number(m.createdAtMs)).toLocaleTimeString("bn-BD", { hour: "2-digit", minute: "2-digit" })
            : "";
          const senderTag = m.isAdmin ? `${esc(m.senderName)} (Admin)` : esc(m.senderName || "Player");
          const avatarHtml = buildAvatarInnerHtml({
            name: m.senderName,
            avatarId: m.avatarId || "initial",
            photoURL: m.photoURL || ""
          });
          const safeImg = sanitizeSafeUrl(m.imageUrl || "", true);
          const safeVoice = sanitizeSafeAudioDataUrl(m.voiceUrl || "");
          const durSec = Math.max(0, Math.round(Number(m.voiceDuration || 0)));
          const durTag = durSec > 0 ? ` (${durSec} সেকেন্ড)` : "";

          return `
            <div class="chat-msg-row ${mine ? "is-mine" : ""}">
              <div class="chat-msg-avatar">${avatarHtml}</div>
              <div class="chat-msg-bubble">
                <div class="chat-msg-head">
                  <span class="chat-msg-sender ${m.isAdmin ? "is-admin" : ""}">${senderTag}</span>
                  <span class="chat-msg-time">${esc(timeTxt)}</span>
                  ${canDel ? `<button type="button" class="chat-del-btn" data-del-chat-msg="${esc(m.id)}">ডিলিট</button>` : ""}
                </div>
                ${m.text ? `<div>${esc(m.text)}</div>` : ""}
                ${
                  safeImg
                    ? `<img src="${esc(safeImg)}" alt="Shared photo" class="chat-msg-image" data-chat-zoom="${esc(safeImg)}" referrerpolicy="no-referrer" loading="lazy" />`
                    : ""
                }
                ${
                  safeVoice
                    ? `<div class="chat-msg-audio-wrap">
                         <span class="chat-msg-audio-meta">ভয়েস মেসেজ${esc(durTag)}</span>
                         <audio controls preload="metadata" class="chat-msg-audio" src="${esc(safeVoice)}"></audio>
                       </div>`
                    : ""
                }
              </div>
            </div>
          `;
        })
        .join("");

      feedEl.scrollTop = feedEl.scrollHeight;
    },
    (err) => {
      if (feedEl) {
        feedEl.innerHTML = `<div class="empty-state">চ্যাট লোড করতে সমস্যা হয়েছে।</div>`;
      }
      console.warn("Community chat snapshot error:", err);
    }
  );

  feedEl?.addEventListener("click", async (e) => {
    const zoomImg = e.target.closest("[data-chat-zoom]");
    if (zoomImg) {
      openChatImageLightbox(zoomImg.dataset.chatZoom);
      return;
    }
    const delBtn = e.target.closest("[data-del-chat-msg]");
    if (!delBtn) return;
    const msgId = delBtn.dataset.delChatMsg;
    if (!msgId) return;
    try {
      await deleteDoc(doc(db, "community_chat", msgId));
    } catch (err) {
      showToast("মেসেজ ডিলিট ব্যর্থ: " + (err.message || ""), "error");
    }
  });

  imgInputEl?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (state.profile.banned) {
      e.target.value = "";
      return showToast("ব্যান করা অ্যাকাউন্ট থেকে ছবি পাঠানো যাবে না।", "error");
    }
    try {
      pendingImageDataUrl = await compressImageFileToDataUrl(file, 720, 0.65, 220000);
      renderPendingBar();
      textInputEl?.focus();
    } catch (err) {
      showToast(err.message || "ছবি প্রস্তুত করা যায়নি।", "error");
    } finally {
      e.target.value = "";
    }
  });

  voiceBtnEl?.addEventListener("click", async () => {
    ensureAudioContextUnlocked();
    if (state.profile.banned) {
      return showToast("ব্যান করা অ্যাকাউন্ট থেকে ভয়েস পাঠানো যাবে না।", "error");
    }
    if (mediaRecorder && mediaRecorder.state === "recording") {
      stopRecordingResources(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof window.MediaRecorder === "undefined") {
      return showToast("আপনার ব্রাউজারে ভয়েস মেসেজ রেকর্ড সাপোর্ট নেই।", "warning");
    }

    try {
      audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
      const supportedMime = candidates.find((m) => typeof MediaRecorder.isTypeSupported === "function" && MediaRecorder.isTypeSupported(m)) || "";
      const options = supportedMime ? { mimeType: supportedMime, audioBitsPerSecond: 16000 } : { audioBitsPerSecond: 16000 };
      const chunks = [];
      recCancelRequested = false;
      mediaRecorder = new MediaRecorder(audioStream, options);

      mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      mediaRecorder.onstop = () => {
        const wasCancelled = recCancelRequested;
        const durationSec = Math.min(60, Math.max(1, Math.round((Date.now() - recStartMs) / 1000)));
        const usedMime = mediaRecorder?.mimeType || supportedMime || "audio/webm";
        if (audioStream) {
          audioStream.getTracks().forEach((t) => t.stop());
          audioStream = null;
        }
        if (recTimerInterval) {
          clearInterval(recTimerInterval);
          recTimerInterval = null;
        }
        voiceBtnEl?.classList.remove("recording");
        mediaRecorder = null;
        renderPendingBar();

        if (wasCancelled || !chunks.length) return;

        const blob = new Blob(chunks, { type: usedMime });
        const reader = new FileReader();
        reader.onerror = () => showToast("ভয়েস মেসেজ প্রসেস করতে সমস্যা হয়েছে।", "error");
        reader.onload = async () => {
          const dataUrl = sanitizeSafeAudioDataUrl(String(reader.result || ""));
          if (!dataUrl || dataUrl.length > 250000) {
            return showToast("ভয়েস মেসেজটি একটু বেশি বড় হয়ে গেছে (সর্বোচ্চ ২৫ সেকেন্ড পাঠান)।", "warning");
          }
          const nowMs = Date.now();
          const msgId = `msg_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
          if (sendBtnEl) sendBtnEl.disabled = true;
          try {
            await setDoc(doc(db, "community_chat", msgId), {
              id: msgId,
              uid: state.user.uid,
              numericId: Number(state.profile.numericId || 100001),
              senderName: String(state.profile.name || "Player").slice(0, 80),
              senderUsername: String(state.profile.username || "").slice(0, 40),
              avatarId: String(state.profile.avatarId || "initial").slice(0, 24),
              photoURL: String(state.profile.photoURL || "").slice(0, 150000),
              isAdmin: Boolean(state.isAdmin),
              msgType: "voice",
              voiceUrl: dataUrl,
              voiceDuration: durationSec,
              createdAtMs: nowMs,
              createdAt: serverTimestamp()
            });
            playUiSound("chat_send");
          } catch (err) {
            showToast("ভয়েস পাঠানো যায়নি: " + (err.message || ""), "error");
          } finally {
            if (sendBtnEl) sendBtnEl.disabled = false;
          }
        };
        reader.readAsDataURL(blob);
      };

      pendingImageDataUrl = "";
      recStartMs = Date.now();
      mediaRecorder.start(250);
      voiceBtnEl.classList.add("recording");
      renderPendingBar();

      recTimerInterval = setInterval(() => {
        const elapsed = Math.floor((Date.now() - recStartMs) / 1000);
        const timerEl = document.getElementById("chatRecTimer");
        if (timerEl) {
          const mm = Math.floor(elapsed / 60);
          const ss = String(elapsed % 60).padStart(2, "0");
          timerEl.textContent = `${mm}:${ss}`;
        }
        if (elapsed >= 25) {
          stopRecordingResources(false);
        }
      }, 250);
    } catch (err) {
      if (audioStream) {
        audioStream.getTracks().forEach((t) => t.stop());
        audioStream = null;
      }
      mediaRecorder = null;
      showToast("মাইক্রোফোন পারমিশন পাওয়া যায়নি বা চালু করা যায়নি।", "warning");
    }
  });

  document.getElementById("communityChatForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    ensureAudioContextUnlocked();
    if (mediaRecorder && mediaRecorder.state === "recording") {
      stopRecordingResources(false);
      return;
    }
    const text = (textInputEl?.value || "").trim().slice(0, 300);
    if (!text && !pendingImageDataUrl) return;
    if (state.profile.banned) {
      return showToast("ব্যান করা অ্যাকাউন্ট থেকে মেসেজ পাঠানো যাবে না।", "error");
    }
    const nowMs = Date.now();
    const msgId = `msg_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
    const payload = {
      id: msgId,
      uid: state.user.uid,
      numericId: Number(state.profile.numericId || 100001),
      senderName: String(state.profile.name || "Player").slice(0, 80),
      senderUsername: String(state.profile.username || "").slice(0, 40),
      avatarId: String(state.profile.avatarId || "initial").slice(0, 24),
      photoURL: String(state.profile.photoURL || "").slice(0, 150000),
      isAdmin: Boolean(state.isAdmin),
      msgType: pendingImageDataUrl ? "image" : "text",
      createdAtMs: nowMs,
      createdAt: serverTimestamp()
    };
    if (text) payload.text = text;
    if (pendingImageDataUrl) payload.imageUrl = pendingImageDataUrl;

    if (sendBtnEl) sendBtnEl.disabled = true;
    try {
      await setDoc(doc(db, "community_chat", msgId), payload);
      playUiSound("chat_send");
      if (textInputEl) textInputEl.value = "";
      pendingImageDataUrl = "";
      renderPendingBar();
    } catch (err) {
      showToast("মেসেজ পাঠানো যায়নি: " + (err.message || ""), "error");
    } finally {
      if (sendBtnEl) sendBtnEl.disabled = false;
    }
  });
}

function openCommunityChatModal() {
  openCommunityChatPage();
}

function resolveAiSupportReply(queryText) {
  const q = String(queryText || "").toLowerCase().trim();
  const cfg = state.appConfig || DEFAULT_APP_CONFIG;
  const lim = cfg.limits || DEFAULT_APP_CONFIG.limits;
  const pm = cfg.paymentMethods || DEFAULT_APP_CONFIG.paymentMethods;
  const faqs = Array.isArray(cfg.faqs) ? cfg.faqs : DEFAULT_APP_CONFIG.faqs;

  if (/deposit|ডিপোজিট|টাকা যোগ|add money|bkash|বিকাশ|nagad|নগদ|rocket|রকেট|trx/i.test(q)) {
    return `ডিপোজিট করতে ওয়ালেট ট্যাবে যান এবং ${pm.bkash?.number || "017..."} (bKash), ${pm.nagad?.number || "018..."} (Nagad) অথবা ${pm.rocket?.number || "019..."} (Rocket) নম্বরে Send Money করে TrxID সাবমিট করুন। সর্বনিম্ন ডিপোজিট ৳${lim.minDeposit} এবং সর্বোচ্চ ৳${lim.maxDeposit}।`;
  }
  if (/withdraw|উইথড্র|টাকা তুল|cash out|পেমেন্ট/i.test(q)) {
    const timeNote = lim.withdrawTimeEnabled
      ? `উইথড্র সময়: প্রতিদিন ${formatWithdrawWindowBD(lim.withdrawStartTime || "09:00", lim.withdrawEndTime || "22:00")}।`
      : "উইথড্র সিস্টেম বর্তমানে ২৪ ঘণ্টা চালু আছে।";
    return `ম্যাচ জেতার Winning Balance থেকে সরাসরি bKash, Nagad বা Rocket-এ উইথড্র করা যায়। সর্বনিম্ন উইথড্র ৳${lim.minWithdraw}, সর্বোচ্চ ৳${lim.maxWithdraw} এবং দিনে সর্বোচ্চ ${lim.maxWithdrawPerDay} বার। ${timeNote}`;
  }
  if (/room|রুম|id|আইডি|pass|পাসওয়ার্ড|password|কখন পাব/i.test(q)) {
    return "অ্যান্টি-লিক সুরক্ষার জন্য টুর্নামেন্ট ম্যাচ শুরুর ঠিক ১০ মিনিট আগে জয়েন করা প্লেয়ারদের ম্যাচ কার্ডে 'Room ID দেখুন' বাটন আনলক হয়। আর কাস্টম চ্যালেঞ্জ (1v1/4v4) তৈরি করা প্লেয়ার নিজেই রুম আইডি ও পাসওয়ার্ড দেন।";
  }
  if (/diamond|ডায়মন্ড|topup|টপ|টপআপ|membership|মেম্বারশিপ/i.test(q)) {
    return cfg.topupEnabled === false
      ? "ডায়মন্ড শপ এই মুহূর্তে অ্যাডমিন সাময়িকভাবে বন্ধ রেখেছেন। চালু হলে ওয়ালেট > ডায়মন্ড শপ থেকে কিনতে পারবেন।"
      : "ওয়ালেট > ডায়মন্ড শপ থেকে পছন্দের ডায়মন্ড বা মেম্বারশিপ প্যাকেজ বেছে নিয়ে Free Fire UID দিন। আপনার Deposit বা Winning ব্যালেন্স থেকেই পেমেন্ট হবে।";
  }
  if (/custom|কাস্টম|challenge|চ্যালেঞ্জ|1v1|2v2|4v4/i.test(q)) {
    return cfg.customChallengeEnabled === false
      ? "কাস্টম চ্যালেঞ্জ (Create/তৈরী) সাময়িকভাবে বন্ধ রয়েছে।"
      : `কাস্টম চ্যালেঞ্জ পেজ থেকে আপনি 1v1/2v2/4v4 রুম তৈরি বা একসেপ্ট করতে পারেন। প্ল্যাটফর্ম কমিশন ${lim.customChallengeCommissionPercent ?? 10}%। ম্যাচ শেষে স্ক্রিনশট আপলোড করলে অ্যাডমিন বিজয়ীকে প্রাইজ দেবেন।`;
  }
  if (/refer|রেফার|bonus|বোনাস|spin|স্পিন|daily/i.test(q)) {
    return `প্রতি সফল রেফারে পাবেন ৳${lim.referralBonusAmount || 15} বোনাস! এছাড়া হোম স্ক্রিনের ডেইলি বোনাস (৳${lim.dailyBonusAmount || 5}) এবং ডেইলি লাকি স্পিন থেকেও ফ্রি বোনাস জেতা যায়।`;
  }
  if (/rule|নিয়ম|hack|হ্যাক|emulator|এমুলেটর|ban|ব্যান|report|রিপোর্ট/i.test(q)) {
    return "হ্যাক, ফাইল ইউজ, টিমিং বা অনুমোদন ছাড়া এমুলেটর ব্যবহার করলে অ্যাকাউন্ট স্থায়ীভাবে ব্যান করা হয়। হ্যাকার দেখলে ম্যাচ কার্ডের Report বাটনে প্রমাণসহ রিপোর্ট করুন।";
  }

  const faqHit = faqs.find((f) => {
    const hay = `${f.question} ${f.answer}`.toLowerCase();
    return q.split(/\s+/).some((w) => w.length > 2 && hay.includes(w));
  });
  if (faqHit) return faqHit.answer;

  return "দুঃখিত, এই বিষয়টি স্পষ্টভাবে বোঝা যায়নি। অনুগ্রহ করে নিচের যেকোনো টপিক সিলেক্ট করুন অথবা সরাসরি অ্যাডমিনের সাথে কথা বলতে নিচের 'Direct Support' বাটনে চাপুন।";
}

function openAiSupportModal() {
  const quickTopics = [
    "bKash/Nagad ডিপোজিট নিয়ম",
    "উইথড্র সময় ও লিমিট",
    "Room ID কখন পাবো?",
    "ডায়মন্ড টপ-আপ নিয়ম",
    "রেফার ও ডেইলি বোনাস",
    "খেলা ও হ্যাকিং নিয়ম"
  ];

  const messages = [
    {
      sender: "ai",
      text: "স্বাগতম BooyahDesk AI Support-এ! ডিপোজিট, উইথড্র, Room ID, ডায়মন্ড শপ বা ম্যাচের নিয়ম সম্পর্কে যেকোনো প্রশ্ন করুন।"
    }
  ];

  document.getElementById("infoModalTitle").textContent = "AI Support (ইনস্ট্যান্ট অ্যাসিস্ট্যান্ট)";
  document.getElementById("infoModalBody").innerHTML = `
    <div class="ai-support-wrap">
      <div class="ai-chip-row" id="aiTopicChips">
        ${quickTopics.map((t) => `<button type="button" class="ai-topic-chip" data-ai-q="${esc(t)}">${esc(t)}</button>`).join("")}
      </div>
      <div id="aiSupportFeed" class="chat-modal-feed" style="height:min(40vh,300px);"></div>
      <form id="aiSupportForm" class="chat-compose-form">
        <input id="aiSupportInput" type="text" maxlength="200" required placeholder="আপনার প্রশ্ন লিখুন..." autocomplete="off" />
        <button type="submit" class="btn btn-primary btn-sm">জিজ্ঞাসা করুন</button>
      </form>
      <button type="button" id="aiGoDirectSupportBtn" class="btn btn-outline btn-sm btn-full">সরাসরি অ্যাডমিন সাপোর্ট (Support) দেখুন</button>
    </div>
  `;
  openModal("infoModal");

  const renderAiMsgs = () => {
    const feed = document.getElementById("aiSupportFeed");
    if (!feed) return;
    feed.innerHTML = messages
      .map(
        (m) => `
        <div class="chat-msg-row ${m.sender === "user" ? "is-mine" : ""}">
          <div class="chat-msg-avatar">${m.sender === "ai" ? "AI" : "ME"}</div>
          <div class="chat-msg-bubble">
            <div class="chat-msg-head">
              <span class="chat-msg-sender ${m.sender === "ai" ? "is-admin" : ""}">${m.sender === "ai" ? "BooyahDesk AI" : "আপনি"}</span>
            </div>
            <div>${esc(m.text)}</div>
          </div>
        </div>`
      )
      .join("");
    feed.scrollTop = feed.scrollHeight;
  };
  renderAiMsgs();

  const askQuestion = (text) => {
    const clean = String(text || "").trim();
    if (!clean) return;
    messages.push({ sender: "user", text: clean });
    messages.push({ sender: "ai", text: resolveAiSupportReply(clean) });
    renderAiMsgs();
  };

  document.querySelectorAll("[data-ai-q]").forEach((chip) => {
    chip.addEventListener("click", () => askQuestion(chip.dataset.aiQ));
  });

  document.getElementById("aiSupportForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const inp = document.getElementById("aiSupportInput");
    const val = inp?.value || "";
    if (!val.trim()) return;
    if (inp) inp.value = "";
    askQuestion(val);
  });

  document.getElementById("aiGoDirectSupportBtn")?.addEventListener("click", () => {
    openDirectSupportModal();
  });
}

function openDirectSupportModal() {
  const sl = state.appConfig.socialLinks || DEFAULT_APP_CONFIG.socialLinks;
  const channels = [
    { name: "Facebook", desc: "অফিসিয়াল পেজ, গ্রুপ ও টুর্নামেন্ট নিউজ", url: sanitizeSafeUrl(sl.facebook || "") },
    { name: "Telegram", desc: "সবচেয়ে দ্রুত ম্যাচ ও পেমেন্ট সাপোর্ট", url: sanitizeSafeUrl(sl.telegram || "") },
    { name: "YouTube", desc: "লাইভ ম্যাচ ও টিউটোরিয়াল ভিডিও", url: sanitizeSafeUrl(sl.youtube || "") },
    { name: "WhatsApp", desc: "সরাসরি মেসেজ করে সমাধান পান", url: sanitizeSafeUrl(sl.whatsapp || "") },
    { name: "Instagram", desc: "কমিউনিটি হাইলাইটস ও স্টোরি", url: sanitizeSafeUrl(sl.instagram || "") },
    { name: "TikTok", desc: "গেমিং শর্ট ক্লিপস ও হাইলাইটস", url: sanitizeSafeUrl(sl.tiktok || "") },
    { name: "Twitter (X)", desc: "ইনস্ট্যান্ট অ্যানাউন্সমেন্ট ও আপডেট", url: sanitizeSafeUrl(sl.twitter || "") },
    { name: "Discord", desc: "প্লেয়ার কমিউনিটি ও ভয়েস সাপোর্ট", url: sanitizeSafeUrl(sl.discord || "") }
  ].filter((c) => Boolean(c.url));

  document.getElementById("infoModalTitle").textContent = "Support (সরাসরি সাপোর্ট)";
  document.getElementById("infoModalBody").innerHTML = `
    <div class="stack-form">
      <p class="row-sub">যেকোনো ডিপোজিট, উইথড্র বা রুম সমস্যায় আমাদের অফিসিয়াল চ্যানেলে যোগাযোগ করুন:</p>
      ${
        channels.length
          ? `<div class="support-channel-list">
               ${channels
                 .map(
                   (c) => `
                 <a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer" class="support-channel-card">
                   <div>
                     <strong style="display:block;font-size:14px;">${esc(c.name)}</strong>
                     <span class="row-sub">${esc(c.desc)}</span>
                   </div>
                   <span class="btn btn-sky btn-xs">যোগাযোগ &#8599;</span>
                 </a>`
                 )
                 .join("")}
             </div>`
          : `<div class="empty-state">এই মুহূর্তে কোনো সাপোর্ট লিংক সেট করা হয়নি।</div>`
      }
      <button type="button" id="supportOpenAiBtn" class="btn btn-outline btn-sm btn-full">AI Support-এ তাৎক্ষণিক উত্তর দেখুন</button>
    </div>
  `;
  openModal("infoModal");
  document.getElementById("supportOpenAiBtn")?.addEventListener("click", () => openAiSupportModal());
}

function renderRulesView() {
  const container = document.getElementById("rulesCardsContainer");
  if (!container) return;

  const rulesList = Array.isArray(state.appConfig?.gameRules) && state.appConfig.gameRules.length
    ? state.appConfig.gameRules
    : DEFAULT_APP_CONFIG.gameRules;

  if (!rulesList.length) {
    container.innerHTML = `<div class="empty-state">এই মুহূর্তে কোনো গেম রুলস যুক্ত করা হয়নি।</div>`;
    return;
  }

  container.innerHTML = rulesList
    .map((r, idx) => {
      const thumb = sanitizeSafeUrl(r.imageUrl || "", true) || "./cat-br.jpg";
      const name = String(r.name || "GAME RULES").trim();
      const subtitle = String(r.subtitle || "Game rules and regulations").trim();
      const details = String(r.rules || "সততার সাথে খেলুন। কোনো হ্যাক বা টিমিং করা যাবে না।").trim();
      return `
        <details class="rules-fz-card" ${idx === 0 ? "open" : ""}>
          <summary class="rules-fz-summary">
            <div class="rules-fz-thumb">
              <img src="${esc(thumb)}" alt="${esc(name)}" referrerpolicy="no-referrer" />
            </div>
            <div class="rules-fz-meta">
              <h3 class="rules-fz-title">${esc(name)}</h3>
              <p class="rules-fz-sub">${esc(subtitle)}</p>
            </div>
            <span class="rules-fz-chevron" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4">
                <path stroke-linecap="round" stroke-linejoin="round" d="M6 9l6 6 6-6"/>
              </svg>
            </span>
          </summary>
          <div class="rules-fz-body">${esc(details)}</div>
        </details>
      `;
    })
    .join("");
}

function openGameRulesModal() {
  state.rulesReturnView = state.activeView && state.activeView !== "rules" ? state.activeView : "profile";
  navigateTo("rules");
}

function getPrivacyPolicyConfig() {
  const def = DEFAULT_APP_CONFIG.privacyPolicy;
  const raw = state.appConfig?.privacyPolicy || {};
  const sl = state.appConfig?.socialLinks || {};
  const dev = state.appConfig?.developerInfo || {};

  const normalizeLines = (val, fallback) => {
    if (Array.isArray(val)) return val.map((s) => String(s || "").trim()).filter(Boolean);
    if (typeof val === "string") return val.split("\n").map((s) => s.trim()).filter(Boolean);
    return fallback;
  };

  const sec1Groups = Array.isArray(raw.sec1Groups) && raw.sec1Groups.length
    ? raw.sec1Groups.map((g, i) => ({
        heading: String(g?.heading || def.sec1Groups[i]?.heading || "Details").trim(),
        items: normalizeLines(g?.items, def.sec1Groups[i]?.items || [])
      }))
    : structuredClone(def.sec1Groups);

  const sec2Rows = Array.isArray(raw.sec2Rows) && raw.sec2Rows.length
    ? raw.sec2Rows
        .map((r) => ({
          purpose: String(r?.purpose || "").trim(),
          infoUsed: String(r?.infoUsed || "").trim()
        }))
        .filter((r) => r.purpose || r.infoUsed)
    : structuredClone(def.sec2Rows);

  const sec6Cards = Array.isArray(raw.sec6Cards) && raw.sec6Cards.length
    ? raw.sec6Cards
        .map((c) => ({
          title: String(c?.title || "").trim(),
          desc: String(c?.desc || "").trim()
        }))
        .filter((c) => c.title || c.desc)
    : structuredClone(def.sec6Cards);

  const resolvedTitle =
    !raw.title || String(raw.title).trim() === "Privacy Policy & Fair Play Rules"
      ? "Privacy Policy"
      : String(raw.title).trim();

  return {
    title: resolvedTitle,
    lastUpdated: String(raw.lastUpdated || def.lastUpdated).trim(),
    brandName: String(raw.brandName || BRAND_CONFIG.brandName || def.brandName).trim(),
    tagline: String(raw.tagline || def.tagline).trim(),
    introText: String(raw.introText || def.introText).trim(),
    sec1Title: String(raw.sec1Title || def.sec1Title).trim(),
    sec1Groups,
    sec2Title: String(raw.sec2Title || def.sec2Title).trim(),
    sec2Rows,
    sec3Title: String(raw.sec3Title || def.sec3Title).trim(),
    sec3Items: normalizeLines(raw.sec3Items, def.sec3Items),
    sec4Title: String(raw.sec4Title || def.sec4Title).trim(),
    sec4Items: normalizeLines(raw.sec4Items, def.sec4Items),
    sec4Alert: String(raw.sec4Alert ?? def.sec4Alert).trim(),
    sec5Title: String(raw.sec5Title || def.sec5Title).trim(),
    sec5Items: normalizeLines(raw.sec5Items, def.sec5Items),
    sec6Title: String(raw.sec6Title || def.sec6Title).trim(),
    sec6Cards,
    sec7Title: String(raw.sec7Title || def.sec7Title).trim(),
    sec7Text: String(raw.sec7Text ?? def.sec7Text).trim(),
    sec8Title: String(raw.sec8Title || def.sec8Title).trim(),
    sec8Text: String(raw.sec8Text ?? def.sec8Text).trim(),
    sec9Title: String(raw.sec9Title || def.sec9Title).trim(),
    contactPrompt: String(raw.contactPrompt || def.contactPrompt).trim(),
    telegramUrl: sanitizeSafeUrl(raw.telegramUrl || sl.telegram || "https://t.me") || "https://t.me",
    contactEmail: String(raw.contactEmail || dev.contactEmail || def.contactEmail).trim(),
    supportPageLabel: String(raw.supportPageLabel || def.supportPageLabel).trim()
  };
}

function renderPrivacyPolicyView() {
  const host = document.getElementById("privacyPageHost");
  if (!host) return;
  const pp = getPrivacyPolicyConfig();
  const sl = state.appConfig?.socialLinks || {};

  const tocSections = [
    { id: "pp-sec-1", num: "1.", title: pp.sec1Title },
    { id: "pp-sec-2", num: "2.", title: pp.sec2Title },
    pp.sec3Items.length ? { id: "pp-sec-3", num: "3.", title: pp.sec3Title } : null,
    { id: "pp-sec-4", num: "4.", title: pp.sec4Title },
    pp.sec5Items.length ? { id: "pp-sec-5", num: "5.", title: pp.sec5Title } : null,
    pp.sec6Cards.length ? { id: "pp-sec-6", num: "6.", title: pp.sec6Title } : null,
    pp.sec7Text ? { id: "pp-sec-7", num: "7.", title: pp.sec7Title } : null,
    pp.sec8Text ? { id: "pp-sec-8", num: "8.", title: pp.sec8Title } : null,
    { id: "pp-sec-9", num: "9.", title: pp.sec9Title }
  ].filter(Boolean);

  const tgLink = pp.telegramUrl || sanitizeSafeUrl(sl.telegram) || "https://t.me";
  const ytLink = sanitizeSafeUrl(sl.youtube);
  const fbLink = sanitizeSafeUrl(sl.facebook);
  const waLink = sanitizeSafeUrl(sl.whatsapp);

  const socialIconsHtml = [
    tgLink
      ? `<a class="pp-footer-social-btn" href="${esc(tgLink)}" target="_blank" rel="noopener noreferrer" aria-label="Telegram"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path stroke-linecap="round" stroke-linejoin="round" d="M21 4L3 11.2l6.3 2.3L18 7.5l-6.6 7.5v5l3.5-3.4 4 2.9L21 4z"/></svg></a>`
      : "",
    ytLink
      ? `<a class="pp-footer-social-btn" href="${esc(ytLink)}" target="_blank" rel="noopener noreferrer" aria-label="YouTube"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="6" width="18" height="12" rx="3.5"/><polygon points="10,9.5 15.5,12 10,14.5" fill="currentColor" stroke="none"/></svg></a>`
      : "",
    fbLink
      ? `<a class="pp-footer-social-btn" href="${esc(fbLink)}" target="_blank" rel="noopener noreferrer" aria-label="Facebook"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path stroke-linecap="round" stroke-linejoin="round" d="M14 8h3V4h-3a4 4 0 00-4 4v3H7v4h3v6h4v-6h3l1-4h-4V8a1 1 0 011-1z"/></svg></a>`
      : "",
    waLink
      ? `<a class="pp-footer-social-btn" href="${esc(waLink)}" target="_blank" rel="noopener noreferrer" aria-label="WhatsApp"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path stroke-linecap="round" stroke-linejoin="round" d="M20 11.5a8.5 8.5 0 01-12.6 7.4L4 20l1.1-3.3A8.5 8.5 0 1120 11.5z"/></svg></a>`
      : ""
  ]
    .filter(Boolean)
    .join("");

  const cleanEmail = pp.contactEmail || "support@booyahdesk.com";

  host.innerHTML = `
    <header class="pp-topbar">
      <div class="pp-topbar-inner">
        <div class="pp-topbar-left">
          <button type="button" id="ppBackBtn" class="pp-back-btn" aria-label="Back">&#10094;</button>
          <button type="button" id="ppBrandBackBtn" class="pp-brand-btn">
            <img src="${esc(getEffectiveAppLogoUrl())}" alt="${esc(pp.brandName)}" class="pp-brand-logo" />
            <span class="pp-brand-name">${esc(pp.brandName)}</span>
          </button>
        </div>
        <button type="button" id="ppMenuBtn" class="pp-menu-btn" aria-label="Quick Menu" aria-expanded="false">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/>
            <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/>
            <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/>
            <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>
          </svg>
        </button>
        <div id="ppQuickMenu" class="pp-quick-menu hidden">
          <button type="button" class="pp-quick-menu-item" data-pp-nav="back">&#8592; Back</button>
          <button type="button" class="pp-quick-menu-item" data-pp-nav="home">Home</button>
          <button type="button" class="pp-quick-menu-item" data-pp-nav="matches">Matches &amp; Results</button>
          <button type="button" class="pp-quick-menu-item" data-pp-nav="support">Support Page</button>
          <button type="button" class="pp-quick-menu-item" data-pp-nav="account">${state.user ? "Profile" : "Login / Register"}</button>
        </div>
      </div>
    </header>

    <div class="pp-container">
      <h1 class="pp-main-title">${esc(pp.title)}</h1>
      <p class="pp-updated">Last updated: ${esc(pp.lastUpdated)}</p>
      <p class="pp-intro">${esc(pp.introText)}</p>

      <hr class="pp-divider" />

      <div id="ppContentsBox" class="pp-contents-box">
        <button type="button" id="ppContentsToggle" class="pp-contents-toggle" aria-expanded="false">
          <span>Contents</span>
          <svg class="pp-contents-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M6 9l6 6 6-6" />
          </svg>
        </button>
        <div class="pp-contents-list">
          ${tocSections
            .map(
              (sec) => `
            <button type="button" class="pp-contents-link" data-pp-jump="${esc(sec.id)}">
              <span class="pp-sec-num">${esc(sec.num)}</span>
              <span>${esc(sec.title)}</span>
            </button>`
            )
            .join("")}
        </div>
      </div>

      <section id="pp-sec-1" class="pp-section">
        <h2 class="pp-sec-heading"><span class="pp-sec-num">1.</span><span>${esc(pp.sec1Title)}</span></h2>
        ${pp.sec1Groups
          .map(
            (g) => `
          <h3 class="pp-sub-heading">${esc(g.heading)}</h3>
          <ul class="pp-bullet-list">
            ${g.items.map((item) => `<li>${esc(item)}</li>`).join("")}
          </ul>`
          )
          .join("")}
      </section>

      <hr class="pp-divider" />

      <section id="pp-sec-2" class="pp-section">
        <h2 class="pp-sec-heading"><span class="pp-sec-num">2.</span><span>${esc(pp.sec2Title)}</span></h2>
        <div class="pp-table-card">
          <table class="pp-table">
            <thead>
              <tr>
                <th>Purpose</th>
                <th>Information used</th>
              </tr>
            </thead>
            <tbody>
              ${pp.sec2Rows
                .map(
                  (r) => `
                <tr>
                  <td class="pp-table-purpose">${esc(r.purpose)}</td>
                  <td class="pp-table-info">${esc(r.infoUsed)}</td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </section>

      ${
        pp.sec3Items.length
          ? `
      <hr class="pp-divider" />
      <section id="pp-sec-3" class="pp-section">
        <h2 class="pp-sec-heading"><span class="pp-sec-num">3.</span><span>${esc(pp.sec3Title)}</span></h2>
        <ul class="pp-bullet-list">
          ${pp.sec3Items.map((item) => `<li>${esc(item)}</li>`).join("")}
        </ul>
      </section>`
          : ""
      }

      <hr class="pp-divider" />

      <section id="pp-sec-4" class="pp-section">
        <h2 class="pp-sec-heading"><span class="pp-sec-num">4.</span><span>${esc(pp.sec4Title)}</span></h2>
        <ul class="pp-bullet-list">
          ${pp.sec4Items.map((item) => `<li>${esc(item)}</li>`).join("")}
        </ul>
        ${pp.sec4Alert ? `<div class="pp-alert-box">${esc(pp.sec4Alert)}</div>` : ""}
      </section>

      ${
        pp.sec5Items.length
          ? `
      <hr class="pp-divider" />
      <section id="pp-sec-5" class="pp-section">
        <h2 class="pp-sec-heading"><span class="pp-sec-num">5.</span><span>${esc(pp.sec5Title)}</span></h2>
        <ul class="pp-bullet-list">
          ${pp.sec5Items.map((item) => `<li>${esc(item)}</li>`).join("")}
        </ul>
      </section>`
          : ""
      }

      ${
        pp.sec6Cards.length
          ? `
      <hr class="pp-divider" />
      <section id="pp-sec-6" class="pp-section">
        <h2 class="pp-sec-heading"><span class="pp-sec-num">6.</span><span>${esc(pp.sec6Title)}</span></h2>
        <div class="pp-rights-stack">
          ${pp.sec6Cards
            .map(
              (c) => `
            <div class="pp-right-card">
              <strong>${esc(c.title)}</strong>
              <p>${esc(c.desc)}</p>
            </div>`
            )
            .join("")}
        </div>
      </section>`
          : ""
      }

      ${
        pp.sec7Text
          ? `
      <hr class="pp-divider" />
      <section id="pp-sec-7" class="pp-section">
        <h2 class="pp-sec-heading"><span class="pp-sec-num">7.</span><span>${esc(pp.sec7Title)}</span></h2>
        <p class="pp-paragraph">${esc(pp.sec7Text)}</p>
      </section>`
          : ""
      }

      ${
        pp.sec8Text
          ? `
      <hr class="pp-divider" />
      <section id="pp-sec-8" class="pp-section">
        <h2 class="pp-sec-heading"><span class="pp-sec-num">8.</span><span>${esc(pp.sec8Title)}</span></h2>
        <p class="pp-paragraph">${esc(pp.sec8Text)}</p>
      </section>`
          : ""
      }

      <hr class="pp-divider" />

      <section id="pp-sec-9" class="pp-section">
        <h2 class="pp-sec-heading"><span class="pp-sec-num">9.</span><span>${esc(pp.sec9Title)}</span></h2>
        <p class="pp-paragraph">${esc(pp.contactPrompt)}</p>
        <div class="pp-contact-stack">
          <a href="${esc(tgLink)}" target="_blank" rel="noopener noreferrer" class="pp-contact-btn primary">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M21 4L3 11.2l6.3 2.3L18 7.5l-6.6 7.5v5l3.5-3.4 4 2.9L21 4z"/>
            </svg>
            <span>Telegram Support</span>
          </a>
          <a href="mailto:${esc(cleanEmail)}" class="pp-contact-btn outline" id="ppEmailBtn">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="3" y="5" width="18" height="14" rx="2.5"/>
              <path stroke-linecap="round" stroke-linejoin="round" d="M3.5 7l8.5 6 8.5-6"/>
            </svg>
            <span>${esc(cleanEmail)}</span>
          </a>
          <button type="button" id="ppSupportPageBtn" class="pp-contact-btn outline">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M4 13a8 8 0 0116 0v3a2 2 0 01-2 2h-1.5v-5H20M4 13v3a2 2 0 002 2h1.5v-5H4m7.5 6.5h2"/>
            </svg>
            <span>${esc(pp.supportPageLabel || "Support page")}</span>
          </button>
        </div>
      </section>

      <footer class="pp-footer">
        <div class="pp-footer-brand">
          <img src="${esc(getEffectiveAppLogoUrl())}" alt="${esc(pp.brandName)}" />
          <strong>${esc(pp.brandName)}</strong>
        </div>
        <p class="pp-footer-tagline">${esc(pp.tagline)}</p>
        ${socialIconsHtml ? `<div class="pp-footer-socials">${socialIconsHtml}</div>` : ""}

        <div class="pp-footer-groups">
          <div>
            <h4 class="pp-footer-group-title">PLATFORM</h4>
            <div class="pp-footer-links">
              <button type="button" class="pp-footer-link" data-pp-footer="home">Web Application</button>
              <button type="button" class="pp-footer-link" data-pp-footer="download">Download App</button>
              <button type="button" class="pp-footer-link" data-pp-footer="results">Match Results</button>
            </div>
          </div>
          <div>
            <h4 class="pp-footer-group-title">ACCOUNT</h4>
            <div class="pp-footer-links">
              <button type="button" class="pp-footer-link" data-pp-footer="login">Login</button>
              <button type="button" class="pp-footer-link" data-pp-footer="register">Register</button>
            </div>
          </div>
          <div>
            <h4 class="pp-footer-group-title">HELP</h4>
            <div class="pp-footer-links">
              <button type="button" class="pp-footer-link is-active" data-pp-footer="top">Privacy Policy</button>
              <a class="pp-footer-link" href="${esc(tgLink)}" target="_blank" rel="noopener noreferrer">Telegram</a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  `;

  const goReturn = () => navigateTo(state.privacyReturnView || "home");
  document.getElementById("ppBackBtn")?.addEventListener("click", goReturn);
  document.getElementById("ppBrandBackBtn")?.addEventListener("click", goReturn);

  const menuBtn = document.getElementById("ppMenuBtn");
  const quickMenu = document.getElementById("ppQuickMenu");
  menuBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    const isHidden = quickMenu?.classList.toggle("hidden");
    menuBtn.setAttribute("aria-expanded", isHidden ? "false" : "true");
  });

  quickMenu?.addEventListener("click", (e) => {
    const item = e.target.closest("[data-pp-nav]");
    if (!item) return;
    quickMenu.classList.add("hidden");
    menuBtn?.setAttribute("aria-expanded", "false");
    const target = item.dataset.ppNav;
    if (target === "back") goReturn();
    else if (target === "home") navigateTo("home");
    else if (target === "matches") navigateTo("matches");
    else if (target === "support") openDirectSupportModal();
    else if (target === "account") {
      if (state.user) navigateTo("profile");
      else openAuthModal("login");
    }
  });

  host.onclick = (e) => {
    if (
      quickMenu &&
      !quickMenu.classList.contains("hidden") &&
      !e.target.closest("#ppQuickMenu") &&
      !e.target.closest("#ppMenuBtn")
    ) {
      quickMenu.classList.add("hidden");
      menuBtn?.setAttribute("aria-expanded", "false");
    }
  };

  const contentsBox = document.getElementById("ppContentsBox");
  const contentsToggle = document.getElementById("ppContentsToggle");
  contentsToggle?.addEventListener("click", () => {
    const isOpen = contentsBox?.classList.toggle("is-open");
    contentsToggle.setAttribute("aria-expanded", isOpen ? "true" : "false");
  });

  contentsBox?.addEventListener("click", (e) => {
    const jumpBtn = e.target.closest("[data-pp-jump]");
    if (!jumpBtn) return;
    const sec = document.getElementById(jumpBtn.dataset.ppJump);
    if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  document.getElementById("ppEmailBtn")?.addEventListener("click", () => {
    if (navigator.clipboard && cleanEmail) {
      navigator.clipboard.writeText(cleanEmail).catch(() => {});
    }
  });

  document.getElementById("ppSupportPageBtn")?.addEventListener("click", () => {
    openDirectSupportModal();
  });

  host.querySelectorAll("[data-pp-footer]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const act = btn.dataset.ppFooter;
      if (act === "home") navigateTo("home");
      else if (act === "download") document.getElementById("pwaInstallBtn")?.click();
      else if (act === "results") {
        state.matchTab = "results";
        navigateTo("matches");
        document.querySelector('[data-match-tab="results"]')?.click();
      } else if (act === "login") {
        if (state.user) navigateTo("profile");
        else openAuthModal("login");
      } else if (act === "register") {
        if (state.user) navigateTo("profile");
        else openAuthModal("register");
      } else if (act === "top") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  });
}

function openPrivacyPolicyModal() {
  state.privacyReturnView =
    state.activeView && state.activeView !== "privacy" ? state.activeView : "home";
  navigateTo("privacy");
}

function openDeveloperInfoModal() {
  const dev = {
    ...DEFAULT_APP_CONFIG.developerInfo,
    ...(state.appConfig.developerInfo || {})
  };
  const infoRows = [
    dev.developerName ? `<div><strong>Developer:</strong> ${esc(dev.developerName)}</div>` : "",
    dev.platform ? `<div><strong>Platform:</strong> ${esc(dev.platform)}</div>` : "",
    dev.website ? `<div><strong>Website:</strong> ${esc(dev.website)}</div>` : "",
    dev.coreEngine ? `<div><strong>Core Engine:</strong> ${esc(dev.coreEngine)}</div>` : "",
    dev.version ? `<div><strong>Version:</strong> ${esc(dev.version)}</div>` : "",
    dev.contactEmail ? `<div><strong>Contact:</strong> ${esc(dev.contactEmail)}</div>` : ""
  ]
    .filter(Boolean)
    .join("");

  document.getElementById("infoModalTitle").textContent = dev.title || "Developer Info";
  document.getElementById("infoModalBody").innerHTML = `
    <div class="stack-form">
      <div class="admin-item-card" style="margin:0;">
        ${dev.brandTitle ? `<h4 class="card-title" style="margin-bottom:4px;">${esc(dev.brandTitle)}</h4>` : ""}
        ${dev.subtitle ? `<p class="row-sub" style="white-space:pre-line;">${esc(dev.subtitle)}</p>` : ""}
        ${infoRows ? `<div style="margin-top:10px;display:flex;flex-direction:column;gap:6px;" class="row-sub">${infoRows}</div>` : ""}
      </div>
      ${
        dev.extraHeading || dev.extraText
          ? `<div class="admin-item-card" style="margin:0;">
               ${dev.extraHeading ? `<strong>${esc(dev.extraHeading)}</strong>` : ""}
               ${dev.extraText ? `<p class="row-sub" style="margin-top:4px;white-space:pre-line;">${esc(dev.extraText)}</p>` : ""}
             </div>`
          : ""
      }
    </div>
  `;
  openModal("infoModal");
}

function setupProfileForms() {
  document.getElementById("changeAvatarBtn")?.addEventListener("click", () => openAvatarAndCoverModal("avatar"));
  document.getElementById("changeCoverBtn")?.addEventListener("click", () => openAvatarAndCoverModal("cover"));
  document.getElementById("openEditInfoBtn")?.addEventListener("click", () => openEditInfoModal("info"));
  document.getElementById("openChangePassBtn")?.addEventListener("click", () => openChangePasswordModal());

  document.getElementById("profReferEarnBtn")?.addEventListener("click", () => {
    state.referReturnView = "profile";
    state.referTab = "info";
    navigateTo("refer");
  });
  document.getElementById("profTopPlayersBtn")?.addEventListener("click", () => navigateTo("leaderboard"));
  document.getElementById("profCommunityChatBtn")?.addEventListener("click", () => openCommunityChatModal());
  document.getElementById("profAiSupportBtn")?.addEventListener("click", () => openAiSupportModal());
  document.getElementById("profSupportBtn")?.addEventListener("click", () => openDirectSupportModal());
  document.getElementById("profRulesBtn")?.addEventListener("click", () => {
    state.rulesReturnView = "profile";
    navigateTo("rules");
  });
  document.getElementById("profDeveloperBtn")?.addEventListener("click", () => openDeveloperInfoModal());
  document.getElementById("profPrivacyBtn")?.addEventListener("click", () => openPrivacyPolicyModal());
}

// ============================================================================
// In-App 1v1 / 2v2 / 4v4 Custom Room Challenges (Create / Accept / Proof)
// ============================================================================
function compressImageFileToDataUrl(file, maxDim = 800, quality = 0.68, maxLength = 315000) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith("image/")) {
      reject(new Error("দয়া করে একটি সঠিক ছবি (PNG/JPG) সিলেক্ট করুন।"));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("ছবি পড়তে সমস্যা হয়েছে।"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("ছবিটি লোড করা যায়নি।"));
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w >= h) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          } else {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, w);
        canvas.height = Math.max(1, h);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        let dataUrl = canvas.toDataURL("image/jpeg", quality);
        if (dataUrl.length > maxLength) {
          dataUrl = canvas.toDataURL("image/jpeg", Math.min(0.45, quality * 0.65));
        }
        if (dataUrl.length > maxLength) {
          dataUrl = canvas.toDataURL("image/jpeg", 0.28);
        }
        if (dataUrl.length > maxLength) {
          reject(new Error("ছবির সাইজ অনেক বড়, অনুগ্রহ করে আরও ছোট ছবি দিন।"));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

function updateChallengePrizePreview() {
  const feeIn = document.getElementById("chEntryFee");
  const commLabel = document.getElementById("chCommLabel");
  const prizeEl = document.getElementById("chPrizePreviewVal");
  const poolEl = document.getElementById("chPoolPreviewVal");
  if (!feeIn || !commLabel || !prizeEl || !poolEl) return;

  const fee = Math.max(0, Number(feeIn.value || 0));
  const commPct = Math.min(50, Math.max(0, Number(state.appConfig.limits?.customChallengeCommissionPercent ?? 10)));
  const pool = fee * 2;
  const prize = Math.max(0, Math.round(pool * (1 - commPct / 100)));
  commLabel.textContent = `${commPct}%`;
  prizeEl.textContent = `৳${prize}`;
  poolEl.textContent = `৳${pool}`;
}

function resolveChallengePlayerInfo(uid, fallbackNumericId = 0, fallbackName = "", fallbackIgn = "") {
  const cleanUid = String(uid || "").trim();
  const lookup = cleanUid ? findParticipantLookupUser(cleanUid, state.adminUsers) : null;
  const numericId = Number(fallbackNumericId || lookup?.numericId || 0);
  const rawHandle = String(lookup?.username || (numericId ? `player_${numericId}` : "")).replace(/^@+/, "").trim();
  const displayName = String(lookup?.name || fallbackName || fallbackIgn || "Player").trim();
  return {
    uid: cleanUid,
    numericId,
    username: rawHandle,
    avatarUser: {
      name: displayName,
      photoURL: String(lookup?.photoURL || "").trim(),
      avatarId: String(lookup?.avatarId || "initial").trim()
    }
  };
}

function renderChallengePlayerRowHtml({
  roleLabel,
  ign,
  gameUid = "",
  numericId = 0,
  username = "",
  avatarUser = null,
  uidTagPrefix = "UID",
  waiting = false
}) {
  const safeId = Number(numericId || 0) > 0 ? `#${Number(numericId)}` : "";
  return `
    <div class="ch-player-row${waiting ? " is-waiting" : ""}">
      <div class="ch-player-avatar-col">
        <div class="ch-player-avatar">${waiting ? "?" : buildAvatarInnerHtml(avatarUser || { name: ign || "P" })}</div>
        <span class="ch-player-username" ${!waiting && username ? 'data-i18n-skip="true"' : ""}>${waiting ? "—" : username ? `@${esc(username)}` : "—"}</span>
      </div>
      <div class="ch-player-main">
        <div class="ch-player-line">
          <span>${esc(roleLabel)}: <strong ${!waiting ? 'data-i18n-skip="true"' : ""}>${esc(ign)}</strong></span>
          ${gameUid ? `<span class="ch-uid-tag" data-i18n-skip="true">${esc(uidTagPrefix)}: ${esc(gameUid)}</span>` : ""}
        </div>
      </div>
      ${safeId ? `<div class="ch-player-idcode"><span class="ch-player-numid tabular" data-i18n-skip="true">${esc(safeId)}</span></div>` : ""}
    </div>
  `;
}

function getCreateMatchRulesConfig() {
  const saved = state.appConfig?.createMatchRules;
  if (saved && String(saved.rules || "").trim()) {
    return {
      title: String(saved.title || "Create Match Rules").trim(),
      subtitle: String(saved.subtitle || "1v1 / 2v2 / 4v4 কাস্টম চ্যালেঞ্জ নিয়মাবলী").trim(),
      rules: String(saved.rules).trim()
    };
  }
  const list = Array.isArray(state.appConfig?.gameRules) && state.appConfig.gameRules.length
    ? state.appConfig.gameRules
    : DEFAULT_APP_CONFIG.gameRules;
  const matched = list.find((r) => r.id === "rule_create_match" || r.id === "rule_custom_challenge");
  if (matched && String(matched.rules || "").trim()) {
    return {
      title: String(matched.name || "Create Match Rules").trim(),
      subtitle: String(matched.subtitle || "1v1 / 2v2 / 4v4 কাস্টম চ্যালেঞ্জ নিয়মাবলী").trim(),
      rules: String(matched.rules).trim()
    };
  }
  return { ...DEFAULT_APP_CONFIG.createMatchRules };
}

function openChallengeRulesModal() {
  const cfg = getCreateMatchRulesConfig();
  document.getElementById("infoModalTitle").textContent = cfg.title || "Create Match Rules";
  document.getElementById("infoModalBody").innerHTML = `
    <div class="ch-rules-modal-box">
      ${cfg.subtitle ? `<p class="ch-rules-modal-sub">${esc(cfg.subtitle)}</p>` : ""}
      <div class="ch-rules-modal-body">${esc(cfg.rules || "")}</div>
    </div>
  `;
  openModal("infoModal");
}

function renderChallengeCardHTML(c, nowMs = Date.now()) {
  const uid = state.user?.uid || "";
  const isCreator = Boolean(uid && c.creatorUid === uid);
  const isOpponent = Boolean(uid && c.opponentUid === uid);
  const fee = Number(c.entryFee || 0);
  const commPct = Number(c.commissionPercent ?? state.appConfig.limits?.customChallengeCommissionPercent ?? 10);
  const pool = fee * 2;
  const prize = Number(c.winnerPrize || Math.round(pool * (1 - commPct / 100)));
  const timing = getChallengeTiming(c, nowMs);

  const statusLabels = {
    open:
      timing.phase === "grace"
        ? { text: "রিপাবলিশ সময়", cls: "status-rejected" }
        : { text: "Upcoming (ওপেন)", cls: "status-pending" },
    accepted: { text: "Live (খেলা চলছে)", cls: "status-approved" },
    proof_submitted: { text: "Completed (রিভিউ)", cls: "status-pending" },
    completed: { text: "Completed (সমাপ্ত)", cls: "status-paid" },
    cancelled: { text: "বাতিল / রিফান্ড", cls: "status-rejected" }
  };
  const st = statusLabels[c.status] || { text: c.status, cls: "status-pending" };

  let countdownHtml = "";
  if (c.status === "open" && timing.phase === "public") {
    countdownHtml = `<span class="ch-countdown-pill ${timing.remainingMs <= 60000 ? "is-urgent" : ""}" data-ch-countdown="${esc(c.id)}" data-ch-phase="public" data-ch-target-ms="${timing.expiresAt}">⏱ ${formatChallengeCountdownMmSs(timing.remainingMs)}</span>`;
  } else if (c.status === "open" && timing.phase === "grace") {
    countdownHtml = `<span class="ch-countdown-pill is-grace" data-ch-countdown="${esc(c.id)}" data-ch-phase="grace" data-ch-target-ms="${timing.graceExpiresAt}">⏳ ${formatChallengeCountdownMmSs(timing.remainingMs)}</span>`;
  }

  let actionsHtml = "";
  if (c.status === "open") {
    if (isCreator && timing.phase === "grace") {
      actionsHtml = `
        <button type="button" class="btn btn-primary btn-xs" data-republish-challenge="${esc(c.id)}">পুনরায় পাবলিশ</button>
        <button type="button" class="btn btn-danger-outline btn-xs" data-cancel-challenge="${esc(c.id)}">রিফান্ড (৳${fee})</button>
        <div class="ch-actions-right">
          <button type="button" class="btn btn-amber-outline btn-xs" data-challenge-rules="${esc(c.id)}">📜 রুলস</button>
        </div>
      `;
    } else if (isCreator) {
      actionsHtml = `
        <button type="button" class="btn btn-danger-outline btn-xs" data-cancel-challenge="${esc(c.id)}">বাতিল ও রিফান্ড (৳${fee})</button>
        <div class="ch-actions-right">
          <button type="button" class="btn btn-amber-outline btn-xs" data-challenge-rules="${esc(c.id)}">📜 রুলস</button>
        </div>
      `;
    } else if (state.user) {
      actionsHtml = `
        <button type="button" class="btn btn-primary btn-xs" style="flex:1;" data-accept-challenge="${esc(c.id)}">একসেপ্ট করুন (এন্ট্রি ফি ৳${fee})</button>
        <button type="button" class="btn btn-amber-outline btn-xs" data-challenge-rules="${esc(c.id)}">📜 রুলস</button>
      `;
    } else {
      actionsHtml = `
        <button type="button" class="btn btn-sky btn-xs" style="flex:1;" data-open-auth="login">লগইন করে একসেপ্ট করুন</button>
        <button type="button" class="btn btn-amber-outline btn-xs" data-challenge-rules="${esc(c.id)}">📜 রুলস</button>
      `;
    }
  } else if (c.status === "accepted" && (isCreator || isOpponent)) {
    actionsHtml = `
      <button type="button" class="btn btn-sky btn-xs" data-challenge-room="${esc(c.id)}">${isCreator ? "Room ID / Pass দিন" : "Room ID / Pass দেখুন"}</button>
      <button type="button" class="btn btn-amber-outline btn-xs ch-rules-mid-btn" data-challenge-rules="${esc(c.id)}">📜 রুলস</button>
      <div class="ch-actions-right">
        <button type="button" class="btn btn-indigo btn-xs" data-challenge-chat="${esc(c.id)}">💬 চ্যাট</button>
        <button type="button" class="btn btn-emerald btn-xs" data-challenge-proof="${esc(c.id)}">ফলাফল / প্রমাণ দিন</button>
      </div>
    `;
  } else if (c.status === "proof_submitted" && (isCreator || isOpponent)) {
    actionsHtml = `
      <button type="button" class="btn btn-sky btn-xs" data-challenge-room="${esc(c.id)}">Room ID / Pass</button>
      <button type="button" class="btn btn-amber-outline btn-xs ch-rules-mid-btn" data-challenge-rules="${esc(c.id)}">📜 রুলস</button>
      <div class="ch-actions-right">
        <button type="button" class="btn btn-indigo btn-xs" data-challenge-chat="${esc(c.id)}">💬 চ্যাট</button>
        <button type="button" class="btn btn-outline btn-xs" data-challenge-proof="${esc(c.id)}">প্রমাণ আপডেট</button>
      </div>
    `;
  } else if ((c.status === "completed" || c.status === "cancelled") && c.opponentUid && (isCreator || isOpponent)) {
    actionsHtml = `
      <button type="button" class="btn btn-amber-outline btn-xs" data-challenge-rules="${esc(c.id)}">📜 রুলস</button>
      <div class="ch-actions-right">
        <button type="button" class="btn btn-outline btn-xs" data-challenge-chat="${esc(c.id)}">💬 চ্যাট হিস্ট্রি</button>
      </div>
    `;
  }

  const creatorInfo = resolveChallengePlayerInfo(c.creatorUid, c.creatorNumericId, c.creatorName, c.creatorIgn);
  const hasOpp = Boolean(c.opponentUid || c.opponentIgn);
  const oppInfo = hasOpp
    ? resolveChallengePlayerInfo(c.opponentUid, c.opponentNumericId, c.opponentName, c.opponentIgn)
    : null;

  return `
  <article class="challenge-card ${c.status === "open" && timing.phase === "grace" ? "is-grace-period" : ""}">
    <div class="challenge-card-head">
      <div>
        <h3 class="row-title">${esc(c.title)}</h3>
        <p class="row-sub">${esc(c.mode)} · ${esc(c.map)} · কাস্টম রুম: Creator</p>
      </div>
      <div class="ch-head-status-col">
        <span class="status-label ${st.cls}">${esc(st.text)}</span>
        ${countdownHtml}
      </div>
    </div>

    <div class="challenge-meta-grid">
      <div><span>এন্ট্রি ফি</span><strong class="tabular">৳${fee}</strong></div>
      <div><span>উইনিং প্রাইজ</span><strong class="tabular" style="color:#34d399;">৳${prize}</strong></div>
      <div><span>প্ল্যাটফর্ম ফি</span><strong class="tabular">${commPct}%</strong></div>
    </div>

    <div class="challenge-players-row">
      ${renderChallengePlayerRowHtml({
        roleLabel: "তৈরি করেছেন",
        ign: c.creatorIgn || c.creatorName || "Player",
        gameUid: c.creatorGameUid || "",
        numericId: creatorInfo.numericId,
        username: creatorInfo.username,
        avatarUser: creatorInfo.avatarUser,
        uidTagPrefix: "UID"
      })}
      ${renderChallengePlayerRowHtml({
        roleLabel: "প্রতিপক্ষ",
        ign: hasOpp ? (c.opponentIgn || c.opponentName || "Player") : "অপেক্ষমাণ...",
        gameUid: hasOpp ? (c.opponentGameUid || "") : "",
        numericId: oppInfo?.numericId || 0,
        username: oppInfo?.username || "",
        avatarUser: oppInfo?.avatarUser || null,
        uidTagPrefix: "UID",
        waiting: !hasOpp
      })}
    </div>

    <p class="row-sub" style="white-space:pre-line;color:var(--text-primary);">${esc(c.rules || "")}</p>

    ${
      (isCreator || isOpponent) && (c.creatorProof || c.opponentProof)
        ? `<p class="row-sub" style="color:#38bdf8;">প্রমাণ: ${c.creatorProof ? "Creator দিয়েছেন ✓" : "Creator বাকি"} · ${c.opponentProof ? "Opponent দিয়েছেন ✓" : "Opponent বাকি"}</p>`
        : ""
    }
    ${
      c.status === "completed" && c.winnerIgn
        ? `<p class="row-sub" style="color:#34d399;font-weight:700;">🏆 বিজয়ী: ${esc(c.winnerIgn)} (৳${c.winnerPrize || prize})</p>`
        : ""
    }

    ${actionsHtml ? `<div class="challenge-actions-row">${actionsHtml}</div>` : ""}
  </article>`;
}

function renderChallengesView() {
  const openListEl = document.getElementById("openChallengesList");
  const disabledBox = document.getElementById("challengeDisabledNotice");
  const activeWrap = document.getElementById("challengeActiveWrap");
  const isEnabled = state.appConfig?.customChallengeEnabled !== false;

  if (disabledBox) disabledBox.classList.toggle("hidden", isEnabled);
  if (activeWrap) activeWrap.classList.toggle("hidden", !isEnabled);

  const homeCreateBtn = document.getElementById("openCustomChallengeBtn");
  if (homeCreateBtn) {
    homeCreateBtn.classList.toggle("is-disabled-shop", !isEnabled);
  }

  if (!openListEl) return;
  updateChallengePrizePreview();
  if (!isEnabled) return;

  const activeTab = state.challengeTab || "open";
  document.querySelectorAll("[data-challenge-tab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.challengeTab === activeTab);
  });
  document.querySelectorAll(".challenge-panel").forEach((p) => {
    p.classList.toggle("active", p.id === `challenge-panel-${activeTab}`);
  });

  const uid = state.user?.uid || "";
  const nowMs = Date.now();
  const isParticipantOrAdmin = (c) =>
    Boolean(state.isAdmin || (uid && (c.creatorUid === uid || c.opponentUid === uid)));

  document.querySelectorAll("[data-ch-filter]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.chFilter === state.challengeFilter);
  });

  const all = state.customChallenges || [];
  const filter = state.challengeFilter || "all";
  let filtered = [];

  if (filter === "upcoming") {
    filtered = all.filter((c) => c.status === "open" && getChallengeTiming(c, nowMs).phase === "public");
  } else if (filter === "live") {
    filtered = all.filter((c) => c.status === "accepted" && isParticipantOrAdmin(c));
  } else if (filter === "completed") {
    filtered = all.filter(
      (c) => (c.status === "proof_submitted" || c.status === "completed" || c.status === "cancelled") && isParticipantOrAdmin(c)
    );
  } else {
    // All: Live (only Creator/Opponent/Admin) + Upcoming within active 5-min window (everyone)
    filtered = all
      .filter(
        (c) =>
          (c.status === "open" && getChallengeTiming(c, nowMs).phase === "public") ||
          (c.status === "accepted" && isParticipantOrAdmin(c))
      )
      .sort((a, b) => {
        const aRank = a.status === "accepted" ? 0 : 1;
        const bRank = b.status === "accepted" ? 0 : 1;
        return aRank - bRank || (b.createdAtMs || 0) - (a.createdAtMs || 0);
      });
  }

  const emptyMsgMap = {
    all: `এই মুহূর্তে কোনো Upcoming বা আপনার Live চ্যালেঞ্জ নেই। "ম্যাচ তৈরী করুন" ট্যাবে গিয়ে নতুন চ্যালেঞ্জ তৈরি করুন!`,
    upcoming: `এই মুহূর্তে কোনো Upcoming কাস্টম চ্যালেঞ্জ নেই।`,
    live: state.user
      ? `আপনার কোনো Live কাস্টম চ্যালেঞ্জ নেই। Upcoming থেকে একসেপ্ট করুন অথবা নতুন তৈরি করুন।`
      : `আপনার Live কাস্টম চ্যালেঞ্জ দেখতে লগইন করুন।`,
    completed: state.user
      ? `আপনার কোনো Completed কাস্টম চ্যালেঞ্জ নেই।`
      : `আপনার Completed কাস্টম চ্যালেঞ্জ দেখতে লগইন করুন।`
  };

  openListEl.innerHTML = filtered.length
    ? filtered.map((c) => renderChallengeCardHTML(c, nowMs)).join("")
    : `<div class="empty-state">${emptyMsgMap[filter] || emptyMsgMap.all}</div>`;

  // Render "আমার" -> Created + Joined list
  const myListEl = document.getElementById("myChallengesList");
  const createdCountEl = document.getElementById("myChCreatedCount");
  const joinedCountEl = document.getElementById("myChJoinedCount");
  const mySubTab = state.myChallengeTab === "joined" ? "joined" : "created";

  document.querySelectorAll("[data-my-ch-tab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.myChTab === mySubTab);
  });

  const createdList = uid
    ? all
        .filter((c) => {
          if (c.creatorUid !== uid) return false;
          if (c.status === "open" && getChallengeTiming(c, nowMs).phase === "expired") return false;
          return true;
        })
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
    : [];
  const joinedList = uid
    ? all
        .filter((c) => c.opponentUid === uid)
        .sort((a, b) => (b.acceptedAtMs || b.createdAtMs || 0) - (a.acceptedAtMs || a.createdAtMs || 0))
    : [];

  if (createdCountEl) createdCountEl.textContent = createdList.length;
  if (joinedCountEl) joinedCountEl.textContent = joinedList.length;

  if (myListEl) {
    if (!state.user) {
      myListEl.innerHTML = `
        <div class="empty-state">
          <p style="margin-bottom:10px;">আপনার তৈরি করা এবং জয়েন করা কাস্টম রুম দেখতে লগইন করুন।</p>
          <button type="button" class="btn btn-primary btn-sm" data-open-auth="login">লগইন / রেজিস্টার</button>
        </div>
      `;
    } else {
      const targetList = mySubTab === "joined" ? joinedList : createdList;
      const myEmptyText =
        mySubTab === "joined"
          ? `আপনি এখনো কোনো কাস্টম রুম জয়েন বা একসেপ্ট করেননি।`
          : `আপনি এখনো কোনো কাস্টম রুম তৈরি করেননি। "ম্যাচ তৈরী করুন" ট্যাব থেকে রুম তৈরি করুন!`;
      myListEl.innerHTML = targetList.length
        ? targetList.map((c) => renderChallengeCardHTML(c, nowMs)).join("")
        : `<div class="empty-state">${myEmptyText}</div>`;
    }
  }

  const chUidsToResolve = [];
  [...filtered, ...createdList, ...joinedList].forEach((ch) => {
    if (ch?.creatorUid) chUidsToResolve.push(ch.creatorUid);
    if (ch?.opponentUid) chUidsToResolve.push(ch.opponentUid);
  });
  if (chUidsToResolve.length) {
    fetchMissingParticipantProfiles(chUidsToResolve);
  }
}

function openAcceptChallengeModal(cid) {
  if (state.appConfig?.customChallengeEnabled === false) {
    return showToast("Create / তৈরী বর্তমানে বন্ধ আছে।", "warning");
  }
  if (!state.user || !state.profile) return openAuthModal("login");
  if (requireVerifiedPhone(() => openAcceptChallengeModal(cid))) return;
  if (state.profile.banned) return showToast("আপনার অ্যাকাউন্ট ব্যান অবস্থায় রয়েছে।", "error");

  const c = state.customChallenges.find((x) => x.id === cid);
  if (!c || c.status !== "open") return showToast("এই চ্যালেঞ্জটি আর ওপেন নেই।", "warning");
  if (getChallengeTiming(c, Date.now()).phase !== "public") {
    renderChallengesView();
    return showToast("এই চ্যালেঞ্জটি একসেপ্ট করার ৫ মিনিট সময় শেষ হয়ে গেছে।", "warning");
  }
  if (c.creatorUid === state.user.uid) return showToast("আপনার নিজের তৈরি চ্যালেঞ্জ নিজে একসেপ্ট করতে পারবেন না।", "warning");

  const fee = Number(c.entryFee || 0);
  const totalBal = Number(state.profile.depositBalance || 0) + Number(state.profile.winningBalance || 0);

  document.getElementById("infoModalTitle").textContent = `চ্যালেঞ্জ একসেপ্ট: ${c.title}`;
  document.getElementById("infoModalBody").innerHTML = `
    <p class="card-desc">মোড: <strong>${esc(c.mode)}</strong> · ম্যাপ: <strong>${esc(c.map)}</strong> · এন্ট্রি ফি: <strong>৳${fee}</strong> (আপনার ব্যালেন্স: ৳${totalBal})</p>
    ${totalBal < fee ? `<p class="hint-text" style="color:#f87171;">পর্যাপ্ত ব্যালেন্স নেই! অনুগ্রহ করে ওয়ালেট থেকে ডিপোজিট করুন।</p>` : ""}
    <form id="acceptChallengeModalForm" class="stack-form">
      <div class="form-group">
        <label for="accOppIgn">আপনার Free Fire আইডির নাম (IGN)</label>
        <input id="accOppIgn" type="text" required maxlength="60" value="${esc(state.profile.ign || "")}" placeholder="যেমন: PRO_RAFI_BD" />
      </div>
      <div class="form-group">
        <label for="accOppGameUid">আপনার Free Fire UID</label>
        <input id="accOppGameUid" type="text" inputmode="numeric" required minlength="4" maxlength="30" value="${esc(state.profile.gameUid || "")}" placeholder="যেমন: 2458193041" />
      </div>
      <button type="submit" class="btn btn-primary btn-full" ${totalBal < fee ? "disabled" : ""}>কনফার্ম একসেপ্ট (৳${fee} কাটবে)</button>
    </form>
  `;
  openModal("infoModal");

  document.getElementById("acceptChallengeModalForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const oppIgn = document.getElementById("accOppIgn").value.trim().slice(0, 60);
    const oppGameUid = document.getElementById("accOppGameUid").value.trim().slice(0, 30);
    if (!oppIgn) return showToast("আপনার Free Fire আইডির নাম দিন।", "warning");
    if (oppGameUid.length < 4) return showToast("সঠিক Free Fire UID দিন।", "warning");

    if (submitBtn) submitBtn.disabled = true;
    try {
      await runTransaction(db, async (tx) => {
        const uRef = doc(db, "users", state.user.uid);
        const cRef = doc(db, "custom_challenges", cid);
        const [uSnap, cSnap] = await Promise.all([tx.get(uRef), tx.get(cRef)]);
        if (!uSnap.exists() || !cSnap.exists()) throw new Error("চ্যালেঞ্জ বা ইউজার পাওয়া যায়নি।");

        const uData = uSnap.data();
        const cData = cSnap.data();
        if (cData.status !== "open") throw new Error("দুঃখিত, এই চ্যালেঞ্জটি ইতিমধ্যে অন্য কেউ একসেপ্ট করেছে!");
        if (getChallengeTiming(cData, Date.now()).phase !== "public") {
          throw new Error("দুঃখিত, এই চ্যালেঞ্জটি একসেপ্ট করার ৫ মিনিট সময় শেষ হয়ে গেছে!");
        }
        if (cData.creatorUid === state.user.uid) throw new Error("নিজের চ্যালেঞ্জ একসেপ্ট করা যাবে না।");

        const chFee = Number(cData.entryFee || 0);
        let depBal = Number(uData.depositBalance || 0);
        let winBal = Number(uData.winningBalance || 0);
        if (depBal + winBal < chFee) throw new Error("আপনার ব্যালেন্সে পর্যাপ্ত টাকা নেই!");

        if (depBal >= chFee) {
          depBal -= chFee;
        } else {
          const rem = chFee - depBal;
          depBal = 0;
          winBal -= rem;
        }

        tx.update(uRef, {
          depositBalance: depBal,
          winningBalance: winBal,
          updatedAt: serverTimestamp()
        });

        tx.update(cRef, {
          opponentUid: state.user.uid,
          opponentNumericId: Number(uData.numericId || 0),
          opponentName: String(uData.name || "Player").slice(0, 80),
          opponentIgn: oppIgn,
          opponentGameUid: oppGameUid,
          opponentNote: "",
          status: "accepted",
          acceptedAtMs: Date.now(),
          updatedAt: serverTimestamp()
        });

        const txId = `tx_chacc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        tx.set(doc(db, "transactions", txId), {
          id: txId,
          uid: state.user.uid,
          type: "challenge_join",
          amount: -chFee,
          title: `কাস্টম চ্যালেঞ্জ একসেপ্ট: ${cData.title}`,
          description: `${cData.mode} vs ${cData.creatorIgn}`,
          balanceType: "deposit",
          createdAtMs: Date.now(),
          createdAt: serverTimestamp()
        });
      });

      closeModal("infoModal");
      state.challengeTab = "open";
      state.challengeFilter = "live";
      renderChallengesView();
      showToast("চ্যালেঞ্জ একসেপ্ট হয়েছে! Live সেকশন থেকে Room ID/Pass এবং প্রমাণ দেখুন।", "success");
    } catch (err) {
      showToast(err.message || "চ্যালেঞ্জ একসেপ্ট করতে সমস্যা হয়েছে।", "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

async function republishChallenge(cid, btnEl = null) {
  if (!state.user) return openAuthModal("login");
  if (btnEl) btnEl.disabled = true;
  try {
    await runTransaction(db, async (tx) => {
      const cRef = doc(db, "custom_challenges", cid);
      const cSnap = await tx.get(cRef);
      if (!cSnap.exists()) throw new Error("চ্যালেঞ্জ পাওয়া যায়নি।");
      const cData = cSnap.data();
      if (cData.creatorUid !== state.user.uid) {
        throw new Error("শুধুমাত্র ক্রিয়েটর এটি পুনরায় পাবলিশ করতে পারবেন।");
      }
      if (cData.status !== "open" || (cData.opponentUid && cData.opponentUid !== "")) {
        throw new Error("এই চ্যালেঞ্জটি আর ওপেন অবস্থায় নেই।");
      }
      const nowMs = Date.now();
      const timing = getChallengeTiming(cData, nowMs);
      if (Number(cData.republishCount || 0) >= 1) {
        throw new Error("এই চ্যালেঞ্জটি ইতিমধ্যে পুনরায় পাবলিশ করা হয়েছে।");
      }
      if (timing.phase !== "grace") {
        if (timing.phase === "public") throw new Error("চ্যালেঞ্জটি এখনো Upcoming তালিকায় লাইভ আছে।");
        throw new Error("পুনরায় পাবলিশের ১ মিনিট সময় শেষ হয়ে গেছে।");
      }

      const nextExpiresAtMs = nowMs + CHALLENGE_PUBLIC_WINDOW_MS;
      tx.update(cRef, {
        publishedAtMs: nowMs,
        expiresAtMs: nextExpiresAtMs,
        graceExpiresAtMs: nextExpiresAtMs,
        republishCount: 1,
        updatedAt: serverTimestamp()
      });
    });

    state.challengeTab = "open";
    state.challengeFilter = "upcoming";
    renderChallengesView();
    showToast("চ্যালেঞ্জ পুনরায় পাবলিশ হয়েছে! Upcoming-এ ৫ মিনিটের জন্য দেখা যাচ্ছে।", "success");
  } catch (err) {
    showToast(err.message || "পুনরায় পাবলিশ করতে সমস্যা হয়েছে।", "error");
    sweepExpiredOpenChallenges();
  } finally {
    if (btnEl && btnEl.isConnected) btnEl.disabled = false;
  }
}

async function cancelOpenChallenge(cid, btnEl = null) {
  if (!state.user) return openAuthModal("login");
  if (btnEl) btnEl.disabled = true;
  try {
    await runTransaction(db, async (tx) => {
      const uRef = doc(db, "users", state.user.uid);
      const cRef = doc(db, "custom_challenges", cid);
      const [uSnap, cSnap] = await Promise.all([tx.get(uRef), tx.get(cRef)]);
      if (!uSnap.exists() || !cSnap.exists()) throw new Error("চ্যালেঞ্জ পাওয়া যায়নি।");

      const uData = uSnap.data();
      const cData = cSnap.data();
      if (cData.creatorUid !== state.user.uid) throw new Error("শুধুমাত্র ক্রিয়েটর এটি বাতিল করতে পারবেন।");
      if (cData.status !== "open") throw new Error("কেউ একসেপ্ট করার পর আর ক্যানসেল করা যাবে না।");

      const refundAmt = Number(cData.entryFee || 0);
      tx.update(cRef, { status: "cancelled", resolvedAtMs: Date.now(), updatedAt: serverTimestamp() });
      tx.update(uRef, {
        depositBalance: Number(uData.depositBalance || 0) + refundAmt,
        lastChallengeRefundId: cid,
        updatedAt: serverTimestamp()
      });

      const txId = `tx_chref_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      tx.set(doc(db, "transactions", txId), {
        id: txId,
        uid: state.user.uid,
        challengeId: cid,
        type: "refund",
        amount: refundAmt,
        title: `কাস্টম চ্যালেঞ্জ বাতিল রিফান্ড: ${cData.title}`,
        description: `চ্যালেঞ্জ ওপেন অবস্থায় বাতিল হওয়ায় রিফান্ড`,
        balanceType: "deposit",
        createdAtMs: Date.now(),
        createdAt: serverTimestamp()
      });
    });
    showToast("চ্যালেঞ্জ বাতিল হয়েছে এবং এন্ট্রি ফি রিফান্ড করা হয়েছে!", "success");
  } catch (err) {
    showToast(err.message || "বাতিল করতে সমস্যা হয়েছে।", "error");
  } finally {
    if (btnEl && btnEl.isConnected) btnEl.disabled = false;
  }
}

async function openChallengeRoomModal(cid, forceReadOnly = false) {
  if (!state.user) return openAuthModal("login");
  const c = state.customChallenges.find((x) => x.id === cid);
  if (!c) return;
  const isCreator = Boolean(state.user && c.creatorUid === state.user.uid);
  const canEditRoom = isCreator && !forceReadOnly;

  document.getElementById("infoModalTitle").textContent = "কাস্টম চ্যালেঞ্জ Room ID ও Pass";
  document.getElementById("infoModalBody").innerHTML = `<p>লোড হচ্ছে...</p>`;
  openModal("infoModal");

  try {
    const snap = await getDoc(doc(db, "custom_challenges", cid, "private", "room"));
    const data = snap.exists() ? snap.data() : { roomId: "", roomPassword: "" };
    const rid = data.roomId || "এখনো সেট করা হয়নি";
    const rpass = data.roomPassword || "এখনো সেট করা হয়নি";

    document.getElementById("infoModalBody").innerHTML = `
      <p class="card-desc">চ্যালেঞ্জ: <strong>${esc(c.title)}</strong> · রুম তৈরি করবেন: <strong>Creator (${esc(c.creatorIgn)})</strong></p>
      <p class="row-sub" style="margin-bottom:8px;">
        Creator UID: <code>${esc(c.creatorGameUid || "---")}</code>
        ${c.opponentIgn ? ` · Opponent: <strong>${esc(c.opponentIgn)}</strong> (UID: <code>${esc(c.opponentGameUid || "---")}</code>)` : ""}
      </p>
      <div class="room-box">
        <div class="room-row">
          <div><span class="pay-label">Room ID</span><strong class="pay-number tabular">${esc(rid)}</strong></div>
          ${data.roomId ? `<button type="button" class="btn btn-outline btn-xs" id="copyChRidBtn">কপি</button>` : ""}
        </div>
        <div class="room-row">
          <div><span class="pay-label">Room Password</span><strong class="pay-number tabular">${esc(rpass)}</strong></div>
          ${data.roomPassword ? `<button type="button" class="btn btn-outline btn-xs" id="copyChRpassBtn">কপি</button>` : ""}
        </div>
      </div>
      ${
        canEditRoom
          ? `<form id="saveChallengeRoomForm" class="stack-form" style="margin-top:12px;">
              <div class="form-grid-2">
                <div class="form-group"><label>Room ID সেট/আপডেট করুন</label><input id="chRoomIdIn" required value="${esc(data.roomId || "")}" placeholder="Room ID" /></div>
                <div class="form-group"><label>Password</label><input id="chRoomPassIn" required value="${esc(data.roomPassword || "")}" placeholder="Password" /></div>
              </div>
              <button type="submit" class="btn btn-primary btn-full">Room ID/Pass সেভ করুন</button>
            </form>`
          : `<p class="hint-text" style="margin-top:10px;">${forceReadOnly ? "অ্যাডমিন ভিউ (শুধুমাত্র দেখার জন্য) — রুম আইডি ও পাসওয়ার্ড কাস্টম নির্মাতা সেট করেন।" : "কাস্টম নির্মাতা Room ID ও Password দিলে এখানে দেখতে পাবেন।"}</p>`
      }
    `;

    document.getElementById("copyChRidBtn")?.addEventListener("click", () => copyText(data.roomId, "Room ID কপি হয়েছে!"));
    document.getElementById("copyChRpassBtn")?.addEventListener("click", () => copyText(data.roomPassword, "Password কপি হয়েছে!"));
    document.getElementById("saveChallengeRoomForm")?.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const submitBtn = ev.target.querySelector('button[type="submit"]');
      const roomId = document.getElementById("chRoomIdIn").value.trim().slice(0, 60);
      const roomPassword = document.getElementById("chRoomPassIn").value.trim().slice(0, 60);
      if (!roomId || !roomPassword) {
        return showToast("সঠিক Room ID ও Password দিন।", "warning");
      }
      if (
        c.status === "accepted" &&
        c.roomProvided !== true &&
        Number(c.acceptedAtMs || 0) > 0 &&
        Date.now() >= Number(c.acceptedAtMs) + CHALLENGE_NO_ROOM_TIMEOUT_MS
      ) {
        closeModal("infoModal");
        sweepExpiredNoRoomChallenges();
        return showToast("ম্যাচটি ইতিমধ্যে বাতিল হয়ে গেছে।", "warning");
      }
      if (submitBtn) submitBtn.disabled = true;
      try {
        const nowMs = Date.now();
        const batch = writeBatch(db);
        batch.set(doc(db, "custom_challenges", cid, "private", "room"), {
          roomId,
          roomPassword,
          updatedAt: serverTimestamp()
        });
        batch.update(doc(db, "custom_challenges", cid), {
          roomProvided: true,
          roomProvidedAtMs: nowMs,
          updatedAt: serverTimestamp()
        });
        await batch.commit();
        if (c.opponentUid) {
          const nid = `notif_chroom_${Date.now()}_${c.opponentUid.slice(0, 8)}_${Math.random().toString(36).slice(2, 5)}`;
          localCreatedNotifIds.add(nid);
          await setDoc(doc(db, "notifications", nid), {
            id: nid,
            uid: c.opponentUid,
            challengeId: cid,
            title: `কাস্টম রুম রেডি: ${c.title}`,
            message: `Room ID: ${roomId} | Password: ${roomPassword}`,
            type: "room",
            read: false,
            createdAtMs: Date.now(),
            createdAt: serverTimestamp()
          }).catch(() => {});
        }
        closeModal("infoModal");
        showToast("Room ID ও Password সেভ হয়েছে!", "success");
      } catch (err) {
        showToast("Room ID/Pass সেভ করতে সমস্যা হয়েছে: " + (err.message || ""), "error");
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  } catch (err) {
    document.getElementById("infoModalBody").innerHTML = `<p>রুম তথ্য লোড করা যায়নি।</p>`;
  }
}

function openChallengeProofModal(cid) {
  if (!state.user) return openAuthModal("login");
  const c = state.customChallenges.find((x) => x.id === cid);
  if (!c) return;
  const isCreator = c.creatorUid === state.user.uid;
  const isOpponent = c.opponentUid === state.user.uid;
  if (!isCreator && !isOpponent) return;

  const existingProof = isCreator ? c.creatorProof : c.opponentProof;
  let uploadedDataUrl = sanitizeSafeUrl(existingProof?.imageUrl || "", true);

  document.getElementById("infoModalTitle").textContent = "ফলাফল / সমস্যা ও স্ক্রিনশট জমা দিন";
  document.getElementById("infoModalBody").innerHTML = `
    <p class="card-desc">চ্যালেঞ্জ: <strong>${esc(c.title)}</strong> — ম্যাচ জয়ের স্ক্রিনশট অথবা ম্যাচের যেকোনো সমস্যা/ডিসপিউটের স্ক্রিনশট ও বিস্তারিত বর্ণনা দিন।</p>
    <form id="challengeProofForm" class="stack-form">
      <div class="form-group">
        <label for="chProofFile">স্ক্রিনশট ছবি (Gallery থেকে সিলেক্ট করুন)</label>
        <input id="chProofFile" type="file" accept="image/*" />
        <img id="chProofPreview" class="proof-thumb-preview ${uploadedDataUrl ? "" : "hidden"}" src="${esc(uploadedDataUrl)}" alt="Proof preview" />
      </div>
      <div class="form-group">
        <label for="chProofNote">বিস্তারিত বর্ণনা (কে জিতেছে / কোনো সমস্যা হলে লিখুন)</label>
        <textarea id="chProofNote" required placeholder="যেমন: আমি ৭-৩ রাউন্ডে জিতেছি, অথবা প্রতিপক্ষ নিয়ম ভঙ্গ করেছে...">${esc(existingProof?.note || "")}</textarea>
      </div>
      <button type="submit" class="btn btn-emerald btn-full">প্রমাণ ও বিবরণ সাবমিট করুন</button>
    </form>
  `;
  openModal("infoModal");

  document.getElementById("chProofFile").addEventListener("change", async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    try {
      uploadedDataUrl = await compressImageFileToDataUrl(file);
      const prevImg = document.getElementById("chProofPreview");
      if (prevImg) {
        prevImg.src = uploadedDataUrl;
        prevImg.classList.remove("hidden");
      }
      showToast("স্ক্রিনশট প্রস্তুত হয়েছে!", "success");
    } catch (err) {
      showToast(err.message || "ছবি প্রসেস করতে সমস্যা হয়েছে।", "error");
    }
  });

  document.getElementById("challengeProofForm").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const submitBtn = ev.target.querySelector('button[type="submit"]');
    const note = document.getElementById("chProofNote").value.trim();
    const finalImg = sanitizeSafeUrl((uploadedDataUrl || "").slice(0, 320000), true);
    if (!finalImg && !note) {
      return showToast("কমপক্ষে স্ক্রিনশট অথবা বিস্তারিত লিখুন।", "warning");
    }
    const fieldName = isCreator ? "creatorProof" : "opponentProof";
    if (submitBtn) submitBtn.disabled = true;
    try {
      await updateDoc(doc(db, "custom_challenges", cid), {
        [fieldName]: {
          imageUrl: finalImg,
          note,
          submittedAtMs: Date.now()
        },
        status: "proof_submitted",
        proofSubmittedAtMs: Number(c.proofSubmittedAtMs || Date.now()),
        adminSeen: false,
        updatedAt: serverTimestamp()
      });
      closeModal("infoModal");
      state.challengeFilter = "completed";
      renderChallengesView();
      showToast("আপনার স্ক্রিনশট ও বিবরণ অ্যাডমিনের কাছে পাঠানো হয়েছে!", "success");
    } catch (err) {
      showToast("প্রমাণ পাঠাতে সমস্যা হয়েছে: " + err.message, "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function openChallengeChatModal(cid) {
  if (!state.user || !state.profile) return openAuthModal("login");
  const c = state.customChallenges.find((x) => x.id === cid);
  if (!c) return;

  const isCreator = c.creatorUid === state.user.uid;
  const isOpponent = Boolean(c.opponentUid && c.opponentUid === state.user.uid);
  if (!isCreator && !isOpponent) {
    return showToast("এই প্রাইভেট চ্যাটে শুধু ম্যাচের দুজন প্লেয়ার প্রবেশ করতে পারবেন।", "error");
  }

  cleanupChallengeChatResources();

  const otherIgn = String(
    isCreator ? (c.opponentIgn || c.opponentName || "Opponent") : (c.creatorIgn || c.creatorName || "Creator")
  ).trim();
  const canSend = c.status === "accepted" || c.status === "proof_submitted";

  const modalCard = document.querySelector("#infoModal .modal-card");
  modalCard?.classList.add("modal-lg");
  document.getElementById("infoModalTitle").textContent = `💬 ${c.title} — প্রাইভেট চ্যাট`;
  document.getElementById("infoModalBody").innerHTML = `
    <div class="chat-modal-wrap">
      <div class="ch-chat-privacy-banner">
        🔒 শুধুমাত্র আপনি এবং <strong data-i18n-skip="true">${esc(otherIgn)}</strong> এই চ্যাট দেখতে পারবেন। এখানে শুধু টেক্সট ও ভয়েস মেসেজ পাঠানো যাবে (ছবি বা ফাইল শেয়ার বন্ধ)।
      </div>
      <div id="chChatFeed" class="chat-modal-feed">
        <div class="empty-state">চ্যাট লোড হচ্ছে...</div>
      </div>
      <div id="chChatPendingBar" class="chat-pending-bar hidden"></div>
      ${
        canSend
          ? `<form id="chChatForm" class="chat-compose-form">
               <button type="button" id="chChatVoiceBtn" class="chat-tool-btn" title="ভয়েস মেসেজ রেকর্ড করুন" aria-label="ভয়েস মেসেজ রেকর্ড করুন">
                 <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>
               </button>
               <input id="chChatInput" type="text" maxlength="400" placeholder="টেক্সট লিখুন বা ভয়েস রেকর্ড করুন..." autocomplete="off" />
               <button type="submit" id="chChatSendBtn" class="btn btn-primary btn-sm">পাঠান</button>
             </form>`
          : `<p class="hint-text" style="text-align:center;">ম্যাচটি শেষ হয়েছে — চ্যাট হিস্ট্রি শুধু দেখা যাবে।</p>`
      }
    </div>
  `;
  openModal("infoModal");

  const feedEl = document.getElementById("chChatFeed");
  const pendingBarEl = document.getElementById("chChatPendingBar");
  const voiceBtnEl = document.getElementById("chChatVoiceBtn");
  const textInputEl = document.getElementById("chChatInput");
  const sendBtnEl = document.getElementById("chChatSendBtn");

  let mediaRecorder = null;
  let audioStream = null;
  let recTimerInterval = null;
  let recStartMs = 0;
  let recCancelRequested = false;

  const stopRecordingResources = (cancel = true) => {
    recCancelRequested = cancel;
    if (recTimerInterval) {
      clearInterval(recTimerInterval);
      recTimerInterval = null;
    }
    voiceBtnEl?.classList.remove("recording");
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      try {
        mediaRecorder.stop();
      } catch {}
    } else if (audioStream) {
      audioStream.getTracks().forEach((t) => t.stop());
      audioStream = null;
    }
  };

  activeChallengeChatRecorderCleanup = () => {
    stopRecordingResources(true);
  };

  const renderPendingBar = () => {
    if (!pendingBarEl) return;
    if (mediaRecorder && mediaRecorder.state === "recording") {
      const elapsedSec = Math.min(25, Math.floor((Date.now() - recStartMs) / 1000));
      const mm = Math.floor(elapsedSec / 60);
      const ss = String(elapsedSec % 60).padStart(2, "0");
      pendingBarEl.classList.remove("hidden");
      pendingBarEl.innerHTML = `
        <div class="chat-pending-left">
          <span class="chat-rec-dot"></span>
          <span>ভয়েস রেকর্ড হচ্ছে... <strong id="chChatRecTimer" class="tabular">${mm}:${ss}</strong> / 0:25</span>
        </div>
        <div style="display:flex;gap:6px;flex-shrink:0;">
          <button type="button" id="chChatRecSendBtn" class="btn btn-primary btn-xs">পাঠান</button>
          <button type="button" id="chChatRecCancelBtn" class="btn btn-outline btn-xs">বাতিল</button>
        </div>
      `;
      document.getElementById("chChatRecSendBtn")?.addEventListener("click", () => {
        ensureAudioContextUnlocked();
        stopRecordingResources(false);
      });
      document.getElementById("chChatRecCancelBtn")?.addEventListener("click", () => {
        stopRecordingResources(true);
        renderPendingBar();
      });
      return;
    }
    pendingBarEl.classList.add("hidden");
    pendingBarEl.innerHTML = "";
  };

  const qChChat = query(
    collection(db, "custom_challenges", cid, "chat"),
    orderBy("createdAtMs", "desc"),
    limit(80)
  );
  state.challengeChatUnsub = onSnapshot(
    qChChat,
    (snap) => {
      const nowMs = Date.now();
      const allMsgs = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => Number(a.createdAtMs || 0) - Number(b.createdAtMs || 0));
      const expiredMsgs = allMsgs.filter((m) => Number(m.createdAtMs || 0) > 0 && nowMs - Number(m.createdAtMs) >= RETENTION_24H_MS);
      if (expiredMsgs.length) sweepExpiredChallengeChatMsgs(cid, expiredMsgs);
      const msgs = allMsgs.filter((m) => !m.createdAtMs || nowMs - Number(m.createdAtMs) < RETENTION_24H_MS);

      if (!feedEl) return;
      if (!msgs.length) {
        feedEl.innerHTML = `<div class="empty-state">এখনো কোনো মেসেজ নেই। প্রতিপক্ষের সাথে কথা বলতে মেসেজ বা ভয়েস পাঠান!</div>`;
        return;
      }

      feedEl.innerHTML = msgs
        .map((m) => {
          const mine = m.uid === state.user?.uid;
          const timeTxt = m.createdAtMs
            ? new Date(Number(m.createdAtMs)).toLocaleTimeString("bn-BD", { hour: "2-digit", minute: "2-digit" })
            : "";
          const senderTag = esc(m.senderName || "Player");
          const avatarHtml = buildAvatarInnerHtml({
            name: m.senderName,
            avatarId: m.avatarId || "initial",
            photoURL: m.photoURL || ""
          });
          const safeVoice = sanitizeSafeAudioDataUrl(m.voiceUrl || "");
          const durSec = Math.max(0, Math.round(Number(m.voiceDuration || 0)));
          const durTag = durSec > 0 ? ` (${durSec} সেকেন্ড)` : "";

          return `
            <div class="chat-msg-row ${mine ? "is-mine" : ""}">
              <div class="chat-msg-avatar">${avatarHtml}</div>
              <div class="chat-msg-bubble">
                <div class="chat-msg-head">
                  <span class="chat-msg-sender" data-i18n-skip="true">${senderTag}</span>
                  <span class="chat-msg-time">${esc(timeTxt)}</span>
                  ${mine ? `<button type="button" class="chat-del-btn" data-del-ch-chat-msg="${esc(m.id)}">ডিলিট</button>` : ""}
                </div>
                ${m.msgType === "text" && m.text ? `<div class="chat-msg-text" data-i18n-skip="true">${esc(m.text)}</div>` : ""}
                ${
                  m.msgType === "voice" && safeVoice
                    ? `<div class="chat-msg-audio-wrap">
                         <span class="chat-msg-audio-meta">ভয়েস মেসেজ${esc(durTag)}</span>
                         <audio controls preload="metadata" class="chat-msg-audio" src="${esc(safeVoice)}"></audio>
                       </div>`
                    : ""
                }
              </div>
            </div>
          `;
        })
        .join("");

      feedEl.scrollTop = feedEl.scrollHeight;
    },
    (err) => {
      if (feedEl) {
        feedEl.innerHTML = `<div class="empty-state">চ্যাট লোড করতে সমস্যা হয়েছে।</div>`;
      }
      handleFirestoreError(err, "list", `custom_challenges/${cid}/chat`);
    }
  );

  feedEl?.addEventListener("click", async (e) => {
    const delBtn = e.target.closest("[data-del-ch-chat-msg]");
    if (!delBtn) return;
    const msgId = delBtn.dataset.delChChatMsg;
    if (!msgId) return;
    try {
      await deleteDoc(doc(db, "custom_challenges", cid, "chat", msgId));
    } catch (err) {
      showToast("মেসেজ ডিলিট ব্যর্থ: " + (err.message || ""), "error");
    }
  });

  if (!canSend) return;

  voiceBtnEl?.addEventListener("click", async () => {
    ensureAudioContextUnlocked();
    if (state.profile?.banned) {
      return showToast("ব্যান করা অ্যাকাউন্ট থেকে ভয়েস পাঠানো যাবে না।", "error");
    }
    if (mediaRecorder && mediaRecorder.state === "recording") {
      stopRecordingResources(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof window.MediaRecorder === "undefined") {
      return showToast("আপনার ব্রাউজারে ভয়েস মেসেজ রেকর্ড সাপোর্ট নেই।", "warning");
    }

    try {
      audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
      const supportedMime = candidates.find((m) => typeof MediaRecorder.isTypeSupported === "function" && MediaRecorder.isTypeSupported(m)) || "";
      const options = supportedMime ? { mimeType: supportedMime, audioBitsPerSecond: 16000 } : { audioBitsPerSecond: 16000 };
      const chunks = [];
      recCancelRequested = false;
      mediaRecorder = new MediaRecorder(audioStream, options);

      mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      mediaRecorder.onstop = () => {
        const wasCancelled = recCancelRequested;
        const durationSec = Math.min(60, Math.max(1, Math.round((Date.now() - recStartMs) / 1000)));
        const usedMime = mediaRecorder?.mimeType || supportedMime || "audio/webm";
        if (audioStream) {
          audioStream.getTracks().forEach((t) => t.stop());
          audioStream = null;
        }
        if (recTimerInterval) {
          clearInterval(recTimerInterval);
          recTimerInterval = null;
        }
        voiceBtnEl?.classList.remove("recording");
        mediaRecorder = null;
        renderPendingBar();

        if (wasCancelled || !chunks.length) return;

        const blob = new Blob(chunks, { type: usedMime });
        const reader = new FileReader();
        reader.onerror = () => showToast("ভয়েস মেসেজ প্রসেস করতে সমস্যা হয়েছে।", "error");
        reader.onload = async () => {
          const dataUrl = sanitizeSafeAudioDataUrl(String(reader.result || ""));
          if (!dataUrl || dataUrl.length > 250000) {
            return showToast("ভয়েস মেসেজটি একটু বেশি বড় হয়ে গেছে (সর্বোচ্চ ২৫ সেকেন্ড পাঠান)।", "warning");
          }
          const nowMs = Date.now();
          const msgId = `chmsg_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
          if (sendBtnEl) sendBtnEl.disabled = true;
          try {
            await setDoc(doc(db, "custom_challenges", cid, "chat", msgId), {
              id: msgId,
              uid: state.user.uid,
              numericId: Number(state.profile.numericId || 100001),
              senderName: String(
                (isCreator ? c.creatorIgn : c.opponentIgn) || state.profile.name || "Player"
              ).slice(0, 80),
              senderUsername: String(state.profile.username || "").slice(0, 40),
              avatarId: String(state.profile.avatarId || "initial").slice(0, 24),
              photoURL: String(state.profile.photoURL || "").slice(0, 150000),
              msgType: "voice",
              voiceUrl: dataUrl,
              voiceDuration: durationSec,
              createdAtMs: nowMs,
              createdAt: serverTimestamp()
            });
            playUiSound("chat_send");
          } catch (err) {
            showToast("ভয়েস পাঠানো যায়নি: " + (err.message || ""), "error");
          } finally {
            if (sendBtnEl) sendBtnEl.disabled = false;
          }
        };
        reader.readAsDataURL(blob);
      };

      recStartMs = Date.now();
      mediaRecorder.start(250);
      voiceBtnEl.classList.add("recording");
      renderPendingBar();

      recTimerInterval = setInterval(() => {
        const elapsed = Math.floor((Date.now() - recStartMs) / 1000);
        const timerEl = document.getElementById("chChatRecTimer");
        if (timerEl) {
          const mm = Math.floor(elapsed / 60);
          const ss = String(elapsed % 60).padStart(2, "0");
          timerEl.textContent = `${mm}:${ss}`;
        }
        if (elapsed >= 25) {
          stopRecordingResources(false);
        }
      }, 250);
    } catch {
      if (audioStream) {
        audioStream.getTracks().forEach((t) => t.stop());
        audioStream = null;
      }
      mediaRecorder = null;
      showToast("মাইক্রোফোন পারমিশন পাওয়া যায়নি বা চালু করা যায়নি।", "warning");
    }
  });

  document.getElementById("chChatForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    ensureAudioContextUnlocked();
    if (mediaRecorder && mediaRecorder.state === "recording") {
      stopRecordingResources(false);
      return;
    }
    const text = (textInputEl?.value || "").trim().slice(0, 400);
    if (!text) return;
    if (state.profile?.banned) {
      return showToast("ব্যান করা অ্যাকাউন্ট থেকে মেসেজ পাঠানো যাবে না।", "error");
    }

    const nowMs = Date.now();
    const msgId = `chmsg_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
    if (sendBtnEl) sendBtnEl.disabled = true;
    try {
      await setDoc(doc(db, "custom_challenges", cid, "chat", msgId), {
        id: msgId,
        uid: state.user.uid,
        numericId: Number(state.profile.numericId || 100001),
        senderName: String(
          (isCreator ? c.creatorIgn : c.opponentIgn) || state.profile.name || "Player"
        ).slice(0, 80),
        senderUsername: String(state.profile.username || "").slice(0, 40),
        avatarId: String(state.profile.avatarId || "initial").slice(0, 24),
        photoURL: String(state.profile.photoURL || "").slice(0, 150000),
        msgType: "text",
        text,
        createdAtMs: nowMs,
        createdAt: serverTimestamp()
      });
      playUiSound("chat_send");
      if (textInputEl) textInputEl.value = "";
    } catch (err) {
      showToast("মেসেজ পাঠানো যায়নি: " + (err.message || ""), "error");
    } finally {
      if (sendBtnEl) sendBtnEl.disabled = false;
    }
  });
}

function setupChallengeHandlers() {
  document.querySelectorAll("[data-challenge-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.challengeTab = btn.dataset.challengeTab;
      document.querySelectorAll("[data-challenge-tab]").forEach((b) => b.classList.toggle("active", b === btn));
      document.querySelectorAll(".challenge-panel").forEach((p) => p.classList.toggle("active", p.id === `challenge-panel-${state.challengeTab}`));
      if (state.challengeTab === "create") {
        const ignInput = document.getElementById("chCreatorIgn");
        if (ignInput && !ignInput.value && state.profile?.ign) {
          ignInput.value = state.profile.ign;
        }
        const uidInput = document.getElementById("chCreatorGameUid");
        if (uidInput && !uidInput.value && state.profile?.gameUid) {
          uidInput.value = state.profile.gameUid;
        }
        updateChallengePrizePreview();
      } else {
        renderChallengesView();
      }
    });
  });

  document.getElementById("challengeFilterRow")?.addEventListener("click", (e) => {
    const fBtn = e.target.closest("[data-ch-filter]");
    if (!fBtn) return;
    state.challengeFilter = fBtn.dataset.chFilter;
    renderChallengesView();
  });

  document.getElementById("myChallengeSubTabs")?.addEventListener("click", (e) => {
    const subBtn = e.target.closest("[data-my-ch-tab]");
    if (!subBtn) return;
    state.myChallengeTab = subBtn.dataset.myChTab;
    renderChallengesView();
  });

  document.getElementById("chEntryFee")?.addEventListener("input", updateChallengePrizePreview);

  document.getElementById("createChallengeForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.appConfig?.customChallengeEnabled === false) {
      return showToast("Create / তৈরী বর্তমানে বন্ধ আছে।", "warning");
    }
    if (!state.user || !state.profile) return openAuthModal("login");
    if (requireVerifiedPhone()) return;
    if (state.profile.banned) return showToast("আপনার অ্যাকাউন্ট ব্যান অবস্থায় রয়েছে।", "error");
    const submitBtn = e.target.querySelector('button[type="submit"]');

    const title = document.getElementById("chTitle").value.trim().slice(0, 100);
    const mode = document.getElementById("chMode").value;
    const map = document.getElementById("chMap").value;
    const rawFeeNum = Number(document.getElementById("chEntryFee").value);
    const entryFee = Number.isFinite(rawFeeNum) ? Math.round(rawFeeNum) : NaN;
    const creatorIgn = document.getElementById("chCreatorIgn").value.trim().slice(0, 60);
    const creatorGameUid = document.getElementById("chCreatorGameUid").value.trim().slice(0, 30);
    const rules = document.getElementById("chRules").value.trim();
    const commPct = Math.min(50, Math.max(0, Number(state.appConfig.limits?.customChallengeCommissionPercent ?? 10)));

    if (title.length < 2) return showToast("সঠিক চ্যালেঞ্জের নাম দিন।", "warning");
    if (!creatorIgn) return showToast("আপনার Free Fire ID Name দিন।", "warning");
    if (creatorGameUid.length < 4) return showToast("সঠিক Free Fire UID দিন।", "warning");
    if (!Number.isFinite(entryFee) || entryFee < 10 || entryFee > 50000) {
      return showToast("এন্ট্রি ফি ৳১০ থেকে ৳৫০,০০০-এর মধ্যে হতে হবে।", "warning");
    }

    const cid = `ch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    if (submitBtn) submitBtn.disabled = true;
    try {
      await runTransaction(db, async (tx) => {
        const uRef = doc(db, "users", state.user.uid);
        const uSnap = await tx.get(uRef);
        if (!uSnap.exists()) throw new Error("ইউজার প্রোফাইল পাওয়া যায়নি।");
        const uData = uSnap.data();

        let depBal = Number(uData.depositBalance || 0);
        let winBal = Number(uData.winningBalance || 0);
        if (depBal + winBal < entryFee) throw new Error("পর্যাপ্ত ব্যালেন্স নেই! অনুগ্রহ করে ডিপোজিট করুন।");

        if (depBal >= entryFee) {
          depBal -= entryFee;
        } else {
          const rem = entryFee - depBal;
          depBal = 0;
          winBal -= rem;
        }

        tx.update(uRef, {
          depositBalance: depBal,
          winningBalance: winBal,
          updatedAt: serverTimestamp()
        });

        const nowMs = Date.now();
        const expiresAtMs = nowMs + CHALLENGE_PUBLIC_WINDOW_MS;
        const graceExpiresAtMs = expiresAtMs + CHALLENGE_REPUBLISH_GRACE_MS;

        tx.set(doc(db, "custom_challenges", cid), {
          id: cid,
          creatorUid: state.user.uid,
          creatorNumericId: Number(uData.numericId || 0),
          creatorName: String(uData.name || "Player").slice(0, 80),
          creatorIgn,
          creatorGameUid,
          title,
          mode,
          map,
          entryFee,
          commissionPercent: commPct,
          roomMaker: "Creator",
          rules,
          opponentUid: "",
          opponentNumericId: 0,
          opponentName: "",
          opponentIgn: "",
          opponentGameUid: "",
          opponentNote: "",
          status: "open",
          roomProvided: false,
          publishedAtMs: nowMs,
          expiresAtMs,
          graceExpiresAtMs,
          republishCount: 0,
          createdAtMs: nowMs,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });

        const txId = `tx_ch_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
        tx.set(doc(db, "transactions", txId), {
          id: txId,
          uid: state.user.uid,
          type: "challenge_create",
          amount: -entryFee,
          title: `কাস্টম চ্যালেঞ্জ তৈরি: ${title}`,
          description: `${mode} · ${map}`,
          balanceType: "deposit",
          createdAtMs: nowMs,
          createdAt: serverTimestamp()
        });
      });

      await setDoc(doc(db, "custom_challenges", cid, "private", "room"), {
        roomId: "",
        roomPassword: "",
        updatedAt: serverTimestamp()
      }).catch(() => {});

      e.target.reset();
      document.getElementById("chEntryFee").value = "50";
      updateChallengePrizePreview();
      state.challengeFilter = "upcoming";
      showToast("কাস্টম চ্যালেঞ্জ পাবলিশ হয়েছে! Upcoming ও All-এ ৫ মিনিটের জন্য দেখা যাবে।", "success");
      document.querySelector('[data-challenge-tab="open"]')?.click();
      renderChallengesView();
    } catch (err) {
      showToast(err.message || "চ্যালেঞ্জ তৈরি করতে সমস্যা হয়েছে।", "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  const handleChallengeListClick = (e) => {
    const accBtn = e.target.closest("[data-accept-challenge]");
    if (accBtn) return openAcceptChallengeModal(accBtn.dataset.acceptChallenge);
    const repBtn = e.target.closest("[data-republish-challenge]");
    if (repBtn) return republishChallenge(repBtn.dataset.republishChallenge, repBtn);
    const canBtn = e.target.closest("[data-cancel-challenge]");
    if (canBtn) return cancelOpenChallenge(canBtn.dataset.cancelChallenge, canBtn);
    const rulesBtn = e.target.closest("[data-challenge-rules]");
    if (rulesBtn) return openChallengeRulesModal();
    const roomBtn = e.target.closest("[data-challenge-room]");
    if (roomBtn) return openChallengeRoomModal(roomBtn.dataset.challengeRoom, false);
    const chatBtn = e.target.closest("[data-challenge-chat]");
    if (chatBtn) return openChallengeChatModal(chatBtn.dataset.challengeChat);
    const proofBtn = e.target.closest("[data-challenge-proof]");
    if (proofBtn) return openChallengeProofModal(proofBtn.dataset.challengeProof);
  };

  document.getElementById("openChallengesList")?.addEventListener("click", handleChallengeListClick);
  document.getElementById("myChallengesList")?.addEventListener("click", handleChallengeListClick);
}

// ============================================================================
// Admin Panel (Strictly Locked to Verified rakib.hassan.425326@gmail.com)
// ============================================================================
const ADMIN_LIVE_REFRESH_PAGES = new Set([
  "hub",
  "deposits",
  "withdrawals",
  "topups",
  "disputes",
  "challenges",
  "categories",
  "matches",
  "matches_cat",
  "users",
  "rules",
  "content",
  "settings",
  "topup_settings"
]);

function pushAdminPage(page) {
  if (!page || !page.type) return;
  if (!canAccessAdminPage(page.type)) {
    showToast("এই সেকশনে আপনার অ্যাক্সেস নেই।", "error");
    return;
  }
  closeAdminFullscreenTextEditor(false);
  if (!Array.isArray(state.adminPageStack)) state.adminPageStack = [];
  state.adminPageStack.push(page);
  renderAdminView(true);
  window.scrollTo({ top: 0, behavior: "instant" });
}

function popAdminPage() {
  closeAdminFullscreenTextEditor(false);
  if (!Array.isArray(state.adminPageStack) || state.adminPageStack.length === 0) return;
  state.adminPageStack.pop();
  renderAdminView(true);
  window.scrollTo({ top: 0, behavior: "instant" });
}

function resetAdminPages() {
  closeAdminFullscreenTextEditor(false);
  state.adminPageStack = [];
  renderAdminView(true);
  window.scrollTo({ top: 0, behavior: "instant" });
}

const adminTextEditorSession = {
  targetEl: null,
  initialValue: "",
  lastClosedAtMap: new WeakMap()
};

function isAdminTextEditorOpen() {
  const overlay = document.getElementById("adminTextEditorOverlay");
  return Boolean(overlay && !overlay.classList.contains("hidden"));
}

function updateAdminTextEditorFooterUI() {
  const input = document.getElementById("admFullTextInput");
  const counterEl = document.getElementById("admFullTextCounter");
  const resetBtn = document.getElementById("admFullTextResetBtn");
  if (!input) return;

  const val = input.value || "";
  const len = val.length;
  const maxLen = Number(input.getAttribute("maxlength") || 0);
  const lang = getAppLang();
  const unitLabel = lang === "en" ? "chars" : "অক্ষর";
  if (counterEl) {
    counterEl.textContent = maxLen > 0 ? `${len} / ${maxLen} ${unitLabel}` : `${len} ${unitLabel}`;
  }
  if (resetBtn) {
    resetBtn.classList.toggle("hidden", val === adminTextEditorSession.initialValue);
  }
}

function resolveAdminTextareaMeta(textareaEl) {
  if (!textareaEl) return { title: "বিস্তারিত লিখুন", sub: "" };
  const group = textareaEl.closest(".form-group");
  const idAttr = textareaEl.id;
  let labelEl = idAttr ? document.querySelector(`label[for="${CSS.escape(idAttr)}"]`) : null;
  if (!labelEl && group) labelEl = group.querySelector("label");
  const rawLabel = (textareaEl.dataset.editorTitle || labelEl?.textContent || "").trim();

  const subParts = [];
  const itemCard = textareaEl.closest(".admin-item-card");
  if (itemCard) {
    const itemHeading = itemCard.querySelector(":scope > div strong.row-sub")?.textContent?.trim();
    if (itemHeading) subParts.push(itemHeading);
    const titleInp = itemCard.querySelector(".adm-faq-q, .adm-guide-title");
    const titleVal = titleInp?.value?.trim();
    if (titleVal) subParts.push(titleVal.slice(0, 48) + (titleVal.length > 48 ? "..." : ""));
  }
  const pageTitle = document.getElementById("adminSubPageTitle")?.textContent?.trim();
  if (pageTitle && subParts.length === 0) subParts.push(pageTitle);

  return {
    title: rawLabel || pageTitle || "বিস্তারিত লিখুন",
    sub: subParts.join(" · ")
  };
}

function openAdminFullscreenTextEditor(textareaEl) {
  if (!textareaEl || textareaEl.disabled || textareaEl.readOnly) return;
  const recentAt = adminTextEditorSession.lastClosedAtMap.get(textareaEl) || 0;
  if (Date.now() - recentAt < 450) return;

  const overlay = document.getElementById("adminTextEditorOverlay");
  const input = document.getElementById("admFullTextInput");
  const titleEl = document.getElementById("admFullTextTitle");
  const subEl = document.getElementById("admFullTextSub");
  if (!overlay || !input) return;

  adminTextEditorSession.targetEl = textareaEl;
  adminTextEditorSession.initialValue = textareaEl.value || "";

  const meta = resolveAdminTextareaMeta(textareaEl);
  if (titleEl) titleEl.textContent = translateText(meta.title, getAppLang());
  if (subEl) {
    subEl.textContent = meta.sub ? translateText(meta.sub, getAppLang()) : "";
    subEl.classList.toggle("hidden", !meta.sub);
  }

  const maxAttr = textareaEl.getAttribute("maxlength");
  if (maxAttr) input.setAttribute("maxlength", maxAttr);
  else input.removeAttribute("maxlength");
  input.placeholder = textareaEl.getAttribute("placeholder") || translateText("এখানে বিস্তারিত লিখুন...", getAppLang());
  input.value = textareaEl.value || "";

  try {
    textareaEl.blur();
  } catch {}

  overlay.classList.remove("hidden");
  updateAdminTextEditorFooterUI();
  requestAnimationFrame(() => {
    input.focus({ preventScroll: true });
    const endPos = input.value.length;
    try {
      input.setSelectionRange(endPos, endPos);
    } catch {}
  });
}

function closeAdminFullscreenTextEditor(syncChanges = true) {
  const overlay = document.getElementById("adminTextEditorOverlay");
  const input = document.getElementById("admFullTextInput");
  const targetEl = adminTextEditorSession.targetEl;

  if (syncChanges && targetEl && input) {
    if (targetEl.value !== input.value) {
      targetEl.value = input.value;
      targetEl.dispatchEvent(new Event("input", { bubbles: true }));
      targetEl.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }
  if (targetEl) {
    adminTextEditorSession.lastClosedAtMap.set(targetEl, Date.now());
  }
  adminTextEditorSession.targetEl = null;
  adminTextEditorSession.initialValue = "";
  if (overlay) overlay.classList.add("hidden");
}

function getAdminSubPageMeta(page) {
  const t = page?.type || "overview";
  const metaMap = {
    admin_access: { title: "Admin Access কন্ট্রোল", sub: "ইমেইল দিয়ে আলাদা অ্যাডমিন অ্যাক্সেস ও পারমিশন দিন" },
    overview: { title: "ড্যাশবোর্ড ও ব্রডকাস্ট", sub: "লাইভ আয়-ব্যয় ও সকল প্লেয়ারকে নোটিফিকেশন" },
    categories: { title: "ক্যাটাগরি", sub: "টুর্নামেন্টের গেম ক্যাটাগরি যোগ, এডিট ও সাজান" },
    category_form: {
      title: page?.catId === "new" ? "নতুন ক্যাটাগরি যোগ করুন" : "ক্যাটাগরি এডিট করুন",
      sub: "ক্যাটাগরির নাম, ছবি, অর্ডার ও স্ট্যাটাস"
    },
    matches: { title: "ম্যাচ ও রেজাল্ট", sub: "যেকোনো ক্যাটাগরি বেছে নিয়ে ম্যাচ ম্যানেজ করুন" },
    matches_cat: {
      title: page?.categoryId === "all" ? "সব ক্যাটাগরির ম্যাচ (ALL)" : (state.categories.find((c) => c.id === page?.categoryId)?.name || "ম্যাচ তালিকা"),
      sub: "রুম আইডি, রেজাল্ট, প্রাইজ ও স্লট কন্ট্রোল করুন"
    },
    match_form: {
      title: page?.matchId ? "ম্যাচ এডিট করুন" : "নতুন ম্যাচ তৈরি করুন",
      sub: "সব তথ্য পূরণ করে ম্যাচ পাবলিশ বা আপডেট করুন"
    },
    match_room: { title: "Room ID ও Password", sub: "জয়েন করা প্লেয়ারদের রুম আইডি ও পাসওয়ার্ড সেট করুন" },
    match_result: { title: "রেজাল্ট ও প্রাইজ বণ্টন", sub: "প্রতিটি স্লটের Kill, Rank ও Prize হিসাব করুন" },
    match_preview: { title: "স্লট প্রিভিউ", sub: "কোন স্লটে কোন প্লেয়ার জয়েন করেছে দেখুন" },
    match_roster: { title: "প্লেয়ার তালিকা ও রিফান্ড", sub: "একক প্লেয়ার বা পুরো ম্যাচ রিফান্ড ও ক্যানসেল করুন" },
    challenges: { title: "কাস্টম চ্যালেঞ্জ", sub: "1v1 / 2v2 / 4v4 চ্যালেঞ্জ, প্রুফ রিভিউ ও পেমেন্ট" },
    challenge_room: { title: "কাস্টম চ্যালেঞ্জ Room ID/Pass", sub: "অ্যাডমিন ভিউ (রিড-অনলি)" },
    challenge_ban_refund: { title: "Ban & Refund অপশন", sub: "প্লেয়ার ব্যান ও এন্ট্রি ফি রিফান্ড কন্ট্রোল" },
    deposits: { title: "ডিপোজিট রিকোয়েস্ট", sub: "প্রোফাইল ছবিতে চাপ দিলে প্লেয়ারের বিস্তারিত দেখাবে" },
    deposit_reject: { title: "ডিপোজিট রিজেক্ট কারণ", sub: "বাতিলের কারণ লিখে কনফার্ম করুন" },
    withdrawals: { title: "উইথড্র রিকোয়েস্ট", sub: "প্রোফাইল ছবিতে চাপ দিলে প্লেয়ারের বিস্তারিত দেখাবে" },
    topups: { title: "টপ-আপ ও শপ অর্ডার", sub: "ডায়মন্ড টপ-আপ ও শপ অর্ডার ডেলিভারি" },
    topup_settings: { title: "টপ-আপ ও শপ সেটিং", sub: "চালু/বন্ধ এবং অফার ম্যানেজমেন্ট পেজ" },
    topup_packages: { title: "ডায়মন্ড অফার ম্যানেজমেন্ট", sub: "সব ডায়মন্ড প্যাকেজের দাম ও তথ্য এডিট করুন" },
    topup_package_add: { title: "নতুন ডায়মন্ড অফার", sub: "স্টোরে নতুন ডায়মন্ড প্যাক যোগ করুন" },
    shop_products: { title: "শপ প্রোডাক্ট ম্যানেজমেন্ট", sub: "গেমিং শপের সব প্রোডাক্ট ও দাম এডিট করুন" },
    shop_product_add: { title: "নতুন শপ প্রোডাক্ট", sub: "শপে নতুন প্রোডাক্ট যুক্ত করুন" },
    create_settings: { title: "Create / তৈরী সেটিং", sub: "কাস্টম চ্যালেঞ্জ সিস্টেম চালু বা বন্ধ করুন" },
    ludo_settings: { title: "লুডু গেম সেটিং", sub: "টিয়ার, বেট, উইন অ্যামাউন্ট ও কমিশন % নিয়ন্ত্রণ" },
    community_chat: { title: "কমিউনিটি চ্যাট ও পোল", sub: "অ্যাডমিন পোল তৈরি ও চ্যাট লোগো নিয়ন্ত্রণ করুন" },
    disputes: { title: "ডিসপিউট ও রিপোর্ট", sub: "প্লেয়ারদের চিটিং ও নিয়ম ভঙ্গের অভিযোগ" },
    content: { title: "স্লাইডার ও নোটিশ", sub: "হোম ব্যানার, মারকিউ নোটিশ ও পপআপ ঘোষণা সেট করুন" },
    content_notice: { title: "স্ক্রলিং মারকিউ নোটিশ বার", sub: "হোম স্ক্রিনের টপ নোটিশ আপডেট করুন" },
    content_popup: { title: "ইন-অ্যাপ পপআপ বার্তা", sub: "ঘোষণা স্লাইড ম্যানেজ করুন" },
    content_popup_form: { title: "পপআপ স্লাইড এডিটর", sub: "ছবি, শিরোনাম, লিংক ও বিস্তারিত বার্তা সেট করুন" },
    content_banner: { title: "হিরো স্লাইডার ব্যানার", sub: "হোম ব্যানার স্লাইডার ম্যানেজ করুন" },
    content_banner_form: { title: "ব্যানার এডিটর", sub: "হিরো ব্যানারের ছবি, শিরোনাম ও লিংক সেট করুন" },
    settings: { title: "সেটিংস ও প্রোমো", sub: "অ্যাপ লোগো, রেফার বোনাস, লাকি স্পিন, প্রোমো ও পাসকোড" },
    settings_logo: { title: "অ্যাপের লোগো পরিবর্তন", sub: "নতুন লোগো আপলোড, ক্রপ ও প্রিভিউ সেট করুন" },
    settings_general: { title: "রেফার, কমিশন ও মেইনটেন্যান্স", sub: "সাধারণ অ্যাপ লিমিট ও মেইনটেন্যান্স কন্ট্রোল" },
    settings_daily_bonus: { title: "ডেইলি বোনাস কন্ট্রোল", sub: "প্রতিদিনের বোনাসের পরিমাণ ও সময়সীমা" },
    settings_spin: { title: "লাকি স্পিন বোর্ড ও গোপন %", sub: "স্পিন ঘরের পুরস্কার ও উইনিং চান্স" },
    settings_promo: { title: "প্রোমো কোড ম্যানেজমেন্ট", sub: "নতুন প্রোমো কোড তৈরি ও ডিলিট করুন" },
    settings_passcode: { title: "অ্যাডমিন পাসকোড পরিবর্তন", sub: "নিরাপত্তার জন্য নতুন পাসকোড সেট করুন" },
    users: { title: "ইউজার ম্যানেজমেন্ট", sub: "সকল ইউজার খোঁজা, ব্যালেন্স যোগ ও ব্যান/আনব্যান" },
    user_inspect: { title: "ইউজারের তথ্য", sub: "আইডি কোড, ইউজারনেম, জিমেইল ও ব্যালেন্স" },
    user_add_balance: { title: "ব্যালেন্স যোগ করুন", sub: "প্লেয়ারের Deposit বা Winning ব্যালেন্সে টাকা যোগ করুন" },
    quests: { title: "মিশন ও টাস্ক", sub: "ডেইলি ও সাপ্তাহিক মিশন ম্যানেজমেন্ট" },
    quest_add: { title: "নতুন মিশন যোগ করুন", sub: "টার্গেট ও বোনাস পুরস্কার নির্ধারণ করুন" },
    faqs: { title: "প্রশ্ন ও উত্তর (FAQ)", sub: "হোম স্ক্রিন FAQ প্রশ্নোত্তর সাজান" },
    faq_add: { title: "নতুন প্রশ্ন ও উত্তর", sub: "হোম স্ক্রিনে নতুন FAQ যোগ করুন" },
    guides: { title: "FULL GUIDE ম্যানেজমেন্ট", sub: "টিউটোরিয়াল ও গাইড তালিকা" },
    guide_add: { title: "নতুন গাইড যোগ করুন", sub: "FULL GUIDE-এ নতুন নির্দেশনা যোগ করুন" },
    rules: { title: "Rules কন্ট্রোল", sub: "Create Match ও সব গেমের নিয়মাবলী ম্যানেজ করুন" },
    rule_create_match: { title: "Create Match Rules", sub: "Create / তৈরী ম্যাচের কার্ডের 📜 রুলস এখান থেকে পরিবর্তন করুন" },
    rule_form: {
      title: Number(page?.ruleIdx) >= 0 ? "গেম Rules এডিট করুন" : "নতুন গেম Rules যোগ করুন",
      sub: "গেমের নাম, ছবি ও বিস্তারিত নিয়মাবলী"
    },
    support: { title: "Support ও সোশ্যাল লিংক", sub: "অফিসিয়াল সাপোর্ট চ্যানেল ও লিংক সেট করুন" },
    privacy_policy: { title: "Privacy Policy", sub: "Privacy Policy পেজের সব সেকশন ও লেখা কাস্টমাইজ করুন" },
    developer_info: { title: "Developer Info", sub: "অ্যাপের ABOUT → Developer Info কাস্টমাইজ করুন" },
    payment: { title: "Payment ও লিমিট সেটিংস", sub: "bKash, Nagad, Rocket নম্বর ও ডিপোজিট/উইথড্র সময়" },
    image_preview: { title: page?.title || "ছবির প্রিভিউ", sub: "সম্পূর্ণ স্ক্রিনে ছবি দেখুন" },
    text_preview: { title: page?.title || "প্রিভিউ", sub: "ইউজাররা যেভাবে দেখতে পাবে" },
    dev_preview: { title: page?.data?.title || "Developer Info প্রিভিউ", sub: "ইউজাররা যেভাবে দেখতে পাবে" }
  };
  return metaMap[t] || { title: "BooyahDesk Admin", sub: "" };
}

function renderAdminHub(container) {
  const cfg = state.appConfig || DEFAULT_APP_CONFIG;
  const isMaint = Boolean(cfg.maintenanceMode);
  const isDailyOn = cfg.limits?.dailyBonusEnabled !== false;
  const dailyAmt = Number(cfg.limits?.dailyBonusAmount ?? 5);

  const pendingDepCount = state.adminDeposits.filter((d) => d.status === "pending").length;
  const pendingWdCount = state.adminWithdrawals.filter((w) => w.status === "pending").length;
  const pendingTopupCount = state.adminTopups.filter((t) => t.status === "pending").length;
  const unseenCompletedCount = (state.customChallenges || []).filter(
    (c) => c.status === "proof_submitted" && c.adminSeen !== true
  ).length;
  const openDisputeCount = state.adminDisputes.filter((d) => d.status === "open").length;

  const totalDep = state.adminDeposits.filter((d) => d.status === "approved").reduce((s, d) => s + Number(d.amount || 0), 0);
  const totalWd = state.adminWithdrawals.filter((w) => w.status === "paid").reduce((s, w) => s + Number(w.amount || 0), 0);
  const activeMatches = state.matches.filter((m) => {
    const st = getEffectiveMatchStatus(m);
    return st === "upcoming" || st === "live";
  }).length;

  const renderHubCard = (type, icon, title, sub, badgeCount = 0) => `
    <button type="button" class="adm-hub-card" data-adm-hub-open="${esc(type)}">
      <div class="adm-hub-card-top">
        <span class="adm-hub-card-icon" aria-hidden="true">${icon}</span>
        ${badgeCount > 0 ? `<span class="adm-hub-badge">${badgeCount}</span>` : `<span class="adm-hub-card-arrow" aria-hidden="true">&#8250;</span>`}
      </div>
      <div>
        <strong class="adm-hub-card-title">${esc(title)}</strong>
        <span class="adm-hub-card-sub">${esc(sub)}</span>
      </div>
    </button>
  `;

  const kpiCards = [];
  if (hasAnyAdminPermission(["deposits", "overview"])) {
    kpiCards.push(`<div class="adm-hub-kpi-item"><span>মোট Approved ডিপোজিট</span><strong class="tabular">৳${totalDep}</strong></div>`);
  }
  if (hasAnyAdminPermission(["withdrawals", "overview"])) {
    kpiCards.push(`<div class="adm-hub-kpi-item"><span>মোট Paid উইথড্র</span><strong class="tabular">৳${totalWd}</strong></div>`);
  }
  if (hasAnyAdminPermission(["users", "overview"])) {
    kpiCards.push(`<div class="adm-hub-kpi-item"><span>মোট ইউজার</span><strong class="tabular">${state.adminUsers.length} জন</strong></div>`);
  }
  if (hasAnyAdminPermission(["matches", "overview"])) {
    kpiCards.push(`<div class="adm-hub-kpi-item"><span>সক্রিয় ম্যাচ</span><strong class="tabular">${activeMatches} টি</strong></div>`);
  }

  const quickControlsHtml = hasAdminPermission("quick_controls")
    ? `
    <div class="card-surface" style="margin-bottom:16px;">
      <h3 class="card-title" style="margin-bottom:10px;">দ্রুত কন্ট্রোল ও সুইচ</h3>
      <div class="adm-quick-toggle-list">
        <div class="adm-quick-toggle-row">
          <div class="adm-quick-toggle-info">
            <strong>মেইনটেন্যান্স মোড</strong>
            <span>${isMaint ? "অ্যাপ বর্তমানে মেইনটেন্যান্সে আছে" : "অ্যাপ স্বাভাবিকভাবে চালু আছে"}</span>
          </div>
          <button type="button" id="admHubToggleMaintBtn" class="btn ${isMaint ? "btn-danger" : "btn-emerald"} btn-xs">${isMaint ? "চালু (বন্ধ করুন)" : "বন্ধ (চালু করুন)"}</button>
        </div>
        <div class="adm-quick-toggle-row">
          <div class="adm-quick-toggle-info">
            <strong>ডেইলি বোনাস (৳${dailyAmt})</strong>
            <span>${isDailyOn ? "ইউজাররা প্রতিদিন বোনাস ক্লেইম করতে পারবে" : "ডেইলি বোনাস সাময়িক বন্ধ"}</span>
          </div>
          <button type="button" id="admHubToggleDailyBtn" class="btn ${isDailyOn ? "btn-emerald" : "btn-secondary"} btn-xs">${isDailyOn ? "চালু" : "বন্ধ"}</button>
        </div>
        <div class="adm-quick-toggle-row">
          <div class="adm-quick-toggle-info">
            <strong>ডিপোজিট ও অ্যালার্ট সাউন্ড</strong>
            <span>টাকা অ্যাড হলে অটোমেটিক সাউন্ড বাজবে</span>
          </div>
          <button type="button" id="admHubTestSoundBtn" class="btn btn-sky btn-xs">সাউন্ড টেস্ট</button>
        </div>
      </div>
    </div>`
    : "";

  const rootEmailKey = normalizeAdminEmailKey(BRAND_CONFIG.adminEmail);
  const rootIncludedInRoles = (state.adminRoles || []).some((r) => normalizeAdminEmailKey(r.email) === rootEmailKey);
  const rootIsActiveOutsideRoles = !state.rootRevoked && !rootIncludedInRoles;
  const activeRolesCount = (state.adminRoles || []).filter((r) => r.active === true).length + (rootIsActiveOutsideRoles ? 1 : 0);
  const totalRolesCount = (state.adminRoles || []).length + (rootIsActiveOutsideRoles ? 1 : 0);

  const superAdminAccessHtml = state.isSuperAdmin
    ? `
    <div class="adm-hub-group">
      <h3 class="adm-hub-group-title">সুপার অ্যাডমিন অ্যাক্সেস কন্ট্রোল</h3>
      <div class="adm-hub-grid adm-hub-grid-single">
        ${renderHubCard("admin_access", "🛡️", "Admin Access", `${activeRolesCount}টি সক্রিয় ইমেইল · মোট ${totalRolesCount}টি`)}
      </div>
    </div>`
    : "";

  const myGrantedCount = getDelegatedGrantedList(state.delegatedAdminRole).length;
  const isDelegatedFullControl = !isActiveRootOwner(state.user) && hasAdminPermission("admin_control");
  const delegatedBannerHtml = !isActiveRootOwner(state.user)
    ? `
    <div class="card-surface adm-delegated-banner" style="margin-bottom:14px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <div>
          <strong style="font-size:14px;">${isDelegatedFullControl ? "👑 ফুল অ্যাডমিন কন্ট্রোল" : "🛡️ সাব-অ্যাডমিন প্যানেল"}</strong>
          <p class="row-sub" data-i18n-skip="true">${esc(state.user?.email || "")}${state.delegatedAdminRole?.note ? ` · ${esc(state.delegatedAdminRole.note)}` : ""}</p>
        </div>
        <span class="status-label status-approved">${isDelegatedFullControl ? "ফুল কন্ট্রোল সক্রিয়" : `${myGrantedCount}টি অনুমোদিত সেকশন`}</span>
      </div>
    </div>`
    : "";

  const renderPermissionGroup = (groupTitle, cardDefs) => {
    const allowedCards = cardDefs.filter((def) => hasAdminPermission(def.perm));
    if (!allowedCards.length) return "";
    return `
      <div class="adm-hub-group">
        <h3 class="adm-hub-group-title">${esc(groupTitle)}</h3>
        <div class="adm-hub-grid">
          ${allowedCards.map((d) => renderHubCard(d.type, d.icon, d.title, d.sub, d.badge || 0)).join("")}
        </div>
      </div>`;
  };

  const tournamentGroupHtml = renderPermissionGroup("টুর্নামেন্ট ও ম্যাচ কন্ট্রোল", [
    { perm: "categories", type: "categories", icon: "🗂️", title: "ক্যাটাগরি", sub: `${state.categories.length}টি ক্যাটাগরি` },
    { perm: "matches", type: "matches", icon: "🎮", title: "ম্যাচ ও রেজাল্ট", sub: `${state.matches.length}টি ম্যাচ` },
    { perm: "challenges", type: "challenges", icon: "⚔️", title: "কাস্টম চ্যালেঞ্জ", sub: "1v1 / 2v2 / 4v4", badge: unseenCompletedCount },
    { perm: "disputes", type: "disputes", icon: "🚨", title: "ডিসপিউট ও রিপোর্ট", sub: "অভিযোগ পর্যালোচনা", badge: openDisputeCount },
    { perm: "rules", type: "rules", icon: "📜", title: "Rules কন্ট্রোল", sub: "Create Match ও গেম রুলস" },
    { perm: "create_settings", type: "create_settings", icon: "⚡", title: "Create / তৈরী সেটিং", sub: "কাস্টম চ্যালেঞ্জ On/Off" },
    { perm: "ludo_settings", type: "ludo_settings", icon: "🎲", title: "লুডু গেম সেটিং", sub: "টিয়ার, বেট, উইন ও কমিশন %" }
  ]);

  const walletGroupHtml = renderPermissionGroup("ওয়ালেট, পেমেন্ট ও অর্ডার", [
    { perm: "deposits", type: "deposits", icon: "💳", title: "ডিপোজিট", sub: "রিকোয়েস্ট অনুমোদন", badge: pendingDepCount },
    { perm: "withdrawals", type: "withdrawals", icon: "💸", title: "উইথড্র", sub: "পেমেন্ট ও রিফান্ড", badge: pendingWdCount },
    { perm: "topups", type: "topups", icon: "💎", title: "টপ-আপ ও শপ অর্ডার", sub: "ডেলিভারি ম্যানেজ", badge: pendingTopupCount },
    { perm: "payment", type: "payment", icon: "🏦", title: "পেমেন্ট ও লিমিট", sub: "bKash / Nagad / সময়" },
    { perm: "topup_settings", type: "topup_settings", icon: "🛍️", title: "টপ-আপ ও শপ সেটিং", sub: "অফার ও মূল্য নিয়ন্ত্রণ" },
    { perm: "users", type: "users", icon: "👥", title: "ইউজার", sub: `${state.adminUsers.length} জন নিবন্ধিত` }
  ]);

  const contentGroupHtml = renderPermissionGroup("অ্যাপ কনটেন্ট, সেটিংস ও তথ্য", [
    { perm: "overview", type: "overview", icon: "📊", title: "ড্যাশবোর্ড ও ব্রডকাস্ট", sub: "আয়-ব্যয় ও নোটিফিকেশন" },
    { perm: "content", type: "content", icon: "🖼️", title: "স্লাইডার ও নোটিশ", sub: "নোটিশ, পপআপ, ব্যানার" },
    { perm: "settings", type: "settings", icon: "⚙️", title: "সেটিংস ও প্রোমো", sub: state.isSuperAdmin ? "অ্যাপ লোগো, রেফার, স্পিন, প্রোমো, পাসকোড" : "অ্যাপ লোগো, রেফার, ডেইলি বোনাস, স্পিন" },
    { perm: "community_chat", type: "community_chat", icon: "💬", title: "কমিউনিটি চ্যাট ও পোল", sub: "পোল তৈরি ও চ্যাট লোগো" },
    { perm: "quests", type: "quests", icon: "🎯", title: "মিশন ও টাস্ক", sub: "ডেইলি ও সাপ্তাহিক মিশন" },
    { perm: "faqs", type: "faqs", icon: "❓", title: "প্রশ্ন ও উত্তর (FAQ)", sub: "হোম FAQ তালিকা" },
    { perm: "guides", type: "guides", icon: "📘", title: "FULL GUIDE", sub: "টিউটোরিয়াল ও গাইড" },
    { perm: "support", type: "support", icon: "🎧", title: "Support ও সোশ্যাল", sub: "অফিসিয়াল সাপোর্ট লিংক" },
    { perm: "privacy_policy", type: "privacy_policy", icon: "🔒", title: "Privacy Policy", sub: "নীতিমালা এডিটর" },
    { perm: "developer_info", type: "developer_info", icon: "💻", title: "Developer Info", sub: "ABOUT পেজ তথ্য" }
  ]);

  container.innerHTML = `
    ${delegatedBannerHtml}
    ${kpiCards.length ? `<div class="adm-hub-kpi-strip">${kpiCards.join("")}</div>` : ""}
    ${superAdminAccessHtml}
    ${quickControlsHtml}
    ${tournamentGroupHtml}
    ${walletGroupHtml}
    ${contentGroupHtml}
  `;

  document.getElementById("admHubToggleMaintBtn")?.addEventListener("click", async (ev) => {
    const b = ev.currentTarget;
    b.disabled = true;
    try {
      const nextVal = !Boolean(state.appConfig?.maintenanceMode);
      await setDoc(doc(db, "app_config", "public"), { maintenanceMode: nextVal }, { merge: true });
      showToast(nextVal ? "মেইনটেন্যান্স মোড চালু হয়েছে।" : "মেইনটেন্যান্স মোড বন্ধ হয়েছে।", "success");
      renderAdminView(true);
    } catch (err) {
      b.disabled = false;
      showToast("আপডেট ব্যর্থ: " + (err.message || ""), "error");
    }
  });

  document.getElementById("admHubToggleDailyBtn")?.addEventListener("click", async (ev) => {
    const b = ev.currentTarget;
    b.disabled = true;
    try {
      const nextVal = state.appConfig?.limits?.dailyBonusEnabled === false;
      await setDoc(
        doc(db, "app_config", "public"),
        { limits: { ...state.appConfig.limits, dailyBonusEnabled: nextVal } },
        { merge: true }
      );
      showToast(nextVal ? "ডেইলি বোনাস চালু হয়েছে।" : "ডেইলি বোনাস বন্ধ করা হয়েছে।", "success");
      renderAdminView(true);
    } catch (err) {
      b.disabled = false;
      showToast("আপডেট ব্যর্থ: " + (err.message || ""), "error");
    }
  });

  document.getElementById("admHubTestSoundBtn")?.addEventListener("click", () => {
    playUiSound("deposit");
    showToast("ডিপোজিট ক্রেডিট সাউন্ড বাজানো হয়েছে!", "success");
  });
}

function renderAdminView(force = false) {
  if (state.activeView !== "admin") return;

  const gateHeader = document.getElementById("adminGateHeader");
  const deniedBox = document.getElementById("adminDeniedBox");
  const gateBox = document.getElementById("adminPasscodeGate");
  const workspace = document.getElementById("adminWorkspace");

  if (!state.isAdmin) {
    closeAdminFullscreenTextEditor(false);
    document.body.classList.remove("admin-fullscreen-active");
    gateHeader?.classList.remove("hidden");
    deniedBox.classList.remove("hidden");
    gateBox.classList.add("hidden");
    workspace.classList.add("hidden");
    return;
  }

  document.getElementById("lockAdminBtn")?.classList.remove("hidden");

  deniedBox.classList.add("hidden");
  if (!state.adminUnlocked) {
    closeAdminFullscreenTextEditor(false);
    document.body.classList.remove("admin-fullscreen-active");
    gateHeader?.classList.remove("hidden");
    gateBox.classList.remove("hidden");
    workspace.classList.add("hidden");
    const gatePromptEl = document.getElementById("adminGateEmailPrompt");
    if (gatePromptEl) {
      const emailDisplay = esc(state.user?.email || "");
      gatePromptEl.innerHTML = isActiveRootOwner(state.user)
        ? `স্বাগতম <strong data-i18n-skip="true">${emailDisplay}</strong>! নিরাপত্তার জন্য অ্যাডমিন পাসকোড দিন।`
        : `স্বাগতম <strong data-i18n-skip="true">${emailDisplay}</strong>! অ্যাডমিন প্যানেলে প্রবেশ করতে আপনার নির্ধারিত পাসওয়ার্ড দিন।`;
    }
    return;
  }

  document.body.classList.add("admin-fullscreen-active");
  gateHeader?.classList.add("hidden");
  gateBox.classList.add("hidden");
  workspace.classList.remove("hidden");

  const stack = Array.isArray(state.adminPageStack) ? state.adminPageStack : [];
  const hubView = document.getElementById("adminHubView");
  const subPageView = document.getElementById("adminSubPageView");
  const hubBody = document.getElementById("adminHubBody");
  const content = document.getElementById("adminTabContent");

  if (stack.length === 0) {
    cleanupAdminChatPollListener();
    closeAdminFullscreenTextEditor(false);
    hubView?.classList.remove("hidden");
    subPageView?.classList.add("hidden");
    state.adminTab = "hub";
    if (hubBody) renderAdminHub(hubBody);
    return;
  }

  hubView?.classList.add("hidden");
  subPageView?.classList.remove("hidden");

  const topPage = stack[stack.length - 1];
  if (!canAccessAdminPage(topPage.type)) {
    cleanupAdminChatPollListener();
    state.adminPageStack = [];
    hubView?.classList.remove("hidden");
    subPageView?.classList.add("hidden");
    state.adminTab = "hub";
    if (hubBody) renderAdminHub(hubBody);
    return;
  }

  if (topPage.type !== "community_chat") {
    cleanupAdminChatPollListener();
  }

  state.adminTab = topPage.type;
  const meta = getAdminSubPageMeta(topPage);
  const titleEl = document.getElementById("adminSubPageTitle");
  const subEl = document.getElementById("adminSubPageSub");
  const actionEl = document.getElementById("adminSubPageAction");
  if (titleEl) titleEl.textContent = meta.title;
  if (subEl) subEl.textContent = meta.sub;
  if (actionEl) {
    if (topPage.type === "matches_cat") {
      actionEl.innerHTML = `<button type="button" class="btn btn-primary btn-xs" data-adm-open-match-form="${esc(topPage.categoryId)}">+ নতুন ম্যাচ</button>`;
    } else if (topPage.type === "rules") {
      actionEl.innerHTML = `<button type="button" class="btn btn-emerald btn-xs" data-adm-open-rule-form="new">+ নতুন Rules</button>`;
    } else {
      actionEl.innerHTML = `<button type="button" class="btn btn-outline btn-xs" data-adm-go-hub="1">হোম হাব</button>`;
    }
  }

  if (!force && isAdminTextEditorOpen()) return;

  if (!force && content && content.children.length > 0) {
    if (!ADMIN_LIVE_REFRESH_PAGES.has(topPage.type)) return;
    const active = document.activeElement;
    const isTypingInAdmin =
      active &&
      content.contains(active) &&
      ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName);
    if (isTypingInAdmin) return;
    if (topPage.type === "users" && document.getElementById("admUserSearch")?.value.trim()) return;
  }

  const t = topPage.type;
  if (t === "admin_access") renderAdminAccessPage(content);
  else if (t === "overview") renderAdminOverview(content);
  else if (t === "deposits") renderAdminDeposits(content);
  else if (t === "deposit_reject") renderAdminDepositRejectPage(content, topPage.depositId);
  else if (t === "withdrawals") renderAdminWithdrawals(content);
  else if (t === "topups") renderAdminTopups(content);
  else if (t === "topup_settings") renderAdminTopupSettings(content);
  else if (t === "topup_packages") renderAdminTopupPackagesPage(content);
  else if (t === "topup_package_add") renderAdminTopupPackageAddPage(content);
  else if (t === "shop_products") renderAdminShopProductsPage(content);
  else if (t === "shop_product_add") renderAdminShopProductAddPage(content);
  else if (t === "create_settings") renderAdminCreateSettings(content);
  else if (t === "ludo_settings") renderAdminLudoSettings(content);
  else if (t === "community_chat") renderAdminCommunityChatSettings(content);
  else if (t === "matches") renderAdminMatches(content);
  else if (t === "matches_cat") renderAdminMatchesCatPage(content, topPage.categoryId);
  else if (t === "match_form") renderAdminMatchFormPage(content, topPage.categoryId, topPage.matchId || "");
  else if (t === "match_room") renderAdminMatchRoomPage(content, topPage.matchId);
  else if (t === "match_result") renderAdminMatchResultPage(content, topPage.matchId);
  else if (t === "match_preview") renderAdminMatchPreviewPage(content, topPage.matchId);
  else if (t === "match_roster") renderAdminMatchRosterPage(content, topPage.matchId);
  else if (t === "challenges") renderAdminChallenges(content);
  else if (t === "challenge_room") renderAdminChallengeRoomPage(content, topPage.cid);
  else if (t === "challenge_ban_refund") renderAdminChallengeBanRefundPage(content, topPage.cid, topPage.targetUid);
  else if (t === "disputes") renderAdminDisputes(content);
  else if (t === "categories") renderAdminCategories(content);
  else if (t === "category_form") renderAdminCategoryFormPage(content, topPage.catId);
  else if (t === "content") renderAdminContent(content);
  else if (t === "content_notice") renderAdminContentNoticePage(content);
  else if (t === "content_popup") renderAdminContentPopupPage(content);
  else if (t === "content_popup_form") renderAdminContentPopupFormPage(content, topPage.editIdx);
  else if (t === "content_banner") renderAdminContentBannerPage(content);
  else if (t === "content_banner_form") renderAdminContentBannerFormPage(content, topPage.editIdx);
  else if (t === "settings") renderAdminSettings(content);
  else if (t === "settings_logo") renderAdminSettingsLogoPage(content);
  else if (t === "settings_general") renderAdminSettingsGeneralPage(content);
  else if (t === "settings_daily_bonus") renderAdminSettingsDailyBonusPage(content);
  else if (t === "settings_spin") renderAdminSettingsSpinPage(content);
  else if (t === "settings_promo") renderAdminSettingsPromoPage(content);
  else if (t === "settings_passcode") renderAdminSettingsPasscodePage(content);
  else if (t === "users") renderAdminUsers(content);
  else if (t === "user_inspect") renderAdminUserInspectPage(content, topPage.uid, topPage.fallbackName, topPage.fallbackNumId);
  else if (t === "user_add_balance") renderAdminUserAddBalancePage(content, topPage.uid);
  else if (t === "quests") renderAdminQuests(content);
  else if (t === "quest_add") renderAdminQuestAddPage(content);
  else if (t === "faqs") renderAdminFaqs(content);
  else if (t === "faq_add") renderAdminFaqAddPage(content);
  else if (t === "guides") renderAdminGuides(content);
  else if (t === "guide_add") renderAdminGuideAddPage(content);
  else if (t === "rules") renderAdminRules(content);
  else if (t === "rule_create_match") renderAdminCreateMatchRulePage(content);
  else if (t === "rule_form") renderAdminRuleFormPage(content, topPage.ruleIdx);
  else if (t === "support") renderAdminSupport(content);
  else if (t === "privacy_policy") renderAdminPrivacyPolicy(content);
  else if (t === "developer_info") renderAdminDeveloperInfo(content);
  else if (t === "payment") renderAdminPaymentSettings(content);
  else if (t === "image_preview") renderAdminImagePreviewPage(content, topPage.src, topPage.title);
  else if (t === "text_preview") renderAdminTextPreviewPage(content, topPage.title, topPage.body);
  else if (t === "dev_preview") renderAdminDevPreviewPage(content, topPage.data);
  else resetAdminPages();
}

function renderAdminOverview(container) {
  const totalDep = state.adminDeposits.filter((d) => d.status === "approved").reduce((s, d) => s + Number(d.amount || 0), 0);
  const totalWd = state.adminWithdrawals.filter((w) => w.status === "paid").reduce((s, w) => s + Number(w.amount || 0), 0);
  const totalTopupSales = state.adminTopups.filter((t) => t.status === "completed").reduce((s, t) => s + Number(t.price || 0), 0);
  const totalPrize = state.adminUsers.reduce((s, u) => s + Number(u.totalEarned || 0), 0);
  const activeMatches = state.matches.filter((m) => {
    const st = getEffectiveMatchStatus(m);
    return st === "upcoming" || st === "live";
  }).length;

  container.innerHTML = `
    <div class="admin-kpi-grid">
      <div class="admin-kpi-card"><span>মোট Approved ডিপোজিট</span><strong class="tabular">৳${totalDep}</strong></div>
      <div class="admin-kpi-card"><span>মোট Paid উইথড্র</span><strong class="tabular">৳${totalWd}</strong></div>
      <div class="admin-kpi-card"><span>ডায়মন্ড শপ বিক্রি</span><strong class="tabular">৳${totalTopupSales}</strong></div>
      <div class="admin-kpi-card"><span>মোট প্রাইজ ডিস্ট্রিবিউট</span><strong class="tabular">৳${totalPrize}</strong></div>
      <div class="admin-kpi-card"><span>মোট ইউজার</span><strong class="tabular">${state.adminUsers.length}</strong></div>
      <div class="admin-kpi-card"><span>সক্রিয় ম্যাচ</span><strong class="tabular">${activeMatches}</strong></div>
      <div class="admin-kpi-card"><span>পেন্ডিং ডিপোজিট / উইথড্র</span><strong class="tabular">${state.adminDeposits.filter((d) => d.status === "pending").length} / ${state.adminWithdrawals.filter((w) => w.status === "pending").length}</strong></div>
      <div class="admin-kpi-card"><span>পেন্ডিং টপ-আপ / ডিসপিউট</span><strong class="tabular">${state.adminTopups.filter((t) => t.status === "pending").length} / ${state.adminDisputes.filter((d) => d.status === "open").length}</strong></div>
    </div>
    <div class="card-surface">
      <h3 class="card-title">ব্রডকাস্ট নোটিফিকেশন পাঠান</h3>
      <form id="admBroadcastForm" class="stack-form">
        <div class="form-group"><label>শিরোনাম</label><input id="bcTitle" required placeholder="যেমন: নতুন টুর্নামেন্ট লাইভ!" /></div>
        <div class="form-group"><label>বার্তা</label><textarea id="bcMsg" required placeholder="সব প্লেয়ারদের জন্য নোটিফিকেশন লিখুন"></textarea></div>
        <button type="submit" class="btn btn-primary">সকল ইউজারকে পাঠান</button>
      </form>
    </div>
  `;

  document.getElementById("admBroadcastForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;
    try {
      const nid = `notif_bc_${Date.now()}`;
      await setDoc(doc(db, "notifications", nid), {
        id: nid,
        uid: "ALL",
        title: document.getElementById("bcTitle").value.trim(),
        message: document.getElementById("bcMsg").value.trim(),
        type: "info",
        read: false,
        createdAtMs: Date.now(),
        createdAt: serverTimestamp()
      });
      e.target.reset();
      showToast("ব্রডকাস্ট নোটিফিকেশন পাঠানো হয়েছে!", "success");
    } catch (err) {
      showToast("ব্রডকাস্ট পাঠানো যায়নি: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function resolveAdminRequestAvatarUser(item) {
  const uid = String(item?.uid || "").trim();
  const cached = uid ? findParticipantLookupUser(uid, state.adminUsers) : null;
  return {
    name: String(cached?.name || item?.userName || "Player").trim(),
    photoURL: String(cached?.photoURL || item?.photoURL || "").trim(),
    avatarId: String(cached?.avatarId || item?.avatarId || "initial").trim()
  };
}

function renderAdminDeposits(container) {
  if (!state.adminDeposits.length) {
    container.innerHTML = `<div class="empty-state">কোনো ডিপোজিট রিকোয়েস্ট নেই।</div>`;
    return;
  }
  const canInspectUser = hasAdminPermission("users");
  container.innerHTML = state.adminDeposits
    .map((d) => {
      const avatarUser = resolveAdminRequestAvatarUser(d);
      const displayName = d.userName || avatarUser.name;
      const avatarHtml = canInspectUser
        ? `<button
              type="button"
              class="adm-req-avatar-btn"
              data-adm-inspect-user="${esc(d.uid || "")}"
              data-fallback-name="${esc(displayName)}"
              data-fallback-numid="${esc(d.userNumericId || "")}"
              title="ইউজারের তথ্য দেখুন"
              aria-label="ইউজারের তথ্য দেখুন"
            >${buildAvatarInnerHtml(avatarUser)}</button>`
        : `<div class="adm-req-avatar-btn" aria-hidden="true">${buildAvatarInnerHtml(avatarUser)}</div>`;
      return `
      <div class="admin-item-card">
        <div class="adm-req-top">
          <div class="adm-req-user-row">
            ${avatarHtml}
            <div class="adm-req-user-meta">
              <strong class="adm-req-title" data-i18n-skip="true">${esc(displayName)} (#${esc(d.userNumericId || "—")}) · ৳${Number(d.amount || 0)}</strong>
              <p class="row-sub">${esc(String(d.method || "").toUpperCase())} · নম্বর: <span data-i18n-skip="true">${esc(d.senderPhone || "—")}</span> · TrxID: <code>${esc(d.trxId || "—")}</code></p>
            </div>
          </div>
          <span class="status-label status-${esc(d.status)}">${esc(d.status)}</span>
        </div>
        ${
          d.status === "pending"
            ? `<div class="admin-btn-row">
                <button type="button" class="btn btn-emerald btn-xs" data-adm-dep-approve="${esc(d.id)}">Approve করুন</button>
                <button type="button" class="btn btn-danger btn-xs" data-adm-dep-reject="${esc(d.id)}">Reject করুন</button>
              </div>`
            : ""
        }
      </div>`;
    })
    .join("");
}

function renderAdminDepositRejectPage(container, depositId) {
  const d = state.adminDeposits.find((x) => x.id === depositId);
  if (!d) {
    container.innerHTML = `
      <div class="empty-state">এই ডিপোজিট রিকোয়েস্টটি পাওয়া যায়নি।</div>
      <button type="button" class="btn btn-outline btn-full" id="admDepRejBackBtn" style="margin-top:12px;">ফিরে যান</button>
    `;
    document.getElementById("admDepRejBackBtn")?.addEventListener("click", () => popAdminPage());
    return;
  }

  container.innerHTML = `
    <div class="card-surface" style="margin-bottom:14px;">
      <h3 class="card-title">রিকোয়েস্ট তথ্য</h3>
      <p class="row-sub"><strong>${esc(d.userName || "Player")}</strong> (#${esc(d.userNumericId || "—")}) · ৳${Number(d.amount || 0)}</p>
      <p class="row-sub">${esc(String(d.method || "").toUpperCase())} · নম্বর: ${esc(d.senderPhone || "—")} · TrxID: <code>${esc(d.trxId || "—")}</code></p>
    </div>
    <div class="card-surface">
      <h3 class="card-title">ডিপোজিট রিজেক্ট কারণ লিখুন</h3>
      <form id="rejectDepForm" class="stack-form">
        <div class="form-group">
          <label for="rejDepReason">বাতিলের কারণ</label>
          <input id="rejDepReason" required value="TrxID বা পরিমাণ সঠিক নয়" />
        </div>
        <div class="admin-btn-row">
          <button type="submit" class="btn btn-danger" style="flex:1;">রিজেক্ট কনফার্ম করুন</button>
          <button type="button" id="admDepRejCancelBtn" class="btn btn-outline">বাতিল</button>
        </div>
      </form>
    </div>
  `;

  document.getElementById("admDepRejCancelBtn")?.addEventListener("click", () => popAdminPage());
  document.getElementById("rejectDepForm")?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const submitBtn = ev.target.querySelector('button[type="submit"]');
    const reason = document.getElementById("rejDepReason").value.trim();
    if (submitBtn) submitBtn.disabled = true;
    try {
      await runTransaction(db, async (tx) => {
        const depRef = doc(db, "deposits", d.id);
        const depSnap = await tx.get(depRef);
        if (!depSnap.exists() || depSnap.data().status !== "pending") {
          throw new Error("এই ডিপোজিটটি ইতিমধ্যে প্রসেস করা হয়েছে।");
        }
        tx.update(depRef, { status: "rejected", rejectReason: reason, processedAt: serverTimestamp() });
        const nid = `notif_rej_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
        tx.set(doc(db, "notifications", nid), {
          id: nid,
          uid: d.uid,
          title: "ডিপোজিট বাতিল হয়েছে",
          message: `৳${d.amount} ডিপোজিট বাতিল হয়েছে। কারণ: ${reason}`,
          type: "warning",
          read: false,
          createdAtMs: Date.now(),
          createdAt: serverTimestamp()
        });
      });
      showToast("ডিপোজিট রিজেক্ট করা হয়েছে।", "info");
      popAdminPage();
    } catch (err) {
      showToast(err.message || "ডিপোজিট রিজেক্ট ব্যর্থ হয়েছে।", "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function renderAdminWithdrawals(container) {
  if (!state.adminWithdrawals.length) {
    container.innerHTML = `<div class="empty-state">কোনো উইথড্র রিকোয়েস্ট নেই।</div>`;
    return;
  }
  const canInspectUser = hasAdminPermission("users");
  container.innerHTML = state.adminWithdrawals
    .map((w) => {
      const avatarUser = resolveAdminRequestAvatarUser(w);
      const displayName = w.userName || avatarUser.name;
      const avatarHtml = canInspectUser
        ? `<button
              type="button"
              class="adm-req-avatar-btn"
              data-adm-inspect-user="${esc(w.uid || "")}"
              data-fallback-name="${esc(displayName)}"
              data-fallback-numid="${esc(w.userNumericId || "")}"
              title="ইউজারের তথ্য দেখুন"
              aria-label="ইউজারের তথ্য দেখুন"
            >${buildAvatarInnerHtml(avatarUser)}</button>`
        : `<div class="adm-req-avatar-btn" aria-hidden="true">${buildAvatarInnerHtml(avatarUser)}</div>`;
      return `
      <div class="admin-item-card">
        <div class="adm-req-top">
          <div class="adm-req-user-row">
            ${avatarHtml}
            <div class="adm-req-user-meta">
              <strong class="adm-req-title" data-i18n-skip="true">${esc(displayName)} (#${esc(w.userNumericId || "—")}) · ৳${Number(w.amount || 0)}</strong>
              <p class="row-sub">${esc(String(w.method || "").toUpperCase())}${w.accountType ? ` (${esc(w.accountType)})` : ""} · নম্বর: <span data-i18n-skip="true">${esc(w.phone || "—")}</span></p>
            </div>
          </div>
          <span class="status-label status-${esc(w.status)}">${esc(w.status)}</span>
        </div>
        ${
          w.status === "pending"
            ? `<div class="admin-btn-row">
                <button type="button" class="btn btn-emerald btn-xs" data-adm-wd-paid="${esc(w.id)}">Paid / Approve</button>
                <button type="button" class="btn btn-danger btn-xs" data-adm-wd-reject="${esc(w.id)}">Reject & Auto Refund</button>
              </div>`
            : ""
        }
      </div>`;
    })
    .join("");
}

function sortMatchesSoonestFirst(a, b) {
  const ta = Number(a?.startTime || 0) > 0 ? Number(a.startTime) : Number.MAX_SAFE_INTEGER;
  const tb = Number(b?.startTime || 0) > 0 ? Number(b.startTime) : Number.MAX_SAFE_INTEGER;
  return ta - tb;
}

function renderAdminMatches(container) {
  const visibleMatches = state.matches.filter((m) => !isMatchExpiredCompleted(m));
  const totalMatches = visibleMatches.length;
  const totalActive = visibleMatches.filter((m) => {
    const st = getEffectiveMatchStatus(m);
    return st === "upcoming" || st === "live";
  }).length;

  container.innerHTML = `
    <p class="row-sub" style="margin-bottom:10px;">ক্যাটাগরি অনুযায়ী সব ম্যাচের রুম আইডি, স্লট ও ফলাফল পরিচালনা করুন।</p>
    <div class="category-grid adm-cat-grid">
      <button type="button" class="category-card adm-cat-card-item adm-match-all-card" data-adm-match-cat="all">
        <div class="adm-match-all-thumb" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="3" y="3" width="7" height="7" rx="1.5"/>
            <rect x="14" y="3" width="7" height="7" rx="1.5"/>
            <rect x="3" y="14" width="7" height="7" rx="1.5"/>
            <rect x="14" y="14" width="7" height="7" rx="1.5"/>
          </svg>
          <span>ALL MATCHES</span>
        </div>
        <h3 class="category-name">ALL</h3>
        <p class="category-count tabular">${totalMatches} টি ম্যাচ (${totalActive} সক্রিয়)</p>
      </button>
      ${state.categories
        .map((c) => {
          const catMatches = visibleMatches.filter((m) => m.categoryId === c.id);
          const activeCount = catMatches.filter((m) => {
            const st = getEffectiveMatchStatus(m);
            return st === "upcoming" || st === "live";
          }).length;
          const isHidden = c.active === false;
          return `
          <button type="button" class="category-card adm-cat-card-item ${isHidden ? "is-hidden-cat" : ""}" data-adm-match-cat="${esc(c.id)}">
            ${isHidden ? `<span class="adm-cat-hidden-tag">Hidden</span>` : ""}
            <div class="category-thumb-wrap">
              <img src="${esc(c.imageUrl || "./cat-br.jpg")}" alt="${esc(c.name)}" referrerpolicy="no-referrer" />
            </div>
            <h3 class="category-name">${esc(c.name)}</h3>
            <p class="category-count tabular">${catMatches.length} টি ম্যাচ${activeCount > 0 ? ` (${activeCount} সক্রিয়)` : ""}</p>
          </button>`;
        })
        .join("")}
    </div>
  `;
}

function renderAdminMatchesCatPage(container, categoryId) {
  const isAll = !categoryId || categoryId === "all";
  const selectedCat = isAll ? null : state.categories.find((c) => c.id === categoryId);
  if (!isAll && !selectedCat) {
    container.innerHTML = `<div class="empty-state">ক্যাটাগরিটি খুঁজে পাওয়া যায়নি।</div>`;
    return;
  }

  const catNameMap = Object.fromEntries(state.categories.map((c) => [c.id, c.name]));
  const rawList = (isAll ? [...state.matches] : state.matches.filter((m) => m.categoryId === categoryId)).filter(
    (m) => !isMatchExpiredCompleted(m)
  );

  const activeMatches = rawList
    .filter((m) => {
      const st = getEffectiveMatchStatus(m);
      return st === "upcoming" || st === "live";
    })
    .sort(sortMatchesSoonestFirst);
  const endedMatches = rawList
    .filter((m) => {
      const st = getEffectiveMatchStatus(m);
      return st !== "upcoming" && st !== "live";
    })
    .sort((a, b) => Number(b?.startTime || 0) - Number(a?.startTime || 0));
  const sortedMatches = [...activeMatches, ...endedMatches];

  const headingTitle = isAll ? "সব ক্যাটাগরি (ALL)" : selectedCat.name;

  container.innerHTML = `
    <div class="card-surface" style="margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
      <div>
        <strong style="display:block;font-size:15px;">${esc(headingTitle)}</strong>
        <span class="row-sub tabular">মোট ${sortedMatches.length} টি ম্যাচ · আগে শুরু হওয়া ম্যাচ উপরে</span>
      </div>
      <button type="button" class="btn btn-primary btn-sm" data-adm-open-match-form="${esc(categoryId || "all")}">+ নতুন ম্যাচ তৈরি করুন</button>
    </div>

    ${
      sortedMatches.length
        ? sortedMatches
            .map((m) => {
              const effStatus = getEffectiveMatchStatus(m);
              const feeLabel = Number(m.entryFee || 0) <= 0 ? "FREE" : `৳${m.entryFee}`;
              const catPrefix = isAll && catNameMap[m.categoryId] ? `${esc(catNameMap[m.categoryId])} · ` : "";
              const filled = Number(m.filledSlots || 0);
              const max = Math.max(1, Number(m.maxSlots || 48));
              const pct = max > 0 ? Math.min(100, Math.round((filled / max) * 100)) : 0;
              const randomTag = isRandomTeamMatch(m) ? " · Random Player ON" : "";
              return `
      <div class="admin-item-card">
        <strong>${esc(m.title)}</strong> <span class="status-label status-${effStatus === "completed" ? "approved" : effStatus === "live" ? "paid" : "pending"}">${esc(effStatus)}</span>
        <p class="row-sub">${catPrefix}${esc(m.gameMode)}${randomTag} · এন্ট্রি ফি ${feeLabel} · প্রাইজ ৳${m.totalPrize} · পার কিল ৳${Number(m.perKill || 0)} · স্লট ${filled}/${max} · ${esc(formatDateTimeBD(m.startTime).time)} (${esc(formatDateTimeBD(m.startTime).date)})</p>
        <div class="admin-btn-row">
          <button type="button" class="btn btn-sky btn-xs" data-adm-room="${esc(m.id)}">Room ID/Pass</button>
          <button type="button" class="btn btn-emerald btn-xs" data-adm-result="${esc(m.id)}">রেজাল্ট ও প্রাইজ</button>
          <button type="button" class="btn btn-outline btn-xs" data-adm-roster="${esc(m.id)}">প্লেয়ার/রিফান্ড</button>
          <button type="button" class="btn btn-secondary btn-xs" data-adm-edit-match="${esc(m.id)}">এডিট</button>
          <button type="button" class="btn btn-secondary btn-xs" data-adm-clone-match="${esc(m.id)}">ক্লোন</button>
          <button type="button" class="btn btn-danger btn-xs" data-adm-del-match="${esc(m.id)}">ডিলিট</button>
          <button type="button" class="btn btn-outline btn-xs adm-preview-btn" data-adm-preview-match="${esc(m.id)}">প্রিভিউ</button>
        </div>
        <div class="adm-slot-progress-bar">
          <div class="slot-progress-fill" style="width:${pct}%"></div>
          <span class="adm-slot-progress-text tabular">${filled}/${max}</span>
        </div>
      </div>`;
            })
            .join("")
        : `<div class="empty-state">এই ক্যাটাগরিতে এখনো কোনো ম্যাচ নেই। উপরের <strong>+ নতুন ম্যাচ তৈরি করুন</strong> বাটনে চাপ দিয়ে ম্যাচ তৈরি করুন।</div>`
    }
  `;
}

function renderAdminMatchFormPage(container, categoryId = "all", matchId = "") {
  const m = matchId ? state.matches.find((x) => x.id === matchId) : null;
  const isEdit = Boolean(m);
  const effectiveCatId = isEdit ? m.categoryId : categoryId && categoryId !== "all" ? categoryId : (state.categories[0]?.id || "");
  const selectedCat = state.categories.find((c) => c.id === effectiveCatId);
  const defaultThumb = (isEdit ? m.thumbnailUrl : "") || selectedCat?.imageUrl || "./cat-lonewolf.jpg";

  const FF_MAPS = [
    "Bermuda",
    "Bermuda Remastered",
    "Purgatory",
    "Kalahari",
    "Alpine",
    "NeXTerra",
    "Solara",
    "Iron Dome",
    "Craftland"
  ];
  const targetMap = isEdit ? (m.map || "Bermuda") : "Bermuda";
  const allMaps = FF_MAPS.includes(targetMap) ? FF_MAPS : [...FF_MAPS, targetMap];

  const catOptions = state.categories
    .map((c) => `<option value="${esc(c.id)}" ${c.id === effectiveCatId ? "selected" : ""}>${esc(c.name)}</option>`)
    .join("");
  const mapOptions = allMaps
    .map((mp) => `<option value="${esc(mp)}" ${mp === targetMap ? "selected" : ""}>${esc(mp)}</option>`)
    .join("");

  const curStatus = isEdit ? getEffectiveMatchStatus(m) : "upcoming";

  container.innerHTML = `
    <div class="card-surface">
      <h3 class="card-title">${isEdit ? `ম্যাচ এডিট: ${esc(m.title)}` : "নতুন ম্যাচ তৈরি করুন"}</h3>
      <form id="admMatchForm" class="stack-form">
        <input type="hidden" id="admMatchEditId" value="${esc(isEdit ? m.id : "")}" />
        <div class="form-grid-2">
          <div class="form-group"><label>ম্যাচ শিরোনাম</label><input id="admMTitle" required placeholder="যেমন: লোন উলফ #০২" value="${esc(isEdit ? m.title || "" : "")}" /></div>
          <div class="form-group"><label>ক্যাটাগরি</label><select id="admMCat">${catOptions}</select></div>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label>গেম মোড</label>
            <select id="admMMode">
              <option ${!isEdit || m.gameMode === "Solo" ? "selected" : ""}>Solo</option>
              <option ${isEdit && m.gameMode === "Duo" ? "selected" : ""}>Duo</option>
              <option ${isEdit && m.gameMode === "Squad" ? "selected" : ""}>Squad</option>
            </select>
          </div>
          <div class="form-group"><label>ম্যাপ সিলেক্ট করুন</label><select id="admMMap" required>${mapOptions}</select></div>
        </div>
        <div id="admMRandomPlayerWrap" class="adm-toggle-card hidden">
          <div class="adm-toggle-copy">
            <span id="admMRandomPlayerTitle" class="adm-toggle-title">Random Player (Solo/Duo অপশন)</span>
            <span id="admMRandomPlayerSub" class="adm-toggle-sub">ON করলে Duo/Squad ম্যাচে ইউজার Solo অথবা পুরো টিম সিলেক্ট করে জয়েন করতে পারবে এবং Solo প্লেয়াররা অটো-পেয়ার হবে।</span>
          </div>
          <label class="adm-switch" for="admMRandomPlayer">
            <input id="admMRandomPlayer" type="checkbox" />
            <span class="adm-switch-track"><span class="adm-switch-thumb"></span></span>
            <span id="admMRandomPlayerState" class="adm-switch-state">OFF</span>
          </label>
        </div>
        <div class="form-grid-2">
          <div class="form-group"><label>এন্ট্রি ফি (৳) [খালি রাখলে FREE]</label><input id="admMFee" type="number" min="0" placeholder="খালি রাখলে FREE দেখাবে" value="${isEdit && Number(m.entryFee || 0) > 0 ? Number(m.entryFee) : ""}" /></div>
          <div class="form-group"><label>মোট পুরস্কার (৳)</label><input id="admMPrize" type="number" min="0" required value="${isEdit ? Number(m.totalPrize || 0) : 160}" /></div>
        </div>
        <div class="form-grid-2">
          <div class="form-group"><label>প্রতি কিল (৳) [ঐচ্ছিক]</label><input id="admMKill" type="number" min="0" placeholder="খালি রাখলে ০ দেখাবে" value="${isEdit && Number(m.perKill || 0) > 0 ? Number(m.perKill) : ""}" /></div>
          <div class="form-group"><label>মোট স্লট</label><input id="admMSlots" type="number" min="2" required value="${isEdit ? Number(m.maxSlots || 4) : 4}" /></div>
        </div>
        <div class="form-group">
          <label>Price Money (টপ ১০ প্লেয়ার) [ঐচ্ছিক]</label>
          <button type="button" id="admMPriceMoneyBtn" class="adm-picker-trigger">
            <span id="admMPriceMoneyLabel">প্রাইজ মানি সেট করুন (১–১০ পজিশন)</span>
            <span class="adm-picker-caret">&#9662;</span>
          </button>
          <input type="hidden" id="admMTopPrizesJson" value="[]" />
        </div>
        <div class="form-grid-2">
          <div class="form-group"><label>শুরুর তারিখ ও সময়</label><input id="admMStart" type="datetime-local" required /></div>
          <div class="form-group">
            <label>স্ট্যাটাস</label>
            <select id="admMStatus">
              <option value="upcoming" ${curStatus === "upcoming" ? "selected" : ""}>upcoming</option>
              <option value="live" ${curStatus === "live" ? "selected" : ""}>live</option>
              <option value="completed" ${curStatus === "completed" ? "selected" : ""}>completed</option>
            </select>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label>থাম্বনেইল ছবি (URL বা ফাইল)</label>
            <input id="admMThumb" value="${esc(defaultThumb)}" placeholder="https://... বা ${esc(defaultThumb)}" />
            <input type="hidden" id="admMThumbData" value="" />
            <div class="adm-img-upload-row">
              <img id="admMThumbPreview" class="adm-img-preview-thumb" src="${esc(defaultThumb)}" alt="Preview" referrerpolicy="no-referrer" />
              <label class="btn btn-sky btn-xs" for="admMThumbFile" style="cursor:pointer;">ফাইল থেকে ছবি</label>
              <input id="admMThumbFile" type="file" accept="image/*" class="hidden" />
              <button type="button" id="admMThumbClear" class="btn btn-outline btn-xs hidden">রিসেট</button>
            </div>
            <span class="adm-img-size-hint">রেকমেন্ডেড সাইজ: 512×512 px (1:1)</span>
          </div>
          <div class="form-group"><label>YouTube Live URL (ঐচ্ছিক)</label><input id="admMYt" placeholder="https://youtube.com/live/..." value="${esc(isEdit ? m.youtubeStreamUrl || "" : "")}" /></div>
        </div>
        <div class="form-group">
          <label for="admMRuleSelect">ম্যাচের নিয়মকানুন (Rules সিলেক্ট করুন)</label>
          <select id="admMRuleSelect" required></select>
          <input type="hidden" id="admMLegacyRules" value="" />
          <span id="admMRulePreviewHint" class="adm-img-size-hint"></span>
        </div>
        <div class="admin-btn-row">
          <button type="submit" class="btn btn-primary" style="flex:1;">${isEdit ? "ম্যাচ আপডেট করুন" : "ম্যাচ সেভ করুন"}</button>
          <button type="button" id="admMResetBtn" class="btn btn-outline">বাতিল</button>
        </div>
      </form>
    </div>
  `;

  const startEl = document.getElementById("admMStart");
  if (startEl) {
    const baseMs = isEdit && m.startTime ? Number(m.startTime) : Date.now() + 3600 * 1000;
    const dtVal = new Date(baseMs);
    dtVal.setMinutes(dtVal.getMinutes() - dtVal.getTimezoneOffset());
    startEl.value = dtVal.toISOString().slice(0, 16);
  }

  wireAdminMediaField({
    urlInputId: "admMThumb",
    dataInputId: "admMThumbData",
    fileInputId: "admMThumbFile",
    previewImgId: "admMThumbPreview",
    clearBtnId: "admMThumbClear",
    fallbackUrl: defaultThumb || "./cat-br.jpg",
    maxDim: 600,
    quality: 0.7,
    maxLength: 150000
  });
  populateAdminMediaField("admMThumb", "admMThumbData", "admMThumbPreview", "admMThumbClear", defaultThumb, defaultThumb || "./cat-br.jpg");

  syncPriceMoneyTriggerDisplay(isEdit ? extractMatchTopPrizes(m) : []);
  syncAdminMatchRuleSelect(isEdit ? (m.ruleId || "") : "", isEdit ? (m.rules || "") : "");

  const syncRandomPlayerFieldUI = (forceVal = null) => {
    const modeVal = document.getElementById("admMMode")?.value || "Solo";
    const wrap = document.getElementById("admMRandomPlayerWrap");
    const chk = document.getElementById("admMRandomPlayer");
    const stateLabel = document.getElementById("admMRandomPlayerState");
    const titleEl = document.getElementById("admMRandomPlayerTitle");
    const subEl = document.getElementById("admMRandomPlayerSub");
    const switchLbl = chk?.closest(".adm-switch");
    if (!wrap || !chk) return;
    const isTeamMode = modeVal === "Duo" || modeVal === "Squad";
    wrap.classList.toggle("hidden", !isTeamMode);
    if (!isTeamMode) {
      chk.checked = false;
    } else if (forceVal !== null) {
      chk.checked = Boolean(forceVal);
    }
    if (titleEl) {
      titleEl.textContent = modeVal === "Squad" ? "Random Player (Solo/Squad অপশন)" : "Random Player (Solo/Duo অপশন)";
    }
    if (subEl) {
      subEl.textContent =
        modeVal === "Squad"
          ? "ON করলে Squad ম্যাচে ইউজার Solo (১/৪ অংশ ফি) অথবা Squad (পুরো স্লট ফি) সিলেক্ট করে জয়েন করতে পারবে এবং Solo প্লেয়াররা অটো-পেয়ার হবে।"
          : "ON করলে Duo ম্যাচে ইউজার Solo (অর্ধেক ফি) অথবা Duo (পুরো স্লট ফি) সিলেক্ট করে জয়েন করতে পারবে এবং Solo প্লেয়াররা অটো-পেয়ার হবে।";
    }
    const isOn = isTeamMode && chk.checked;
    if (stateLabel) stateLabel.textContent = isOn ? "ON" : "OFF";
    switchLbl?.classList.toggle("is-on", isOn);
  };
  syncRandomPlayerFieldUI(isEdit ? Boolean(m.randomPlayer) : false);

  document.getElementById("admMMode")?.addEventListener("change", () => syncRandomPlayerFieldUI());
  document.getElementById("admMRandomPlayer")?.addEventListener("change", () => syncRandomPlayerFieldUI());
  document.getElementById("admMPriceMoneyBtn")?.addEventListener("click", () => openPriceMoneyModal());
  document.getElementById("admMCat")?.addEventListener("change", () => {
    if (!document.getElementById("admMatchEditId")?.value) {
      syncAdminMatchRuleSelect();
    }
  });
  document.getElementById("admMRuleSelect")?.addEventListener("change", () => {
    const sel = document.getElementById("admMRuleSelect");
    const hintEl = document.getElementById("admMRulePreviewHint");
    const legacyEl = document.getElementById("admMLegacyRules");
    if (!sel || !hintEl) return;
    const ruleObj = getConfiguredGameRulesList().find((r) => r.id === sel.value);
    const txt = sel.value === "__legacy__" ? (legacyEl?.value || "") : (ruleObj?.rules || "");
    const firstLine = String(txt).split("\n")[0].trim();
    hintEl.textContent = firstLine ? `প্রিভিউ: ${firstLine.slice(0, 85)}${firstLine.length > 85 ? "..." : ""}` : "";
  });

  document.getElementById("admMResetBtn")?.addEventListener("click", () => popAdminPage());

  document.getElementById("admMatchForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const editId = document.getElementById("admMatchEditId").value;
    const mid = editId || `match_${Date.now()}`;
    const startMs = new Date(document.getElementById("admMStart").value).getTime();
    if (!Number.isFinite(startMs) || startMs <= 0) {
      return showToast("শুরুর সঠিক তারিখ ও সময় দিন।", "warning");
    }
    const maxSlots = Math.round(Number(document.getElementById("admMSlots").value));
    if (!Number.isFinite(maxSlots) || maxSlots < 2) {
      return showToast("মোট স্লট কমপক্ষে ২ হতে হবে।", "warning");
    }

    const rawFee = document.getElementById("admMFee").value.trim();
    const fee = rawFee === "" ? 0 : Math.max(0, Number(rawFee) || 0);
    const totalPrize = Math.max(0, Number(document.getElementById("admMPrize").value) || 0);
    const rawKill = document.getElementById("admMKill").value.trim();
    const perKill = rawKill === "" ? 0 : Math.max(0, Number(rawKill) || 0);
    const ytRaw = document.getElementById("admMYt").value.trim();
    const ytClean = ytRaw ? normalizeBannerUrl(ytRaw) : "";
    if (ytRaw && !ytClean) {
      return showToast("সঠিক YouTube URL দিন (https://...)।", "warning");
    }

    let topPrizes = [];
    try {
      topPrizes = normalizeTopPrizesList(JSON.parse(document.getElementById("admMTopPrizesJson")?.value || "[]"));
    } catch {
      topPrizes = [];
    }

    const selectedRuleId = document.getElementById("admMRuleSelect")?.value || "";
    const configuredRules = getConfiguredGameRulesList();
    const chosenRuleObj = configuredRules.find((r) => r.id === selectedRuleId);
    const resolvedRuleText =
      selectedRuleId === "__legacy__"
        ? (document.getElementById("admMLegacyRules")?.value || "সততার সাথে খেলুন।")
        : (chosenRuleObj?.rules || configuredRules[0]?.rules || "সততার সাথে খেলুন।");

    const selectedGameMode = document.getElementById("admMMode").value;
    const isRandomPlayerEnabled =
      (selectedGameMode === "Duo" || selectedGameMode === "Squad") &&
      Boolean(document.getElementById("admMRandomPlayer")?.checked);

    const existingMatch = editId ? state.matches.find((x) => x.id === editId) : null;
    if (existingMatch && maxSlots < Number(existingMatch.filledSlots || 0)) {
      return showToast(`ইতিমধ্যে ${existingMatch.filledSlots}টি স্লট পূর্ণ হয়েছে — মোট স্লট এর চেয়ে কম দেওয়া যাবে না!`, "warning");
    }
    const baseData = {
      id: mid,
      matchNumber: existingMatch?.matchNumber || generateMatchNumber(),
      categoryId: document.getElementById("admMCat").value,
      title: document.getElementById("admMTitle").value.trim(),
      gameMode: selectedGameMode,
      randomPlayer: isRandomPlayerEnabled,
      perspective: "TPP",
      map: document.getElementById("admMMap").value.trim() || "Bermuda",
      thumbnailUrl: resolveAdminMediaValue("admMThumb", "admMThumbData", "./cat-br.jpg"),
      youtubeStreamUrl: ytClean,
      entryFee: fee,
      totalPrize,
      perKill,
      topPrizes,
      prizeBreakdown: topPrizes.length
        ? topPrizes.map((p) => ({ rank: p.rank, amount: p.amount }))
        : [{ rank: "Winner Pool", amount: totalPrize }],
      maxSlots,
      startTime: startMs,
      status: document.getElementById("admMStatus").value,
      ...(document.getElementById("admMStatus").value === "completed"
        ? { completedAtMs: existingMatch?.completedAtMs || Date.now() }
        : {}),
      ruleId: selectedRuleId === "__legacy__" ? "" : (chosenRuleObj?.id || selectedRuleId),
      rules: resolvedRuleText,
      updatedAt: serverTimestamp()
    };

    if (submitBtn) submitBtn.disabled = true;
    try {
      if (!editId) {
        baseData.filledSlots = 0;
        baseData.takenSlots = [];
        baseData.slotTeams = {};
        baseData.slotProfiles = {};
        baseData.results = [];
        baseData.createdAt = serverTimestamp();
        await setDoc(doc(db, "matches", mid), baseData);
        await setDoc(doc(db, "matches", mid, "private", "room"), { roomId: "", roomPassword: "" });
        playUiSound("match_create");
        const feeText = fee <= 0 ? "FREE" : `৳${fee}`;
        publishBroadcastNotification(
          `নতুন ম্যাচ যোগ হয়েছে: ${baseData.title}`,
          `${baseData.gameMode} (${baseData.map}) · ফি: ${feeText} · প্রাইজ: ৳${totalPrize} · সময়: ${formatDateTimeBD(startMs).time}`,
          "success"
        );
      } else {
        await updateDoc(doc(db, "matches", mid), baseData);
      }
      autoLiveSyncedIds.delete(mid);
      autoTransitionedUiIds.delete(mid);
      showToast("ম্যাচ সেভ হয়েছে!", "success");
      popAdminPage();
    } catch (err) {
      showToast("ম্যাচ সেভ করতে সমস্যা হয়েছে: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

async function renderAdminMatchRoomPage(container, matchId) {
  const mObj = state.matches.find((x) => x.id === matchId);
  container.innerHTML = `<div class="card-surface"><p class="row-sub">Room তথ্য লোড হচ্ছে...</p></div>`;
  try {
    const roomSnap = await getDoc(doc(db, "matches", matchId, "private", "room"));
    const top = state.adminPageStack[state.adminPageStack.length - 1];
    if (!container.isConnected || top?.type !== "match_room" || top?.matchId !== matchId) return;
    const cur = roomSnap.exists() ? roomSnap.data() : { roomId: "", roomPassword: "" };

    container.innerHTML = `
      <div class="card-surface" style="margin-bottom:14px;">
        <h3 class="card-title">${esc(mObj?.title || "Match")}</h3>
        <p class="row-sub" style="margin:0;">Room ID ও Password আপডেট করলে জয়েন করা সব প্লেয়ারের কাছে অটোমেটিক নোটিফিকেশন চলে যাবে।</p>
      </div>
      <div class="card-surface">
        <form id="admRoomForm" class="stack-form">
          <div class="form-group"><label for="admRoomIdIn">Room ID</label><input id="admRoomIdIn" required value="${esc(cur.roomId || "")}" placeholder="Room ID লিখুন" /></div>
          <div class="form-group"><label for="admRoomPassIn">Room Password</label><input id="admRoomPassIn" required value="${esc(cur.roomPassword || "")}" placeholder="Password লিখুন" /></div>
          <div class="admin-btn-row">
            <button type="submit" class="btn btn-primary" style="flex:1;">সেভ করুন ও প্লেয়ারদের নোটিফাই করুন</button>
            <button type="button" id="admRoomCancelBtn" class="btn btn-outline">বাতিল</button>
          </div>
        </form>
      </div>
    `;

    document.getElementById("admRoomCancelBtn")?.addEventListener("click", () => popAdminPage());
    document.getElementById("admRoomForm")?.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const submitBtn = ev.target.querySelector('button[type="submit"]');
      const roomId = document.getElementById("admRoomIdIn").value.trim();
      const roomPassword = document.getElementById("admRoomPassIn").value.trim();
      if (submitBtn) submitBtn.disabled = true;
      try {
        await setDoc(doc(db, "matches", matchId, "private", "room"), { roomId, roomPassword, updatedAt: serverTimestamp() });
        const regs = await getDocs(query(collection(db, "registrations"), where("matchId", "==", matchId)));
        const joinedRegs = regs.docs.filter((r) => r.data().status === "joined");
        const nowMs = Date.now();
        await Promise.all(
          joinedRegs.map((r) => {
            const safeRid = String(r.id || r.data().uid || "p").replace(/[^a-zA-Z0-9_\-]/g, "_").slice(0, 120);
            const nid = `notif_room_${nowMs}_${safeRid}`;
            localCreatedNotifIds.add(nid);
            return setDoc(doc(db, "notifications", nid), {
              id: nid,
              uid: r.data().uid,
              title: `রুম আইডি ও পাসওয়ার্ড রেডি: ${mObj?.title || "Match"}`,
              message: `Room ID: ${roomId} | Password: ${roomPassword}`,
              type: "room",
              read: false,
              createdAtMs: nowMs,
              createdAt: serverTimestamp()
            });
          })
        );
        showToast("Room ID/Pass আপডেট ও প্লেয়ারদের নোটিফাই করা হয়েছে!", "success");
        popAdminPage();
      } catch (err) {
        showToast("Room ID আপডেট করতে সমস্যা: " + (err.message || ""), "error");
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  } catch (err) {
    container.innerHTML = `<div class="empty-state">রুম তথ্য লোড করতে সমস্যা হয়েছে: ${esc(err.message || "")}</div>`;
  }
}

async function renderAdminMatchResultPage(container, matchId) {
  const mObj = state.matches.find((x) => x.id === matchId);
  container.innerHTML = `<div class="card-surface"><p class="row-sub">জয়েন করা প্লেয়ারদের তালিকা লোড হচ্ছে...</p></div>`;
  try {
    const regsSnap = await getDocs(query(collection(db, "registrations"), where("matchId", "==", matchId)));
    const top = state.adminPageStack[state.adminPageStack.length - 1];
    if (!container.isConnected || top?.type !== "match_result" || top?.matchId !== matchId) return;

    const regs = regsSnap.docs
      .map((d) => d.data())
      .filter((r) => r.status === "joined")
      .sort((a, b) => Number(a.slotNumber || 0) - Number(b.slotNumber || 0));

    if (!regs.length) {
      container.innerHTML = `
        <div class="empty-state">এই ম্যাচে কোনো জয়েন করা প্লেয়ার নেই।</div>
        <button type="button" class="btn btn-outline btn-full" id="admResEmptyBack" style="margin-top:12px;">ফিরে যান</button>
      `;
      document.getElementById("admResEmptyBack")?.addEventListener("click", () => popAdminPage());
      return;
    }

    const modeCount = getMatchModePlayerCount(mObj?.gameMode);
    const rowsHtml = regs
      .map((r) => {
        const slotKey = String(r.slotNumber || "");
        const slotProf = (mObj?.slotProfiles && mObj.slotProfiles[slotKey]) || null;
        const uObj =
          (state.adminUsers || []).find((u) => u.uid === r.uid) ||
          findPublicUserByUid(r.uid) ||
          null;
        const ignList = extractSlotPlayerIgns(
          Array.isArray(r.players) && r.players.length ? r.players : slotProf?.players,
          r.teamName || uObj?.ign || r.userName || "",
          modeCount
        );
        const displayIgn = ignList.join(", ") || r.teamName || uObj?.ign || r.userName || `Slot #${r.slotNumber}`;
        const primaryName = ignList[0] || r.teamName || uObj?.ign || r.userName || `Slot #${r.slotNumber}`;
        const avatarObj = {
          name: uObj?.name || slotProf?.name || r.userName || primaryName,
          photoURL: uObj?.photoURL || slotProf?.photoURL || "",
          avatarId: uObj?.avatarId || slotProf?.avatarId || "initial"
        };
        return `
          <div class="adm-res-row" data-res-uid="${esc(r.uid)}" data-res-reg="${esc(r.id)}" data-res-slot="${r.slotNumber}" data-res-name="${esc(primaryName)}">
            <div class="adm-res-player">
              <div class="adm-res-avatar">${buildAvatarInnerHtml(avatarObj)}</div>
              <div class="adm-res-info">
                <strong class="adm-res-ign" title="${esc(displayIgn)}">${esc(displayIgn)}</strong>
                <span class="adm-res-sub">Slot #${r.slotNumber}</span>
              </div>
            </div>
            <div class="adm-res-inputs">
              <label class="adm-res-field">
                <span>Kill</span>
                <input type="number" class="res-kills" value="0" min="0" inputmode="numeric" />
              </label>
              <label class="adm-res-field">
                <span>Rank</span>
                <input type="number" class="res-rank" value="0" min="0" inputmode="numeric" />
              </label>
              <label class="adm-res-field prize">
                <span>Total Prize</span>
                <input type="number" class="res-prize" value="0" min="0" inputmode="numeric" />
              </label>
            </div>
          </div>`;
      })
      .join("");

    container.innerHTML = `
      <div class="card-surface" style="margin-bottom:14px;">
        <h3 class="card-title">${esc(mObj?.title || "Match")} — রেজাল্ট ও প্রাইজ</h3>
        <p class="row-sub" style="margin:0;">প্রতি স্লটের Kill, Rank ও Total Prize (প্রতি কিল ৳${mObj?.perKill || 0}) লিখে পাবলিশ করুন।</p>
      </div>
      <div class="card-surface">
        <form id="admDistResultForm" class="stack-form">
          <div class="adm-res-list">${rowsHtml}</div>
          <div class="admin-btn-row">
            <button type="submit" class="btn btn-emerald" style="flex:1;">রেজাল্ট পাবলিশ ও Winning Balance-এ পাঠান</button>
            <button type="button" id="admResCancelBtn" class="btn btn-outline">বাতিল</button>
          </div>
        </form>
      </div>
    `;

    document.getElementById("admResCancelBtn")?.addEventListener("click", () => popAdminPage());
    document.getElementById("admDistResultForm")?.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const submitBtn = ev.target.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;
      try {
        const cards = [...document.querySelectorAll("[data-res-uid]")];
        if (!cards.length) throw new Error("কোনো প্লেয়ার সারি পাওয়া যায়নি।");
        const resultsArr = [];
        let settledCount = 0;
        for (const card of cards) {
          const uid = card.dataset.resUid;
          const regId = card.dataset.resReg;
          const slot = Number(card.dataset.resSlot);
          const teamName = card.dataset.resName;
          const rawKills = Number(card.querySelector(".res-kills").value);
          const rawRank = Number(card.querySelector(".res-rank").value);
          const rawPrize = Number(card.querySelector(".res-prize").value);
          const kills = Number.isFinite(rawKills) ? Math.max(0, Math.round(rawKills)) : 0;
          const rank = Number.isFinite(rawRank) ? Math.max(0, Math.round(rawRank)) : 0;
          const prize = Number.isFinite(rawPrize) ? Math.max(0, Math.round(rawPrize * 100) / 100) : 0;

          const settled = await runTransaction(db, async (tx) => {
            const uRef = doc(db, "users", uid);
            const lRef = doc(db, "leaderboard", uid);
            const regRef = doc(db, "registrations", regId);
            const [uSnap, lSnap, regSnap] = await Promise.all([tx.get(uRef), tx.get(lRef), tx.get(regRef)]);
            if (!uSnap.exists()) return false;
            if (!regSnap.exists() || regSnap.data().status !== "joined") return false;
            const uData = uSnap.data();

            const curMonth = getCurrentMonthKey();
            const prevLb = lSnap.exists() ? lSnap.data() : {};
            const sameUserMonth = uData.monthlyKey === curMonth;
            const nextTotalKills = Number(uData.totalKills || 0) + kills;
            const nextTotalWins = Number(uData.totalWins || 0) + (rank === 1 ? 1 : 0);
            const nextTotalEarned = Number(uData.totalEarned || 0) + prize;
            const nextMonthlyEarned = (sameUserMonth ? Number(uData.monthlyEarned || 0) : 0) + prize;
            const nextMonthlyWins = (sameUserMonth ? Number(uData.monthlyWins || 0) : 0) + (rank === 1 ? 1 : 0);
            const nextMatchesPlayed = Number(uData.matchesPlayed || prevLb.matchesPlayed || 0);
            const nowMs = Date.now();

            tx.update(uRef, {
              winningBalance: Number(uData.winningBalance || 0) + prize,
              totalKills: nextTotalKills,
              totalWins: nextTotalWins,
              totalEarned: nextTotalEarned,
              monthlyKey: curMonth,
              monthlyEarned: nextMonthlyEarned,
              monthlyWins: nextMonthlyWins,
              updatedAt: serverTimestamp()
            });
            tx.set(
              lRef,
              {
                uid,
                numericId: uData.numericId,
                name: uData.name,
                ign: uData.ign || teamName,
                username: uData.username || `player_${uData.numericId || ""}`,
                photoURL: String(uData.photoURL || "").slice(0, 150000),
                avatarId: String(uData.avatarId || "initial").slice(0, 24),
                totalKills: nextTotalKills,
                totalWins: nextTotalWins,
                totalEarned: nextTotalEarned,
                matchesPlayed: nextMatchesPlayed,
                monthlyKey: curMonth,
                monthlyEarned: nextMonthlyEarned,
                monthlyWins: nextMonthlyWins,
                monthlyMatches: prevLb.monthlyKey === curMonth ? Number(prevLb.monthlyMatches || 0) : Number(uData.monthlyMatches || 1),
                lastEarnedAtMs: nowMs
              },
              { merge: true }
            );
            tx.update(regRef, { status: "completed", kills, rank, prizeWon: prize, completedAtMs: nowMs });
            if (prize > 0) {
              const txId = `tx_win_${nowMs}_${uid.slice(0, 5)}_${Math.random().toString(36).slice(2, 5)}`;
              tx.set(doc(db, "transactions", txId), {
                id: txId, uid, type: "match_win", amount: prize,
                title: `ম্যাচ জয়: ${mObj.title}`, description: `Rank #${rank} · ${kills} কিল`,
                balanceType: "winning", createdAtMs: nowMs, createdAt: serverTimestamp()
              });
              const nid = `notif_win_${nowMs}_${uid.slice(0, 5)}_${Math.random().toString(36).slice(2, 5)}`;
              tx.set(doc(db, "notifications", nid), {
                id: nid, uid, title: "অভিনন্দন! ম্যাচ প্রাইজ পেয়েছেন",
                message: `${mObj.title} থেকে ৳${prize} আপনার Winning Balance-এ যোগ হয়েছে!`,
                type: "success", read: false, createdAtMs: nowMs, createdAt: serverTimestamp()
              });
            }
            return true;
          });

          if (settled) {
            settledCount += 1;
            resultsArr.push({ uid, slot, teamName, kills, rank, prize });
          }
        }
        if (settledCount === 0) {
          throw new Error("কোনো জয়েন করা প্লেয়ারের রেজাল্ট প্রসেস করা যায়নি (ইতিমধ্যে পাবলিশ হয়ে থাকতে পারে)।");
        }
        const existingResults = Array.isArray(mObj?.results) ? mObj.results : [];
        const mergedResults = existingResults.length
          ? [
              ...existingResults.filter((er) => !resultsArr.some((nr) => nr.uid === er.uid && Number(nr.slot) === Number(er.slot))),
              ...resultsArr
            ]
          : resultsArr;
        await updateDoc(doc(db, "matches", matchId), {
          status: "completed",
          completedAtMs: Date.now(),
          results: mergedResults,
          updatedAt: serverTimestamp()
        });
        const topWinner = [...resultsArr].sort((a, b) => (b.prize || 0) - (a.prize || 0))[0];
        if (topWinner && Number(topWinner.prize || 0) > 0) {
          const feedId = `feed_win_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          await setDoc(doc(db, "live_feed", feedId), {
            id: feedId,
            type: "match_win",
            text: `${topWinner.teamName} "${mObj.title}" জিতে পুরস্কার পেলেন`,
            amount: Number(topWinner.prize || 0),
            createdAtMs: Date.now(),
            createdAt: serverTimestamp()
          });
        }
        showToast("রেজাল্ট ও প্রাইজ সফলভাবে বণ্টন করা হয়েছে!", "success");
        popAdminPage();
      } catch (err) {
        showToast("রেজাল্ট পাবলিশ করতে সমস্যা: " + (err.message || ""), "error");
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  } catch (err) {
    container.innerHTML = `<div class="empty-state">রেজাল্ট পেজ লোড ব্যর্থ: ${esc(err.message || "")}</div>`;
  }
}

async function renderAdminMatchPreviewPage(container, matchId) {
  const mObj = state.matches.find((x) => x.id === matchId);
  if (!mObj) {
    container.innerHTML = `<div class="empty-state">ম্যাচটি খুঁজে পাওয়া যায়নি।</div>`;
    return;
  }
  container.innerHTML = `<div class="card-surface"><p class="row-sub">স্লট তথ্য লোড হচ্ছে...</p></div>`;

  let joinedRegs = [];
  try {
    const regsSnap = await getDocs(query(collection(db, "registrations"), where("matchId", "==", matchId)));
    joinedRegs = regsSnap.docs.map((d) => d.data()).filter((r) => r.status === "joined");
  } catch {}

  const top = state.adminPageStack[state.adminPageStack.length - 1];
  if (!container.isConnected || top?.type !== "match_preview" || top?.matchId !== matchId) return;

  const regsBySlot = new Map();
  joinedRegs.forEach((r) => {
    const sNum = Number(r.slotNumber || 0);
    if (!regsBySlot.has(sNum)) regsBySlot.set(sNum, []);
    regsBySlot.get(sNum).push(r);
  });

  const maxSlots = Math.max(1, Number(mObj.maxSlots || 48));
  const modeCount = getMatchModePlayerCount(mObj.gameMode);

  let filledCount = 0;
  const slotItems = [];
  for (let slotNum = 1; slotNum <= maxSlots; slotNum++) {
    const regsForSlot = regsBySlot.get(slotNum) || [];
    const isTaken = regsForSlot.length > 0 || isSlotOccupied(mObj, slotNum);
    if (isTaken) {
      filledCount++;
      const { entries, isPartial, filledInSlot, modeCount: slotModeCount } = buildSlotPlayerEntries(mObj, slotNum, {
        isMySlot: false,
        regsForSlot,
        adminUsers: state.adminUsers || []
      });
      const playerRowsHtml = entries.map((entry) => renderSlotPlayerRowHtml(entry)).join("");

      slotItems.push({
        taken: true,
        html: `
          <div class="md-team-card filled${isPartial ? " partial" : ""}" data-adm-slot-state="filled">
            <div class="md-slot-head">
              <div class="md-team-left">
                <span class="md-team-num-badge">Slot #${slotNum}</span>
              </div>
              <span class="md-slot-mode-meta">${esc(mObj.gameMode || "Solo")}${isPartial ? ` · ${filledInSlot}/${slotModeCount} Random` : ""}</span>
            </div>
            <div class="md-slot-players-list${modeCount > 1 ? " multi" : ""}">${playerRowsHtml}</div>
          </div>`
      });
    } else {
      slotItems.push({
        taken: false,
        html: `
          <div class="md-team-card" data-adm-slot-state="open">
            <div class="md-team-left">
              <span class="md-team-num-badge">Slot #${slotNum}</span>
              <div class="md-player-avatar" aria-hidden="true">+</div>
              <div class="md-player-info">
                <span class="md-open-slot-label">Open slot</span>
              </div>
            </div>
          </div>`
      });
    }
  }

  const displayFilled = Math.max(filledCount, Number(mObj.filledSlots || 0));
  const previewPct = maxSlots > 0 ? Math.min(100, Math.round((displayFilled / maxSlots) * 100)) : 0;
  const openCount = Math.max(0, maxSlots - filledCount);

  container.innerHTML = `
    <div class="card-surface" style="margin-bottom:12px;">
      <h3 class="card-title" style="margin-bottom:6px;">${esc(mObj.title)}</h3>
      <div class="adm-preview-summary">
        <div class="adm-preview-meta">
          <span>মোড: <strong>${esc(mObj.gameMode || "Solo")}</strong></span>
          <span class="tabular">জয়েন: <strong>${filledCount}/${maxSlots}</strong></span>
        </div>
        <div class="adm-slot-progress-bar" style="margin-top:7px;">
          <div class="slot-progress-fill" style="width:${previewPct}%"></div>
          <span class="adm-slot-progress-text tabular">${filledCount}/${maxSlots}</span>
        </div>
        <div class="adm-preview-filters">
          <button type="button" class="btn btn-primary btn-xs active" data-adm-prev-filter="all">সব (${maxSlots})</button>
          <button type="button" class="btn btn-secondary btn-xs" data-adm-prev-filter="filled">জয়েন করা (${filledCount})</button>
          <button type="button" class="btn btn-secondary btn-xs" data-adm-prev-filter="open">খালি (${openCount})</button>
        </div>
      </div>
    </div>
    <div class="md-teams-grid" id="admPreviewSlotsGrid">${slotItems.map((s) => s.html).join("")}</div>
  `;

  container.querySelectorAll("[data-adm-prev-filter]").forEach((filterBtn) => {
    filterBtn.addEventListener("click", () => {
      const mode = filterBtn.dataset.admPrevFilter;
      container.querySelectorAll("[data-adm-prev-filter]").forEach((b) => {
        const isAct = b === filterBtn;
        b.classList.toggle("btn-primary", isAct);
        b.classList.toggle("btn-secondary", !isAct);
        b.classList.toggle("active", isAct);
      });
      container.querySelectorAll("[data-adm-slot-state]").forEach((card) => {
        const st = card.dataset.admSlotState;
        const show = mode === "all" || mode === st;
        card.classList.toggle("hidden", !show);
      });
    });
  });
}

async function renderAdminMatchRosterPage(container, matchId) {
  const mObj = state.matches.find((x) => x.id === matchId);
  container.innerHTML = `<div class="card-surface"><p class="row-sub">প্লেয়ার তালিকা লোড হচ্ছে...</p></div>`;
  try {
    const regsSnap = await getDocs(query(collection(db, "registrations"), where("matchId", "==", matchId)));
    const top = state.adminPageStack[state.adminPageStack.length - 1];
    if (!container.isConnected || top?.type !== "match_roster" || top?.matchId !== matchId) return;

    const regs = regsSnap.docs
      .map((d) => d.data())
      .filter((r) => r.status === "joined")
      .sort((a, b) => Number(a.slotNumber || 0) - Number(b.slotNumber || 0));

    container.innerHTML = `
      <div class="card-surface" style="margin-bottom:14px;">
        <h3 class="card-title" style="margin-bottom:4px;">${esc(mObj?.title || "Match")}</h3>
        <p class="row-sub" style="margin:0;">মোট জয়েন: ${regs.length} জন। একক প্লেয়ার অথবা পুরো ম্যাচ ক্যানসেল করে সবাইকে রিফান্ড দিন।</p>
      </div>
      ${
        regs.length
          ? `<button type="button" class="btn btn-danger btn-full" id="cancelAllMatchBtn" style="margin-bottom:12px;">পুরো ম্যাচ ক্যানসেল ও সবাইকে রিফান্ড</button>
             ${regs
               .map(
                 (r) => `
               <div class="history-row" style="margin-bottom:8px;">
                 <div><strong>স্লট #${r.slotNumber} · ${esc(r.teamName)}</strong><p class="row-sub">ID #${r.userNumericId} · ৳${r.entryFeePaid}</p></div>
                 <button type="button" class="btn btn-danger btn-xs" data-refund-one="${esc(r.id)}">রিফান্ড</button>
               </div>`
               )
               .join("")}`
          : `<div class="empty-state">কোনো জয়েন করা প্লেয়ার নেই।</div>`
      }
    `;

    const refundSingle = async (reg) => {
      await runTransaction(db, async (tx) => {
        const uRef = doc(db, "users", reg.uid);
        const regRef = doc(db, "registrations", reg.id);
        const mRef = doc(db, "matches", matchId);
        const lRef = doc(db, "leaderboard", reg.uid);
        const [uSnap, regSnap, mSnap, lSnap] = await Promise.all([tx.get(uRef), tx.get(regRef), tx.get(mRef), tx.get(lRef)]);
        if (!regSnap.exists() || regSnap.data().status !== "joined") return;

        const regData = regSnap.data();
        const refundAmt = Math.max(0, Number(regData.entryFeePaid || reg.entryFeePaid || 0));
        const nowMs = Date.now();
        const mData = mSnap.exists() ? mSnap.data() : null;

        if (uSnap.exists()) {
          const uData = uSnap.data();
          const userPatch = {
            depositBalance: Number(uData.depositBalance || 0) + refundAmt,
            updatedAt: serverTimestamp()
          };
          if (!mData || mData.status !== "completed") {
            const decMatches = Math.max(0, Number(uData.matchesPlayed || 0) - 1);
            userPatch.matchesPlayed = decMatches;
            if (lSnap.exists()) {
              tx.set(lRef, { matchesPlayed: decMatches }, { merge: true });
            }
          }
          tx.update(uRef, userPatch);
        }

        if (mSnap.exists() && mData) {
          const sNum = Number(regData.slotNumber || reg.slotNumber || 0);
          const k = String(sNum);
          const nextTaken = (Array.isArray(mData.takenSlots) ? mData.takenSlots : []).map((n) => Number(n));
          const nextSlotTeams = { ...(mData.slotTeams || {}) };
          const nextSlotProfiles = { ...(mData.slotProfiles || {}) };
          let nextFilledSlots = Math.max(0, Number(mData.filledSlots || 0));

          const curProf = nextSlotProfiles[k];
          const modeCount = getMatchModePlayerCount(mData.gameMode);
          if (curProf && Array.isArray(curProf.members) && curProf.members.length > 1) {
            const remMembers = curProf.members.filter((mb) => String(mb?.uid || "") !== String(reg.uid));
            if (remMembers.length > 0) {
              const remIgns = remMembers.map((mb) => String(mb?.ign || mb?.name || "").trim()).filter(Boolean);
              const pairTitle = remIgns.join(" & ").slice(0, 50) || remMembers[0].name || `Slot ${k}`;
              nextSlotTeams[k] = pairTitle;
              nextSlotProfiles[k] = {
                ...curProf,
                isPartialSolo: remMembers.length < modeCount,
                members: remMembers,
                players: remIgns,
                teamName: pairTitle
              };
            } else {
              delete nextSlotTeams[k];
              delete nextSlotProfiles[k];
              nextFilledSlots = Math.max(0, nextFilledSlots - 1);
            }
          } else {
            delete nextSlotTeams[k];
            delete nextSlotProfiles[k];
            const filteredTaken = nextTaken.filter((n) => n !== sNum);
            nextTaken.length = 0;
            nextTaken.push(...filteredTaken);
            nextFilledSlots = Math.max(0, nextFilledSlots - 1);
          }

          tx.update(mRef, {
            filledSlots: nextFilledSlots,
            takenSlots: nextTaken,
            slotTeams: nextSlotTeams,
            slotProfiles: nextSlotProfiles,
            updatedAt: serverTimestamp()
          });
        }

        tx.delete(regRef);
        const txId = `tx_mref_${nowMs}_${reg.uid.slice(0, 4)}_${Math.random().toString(36).slice(2, 5)}`;
        tx.set(doc(db, "transactions", txId), {
          id: txId, uid: reg.uid, type: "refund", amount: refundAmt,
          title: `ম্যাচ রিফান্ড: ${mObj?.title || "Match"}`, description: `স্লট #${regData.slotNumber || reg.slotNumber} রিফান্ড`,
          balanceType: "deposit", createdAtMs: nowMs, createdAt: serverTimestamp()
        });
        const nid = `notif_mref_${nowMs}_${reg.uid.slice(0, 4)}_${Math.random().toString(36).slice(2, 5)}`;
        tx.set(doc(db, "notifications", nid), {
          id: nid, uid: reg.uid, title: "ম্যাচ এন্ট্রি ফি রিফান্ড",
          message: `${mObj?.title || "ম্যাচ"}-এর ৳${refundAmt} আপনার ব্যালেন্সে রিফান্ড করা হয়েছে।`,
          type: "info", read: false, createdAtMs: nowMs, createdAt: serverTimestamp()
        });
      });
    };

    container.querySelectorAll("[data-refund-one]").forEach((one) => {
      one.addEventListener("click", async () => {
        const targetReg = regs.find((r) => r.id === one.dataset.refundOne);
        if (!targetReg || one.disabled) return;
        one.disabled = true;
        try {
          await refundSingle(targetReg);
          showToast("প্লেয়ারকে রিফান্ড ও স্লট খালি করা হয়েছে!", "success");
          renderAdminMatchRosterPage(container, matchId);
        } catch (err) {
          one.disabled = false;
          showToast("রিফান্ড করতে সমস্যা: " + (err.message || ""), "error");
        }
      });
    });

    document.getElementById("cancelAllMatchBtn")?.addEventListener("click", async (ev) => {
      const btn = ev.currentTarget;
      if (btn.disabled) return;
      btn.disabled = true;
      try {
        for (const r of regs) await refundSingle(r);
        await updateDoc(doc(db, "matches", matchId), {
          status: "cancelled",
          filledSlots: 0,
          takenSlots: [],
          slotTeams: {},
          slotProfiles: {},
          updatedAt: serverTimestamp()
        });
        showToast("ম্যাচ ক্যানসেল ও সবাইকে রিফান্ড সম্পন্ন হয়েছে!", "success");
        popAdminPage();
      } catch (err) {
        btn.disabled = false;
        showToast("ম্যাচ ক্যানসেল করতে সমস্যা: " + (err.message || ""), "error");
      }
    });
  } catch (err) {
    container.innerHTML = `<div class="empty-state">প্লেয়ার তালিকা লোড ব্যর্থ: ${esc(err.message || "")}</div>`;
  }
}

function renderAdminTopups(container) {
  container.innerHTML = `
    <h3 class="section-h2" style="margin-bottom:10px;">টপ-আপ ও শপ অর্ডারসমূহ</h3>
    ${
      !state.adminTopups.length
        ? `<div class="empty-state">কোনো টপ-আপ বা শপ অর্ডার নেই।</div>`
        : state.adminTopups
            .map((t) => {
              const isShop = t.orderType === "shop" || String(t.packageId || "").startsWith("shop_");
              return `
      <div class="admin-item-card">
        <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <div>
            <strong>
              <span class="status-label ${isShop ? "status-pending" : "status-approved"}" style="margin-right:6px;">${isShop ? "Shop" : "Top Up"}</span>
              ${esc(t.userName)} (#${t.userNumericId}) · ${esc(t.packageName)}
            </strong>
            <p class="row-sub">FF UID: <code>${esc(t.playerUid)}</code> · মূল্য: ৳${t.price}</p>
          </div>
          <span class="status-label status-${t.status === "completed" ? "approved" : esc(t.status)}">${esc(t.status)}</span>
        </div>
        ${
          t.status === "pending"
            ? `<div class="admin-btn-row">
                <button type="button" class="btn btn-emerald btn-xs" data-adm-topup-done="${esc(t.id)}">Completed মার্ক করুন</button>
                <button type="button" class="btn btn-danger btn-xs" data-adm-topup-reject="${esc(t.id)}">Reject & Auto Refund</button>
              </div>`
            : ""
        }
      </div>`;
            })
            .join("")
    }
  `;
}

function getDraftDiamondPackages() {
  const rawPkgs = Array.isArray(state.appConfig?.diamondPackages)
    ? state.appConfig.diamondPackages
    : DEFAULT_APP_CONFIG.diamondPackages;
  return rawPkgs.map((p, i) => ({
    id: String(p.id || `pkg_${i + 1}`),
    name: String(p.name || ""),
    diamonds: Number(p.diamonds || 0),
    price: Number(p.price || 10),
    badge: String(p.badge || "")
  }));
}

async function saveDiamondPkgsToDb(pkgsList, msg = "ডায়মন্ড অফার আপডেট হয়েছে!") {
  const cleaned = pkgsList.map((p, idx) => ({
    id: String(p.id || `pkg_${Date.now()}_${idx}`),
    name: String(p.name || "").trim() || `Offer #${idx + 1}`,
    diamonds: Math.max(0, Math.round(Number(p.diamonds || 0))),
    price: Math.min(50000, Math.max(10, Math.round(Number(p.price || 10)))),
    badge: String(p.badge || "").trim()
  }));
  await setDoc(doc(db, "app_config", "public"), { diamondPackages: cleaned }, { merge: true });
  showToast(msg, "success");
}

function getDraftShopProducts() {
  const rawProds = Array.isArray(state.appConfig?.shopProducts)
    ? state.appConfig.shopProducts
    : DEFAULT_APP_CONFIG.shopProducts;
  return rawProds.map((p, i) => ({
    id: String(p.id || `sp_${i + 1}`),
    name: String(p.name || ""),
    desc: String(p.desc || ""),
    price: Number(p.price || 10),
    badge: String(p.badge || "")
  }));
}

async function saveShopProdsToDb(prodsList, msg = "শপ প্রোডাক্ট আপডেট হয়েছে!") {
  const cleaned = prodsList.map((p, idx) => ({
    id: String(p.id || `sp_${Date.now()}_${idx}`),
    name: String(p.name || "").trim() || `Product #${idx + 1}`,
    desc: String(p.desc || "").trim(),
    price: Math.min(50000, Math.max(10, Math.round(Number(p.price || 10)))),
    badge: String(p.badge || "").trim()
  }));
  await setDoc(doc(db, "app_config", "public"), { shopProducts: cleaned }, { merge: true });
  showToast(msg, "success");
}

function renderAdminTopupSettings(container) {
  const isTopupEnabled = state.appConfig?.topupEnabled !== false;
  const isShopEnabled = state.appConfig?.shopEnabled !== false;
  const pkgsCount = getDraftDiamondPackages().length;
  const prodsCount = getDraftShopProducts().length;

  container.innerHTML = `
    <div class="card-surface" style="margin-bottom:14px;">
      <div class="adm-topup-status-bar">
        <div>
          <h3 class="card-title" style="margin:0 0 4px;">টপ আপ সেটিং — ডায়মন্ড কন্ট্রোল</h3>
          <p class="row-sub" style="margin:0;">
            বর্তমান স্ট্যাটাস:
            <span class="status-label ${isTopupEnabled ? "status-approved" : "status-rejected"}">
              ${isTopupEnabled ? "চালু (On)" : "বন্ধ (Not Available)"}
            </span>
          </p>
        </div>
        <button type="button" id="admToggleTopupEnabledBtn" class="btn ${isTopupEnabled ? "btn-danger" : "btn-emerald"} btn-sm">
          ${isTopupEnabled ? "টপ-আপ বন্ধ করুন (Off)" : "টপ-আপ চালু করুন (On)"}
        </button>
      </div>
    </div>

    <div class="card-surface" style="margin-bottom:14px;">
      <div class="adm-topup-status-bar">
        <div>
          <h3 class="card-title" style="margin:0 0 4px;">Others > Shop সেটিং (গেমিং প্রোডাক্ট)</h3>
          <p class="row-sub" style="margin:0;">
            বর্তমান স্ট্যাটাস:
            <span class="status-label ${isShopEnabled ? "status-approved" : "status-rejected"}">
              ${isShopEnabled ? "চালু (On)" : "বন্ধ (Not Available)"}
            </span>
          </p>
        </div>
        <button type="button" id="admToggleShopEnabledBtn" class="btn ${isShopEnabled ? "btn-danger" : "btn-emerald"} btn-sm">
          ${isShopEnabled ? "শপ বন্ধ করুন (Off)" : "শপ চালু করুন (On)"}
        </button>
      </div>
    </div>

    <div class="adm-menu-stack">
      <button type="button" class="adm-menu-card" data-adm-open-page="topup_packages">
        <div class="adm-menu-card-left">
          <span class="adm-menu-card-icon" aria-hidden="true">💎</span>
          <div class="adm-menu-card-copy">
            <strong>ডায়মন্ড অফার ও মূল্য নিয়ন্ত্রণ (${pkgsCount}টি)</strong>
            <span>সব ডায়মন্ড প্যাকেজ এডিট, ডিলিট ও নতুন অফার যোগ করুন</span>
          </div>
        </div>
        <span class="adm-menu-card-caret">&#8250;</span>
      </button>

      <button type="button" class="adm-menu-card" data-adm-open-page="shop_products">
        <div class="adm-menu-card-left">
          <span class="adm-menu-card-icon" aria-hidden="true">🛍️</span>
          <div class="adm-menu-card-copy">
            <strong>শপ প্রোডাক্ট ও মূল্য নিয়ন্ত্রণ (${prodsCount}টি)</strong>
            <span>সব গেমিং প্রোডাক্ট এডিট, ডিলিট ও নতুন প্রোডাক্ট যোগ করুন</span>
          </div>
        </div>
        <span class="adm-menu-card-caret">&#8250;</span>
      </button>
    </div>
  `;

  document.getElementById("admToggleTopupEnabledBtn")?.addEventListener("click", async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    try {
      const nextState = !(state.appConfig?.topupEnabled !== false);
      await setDoc(doc(db, "app_config", "public"), { topupEnabled: nextState }, { merge: true });
      showToast(
        nextState ? "ডায়মন্ড টপ-আপ চালু (On) করা হয়েছে!" : "ডায়মন্ড টপ-আপ বন্ধ (Not Available) করা হয়েছে!",
        "success"
      );
      renderAdminView(true);
    } catch (err) {
      btn.disabled = false;
      showToast("স্ট্যাটাস পরিবর্তন ব্যর্থ: " + (err.message || ""), "error");
    }
  });

  document.getElementById("admToggleShopEnabledBtn")?.addEventListener("click", async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    try {
      const nextState = !(state.appConfig?.shopEnabled !== false);
      await setDoc(doc(db, "app_config", "public"), { shopEnabled: nextState }, { merge: true });
      showToast(
        nextState ? "শপ চালু (On) করা হয়েছে!" : "শপ বন্ধ (Not Available) করা হয়েছে!",
        "success"
      );
      renderAdminView(true);
    } catch (err) {
      btn.disabled = false;
      showToast("স্ট্যাটাস পরিবর্তন ব্যর্থ: " + (err.message || ""), "error");
    }
  });
}

function renderAdminTopupPackagesPage(container) {
  const draftPkgs = getDraftDiamondPackages();

  container.innerHTML = `
    <div style="margin-bottom:14px;">
      <button type="button" class="btn btn-emerald btn-full" data-adm-open-page="topup_package_add">+ নতুন ডায়মন্ড অফার যুক্ত করুন</button>
    </div>
    <div class="card-surface">
      <div class="adm-topup-status-bar" style="margin-bottom:6px;">
        <h3 class="card-title" style="margin:0;">ডায়মন্ড অফার ও মূল্য নিয়ন্ত্রণ (${draftPkgs.length}টি)</h3>
        ${draftPkgs.length ? `<button type="button" id="admSaveAllPkgsBtn" class="btn btn-emerald btn-xs">সব পরিবর্তন সেভ করুন</button>` : ""}
      </div>
      <p class="row-sub">যেকোনো অফারের দাম বাড়াতে/কমাতে, নাম বদলাতে বা আগের অফার ডিলিট করতে নিচের কন্ট্রোল ব্যবহার করুন।</p>
      <div id="admTopupPkgRows"></div>
    </div>
  `;

  const renderPkgRows = () => {
    const wrap = document.getElementById("admTopupPkgRows");
    if (!wrap) return;
    if (!draftPkgs.length) {
      wrap.innerHTML = `<div class="empty-state" style="margin-top:8px;">কোনো ডায়মন্ড অফার নেই। উপরের বাটন থেকে নতুন অফার যুক্ত করুন।</div>`;
      return;
    }
    wrap.innerHTML = draftPkgs
      .map(
        (p, idx) => `
      <div class="adm-pkg-row" data-pkg-row="${idx}">
        <div class="adm-pkg-fields">
          <div class="form-group adm-pkg-name-wrap">
            <label>অফারের নাম</label>
            <input type="text" class="adm-pkg-name" data-pidx="${idx}" value="${esc(p.name)}" />
          </div>
          <div class="form-group">
            <label>দাম (৳)</label>
            <input type="number" class="adm-pkg-price" data-pidx="${idx}" min="10" max="50000" value="${Number(p.price)}" />
          </div>
          <div class="form-group">
            <label>ব্যাজ</label>
            <input type="text" class="adm-pkg-badge" data-pidx="${idx}" value="${esc(p.badge)}" placeholder="Popular" />
          </div>
        </div>
        <div class="adm-pkg-actions">
          <div class="adm-pkg-step-group">
            <button type="button" class="btn btn-outline btn-xs adm-pkg-step" data-pidx="${idx}" data-step="-10">-৳10</button>
            <button type="button" class="btn btn-outline btn-xs adm-pkg-step" data-pidx="${idx}" data-step="10">+৳10</button>
          </div>
          <div class="adm-pkg-step-group">
            <button type="button" class="btn btn-primary btn-xs adm-pkg-save" data-pidx="${idx}">সেভ</button>
            <button type="button" class="btn btn-danger btn-xs adm-pkg-del" data-pidx="${idx}">ডিলিট</button>
          </div>
        </div>
      </div>`
      )
      .join("");
  };

  renderPkgRows();

  document.getElementById("admTopupPkgRows")?.addEventListener("input", (e) => {
    const idx = Number(e.target.dataset.pidx);
    if (Number.isNaN(idx) || !draftPkgs[idx]) return;
    if (e.target.classList.contains("adm-pkg-name")) draftPkgs[idx].name = e.target.value;
    else if (e.target.classList.contains("adm-pkg-price")) draftPkgs[idx].price = Number(e.target.value || 10);
    else if (e.target.classList.contains("adm-pkg-badge")) draftPkgs[idx].badge = e.target.value;
  });

  document.getElementById("admTopupPkgRows")?.addEventListener("click", async (e) => {
    const stepBtn = e.target.closest(".adm-pkg-step");
    if (stepBtn) {
      const idx = Number(stepBtn.dataset.pidx);
      const delta = Number(stepBtn.dataset.step || 0);
      if (Number.isNaN(idx) || !draftPkgs[idx]) return;
      const nextPrice = Math.min(50000, Math.max(10, Math.round(Number(draftPkgs[idx].price || 10) + delta)));
      draftPkgs[idx].price = nextPrice;
      const priceInput = document.querySelector(`.adm-pkg-price[data-pidx="${idx}"]`);
      if (priceInput) priceInput.value = nextPrice;
      return;
    }

    const saveBtn = e.target.closest(".adm-pkg-save");
    if (saveBtn) {
      const idx = Number(saveBtn.dataset.pidx);
      if (Number.isNaN(idx) || !draftPkgs[idx]) return;
      if (!String(draftPkgs[idx].name || "").trim()) return showToast("অফারের নাম খালি রাখা যাবে না।", "warning");
      const pVal = Number(draftPkgs[idx].price);
      if (!Number.isFinite(pVal) || pVal < 10 || pVal > 50000) {
        return showToast("মূল্য ৳১০ থেকে ৳৫০,০০০-এর মধ্যে হতে হবে।", "warning");
      }
      saveBtn.disabled = true;
      try {
        await saveDiamondPkgsToDb(draftPkgs, `${draftPkgs[idx].name} (৳${Math.round(pVal)}) সেভ হয়েছে!`);
      } catch (err) {
        showToast("সেভ করতে সমস্যা: " + (err.message || ""), "error");
      } finally {
        saveBtn.disabled = false;
      }
      return;
    }

    const delBtn = e.target.closest(".adm-pkg-del");
    if (delBtn) {
      const idx = Number(delBtn.dataset.pidx);
      if (Number.isNaN(idx) || !draftPkgs[idx]) return;
      const backup = [...draftPkgs];
      draftPkgs.splice(idx, 1);
      delBtn.disabled = true;
      try {
        await saveDiamondPkgsToDb(draftPkgs, "অফার ডিলিট হয়েছে!");
        renderPkgRows();
      } catch (err) {
        draftPkgs.splice(0, draftPkgs.length, ...backup);
        showToast("ডিলিট করতে সমস্যা: " + (err.message || ""), "error");
      } finally {
        delBtn.disabled = false;
      }
    }
  });

  document.getElementById("admSaveAllPkgsBtn")?.addEventListener("click", async (ev) => {
    const btn = ev.currentTarget;
    for (const p of draftPkgs) {
      if (!String(p.name || "").trim()) return showToast("সব অফারের নাম লিখুন।", "warning");
      if (!Number.isFinite(Number(p.price)) || Number(p.price) < 10 || Number(p.price) > 50000) {
        return showToast("সব অফারের মূল্য ৳১০ থেকে ৳৫০,০০০-এর মধ্যে হতে হবে।", "warning");
      }
    }
    btn.disabled = true;
    try {
      await saveDiamondPkgsToDb(draftPkgs, "সব ডায়মন্ড অফারের মূল্য ও তথ্য সেভ হয়েছে!");
      renderAdminView(true);
    } catch (err) {
      showToast("সেভ করতে সমস্যা: " + (err.message || ""), "error");
    } finally {
      btn.disabled = false;
    }
  });
}

function renderAdminTopupPackageAddPage(container) {
  container.innerHTML = `
    <div class="card-surface">
      <h3 class="card-title">নতুন ডায়মন্ড অফার যুক্ত করুন</h3>
      <form id="admAddDiamondPkgForm" class="stack-form">
        <div class="form-grid-2">
          <div class="form-group"><label>অফারের নাম</label><input id="admNewPkgName" required placeholder="যেমন: 355 Diamonds / Weekly" /></div>
          <div class="form-group"><label>মূল্য (৳) [সর্বনিম্ন ১০]</label><input id="admNewPkgPrice" type="number" min="10" max="50000" required placeholder="যেমন: 245" /></div>
        </div>
        <div class="form-grid-2">
          <div class="form-group"><label>ডায়মন্ড সংখ্যা (ঐচ্ছিক)</label><input id="admNewPkgDiamonds" type="number" min="0" max="100000" placeholder="যেমন: 355" /></div>
          <div class="form-group"><label>ব্যাজ / ট্যাগ (ঐচ্ছিক)</label><input id="admNewPkgBadge" placeholder="যেমন: Popular / Hot / Best Value" /></div>
        </div>
        <div class="admin-btn-row">
          <button type="submit" class="btn btn-primary" style="flex:1;">+ নতুন অফার যুক্ত করুন</button>
          <button type="button" id="admCancelAddPkgBtn" class="btn btn-outline">বাতিল</button>
        </div>
      </form>
    </div>
  `;

  document.getElementById("admCancelAddPkgBtn")?.addEventListener("click", () => popAdminPage());
  document.getElementById("admAddDiamondPkgForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const name = document.getElementById("admNewPkgName").value.trim();
    const price = Math.round(Number(document.getElementById("admNewPkgPrice").value));
    const diamonds = Math.max(0, Math.round(Number(document.getElementById("admNewPkgDiamonds").value || 0)));
    const badge = document.getElementById("admNewPkgBadge").value.trim();
    if (!name) return showToast("অফারের নাম লিখুন।", "warning");
    if (!Number.isFinite(price) || price < 10 || price > 50000) {
      return showToast("অফারের মূল্য ৳১০ থেকে ৳৫০,০০০-এর মধ্যে দিন।", "warning");
    }
    const draftPkgs = getDraftDiamondPackages();
    draftPkgs.push({
      id: `pkg_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name,
      diamonds,
      price,
      badge
    });
    if (submitBtn) submitBtn.disabled = true;
    try {
      await saveDiamondPkgsToDb(draftPkgs, "নতুন ডায়মন্ড অফার যুক্ত হয়েছে!");
      popAdminPage();
    } catch (err) {
      showToast("অফার যুক্ত করতে সমস্যা: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function renderAdminShopProductsPage(container) {
  const draftProds = getDraftShopProducts();

  container.innerHTML = `
    <div style="margin-bottom:14px;">
      <button type="button" class="btn btn-emerald btn-full" data-adm-open-page="shop_product_add">+ নতুন শপ প্রোডাক্ট যুক্ত করুন</button>
    </div>
    <div class="card-surface">
      <div class="adm-topup-status-bar" style="margin-bottom:6px;">
        <h3 class="card-title" style="margin:0;">শপ প্রোডাক্ট তালিকা ও মূল্য নিয়ন্ত্রণ (${draftProds.length}টি)</h3>
        ${draftProds.length ? `<button type="button" id="admSaveAllShopBtn" class="btn btn-emerald btn-xs">সব প্রোডাক্ট সেভ করুন</button>` : ""}
      </div>
      <div id="admShopProdRows"></div>
    </div>
  `;

  const renderShopRows = () => {
    const wrap = document.getElementById("admShopProdRows");
    if (!wrap) return;
    if (!draftProds.length) {
      wrap.innerHTML = `<div class="empty-state" style="margin-top:8px;">কোনো শপ প্রোডাক্ট নেই। উপরের বাটন থেকে নতুন প্রোডাক্ট যুক্ত করুন।</div>`;
      return;
    }
    wrap.innerHTML = draftProds
      .map(
        (p, idx) => `
      <div class="adm-pkg-row" data-shop-row="${idx}">
        <div class="adm-pkg-fields">
          <div class="form-group adm-pkg-name-wrap">
            <label>প্রোডাক্টের নাম</label>
            <input type="text" class="adm-shop-name" data-sidx="${idx}" value="${esc(p.name)}" />
          </div>
          <div class="form-group">
            <label>দাম (৳)</label>
            <input type="number" class="adm-shop-price" data-sidx="${idx}" min="10" max="50000" value="${Number(p.price)}" />
          </div>
          <div class="form-group">
            <label>ব্যাজ</label>
            <input type="text" class="adm-shop-badge" data-sidx="${idx}" value="${esc(p.badge)}" placeholder="Popular" />
          </div>
        </div>
        <div class="adm-pkg-actions">
          <div class="adm-pkg-step-group">
            <button type="button" class="btn btn-outline btn-xs adm-shop-step" data-sidx="${idx}" data-step="-10">-৳10</button>
            <button type="button" class="btn btn-outline btn-xs adm-shop-step" data-sidx="${idx}" data-step="10">+৳10</button>
          </div>
          <div class="adm-pkg-step-group">
            <button type="button" class="btn btn-primary btn-xs adm-shop-save" data-sidx="${idx}">সেভ</button>
            <button type="button" class="btn btn-danger btn-xs adm-shop-del" data-sidx="${idx}">ডিলিট</button>
          </div>
        </div>
      </div>`
      )
      .join("");
  };

  renderShopRows();

  document.getElementById("admShopProdRows")?.addEventListener("input", (e) => {
    const idx = Number(e.target.dataset.sidx);
    if (Number.isNaN(idx) || !draftProds[idx]) return;
    if (e.target.classList.contains("adm-shop-name")) draftProds[idx].name = e.target.value;
    else if (e.target.classList.contains("adm-shop-price")) draftProds[idx].price = Number(e.target.value || 10);
    else if (e.target.classList.contains("adm-shop-badge")) draftProds[idx].badge = e.target.value;
  });

  document.getElementById("admShopProdRows")?.addEventListener("click", async (e) => {
    const stepBtn = e.target.closest(".adm-shop-step");
    if (stepBtn) {
      const idx = Number(stepBtn.dataset.sidx);
      const delta = Number(stepBtn.dataset.step || 0);
      if (Number.isNaN(idx) || !draftProds[idx]) return;
      const nextPrice = Math.min(50000, Math.max(10, Math.round(Number(draftProds[idx].price || 10) + delta)));
      draftProds[idx].price = nextPrice;
      const priceInput = document.querySelector(`.adm-shop-price[data-sidx="${idx}"]`);
      if (priceInput) priceInput.value = nextPrice;
      return;
    }

    const saveBtn = e.target.closest(".adm-shop-save");
    if (saveBtn) {
      const idx = Number(saveBtn.dataset.sidx);
      if (Number.isNaN(idx) || !draftProds[idx]) return;
      if (!String(draftProds[idx].name || "").trim()) return showToast("প্রোডাক্টের নাম খালি রাখা যাবে না।", "warning");
      const pVal = Number(draftProds[idx].price);
      if (!Number.isFinite(pVal) || pVal < 10 || pVal > 50000) {
        return showToast("মূল্য ৳১০ থেকে ৳৫০,০০০-এর মধ্যে হতে হবে।", "warning");
      }
      saveBtn.disabled = true;
      try {
        await saveShopProdsToDb(draftProds, `${draftProds[idx].name} (৳${Math.round(pVal)}) সেভ হয়েছে!`);
      } catch (err) {
        showToast("সেভ করতে সমস্যা: " + (err.message || ""), "error");
      } finally {
        saveBtn.disabled = false;
      }
      return;
    }

    const delBtn = e.target.closest(".adm-shop-del");
    if (delBtn) {
      const idx = Number(delBtn.dataset.sidx);
      if (Number.isNaN(idx) || !draftProds[idx]) return;
      const backup = [...draftProds];
      draftProds.splice(idx, 1);
      delBtn.disabled = true;
      try {
        await saveShopProdsToDb(draftProds, "প্রোডাক্ট ডিলিট হয়েছে!");
        renderShopRows();
      } catch (err) {
        draftProds.splice(0, draftProds.length, ...backup);
        showToast("ডিলিট করতে সমস্যা: " + (err.message || ""), "error");
      } finally {
        delBtn.disabled = false;
      }
    }
  });

  document.getElementById("admSaveAllShopBtn")?.addEventListener("click", async (ev) => {
    const btn = ev.currentTarget;
    for (const p of draftProds) {
      if (!String(p.name || "").trim()) return showToast("সব প্রোডাক্টের নাম লিখুন।", "warning");
      if (!Number.isFinite(Number(p.price)) || Number(p.price) < 10 || Number(p.price) > 50000) {
        return showToast("সব প্রোডাক্টের মূল্য ৳১০ থেকে ৳৫০,০০০-এর মধ্যে হতে হবে।", "warning");
      }
    }
    btn.disabled = true;
    try {
      await saveShopProdsToDb(draftProds, "সব শপ প্রোডাক্ট সেভ হয়েছে!");
      renderAdminView(true);
    } catch (err) {
      showToast("সেভ করতে সমস্যা: " + (err.message || ""), "error");
    } finally {
      btn.disabled = false;
    }
  });
}

function renderAdminShopProductAddPage(container) {
  container.innerHTML = `
    <div class="card-surface">
      <h3 class="card-title">নতুন শপ প্রোডাক্ট যুক্ত করুন</h3>
      <form id="admAddShopProdForm" class="stack-form">
        <div class="form-grid-2">
          <div class="form-group"><label>প্রোডাক্টের নাম</label><input id="admNewShopName" required placeholder="যেমন: Level Up Pass" /></div>
          <div class="form-group"><label>মূল্য (৳) [সর্বনিম্ন ১০]</label><input id="admNewShopPrice" type="number" min="10" max="50000" required placeholder="যেমন: 190" /></div>
        </div>
        <div class="form-grid-2">
          <div class="form-group"><label>সংক্ষিপ্ত বিবরণ (ঐচ্ছিক)</label><input id="admNewShopDesc" placeholder="যেমন: সব লেভেল ডায়মন্ড প্যাক" /></div>
          <div class="form-group"><label>ব্যাজ / ট্যাগ (ঐচ্ছিক)</label><input id="admNewShopBadge" placeholder="যেমন: Popular / Hot" /></div>
        </div>
        <div class="admin-btn-row">
          <button type="submit" class="btn btn-primary" style="flex:1;">+ নতুন শপ প্রোডাক্ট যুক্ত করুন</button>
          <button type="button" id="admCancelAddShopBtn" class="btn btn-outline">বাতিল</button>
        </div>
      </form>
    </div>
  `;

  document.getElementById("admCancelAddShopBtn")?.addEventListener("click", () => popAdminPage());
  document.getElementById("admAddShopProdForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const name = document.getElementById("admNewShopName").value.trim();
    const price = Math.round(Number(document.getElementById("admNewShopPrice").value));
    const desc = document.getElementById("admNewShopDesc").value.trim();
    const badge = document.getElementById("admNewShopBadge").value.trim();
    if (!name) return showToast("প্রোডাক্টের নাম লিখুন।", "warning");
    if (!Number.isFinite(price) || price < 10 || price > 50000) {
      return showToast("মূল্য ৳১০ থেকে ৳৫০,০০০-এর মধ্যে দিন।", "warning");
    }
    const draftProds = getDraftShopProducts();
    draftProds.push({
      id: `sp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name,
      desc,
      price,
      badge
    });
    if (submitBtn) submitBtn.disabled = true;
    try {
      await saveShopProdsToDb(draftProds, "নতুন শপ প্রোডাক্ট যুক্ত হয়েছে!");
      popAdminPage();
    } catch (err) {
      showToast("প্রোডাক্ট যুক্ত করতে সমস্যা: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function renderAdminCreateSettings(container) {
  const isEnabled = state.appConfig?.customChallengeEnabled !== false;
  container.innerHTML = `
    <div class="card-surface">
      <div class="adm-topup-status-bar">
        <div>
          <h3 class="card-title" style="margin:0 0 4px;">Create / তৈরী সেটিং (কাস্টম চ্যালেঞ্জ)</h3>
          <p class="row-sub" style="margin:0;">
            বর্তমান স্ট্যাটাস:
            <span class="status-label ${isEnabled ? "status-approved" : "status-rejected"}">
              ${isEnabled ? "চালু (On)" : "বন্ধ (Off)"}
            </span>
          </p>
        </div>
        <button type="button" id="admToggleCreateEnabledBtn" class="btn ${isEnabled ? "btn-danger" : "btn-emerald"} btn-sm">
          ${isEnabled ? "Create / তৈরী বন্ধ করুন (Off)" : "Create / তৈরী চালু করুন (On)"}
        </button>
      </div>
      <p class="hint-text" style="margin-top:10px;">এটি বন্ধ (Off) করলে ইউজাররা হোমস্ক্রিনের Create / তৈরী থেকে নতুন কাস্টম চ্যালেঞ্জ তৈরি বা একসেপ্ট করতে পারবে না। চালু (On) করলে সবাই ব্যবহার করতে পারবে।</p>
    </div>
  `;

  document.getElementById("admToggleCreateEnabledBtn")?.addEventListener("click", async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    try {
      const nextState = !(state.appConfig?.customChallengeEnabled !== false);
      await setDoc(doc(db, "app_config", "public"), { customChallengeEnabled: nextState }, { merge: true });
      showToast(
        nextState ? "Create / তৈরী চালু (On) করা হয়েছে!" : "Create / তৈরী বন্ধ (Off) করা হয়েছে!",
        "success"
      );
      renderAdminView(true);
    } catch (err) {
      btn.disabled = false;
      showToast("স্ট্যাটাস পরিবর্তন ব্যর্থ: " + (err.message || ""), "error");
    }
  });
}

function renderAdminLudoSettings(container) {
  const isEnabled = state.appConfig?.ludoEnabled !== false;
  const commPct = getLudoCommissionPercent(state.appConfig);
  const draftTiers = getConfiguredLudoTiers(state.appConfig).map((t) => ({ ...t }));

  const renderTierRows = () => {
    const listEl = document.getElementById("admLudoTiersList");
    if (!listEl) return;
    listEl.innerHTML = draftTiers.map((t, idx) => `
      <div class="adm-ludo-tier-row" data-ludo-row="${idx}">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <strong style="font-size:13px;color:var(--text-primary);">#${idx + 1} · ${esc(t.name || "Tier")}</strong>
          <div style="display:flex;align-items:center;gap:10px;">
            <label style="display:inline-flex;align-items:center;gap:5px;font-size:12px;color:var(--text-secondary);cursor:pointer;">
              <input type="checkbox" class="adm-ludo-active" data-idx="${idx}" ${t.active !== false ? "checked" : ""} /> সক্রিয়
            </label>
            <button type="button" class="btn btn-danger btn-xs" data-adm-ludo-del="${idx}">মুছুন</button>
          </div>
        </div>
        <div class="adm-ludo-tier-grid">
          <div class="form-group">
            <label>টিয়ারের নাম</label>
            <input type="text" class="adm-ludo-name" data-idx="${idx}" maxlength="40" value="${esc(t.name)}" />
          </div>
          <div class="form-group">
            <label>Bet (৳)</label>
            <input type="number" class="adm-ludo-bet" data-idx="${idx}" min="5" max="50000" value="${Number(t.betAmount)}" />
          </div>
          <div class="form-group">
            <label>Win (৳)</label>
            <input type="number" class="adm-ludo-win" data-idx="${idx}" min="0" max="100000" value="${Number(t.winAmount)}" />
          </div>
        </div>
      </div>
    `).join("") || `<p class="empty-msg">কোনো লুডু টিয়ার নেই। নিচ থেকে নতুন টিয়ার যোগ করুন।</p>`;
  };

  container.innerHTML = `
    <div class="card-surface" style="margin-bottom:14px;">
      <div class="adm-topup-status-bar">
        <div>
          <h3 class="card-title" style="margin:0 0 4px;">লুডু গেম কন্ট্রোল (Others → Ludo)</h3>
          <p class="row-sub" style="margin:0;">
            বর্তমান স্ট্যাটাস:
            <span class="status-label ${isEnabled ? "status-approved" : "status-rejected"}">
              ${isEnabled ? "চালু (On)" : "বন্ধ (Off)"}
            </span>
          </p>
        </div>
        <button type="button" id="admToggleLudoEnabledBtn" class="btn ${isEnabled ? "btn-danger" : "btn-emerald"} btn-sm">
          ${isEnabled ? "লুডু বন্ধ করুন (Off)" : "লুডু চালু করুন (On)"}
        </button>
      </div>
    </div>

    <div class="card-surface" style="margin-bottom:14px;">
      <h3 class="card-title" style="margin-bottom:8px;">প্ল্যাটফর্ম কমিশন (%) ও টিয়ার অ্যামাউন্ট</h3>
      <div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;margin-bottom:12px;">
        <div class="form-group" style="flex:1;min-width:140px;margin:0;">
          <label for="admLudoCommPctInput">কমিশন (%)</label>
          <input id="admLudoCommPctInput" type="number" min="0" max="50" step="0.5" value="${commPct}" />
        </div>
        <button type="button" id="admLudoRecalcBtn" class="btn btn-sky btn-sm">কমিশন অনুযায়ী সব উইন হিসাব করুন</button>
      </div>

      <div id="admLudoTiersList"></div>

      <div class="admin-btn-row" style="margin-top:12px;">
        <button type="button" id="admLudoAddTierBtn" class="btn btn-secondary btn-sm">+ নতুন টিয়ার যোগ করুন</button>
        <button type="button" id="admLudoSaveAllBtn" class="btn btn-primary btn-sm" style="flex:1;">সেটিং সংরক্ষণ করুন</button>
      </div>
    </div>

    <div class="card-surface">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
        <h3 class="card-title" style="margin:0;">সক্রিয় ও সাম্প্রতিক লুডু ম্যাচ</h3>
        <button type="button" id="admLudoRefreshMatchesBtn" class="btn btn-outline btn-xs">রিফ্রেশ</button>
      </div>
      <div id="admLudoMatchesBox"><p class="row-sub">লোড হচ্ছে...</p></div>
    </div>
  `;

  renderTierRows();

  const listEl = document.getElementById("admLudoTiersList");
  listEl?.addEventListener("input", (e) => {
    const idx = Number(e.target.dataset.idx);
    if (!Number.isInteger(idx) || !draftTiers[idx]) return;
    if (e.target.classList.contains("adm-ludo-name")) {
      draftTiers[idx].name = e.target.value;
    } else if (e.target.classList.contains("adm-ludo-bet")) {
      draftTiers[idx].betAmount = Math.round(Number(e.target.value || 0));
    } else if (e.target.classList.contains("adm-ludo-win")) {
      draftTiers[idx].winAmount = Math.round(Number(e.target.value || 0));
    }
  });
  listEl?.addEventListener("change", (e) => {
    const idx = Number(e.target.dataset.idx);
    if (!Number.isInteger(idx) || !draftTiers[idx]) return;
    if (e.target.classList.contains("adm-ludo-active")) {
      draftTiers[idx].active = e.target.checked;
    }
  });
  listEl?.addEventListener("click", (e) => {
    const delBtn = e.target.closest("[data-adm-ludo-del]");
    if (!delBtn) return;
    const idx = Number(delBtn.dataset.admLudoDel);
    if (Number.isInteger(idx) && draftTiers[idx]) {
      draftTiers.splice(idx, 1);
      renderTierRows();
    }
  });

  document.getElementById("admToggleLudoEnabledBtn")?.addEventListener("click", async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    try {
      const nextVal = !(state.appConfig?.ludoEnabled !== false);
      await setDoc(doc(db, "app_config", "public"), { ludoEnabled: nextVal }, { merge: true });
      showToast(nextVal ? "লুডু গেম চালু করা হয়েছে!" : "লুডু গেম বন্ধ করা হয়েছে!", "success");
      renderAdminView(true);
    } catch (err) {
      btn.disabled = false;
      showToast("আপডেট ব্যর্থ: " + (err.message || ""), "error");
    }
  });

  document.getElementById("admLudoRecalcBtn")?.addEventListener("click", () => {
    const pct = Math.min(50, Math.max(0, Number(document.getElementById("admLudoCommPctInput")?.value || 0)));
    draftTiers.forEach((t) => {
      const bet = Math.max(5, Math.round(Number(t.betAmount || 10)));
      t.betAmount = bet;
      t.winAmount = Math.floor(bet * 2 * (1 - pct / 100));
    });
    renderTierRows();
    showToast(`${pct}% কমিশন অনুযায়ী সব Win Amount আপডেট হয়েছে। সেভ করতে ভুলবেন না।`, "info");
  });

  document.getElementById("admLudoAddTierBtn")?.addEventListener("click", () => {
    const pct = Math.min(50, Math.max(0, Number(document.getElementById("admLudoCommPctInput")?.value || 10)));
    const nextBet = 50;
    draftTiers.push({
      id: `tier_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      name: `Tier ${draftTiers.length + 1}`,
      betAmount: nextBet,
      winAmount: Math.floor(nextBet * 2 * (1 - pct / 100)),
      active: true,
      order: draftTiers.length + 1
    });
    renderTierRows();
  });

  document.getElementById("admLudoSaveAllBtn")?.addEventListener("click", async (ev) => {
    const btn = ev.currentTarget;
    const pct = Math.min(50, Math.max(0, Number(document.getElementById("admLudoCommPctInput")?.value ?? 10)));
    if (!draftTiers.length) return showToast("কমপক্ষে ১টি টিয়ার থাকতে হবে।", "warning");

    const normalized = [];
    for (let i = 0; i < draftTiers.length; i++) {
      const t = draftTiers[i];
      const name = String(t.name || "").trim().slice(0, 40);
      const bet = Math.round(Number(t.betAmount));
      const win = Math.round(Number(t.winAmount));
      if (!name) return showToast(`#${i + 1} টিয়ারের নাম লিখুন।`, "warning");
      if (!Number.isFinite(bet) || bet < 5 || bet > 50000) {
        return showToast(`#${i + 1} (${name}) Bet ৳৫ থেকে ৳৫০,০০০-এর মধ্যে হতে হবে।`, "warning");
      }
      if (!Number.isFinite(win) || win < 0 || win > bet * 2 || win > 100000) {
        return showToast(`#${i + 1} (${name}) Win Amount সর্বোচ্চ ৳${Math.min(100000, bet * 2)} হতে পারবে।`, "warning");
      }
      const rawId = String(t.id || name.toLowerCase()).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || `tier_${i + 1}`;
      normalized.push({
        id: rawId,
        name,
        betAmount: bet,
        winAmount: win,
        active: t.active !== false,
        order: i + 1
      });
    }

    btn.disabled = true;
    try {
      const tierMap = buildLudoTierMap(normalized);
      await setDoc(
        doc(db, "app_config", "public"),
        {
          ludoEnabled: state.appConfig?.ludoEnabled !== false,
          ludoCommissionPercent: pct,
          ludoTiers: normalized,
          ludoTierMap: tierMap
        },
        { merge: true }
      );
      showToast("লুডু টিয়ার ও কমিশন সেটিং সংরক্ষিত হয়েছে!", "success");
      renderAdminView(true);
    } catch (err) {
      showToast("সেভ করতে সমস্যা: " + (err.message || ""), "error");
    } finally {
      btn.disabled = false;
    }
  });

  const loadAdminLudoMatches = async () => {
    const box = document.getElementById("admLudoMatchesBox");
    if (!box) return;
    box.innerHTML = `<p class="row-sub">লোড হচ্ছে...</p>`;
    try {
      const snap = await getDocs(query(collection(db, "ludo_matches"), limit(30)));
      const matchesList = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => Number(b.updatedAtMs || b.createdAtMs || 0) - Number(a.updatedAtMs || a.createdAtMs || 0));

      if (!matchesList.length) {
        box.innerHTML = `<p class="empty-msg">এখনো কোনো লুডু ম্যাচ তৈরি হয়নি।</p>`;
        return;
      }

      box.innerHTML = matchesList.map((m) => {
        const canCancel = m.status === "active" || m.status === "staking";
        const winnerLabel = m.winnerUid
          ? (m.winnerUid === m.p1Uid ? m.p1Name : m.p2Name)
          : "-";
        return `
          <div class="history-row" style="margin-bottom:8px;align-items:flex-start;">
            <div style="min-width:0;flex:1;">
              <p class="row-title">${esc(m.tierName)} · ${esc(m.p1Name)} vs ${esc(m.p2Name)}</p>
              <p class="row-sub">
                Bet: ৳${Number(m.betAmount || 0)} · Win: ৳${Number(m.winAmount || 0)} · স্ট্যাটাস: <strong>${esc(m.status)}</strong>
                ${m.winnerUid ? ` · বিজয়ী: ${esc(winnerLabel)}` : ""}
              </p>
            </div>
            ${canCancel
              ? `<button type="button" class="btn btn-danger btn-xs" data-adm-ludo-refund="${esc(m.id)}">Cancel & Refund</button>`
              : `<span class="status-label ${m.status === "finished" ? "status-approved" : "status-rejected"}">${esc(m.status)}</span>`
            }
          </div>
        `;
      }).join("");
    } catch (err) {
      box.innerHTML = `<p class="row-sub" style="color:#fca5a5;">ম্যাচ লোড করতে সমস্যা হয়েছে: ${esc(err?.message || "")}</p>`;
    }
  };

  loadAdminLudoMatches();
  document.getElementById("admLudoRefreshMatchesBtn")?.addEventListener("click", loadAdminLudoMatches);

  document.getElementById("admLudoMatchesBox")?.addEventListener("click", async (e) => {
    const cancelBtn = e.target.closest("[data-adm-ludo-refund]");
    if (!cancelBtn) return;
    const matchId = cancelBtn.dataset.admLudoRefund;
    if (!matchId) return;
    cancelBtn.disabled = true;
    try {
      await runTransaction(db, async (tx) => {
        const mRef = doc(db, "ludo_matches", matchId);
        const mSnap = await tx.get(mRef);
        if (!mSnap.exists()) throw new Error("ম্যাচ পাওয়া যায়নি।");
        const m = mSnap.data();
        if (m.status !== "active" && m.status !== "staking") {
          throw new Error("ম্যাচটি ইতিমধ্যে শেষ বা বাতিল হয়েছে।");
        }
        const bet = Number(m.betAmount || 0);
        const nowMs = Date.now();
        const payList = [];
        if (m.p1Paid && m.p1Uid) payList.push(m.p1Uid);
        if (m.p2Paid && m.p2Uid) payList.push(m.p2Uid);

        const userDocs = await Promise.all(payList.map((uid) => tx.get(doc(db, "users", uid))));

        userDocs.forEach((uSnap, idx) => {
          if (!uSnap.exists()) return;
          const uid = payList[idx];
          const uData = uSnap.data();
          tx.update(doc(db, "users", uid), {
            depositBalance: Number(uData.depositBalance || 0) + bet,
            updatedAt: serverTimestamp()
          });
          const txId = `tx_ludoadmref_${matchId}_${uid.slice(0, 6)}_${nowMs}`;
          tx.set(doc(db, "transactions", txId), {
            id: txId,
            uid,
            type: "refund",
            amount: bet,
            title: `লুডু ম্যাচ রিফান্ড (${m.tierName || "Ludo"})`,
            description: "অ্যাডমিন ম্যাচ বাতিল করায় বেটের টাকা ফেরত দেওয়া হয়েছে",
            balanceType: "deposit",
            createdAtMs: nowMs,
            createdAt: serverTimestamp()
          });
        });

        tx.update(mRef, {
          status: "cancelled",
          finishReason: "admin_cancel",
          finishedAtMs: nowMs,
          updatedAtMs: nowMs
        });
      });
      showToast("ম্যাচ বাতিল করে প্লেয়ারদের বেট রিফান্ড করা হয়েছে!", "success");
      loadAdminLudoMatches();
    } catch (err) {
      cancelBtn.disabled = false;
      showToast("রিফান্ড ব্যর্থ: " + (err?.message || ""), "error");
    }
  });
}

function renderAdminCommunityChatSettings(container) {
  cleanupAdminChatPollListener();

  const savedLogo = sanitizeSafeUrl(state.appConfig?.communityChatLogo || "", true);
  const STAGE_SIZE = 240;
  const CIRCLE_DIAM = 220;
  const MINI_DIAM = 56;
  const OUT_SIZE = 256;

  container.innerHTML = `
    <div class="card-surface" style="margin-bottom:14px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
        <h3 class="card-title" style="margin:0;">📊 কমিউনিটি চ্যাট পোল (Admin Only)</h3>
        <span id="admChatPollsCountBadge" class="row-sub"></span>
      </div>
      <p class="row-sub" style="margin-bottom:12px;">
        শুধুমাত্র অ্যাডমিন এখান থেকে কমিউনিটি চ্যাটে পোল প্রকাশ, ভোট বন্ধ/চালু এবং ডিলিট করতে পারবেন। ইউজাররা চ্যাটের উপরে লাইভ ভোট দিতে পারবেন।
      </p>

      <form id="admChatPollForm" class="stack-form" style="margin-bottom:16px;">
        <div class="form-group">
          <label for="admChatPollQuestion">পোলের প্রশ্ন / বিষয় *</label>
          <input id="admChatPollQuestion" type="text" required minlength="3" maxlength="240" autocomplete="off" placeholder="যেমন: আগামীকাল কোন মোডের টুর্নামেন্ট চান?" />
        </div>
        <div class="form-group">
          <label>ভোটের অপশন (সর্বনিম্ন ২টি, সর্বোচ্চ ৬টি)</label>
          <div id="admChatPollOptionsList" class="adm-poll-options-list"></div>
          <button type="button" id="admChatPollAddOptBtn" class="btn btn-outline btn-xs" style="margin-top:8px;">+ অপশন যোগ করুন</button>
        </div>
        <button type="submit" id="admChatPollSubmitBtn" class="btn btn-primary btn-full">পোল পাবলিশ করুন</button>
      </form>

      <div id="admChatPollsList" class="adm-poll-admin-list">
        <div class="empty-state">পোল তালিকা লোড হচ্ছে...</div>
      </div>
    </div>

    <div class="card-surface">
      <h3 class="card-title">কমিউনিটি চ্যাট লোগো (হোম স্ক্রিন আইকন)</h3>
      <p class="row-sub" style="margin-bottom:12px;">
        যেকোনো চার কোনা বা আয়তাকার ছবি সিলেক্ট করুন — ফেসবুক প্রোফাইল ছবির মতো হাত দিয়ে টেনে ও জুম করে গোলাকার ফ্রেমে বসাতে পারবেন।
      </p>

      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px;">
        <label class="btn btn-sky btn-sm" for="admChatLogoFile" style="cursor:pointer;">গ্যালারি / ফাইল থেকে ছবি নিন</label>
        <input id="admChatLogoFile" type="file" accept="image/*" class="hidden" />
        <button type="button" id="admChatResetLogoBtn" class="btn btn-outline btn-sm">ডিফল্ট লোগো</button>
      </div>

      <div class="form-group" style="margin-bottom:6px;">
        <label for="admChatLogoUrlInput">অথবা ছবির URL দিন (ঐচ্ছিক)</label>
        <div style="display:flex;gap:8px;">
          <input id="admChatLogoUrlInput" type="text" placeholder="https://..." value="${savedLogo && !savedLogo.startsWith("data:") ? esc(savedLogo) : ""}" />
          <button type="button" id="admChatLogoUrlLoadBtn" class="btn btn-secondary btn-sm">লোড</button>
        </div>
      </div>

      <div class="chat-crop-shell">
        <div id="admChatCropStage" class="chat-crop-stage">
          <img id="admChatCropImg" class="chat-crop-img hidden" alt="Logo Crop" referrerpolicy="no-referrer" />
          <div id="admChatCropEmpty" class="chat-crop-empty ${savedLogo ? "hidden" : ""}">
            ${buildDefaultCommunityChatSvg()}
            <span>উপর থেকে ছবি সিলেক্ট করলে এখানে গোল ফ্রেমে এডজাস্ট করতে পারবেন</span>
          </div>
          <div class="chat-crop-mask" aria-hidden="true">
            <div class="chat-crop-ring"></div>
          </div>
        </div>

        <div class="chat-crop-controls">
          <div class="chat-crop-zoom-row">
            <button type="button" id="admChatZoomOutBtn" class="btn btn-outline btn-xs" aria-label="Zoom out">−</button>
            <input id="admChatLogoZoom" type="range" min="1" max="3" step="0.02" value="1" ${savedLogo ? "" : "disabled"} />
            <button type="button" id="admChatZoomInBtn" class="btn btn-outline btn-xs" aria-label="Zoom in">+</button>
            <button type="button" id="admChatCenterBtn" class="btn btn-outline btn-xs">মাঝে আনুন</button>
          </div>
        </div>

        <div class="chat-crop-preview-row">
          <div>
            <strong style="font-size:13px;display:block;">হোম স্ক্রিনে যেমন দেখাবে</strong>
            <span class="row-sub">ডান পাশে নিচে (প্রোফাইলের উপরে)</span>
          </div>
          <div id="admChatLogoLiveMini" class="chat-crop-mini-circle">
            ${savedLogo ? "" : buildDefaultCommunityChatSvg()}
          </div>
        </div>

        <button type="button" id="admSaveChatLogoBtn" class="btn btn-primary btn-full" style="max-width:340px;" ${savedLogo ? "" : "disabled"}>
          গোল লোগো সেভ করুন
        </button>
      </div>
    </div>
  `;

  // --- Admin Community Poll Creator & Live Manager ---
  const pollFormEl = document.getElementById("admChatPollForm");
  const pollQEl = document.getElementById("admChatPollQuestion");
  const pollOptsListEl = document.getElementById("admChatPollOptionsList");
  const addOptBtnEl = document.getElementById("admChatPollAddOptBtn");
  const pollSubmitBtnEl = document.getElementById("admChatPollSubmitBtn");
  const pollsListEl = document.getElementById("admChatPollsList");
  const pollsCountBadgeEl = document.getElementById("admChatPollsCountBadge");

  let draftOptions = ["", ""];
  let admPollsCache = [];
  let pendingDeletePollId = "";

  const syncDraftOptionsFromDom = () => {
    if (!pollOptsListEl) return;
    const inputs = [...pollOptsListEl.querySelectorAll(".adm-poll-opt-input")];
    if (inputs.length) {
      draftOptions = inputs.map((inp) => String(inp.value || ""));
    }
  };

  const renderDraftOptionsDom = () => {
    if (!pollOptsListEl) return;
    pollOptsListEl.innerHTML = draftOptions
      .map(
        (val, idx) => `
      <div class="adm-poll-opt-row">
        <span class="adm-poll-opt-num">${idx + 1}.</span>
        <input type="text" class="adm-poll-opt-input" maxlength="80" placeholder="অপশন ${idx + 1}" value="${esc(val)}" data-adm-poll-opt-idx="${idx}" />
        ${
          draftOptions.length > 2
            ? `<button type="button" class="btn btn-danger-outline btn-xs adm-poll-opt-del" data-adm-poll-rm-opt="${idx}" aria-label="Remove option">×</button>`
            : ""
        }
      </div>
    `
      )
      .join("");
    if (addOptBtnEl) {
      addOptBtnEl.disabled = draftOptions.length >= 6;
    }
  };

  renderDraftOptionsDom();

  addOptBtnEl?.addEventListener("click", () => {
    syncDraftOptionsFromDom();
    if (draftOptions.length >= 6) return;
    draftOptions.push("");
    renderDraftOptionsDom();
    const lastInp = pollOptsListEl?.querySelectorAll(".adm-poll-opt-input");
    lastInp?.[lastInp.length - 1]?.focus();
  });

  pollOptsListEl?.addEventListener("click", (ev) => {
    const rmBtn = ev.target.closest("[data-adm-poll-rm-opt]");
    if (!rmBtn) return;
    syncDraftOptionsFromDom();
    if (draftOptions.length <= 2) return;
    const idx = Number(rmBtn.dataset.admPollRmOpt);
    if (idx >= 0 && idx < draftOptions.length) {
      draftOptions.splice(idx, 1);
      renderDraftOptionsDom();
    }
  });

  pollFormEl?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    syncDraftOptionsFromDom();
    const question = String(pollQEl?.value || "").trim().slice(0, 240);
    if (question.length < 3) {
      return showToast("পোলের প্রশ্ন কমপক্ষে ৩ অক্ষরের দিন।", "warning");
    }
    const cleanOpts = draftOptions
      .map((s) => String(s || "").trim().slice(0, 80))
      .filter(Boolean);
    if (cleanOpts.length < 2) {
      return showToast("কমপক্ষে ২টি সঠিক ভোটের অপশন দিন।", "warning");
    }
    if (cleanOpts.length > 6) {
      return showToast("সর্বোচ্চ ৬টি অপশন দেওয়া যাবে।", "warning");
    }

    const nowMs = Date.now();
    const pollId = `poll_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
    if (pollSubmitBtnEl) pollSubmitBtnEl.disabled = true;
    try {
      await setDoc(doc(db, "community_polls", pollId), {
        id: pollId,
        question,
        options: cleanOpts,
        counts: { "0": 0, "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 },
        totalVotes: 0,
        active: true,
        createdByUid: state.user.uid,
        createdByName: String(state.profile?.name || "Admin").slice(0, 80),
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      if (pollQEl) pollQEl.value = "";
      draftOptions = ["", ""];
      renderDraftOptionsDom();
      showToast("নতুন পোল কমিউনিটি চ্যাটে পাবলিশ হয়েছে!", "success");
    } catch (err) {
      showToast("পোল পাবলিশ ব্যর্থ: " + (err.message || ""), "error");
    } finally {
      if (pollSubmitBtnEl) pollSubmitBtnEl.disabled = false;
    }
  });

  const renderAdminPollsList = () => {
    if (!pollsListEl) return;
    if (pollsCountBadgeEl) {
      const activeCnt = admPollsCache.filter((p) => p.active === true).length;
      pollsCountBadgeEl.textContent = `মোট ${admPollsCache.length}টি · চালু ${activeCnt}টি`;
    }
    if (!admPollsCache.length) {
      pollsListEl.innerHTML = `<div class="empty-state">এখনো কোনো কমিউনিটি পোল তৈরি করা হয়নি।</div>`;
      return;
    }
    pollsListEl.innerHTML = admPollsCache
      .map((poll) => {
        const opts = Array.isArray(poll.options) ? poll.options : [];
        const counts = poll.counts || {};
        const sumCounts = opts.reduce((acc, _, idx) => acc + Math.max(0, Math.trunc(Number(counts[String(idx)] || 0))), 0);
        const totalVotes = Math.max(Math.trunc(Number(poll.totalVotes || 0)), sumCounts);
        const isOpen = poll.active === true;
        const isConfirmDel = pendingDeletePollId === poll.id;
        const createdTime = poll.createdAtMs
          ? new Date(Number(poll.createdAtMs)).toLocaleString("bn-BD", {
              day: "2-digit",
              month: "short",
              hour: "2-digit",
              minute: "2-digit"
            })
          : "";

        const breakdownHtml = opts
          .map((optText, idx) => {
            const cnt = Math.max(0, Math.trunc(Number(counts[String(idx)] || 0)));
            const pct = totalVotes > 0 ? Math.round((cnt / totalVotes) * 100) : 0;
            return `
              <div class="adm-poll-result-row">
                <span class="adm-poll-result-bar" style="width:${pct}%;"></span>
                <span class="adm-poll-result-text">${esc(optText)}</span>
                <span class="adm-poll-result-stat tabular">${cnt} (${pct}%)</span>
              </div>
            `;
          })
          .join("");

        return `
          <div class="adm-poll-card ${isOpen ? "" : "is-paused"}">
            <div class="adm-poll-card-head">
              <div>
                <strong class="adm-poll-card-q">${esc(poll.question)}</strong>
                <span class="row-sub">${esc(poll.createdByName || "Admin")}${createdTime ? ` · ${esc(createdTime)}` : ""} · মোট ${totalVotes} ভোট</span>
              </div>
              <span class="status-label ${isOpen ? "status-approved" : "status-rejected"}">${isOpen ? "LIVE" : "CLOSED"}</span>
            </div>
            <div class="adm-poll-results">${breakdownHtml}</div>
            <div class="admin-btn-row" style="margin-top:10px;">
              <button type="button" class="btn ${isOpen ? "btn-outline" : "btn-emerald"} btn-xs" data-adm-poll-toggle="${esc(poll.id)}">
                ${isOpen ? "ভোট বন্ধ করুন" : "পুনরায় চালু করুন"}
              </button>
              <button type="button" class="btn ${isConfirmDel ? "btn-danger" : "btn-danger-outline"} btn-xs" data-adm-poll-delete="${esc(poll.id)}">
                ${isConfirmDel ? "নিশ্চিত ডিলিট?" : "ডিলিট"}
              </button>
            </div>
          </div>
        `;
      })
      .join("");
  };

  state.admPollUnsub = onSnapshot(
    query(collection(db, "community_polls"), orderBy("createdAtMs", "desc"), limit(20)),
    (snap) => {
      admPollsCache = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0));
      renderAdminPollsList();
    },
    (err) => {
      if (pollsListEl) {
        pollsListEl.innerHTML = `<div class="empty-state">পোল লোড করতে সমস্যা হয়েছে।</div>`;
      }
      console.warn("Admin polls snapshot error:", err);
    }
  );

  pollsListEl?.addEventListener("click", async (ev) => {
    const toggleBtn = ev.target.closest("[data-adm-poll-toggle]");
    if (toggleBtn) {
      const pollId = toggleBtn.dataset.admPollToggle;
      const poll = admPollsCache.find((p) => p.id === pollId);
      if (!poll) return;
      const nextActive = poll.active !== true;
      toggleBtn.disabled = true;
      try {
        await updateDoc(doc(db, "community_polls", pollId), {
          active: nextActive,
          updatedAtMs: Date.now(),
          updatedAt: serverTimestamp()
        });
        showToast(nextActive ? "পোলে ভোট গ্রহণ পুনরায় চালু হয়েছে!" : "পোলের ভোট গ্রহণ বন্ধ করা হয়েছে।", "info");
      } catch (err) {
        toggleBtn.disabled = false;
        showToast("স্ট্যাটাস আপডেট ব্যর্থ: " + (err.message || ""), "error");
      }
      return;
    }

    const delBtn = ev.target.closest("[data-adm-poll-delete]");
    if (delBtn) {
      const pollId = delBtn.dataset.admPollDelete;
      if (!pollId) return;
      if (pendingDeletePollId !== pollId) {
        pendingDeletePollId = pollId;
        renderAdminPollsList();
        showToast("নিশ্চিত করতে আবার 'নিশ্চিত ডিলিট?' বাটনে চাপ দিন।", "warning");
        return;
      }
      delBtn.disabled = true;
      try {
        await deleteDoc(doc(db, "community_polls", pollId));
        pendingDeletePollId = "";
        showToast("পোলটি ডিলিট করা হয়েছে!", "info");
      } catch (err) {
        delBtn.disabled = false;
        showToast("পোল ডিলিট ব্যর্থ: " + (err.message || ""), "error");
      }
    }
  });

  const stageEl = document.getElementById("admChatCropStage");
  const cropImgEl = document.getElementById("admChatCropImg");
  const emptyEl = document.getElementById("admChatCropEmpty");
  const miniEl = document.getElementById("admChatLogoLiveMini");
  const zoomRangeEl = document.getElementById("admChatLogoZoom");
  const saveBtnEl = document.getElementById("admSaveChatLogoBtn");
  const fileInputEl = document.getElementById("admChatLogoFile");
  const urlInputEl = document.getElementById("admChatLogoUrlInput");

  let activeSrc = "";
  let natW = 0;
  let natH = 0;
  let zoom = 1;
  let offsetX = 0;
  let offsetY = 0;
  let loadedImgObj = null;
  let canCanvasExport = false;

  const getBaseScale = () => {
    if (!natW || !natH) return 1;
    return Math.max(CIRCLE_DIAM / natW, CIRCLE_DIAM / natH);
  };

  const clampOffsets = () => {
    const scale = getBaseScale() * zoom;
    const dispW = natW * scale;
    const dispH = natH * scale;
    const maxPanX = Math.max(0, (dispW - CIRCLE_DIAM) / 2);
    const maxPanY = Math.max(0, (dispH - CIRCLE_DIAM) / 2);
    offsetX = Math.max(-maxPanX, Math.min(maxPanX, offsetX));
    offsetY = Math.max(-maxPanY, Math.min(maxPanY, offsetY));
    return { dispW, dispH };
  };

  const renderCropFrame = () => {
    if (!loadedImgObj || !natW || !natH) return;
    const { dispW, dispH } = clampOffsets();
    cropImgEl.classList.remove("hidden");
    emptyEl?.classList.add("hidden");
    cropImgEl.style.width = `${dispW}px`;
    cropImgEl.style.height = `${dispH}px`;
    cropImgEl.style.left = `calc(50% + ${offsetX}px)`;
    cropImgEl.style.top = `calc(50% + ${offsetY}px)`;

    const miniRatio = MINI_DIAM / CIRCLE_DIAM;
    miniEl.innerHTML = "";
    const miniImg = document.createElement("img");
    miniImg.src = activeSrc;
    miniImg.alt = "Preview";
    miniImg.referrerPolicy = "no-referrer";
    miniImg.style.width = `${dispW * miniRatio}px`;
    miniImg.style.height = `${dispH * miniRatio}px`;
    miniImg.style.left = `calc(50% + ${offsetX * miniRatio}px)`;
    miniImg.style.top = `calc(50% + ${offsetY * miniRatio}px)`;
    miniEl.appendChild(miniImg);
  };

  const loadSourceIntoCropper = (src, isLocalFile = false) => {
    const safe = sanitizeSafeUrl(src, true);
    if (!safe) {
      showToast("সঠিক ছবি পাওয়া যায়নি।", "warning");
      return;
    }
    const probe = new Image();
    if (!safe.startsWith("data:")) {
      probe.crossOrigin = "anonymous";
    }
    probe.onload = () => {
      activeSrc = safe;
      loadedImgObj = probe;
      natW = probe.naturalWidth || probe.width || CIRCLE_DIAM;
      natH = probe.naturalHeight || probe.height || CIRCLE_DIAM;
      zoom = 1;
      offsetX = 0;
      offsetY = 0;
      canCanvasExport = true;
      cropImgEl.src = safe;
      if (zoomRangeEl) {
        zoomRangeEl.value = "1";
        zoomRangeEl.disabled = false;
      }
      if (saveBtnEl) saveBtnEl.disabled = false;
      renderCropFrame();
      if (isLocalFile) {
        showToast("ছবি লোড হয়েছে! আঙুল দিয়ে টেনে ও জুম করে গোল ফ্রেমে বসান।", "success");
      }
    };
    probe.onerror = () => {
      if (!safe.startsWith("data:")) {
        // Fallback without CORS attribute so preview works; saves direct URL if CORS blocks canvas
        const fallbackProbe = new Image();
        fallbackProbe.onload = () => {
          activeSrc = safe;
          loadedImgObj = fallbackProbe;
          natW = fallbackProbe.naturalWidth || fallbackProbe.width || CIRCLE_DIAM;
          natH = fallbackProbe.naturalHeight || fallbackProbe.height || CIRCLE_DIAM;
          zoom = 1;
          offsetX = 0;
          offsetY = 0;
          canCanvasExport = false;
          cropImgEl.src = safe;
          if (zoomRangeEl) {
            zoomRangeEl.value = "1";
            zoomRangeEl.disabled = false;
          }
          if (saveBtnEl) saveBtnEl.disabled = false;
          renderCropFrame();
          showToast("URL লোড হয়েছে। ক্রপ সেভ করতে চাইলে গ্যালারি থেকে ছবি নিন।", "info");
        };
        fallbackProbe.onerror = () => showToast("এই URL থেকে ছবি লোড করা যায়নি।", "error");
        fallbackProbe.src = safe;
      } else {
        showToast("ছবিটি লোড করা যায়নি।", "error");
      }
    };
    probe.src = safe;
  };

  if (savedLogo) {
    loadSourceIntoCropper(savedLogo, false);
  }

  fileInputEl?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      e.target.value = "";
      return showToast("দয়া করে একটি সঠিক ছবি (PNG/JPG) সিলেক্ট করুন।", "warning");
    }
    const reader = new FileReader();
    reader.onload = () => {
      loadSourceIntoCropper(String(reader.result || ""), true);
    };
    reader.onerror = () => showToast("ছবি পড়া যায়নি।", "error");
    reader.readAsDataURL(file);
    e.target.value = "";
  });

  document.getElementById("admChatLogoUrlLoadBtn")?.addEventListener("click", () => {
    const rawUrl = urlInputEl?.value.trim() || "";
    if (!rawUrl) return showToast("একটি ছবির URL লিখুন।", "warning");
    loadSourceIntoCropper(rawUrl, true);
  });

  // Touch & Mouse Drag-to-Pan inside the circular viewport
  let dragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let startOffX = 0;
  let startOffY = 0;

  stageEl?.addEventListener("pointerdown", (e) => {
    if (!loadedImgObj) return;
    dragging = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    startOffX = offsetX;
    startOffY = offsetY;
    try {
      stageEl.setPointerCapture(e.pointerId);
    } catch {}
  });

  stageEl?.addEventListener("pointermove", (e) => {
    if (!dragging || !loadedImgObj) return;
    offsetX = startOffX + (e.clientX - dragStartX);
    offsetY = startOffY + (e.clientY - dragStartY);
    renderCropFrame();
  });

  const endDrag = () => {
    dragging = false;
  };
  stageEl?.addEventListener("pointerup", endDrag);
  stageEl?.addEventListener("pointercancel", endDrag);

  zoomRangeEl?.addEventListener("input", () => {
    zoom = Math.min(3, Math.max(1, Number(zoomRangeEl.value || 1)));
    renderCropFrame();
  });

  document.getElementById("admChatZoomOutBtn")?.addEventListener("click", () => {
    if (!loadedImgObj) return;
    zoom = Math.max(1, Number((zoom - 0.15).toFixed(2)));
    if (zoomRangeEl) zoomRangeEl.value = String(zoom);
    renderCropFrame();
  });

  document.getElementById("admChatZoomInBtn")?.addEventListener("click", () => {
    if (!loadedImgObj) return;
    zoom = Math.min(3, Number((zoom + 0.15).toFixed(2)));
    if (zoomRangeEl) zoomRangeEl.value = String(zoom);
    renderCropFrame();
  });

  document.getElementById("admChatCenterBtn")?.addEventListener("click", () => {
    if (!loadedImgObj) return;
    zoom = 1;
    offsetX = 0;
    offsetY = 0;
    if (zoomRangeEl) zoomRangeEl.value = "1";
    renderCropFrame();
  });

  saveBtnEl?.addEventListener("click", async () => {
    if (!loadedImgObj || !activeSrc) return;
    saveBtnEl.disabled = true;
    try {
      let finalLogoUrl = activeSrc;
      if (canCanvasExport) {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = OUT_SIZE;
          canvas.height = OUT_SIZE;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#0b111e";
          ctx.fillRect(0, 0, OUT_SIZE, OUT_SIZE);
          ctx.save();
          ctx.beginPath();
          ctx.arc(OUT_SIZE / 2, OUT_SIZE / 2, OUT_SIZE / 2, 0, Math.PI * 2);
          ctx.clip();
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";

          const { dispW, dispH } = clampOffsets();
          const ratio = OUT_SIZE / CIRCLE_DIAM;
          const drawW = dispW * ratio;
          const drawH = dispH * ratio;
          const drawX = OUT_SIZE / 2 + offsetX * ratio - drawW / 2;
          const drawY = OUT_SIZE / 2 + offsetY * ratio - drawH / 2;
          ctx.drawImage(loadedImgObj, drawX, drawY, drawW, drawH);
          ctx.restore();

          let exported = canvas.toDataURL("image/png");
          if (exported.length > 120000) {
            exported = canvas.toDataURL("image/jpeg", 0.86);
          }
          if (exported.length > 140000) {
            exported = canvas.toDataURL("image/jpeg", 0.65);
          }
          finalLogoUrl = exported;
        } catch {
          // If remote canvas is tainted despite check, keep activeSrc if not data URL
          if (activeSrc.startsWith("data:")) throw new Error("ছবি প্রসেস করতে সমস্যা হয়েছে।");
        }
      }

      if (finalLogoUrl.length > 145000) {
        throw new Error("ছবির ফাইল সাইজ বেশি বড় হয়ে গেছে।");
      }

      await setDoc(doc(db, "app_config", "public"), { communityChatLogo: finalLogoUrl }, { merge: true });
      state.appConfig.communityChatLogo = finalLogoUrl;
      renderHomeChatFab();
      showToast("কমিউনিটি চ্যাট গোল লোগো সেভ হয়েছে!", "success");
    } catch (err) {
      showToast("সেভ ব্যর্থ: " + (err.message || ""), "error");
    } finally {
      saveBtnEl.disabled = false;
    }
  });

  document.getElementById("admChatResetLogoBtn")?.addEventListener("click", async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    try {
      await setDoc(doc(db, "app_config", "public"), { communityChatLogo: "" }, { merge: true });
      state.appConfig.communityChatLogo = "";
      renderHomeChatFab();
      showToast("ডিফল্ট কমিউনিটি চ্যাট লোগো চালু হয়েছে!", "info");
      renderAdminCommunityChatSettings(container);
    } catch (err) {
      btn.disabled = false;
      showToast("রিসেট ব্যর্থ: " + (err.message || ""), "error");
    }
  });
}

function renderAdminDisputes(container) {
  if (!state.adminDisputes.length) {
    container.innerHTML = `<div class="empty-state">কোনো চিটিং/নিয়ম ভঙ্গ ডিসপিউট নেই।</div>`;
    return;
  }
  container.innerHTML = state.adminDisputes
    .map(
      (d) => `
      <div class="admin-item-card">
        <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <div>
            <strong>অভিযুক্ত: ${esc(d.suspectedIgn)} (${esc(d.violationType)})</strong>
            <p class="row-sub">ম্যাচ: ${esc(d.matchTitle)} · রিপোর্টার: ${esc(d.userName)} (#${d.userNumericId})</p>
            <p class="row-sub" style="margin-top:4px;color:var(--text-primary);">${esc(d.details)}</p>
            ${normalizeBannerUrl(d.proofUrl) ? `<p class="row-sub"><a href="${esc(normalizeBannerUrl(d.proofUrl))}" target="_blank" rel="noopener noreferrer" style="color:#38bdf8;">প্রমাণ দেখুন</a></p>` : ""}
          </div>
          <span class="status-label status-${d.status === "resolved" ? "approved" : d.status === "dismissed" ? "rejected" : "pending"}">${esc(d.status)}</span>
        </div>
        ${
          d.status === "open"
            ? `<div class="admin-btn-row">
                <button type="button" class="btn btn-emerald btn-xs" data-adm-disp-resolve="${esc(d.id)}">Resolve (ব্যবস্থা নেওয়া হয়েছে)</button>
                <button type="button" class="btn btn-danger btn-xs" data-adm-disp-dismiss="${esc(d.id)}">Dismiss</button>
              </div>`
            : ""
        }
      </div>`
    )
    .join("");
}

function renderAdminCategoryFormPage(container, catId = "new") {
  const isNew = !catId || catId === "new";
  const cat = isNew ? null : state.categories.find((c) => c.id === catId);
  if (!isNew && !cat) {
    container.innerHTML = `<div class="empty-state">ক্যাটাগরিটি পাওয়া যায়নি।</div>`;
    return;
  }
  const isEdit = Boolean(cat && cat.id);
  const nextOrder = state.categories.reduce((mx, c) => Math.max(mx, Number(c.order || 0)), 0) + 1;

  container.innerHTML = `
    <div class="card-surface">
      <h3 class="card-title">${isEdit ? `ক্যাটাগরি এডিট: ${esc(cat.name || "")}` : "নতুন ক্যাটাগরি যোগ করুন"}</h3>
      <form id="admCatForm" class="stack-form">
        <input type="hidden" id="admCatEditId" value="${esc(isEdit ? cat.id : "")}" />
        <div class="form-group">
          <label for="admCatName">ক্যাটাগরির নাম</label>
          <input id="admCatName" type="text" required maxlength="60" placeholder="যেমন: CLASH SQUAD 4v4" value="${esc(isEdit ? cat.name || "" : "")}" />
        </div>
        <div class="form-group">
          <label for="admCatSub">সাবটাইটেল</label>
          <input id="admCatSub" type="text" maxlength="120" placeholder="ফ্রি ফায়ার | কাস্টম রুম" value="${esc(isEdit ? cat.subtitle || "" : "")}" />
        </div>
        <div class="form-group">
          <label for="admCatImg">ক্যাটাগরি ছবি (URL বা ফাইল)</label>
          <input id="admCatImg" type="text" placeholder="https://... বা ./cat-br.jpg" value="${esc(isEdit ? cat.imageUrl || "./cat-br.jpg" : "./cat-br.jpg")}" />
          <input type="hidden" id="admCatImgData" value="" />
          <div class="adm-img-upload-row">
            <img id="admCatImgPreview" class="adm-img-preview-thumb" src="${esc(isEdit ? cat.imageUrl || "./cat-br.jpg" : "./cat-br.jpg")}" alt="Preview" referrerpolicy="no-referrer" />
            <label class="btn btn-sky btn-xs" for="admCatImgFile" style="cursor:pointer;">ফাইল থেকে ছবি</label>
            <input id="admCatImgFile" type="file" accept="image/*" class="hidden" />
            <button type="button" id="admCatImgClear" class="btn btn-outline btn-xs hidden">রিসেট</button>
          </div>
          <span class="adm-img-size-hint">রেকমেন্ডেড সাইজ: 800×500 px বা 1280×800 px (16:10)</span>
          <div class="adm-cat-preset-row">
            <button type="button" class="adm-cat-preset-btn" data-cat-img-preset="./cat-br.jpg"><img src="./cat-br.jpg" alt="BR" />BR</button>
            <button type="button" class="adm-cat-preset-btn" data-cat-img-preset="./cat-cs.jpg"><img src="./cat-cs.jpg" alt="CS" />CS</button>
            <button type="button" class="adm-cat-preset-btn" data-cat-img-preset="./cat-lonewolf.jpg"><img src="./cat-lonewolf.jpg" alt="LW" />Lone Wolf</button>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label for="admCatOrder">ক্রম (Order)</label>
            <input id="admCatOrder" type="number" min="1" max="999" required value="${isEdit ? Number(cat.order || 1) : nextOrder}" />
          </div>
          <div class="form-group">
            <label for="admCatActive">স্ট্যাটাস</label>
            <select id="admCatActive">
              <option value="true" ${!isEdit || cat.active !== false ? "selected" : ""}>Active (হোমে দেখাবে)</option>
              <option value="false" ${isEdit && cat.active === false ? "selected" : ""}>Hidden (লুকানো)</option>
            </select>
          </div>
        </div>
        <div class="admin-btn-row" style="margin-top:4px;justify-content:space-between;">
          <button type="submit" class="btn btn-primary" style="flex:1;">${isEdit ? "পরিবর্তন সেভ করুন" : "+ ক্যাটাগরি যোগ করুন"}</button>
          ${isEdit ? `<button type="button" id="admCatModalDelBtn" class="btn btn-danger" data-confirm="0">ডিলিট করুন</button>` : ""}
          <button type="button" id="admCatCancelBtn" class="btn btn-outline">বাতিল</button>
        </div>
      </form>
    </div>
  `;

  wireAdminMediaField({
    urlInputId: "admCatImg",
    dataInputId: "admCatImgData",
    fileInputId: "admCatImgFile",
    previewImgId: "admCatImgPreview",
    clearBtnId: "admCatImgClear",
    fallbackUrl: "./cat-br.jpg",
    maxDim: 800,
    quality: 0.7,
    maxLength: 145000
  });
  populateAdminMediaField(
    "admCatImg",
    "admCatImgData",
    "admCatImgPreview",
    "admCatImgClear",
    isEdit ? cat.imageUrl || "./cat-br.jpg" : "./cat-br.jpg",
    "./cat-br.jpg"
  );

  container.querySelectorAll("[data-cat-img-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      populateAdminMediaField(
        "admCatImg",
        "admCatImgData",
        "admCatImgPreview",
        "admCatImgClear",
        btn.dataset.catImgPreset,
        "./cat-br.jpg"
      );
    });
  });

  document.getElementById("admCatCancelBtn")?.addEventListener("click", () => popAdminPage());

  document.getElementById("admCatForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const editId = document.getElementById("admCatEditId").value;
    const name = document.getElementById("admCatName").value.trim();
    if (!name) return;
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    const cid = editId || `${slug || "cat"}-${Date.now().toString().slice(-4)}`;
    if (submitBtn) submitBtn.disabled = true;
    try {
      await setDoc(
        doc(db, "categories", cid),
        {
          id: cid,
          name,
          subtitle: document.getElementById("admCatSub").value.trim(),
          imageUrl: resolveAdminMediaValue("admCatImg", "admCatImgData", "./cat-br.jpg"),
          order: Number(document.getElementById("admCatOrder").value || 1),
          active: document.getElementById("admCatActive").value === "true",
          updatedAt: serverTimestamp()
        },
        { merge: true }
      );
      showToast(editId ? "ক্যাটাগরি আপডেট হয়েছে!" : "নতুন ক্যাটাগরি যোগ হয়েছে!", "success");
      popAdminPage();
    } catch (err) {
      showToast("ক্যাটাগরি সেভ করতে সমস্যা হয়েছে: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  const delBtn = document.getElementById("admCatModalDelBtn");
  if (delBtn && isEdit) {
    delBtn.addEventListener("click", async () => {
      if (delBtn.dataset.confirm !== "1") {
        delBtn.dataset.confirm = "1";
        delBtn.textContent = "নিশ্চিত ডিলিট?";
        return;
      }
      delBtn.disabled = true;
      try {
        await deleteDoc(doc(db, "categories", cat.id));
        showToast("ক্যাটাগরি ডিলিট হয়েছে।", "info");
        popAdminPage();
      } catch (err) {
        showToast("ক্যাটাগরি ডিলিট ব্যর্থ: " + (err.message || ""), "error");
        delBtn.disabled = false;
      }
    });
  }
}

function renderAdminCategories(container) {
  container.innerHTML = `
    <p class="row-sub" style="margin-bottom:10px;">হোম ও ম্যাচ সেকশনের গেম ক্যাটাগরিগুলো যোগ, পরিবর্তন বা হাইড করুন।</p>
    <div class="category-grid adm-cat-grid">
      <button type="button" class="category-card adm-cat-add-card" data-adm-cat-open="new">
        <span class="adm-cat-add-plus" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path stroke-linecap="round" stroke-linejoin="round" d="M12 5v14m7-7H5"/></svg>
        </span>
        <h3 class="category-name">Add New</h3>
        <p class="category-count">নতুন ক্যাটাগরি যোগ করুন</p>
      </button>
      ${state.categories
        .map((c) => {
          const count = state.matches.filter((m) => {
            const st = getEffectiveMatchStatus(m);
            return m.categoryId === c.id && (st === "upcoming" || st === "live");
          }).length;
          const isHidden = c.active === false;
          return `
          <button type="button" class="category-card adm-cat-card-item ${isHidden ? "is-hidden-cat" : ""}" data-adm-cat-open="${esc(c.id)}">
            ${isHidden ? `<span class="adm-cat-hidden-tag">Hidden</span>` : ""}
            <div class="category-thumb-wrap">
              <img src="${esc(c.imageUrl || "./cat-br.jpg")}" alt="${esc(c.name)}" referrerpolicy="no-referrer" />
            </div>
            <h3 class="category-name">${esc(c.name)}</h3>
            <p class="category-count tabular">${count} টি ম্যাচ উপলব্ধ</p>
          </button>`;
        })
        .join("")}
    </div>
  `;
}

function renderAdminContent(container) {
  const cfg = state.appConfig || DEFAULT_APP_CONFIG;
  const popups = cfg.popups || [];
  const banners = cfg.banners || [];
  const noticeStatus = cfg.notice?.active !== false ? "Active" : "Hidden";

  container.innerHTML = `
    <div class="adm-menu-stack">
      <button type="button" class="adm-menu-card" data-adm-open-page="content_notice">
        <div class="adm-menu-card-left">
          <span class="adm-menu-card-icon" aria-hidden="true">📢</span>
          <div class="adm-menu-card-copy">
            <strong>স্ক্রলিং মারকিউ নোটিশ বার</strong>
            <span>স্ট্যাটাস: ${noticeStatus} · হোম স্ক্রিন টপ নোটিশ পরিবর্তন করুন</span>
          </div>
        </div>
        <span class="adm-menu-card-caret" aria-hidden="true">&#8250;</span>
      </button>

      <button type="button" class="adm-menu-card" data-adm-open-page="content_popup">
        <div class="adm-menu-card-left">
          <span class="adm-menu-card-icon" aria-hidden="true">🪟</span>
          <div class="adm-menu-card-copy">
            <strong>ইন-অ্যাপ পপআপ বার্তা</strong>
            <span>${popups.length}টি পপআপ স্লাইড · লিংক বা অ্যাপ ট্যাব সেট করুন</span>
          </div>
        </div>
        <span class="adm-menu-card-caret" aria-hidden="true">&#8250;</span>
      </button>

      <button type="button" class="adm-menu-card" data-adm-open-page="content_banner">
        <div class="adm-menu-card-left">
          <span class="adm-menu-card-icon" aria-hidden="true">🖼️</span>
          <div class="adm-menu-card-copy">
            <strong>হিরো স্লাইডার ব্যানার</strong>
            <span>${banners.length}টি ব্যানার · ছবি, শিরোনাম ও লিংক সেট করুন</span>
          </div>
        </div>
        <span class="adm-menu-card-caret" aria-hidden="true">&#8250;</span>
      </button>
    </div>
  `;
}

function renderAdminContentNoticePage(container) {
  const cfg = state.appConfig || DEFAULT_APP_CONFIG;
  container.innerHTML = `
    <div class="card-surface">
      <h3 class="card-title">স্ক্রলিং মারকিউ নোটিশ বার</h3>
      <form id="admNoticeForm" class="stack-form">
        <div class="form-grid-2">
          <div class="form-group">
            <label>নোটিশ ক্যাটাগরি</label>
            <select id="admNoticeCat">
              <option value="urgent" ${cfg.notice?.category === "urgent" ? "selected" : ""}>জরুরি নোটিশ</option>
              <option value="warning" ${cfg.notice?.category === "warning" ? "selected" : ""}>সতর্ক বার্তা</option>
              <option value="general" ${cfg.notice?.category === "general" ? "selected" : ""}>সাধারণ নোটিশ</option>
            </select>
          </div>
          <div class="form-group">
            <label>স্ট্যাটাস</label>
            <select id="admNoticeActive">
              <option value="true" ${cfg.notice?.active !== false ? "selected" : ""}>দেখানো হবে (Active)</option>
              <option value="false" ${cfg.notice?.active === false ? "selected" : ""}>বন্ধ (Hidden)</option>
            </select>
          </div>
        </div>
        <div class="form-group"><label>নোটিশ লেখা</label><textarea id="admNoticeText" rows="4">${esc(cfg.notice?.text || "")}</textarea></div>
        <button type="submit" class="btn btn-primary btn-full">নোটিশ আপডেট করুন</button>
      </form>
    </div>
  `;

  document.getElementById("admNoticeForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const noticeCat = document.getElementById("admNoticeCat").value;
    const noticeActive = document.getElementById("admNoticeActive").value === "true";
    const noticeText = document.getElementById("admNoticeText").value.trim();
    if (submitBtn) submitBtn.disabled = true;
    try {
      await setDoc(
        doc(db, "app_config", "public"),
        {
          notice: {
            category: noticeCat,
            active: noticeActive,
            text: noticeText
          }
        },
        { merge: true }
      );
      if (noticeActive && noticeText) {
        publishBroadcastNotification(
          "নতুন নোটিশ আপডেট",
          noticeText.slice(0, 180),
          noticeCat === "warning" || noticeCat === "urgent" ? "warning" : "info"
        );
      }
      showToast("নোটিশ বার আপডেট হয়েছে!", "success");
    } catch (err) {
      showToast("নোটিশ আপডেট ব্যর্থ হয়েছে: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function renderAdminContentPopupPage(container) {
  const popups = state.appConfig?.popups || [];
  container.innerHTML = `
    <div style="margin-bottom:14px;">
      <button type="button" class="btn btn-emerald btn-full" data-adm-add-popup-btn="1">+ নতুন পপআপ স্লাইড যোগ করুন</button>
    </div>
    <div class="card-surface">
      <h3 class="card-title">বর্তমান পপআপ স্লাইড (${popups.length}টি)</h3>
      ${
        popups.length
          ? popups
              .map(
                (p, idx) => `
          <div class="history-row" style="margin-bottom:8px;gap:10px;align-items:center;">
            <div style="min-width:0;flex:1;">
              <strong>${esc(p.title)}</strong>
              <p class="row-sub" style="word-break:break-all;">${esc(p.badge || "ঘোষণা")} · ${p.linkUrl ? `লিংক: ${esc(p.linkUrl)}` : `অ্যাপ ট্যাব: ${esc(formatInAppActionSummary(p.ctaTab, p.ctaCatId))}`}</p>
            </div>
            <div class="admin-btn-row" style="margin:0;">
              <button type="button" class="btn btn-sky btn-xs" data-adm-edit-popup="${idx}">এডিট / লিংক</button>
              <button type="button" class="btn btn-danger btn-xs" data-adm-del-popup="${idx}">বাদ দিন</button>
            </div>
          </div>`
              )
              .join("")
          : `<div class="empty-state">কোনো পপআপ স্লাইড নেই।</div>`
      }
    </div>
  `;
}

function renderAdminContentPopupFormPage(container, editIdx = -1) {
  const existing = [...(state.appConfig?.popups || [])];
  const isEditing = Number.isInteger(Number(editIdx)) && Number(editIdx) >= 0 && Number(editIdx) < existing.length;
  const p = isEditing ? existing[Number(editIdx)] : null;
  const initTab = p && IN_APP_ACTION_LABELS[p.ctaTab] ? p.ctaTab : "matches";

  container.innerHTML = `
    <div class="card-surface">
      <h3 class="card-title">${isEditing ? "পপআপ স্লাইড এডিট করুন" : "নতুন পপআপ স্লাইড যোগ করুন"}</h3>
      <form id="admAddPopupForm" class="stack-form">
        <input type="hidden" id="admPopEditIdx" value="${isEditing ? Number(editIdx) : ""}" />
        <div class="form-grid-2">
          <div class="form-group"><label>ব্যাজ (যেমন: ঘোষণা)</label><input id="admPopBadge" required value="${esc(p?.badge || "ঘোষণা")}" /></div>
          <div class="form-group"><label>শিরোনাম</label><input id="admPopTitle" required placeholder="পপআপ টাইটেল" value="${esc(p?.title || "")}" /></div>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label>পপআপ ছবি (URL বা ফাইল)</label>
            <input id="admPopImg" value="${esc(p?.imageUrl || "./popup-rules.jpg")}" placeholder="https://... বা ./popup-rules.jpg" />
            <input type="hidden" id="admPopImgData" value="" />
            <div class="adm-img-upload-row">
              <img id="admPopImgPreview" class="adm-img-preview-thumb" src="${esc(p?.imageUrl || "./popup-rules.jpg")}" alt="Preview" referrerpolicy="no-referrer" />
              <label class="btn btn-sky btn-xs" for="admPopImgFile" style="cursor:pointer;">ফাইল থেকে ছবি</label>
              <input id="admPopImgFile" type="file" accept="image/*" class="hidden" />
              <button type="button" id="admPopImgClear" class="btn btn-outline btn-xs hidden">রিসেট</button>
            </div>
            <span class="adm-img-size-hint">রেকমেন্ডেড সাইজ: 1280×720 px (16:9)</span>
          </div>
          <div class="form-group"><label>বাটন লেখা</label><input id="admPopCta" value="${esc(p?.ctaText || "ম্যাচ দেখুন")}" /></div>
        </div>
        <div class="form-grid-2">
          <div class="form-group"><label>পপআপ লিংক URL (ঐচ্ছিক)</label><input id="admPopLinkUrl" value="${esc(p?.linkUrl || "")}" placeholder="https://t.me/... বা যেকোনো লিংক" /></div>
          <div class="form-group">
            <label>অ্যাপের ভেতরের ট্যাব (লিংক না দিলে)</label>
            <select id="admPopCtaTab">
              ${buildInAppActionOptionsHtml(initTab)}
            </select>
          </div>
        </div>
        <div class="form-group ${initTab !== "category" ? "hidden" : ""}" id="admPopCatGroup">
          <label for="admPopCatId">নির্দিষ্ট ক্যাটাগরি বেছে নিন</label>
          <select id="admPopCatId">
            ${buildCategorySelectOptionsHtml(p?.ctaCatId || "")}
          </select>
        </div>
        <div class="form-group"><label>বিস্তারিত বার্তা</label><textarea id="admPopMsg" required rows="4" placeholder="নিয়ম বা ঘোষণার বিস্তারিত">${esc(p?.message || "")}</textarea></div>
        <div class="admin-btn-row">
          <button type="submit" id="admPopSubmitBtn" class="btn btn-primary" style="flex:1;">${isEditing ? "পপআপ বার্তা আপডেট করুন" : "নতুন পপআপ স্লাইড যোগ করুন"}</button>
          <button type="button" id="admPopCancelEdit" class="btn btn-outline">বাতিল</button>
        </div>
      </form>
    </div>
  `;

  wireAdminMediaField({
    urlInputId: "admPopImg",
    dataInputId: "admPopImgData",
    fileInputId: "admPopImgFile",
    previewImgId: "admPopImgPreview",
    clearBtnId: "admPopImgClear",
    fallbackUrl: "./popup-rules.jpg",
    maxDim: 800,
    quality: 0.65,
    maxLength: 130000
  });
  populateAdminMediaField("admPopImg", "admPopImgData", "admPopImgPreview", "admPopImgClear", p?.imageUrl || "./popup-rules.jpg", "./popup-rules.jpg");

  const syncPopCatVisibility = () => {
    const sel = document.getElementById("admPopCtaTab");
    const grp = document.getElementById("admPopCatGroup");
    if (sel && grp) grp.classList.toggle("hidden", sel.value !== "category");
  };
  document.getElementById("admPopCtaTab")?.addEventListener("change", syncPopCatVisibility);
  document.getElementById("admPopCancelEdit")?.addEventListener("click", () => popAdminPage());

  document.getElementById("admAddPopupForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const editIdxStr = document.getElementById("admPopEditIdx").value;
    const rawLinkUrl = document.getElementById("admPopLinkUrl").value.trim();
    const cleanLinkUrl = normalizeBannerUrl(rawLinkUrl);
    if (rawLinkUrl && !cleanLinkUrl) {
      return showToast("সঠিক লিংক URL দিন (যেমন: https://...)।", "warning");
    }

    const ctaTabVal = document.getElementById("admPopCtaTab").value || "matches";
    const ctaCatVal = ctaTabVal === "category" ? (document.getElementById("admPopCatId")?.value || "") : "";
    if (!cleanLinkUrl && ctaTabVal === "category" && !ctaCatVal) {
      return showToast("দয়া করে একটি নির্দিষ্ট ক্যাটাগরি সিলেক্ট করুন।", "warning");
    }

    const curList = [...(state.appConfig.popups || [])];
    const editingNow = editIdxStr !== "" && Number(editIdxStr) >= 0 && Number(editIdxStr) < curList.length;
    const prev = editingNow ? curList[Number(editIdxStr)] : null;
    const popupObj = {
      id: prev?.id || `p_${Date.now()}`,
      badge: document.getElementById("admPopBadge").value.trim(),
      title: document.getElementById("admPopTitle").value.trim(),
      imageUrl: resolveAdminMediaValue("admPopImg", "admPopImgData", "./popup-rules.jpg"),
      ctaText: document.getElementById("admPopCta").value.trim() || (cleanLinkUrl ? "ভিজিট লিংক" : "ম্যাচ দেখুন"),
      linkUrl: cleanLinkUrl,
      ctaTab: ctaTabVal,
      ctaCatId: ctaCatVal,
      message: document.getElementById("admPopMsg").value.trim(),
      active: prev ? prev.active !== false : true,
      order: prev?.order || curList.length + 1
    };

    if (editingNow) {
      curList[Number(editIdxStr)] = popupObj;
    } else {
      curList.push(popupObj);
    }

    if (submitBtn) submitBtn.disabled = true;
    try {
      await setDoc(doc(db, "app_config", "public"), { popups: curList }, { merge: true });
      publishBroadcastNotification(
        `${popupObj.badge || "ঘোষণা"}: ${popupObj.title}`,
        popupObj.message.slice(0, 180),
        "info"
      );
      showToast(editingNow ? "পপআপ বার্তা ও লিংক আপডেট হয়েছে!" : "পপআপ স্লাইড যোগ হয়েছে!", "success");
      popAdminPage();
    } catch (err) {
      showToast("পপআপ সেভ করতে সমস্যা হয়েছে: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function renderAdminContentBannerPage(container) {
  const banners = state.appConfig?.banners || [];
  container.innerHTML = `
    <div style="margin-bottom:14px;">
      <button type="button" class="btn btn-emerald btn-full" data-adm-add-banner-btn="1">+ স্লাইডারে ব্যানার যোগ করুন</button>
    </div>
    <div class="card-surface">
      <h3 class="card-title">বর্তমান হিরো ব্যানার (${banners.length}টি)</h3>
      ${
        banners.length
          ? banners
              .map(
                (b, idx) => `
          <div class="history-row" style="margin-bottom:8px;gap:10px;align-items:center;">
            <div style="min-width:0;flex:1;">
              <strong>${esc(b.title)}</strong>
              <p class="row-sub" style="word-break:break-all;">${b.linkUrl ? `লিংক: ${esc(b.linkUrl)}` : `অ্যাপ ট্যাব: ${esc(formatInAppActionSummary(b.linkTab, b.linkCatId))}`}</p>
            </div>
            <div class="admin-btn-row" style="margin:0;">
              <button type="button" class="btn btn-sky btn-xs" data-adm-edit-banner="${idx}">এডিট / লিংক</button>
              <button type="button" class="btn btn-danger btn-xs" data-adm-del-banner="${idx}">বাদ দিন</button>
            </div>
          </div>`
              )
              .join("")
          : `<div class="empty-state">কোনো হিরো ব্যানার নেই।</div>`
      }
    </div>
  `;
}

function renderAdminContentBannerFormPage(container, editIdx = -1) {
  const existing = [...(state.appConfig?.banners || [])];
  const isEditing = Number.isInteger(Number(editIdx)) && Number(editIdx) >= 0 && Number(editIdx) < existing.length;
  const b = isEditing ? existing[Number(editIdx)] : null;
  const initTab = b && IN_APP_ACTION_LABELS[b.linkTab] ? b.linkTab : "matches";

  container.innerHTML = `
    <div class="card-surface">
      <h3 class="card-title">${isEditing ? "ব্যানার এডিট করুন" : "নতুন ব্যানার যোগ করুন"}</h3>
      <form id="admAddBannerForm" class="stack-form">
        <input type="hidden" id="admBanEditIdx" value="${isEditing ? Number(editIdx) : ""}" />
        <div class="form-grid-2">
          <div class="form-group">
            <label>ব্যানার ছবি (URL বা ফাইল)</label>
            <input id="admBanImg" value="${esc(b?.imageUrl || "./hero-arena.jpg")}" placeholder="https://... বা ./hero-arena.jpg" />
            <input type="hidden" id="admBanImgData" value="" />
            <div class="adm-img-upload-row">
              <img id="admBanImgPreview" class="adm-img-preview-thumb" src="${esc(b?.imageUrl || "./hero-arena.jpg")}" alt="Preview" referrerpolicy="no-referrer" />
              <label class="btn btn-sky btn-xs" for="admBanImgFile" style="cursor:pointer;">ফাইল থেকে ছবি</label>
              <input id="admBanImgFile" type="file" accept="image/*" class="hidden" />
              <button type="button" id="admBanImgClear" class="btn btn-outline btn-xs hidden">রিসেট</button>
            </div>
            <span class="adm-img-size-hint">রেকমেন্ডেড সাইজ: 1280×560 px (16:7)</span>
          </div>
          <div class="form-group"><label>টাইটেল</label><input id="admBanTitle" required placeholder="টুর্নামেন্ট শিরোনাম" value="${esc(b?.title || "")}" /></div>
        </div>
        <div class="form-group"><label>সাবটাইটেল</label><input id="admBanSub" placeholder="সংক্ষিপ্ত বিবরণ" value="${esc(b?.subtitle || "")}" /></div>
        <div class="form-grid-2">
          <div class="form-group"><label>ব্যানার লিংক URL (ঐচ্ছিক)</label><input id="admBanLinkUrl" value="${esc(b?.linkUrl || "")}" placeholder="https://t.me/... বা যেকোনো লিংক" /></div>
          <div class="form-group">
            <label>অ্যাপের ভেতরের ট্যাব (লিংক না দিলে)</label>
            <select id="admBanLinkTab">
              ${buildInAppActionOptionsHtml(initTab)}
            </select>
          </div>
        </div>
        <div class="form-group ${initTab !== "category" ? "hidden" : ""}" id="admBanCatGroup">
          <label for="admBanCatId">নির্দিষ্ট ক্যাটাগরি বেছে নিন</label>
          <select id="admBanCatId">
            ${buildCategorySelectOptionsHtml(b?.linkCatId || "")}
          </select>
        </div>
        <div class="admin-btn-row">
          <button type="submit" id="admBanSubmitBtn" class="btn btn-primary" style="flex:1;">${isEditing ? "ব্যানার আপডেট করুন" : "স্লাইডারে ব্যানার যোগ করুন"}</button>
          <button type="button" id="admBanCancelEdit" class="btn btn-outline">বাতিল</button>
        </div>
      </form>
    </div>
  `;

  wireAdminMediaField({
    urlInputId: "admBanImg",
    dataInputId: "admBanImgData",
    fileInputId: "admBanImgFile",
    previewImgId: "admBanImgPreview",
    clearBtnId: "admBanImgClear",
    fallbackUrl: "./hero-arena.jpg",
    maxDim: 960,
    quality: 0.65,
    maxLength: 140000
  });
  populateAdminMediaField("admBanImg", "admBanImgData", "admBanImgPreview", "admBanImgClear", b?.imageUrl || "./hero-arena.jpg", "./hero-arena.jpg");

  const syncBanCatVisibility = () => {
    const sel = document.getElementById("admBanLinkTab");
    const grp = document.getElementById("admBanCatGroup");
    if (sel && grp) grp.classList.toggle("hidden", sel.value !== "category");
  };
  document.getElementById("admBanLinkTab")?.addEventListener("change", syncBanCatVisibility);
  document.getElementById("admBanCancelEdit")?.addEventListener("click", () => popAdminPage());

  document.getElementById("admAddBannerForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const editIdxStr = document.getElementById("admBanEditIdx").value;
    const rawLinkUrl = document.getElementById("admBanLinkUrl").value.trim();
    const cleanLinkUrl = normalizeBannerUrl(rawLinkUrl);
    if (rawLinkUrl && !cleanLinkUrl) {
      return showToast("সঠিক লিংক URL দিন (যেমন: https://...)।", "warning");
    }

    const linkTabVal = document.getElementById("admBanLinkTab").value || "matches";
    const linkCatVal = linkTabVal === "category" ? (document.getElementById("admBanCatId")?.value || "") : "";
    if (!cleanLinkUrl && linkTabVal === "category" && !linkCatVal) {
      return showToast("দয়া করে একটি নির্দিষ্ট ক্যাটাগরি সিলেক্ট করুন।", "warning");
    }

    const curList = [...(state.appConfig.banners || [])];
    const editingNow = editIdxStr !== "" && Number(editIdxStr) >= 0 && Number(editIdxStr) < curList.length;
    const bannerObj = {
      id: editingNow ? (curList[Number(editIdxStr)].id || `b_${Date.now()}`) : `b_${Date.now()}`,
      imageUrl: resolveAdminMediaValue("admBanImg", "admBanImgData", "./hero-arena.jpg"),
      title: document.getElementById("admBanTitle").value.trim(),
      subtitle: document.getElementById("admBanSub").value.trim(),
      linkUrl: cleanLinkUrl,
      linkTab: linkTabVal,
      linkCatId: linkCatVal
    };

    if (editingNow) {
      curList[Number(editIdxStr)] = bannerObj;
    } else {
      curList.push(bannerObj);
    }

    if (submitBtn) submitBtn.disabled = true;
    try {
      await setDoc(doc(db, "app_config", "public"), { banners: curList }, { merge: true });
      publishBroadcastNotification(
        `নতুন ব্যানার আপডেট: ${bannerObj.title}`,
        (bannerObj.subtitle || "হোম স্ক্রিনে নতুন টুর্নামেন্ট ব্যানার যোগ হয়েছে।").slice(0, 180),
        "info"
      );
      showToast(editingNow ? "হিরো ব্যানার ও লিংক আপডেট হয়েছে!" : "হিরো ব্যানার যোগ হয়েছে!", "success");
      popAdminPage();
    } catch (err) {
      showToast("ব্যানার সেভ করতে সমস্যা হয়েছে: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function renderAdminChallenges(container) {
  const now = Date.now();
  const tenMinMs = 10 * 60 * 1000;
  const all = (state.customChallenges || []).filter((c) => {
    if (c.status === "completed" || c.status === "cancelled") {
      const resolvedAt = Number(c.resolvedAtMs || c.completedAtMs || 0);
      if (resolvedAt && now - resolvedAt >= tenMinMs) return false;
    }
    return true;
  });

  const unseenCompletedCount = all.filter(
    (c) => c.status === "proof_submitted" && c.adminSeen !== true
  ).length;
  const curFilter = state.adminChallengeFilter || "all";

  const filterBarHtml = `
    <div class="filter-row adm-ch-filter-row">
      <button type="button" class="filter-btn ${curFilter === "all" ? "active" : ""}" data-adm-ch-filter="all">All</button>
      <button type="button" class="filter-btn ${curFilter === "upcoming" ? "active" : ""}" data-adm-ch-filter="upcoming">Upcoming</button>
      <button type="button" class="filter-btn ${curFilter === "live" ? "active" : ""}" data-adm-ch-filter="live">Live</button>
      <button type="button" class="filter-btn ${curFilter === "completed" ? "active" : ""}" data-adm-ch-filter="completed">Completed <span class="mini-count">${unseenCompletedCount}</span></button>
    </div>
  `;

  let list = [];
  if (curFilter === "upcoming") {
    list = all
      .filter((c) => c.status === "open" && getChallengeTiming(c, now).phase === "public")
      .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
  } else if (curFilter === "live") {
    list = all
      .filter((c) => c.status === "accepted")
      .sort((a, b) => (b.acceptedAtMs || b.createdAtMs || 0) - (a.acceptedAtMs || a.createdAtMs || 0));
  } else if (curFilter === "completed") {
    const getSubmittedMs = (c) =>
      Number(c.proofSubmittedAtMs || c.creatorProof?.submittedAtMs || c.opponentProof?.submittedAtMs || c.createdAtMs || 0);
    const unsettled = all
      .filter((c) => c.status === "proof_submitted")
      .sort((a, b) => getSubmittedMs(a) - getSubmittedMs(b));
    const settled = all
      .filter((c) => c.status === "completed" || c.status === "cancelled")
      .sort((a, b) => Number(b.resolvedAtMs || b.completedAtMs || 0) - Number(a.resolvedAtMs || a.completedAtMs || 0));
    list = [...unsettled, ...settled];
  } else {
    const getSubmittedMs = (c) =>
      Number(c.proofSubmittedAtMs || c.creatorProof?.submittedAtMs || c.opponentProof?.submittedAtMs || c.createdAtMs || 0);
    const rankOrder = { proof_submitted: 0, accepted: 1, open: 2, completed: 3, cancelled: 4 };
    list = [...all].sort((a, b) => {
      const rA = rankOrder[a.status] ?? 9;
      const rB = rankOrder[b.status] ?? 9;
      if (rA !== rB) return rA - rB;
      if (a.status === "proof_submitted") return getSubmittedMs(a) - getSubmittedMs(b);
      if (a.status === "completed" || a.status === "cancelled") {
        return Number(b.resolvedAtMs || b.completedAtMs || 0) - Number(a.resolvedAtMs || a.completedAtMs || 0);
      }
      return (b.createdAtMs || 0) - (a.createdAtMs || 0);
    });
  }

  if (!list.length) {
    container.innerHTML = `${filterBarHtml}<div class="empty-state">এই ফিল্টারে কোনো কাস্টম চ্যালেঞ্জ নেই।</div>`;
    return;
  }

  const renderProofBox = (label, ign, proof) => {
    if (!proof) return "";
    const safeImg = sanitizeSafeUrl(proof.imageUrl, true);
    return `
      <div class="adm-ch-proof-box" style="margin-top:8px;padding:8px;border-radius:8px;background:var(--bg-input);border:1px solid var(--border-subtle);">
        <strong style="font-size:12px;color:#38bdf8;">${esc(label)} (${esc(ign)})-এর প্রমাণ ও বিবরণ:</strong>
        <p class="row-sub adm-ch-proof-note" style="margin-top:2px;color:var(--text-primary);white-space:pre-line;">${esc(proof.note || "")}</p>
        ${
          safeImg
            ? `<img src="${esc(safeImg)}" alt="Proof screenshot" class="proof-thumb-preview" data-view-proof-img="${esc(safeImg)}" title="বড় করে দেখতে ক্লিক করুন" />`
            : ""
        }
      </div>`;
  };

  container.innerHTML =
    filterBarHtml +
    list
      .map((c) => {
        const fee = Number(c.entryFee || 0);
        const commPct = Number(c.commissionPercent ?? state.appConfig.limits?.customChallengeCommissionPercent ?? 10);
        const pool = fee * 2;
        const commAmt = Math.round((pool * commPct) / 100);
        const netPrize = Math.max(0, pool - commAmt);
        const canDecide = (c.status === "accepted" || c.status === "proof_submitted") && c.opponentUid;
        const isUnseenCompleted = c.status === "proof_submitted" && c.adminSeen !== true;
        const isSeenCompleted = c.status === "proof_submitted" && c.adminSeen === true;
        const isSettled = c.status === "completed" || c.status === "cancelled";

        const cardCls = isUnseenCompleted
          ? "admin-item-card adm-ch-card adm-ch-card-unseen"
          : isSeenCompleted
          ? "admin-item-card adm-ch-card adm-ch-card-seen"
          : isSettled
          ? "admin-item-card adm-ch-card adm-ch-card-settled"
          : "admin-item-card adm-ch-card";

        const creatorU = state.adminUsers.find((u) => u.uid === c.creatorUid);
        const oppU = c.opponentUid ? state.adminUsers.find((u) => u.uid === c.opponentUid) : null;
        const creatorLabel = String(c.creatorIgn || c.creatorName || "Creator").trim();
        const oppLabel = String(c.opponentIgn || c.opponentName || "Opponent").trim();
        const creatorInfo = resolveChallengePlayerInfo(c.creatorUid, c.creatorNumericId, c.creatorName, c.creatorIgn);
        const hasOpp = Boolean(c.opponentUid || c.opponentIgn);
        const oppInfo = hasOpp
          ? resolveChallengePlayerInfo(c.opponentUid, c.opponentNumericId, c.opponentName, c.opponentIgn)
          : null;
        const resolvedAt = Number(c.resolvedAtMs || c.completedAtMs || 0);
        const minsLeft = resolvedAt ? Math.max(1, Math.ceil((tenMinMs - (now - resolvedAt)) / 60000)) : 10;

        return `
      <div class="${cardCls}" data-adm-ch-card="${esc(c.id)}" data-unseen="${isUnseenCompleted ? "1" : "0"}">
        <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <strong>${esc(c.title)} (${esc(c.mode)} · ${esc(c.map)})</strong>
              ${isUnseenCompleted ? `<span class="adm-ch-new-pill">নতুন মেসেজ</span>` : ""}
            </div>
            <p class="row-sub ch-meta-sub">ফি: ৳${fee} · পুল: ৳${pool} · অ্যাপ ফি (${commPct}%): ৳${commAmt} · উইনার প্রাইজ: <strong style="color:#10b981;">৳${netPrize}</strong></p>
          </div>
          <span class="status-label status-${c.status === "completed" ? "approved" : c.status === "cancelled" ? "rejected" : "pending"}">${esc(c.status)}</span>
        </div>
        <div class="challenge-players-row adm-ch-players-box" style="margin-top:8px;">
          ${renderChallengePlayerRowHtml({
            roleLabel: "তৈরী",
            ign: creatorLabel,
            gameUid: c.creatorGameUid || "",
            numericId: creatorInfo.numericId,
            username: creatorInfo.username,
            avatarUser: creatorInfo.avatarUser,
            uidTagPrefix: "FF UID"
          })}
          ${renderChallengePlayerRowHtml({
            roleLabel: "একসেপ্ট",
            ign: hasOpp ? oppLabel : "অপেক্ষমাণ...",
            gameUid: hasOpp ? (c.opponentGameUid || "") : "",
            numericId: oppInfo?.numericId || 0,
            username: oppInfo?.username || "",
            avatarUser: oppInfo?.avatarUser || null,
            uidTagPrefix: "FF UID",
            waiting: !hasOpp
          })}
        </div>
        ${c.rules ? `<p class="row-sub ch-meta-sub" style="margin-top:4px;white-space:pre-line;">শর্ত: ${esc(c.rules)}</p>` : ""}
        ${renderProofBox("তৈরী", creatorLabel, c.creatorProof)}
        ${renderProofBox("একসেপ্ট", oppLabel, c.opponentProof)}
        ${c.status === "completed" && c.winnerIgn ? `<p class="row-sub" style="margin-top:6px;color:#10b981;font-weight:700;">🏆 Winner: ${esc(c.winnerIgn)} (৳${c.winnerPrize || netPrize})</p>` : ""}
        ${isSettled ? `<p class="adm-ch-ttl-note">⏳ নিষ্পত্তি হয়েছে — আনুমানিক ${minsLeft} মিনিট পর অটো-ডিলিট হবে।</p>` : ""}
        <div class="admin-btn-row">
          ${
            canDecide
              ? `<button type="button" class="btn btn-emerald btn-xs" data-adm-ch-win="${esc(c.id)}:${esc(c.creatorUid)}">${esc(creatorLabel)} Win (৳${netPrize})</button>
                 <button type="button" class="btn btn-emerald btn-xs" data-adm-ch-win="${esc(c.id)}:${esc(c.opponentUid)}">${esc(oppLabel)} Win (৳${netPrize})</button>
                 <button type="button" class="btn btn-danger btn-xs" data-adm-ch-refund="${esc(c.id)}">রিফান্ড (দুজনকে)</button>`
              : c.status === "open"
              ? `<button type="button" class="btn btn-danger btn-xs" data-adm-ch-refund="${esc(c.id)}">বাতিল ও ${esc(creatorLabel)} রিফান্ড</button>`
              : ""
          }
          <button type="button" class="btn ${creatorU?.banned ? "btn-outline" : "btn-danger-outline"} btn-xs" data-adm-ch-ban-refund="${esc(c.id)}:${esc(c.creatorUid)}">${creatorU?.banned ? `Unban ${esc(creatorLabel)}` : `Ban Refund ${esc(creatorLabel)}`}</button>
          ${
            c.opponentUid
              ? `<button type="button" class="btn ${oppU?.banned ? "btn-outline" : "btn-danger-outline"} btn-xs" data-adm-ch-ban-refund="${esc(c.id)}:${esc(c.opponentUid)}">${oppU?.banned ? `Unban ${esc(oppLabel)}` : `Ban Refund ${esc(oppLabel)}`}</button>`
              : ""
          }
          <button type="button" class="btn btn-sky btn-xs" data-adm-ch-room="${esc(c.id)}">Room ID/Pass দেখুন</button>
          ${isUnseenCompleted ? `<button type="button" class="btn btn-outline btn-xs" data-adm-ch-mark-seen="${esc(c.id)}">দেখা হয়েছে</button>` : ""}
        </div>
      </div>`;
      })
      .join("");
}

async function renderAdminChallengeRoomPage(container, cid) {
  const c = state.customChallenges.find((x) => x.id === cid);
  if (!c) {
    container.innerHTML = `<div class="empty-state">কাস্টম চ্যালেঞ্জটি পাওয়া যায়নি।</div>`;
    return;
  }
  container.innerHTML = `<div class="card-surface"><p class="row-sub">রুম তথ্য লোড হচ্ছে...</p></div>`;

  let cur = { roomId: "", roomPassword: "" };
  try {
    const rSnap = await getDoc(doc(db, "custom_challenges", cid, "private", "room"));
    if (rSnap.exists()) cur = rSnap.data();
  } catch {}

  const roomOwner = c.roomCreatorRole === "opponent" ? "Opponent" : "Creator";
  const creatorLabel = c.creatorIgn || c.creatorName || "Creator";
  const oppLabel = c.opponentIgn || c.opponentName || "অপেক্ষমাণ...";

  container.innerHTML = `
    <div class="card-surface" style="margin-bottom:12px;">
      <h3 class="card-title">${esc(c.title)} (${esc(c.mode)} · ${esc(c.map)})</h3>
      <p class="row-sub">কাস্টম রুম তৈরি করবেন: <strong>${esc(roomOwner)}</strong></p>
      <p class="row-sub" style="margin-top:4px;">তৈরী: <strong>${esc(creatorLabel)}</strong>${c.creatorGameUid ? ` (UID: ${esc(c.creatorGameUid)})` : ""} · একসেপ্ট: <strong>${esc(oppLabel)}</strong>${c.opponentGameUid ? ` (UID: ${esc(c.opponentGameUid)})` : ""}</p>
    </div>
    <div class="card-surface">
      <div class="room-box" style="margin-bottom:12px;">
        <p class="row-sub">অ্যাডমিন ভিউ (রিড-অনলি): কাস্টম চ্যালেঞ্জের Room ID ও Password প্লেয়াররাই সেট করে।</p>
        <div class="room-row" style="margin-top:10px;">
          <span>Room ID</span>
          <strong>${cur.roomId ? esc(cur.roomId) : "এখনো দেওয়া হয়নি"}</strong>
        </div>
        <div class="room-row">
          <span>Password</span>
          <strong>${cur.roomPassword ? esc(cur.roomPassword) : "এখনো দেওয়া হয়নি"}</strong>
        </div>
      </div>
      <div class="admin-btn-row">
        ${cur.roomId ? `<button type="button" id="admChCopyIdBtn" class="btn btn-sky btn-sm">Room ID কপি করুন</button>` : ""}
        ${cur.roomPassword ? `<button type="button" id="admChCopyPassBtn" class="btn btn-outline btn-sm">Password কপি করুন</button>` : ""}
        <button type="button" id="admChRoomBackBtn" class="btn btn-outline btn-sm">ফিরে যান</button>
      </div>
    </div>
  `;

  document.getElementById("admChCopyIdBtn")?.addEventListener("click", () => copyText(cur.roomId, "Room ID কপি হয়েছে!"));
  document.getElementById("admChCopyPassBtn")?.addEventListener("click", () => copyText(cur.roomPassword, "Password কপি হয়েছে!"));
  document.getElementById("admChRoomBackBtn")?.addEventListener("click", () => popAdminPage());
}

function renderAdminChallengeBanRefundPage(container, cid, targetUid) {
  const c = state.customChallenges.find((x) => x.id === cid);
  const uObj = state.adminUsers.find((x) => x.uid === targetUid);
  const isTargetCreator = c?.creatorUid === targetUid;
  const targetLabel = String(
    (isTargetCreator ? (c?.creatorIgn || c?.creatorName) : (c?.opponentIgn || c?.opponentName)) || uObj?.name || "Player"
  ).trim();
  const otherUid = c ? (isTargetCreator ? String(c.opponentUid || "") : String(c.creatorUid || "")) : "";
  const otherLabel = c
    ? String((isTargetCreator ? (c.opponentIgn || c.opponentName) : (c.creatorIgn || c.creatorName)) || "Player").trim()
    : "";
  const fee = Number(c?.entryFee || 0);
  const isRefundable = Boolean(c && c.status !== "completed" && c.status !== "cancelled" && fee > 0);

  container.innerHTML = `
    <div class="card-surface" style="margin-bottom:12px;">
      <h3 class="card-title">Ban & Refund — <span data-i18n-skip="true">${esc(targetLabel)}</span></h3>
      <p class="row-sub" style="color:var(--text-primary);">
        <strong data-i18n-skip="true">${esc(targetLabel)}</strong>-কে ব্যান করার পাশাপাশি কীভাবে রিফান্ড করতে চান তা সিলেক্ট করুন:
      </p>
    </div>
    <div class="card-surface">
      <div id="admChBanRefundActions" class="stack-form">
        ${
          isRefundable && otherUid
            ? `<button type="button" class="btn btn-emerald btn-full" data-exec-ch-ban-refund="other">
                 Ban ${esc(targetLabel)} ও ${esc(otherLabel)}-কে রিফান্ড (৳${fee})
               </button>
               <button type="button" class="btn btn-danger btn-full" data-exec-ch-ban-refund="both">
                 Ban ${esc(targetLabel)} ও দুজনকেই রিফান্ড (৳${fee * 2})
               </button>`
            : isRefundable
            ? `<button type="button" class="btn btn-danger btn-full" data-exec-ch-ban-refund="self">
                 Ban ${esc(targetLabel)} ও রিফান্ড (৳${fee})
               </button>`
            : `<p class="hint-text">এই চ্যালেঞ্জটি ইতিমধ্যে নিষ্পত্তি হয়েছে, তাই আলাদা রিফান্ড প্রযোজ্য নয়।</p>`
        }
        <button type="button" class="btn btn-danger-outline btn-full" data-exec-ch-ban-refund="ban_only">
          শুধু Ban ${esc(targetLabel)} করুন
        </button>
        <button type="button" id="admChBanCancelBtn" class="btn btn-outline btn-full">বাতিল</button>
      </div>
    </div>
  `;

  document.getElementById("admChBanCancelBtn")?.addEventListener("click", () => popAdminPage());

  const actionsWrap = document.getElementById("admChBanRefundActions");
  actionsWrap?.querySelectorAll("[data-exec-ch-ban-refund]").forEach((actionBtn) => {
    actionBtn.addEventListener("click", async () => {
      const mode = actionBtn.dataset.execChBanRefund;
      actionsWrap.querySelectorAll("button").forEach((b) => {
        b.disabled = true;
      });
      try {
        if (mode === "ban_only") {
          await updateDoc(doc(db, "users", targetUid), {
            banned: true,
            updatedAt: serverTimestamp()
          });
          showToast(`${targetLabel}-কে ব্যান করা হয়েছে!`, "info");
          popAdminPage();
          return;
        }

        await runTransaction(db, async (tx) => {
          const cRef = doc(db, "custom_challenges", cid);
          const cSnap = await tx.get(cRef);
          if (!cSnap.exists()) throw new Error("চ্যালেঞ্জ পাওয়া যায়নি।");
          const cData = cSnap.data();
          if (cData.status === "completed" || cData.status === "cancelled") {
            throw new Error("এই চ্যালেঞ্জটি ইতিমধ্যে নিষ্পত্তি হয়ে গেছে।");
          }

          const refundFee = Number(cData.entryFee || 0);
          const refundUids =
            mode === "other" && otherUid
              ? [otherUid]
              : mode === "both"
              ? [cData.creatorUid, ...(cData.opponentUid ? [cData.opponentUid] : [])]
              : [targetUid];

          const uniqueReadUids = [...new Set([targetUid, ...refundUids].filter(Boolean))];
          const userSnaps = await Promise.all(uniqueReadUids.map((u) => tx.get(doc(db, "users", u))));
          const snapByUid = {};
          uniqueReadUids.forEach((u, idx) => {
            snapByUid[u] = userSnaps[idx];
          });

          const targetBalBefore = snapByUid[targetUid]?.exists()
            ? Number(snapByUid[targetUid].data().depositBalance || 0)
            : 0;
          const targetAlsoGetsRefund = refundUids.includes(targetUid);

          if (snapByUid[targetUid]?.exists()) {
            tx.update(doc(db, "users", targetUid), {
              banned: true,
              ...(targetAlsoGetsRefund ? { depositBalance: targetBalBefore + refundFee } : {}),
              updatedAt: serverTimestamp()
            });
          }

          refundUids.forEach((rUid, idx) => {
            const rSnap = snapByUid[rUid];
            if (!rSnap || !rSnap.exists()) return;
            if (rUid !== targetUid) {
              tx.update(doc(db, "users", rUid), {
                depositBalance: Number(rSnap.data().depositBalance || 0) + refundFee,
                updatedAt: serverTimestamp()
              });
            }
            const txId = `tx_chbanref_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
            tx.set(doc(db, "transactions", txId), {
              id: txId,
              uid: rUid,
              type: "refund",
              amount: refundFee,
              title: `কাস্টম চ্যালেঞ্জ রিফান্ড: ${cData.title}`,
              description: "অ্যাডমিন দ্বারা বাতিল ও রিফান্ড",
              balanceType: "deposit",
              createdAtMs: Date.now(),
              createdAt: serverTimestamp()
            });
            const nid = `notif_chbanref_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
            tx.set(doc(db, "notifications", nid), {
              id: nid,
              uid: rUid,
              title: "কাস্টম চ্যালেঞ্জ রিফান্ড",
              message: `"${cData.title}" বাতিল হওয়ায় ৳${refundFee} আপনার ব্যালেন্সে রিফান্ড করা হয়েছে।`,
              type: "info",
              read: false,
              createdAtMs: Date.now(),
              createdAt: serverTimestamp()
            });
          });

          tx.update(cRef, {
            status: "cancelled",
            adminSeen: true,
            resolvedAtMs: Date.now(),
            updatedAt: serverTimestamp()
          });
        });

        showToast(
          mode === "other"
            ? `${targetLabel} ব্যান হয়েছে এবং ${otherLabel}-কে ৳${fee} রিফান্ড করা হয়েছে!`
            : `${targetLabel} ব্যান হয়েছে এবং রিফান্ড সম্পন্ন হয়েছে!`,
          "success"
        );
        popAdminPage();
      } catch (err) {
        actionsWrap.querySelectorAll("button").forEach((b) => {
          b.disabled = false;
        });
        showToast(err.message || "Ban & Refund সম্পন্ন করতে সমস্যা হয়েছে।", "error");
      }
    });
  });
}

function renderAdminSettings(container) {
  const cfg = state.appConfig || DEFAULT_APP_CONFIG;
  const spinRewards = Array.isArray(cfg.spinRewards) && cfg.spinRewards.length >= 2
    ? cfg.spinRewards
    : DEFAULT_APP_CONFIG.spinRewards;
  const hasCustomLogo = Boolean(sanitizeSafeUrl(cfg.appLogoUrl || "", true));

  container.innerHTML = `
    <div class="adm-menu-stack">
      <button type="button" class="adm-menu-card" data-adm-open-page="settings_logo">
        <div class="adm-menu-card-left">
          <span class="adm-menu-card-icon" aria-hidden="true">🎨</span>
          <div class="adm-menu-card-copy">
            <strong>অ্যাপের লোগো পরিবর্তন</strong>
            <span>${hasCustomLogo ? "কাস্টম লোগো চালু আছে" : "ডিফল্ট লোগো চালু আছে"} · হোম, Matches, Leaderboard ও Wallet</span>
          </div>
        </div>
        <span class="adm-menu-card-caret" aria-hidden="true">&#8250;</span>
      </button>

      <button type="button" class="adm-menu-card" data-adm-open-page="settings_general">
        <div class="adm-menu-card-left">
          <span class="adm-menu-card-icon" aria-hidden="true">⚙️</span>
          <div class="adm-menu-card-copy">
            <strong>রেফার বোনাস, কাস্টম চ্যালেঞ্জ কমিশন ও মেইনটেন্যান্স</strong>
            <span>রেফার: ৳${cfg.limits?.referralBonusAmount ?? 15} · কমিশন: ${cfg.limits?.customChallengeCommissionPercent ?? 10}%</span>
          </div>
        </div>
        <span class="adm-menu-card-caret" aria-hidden="true">&#8250;</span>
      </button>

      <button type="button" class="adm-menu-card" data-adm-open-page="settings_daily_bonus">
        <div class="adm-menu-card-left">
          <span class="adm-menu-card-icon" aria-hidden="true">🎁</span>
          <div class="adm-menu-card-copy">
            <strong>ডেইলি বোনাস কন্ট্রোল</strong>
            <span>৳${cfg.limits?.dailyBonusAmount ?? 5} · ${cfg.limits?.dailyBonusEnabled !== false ? "চালু" : "বন্ধ"}</span>
          </div>
        </div>
        <span class="adm-menu-card-caret" aria-hidden="true">&#8250;</span>
      </button>

      <button type="button" class="adm-menu-card" data-adm-open-page="settings_spin">
        <div class="adm-menu-card-left">
          <span class="adm-menu-card-icon" aria-hidden="true">🎡</span>
          <div class="adm-menu-card-copy">
            <strong>ডেইলি লাকি স্পিন বোর্ড ও গোপন উইনিং চান্স (%)</strong>
            <span>${spinRewards.length}টি স্লাইস সেট করা আছে</span>
          </div>
        </div>
        <span class="adm-menu-card-caret" aria-hidden="true">&#8250;</span>
      </button>

      <button type="button" class="adm-menu-card" data-adm-open-page="settings_promo">
        <div class="adm-menu-card-left">
          <span class="adm-menu-card-icon" aria-hidden="true">🎟️</span>
          <div class="adm-menu-card-copy">
            <strong>প্রোমো কোড ম্যানেজমেন্ট</strong>
            <span>${(state.promoCodes || []).length}টি সক্রিয় প্রোমো কোড</span>
          </div>
        </div>
        <span class="adm-menu-card-caret" aria-hidden="true">&#8250;</span>
      </button>

      ${
        state.isSuperAdmin
          ? `<button type="button" class="adm-menu-card" data-adm-open-page="settings_passcode">
              <div class="adm-menu-card-left">
                <span class="adm-menu-card-icon" aria-hidden="true">🔐</span>
                <div class="adm-menu-card-copy">
                  <strong>অ্যাডমিন পাসকোড পরিবর্তন</strong>
                  <span>অ্যাডমিন প্যানেল আনলক পাসকোড আপডেট করুন</span>
                </div>
              </div>
              <span class="adm-menu-card-caret" aria-hidden="true">&#8250;</span>
            </button>`
          : ""
      }
    </div>
  `;
}

function renderAdminSettingsLogoPage(container) {
  const savedLogo = sanitizeSafeUrl(state.appConfig?.appLogoUrl || "", true);
  const brandName = getEffectiveBrandName();
  const SQUARE_DIAM = 220;
  const MINI_DIAM = 42;
  const OUT_SIZE = 256;

  container.innerHTML = `
    <div class="card-surface">
      <h3 class="card-title">অ্যাপের লোগো পরিবর্তন</h3>
      <p class="row-sub" style="margin-bottom:12px;">
        নতুন লোগো আপলোড বা ছবির URL দিয়ে হাত দিয়ে টেনে ও জুম করে ফ্রেমে বসান। সেভ করলে Home, Matches, Leaderboard এবং Wallet-এর উপরের বারে নতুন লোগো দেখা যাবে।
      </p>

      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px;">
        <label class="btn btn-sky btn-sm" for="admAppLogoFile" style="cursor:pointer;">গ্যালারি / ফাইল থেকে ছবি নিন</label>
        <input id="admAppLogoFile" type="file" accept="image/*" class="hidden" />
        <button type="button" id="admAppLogoResetBtn" class="btn btn-outline btn-sm">ডিফল্ট লোগো</button>
      </div>

      <div class="form-group" style="margin-bottom:6px;">
        <label for="admAppLogoUrlInput">অথবা ছবির URL দিন (ঐচ্ছিক)</label>
        <div style="display:flex;gap:8px;">
          <input id="admAppLogoUrlInput" type="text" placeholder="https://..." value="${savedLogo && !savedLogo.startsWith("data:") ? esc(savedLogo) : ""}" />
          <button type="button" id="admAppLogoUrlLoadBtn" class="btn btn-secondary btn-sm">লোড</button>
        </div>
      </div>

      <div class="chat-crop-shell">
        <div id="admAppLogoCropStage" class="chat-crop-stage">
          <img id="admAppLogoCropImg" class="chat-crop-img hidden" alt="App Logo Crop" referrerpolicy="no-referrer" />
          <div id="admAppLogoCropEmpty" class="chat-crop-empty ${savedLogo ? "hidden" : ""}">
            <img src="./icon.svg" alt="${esc(brandName)}" style="width:52px;height:52px;border-radius:12px;object-fit:cover;" />
            <span>উপর থেকে নতুন লোগো সিলেক্ট করলে এখানে টেনে ও জুম করে এডজাস্ট করতে পারবেন</span>
          </div>
          <div class="chat-crop-mask" aria-hidden="true">
            <div class="app-logo-crop-ring"></div>
          </div>
        </div>

        <div class="chat-crop-controls">
          <div class="chat-crop-zoom-row">
            <button type="button" id="admAppLogoZoomOutBtn" class="btn btn-outline btn-xs" aria-label="Zoom out">−</button>
            <input id="admAppLogoZoom" type="range" min="1" max="3" step="0.02" value="1" ${savedLogo ? "" : "disabled"} />
            <button type="button" id="admAppLogoZoomInBtn" class="btn btn-outline btn-xs" aria-label="Zoom in">+</button>
            <button type="button" id="admAppLogoCenterBtn" class="btn btn-outline btn-xs">মাঝে আনুন</button>
          </div>
        </div>

        <div class="chat-crop-preview-row">
          <div>
            <strong style="font-size:13px;display:block;">হেডার প্রিভিউ</strong>
            <span class="row-sub">Matches, Leaderboard ও Wallet-এ যেমন দেখাবে</span>
          </div>
          <div class="app-logo-preview-pill">
            <div id="admAppLogoLiveMini" class="app-logo-crop-mini">
              <img src="${esc(savedLogo || "./icon.svg")}" alt="${esc(brandName)}" style="width:100%;height:100%;object-fit:cover;" />
            </div>
            <strong data-i18n-skip="true">${esc(brandName)}</strong>
          </div>
        </div>

        <button type="button" id="admSaveAppLogoBtn" class="btn btn-primary btn-full" style="max-width:340px;" ${savedLogo ? "" : "disabled"}>
          লোগো সেভ করুন
        </button>
      </div>
    </div>
  `;

  const stageEl = document.getElementById("admAppLogoCropStage");
  const cropImgEl = document.getElementById("admAppLogoCropImg");
  const emptyEl = document.getElementById("admAppLogoCropEmpty");
  const miniEl = document.getElementById("admAppLogoLiveMini");
  const zoomRangeEl = document.getElementById("admAppLogoZoom");
  const saveBtnEl = document.getElementById("admSaveAppLogoBtn");
  const fileInputEl = document.getElementById("admAppLogoFile");
  const urlInputEl = document.getElementById("admAppLogoUrlInput");

  let activeSrc = "";
  let natW = 0;
  let natH = 0;
  let zoom = 1;
  let offsetX = 0;
  let offsetY = 0;
  let loadedImgObj = null;
  let canCanvasExport = false;

  const getBaseScale = () => {
    if (!natW || !natH) return 1;
    return Math.max(SQUARE_DIAM / natW, SQUARE_DIAM / natH);
  };

  const clampOffsets = () => {
    const scale = getBaseScale() * zoom;
    const dispW = natW * scale;
    const dispH = natH * scale;
    const maxPanX = Math.max(0, (dispW - SQUARE_DIAM) / 2);
    const maxPanY = Math.max(0, (dispH - SQUARE_DIAM) / 2);
    offsetX = Math.max(-maxPanX, Math.min(maxPanX, offsetX));
    offsetY = Math.max(-maxPanY, Math.min(maxPanY, offsetY));
    return { dispW, dispH };
  };

  const renderCropFrame = () => {
    if (!loadedImgObj || !natW || !natH) return;
    const { dispW, dispH } = clampOffsets();
    cropImgEl.classList.remove("hidden");
    emptyEl?.classList.add("hidden");
    cropImgEl.style.width = `${dispW}px`;
    cropImgEl.style.height = `${dispH}px`;
    cropImgEl.style.left = `calc(50% + ${offsetX}px)`;
    cropImgEl.style.top = `calc(50% + ${offsetY}px)`;

    const miniRatio = MINI_DIAM / SQUARE_DIAM;
    miniEl.innerHTML = "";
    const miniImg = document.createElement("img");
    miniImg.src = activeSrc;
    miniImg.alt = brandName;
    miniImg.referrerPolicy = "no-referrer";
    miniImg.style.width = `${dispW * miniRatio}px`;
    miniImg.style.height = `${dispH * miniRatio}px`;
    miniImg.style.left = `calc(50% + ${offsetX * miniRatio}px)`;
    miniImg.style.top = `calc(50% + ${offsetY * miniRatio}px)`;
    miniEl.appendChild(miniImg);
  };

  const loadSourceIntoCropper = (src, isUserTriggered = false) => {
    const safe = sanitizeSafeUrl(src, true);
    if (!safe) {
      showToast("সঠিক ছবি পাওয়া যায়নি।", "warning");
      return;
    }
    const probe = new Image();
    if (!safe.startsWith("data:")) {
      probe.crossOrigin = "anonymous";
    }
    probe.onload = () => {
      activeSrc = safe;
      loadedImgObj = probe;
      natW = probe.naturalWidth || probe.width || SQUARE_DIAM;
      natH = probe.naturalHeight || probe.height || SQUARE_DIAM;
      zoom = 1;
      offsetX = 0;
      offsetY = 0;
      canCanvasExport = true;
      cropImgEl.src = safe;
      if (zoomRangeEl) {
        zoomRangeEl.value = "1";
        zoomRangeEl.disabled = false;
      }
      if (saveBtnEl) saveBtnEl.disabled = false;
      renderCropFrame();
      if (isUserTriggered) {
        showToast("ছবি লোড হয়েছে! আঙুল দিয়ে টেনে ও জুম করে ফ্রেমে বসান।", "success");
      }
    };
    probe.onerror = () => {
      if (!safe.startsWith("data:")) {
        const fallbackProbe = new Image();
        fallbackProbe.onload = () => {
          activeSrc = safe;
          loadedImgObj = fallbackProbe;
          natW = fallbackProbe.naturalWidth || fallbackProbe.width || SQUARE_DIAM;
          natH = fallbackProbe.naturalHeight || fallbackProbe.height || SQUARE_DIAM;
          zoom = 1;
          offsetX = 0;
          offsetY = 0;
          canCanvasExport = false;
          cropImgEl.src = safe;
          if (zoomRangeEl) {
            zoomRangeEl.value = "1";
            zoomRangeEl.disabled = false;
          }
          if (saveBtnEl) saveBtnEl.disabled = false;
          renderCropFrame();
          showToast("URL লোড হয়েছে। ক্রপ সেভ করতে চাইলে গ্যালারি থেকে ছবি নিন।", "info");
        };
        fallbackProbe.onerror = () => showToast("এই URL থেকে ছবি লোড করা যায়নি।", "error");
        fallbackProbe.src = safe;
      } else {
        showToast("ছবিটি লোড করা যায়নি।", "error");
      }
    };
    probe.src = safe;
  };

  if (savedLogo) {
    loadSourceIntoCropper(savedLogo, false);
  }

  fileInputEl?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      e.target.value = "";
      return showToast("দয়া করে একটি সঠিক ছবি (PNG/JPG) সিলেক্ট করুন।", "warning");
    }
    const reader = new FileReader();
    reader.onload = () => {
      loadSourceIntoCropper(String(reader.result || ""), true);
    };
    reader.onerror = () => showToast("ছবি পড়া যায়নি।", "error");
    reader.readAsDataURL(file);
    e.target.value = "";
  });

  document.getElementById("admAppLogoUrlLoadBtn")?.addEventListener("click", () => {
    const rawUrl = urlInputEl?.value.trim() || "";
    if (!rawUrl) return showToast("একটি ছবির URL লিখুন।", "warning");
    loadSourceIntoCropper(rawUrl, true);
  });

  let dragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let startOffX = 0;
  let startOffY = 0;

  stageEl?.addEventListener("pointerdown", (e) => {
    if (!loadedImgObj) return;
    dragging = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    startOffX = offsetX;
    startOffY = offsetY;
    try {
      stageEl.setPointerCapture(e.pointerId);
    } catch {}
  });

  stageEl?.addEventListener("pointermove", (e) => {
    if (!dragging || !loadedImgObj) return;
    offsetX = startOffX + (e.clientX - dragStartX);
    offsetY = startOffY + (e.clientY - dragStartY);
    renderCropFrame();
  });

  const endDrag = () => {
    dragging = false;
  };
  stageEl?.addEventListener("pointerup", endDrag);
  stageEl?.addEventListener("pointercancel", endDrag);

  zoomRangeEl?.addEventListener("input", () => {
    zoom = Math.min(3, Math.max(1, Number(zoomRangeEl.value || 1)));
    renderCropFrame();
  });

  document.getElementById("admAppLogoZoomOutBtn")?.addEventListener("click", () => {
    if (!loadedImgObj) return;
    zoom = Math.max(1, Number((zoom - 0.15).toFixed(2)));
    if (zoomRangeEl) zoomRangeEl.value = String(zoom);
    renderCropFrame();
  });

  document.getElementById("admAppLogoZoomInBtn")?.addEventListener("click", () => {
    if (!loadedImgObj) return;
    zoom = Math.min(3, Number((zoom + 0.15).toFixed(2)));
    if (zoomRangeEl) zoomRangeEl.value = String(zoom);
    renderCropFrame();
  });

  document.getElementById("admAppLogoCenterBtn")?.addEventListener("click", () => {
    if (!loadedImgObj) return;
    zoom = 1;
    offsetX = 0;
    offsetY = 0;
    if (zoomRangeEl) zoomRangeEl.value = "1";
    renderCropFrame();
  });

  saveBtnEl?.addEventListener("click", async () => {
    if (!loadedImgObj || !activeSrc) return;
    saveBtnEl.disabled = true;
    try {
      let finalLogoUrl = activeSrc;
      if (canCanvasExport) {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = OUT_SIZE;
          canvas.height = OUT_SIZE;
          const ctx = canvas.getContext("2d");
          ctx.clearRect(0, 0, OUT_SIZE, OUT_SIZE);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";

          const { dispW, dispH } = clampOffsets();
          const ratio = OUT_SIZE / SQUARE_DIAM;
          const drawW = dispW * ratio;
          const drawH = dispH * ratio;
          const drawX = OUT_SIZE / 2 + offsetX * ratio - drawW / 2;
          const drawY = OUT_SIZE / 2 + offsetY * ratio - drawH / 2;
          ctx.drawImage(loadedImgObj, drawX, drawY, drawW, drawH);

          let exported = canvas.toDataURL("image/png");
          if (exported.length > 120000) {
            const jpgCanvas = document.createElement("canvas");
            jpgCanvas.width = OUT_SIZE;
            jpgCanvas.height = OUT_SIZE;
            const jctx = jpgCanvas.getContext("2d");
            jctx.fillStyle = "#0b111e";
            jctx.fillRect(0, 0, OUT_SIZE, OUT_SIZE);
            jctx.drawImage(canvas, 0, 0);
            exported = jpgCanvas.toDataURL("image/jpeg", 0.86);
            if (exported.length > 140000) {
              exported = jpgCanvas.toDataURL("image/jpeg", 0.68);
            }
          }
          finalLogoUrl = exported;
        } catch {
          if (activeSrc.startsWith("data:")) throw new Error("ছবি প্রসেস করতে সমস্যা হয়েছে।");
        }
      }

      if (finalLogoUrl.length > 145000) {
        throw new Error("ছবির ফাইল সাইজ বেশি বড় হয়ে গেছে।");
      }

      await setDoc(doc(db, "app_config", "public"), { appLogoUrl: finalLogoUrl }, { merge: true });
      state.appConfig.appLogoUrl = finalLogoUrl;
      syncAppBrandDom();
      showToast("অ্যাপের লোগো সেভ হয়েছে!", "success");
    } catch (err) {
      showToast("সেভ ব্যর্থ: " + (err.message || ""), "error");
    } finally {
      saveBtnEl.disabled = false;
    }
  });

  document.getElementById("admAppLogoResetBtn")?.addEventListener("click", async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    try {
      await setDoc(doc(db, "app_config", "public"), { appLogoUrl: "" }, { merge: true });
      state.appConfig.appLogoUrl = "";
      syncAppBrandDom();
      showToast("ডিফল্ট অ্যাপ লোগো চালু হয়েছে!", "info");
      renderAdminSettingsLogoPage(container);
    } catch (err) {
      btn.disabled = false;
      showToast("রিসেট ব্যর্থ: " + (err.message || ""), "error");
    }
  });
}

function renderAdminSettingsGeneralPage(container) {
  const cfg = state.appConfig || DEFAULT_APP_CONFIG;
  container.innerHTML = `
    <div class="card-surface">
      <h3 class="card-title">রেফার, কমিশন ও মেইনটেন্যান্স সেটিংস</h3>
      <form id="admSettingsForm" class="stack-form">
        <div class="form-group"><label>Maintenance Mode</label><select id="setMaint"><option value="false" ${!cfg.maintenanceMode ? "selected" : ""}>Off</option><option value="true" ${cfg.maintenanceMode ? "selected" : ""}>On</option></select></div>
        <div class="form-grid-2">
          <div class="form-group"><label>রেফার বোনাস (৳) (সর্বোচ্চ ৫০০)</label><input id="setRefer" type="number" min="0" max="500" required value="${cfg.limits?.referralBonusAmount ?? 15}" /></div>
          <div class="form-group"><label>কাস্টম চ্যালেঞ্জ অ্যাপ কমিশন (%)</label><input id="setChCommPct" type="number" min="0" max="50" required value="${cfg.limits?.customChallengeCommissionPercent ?? 10}" /></div>
        </div>
        <button type="submit" class="btn btn-primary btn-full">সেটিংস সেভ করুন</button>
      </form>
    </div>
  `;

  document.getElementById("admSettingsForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const customChallengeCommissionPercent = Math.min(50, Math.max(0, Number(document.getElementById("setChCommPct").value || 0)));
    const referralBonusAmount = Math.min(500, Math.max(0, Number(document.getElementById("setRefer").value)));

    if (submitBtn) submitBtn.disabled = true;
    try {
      await setDoc(
        doc(db, "app_config", "public"),
        {
          maintenanceMode: document.getElementById("setMaint").value === "true",
          limits: {
            ...state.appConfig.limits,
            customChallengeCommissionPercent,
            referralBonusAmount
          }
        },
        { merge: true }
      );
      showToast("সেটিংস সেভ হয়েছে!", "success");
    } catch (err) {
      showToast("সেটিংস সেভ করতে সমস্যা হয়েছে: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function renderAdminSettingsDailyBonusPage(container) {
  const cfg = state.appConfig || DEFAULT_APP_CONFIG;
  container.innerHTML = `
    <div class="card-surface">
      <h3 class="card-title">ডেইলি বোনাস কন্ট্রোল</h3>
      <p class="row-sub" style="margin-bottom:10px;">হোম স্ক্রিনের <strong>ডেইলি বোনাস</strong> বাটন থেকে প্রতিটি প্লেয়ার প্রতিদিন কত টাকা বোনাস পাবে, কুলডাউন সময় এবং বোনাস চালু/বন্ধ এখান থেকে সেট করুন।</p>
      <form id="admDailyBonusForm" class="stack-form">
        <div class="form-group">
          <label>ডেইলি বোনাস স্ট্যাটাস</label>
          <select id="setDailyEnabled">
            <option value="true" ${cfg.limits?.dailyBonusEnabled !== false ? "selected" : ""}>চালু (On)</option>
            <option value="false" ${cfg.limits?.dailyBonusEnabled === false ? "selected" : ""}>বন্ধ (Off)</option>
          </select>
        </div>
        <div class="form-grid-2">
          <div class="form-group"><label>প্রতিদিন ডেইলি বোনাস (৳) [সর্বোচ্চ ১০০০]</label><input id="setDailyBonusAmt" type="number" min="0" max="1000" required value="${cfg.limits?.dailyBonusAmount ?? 5}" /></div>
          <div class="form-group"><label>কুলডাউন সময় (ঘণ্টা)</label><input id="setDailyCooldownHrs" type="number" min="1" max="48" required value="${cfg.limits?.dailyBonusCooldownHours ?? 20}" /></div>
        </div>
        <button type="submit" class="btn btn-primary btn-full">ডেইলি বোনাস সেভ করুন</button>
      </form>
    </div>
  `;

  document.getElementById("admDailyBonusForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const dailyBonusEnabled = document.getElementById("setDailyEnabled").value === "true";
    const dailyBonusAmount = Math.min(1000, Math.max(0, Number(document.getElementById("setDailyBonusAmt").value)));
    const dailyBonusCooldownHours = Math.min(48, Math.max(1, Math.round(Number(document.getElementById("setDailyCooldownHrs").value || 20))));
    if (!Number.isFinite(dailyBonusAmount) || dailyBonusAmount < 0 || dailyBonusAmount > 1000) {
      return showToast("ডেইলি বোনাস ৳০ থেকে ৳১০০০-এর মধ্যে দিন।", "warning");
    }
    if (submitBtn) submitBtn.disabled = true;
    try {
      await setDoc(
        doc(db, "app_config", "public"),
        {
          limits: {
            ...state.appConfig.limits,
            dailyBonusEnabled,
            dailyBonusAmount,
            dailyBonusCooldownHours
          }
        },
        { merge: true }
      );
      showToast(`ডেইলি বোনাস সেভ হয়েছে (৳${dailyBonusAmount} / ${dailyBonusCooldownHours} ঘণ্টা)!`, "success");
    } catch (err) {
      showToast("ডেইলি বোনাস সেভ করতে সমস্যা হয়েছে: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function renderAdminSettingsSpinPage(container) {
  const cfg = state.appConfig || DEFAULT_APP_CONFIG;
  const spinRewards = Array.isArray(cfg.spinRewards) && cfg.spinRewards.length >= 2
    ? cfg.spinRewards
    : DEFAULT_APP_CONFIG.spinRewards;

  container.innerHTML = `
    <div class="card-surface">
      <h3 class="card-title">ডেইলি লাকি স্পিন বোর্ড ও গোপন উইনিং চান্স (%)</h3>
      <p class="row-sub" style="margin-bottom:10px;">বোর্ডে কোন ঘরে কত টাকা লেখা থাকবে এবং সেটি পড়ার সম্ভাবনা কত % তা এখান থেকে সেট করুন। এই <strong>% (চান্স)</strong> ইউজারদের কাছে সম্পূর্ণ গোপন থাকবে—ইউজাররা শুধু টাকার অঙ্ক দেখবে।</p>
      <form id="admSpinConfigForm" class="stack-form">
        <div id="admSpinRows"></div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
          <span id="admSpinTotalPct" class="row-sub" style="font-weight:700;color:var(--accent-amber);">মোট চান্স: 100%</span>
          <button type="button" id="admAddSpinSliceBtn" class="btn btn-outline btn-xs">+ নতুন স্লাইস যোগ করুন</button>
        </div>
        <button type="submit" class="btn btn-primary btn-full">স্পিন বোর্ড সেভ করুন</button>
      </form>
    </div>
  `;

  const draftSlices = spinRewards.map((r, i) => ({
    id: r.id || `sp_${i + 1}`,
    label: r.label || `৳${Number(r.amount || 0)}`,
    amount: Number(r.amount || 0),
    chance: Number(r.chance ?? 0)
  }));

  const updateSpinTotalHint = () => {
    const total = draftSlices.reduce((sum, s) => sum + Math.max(0, Number(s.chance || 0)), 0);
    const el = document.getElementById("admSpinTotalPct");
    if (el) {
      el.textContent = `মোট চান্স: ${Number(total.toFixed(2))}% ${Math.abs(total - 100) < 0.01 ? "(নিখুঁত ১০০%)" : "(সিস্টেম অনুপাত অনুযায়ী হিসাব করবে)"}`;
    }
  };

  const renderSpinDraftRows = () => {
    const listEl = document.getElementById("admSpinRows");
    if (!listEl) return;
    listEl.innerHTML = draftSlices
      .map(
        (s, idx) => `
      <div class="adm-spin-row" data-spin-row="${idx}">
        <div class="form-group">
          <label>বোর্ডে লেখা (টাকা)</label>
          <input type="text" class="adm-spin-label" data-idx="${idx}" required value="${esc(s.label)}" placeholder="যেমন: ৳10" />
        </div>
        <div class="form-group">
          <label>পুরস্কার টাকা (৳)</label>
          <input type="number" class="adm-spin-amt" data-idx="${idx}" min="0" max="1000" required value="${Number(s.amount || 0)}" />
        </div>
        <div class="form-group">
          <label>চান্স (%)</label>
          <input type="number" class="adm-spin-chance" data-idx="${idx}" min="0" max="100" step="0.5" required value="${Number(s.chance ?? 0)}" />
        </div>
        <button type="button" class="btn btn-danger btn-xs adm-spin-del" data-idx="${idx}" ${draftSlices.length <= 2 ? "disabled" : ""}>বাদ</button>
      </div>`
      )
      .join("");
    updateSpinTotalHint();
  };

  renderSpinDraftRows();

  document.getElementById("admSpinRows")?.addEventListener("input", (e) => {
    const idx = Number(e.target.dataset.idx);
    if (Number.isNaN(idx) || !draftSlices[idx]) return;
    if (e.target.classList.contains("adm-spin-label")) {
      draftSlices[idx].label = e.target.value;
    } else if (e.target.classList.contains("adm-spin-amt")) {
      draftSlices[idx].amount = Number(e.target.value || 0);
    } else if (e.target.classList.contains("adm-spin-chance")) {
      draftSlices[idx].chance = Number(e.target.value || 0);
      updateSpinTotalHint();
    }
  });

  document.getElementById("admSpinRows")?.addEventListener("click", (e) => {
    const delBtn = e.target.closest(".adm-spin-del");
    if (!delBtn || draftSlices.length <= 2) return;
    const idx = Number(delBtn.dataset.idx);
    draftSlices.splice(idx, 1);
    renderSpinDraftRows();
  });

  document.getElementById("admAddSpinSliceBtn")?.addEventListener("click", () => {
    if (draftSlices.length >= 16) return showToast("সর্বোচ্চ ১৬টি স্লাইস রাখা যাবে।", "warning");
    draftSlices.push({ id: `sp_${Date.now()}`, label: "৳5", amount: 5, chance: 10 });
    renderSpinDraftRows();
  });

  document.getElementById("admSpinConfigForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    if (draftSlices.length < 2) return showToast("কমপক্ষে ২টি স্লাইস থাকতে হবে।", "warning");
    const cleaned = draftSlices.map((s, idx) => {
      const amt = Math.min(1000, Math.max(0, Number(s.amount || 0)));
      const chance = Math.min(100, Math.max(0, Number(s.chance || 0)));
      const label = String(s.label || "").trim() || `৳${amt}`;
      return { id: s.id || `sp_${idx + 1}`, label, amount: amt, chance };
    });
    const totalChance = cleaned.reduce((sum, s) => sum + s.chance, 0);
    if (totalChance <= 0) {
      return showToast("কমপক্ষে একটি স্লাইসে ০%-এর বেশি চান্স দিতে হবে।", "warning");
    }
    if (submitBtn) submitBtn.disabled = true;
    try {
      await setDoc(doc(db, "app_config", "public"), { spinRewards: cleaned }, { merge: true });
      showToast("লাকি স্পিন বোর্ড ও গোপন % সেভ হয়েছে!", "success");
    } catch (err) {
      showToast("স্পিন বোর্ড সেভ ব্যর্থ: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function renderAdminSettingsPromoPage(container) {
  container.innerHTML = `
    <div class="card-surface" style="margin-bottom:14px;">
      <h3 class="card-title">নতুন প্রোমো কোড তৈরি করুন</h3>
      <form id="admPromoForm" class="stack-form">
        <div class="form-grid-2">
          <div class="form-group"><label>কোড (যেমন: BOOYAH20)</label><input id="admPrCode" required /></div>
          <div class="form-group"><label>বোনাস (৳)</label><input id="admPrAmt" type="number" required value="20" /></div>
        </div>
        <div class="form-group"><label>সর্বোচ্চ ব্যবহার লিমিট</label><input id="admPrMax" type="number" required value="50" /></div>
        <button type="submit" class="btn btn-primary btn-full">প্রোমো কোড তৈরি করুন</button>
      </form>
    </div>
    <div class="card-surface">
      <h3 class="card-title">বর্তমান প্রোমো কোড তালিকা (${state.promoCodes.length}টি)</h3>
      <div>
        ${
          state.promoCodes.length
            ? state.promoCodes
                .map(
                  (pr) => `
            <div class="history-row" style="margin-bottom:8px;">
              <div><strong>${esc(pr.code)}</strong> · ৳${pr.amount} <p class="row-sub">ব্যবহৃত: ${pr.usedCount}/${pr.maxUses}</p></div>
              <button type="button" class="btn btn-danger btn-xs" data-adm-del-promo="${esc(pr.code)}">ডিলিট</button>
            </div>`
                )
                .join("")
            : `<div class="empty-state">কোনো প্রোমো কোড নেই।</div>`
        }
      </div>
    </div>
  `;

  document.getElementById("admPromoForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const code = document.getElementById("admPrCode").value.trim().toUpperCase();
    const amount = Number(document.getElementById("admPrAmt").value);
    const maxUses = Number(document.getElementById("admPrMax").value);
    if (!/^[A-Z0-9_\-]{2,40}$/.test(code)) {
      return showToast("প্রোমো কোডে শুধু ইংরেজি অক্ষর ও সংখ্যা দিন।", "warning");
    }
    if (!Number.isFinite(amount) || amount < 1 || amount > 500) {
      return showToast("প্রোমো বোনাস ৳১ থেকে ৳৫০০-এর মধ্যে হতে হবে।", "warning");
    }
    if (!Number.isFinite(maxUses) || maxUses < 1) {
      return showToast("সর্বোচ্চ ব্যবহার লিমিট কমপক্ষে ১ হতে হবে।", "warning");
    }
    if (submitBtn) submitBtn.disabled = true;
    try {
      await setDoc(doc(db, "promo_codes", code), {
        code,
        amount,
        maxUses,
        usedCount: 0,
        active: true,
        createdAt: serverTimestamp()
      });
      e.target.reset();
      showToast("প্রোমো কোড তৈরি হয়েছে!", "success");
      renderAdminView(true);
    } catch (err) {
      showToast("প্রোমো কোড তৈরি করতে সমস্যা: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function renderAdminSettingsPasscodePage(container) {
  if (!state.isSuperAdmin) {
    container.innerHTML = `<div class="empty-state">শুধুমাত্র ফুল কন্ট্রোল বা সুপার অ্যাডমিন পাসকোড পরিবর্তন করতে পারবেন।</div>`;
    return;
  }
  const usingRootPass = isActiveRootOwner(state.user);
  container.innerHTML = `
    <div class="card-surface">
      <h3 class="card-title">অ্যাডমিন পাসকোড পরিবর্তন</h3>
      <p class="card-desc">${usingRootPass ? "অ্যাডমিন প্যানেলে প্রবেশের জন্য নতুন পাসকোড সেট করুন।" : "আপনার নিজস্ব অ্যাডমিন অ্যাকাউন্টে প্রবেশের নতুন পাসওয়ার্ড সেট করুন।"}</p>
      <form id="admPassChangeForm" class="stack-form">
        <div class="form-group">
          <label for="admNewPassInput">নতুন পাসওয়ার্ড / পাসকোড (কমপক্ষে ৪ অক্ষর)</label>
          <input id="admNewPassInput" type="password" required minlength="4" maxlength="32" placeholder="নতুন পাসওয়ার্ড লিখুন" />
        </div>
        <button type="submit" class="btn btn-primary btn-full">পাসকোড পরিবর্তন করুন</button>
      </form>
    </div>
  `;

  document.getElementById("admPassChangeForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const passcode = document.getElementById("admNewPassInput").value.trim();
    if (passcode.length < 4 || passcode.length > 32) {
      return showToast("পাসওয়ার্ড কমপক্ষে ৪ থেকে সর্বোচ্চ ৩২ অক্ষরের দিন।", "warning");
    }
    if (submitBtn) submitBtn.disabled = true;
    try {
      if (usingRootPass) {
        await setDoc(doc(db, "admin_secrets", "config"), { passcode, updatedAt: serverTimestamp() });
        state.adminPasscode = passcode;
      } else {
        const myEmail = normalizeAdminEmailKey(state.user?.email || "");
        const passSalt = generateRolePassSalt();
        const passHash = await hashRolePasscode(passcode, passSalt);
        await updateDoc(doc(db, "admin_roles", myEmail), {
          passSalt,
          passHash,
          updatedAtMs: Date.now(),
          updatedBy: myEmail,
          updatedAt: serverTimestamp()
        });
        state.unlockedPassHash = passHash;
      }
      e.target.reset();
      showToast("অ্যাডমিন পাসকোড আপডেট হয়েছে!", "success");
    } catch (err) {
      showToast("পাসকোড আপডেট ব্যর্থ হয়েছে: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

let pendingDeleteAdminEmail = "";

function refreshAdminRolesListDom() {
  const listWrap = document.getElementById("admRolesListWrap");
  const countEl = document.getElementById("admRolesTotalBadge");
  if (!listWrap) return;

  const roles = Array.isArray(state.adminRoles) ? state.adminRoles : [];
  const rootEmailKey = normalizeAdminEmailKey(BRAND_CONFIG.adminEmail);
  const myEmailKey = normalizeAdminEmailKey(state.user?.email || "");
  const rootManagedInRoles = roles.some((r) => normalizeAdminEmailKey(r.email) === rootEmailKey);
  const showBootstrappedRootCard = !state.rootRevoked && !rootManagedInRoles;
  const totalCount = roles.length + (showBootstrappedRootCard ? 1 : 0);
  const activeCount = roles.filter((r) => r.active === true).length + (showBootstrappedRootCard ? 1 : 0);

  if (countEl) {
    countEl.textContent = `মোট ${totalCount}টি · সক্রিয় ${activeCount}টি`;
  }

  if (!totalCount) {
    listWrap.innerHTML = `
      <div class="empty-state">
        এখনো কোনো অ্যাডমিন ইমেইল যুক্ত করা হয়নি। উপরে ইমেইল, পাসওয়ার্ড ও পারমিশন টিক দিয়ে সেভ করুন।
      </div>`;
    return;
  }

  const rootCardHtml = showBootstrappedRootCard
    ? (() => {
        const isSelf = myEmailKey === rootEmailKey;
        const isConfirmingRootDel = !isSelf && pendingDeleteAdminEmail === rootEmailKey;
        return `
        <div class="adm-role-card adm-role-card-full" data-adm-role-card="${esc(rootEmailKey)}">
          <div class="adm-role-head">
            <div class="adm-role-identity">
              <strong class="adm-role-email" data-i18n-skip="true">${esc(rootEmailKey)}</strong>
              <span class="adm-role-note">প্রাথমিক সুপার অ্যাডমিন (Root)${isSelf ? " · আপনি" : ""}</span>
            </div>
            <span class="status-label status-approved">ACTIVE</span>
          </div>
          <div class="adm-role-chips">
            <span class="adm-role-chip is-full">👑 ফুল অ্যাডমিন কন্ট্রোল (সকল পারমিশন)</span>
          </div>
          <div class="admin-btn-row" style="margin-top:10px;align-items:center;">
            <button type="button" class="btn btn-sky btn-xs" data-adm-root-edit="1">অ্যাক্সেস এডিট</button>
            ${
              isSelf
                ? `<span class="adm-role-self-lock">🔒 নিজের অ্যাক্সেস (ডিলিট/বন্ধ সুরক্ষিত)</span>`
                : `
              <button type="button" class="btn btn-outline btn-xs" data-adm-root-pause="1">অ্যাক্সেস বন্ধ</button>
              <button type="button" class="btn ${isConfirmingRootDel ? "btn-danger" : "btn-danger-outline"} btn-xs" data-adm-root-delete="1">${isConfirmingRootDel ? "নিশ্চিত মুছে ফেলুন?" : "মুছে ফেলুন"}</button>
            `
            }
          </div>
        </div>
      `;
      })()
    : "";

  const rolesHtml = roles
    .map((role) => {
      const granted = getDelegatedGrantedList(role);
      const isActive = role.active === true;
      const hasFull = granted.includes("admin_control");
      const hasPass = Boolean(role.passHash && role.passSalt);
      const isSelf = myEmailKey === normalizeAdminEmailKey(role.email);
      const isConfirmingDel = !isSelf && pendingDeleteAdminEmail === role.email;
      const chipsHtml = granted
        .map((k) => {
          const meta = ADMIN_PERMISSION_META[k];
          return `<span class="adm-role-chip ${k === "admin_control" ? "is-full" : ""}">${meta ? `${meta.icon} ` : ""}${esc(meta?.label || k)}</span>`;
        })
        .join("");
      return `
        <div class="adm-role-card ${isActive ? "" : "is-paused"} ${hasFull ? "adm-role-card-full" : ""}" data-adm-role-card="${esc(role.email)}">
          <div class="adm-role-head">
            <div class="adm-role-identity">
              <strong class="adm-role-email" data-i18n-skip="true">${esc(role.email)}</strong>
              ${
                role.note || isSelf
                  ? `<span class="adm-role-note">${esc(role.note || "অ্যাডমিন")}${isSelf ? " · আপনি" : ""}</span>`
                  : ""
              }
            </div>
            <span class="status-label ${isActive ? "status-approved" : "status-rejected"}">${isActive ? "ACTIVE" : "PAUSED"}</span>
          </div>
          <div class="adm-role-chips">
            ${hasPass ? "" : `<span class="adm-role-chip is-warn">⚠️ পাসওয়ার্ড সেট করা নেই</span>`}
            ${chipsHtml || `<span class="row-sub">কোনো পারমিশন নেই</span>`}
          </div>
          <div class="admin-btn-row" style="margin-top:10px;align-items:center;">
            <button type="button" class="btn btn-sky btn-xs" data-adm-role-edit="${esc(role.email)}">অ্যাক্সেস এডিট</button>
            ${
              isSelf
                ? `<span class="adm-role-self-lock">🔒 নিজের অ্যাক্সেস (ডিলিট/বন্ধ সুরক্ষিত)</span>`
                : `
              <button type="button" class="btn ${isActive ? "btn-outline" : "btn-emerald"} btn-xs" data-adm-role-toggle="${esc(role.email)}">${isActive ? "অ্যাক্সেস বন্ধ" : "অ্যাক্সেস চালু"}</button>
              <button type="button" class="btn ${isConfirmingDel ? "btn-danger" : "btn-danger-outline"} btn-xs" data-adm-role-delete="${esc(role.email)}">${isConfirmingDel ? "নিশ্চিত মুছে ফেলুন?" : "মুছে ফেলুন"}</button>
            `
            }
          </div>
        </div>
      `;
    })
    .join("");

  listWrap.innerHTML = rootCardHtml + rolesHtml;
}

function renderAdminAccessPage(container) {
  if (!state.isSuperAdmin) {
    container.innerHTML = `<div class="empty-state">শুধুমাত্র ফুল কন্ট্রোল বা সুপার অ্যাডমিন এই পেজটি ব্যবহার করতে পারবেন।</div>`;
    return;
  }

  pendingDeleteAdminEmail = "";

  const groupsHtml = ADMIN_PERMISSION_GROUPS.map((grp) => {
    const isFullGrp = grp.id === "full_control";
    const itemsHtml = grp.items
      .map(
        (it) => `
      <label class="adm-perm-check ${isFullGrp ? "is-full-control" : ""}">
        <input type="checkbox" class="adm-perm-cb" value="${esc(it.key)}" />
        <span class="adm-perm-check-body">
          <span class="adm-perm-check-title">${it.icon} ${esc(it.label)}</span>
          <span class="adm-perm-check-desc">${esc(it.desc)}</span>
        </span>
      </label>
    `
      )
      .join("");
    return `
      <div class="adm-perm-group">
        <div class="adm-perm-group-title">${esc(grp.title)}</div>
        <div class="adm-perm-grid ${isFullGrp ? "adm-perm-grid-single" : ""}">${itemsHtml}</div>
      </div>
    `;
  }).join("");

  container.innerHTML = `
    <div class="card-surface" style="margin-bottom:14px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
        <h3 class="card-title" id="admRoleFormHeading" style="margin:0;">নতুন অ্যাডমিন অ্যাক্সেস দিন</h3>
        <button type="button" id="admRoleCancelEditBtn" class="btn btn-outline btn-xs hidden">এডিট বাতিল</button>
      </div>
      <p class="card-desc">যাকে অ্যাডমিন অ্যাক্সেস দেবেন তার ভেরিফায়েড Gmail ঠিকানা, লগইন পাসওয়ার্ড এবং নিচের প্রতিটি অপশনের পাশে টিক মার্ক দিয়ে সেভ করুন। <strong>অ্যাডমিন কন্ট্রোল</strong> টিক দিলে সে অন্য যেকোনো অ্যাডমিন এডিট/ডিলিট করতে পারবে (তবে নিরাপত্তার কারণে কেউই নিজের অ্যাক্সেস নিজে বন্ধ বা ডিলিট করতে পারবে না)।</p>
      <form id="admRoleForm" class="stack-form">
        <div class="form-group">
          <label for="admRoleEmailInput">অ্যাডমিনের ইমেইল (Gmail)</label>
          <input id="admRoleEmailInput" type="email" required maxlength="160" autocomplete="off" placeholder="example@gmail.com" />
        </div>
        <div class="form-group">
          <label for="admRolePasscodeInput" id="admRolePassLabel">অ্যাডমিন প্যানেল পাসওয়ার্ড *</label>
          <div class="adm-pass-input-wrap">
            <input id="admRolePasscodeInput" type="password" minlength="4" maxlength="32" autocomplete="new-password" placeholder="কমপক্ষে ৪ অক্ষরের পাসওয়ার্ড দিন" />
            <button type="button" id="admRoleTogglePassVisBtn" class="btn btn-outline btn-xs">দেখুন</button>
          </div>
          <span id="admRolePassHint" class="row-sub" style="margin-top:4px;display:block;">এই পাসওয়ার্ড দিয়েই সে অ্যাডমিন প্যানেলে লগইন করতে পারবে।</span>
        </div>
        <div class="form-group">
          <label for="admRoleNoteInput">পরিচিতি বা পদের নাম (ঐচ্ছিক)</label>
          <input id="admRoleNoteInput" type="text" maxlength="60" placeholder="যেমন: ম্যাচ মডারেটর / পেমেন্ট অ্যাডমিন" />
        </div>
        <label class="adm-role-active-row">
          <input type="checkbox" id="admRoleActiveToggle" checked />
          <span>অ্যাক্সেস এখনই চালু (Active) রাখুন</span>
        </label>

        <div class="adm-perm-toolbar">
          <span id="admRoleSelectedCount" class="adm-perm-count">০ / ${ADMIN_ALL_PERMISSION_KEYS.length} সিলেক্টেড</span>
          <div class="admin-btn-row" style="margin:0;">
            <button type="button" id="admRoleSelectAllBtn" class="btn btn-outline btn-xs">সব টিক দিন</button>
            <button type="button" id="admRoleClearAllBtn" class="btn btn-outline btn-xs">সব আনচেক</button>
          </div>
        </div>

        ${groupsHtml}

        <button type="submit" id="admRoleSubmitBtn" class="btn btn-primary btn-full">অ্যাক্সেস সেভ ও চালু করুন</button>
      </form>
    </div>

    <div class="card-surface">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
        <h3 class="card-title" style="margin:0;">অনুমোদিত অ্যাডমিন তালিকা</h3>
        <span id="admRolesTotalBadge" class="row-sub"></span>
      </div>
      <div id="admRolesListWrap"></div>
    </div>
  `;

  refreshAdminRolesListDom();

  const emailInput = document.getElementById("admRoleEmailInput");
  const passInput = document.getElementById("admRolePasscodeInput");
  const passVisBtn = document.getElementById("admRoleTogglePassVisBtn");
  const passHint = document.getElementById("admRolePassHint");
  const noteInput = document.getElementById("admRoleNoteInput");
  const activeToggle = document.getElementById("admRoleActiveToggle");
  const countBadge = document.getElementById("admRoleSelectedCount");
  const formHeading = document.getElementById("admRoleFormHeading");
  const submitBtn = document.getElementById("admRoleSubmitBtn");
  const cancelEditBtn = document.getElementById("admRoleCancelEditBtn");
  const checkboxes = () => [...container.querySelectorAll(".adm-perm-cb")];
  let editingTargetEmail = "";

  const syncSelectedCount = () => {
    const checked = checkboxes().filter((cb) => cb.checked).length;
    if (countBadge) {
      countBadge.textContent = `${checked} / ${ADMIN_ALL_PERMISSION_KEYS.length} সিলেক্টেড`;
    }
  };

  const syncSelfFormProtection = () => {
    const myEmailKey = normalizeAdminEmailKey(state.user?.email || "");
    const typedKey = normalizeAdminEmailKey(emailInput?.value || editingTargetEmail || "");
    const isSelfTarget = Boolean(myEmailKey && typedKey && typedKey === myEmailKey);
    const adminControlCb = checkboxes().find((cb) => cb.value === "admin_control");
    if (activeToggle) {
      if (isSelfTarget) activeToggle.checked = true;
      activeToggle.disabled = isSelfTarget;
    }
    if (adminControlCb) {
      if (isSelfTarget) adminControlCb.checked = true;
      adminControlCb.disabled = isSelfTarget;
    }
    syncSelectedCount();
  };

  const resetRoleFormMode = () => {
    editingTargetEmail = "";
    document.getElementById("admRoleForm")?.reset();
    if (activeToggle) {
      activeToggle.checked = true;
      activeToggle.disabled = false;
    }
    checkboxes().forEach((cb) => {
      cb.checked = false;
      cb.disabled = false;
    });
    if (emailInput) emailInput.readOnly = false;
    if (passInput) {
      passInput.value = "";
      passInput.type = "password";
      passInput.placeholder = "কমপক্ষে ৪ অক্ষরের পাসওয়ার্ড দিন";
    }
    if (passVisBtn) passVisBtn.textContent = "দেখুন";
    if (passHint) passHint.textContent = "এই পাসওয়ার্ড দিয়েই সে অ্যাডমিন প্যানেলে লগইন করতে পারবে।";
    if (formHeading) formHeading.textContent = "নতুন অ্যাডমিন অ্যাক্সেস দিন";
    if (submitBtn) submitBtn.textContent = "অ্যাক্সেস সেভ ও চালু করুন";
    cancelEditBtn?.classList.add("hidden");
    syncSelectedCount();
  };

  emailInput?.addEventListener("input", syncSelfFormProtection);

  passVisBtn?.addEventListener("click", () => {
    if (!passInput) return;
    const isHidden = passInput.type === "password";
    passInput.type = isHidden ? "text" : "password";
    passVisBtn.textContent = isHidden ? "লুকান" : "দেখুন";
  });

  container.addEventListener("change", (ev) => {
    if (ev.target.classList?.contains("adm-perm-cb")) {
      if (ev.target.value === "admin_control" && ev.target.checked) {
        checkboxes().forEach((cb) => {
          cb.checked = true;
        });
      }
      syncSelfFormProtection();
    }
  });

  document.getElementById("admRoleSelectAllBtn")?.addEventListener("click", () => {
    checkboxes().forEach((cb) => {
      cb.checked = true;
    });
    syncSelfFormProtection();
  });

  document.getElementById("admRoleClearAllBtn")?.addEventListener("click", () => {
    checkboxes().forEach((cb) => {
      if (!cb.disabled) cb.checked = false;
    });
    syncSelfFormProtection();
  });

  cancelEditBtn?.addEventListener("click", resetRoleFormMode);

  document.getElementById("admRoleForm")?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const emailKey = normalizeAdminEmailKey(emailInput?.value || "");
    const rawPass = String(passInput?.value || "").trim();
    const note = String(noteInput?.value || "").trim().slice(0, 60);
    const active = Boolean(activeToggle?.checked);
    const emailRegex = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
    const rootEmailKey = normalizeAdminEmailKey(BRAND_CONFIG.adminEmail);
    const myEmailKey = normalizeAdminEmailKey(state.user?.email || "");

    if (!emailRegex.test(emailKey)) {
      return showToast("সঠিক ইমেইল ঠিকানা লিখুন (যেমন: example@gmail.com)।", "warning");
    }

    const grantedList = checkboxes()
      .filter((cb) => cb.checked && ADMIN_ALL_PERMISSION_KEYS.includes(cb.value))
      .map((cb) => cb.value);

    if (!grantedList.length) {
      return showToast("কমপক্ষে ১টি অ্যাডমিন সেকশনের পাশে টিক মার্ক দিন।", "warning");
    }

    const existing = (state.adminRoles || []).find((r) => normalizeAdminEmailKey(r.email) === emailKey);
    const isConvertingBootstrappedRoot = emailKey === rootEmailKey && !existing && !state.rootRevoked;
    const hasExistingPass = Boolean(existing?.passHash && existing?.passSalt);

    if (rawPass && (rawPass.length < 4 || rawPass.length > 32)) {
      return showToast("অ্যাডমিন পাসওয়ার্ড ৪ থেকে ৩২ অক্ষরের মধ্যে দিন।", "warning");
    }
    if (!rawPass && !hasExistingPass && !isConvertingBootstrappedRoot) {
      return showToast("অ্যাডমিন প্যানেল লগইনের জন্য একটি পাসওয়ার্ড সেট করুন (কমপক্ষে ৪ অক্ষর)।", "warning");
    }

    // Strict self-protection: never let any admin pause themselves or strip their own Admin Control
    if (emailKey === myEmailKey && (!active || !grantedList.includes("admin_control"))) {
      return showToast("নিরাপত্তার কারণে নিজের অ্যাডমিন অ্যাক্সেস বন্ধ বা অ্যাডমিন কন্ট্রোল সরানো যাবে না।", "warning");
    }

    const permissions = {};
    grantedList.forEach((k) => {
      permissions[k] = true;
    });

    const nowMs = Date.now();
    if (submitBtn) submitBtn.disabled = true;
    try {
      let passSalt = existing?.passSalt || "";
      let passHash = existing?.passHash || "";
      if (rawPass) {
        passSalt = generateRolePassSalt();
        passHash = await hashRolePasscode(rawPass, passSalt);
      } else if (isConvertingBootstrappedRoot) {
        passSalt = generateRolePassSalt();
        passHash = await hashRolePasscode(state.adminPasscode || "2026", passSalt);
      }

      const payload = {
        email: emailKey,
        note: note || (emailKey === rootEmailKey && isConvertingBootstrappedRoot ? "প্রাথমিক সুপার অ্যাডমিন" : ""),
        active,
        permissions,
        grantedList,
        passSalt,
        passHash,
        createdAtMs: Number(existing?.createdAtMs || nowMs),
        updatedAtMs: nowMs,
        updatedBy: myEmailKey || rootEmailKey,
        createdAt: existing?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp()
      };

      if (emailKey === rootEmailKey) {
        const batch = writeBatch(db);
        batch.set(doc(db, "admin_secrets", "root_status"), {
          rootRevoked: true,
          updatedAtMs: nowMs,
          updatedBy: myEmailKey || rootEmailKey,
          updatedAt: serverTimestamp()
        });
        batch.set(doc(db, "admin_roles", emailKey), payload);
        await batch.commit();
      } else {
        await setDoc(doc(db, "admin_roles", emailKey), payload);
      }

      showToast(existing || editingTargetEmail ? `${emailKey}-এর অ্যাক্সেস আপডেট হয়েছে!` : `${emailKey}-কে পাসওয়ার্ডসহ অ্যাডমিন অ্যাক্সেস দেওয়া হয়েছে!`, "success");
      resetRoleFormMode();
    } catch (err) {
      showToast("অ্যাক্সেস সেভ ব্যর্থ: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  document.getElementById("admRolesListWrap")?.addEventListener("click", async (ev) => {
    const rootEmailKey = normalizeAdminEmailKey(BRAND_CONFIG.adminEmail);
    const myEmailKey = normalizeAdminEmailKey(state.user?.email || "");

    const rootEditBtn = ev.target.closest("[data-adm-root-edit]");
    if (rootEditBtn) {
      pendingDeleteAdminEmail = "";
      editingTargetEmail = rootEmailKey;
      if (emailInput) {
        emailInput.value = rootEmailKey;
        emailInput.readOnly = true;
      }
      if (passInput) {
        passInput.value = "";
        passInput.placeholder = "নতুন পাসওয়ার্ড (খালি রাখলে আগেরটি থাকবে)";
      }
      if (passHint) {
        passHint.textContent = "নতুন পাসওয়ার্ড দিলে সেভ হবে; খালি রাখলে আগের পাসকোডই বহাল থাকবে।";
      }
      if (noteInput) noteInput.value = "প্রাথমিক সুপার অ্যাডমিন";
      if (activeToggle) activeToggle.checked = true;
      checkboxes().forEach((cb) => {
        cb.checked = true;
      });
      if (formHeading) formHeading.textContent = `অ্যাক্সেস এডিট: ${rootEmailKey}`;
      if (submitBtn) submitBtn.textContent = "পরিবর্তন সেভ করুন";
      cancelEditBtn?.classList.remove("hidden");
      syncSelfFormProtection();
      container.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }

    const rootPauseBtn = ev.target.closest("[data-adm-root-pause]");
    if (rootPauseBtn) {
      if (myEmailKey === rootEmailKey) {
        return showToast("নিরাপত্তার কারণে নিজের অ্যাডমিন অ্যাক্সেস নিজে বন্ধ করা যাবে না।", "warning");
      }
      rootPauseBtn.disabled = true;
      try {
        const nowMs = Date.now();
        const passSalt = generateRolePassSalt();
        const passHash = await hashRolePasscode(state.adminPasscode || "2026", passSalt);
        const allPerms = {};
        ADMIN_ALL_PERMISSION_KEYS.forEach((k) => {
          allPerms[k] = true;
        });
        const batch = writeBatch(db);
        batch.set(doc(db, "admin_secrets", "root_status"), {
          rootRevoked: true,
          updatedAtMs: nowMs,
          updatedBy: myEmailKey || rootEmailKey,
          updatedAt: serverTimestamp()
        });
        batch.set(doc(db, "admin_roles", rootEmailKey), {
          email: rootEmailKey,
          note: "প্রাথমিক সুপার অ্যাডমিন",
          active: false,
          permissions: allPerms,
          grantedList: [...ADMIN_ALL_PERMISSION_KEYS],
          passSalt,
          passHash,
          createdAtMs: nowMs,
          updatedAtMs: nowMs,
          updatedBy: myEmailKey || rootEmailKey,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        await batch.commit();
        showToast(`${rootEmailKey}-এর অ্যাক্সেস বন্ধ করা হয়েছে।`, "info");
      } catch (err) {
        rootPauseBtn.disabled = false;
        showToast("স্ট্যাটাস পরিবর্তন ব্যর্থ: " + (err.message || ""), "error");
      }
      return;
    }

    const rootDelBtn = ev.target.closest("[data-adm-root-delete]");
    if (rootDelBtn) {
      if (myEmailKey === rootEmailKey) {
        return showToast("নিরাপত্তার কারণে নিজের অ্যাডমিন অ্যাক্সেস নিজে ডিলিট করা যাবে না।", "warning");
      }
      if (pendingDeleteAdminEmail !== rootEmailKey) {
        pendingDeleteAdminEmail = rootEmailKey;
        refreshAdminRolesListDom();
        showToast("নিশ্চিত করতে আবার 'নিশ্চিত মুছে ফেলুন?' বাটনে চাপ দিন।", "warning");
        return;
      }
      rootDelBtn.disabled = true;
      try {
        const nowMs = Date.now();
        const batch = writeBatch(db);
        batch.set(doc(db, "admin_secrets", "root_status"), {
          rootRevoked: true,
          updatedAtMs: nowMs,
          updatedBy: myEmailKey,
          updatedAt: serverTimestamp()
        });
        batch.delete(doc(db, "admin_roles", rootEmailKey));
        await batch.commit();
        pendingDeleteAdminEmail = "";
        if (emailInput?.readOnly && normalizeAdminEmailKey(emailInput.value) === rootEmailKey) {
          resetRoleFormMode();
        }
        showToast(`${rootEmailKey}-এর অ্যাডমিন অ্যাক্সেস সম্পূর্ণ মুছে ফেলা হয়েছে!`, "info");
      } catch (err) {
        rootDelBtn.disabled = false;
        showToast("মুছে ফেলতে সমস্যা হয়েছে: " + (err.message || ""), "error");
      }
      return;
    }

    const editBtn = ev.target.closest("[data-adm-role-edit]");
    if (editBtn) {
      const emailKey = editBtn.dataset.admRoleEdit;
      const role = (state.adminRoles || []).find((r) => r.email === emailKey);
      if (!role) return;
      pendingDeleteAdminEmail = "";
      editingTargetEmail = role.email;
      if (emailInput) {
        emailInput.value = role.email;
        emailInput.readOnly = true;
      }
      if (passInput) {
        passInput.value = "";
        passInput.placeholder = role.passHash ? "নতুন পাসওয়ার্ড (খালি রাখলে আগেরটি থাকবে)" : "নতুন পাসওয়ার্ড দিন (কমপক্ষে ৪ অক্ষর)";
      }
      if (passHint) {
        passHint.textContent = role.passHash
          ? "পাসওয়ার্ড পরিবর্তন করতে চাইলে নতুন লিখুন; আগেরটি রাখতে খালি রাখুন।"
          : "এই ইমেইলের জন্য এখনো পাসওয়ার্ড সেট করা নেই—নতুন পাসওয়ার্ড সেট করুন।";
      }
      if (noteInput) noteInput.value = role.note || "";
      if (activeToggle) activeToggle.checked = role.active === true;
      const grantedSet = new Set(getDelegatedGrantedList(role));
      checkboxes().forEach((cb) => {
        cb.checked = grantedSet.has(cb.value);
      });
      if (formHeading) formHeading.textContent = `অ্যাক্সেস এডিট: ${role.email}`;
      if (submitBtn) submitBtn.textContent = "পরিবর্তন সেভ করুন";
      cancelEditBtn?.classList.remove("hidden");
      syncSelfFormProtection();
      container.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }

    const toggleBtn = ev.target.closest("[data-adm-role-toggle]");
    if (toggleBtn) {
      const emailKey = toggleBtn.dataset.admRoleToggle;
      const role = (state.adminRoles || []).find((r) => r.email === emailKey);
      if (!role) return;
      const nextActive = role.active !== true;
      if (!nextActive && normalizeAdminEmailKey(emailKey) === myEmailKey) {
        return showToast("নিরাপত্তার কারণে নিজের অ্যাডমিন অ্যাক্সেস নিজে বন্ধ করা যাবে না।", "warning");
      }
      toggleBtn.disabled = true;
      try {
        await updateDoc(doc(db, "admin_roles", emailKey), {
          active: nextActive,
          updatedAtMs: Date.now(),
          updatedBy: myEmailKey || rootEmailKey,
          updatedAt: serverTimestamp()
        });
        showToast(nextActive ? `${emailKey}-এর অ্যাক্সেস চালু করা হয়েছে।` : `${emailKey}-এর অ্যাক্সেস বন্ধ করা হয়েছে।`, "info");
      } catch (err) {
        toggleBtn.disabled = false;
        showToast("স্ট্যাটাস পরিবর্তন ব্যর্থ: " + (err.message || ""), "error");
      }
      return;
    }

    const delBtn = ev.target.closest("[data-adm-role-delete]");
    if (delBtn) {
      const emailKey = delBtn.dataset.admRoleDelete;
      if (!emailKey) return;
      if (normalizeAdminEmailKey(emailKey) === myEmailKey) {
        return showToast("নিরাপত্তার কারণে নিজের অ্যাডমিন অ্যাক্সেস নিজে ডিলিট করা যাবে না।", "warning");
      }
      if (pendingDeleteAdminEmail !== emailKey) {
        pendingDeleteAdminEmail = emailKey;
        refreshAdminRolesListDom();
        showToast("নিশ্চিত করতে আবার 'নিশ্চিত মুছে ফেলুন?' বাটনে চাপ দিন।", "warning");
        return;
      }
      delBtn.disabled = true;
      try {
        if (normalizeAdminEmailKey(emailKey) === rootEmailKey) {
          const batch = writeBatch(db);
          batch.set(doc(db, "admin_secrets", "root_status"), {
            rootRevoked: true,
            updatedAtMs: Date.now(),
            updatedBy: myEmailKey,
            updatedAt: serverTimestamp()
          });
          batch.delete(doc(db, "admin_roles", emailKey));
          await batch.commit();
        } else {
          await deleteDoc(doc(db, "admin_roles", emailKey));
        }
        pendingDeleteAdminEmail = "";
        if (emailInput?.readOnly && normalizeAdminEmailKey(emailInput.value) === emailKey) {
          resetRoleFormMode();
        }
        showToast(`${emailKey}-এর অ্যাডমিন অ্যাক্সেস সম্পূর্ণ মুছে ফেলা হয়েছে!`, "info");
      } catch (err) {
        delBtn.disabled = false;
        showToast("মুছে ফেলতে সমস্যা হয়েছে: " + (err.message || ""), "error");
      }
    }
  });
}

function renderAdminUsers(container) {
  const totalUsers = state.adminUsers.length;
  const bannedUsers = state.adminUsers.filter((u) => u.banned).length;
  const activeUsers = Math.max(0, totalUsers - bannedUsers);

  container.innerHTML = `
    <div class="admin-kpi-grid" style="margin-bottom:12px;">
      <div class="admin-kpi-card"><span>মোট নিবন্ধিত আইডি</span><strong class="tabular">${totalUsers} জন</strong></div>
      <div class="admin-kpi-card"><span>সক্রিয় / ব্যানড</span><strong class="tabular">${activeUsers} / ${bannedUsers}</strong></div>
    </div>
    <div class="form-group" style="margin-bottom:8px;">
      <input id="admUserSearch" type="search" placeholder="নাম, Numeric ID, ইমেইল বা IGN দিয়ে খুঁজুন..." />
    </div>
    <p id="admUsersCountHint" class="row-sub" style="margin-bottom:10px;">মোট ${totalUsers} জন ইউজার নিবন্ধিত আছে</p>
    <div id="admUsersList"></div>
  `;

  const renderFiltered = (q = "") => {
    const term = q.trim().toLowerCase();
    const list = state.adminUsers.filter(
      (u) =>
        !term ||
        (u.name || "").toLowerCase().includes(term) ||
        (u.email || "").toLowerCase().includes(term) ||
        String(u.numericId || "").includes(term) ||
        (u.ign || "").toLowerCase().includes(term) ||
        String(u.phone || "").includes(term)
    );
    const hintEl = document.getElementById("admUsersCountHint");
    if (hintEl) {
      hintEl.textContent = term
        ? `খুঁজে পাওয়া গেছে: ${list.length} জন (মোট ${totalUsers} জন ইউজার)`
        : `মোট ${totalUsers} জন ইউজার নিবন্ধিত আছে`;
    }
    const listEl = document.getElementById("admUsersList");
    if (!list.length) {
      listEl.innerHTML = `<div class="empty-state">কোনো ইউজার পাওয়া যায়নি।</div>`;
      return;
    }
    listEl.innerHTML = list
      .map(
        (u) => `
      <div class="admin-item-card">
        <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <div>
            <strong>${esc(u.name)} (#${u.numericId})</strong> ${u.banned ? '<span class="status-label status-rejected">BANNED</span>' : ""}
            <p class="row-sub">${esc(u.email)} · IGN: ${esc(u.ign || "---")} · ডিপোজিট: ৳${u.depositBalance || 0} · উইনিং: ৳${u.winningBalance || 0}</p>
          </div>
        </div>
        <div class="admin-btn-row">
          <button type="button" class="btn btn-outline btn-xs" data-adm-inspect-user="${esc(u.uid)}" data-fallback-name="${esc(u.name || "Player")}" data-fallback-numid="${esc(u.numericId || "")}">তথ্য দেখুন</button>
          <button type="button" class="btn btn-emerald btn-xs" data-adm-add-bal="${esc(u.uid)}">ব্যালেন্স যোগ</button>
          <button type="button" class="btn ${u.banned ? "btn-sky" : "btn-danger"} btn-xs" data-adm-ban-user="${esc(u.uid)}">${u.banned ? "Unban" : "Ban"}</button>
        </div>
      </div>`
      )
      .join("");
  };
  renderFiltered();
  document.getElementById("admUserSearch")?.addEventListener("input", (e) => renderFiltered(e.target.value));
}

async function renderAdminUserInspectPage(container, targetUid, fallbackName = "Player", fallbackNumId = "") {
  container.innerHTML = `<div class="card-surface"><p class="row-sub">ইউজারের তথ্য লোড হচ্ছে...</p></div>`;

  let userObj = targetUid ? findParticipantLookupUser(targetUid, state.adminUsers) : null;
  if (targetUid && (!userObj || !userObj.email || !userObj.username || userObj.phone === undefined)) {
    try {
      const snap = await getDoc(doc(db, "users", targetUid));
      if (snap.exists()) {
        userObj = { id: snap.id, ...(userObj || {}), ...snap.data() };
      }
    } catch {}
  }

  const displayName = String(userObj?.name || fallbackName || "Player").trim();
  const numericId = String(userObj?.numericId || fallbackNumId || "").trim();
  const cleanUsername = String(userObj?.username || "").replace(/^@+/, "").trim();
  const email = String(userObj?.email || "").trim();
  const ign = String(userObj?.ign || "").trim();
  const currentPhoneNorm = normalizeBdPhoneInput(userObj?.phone || "");
  const isPhoneVerifiedUser = isUserPhoneVerified(userObj);
  const initialPhoneVal = currentPhoneNorm.valid ? currentPhoneNorm.phone : "";

  const idCodeDisplay = numericId ? `#${numericId}` : "তথ্য পাওয়া যায়নি";
  const usernameDisplay = cleanUsername ? `@${cleanUsername}` : "তথ্য পাওয়া যায়নি";
  const emailDisplay = email || "তথ্য পাওয়া যায়নি";

  container.innerHTML = `
    <div class="card-surface">
      <div class="adm-user-popup-card">
        <div class="adm-user-popup-head">
          <div class="adm-user-popup-avatar">${buildAvatarInnerHtml({
            name: displayName,
            photoURL: userObj?.photoURL || "",
            avatarId: userObj?.avatarId || "initial"
          })}</div>
          <div class="adm-user-popup-title-wrap">
            <strong class="adm-user-popup-name" data-i18n-skip="true">${esc(displayName)}</strong>
            ${ign ? `<span class="adm-user-popup-ign" data-i18n-skip="true">IGN: ${esc(ign)}</span>` : ""}
          </div>
          ${userObj?.banned ? '<span class="status-label status-rejected">BANNED</span>' : ""}
        </div>

        <div class="adm-hub-kpi-strip" style="margin-top:6px;">
          <div class="adm-hub-kpi-item"><span>ডিপোজিট ব্যালেন্স</span><strong class="tabular">৳${Number(userObj?.depositBalance || 0)}</strong></div>
          <div class="adm-hub-kpi-item"><span>উইনিং ব্যালেন্স</span><strong class="tabular">৳${Number(userObj?.winningBalance || 0)}</strong></div>
          <div class="adm-hub-kpi-item"><span>মোট খেলা</span><strong class="tabular">${Number(userObj?.matchesPlayed || 0)}</strong></div>
          <div class="adm-hub-kpi-item"><span>মোট আয়</span><strong class="tabular">৳${Number(userObj?.totalEarned || 0)}</strong></div>
        </div>

        <div class="adm-user-popup-rows">
          <div class="adm-user-popup-row">
            <div class="adm-user-popup-meta">
              <span class="adm-user-popup-label">আইডি কোড</span>
              <strong class="adm-user-popup-val" ${numericId ? 'data-i18n-skip="true"' : ""}>${esc(idCodeDisplay)}</strong>
            </div>
            ${numericId ? `<button type="button" class="btn btn-outline btn-xs" data-adm-copy-user-val="${esc(numericId)}">কপি</button>` : ""}
          </div>
          <div class="adm-user-popup-row">
            <div class="adm-user-popup-meta">
              <span class="adm-user-popup-label">ইউজারনেম</span>
              <strong class="adm-user-popup-val" ${cleanUsername ? 'data-i18n-skip="true"' : ""}>${esc(usernameDisplay)}</strong>
            </div>
            ${cleanUsername ? `<button type="button" class="btn btn-outline btn-xs" data-adm-copy-user-val="${esc(usernameDisplay)}">কপি</button>` : ""}
          </div>
          <div class="adm-user-popup-row">
            <div class="adm-user-popup-meta">
              <span class="adm-user-popup-label">জিমেইল</span>
              <strong class="adm-user-popup-val" ${email ? 'data-i18n-skip="true"' : ""}>${esc(emailDisplay)}</strong>
            </div>
            ${email ? `<button type="button" class="btn btn-outline btn-xs" data-adm-copy-user-val="${esc(email)}">কপি</button>` : ""}
          </div>
          ${
            targetUid
              ? `<div class="adm-user-popup-row adm-user-phone-row">
                  <div class="adm-user-popup-meta">
                    <div class="adm-user-phone-label-row">
                      <span class="adm-user-popup-label">মোবাইল নম্বর</span>
                      <span id="admInspectPhoneBadge" class="phone-status-badge ${isPhoneVerifiedUser ? "is-verified" : "is-unverified"}">${isPhoneVerifiedUser ? "Verified ✓" : "আনভেরিফাইড নম্বর"}</span>
                    </div>
                    <input
                      id="admInspectPhoneInput"
                      class="adm-inspect-phone-input"
                      type="tel"
                      inputmode="numeric"
                      maxlength="11"
                      autocomplete="off"
                      value="${esc(initialPhoneVal)}"
                      placeholder="আনভেরিফাইড নম্বর"
                      aria-label="ইউজারের মোবাইল নম্বর"
                    />
                    <span id="admInspectPhoneHint" class="adm-inspect-phone-hint">নম্বর পরিবর্তন করতে সরাসরি নম্বরের উপর টাচ করুন</span>
                  </div>
                  <button type="button" id="admInspectCopyPhoneBtn" class="btn btn-outline btn-xs ${initialPhoneVal ? "" : "hidden"}" data-adm-copy-user-val="${esc(initialPhoneVal)}">কপি</button>
                </div>`
              : ""
          }
        </div>
      </div>

      ${
        targetUid
          ? `<div class="admin-btn-row" style="margin-top:14px;">
               <button type="button" class="btn btn-emerald btn-sm" data-adm-add-bal="${esc(targetUid)}">ব্যালেন্স যোগ করুন</button>
               <button type="button" id="admInspectBanBtn" class="btn ${userObj?.banned ? "btn-sky" : "btn-danger"} btn-sm">${userObj?.banned ? "Unban করুন" : "Ban করুন"}</button>
               <button type="button" id="admInspectBackBtn" class="btn btn-outline btn-sm">ফিরে যান</button>
             </div>`
          : `<div class="admin-btn-row" style="margin-top:14px;"><button type="button" id="admInspectBackBtn" class="btn btn-outline btn-sm">ফিরে যান</button></div>`
      }
    </div>
  `;

  container.querySelectorAll("[data-adm-copy-user-val]").forEach((btn) => {
    btn.addEventListener("click", () => {
      copyText(btn.dataset.admCopyUserVal || "", "কপি করা হয়েছে!");
    });
  });

  const phoneInputEl = document.getElementById("admInspectPhoneInput");
  const phoneBadgeEl = document.getElementById("admInspectPhoneBadge");
  const phoneHintEl = document.getElementById("admInspectPhoneHint");
  const phoneCopyBtnEl = document.getElementById("admInspectCopyPhoneBtn");

  let savedPhone = initialPhoneVal;
  let savedVerified = isPhoneVerifiedUser;
  let phoneSaveTimer = null;
  let activePhoneSavePromise = null;

  const setPhoneHint = (text, mode = "") => {
    if (!phoneHintEl) return;
    phoneHintEl.className = `adm-inspect-phone-hint${mode ? ` is-${mode}` : ""}`;
    phoneHintEl.textContent = text;
  };

  const sanitizePhoneDigits = (raw) => {
    const bnToEn = { "০": "0", "১": "1", "২": "2", "৩": "3", "৪": "4", "৫": "5", "৬": "6", "৭": "7", "৮": "8", "৯": "9" };
    return String(raw || "")
      .replace(/[০-৯]/g, (ch) => bnToEn[ch] || ch)
      .replace(/\D/g, "")
      .slice(0, 11);
  };

  const commitAdminPhoneChange = async (rawVal, { revertOnInvalid = false } = {}) => {
    if (!targetUid || !phoneInputEl) return;
    if (activePhoneSavePromise) {
      await activePhoneSavePromise.catch(() => {});
    }
    const cleanDigits = sanitizePhoneDigits(rawVal);
    if (cleanDigits !== phoneInputEl.value) {
      phoneInputEl.value = cleanDigits;
    }
    const norm = normalizeBdPhoneInput(cleanDigits);

    if (!norm.valid) {
      if (revertOnInvalid) {
        phoneInputEl.classList.remove("is-error");
        phoneInputEl.value = savedPhone;
        if (cleanDigits.length > 0 && cleanDigits.length < 11) {
          setPhoneHint("পরিবর্তন বাতিল — ১১ ডিজিটের পূর্ণ নম্বর লিখুন", "error");
        } else {
          setPhoneHint("নম্বর পরিবর্তন করতে সরাসরি নম্বরের উপর টাচ করুন");
        }
      }
      return;
    }

    if (norm.phone === savedPhone && savedVerified) {
      phoneInputEl.classList.remove("is-error");
      setPhoneHint("নম্বর পরিবর্তন করতে সরাসরি নম্বরের উপর টাচ করুন");
      return;
    }

    phoneInputEl.classList.remove("is-error");
    setPhoneHint("সেভ হচ্ছে...", "saving");

    const runSave = (async () => {
      try {
        await claimPhoneNumberLock(norm.phone, targetUid, savedPhone, { deferOldCleanup: true });
        await updateDoc(doc(db, "users", targetUid), {
          phone: norm.phone,
          phoneVerified: true,
          updatedAt: serverTimestamp()
        });
        await cleanupOldPhoneNumberLock(savedPhone, targetUid, norm.phone);
        savedPhone = norm.phone;
        savedVerified = true;
        if (userObj) {
          userObj.phone = norm.phone;
          userObj.phoneVerified = true;
        }
        const idx = state.adminUsers.findIndex((u) => u.uid === targetUid);
        if (idx >= 0) {
          state.adminUsers[idx] = { ...state.adminUsers[idx], phone: norm.phone, phoneVerified: true };
        }
        if (state.user?.uid === targetUid && state.profile) {
          state.profile = { ...state.profile, phone: norm.phone, phoneVerified: true };
        }
        if (phoneBadgeEl) {
          phoneBadgeEl.className = "phone-status-badge is-verified";
          phoneBadgeEl.textContent = "Verified ✓";
        }
        if (phoneCopyBtnEl) {
          phoneCopyBtnEl.dataset.admCopyUserVal = norm.phone;
          phoneCopyBtnEl.classList.remove("hidden");
        }
        setPhoneHint("✓ নম্বর আপডেট সম্পন্ন হয়েছে", "saved");
        showToast("ইউজারের মোবাইল নম্বর আপডেট হয়েছে!", "success");
      } catch (err) {
        const msg = formatFriendlyError(
          err,
          "নম্বর পরিবর্তন করা যায়নি। আবার চেষ্টা করুন।",
          getAppLang()
        );
        phoneInputEl.classList.add("is-error");
        setPhoneHint(msg, "error");
        showToast(msg, "error");
        if (revertOnInvalid) {
          phoneInputEl.value = savedPhone;
        }
      } finally {
        activePhoneSavePromise = null;
      }
    })();

    activePhoneSavePromise = runSave;
    await runSave;
  };

  if (phoneInputEl) {
    phoneInputEl.addEventListener("input", () => {
      const digits = sanitizePhoneDigits(phoneInputEl.value);
      if (digits !== phoneInputEl.value) {
        phoneInputEl.value = digits;
      }
      phoneInputEl.classList.remove("is-error");
      clearTimeout(phoneSaveTimer);

      if (digits.length === 11) {
        const norm = normalizeBdPhoneInput(digits);
        if (!norm.valid) {
          phoneInputEl.classList.add("is-error");
          setPhoneHint("সঠিক ১১ ডিজিটের BD নম্বর দিন (013–019...)", "error");
          return;
        }
        if (norm.phone !== savedPhone || !savedVerified) {
          setPhoneHint("সেভ হচ্ছে...", "saving");
          phoneSaveTimer = setTimeout(() => {
            commitAdminPhoneChange(digits, { revertOnInvalid: false });
          }, 420);
        } else {
          setPhoneHint("নম্বর পরিবর্তন করতে সরাসরি নম্বরের উপর টাচ করুন");
        }
      } else if (digits.length > 0) {
        setPhoneHint(`১১ ডিজিট পূর্ণ করুন (${digits.length}/11)...`, "saving");
      } else {
        setPhoneHint(savedVerified ? "নতুন ১১ ডিজিটের নম্বর লিখুন..." : "আনভেরিফাইড নম্বর — নতুন ১১ ডিজিটের নম্বর দিন");
      }
    });

    phoneInputEl.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        clearTimeout(phoneSaveTimer);
        commitAdminPhoneChange(phoneInputEl.value, { revertOnInvalid: true });
        phoneInputEl.blur();
      }
    });

    phoneInputEl.addEventListener("blur", () => {
      clearTimeout(phoneSaveTimer);
      commitAdminPhoneChange(phoneInputEl.value, { revertOnInvalid: true });
    });
  }

  document.getElementById("admInspectBackBtn")?.addEventListener("click", async () => {
    clearTimeout(phoneSaveTimer);
    if (phoneInputEl) {
      await commitAdminPhoneChange(phoneInputEl.value, { revertOnInvalid: true });
    }
    popAdminPage();
  });

  document.getElementById("admInspectBanBtn")?.addEventListener("click", async (ev) => {
    if (!targetUid) return;
    ev.currentTarget.disabled = true;
    try {
      const nextBan = !Boolean(userObj?.banned);
      await updateDoc(doc(db, "users", targetUid), { banned: nextBan });
      showToast(nextBan ? "ইউজার Ban করা হয়েছে।" : "ইউজার Unban করা হয়েছে।", "info");
      renderAdminView(true);
    } catch (err) {
      ev.currentTarget.disabled = false;
      showToast("স্ট্যাটাস আপডেট ব্যর্থ: " + (err.message || ""), "error");
    }
  });
}

function renderAdminUserAddBalancePage(container, uid) {
  const u = state.adminUsers.find((x) => x.uid === uid);
  if (!u) {
    container.innerHTML = `<div class="empty-state">ইউজার পাওয়া যায়নি।</div>`;
    return;
  }

  container.innerHTML = `
    <div class="card-surface" style="margin-bottom:12px;">
      <h3 class="card-title">${esc(u.name || "Player")} (#${esc(u.numericId || "—")})</h3>
      <p class="row-sub">বর্তমান ডিপোজিট: ৳${Number(u.depositBalance || 0)} · উইনিং: ৳${Number(u.winningBalance || 0)}</p>
    </div>
    <div class="card-surface">
      <h3 class="card-title">সরাসরি ব্যালেন্স যোগ করুন</h3>
      <form id="admDirectBalForm" class="stack-form">
        <div class="form-group">
          <label>ব্যালেন্স ধরন</label>
          <select id="admBalType">
            <option value="depositBalance">Deposit Balance</option>
            <option value="winningBalance">Winning Balance</option>
          </select>
        </div>
        <div class="form-group">
          <label>টাকার পরিমাণ (৳)</label>
          <input id="admBalAmt" type="number" min="1" required value="50" />
        </div>
        <div class="admin-btn-row">
          <button type="submit" class="btn btn-primary" style="flex:1;">ব্যালেন্স যোগ করুন</button>
          <button type="button" id="admBalCancelBtn" class="btn btn-outline">বাতিল</button>
        </div>
      </form>
    </div>
  `;

  document.getElementById("admBalCancelBtn")?.addEventListener("click", () => popAdminPage());

  document.getElementById("admDirectBalForm")?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const submitBtn = ev.target.querySelector('button[type="submit"]');
    const field = document.getElementById("admBalType").value;
    const amt = Number(document.getElementById("admBalAmt").value);
    if (!Number.isFinite(amt) || amt <= 0) {
      return showToast("সঠিক ধনাত্মক টাকার পরিমাণ লিখুন।", "warning");
    }
    if (submitBtn) submitBtn.disabled = true;
    try {
      await runTransaction(db, async (tx) => {
        const uRef = doc(db, "users", u.uid);
        const uSnap = await tx.get(uRef);
        if (!uSnap.exists()) throw new Error("ইউজার পাওয়া যায়নি।");
        const cur = Number(uSnap.data()[field] || 0);
        tx.update(uRef, { [field]: cur + amt, updatedAt: serverTimestamp() });
        const nid = `notif_adm_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
        tx.set(doc(db, "notifications", nid), {
          id: nid,
          uid: u.uid,
          title: "অ্যাডমিন ব্যালেন্স আপডেট",
          message: `আপনার অ্যাকাউন্টে অ্যাডমিন ৳${amt} যোগ করেছেন।`,
          type: "success",
          read: false,
          createdAtMs: Date.now(),
          createdAt: serverTimestamp()
        });
      });
      showToast("ব্যালেন্স যোগ হয়েছে!", "success");
      popAdminPage();
    } catch (err) {
      showToast(err.message || "ব্যালেন্স যোগ করতে সমস্যা হয়েছে।", "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function getSanitizedQuestsDraft() {
  const questsList = Array.isArray(state.appConfig.quests)
    ? state.appConfig.quests
    : DEFAULT_APP_CONFIG.quests;
  const allowedTypes = ["matches_played", "deposit_amount", "squad_wins", "kills", "referrals"];
  return questsList.map((q, idx) => ({
    id: q.id || `q_${idx + 1}`,
    title: q.title || "",
    desc: q.desc || "",
    cycle: q.cycle === "weekly" ? "weekly" : "daily",
    type: allowedTypes.includes(q.type) ? q.type : "matches_played",
    target: Math.max(1, Number(q.target || 1)),
    reward: Math.min(1000, Math.max(1, Number(q.reward || 5)))
  }));
}

async function saveQuestsToDb(list, msg = "মিশন ও টাস্ক আপডেট সেভ হয়েছে!") {
  const allowedTypes = ["matches_played", "deposit_amount", "squad_wins", "kills", "referrals"];
  const cleaned = list.slice(0, 20).map((q, idx) => ({
    id: String(q.id || `q_${idx + 1}`).replace(/[^a-zA-Z0-9_\-]/g, "_").slice(0, 50),
    title: String(q.title || "").trim().slice(0, 80) || "মিশন",
    desc: String(q.desc || "").trim().slice(0, 140) || "টার্গেট পূরণ করে বোনাস জিতুন",
    cycle: q.cycle === "weekly" ? "weekly" : "daily",
    type: allowedTypes.includes(q.type) ? q.type : "matches_played",
    target: Math.min(100000, Math.max(1, Number(q.target || 1))),
    reward: Math.min(1000, Math.max(1, Number(q.reward || 5)))
  }));
  await setDoc(doc(db, "app_config", "public"), { quests: cleaned }, { merge: true });
  showToast(msg, "success");
}

function renderAdminQuests(container) {
  const draftQuests = getSanitizedQuestsDraft();

  container.innerHTML = `
    <div style="margin-bottom:14px;">
      <button type="button" class="btn btn-emerald btn-full" data-adm-open-page="quest_add">+ নতুন মিশন যোগ করুন</button>
    </div>

    <div class="card-surface">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
        <div>
          <h3 class="card-title" style="margin-bottom:2px;">সক্রিয় মিশন ও টাস্ক তালিকা (<span id="admQuestCountBadge">${draftQuests.length}</span>টি)</h3>
          <p class="row-sub">যেকোনো মিশন এডিট করে "সব মিশন সেভ করুন" চাপুন অথবা ডিলিট করুন।</p>
        </div>
      </div>
      <form id="admQuestsForm" class="stack-form">
        <div id="admQuestRows"></div>
        <button type="submit" class="btn btn-primary btn-full">সব মিশন পরিবর্তন সেভ করুন</button>
      </form>
    </div>
  `;

  const renderQuestDraftRows = () => {
    const qWrap = document.getElementById("admQuestRows");
    const countEl = document.getElementById("admQuestCountBadge");
    if (countEl) countEl.textContent = String(draftQuests.length);
    if (!qWrap) return;
    if (!draftQuests.length) {
      qWrap.innerHTML = `<div class="empty-state">কোনো মিশন নেই। উপরের বাটন থেকে নতুন মিশন যোগ করুন।</div>`;
      return;
    }
    qWrap.innerHTML = draftQuests
      .map(
        (q, idx) => `
      <div class="admin-item-card" style="margin-bottom:10px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
          <span class="quest-cycle-tag ${q.cycle === "weekly" ? "weekly" : ""}" style="margin:0;">${q.cycle === "weekly" ? "সাপ্তাহিক" : "ডেইলি"} · #${idx + 1}</span>
          <button type="button" class="btn btn-danger btn-xs adm-q-del" data-qidx="${idx}">ডিলিট</button>
        </div>
        <div class="form-grid-2">
          <div class="form-group"><label>মিশন শিরোনাম</label><input type="text" class="adm-q-title" data-qidx="${idx}" required maxlength="80" value="${esc(q.title)}" /></div>
          <div class="form-group"><label>বিবরণ</label><input type="text" class="adm-q-desc" data-qidx="${idx}" required maxlength="140" value="${esc(q.desc)}" /></div>
        </div>
        <div class="form-grid-2" style="margin-top:8px;">
          <div class="form-group">
            <label>সময়কাল (Cycle)</label>
            <select class="adm-q-cycle" data-qidx="${idx}">
              <option value="daily" ${q.cycle === "daily" ? "selected" : ""}>ডেইলি (Daily)</option>
              <option value="weekly" ${q.cycle === "weekly" ? "selected" : ""}>সাপ্তাহিক (Weekly)</option>
            </select>
          </div>
          <div class="form-group">
            <label>মিশনের ধরন (Goal Type)</label>
            <select class="adm-q-type" data-qidx="${idx}">
              <option value="matches_played" ${q.type === "matches_played" ? "selected" : ""}>ম্যাচ খেলা (Matches Played)</option>
              <option value="deposit_amount" ${q.type === "deposit_amount" ? "selected" : ""}>মোট ডিপোজিট ৳ (Deposit Amount)</option>
              <option value="squad_wins" ${q.type === "squad_wins" ? "selected" : ""}>স্কোয়াড জয় (Squad Wins)</option>
              <option value="kills" ${q.type === "kills" ? "selected" : ""}>মোট কিল (Total Kills)</option>
              <option value="referrals" ${q.type === "referrals" ? "selected" : ""}>রেফার সংখ্যা (Referrals)</option>
            </select>
          </div>
        </div>
        <div class="form-grid-2" style="margin-top:8px;">
          <div class="form-group"><label>${q.type === "deposit_amount" ? "টার্গেট ডিপোজিট (৳)" : "টার্গেট সংখ্যা"}</label><input type="number" min="1" max="100000" class="adm-q-target" data-qidx="${idx}" required value="${q.target}" /></div>
          <div class="form-group"><label>বোনাস (৳, সর্বোচ্চ ১০০০)</label><input type="number" min="1" max="1000" class="adm-q-reward" data-qidx="${idx}" required value="${q.reward}" /></div>
        </div>
      </div>`
      )
      .join("");
  };

  renderQuestDraftRows();

  document.getElementById("admQuestRows")?.addEventListener("input", (e) => {
    const idx = Number(e.target.dataset.qidx);
    if (Number.isNaN(idx) || !draftQuests[idx]) return;
    if (e.target.classList.contains("adm-q-title")) draftQuests[idx].title = e.target.value;
    else if (e.target.classList.contains("adm-q-desc")) draftQuests[idx].desc = e.target.value;
    else if (e.target.classList.contains("adm-q-cycle")) draftQuests[idx].cycle = e.target.value;
    else if (e.target.classList.contains("adm-q-type")) {
      draftQuests[idx].type = e.target.value;
      renderQuestDraftRows();
    } else if (e.target.classList.contains("adm-q-target")) draftQuests[idx].target = Number(e.target.value || 1);
    else if (e.target.classList.contains("adm-q-reward")) draftQuests[idx].reward = Number(e.target.value || 5);
  });

  document.getElementById("admQuestRows")?.addEventListener("click", async (e) => {
    const delBtn = e.target.closest(".adm-q-del");
    if (!delBtn) return;
    const idx = Number(delBtn.dataset.qidx);
    if (Number.isNaN(idx) || !draftQuests[idx]) return;
    const removed = draftQuests.splice(idx, 1);
    delBtn.disabled = true;
    try {
      await saveQuestsToDb(draftQuests, "মিশনটি ডিলিট করা হয়েছে!");
      renderQuestDraftRows();
    } catch (err) {
      draftQuests.splice(idx, 0, ...removed);
      showToast("মিশন ডিলিট ব্যর্থ হয়েছে: " + (err.message || ""), "error");
      delBtn.disabled = false;
    }
  });

  document.getElementById("admQuestsForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;
    try {
      await saveQuestsToDb(draftQuests, "সব মিশন পরিবর্তন সেভ হয়েছে!");
    } catch (err) {
      showToast("মিশন সেভ করতে সমস্যা হয়েছে: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function renderAdminQuestAddPage(container) {
  const draftQuests = getSanitizedQuestsDraft();
  container.innerHTML = `
    <div class="card-surface">
      <h3 class="card-title">নতুন মিশন ও টাস্ক যোগ করুন</h3>
      <p class="card-desc">ডেইলি বা সাপ্তাহিক মিশন—কতটি ম্যাচ খেললে, কত টাকা ডিপোজিট করলে, বা কত কিল/রেফার করলে কত টাকা বোনাস পাবে তা এখান থেকে যোগ করুন।</p>
      <form id="admNewQuestForm" class="stack-form">
        <div class="form-grid-2">
          <div class="form-group">
            <label for="newQTitle">মিশন শিরোনাম</label>
            <input id="newQTitle" type="text" required maxlength="80" placeholder="যেমন: আজ ৫০০ টাকা ডিপোজিট করুন" />
          </div>
          <div class="form-group">
            <label for="newQDesc">মিশনের বিবরণ</label>
            <input id="newQDesc" type="text" required maxlength="140" placeholder="যেমন: আজ ৳৫০০ ডিপোজিট অ্যাপ্রুভ হলে ৳২৫ বোনাস" />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label for="newQCycle">সময়কাল (Cycle)</label>
            <select id="newQCycle">
              <option value="daily">ডেইলি (Daily)</option>
              <option value="weekly">সাপ্তাহিক (Weekly)</option>
            </select>
          </div>
          <div class="form-group">
            <label for="newQType">মিশনের ধরন (Goal Type)</label>
            <select id="newQType">
              <option value="matches_played">ম্যাচ খেলা (Matches Played)</option>
              <option value="deposit_amount">মোট ডিপোজিট ৳ (Deposit Amount)</option>
              <option value="squad_wins">স্কোয়াড জয় (Squad Wins)</option>
              <option value="kills">মোট কিল (Total Kills)</option>
              <option value="referrals">রেফার সংখ্যা (Referrals)</option>
            </select>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label for="newQTarget" id="newQTargetLabel">টার্গেট সংখ্যা (ম্যাচ/সংখ্যা বা ডিপোজিট ৳)</label>
            <input id="newQTarget" type="number" min="1" max="100000" required value="3" />
          </div>
          <div class="form-group">
            <label for="newQReward">বোনাস পুরস্কার (৳, সর্বোচ্চ ১০০০)</label>
            <input id="newQReward" type="number" min="1" max="1000" required value="10" />
          </div>
        </div>
        <div class="admin-btn-row">
          <button type="submit" class="btn btn-emerald" style="flex:1;">+ নতুন মিশন যোগ ও সেভ করুন</button>
          <button type="button" id="admNewQuestCancelBtn" class="btn btn-outline">বাতিল</button>
        </div>
      </form>
    </div>
  `;

  document.getElementById("admNewQuestCancelBtn")?.addEventListener("click", () => popAdminPage());
  document.getElementById("newQType")?.addEventListener("change", (e) => {
    const lbl = document.getElementById("newQTargetLabel");
    if (lbl) {
      lbl.textContent = e.target.value === "deposit_amount"
        ? "টার্গেট ডিপোজিট পরিমাণ (৳)"
        : "টার্গেট সংখ্যা (ম্যাচ / কিল / রেফার)";
    }
  });

  document.getElementById("admNewQuestForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (draftQuests.length >= 20) return showToast("সর্বোচ্চ ২০টি মিশন রাখা যাবে।", "warning");
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const newItem = {
      id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      title: document.getElementById("newQTitle").value.trim(),
      desc: document.getElementById("newQDesc").value.trim(),
      cycle: document.getElementById("newQCycle").value === "weekly" ? "weekly" : "daily",
      type: document.getElementById("newQType").value,
      target: Number(document.getElementById("newQTarget").value || 1),
      reward: Number(document.getElementById("newQReward").value || 5)
    };
    draftQuests.unshift(newItem);
    if (submitBtn) submitBtn.disabled = true;
    try {
      await saveQuestsToDb(draftQuests, "নতুন মিশন যোগ ও সেভ হয়েছে!");
      popAdminPage();
    } catch (err) {
      draftQuests.shift();
      showToast("মিশন যোগ করতে সমস্যা হয়েছে: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function getSanitizedFaqsDraft() {
  const faqList = Array.isArray(state.appConfig.faqs)
    ? state.appConfig.faqs
    : DEFAULT_APP_CONFIG.faqs;
  return faqList.map((f, idx) => ({
    id: f.id || `faq_${idx + 1}`,
    question: f.question || "",
    answer: f.answer || ""
  }));
}

async function saveFaqsToDb(list, msg = "প্রশ্ন ও উত্তর সেভ হয়েছে!") {
  const cleaned = list
    .filter((f) => String(f.question || "").trim() || String(f.answer || "").trim())
    .map((f, idx) => ({
      id: String(f.id || `faq_${idx + 1}`).replace(/[^a-zA-Z0-9_\-]/g, "_").slice(0, 50),
      question: String(f.question || "").trim() || "প্রশ্ন",
      answer: String(f.answer || "").trim() || ""
    }));
  await setDoc(doc(db, "app_config", "public"), { faqs: cleaned }, { merge: true });
  showToast(msg, "success");
}

function renderAdminFaqs(container) {
  const draftFaqs = getSanitizedFaqsDraft();

  container.innerHTML = `
    <div style="margin-bottom:14px;">
      <button type="button" class="btn btn-emerald btn-full" data-adm-open-page="faq_add">+ নতুন প্রশ্ন ও উত্তর যোগ করুন</button>
    </div>

    <div class="card-surface">
      <h3 class="card-title">বর্তমান প্রশ্ন ও উত্তর তালিকা (<span id="admFaqCountBadge">${draftFaqs.length}</span>টি)</h3>
      <p class="row-sub" style="margin-bottom:10px;">যেকোনো প্রশ্ন বা উত্তর কাস্টমাইজ করে নিচের "সব প্রশ্ন ও উত্তর সেভ করুন" বাটনে ক্লিক করুন, অথবা ডিলিট করুন।</p>
      <form id="admFaqsForm" class="stack-form">
        <div id="admFaqRows"></div>
        <button type="submit" class="btn btn-primary btn-full">সব প্রশ্ন ও উত্তর সেভ করুন</button>
      </form>
    </div>
  `;

  const renderFaqRows = () => {
    const wrap = document.getElementById("admFaqRows");
    const countEl = document.getElementById("admFaqCountBadge");
    if (countEl) countEl.textContent = String(draftFaqs.length);
    if (!wrap) return;
    if (!draftFaqs.length) {
      wrap.innerHTML = `<div class="empty-state">কোনো প্রশ্ন ও উত্তর নেই। উপরের বাটন থেকে নতুন যুক্ত করুন।</div>`;
      return;
    }
    wrap.innerHTML = draftFaqs
      .map(
        (f, idx) => `
      <div class="admin-item-card" style="margin-bottom:10px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
          <strong class="row-sub">প্রশ্ন #${idx + 1}</strong>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn btn-outline btn-xs adm-faq-up" data-fidx="${idx}" ${idx === 0 ? "disabled" : ""}>&#8593;</button>
            <button type="button" class="btn btn-outline btn-xs adm-faq-down" data-fidx="${idx}" ${idx === draftFaqs.length - 1 ? "disabled" : ""}>&#8595;</button>
            <button type="button" class="btn btn-danger btn-xs adm-faq-del" data-fidx="${idx}">ডিলিট</button>
          </div>
        </div>
        <div class="form-group">
          <label>প্রশ্ন</label>
          <input type="text" class="adm-faq-q" data-fidx="${idx}" required value="${esc(f.question)}" />
        </div>
        <div class="form-group" style="margin-top:8px;">
          <label>উত্তর</label>
          <textarea class="adm-faq-a" data-fidx="${idx}" required>${esc(f.answer)}</textarea>
        </div>
      </div>`
      )
      .join("");
  };

  renderFaqRows();

  document.getElementById("admFaqRows")?.addEventListener("input", (e) => {
    const idx = Number(e.target.dataset.fidx);
    if (Number.isNaN(idx) || !draftFaqs[idx]) return;
    if (e.target.classList.contains("adm-faq-q")) draftFaqs[idx].question = e.target.value;
    else if (e.target.classList.contains("adm-faq-a")) draftFaqs[idx].answer = e.target.value;
  });

  document.getElementById("admFaqRows")?.addEventListener("click", async (e) => {
    const upBtn = e.target.closest(".adm-faq-up");
    if (upBtn) {
      const idx = Number(upBtn.dataset.fidx);
      if (idx > 0 && draftFaqs[idx]) {
        [draftFaqs[idx - 1], draftFaqs[idx]] = [draftFaqs[idx], draftFaqs[idx - 1]];
        renderFaqRows();
      }
      return;
    }
    const downBtn = e.target.closest(".adm-faq-down");
    if (downBtn) {
      const idx = Number(downBtn.dataset.fidx);
      if (idx >= 0 && idx < draftFaqs.length - 1) {
        [draftFaqs[idx], draftFaqs[idx + 1]] = [draftFaqs[idx + 1], draftFaqs[idx]];
        renderFaqRows();
      }
      return;
    }
    const delBtn = e.target.closest(".adm-faq-del");
    if (!delBtn) return;
    const idx = Number(delBtn.dataset.fidx);
    if (Number.isNaN(idx) || !draftFaqs[idx]) return;
    const removed = draftFaqs.splice(idx, 1);
    delBtn.disabled = true;
    try {
      await saveFaqsToDb(draftFaqs, "প্রশ্নটি ডিলিট করা হয়েছে!");
      renderFaqRows();
    } catch (err) {
      draftFaqs.splice(idx, 0, ...removed);
      showToast("প্রশ্ন ডিলিট ব্যর্থ হয়েছে: " + (err.message || ""), "error");
      delBtn.disabled = false;
    }
  });

  document.getElementById("admFaqsForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;
    try {
      await saveFaqsToDb(draftFaqs, "সব প্রশ্ন ও উত্তর কাস্টমাইজ সেভ হয়েছে!");
    } catch (err) {
      showToast("প্রশ্ন সেভ করতে সমস্যা হয়েছে: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function renderAdminFaqAddPage(container) {
  const draftFaqs = getSanitizedFaqsDraft();
  container.innerHTML = `
    <div class="card-surface">
      <h3 class="card-title">নতুন প্রশ্ন ও উত্তর যোগ করুন</h3>
      <p class="card-desc">হোম স্ক্রিনের "BooyahDesk সম্পর্কে সাধারণ প্রশ্ন (FAQ)" সেকশনে নতুন প্রশ্ন ও উত্তর যুক্ত করুন।</p>
      <form id="admNewFaqForm" class="stack-form">
        <div class="form-group">
          <label for="admNewFaqQ">প্রশ্ন (Question)</label>
          <input id="admNewFaqQ" type="text" required placeholder="যেমন: ম্যাচের টাকা কত মিনিটে পাওয়া যায়?" />
        </div>
        <div class="form-group">
          <label for="admNewFaqA">উত্তর (Answer)</label>
          <textarea id="admNewFaqA" required rows="5" placeholder="বিস্তারিত উত্তর এখানে লিখুন..."></textarea>
        </div>
        <div class="admin-btn-row">
          <button type="submit" class="btn btn-emerald" style="flex:1;">+ নতুন প্রশ্ন ও উত্তর যোগ করুন</button>
          <button type="button" id="admNewFaqCancelBtn" class="btn btn-outline">বাতিল</button>
        </div>
      </form>
    </div>
  `;

  document.getElementById("admNewFaqCancelBtn")?.addEventListener("click", () => popAdminPage());

  document.getElementById("admNewFaqForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const newItem = {
      id: `faq_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      question: document.getElementById("admNewFaqQ").value.trim(),
      answer: document.getElementById("admNewFaqA").value.trim()
    };
    draftFaqs.push(newItem);
    if (submitBtn) submitBtn.disabled = true;
    try {
      await saveFaqsToDb(draftFaqs, "নতুন প্রশ্ন ও উত্তর যোগ হয়েছে!");
      popAdminPage();
    } catch (err) {
      draftFaqs.pop();
      showToast("প্রশ্ন যোগ করতে সমস্যা হয়েছে: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function getSanitizedGuidesDraft() {
  const guideList = Array.isArray(state.appConfig.fullGuides)
    ? state.appConfig.fullGuides
    : DEFAULT_APP_CONFIG.fullGuides;
  return guideList.map((g, idx) => ({
    id: g.id || `guide_${idx + 1}`,
    title: g.title || "",
    body: g.body || "",
    linkUrl: g.linkUrl || ""
  }));
}

async function saveGuidesToDb(list, msg = "FULL GUIDE তালিকা সেভ হয়েছে!") {
  const cleaned = list
    .filter((g) => String(g.title || "").trim() || String(g.body || "").trim())
    .map((g, idx) => ({
      id: String(g.id || `guide_${idx + 1}`).replace(/[^a-zA-Z0-9_\-]/g, "_").slice(0, 50),
      title: String(g.title || "").trim() || "গাইড",
      body: String(g.body || "").trim() || "",
      linkUrl: sanitizeSafeUrl(g.linkUrl || "") || ""
    }));
  await setDoc(doc(db, "app_config", "public"), { fullGuides: cleaned }, { merge: true });
  showToast(msg, "success");
}

function renderAdminGuides(container) {
  const draftGuides = getSanitizedGuidesDraft();

  container.innerHTML = `
    <div style="margin-bottom:14px;">
      <button type="button" class="btn btn-emerald btn-full" data-adm-open-page="guide_add">+ নতুন গাইড যোগ করুন (FULL GUIDE)</button>
    </div>

    <div class="card-surface">
      <h3 class="card-title">বর্তমান FULL GUIDE তালিকা (<span id="admGuideCountBadge">${draftGuides.length}</span>টি)</h3>
      <p class="row-sub" style="margin-bottom:10px;">যেকোনো গাইড কাস্টমাইজ করে নিচের "সব গাইড সেভ করুন" চাপুন, উপরে-নিচে সাজান অথবা ডিলিট করুন।</p>
      <form id="admGuidesForm" class="stack-form">
        <div id="admGuideRows"></div>
        <button type="submit" class="btn btn-primary btn-full">সব গাইড পরিবর্তন সেভ করুন</button>
      </form>
    </div>
  `;

  const renderGuideRows = () => {
    const wrap = document.getElementById("admGuideRows");
    const countEl = document.getElementById("admGuideCountBadge");
    if (countEl) countEl.textContent = String(draftGuides.length);
    if (!wrap) return;
    if (!draftGuides.length) {
      wrap.innerHTML = `<div class="empty-state">কোনো গাইড যুক্ত নেই। উপরের বাটন থেকে নতুন গাইড যোগ করুন।</div>`;
      return;
    }
    wrap.innerHTML = draftGuides
      .map(
        (g, idx) => `
      <div class="admin-item-card" style="margin-bottom:10px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
          <strong class="row-sub">গাইড #${idx + 1}</strong>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn btn-outline btn-xs adm-guide-up" data-gidx="${idx}" ${idx === 0 ? "disabled" : ""}>&#8593;</button>
            <button type="button" class="btn btn-outline btn-xs adm-guide-down" data-gidx="${idx}" ${idx === draftGuides.length - 1 ? "disabled" : ""}>&#8595;</button>
            <button type="button" class="btn btn-danger btn-xs adm-guide-del" data-gidx="${idx}">ডিলিট</button>
          </div>
        </div>
        <div class="form-group">
          <label>শিরোনাম</label>
          <input type="text" class="adm-guide-title" data-gidx="${idx}" required value="${esc(g.title)}" />
        </div>
        <div class="form-group" style="margin-top:8px;">
          <label>বিস্তারিত গাইড</label>
          <textarea class="adm-guide-body" data-gidx="${idx}" required>${esc(g.body)}</textarea>
        </div>
        <div class="form-group" style="margin-top:8px;">
          <label>টিউটোরিয়াল লিংক (ঐচ্ছিক)</label>
          <input type="url" class="adm-guide-link" data-gidx="${idx}" maxlength="400" placeholder="https://..." value="${esc(g.linkUrl || "")}" />
        </div>
      </div>`
      )
      .join("");
  };

  renderGuideRows();

  document.getElementById("admGuideRows")?.addEventListener("input", (e) => {
    const idx = Number(e.target.dataset.gidx);
    if (Number.isNaN(idx) || !draftGuides[idx]) return;
    if (e.target.classList.contains("adm-guide-title")) draftGuides[idx].title = e.target.value;
    else if (e.target.classList.contains("adm-guide-body")) draftGuides[idx].body = e.target.value;
    else if (e.target.classList.contains("adm-guide-link")) draftGuides[idx].linkUrl = e.target.value;
  });

  document.getElementById("admGuideRows")?.addEventListener("click", async (e) => {
    const upBtn = e.target.closest(".adm-guide-up");
    if (upBtn) {
      const idx = Number(upBtn.dataset.gidx);
      if (idx > 0 && draftGuides[idx]) {
        [draftGuides[idx - 1], draftGuides[idx]] = [draftGuides[idx], draftGuides[idx - 1]];
        renderGuideRows();
      }
      return;
    }
    const downBtn = e.target.closest(".adm-guide-down");
    if (downBtn) {
      const idx = Number(downBtn.dataset.gidx);
      if (idx >= 0 && idx < draftGuides.length - 1) {
        [draftGuides[idx], draftGuides[idx + 1]] = [draftGuides[idx + 1], draftGuides[idx]];
        renderGuideRows();
      }
      return;
    }
    const delBtn = e.target.closest(".adm-guide-del");
    if (!delBtn) return;
    const idx = Number(delBtn.dataset.gidx);
    if (Number.isNaN(idx) || !draftGuides[idx]) return;
    const removed = draftGuides.splice(idx, 1);
    delBtn.disabled = true;
    try {
      await saveGuidesToDb(draftGuides, "গাইডটি ডিলিট করা হয়েছে!");
      renderGuideRows();
    } catch (err) {
      draftGuides.splice(idx, 0, ...removed);
      showToast("গাইড ডিলিট ব্যর্থ হয়েছে: " + (err.message || ""), "error");
      delBtn.disabled = false;
    }
  });

  document.getElementById("admGuidesForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;
    try {
      await saveGuidesToDb(draftGuides, "সব গাইড পরিবর্তন সেভ হয়েছে!");
    } catch (err) {
      showToast("গাইড সেভ করতে সমস্যা হয়েছে: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function renderAdminGuideAddPage(container) {
  const draftGuides = getSanitizedGuidesDraft();
  container.innerHTML = `
    <div class="card-surface">
      <h3 class="card-title">নতুন গাইড যোগ করুন (FULL GUIDE)</h3>
      <p class="card-desc">হোম স্ক্রিনের "FULL GUIDE" বাটনে ক্লিক করলে ইউজাররা যে গাইড ও টিউটোরিয়াল দেখতে পাবে তা এখান থেকে যোগ করুন।</p>
      <form id="admNewGuideForm" class="stack-form">
        <div class="form-group">
          <label for="admNewGuideTitle">গাইডের শিরোনাম</label>
          <input id="admNewGuideTitle" type="text" required placeholder="যেমন: ১. কীভাবে ম্যাচে জয়েন করবেন" />
        </div>
        <div class="form-group">
          <label for="admNewGuideBody">গাইডের বিস্তারিত বিবরণ</label>
          <textarea id="admNewGuideBody" required rows="5" placeholder="ধাপে ধাপে নিয়ম বা নির্দেশনা লিখুন..."></textarea>
        </div>
        <div class="form-group">
          <label for="admNewGuideLink">ভিডিও / টিউটোরিয়াল লিংক (ঐচ্ছিক)</label>
          <input id="admNewGuideLink" type="url" maxlength="400" placeholder="https://youtube.com/..." />
        </div>
        <div class="admin-btn-row">
          <button type="submit" class="btn btn-emerald" style="flex:1;">+ নতুন গাইড যোগ ও সেভ করুন</button>
          <button type="button" id="admNewGuideCancelBtn" class="btn btn-outline">বাতিল</button>
        </div>
      </form>
    </div>
  `;

  document.getElementById("admNewGuideCancelBtn")?.addEventListener("click", () => popAdminPage());

  document.getElementById("admNewGuideForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const rawLink = document.getElementById("admNewGuideLink").value.trim();
    if (rawLink && !sanitizeSafeUrl(rawLink)) {
      return showToast("সঠিক https:// লিংক দিন অথবা খালি রাখুন।", "warning");
    }
    const newItem = {
      id: `guide_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      title: document.getElementById("admNewGuideTitle").value.trim(),
      body: document.getElementById("admNewGuideBody").value.trim(),
      linkUrl: rawLink
    };
    draftGuides.push(newItem);
    if (submitBtn) submitBtn.disabled = true;
    try {
      await saveGuidesToDb(draftGuides, "নতুন গাইড যোগ ও সেভ হয়েছে!");
      popAdminPage();
    } catch (err) {
      draftGuides.pop();
      showToast("গাইড যোগ করতে সমস্যা হয়েছে: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}


function getSanitizedRulesDraft() {
  const sourceRules = Array.isArray(state.appConfig?.gameRules) && state.appConfig.gameRules.length
    ? state.appConfig.gameRules
    : DEFAULT_APP_CONFIG.gameRules;

  return sourceRules.map((r, idx) => ({
    id: r.id || `rule_${idx + 1}`,
    name: r.name || "",
    subtitle: r.subtitle || "Game rules and regulations",
    imageUrl: r.imageUrl || "./cat-br.jpg",
    rules: r.rules || ""
  }));
}

async function saveRulesToDb(list, msg = "গেম রুলস সেভ হয়েছে!") {
  const cleaned = (list || [])
    .filter((r) => String(r.name || "").trim() || String(r.rules || "").trim())
    .map((r, idx) => ({
      id: String(r.id || `rule_${idx + 1}`).replace(/[^a-zA-Z0-9_\-]/g, "_").slice(0, 50),
      name: String(r.name || "").trim() || "GAME RULES",
      subtitle: String(r.subtitle || "").trim() || "Game rules and regulations",
      imageUrl: sanitizeSafeUrl(r.imageUrl || "", true) || "./cat-br.jpg",
      rules: String(r.rules || "").trim() || "সততার সাথে খেলুন।"
    }));
  await setDoc(doc(db, "app_config", "public"), { gameRules: cleaned }, { merge: true });
  state.appConfig.gameRules = cleaned;
  showToast(msg, "success");
}

function renderAdminRules(container) {
  const draftRules = getSanitizedRulesDraft();
  const cmCfg = getCreateMatchRulesConfig();

  container.innerHTML = `
    <div class="adm-menu-stack" style="margin-bottom:14px;">
      <button type="button" class="adm-menu-card adm-create-match-rule-card" data-adm-open-page="rule_create_match">
        <div class="adm-menu-card-left">
          <span class="adm-menu-card-icon" aria-hidden="true">📜</span>
          <div class="adm-menu-card-copy">
            <strong>Create Match Rules (1v1 / 2v2 / 4v4)</strong>
            <span>${esc(cmCfg.subtitle || "Create / তৈরী ম্যাচ কার্ডের রুলস এখান থেকে পরিবর্তন করুন")}</span>
          </div>
        </div>
        <span class="adm-menu-card-caret" aria-hidden="true">&#8250;</span>
      </button>
    </div>

    <div class="card-surface">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
        <div>
          <h3 class="card-title" style="margin-bottom:2px;">গেম Rules তালিকা (<span id="admRuleCountBadge">${draftRules.length}</span>টি)</h3>
          <p class="row-sub" style="margin:0;">প্রতিটি গেমের নিয়মাবলী ও ক্রম পরিবর্তন করুন।</p>
        </div>
        <button type="button" class="btn btn-emerald btn-xs" data-adm-open-rule-form="new">+ নতুন Rules</button>
      </div>
      <div id="admRulesListWrap"></div>
    </div>
  `;

  const renderRuleRows = () => {
    const wrap = document.getElementById("admRulesListWrap");
    const countEl = document.getElementById("admRuleCountBadge");
    if (countEl) countEl.textContent = String(draftRules.length);
    if (!wrap) return;
    if (!draftRules.length) {
      wrap.innerHTML = `<div class="empty-state">কোনো গেম রুলস নেই। উপরের "+ নতুন Rules" বাটনে চাপ দিয়ে যোগ করুন।</div>`;
      return;
    }
    wrap.innerHTML = draftRules
      .map((r, idx) => {
        const thumb = sanitizeSafeUrl(r.imageUrl || "", true) || "./cat-br.jpg";
        return `
        <div class="adm-rule-row-card">
          <img class="adm-rule-row-thumb" src="${esc(thumb)}" alt="${esc(r.name)}" referrerpolicy="no-referrer" />
          <div style="flex:1;min-width:0;">
            <strong style="display:block;font-size:15px;">${esc(r.name)}</strong>
            <p class="row-sub" style="margin:2px 0 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(r.subtitle || "Game rules and regulations")}</p>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
            <button type="button" class="btn btn-outline btn-xs adm-rule-up" data-ridx="${idx}" ${idx === 0 ? "disabled" : ""}>&#8593;</button>
            <button type="button" class="btn btn-outline btn-xs adm-rule-down" data-ridx="${idx}" ${idx === draftRules.length - 1 ? "disabled" : ""}>&#8595;</button>
            <button type="button" class="btn btn-sky btn-xs" data-adm-open-rule-form="${idx}">এডিট</button>
            <button type="button" class="btn btn-danger btn-xs adm-rule-del" data-ridx="${idx}">বাদ দিন</button>
          </div>
        </div>`;
      })
      .join("");
  };

  renderRuleRows();

  document.getElementById("admRulesListWrap")?.addEventListener("click", async (e) => {
    const upBtn = e.target.closest(".adm-rule-up");
    if (upBtn) {
      const idx = Number(upBtn.dataset.ridx);
      if (idx > 0 && draftRules[idx]) {
        const nextList = [...draftRules];
        [nextList[idx - 1], nextList[idx]] = [nextList[idx], nextList[idx - 1]];
        try {
          await saveRulesToDb(nextList, "ক্রম আপডেট হয়েছে!");
          draftRules.splice(0, draftRules.length, ...nextList);
          renderRuleRows();
        } catch (err) {
          showToast("ক্রম সেভ করা যায়নি: " + (err.message || ""), "error");
        }
      }
      return;
    }

    const downBtn = e.target.closest(".adm-rule-down");
    if (downBtn) {
      const idx = Number(downBtn.dataset.ridx);
      if (idx >= 0 && idx < draftRules.length - 1) {
        const nextList = [...draftRules];
        [nextList[idx], nextList[idx + 1]] = [nextList[idx + 1], nextList[idx]];
        try {
          await saveRulesToDb(nextList, "ক্রম আপডেট হয়েছে!");
          draftRules.splice(0, draftRules.length, ...nextList);
          renderRuleRows();
        } catch (err) {
          showToast("ক্রম সেভ করা যায়নি: " + (err.message || ""), "error");
        }
      }
      return;
    }

    const delBtn = e.target.closest(".adm-rule-del");
    if (delBtn) {
      const idx = Number(delBtn.dataset.ridx);
      if (Number.isNaN(idx) || !draftRules[idx]) return;
      const nextList = draftRules.filter((_, i) => i !== idx);
      delBtn.disabled = true;
      try {
        await saveRulesToDb(nextList, "গেম Rules ডিলিট হয়েছে!");
        draftRules.splice(0, draftRules.length, ...nextList);
        renderRuleRows();
      } catch (err) {
        delBtn.disabled = false;
        showToast("ডিলিট ব্যর্থ হয়েছে: " + (err.message || ""), "error");
      }
    }
  });
}

function renderAdminCreateMatchRulePage(container) {
  const cfg = getCreateMatchRulesConfig();

  container.innerHTML = `
    <div class="card-surface">
      <h3 class="card-title">Create Match Rules (1v1 / 2v2 / 4v4)</h3>
      <p class="card-desc">ইউজার প্যানেলের <strong>Create / তৈরী</strong> সেকশনে ম্যাচ কার্ডের <strong>📜 রুলস</strong> বাটনে চাপ দিলে এই নিয়মগুলো দেখাবে।</p>
      <form id="admCreateMatchRuleForm" class="stack-form">
        <div class="form-grid-2">
          <div class="form-group">
            <label for="admCmRuleTitle">শিরোনাম (Title)</label>
            <input id="admCmRuleTitle" type="text" required value="${esc(cfg.title || "Create Match Rules")}" placeholder="Create Match Rules" />
          </div>
          <div class="form-group">
            <label for="admCmRuleSub">সাবটাইটেল (Subtitle)</label>
            <input id="admCmRuleSub" type="text" value="${esc(cfg.subtitle || "")}" placeholder="1v1 / 2v2 / 4v4 কাস্টম চ্যালেঞ্জ নিয়মাবলী" />
          </div>
        </div>
        <div class="form-group">
          <label for="admCmRuleBody">বিস্তারিত নিয়মাবলী</label>
          <textarea id="admCmRuleBody" required rows="9" placeholder="১. নিয়ম এক...&#10;২. নিয়ম দুই...">${esc(cfg.rules || "")}</textarea>
        </div>
        <div class="admin-btn-row">
          <button type="submit" id="admCmRuleSaveBtn" class="btn btn-primary">Create Match Rules সেভ করুন</button>
          <button type="button" id="admCmRulePreviewBtn" class="btn btn-sky">প্রিভিউ দেখুন</button>
          <button type="button" id="admCmRuleBackBtn" class="btn btn-outline">ফিরে যান</button>
        </div>
      </form>
    </div>
  `;

  document.getElementById("admCmRuleBackBtn")?.addEventListener("click", () => popAdminPage());

  document.getElementById("admCmRulePreviewBtn")?.addEventListener("click", () => {
    const title = document.getElementById("admCmRuleTitle")?.value.trim() || "Create Match Rules";
    const sub = document.getElementById("admCmRuleSub")?.value.trim();
    const rulesText = document.getElementById("admCmRuleBody")?.value.trim() || "";
    const body = [sub, rulesText].filter(Boolean).join("\n\n");
    pushAdminPage({ type: "text_preview", title, body });
  });

  document.getElementById("admCreateMatchRuleForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("admCmRuleSaveBtn");
    const title = document.getElementById("admCmRuleTitle").value.trim() || "Create Match Rules";
    const subtitle = document.getElementById("admCmRuleSub").value.trim() || "1v1 / 2v2 / 4v4 কাস্টম চ্যালেঞ্জ নিয়মাবলী";
    const rules = document.getElementById("admCmRuleBody").value.trim();
    if (!rules) return showToast("বিস্তারিত নিয়মাবলী লিখুন।", "warning");

    if (btn) btn.disabled = true;
    try {
      const payload = { title, subtitle, rules };
      const draftRules = getSanitizedRulesDraft();
      let syncedGameRules = false;
      const updatedGameRules = draftRules.map((r) => {
        if (r.id === "rule_create_match" || r.id === "rule_custom_challenge") {
          syncedGameRules = true;
          return { ...r, name: title, subtitle, rules };
        }
        return r;
      });
      const dbPatch = syncedGameRules
        ? { createMatchRules: payload, gameRules: updatedGameRules }
        : { createMatchRules: payload };

      await setDoc(doc(db, "app_config", "public"), dbPatch, { merge: true });
      state.appConfig.createMatchRules = payload;
      if (syncedGameRules) state.appConfig.gameRules = updatedGameRules;
      showToast("Create Match Rules আপডেট ও সেভ হয়েছে!", "success");
      popAdminPage();
    } catch (err) {
      if (btn) btn.disabled = false;
      showToast("সেভ করতে সমস্যা হয়েছে: " + (err.message || ""), "error");
    }
  });
}

function renderAdminRuleFormPage(container, ruleIdx = -1) {
  const draftRules = getSanitizedRulesDraft();
  const idx = Number(ruleIdx);
  const isEditing = Number.isInteger(idx) && idx >= 0 && idx < draftRules.length;
  const r = isEditing ? draftRules[idx] : null;
  const initialImg = r?.imageUrl || "./cat-br.jpg";

  container.innerHTML = `
    <div class="card-surface">
      <h3 class="card-title">${isEditing ? `Rules এডিট: ${esc(r.name)}` : "নতুন গেম Rules যোগ করুন"}</h3>
      <p class="card-desc">ইউজার প্রোফাইলের <strong>Rules</strong> পেজে যে গেম লিস্ট কার্ড ও বিস্তারিত নিয়মাবলী দেখাবে, এখান থেকে সেগুলো সেট করুন।</p>
      <form id="admRuleForm" class="stack-form">
        <div class="form-grid-2">
          <div class="form-group">
            <label for="admRuleName">গেমের নাম (যেমন: BR MATCH)</label>
            <input id="admRuleName" type="text" required value="${esc(r?.name || "")}" placeholder="BR MATCH / CLASH SQUAD" />
          </div>
          <div class="form-group">
            <label for="admRuleSub">সাবটাইটেল</label>
            <input id="admRuleSub" type="text" value="${esc(r?.subtitle || "Game rules and regulations")}" placeholder="Game rules and regulations" />
          </div>
        </div>
        <div class="form-group">
          <label>গেমের ছবি (URL বা গ্যালারি থেকে ফাইল)</label>
          <input id="admRuleImg" value="${esc(initialImg.startsWith("data:") ? "" : initialImg)}" placeholder="https://... বা ./cat-br.jpg" />
          <input type="hidden" id="admRuleImgData" value="${initialImg.startsWith("data:") ? esc(initialImg) : ""}" />
          <div class="adm-img-upload-row">
            <img id="admRuleImgPreview" class="adm-img-preview-thumb" src="${esc(sanitizeSafeUrl(initialImg, true) || "./cat-br.jpg")}" alt="Rule Game Preview" referrerpolicy="no-referrer" />
            <label class="btn btn-sky btn-xs" for="admRuleImgFile" style="cursor:pointer;">ফাইল থেকে ছবি</label>
            <input id="admRuleImgFile" type="file" accept="image/*" class="hidden" />
            <button type="button" id="admRuleImgClear" class="btn btn-outline btn-xs hidden">রিসেট</button>
          </div>
          <span class="adm-img-size-hint">রেকমেন্ডেড সাইজ: 360×360 px (বর্গাকার 1:1)</span>
        </div>
        <div class="form-group">
          <label for="admRuleBody">বিস্তারিত নিয়মাবলী (Expandable Details)</label>
          <textarea id="admRuleBody" required rows="8" placeholder="১. নিয়ম এক...&#10;২. নিয়ম দুই...">${esc(r?.rules || "")}</textarea>
        </div>
        <div class="admin-btn-row">
          <button type="submit" id="admRuleSubmitBtn" class="btn btn-emerald">${isEditing ? "Rules আপডেট করুন" : "+ নতুন গেম Rules যোগ করুন"}</button>
          <button type="button" id="admRuleCancelBtn" class="btn btn-outline">বাতিল</button>
        </div>
      </form>
    </div>
  `;

  wireAdminMediaField({
    urlInputId: "admRuleImg",
    dataInputId: "admRuleImgData",
    fileInputId: "admRuleImgFile",
    previewImgId: "admRuleImgPreview",
    clearBtnId: "admRuleImgClear",
    fallbackUrl: "./cat-br.jpg",
    maxDim: 360,
    quality: 0.72,
    maxLength: 50000
  });

  populateAdminMediaField("admRuleImg", "admRuleImgData", "admRuleImgPreview", "admRuleImgClear", initialImg, "./cat-br.jpg");

  document.getElementById("admRuleCancelBtn")?.addEventListener("click", () => popAdminPage());

  document.getElementById("admRuleForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById("admRuleSubmitBtn");
    const item = {
      id: r?.id || `rule_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name: document.getElementById("admRuleName").value.trim(),
      subtitle: document.getElementById("admRuleSub").value.trim() || "Game rules and regulations",
      imageUrl: resolveAdminMediaValue("admRuleImg", "admRuleImgData", "./cat-br.jpg"),
      rules: document.getElementById("admRuleBody").value.trim()
    };

    const nextList = [...draftRules];
    if (isEditing) nextList[idx] = item;
    else nextList.push(item);

    if (submitBtn) submitBtn.disabled = true;
    try {
      await saveRulesToDb(nextList, isEditing ? "গেম Rules আপডেট হয়েছে!" : "নতুন গেম Rules যোগ হয়েছে!");
      popAdminPage();
    } catch (err) {
      if (submitBtn) submitBtn.disabled = false;
      showToast("Rules সেভ করতে সমস্যা হয়েছে: " + (err.message || ""), "error");
    }
  });
}

function renderAdminSupport(container) {
  const sl = state.appConfig?.socialLinks || DEFAULT_APP_CONFIG.socialLinks;
  container.innerHTML = `
    <div class="card-surface">
      <h3 class="card-title">Support ও সোশ্যাল মিডিয়া লিংক সেটিংস</h3>
      <p class="card-desc">ইউজার প্রোফাইলের <strong>Support</strong> অপশন এবং হোম স্ক্রিনের সোশ্যাল মিডিয়া বাটনগুলোতে নিচের সব চ্যানেল দেখাবে (যেগুলো খালি রাখবেন সেগুলো লুকানো থাকবে)।</p>
      <form id="admSupportLinksForm" class="stack-form">
        <div class="form-grid-2">
          <div class="form-group"><label for="supFb">Facebook Link</label><input id="supFb" type="text" maxlength="400" placeholder="https://facebook.com/..." value="${esc(sl.facebook || "")}" /></div>
          <div class="form-group"><label for="supTg">Telegram Link</label><input id="supTg" type="text" maxlength="400" placeholder="https://t.me/..." value="${esc(sl.telegram || "")}" /></div>
        </div>
        <div class="form-grid-2">
          <div class="form-group"><label for="supYt">YouTube Link</label><input id="supYt" type="text" maxlength="400" placeholder="https://youtube.com/..." value="${esc(sl.youtube || "")}" /></div>
          <div class="form-group"><label for="supWa">WhatsApp Link</label><input id="supWa" type="text" maxlength="400" placeholder="https://wa.me/8801..." value="${esc(sl.whatsapp || "")}" /></div>
        </div>
        <div class="form-grid-2">
          <div class="form-group"><label for="supIg">Instagram Link</label><input id="supIg" type="text" maxlength="400" placeholder="https://instagram.com/..." value="${esc(sl.instagram || "")}" /></div>
          <div class="form-group"><label for="supTk">TikTok Link</label><input id="supTk" type="text" maxlength="400" placeholder="https://tiktok.com/@..." value="${esc(sl.tiktok || "")}" /></div>
        </div>
        <div class="form-grid-2">
          <div class="form-group"><label for="supTw">Twitter (X) Link</label><input id="supTw" type="text" maxlength="400" placeholder="https://x.com/..." value="${esc(sl.twitter || "")}" /></div>
          <div class="form-group"><label for="supDc">Discord Link</label><input id="supDc" type="text" maxlength="400" placeholder="https://discord.gg/..." value="${esc(sl.discord || "")}" /></div>
        </div>
        <button type="submit" class="btn btn-primary btn-full">Support ও সোশ্যাল লিংক সেভ করুন</button>
      </form>
    </div>
  `;

  document.getElementById("admSupportLinksForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;
    try {
      const prevSl = state.appConfig?.socialLinks || {};
      const nextSocialLinks = {
        ...prevSl,
        facebook: normalizeBannerUrl(document.getElementById("supFb").value.trim()),
        telegram: normalizeBannerUrl(document.getElementById("supTg").value.trim()),
        youtube: normalizeBannerUrl(document.getElementById("supYt").value.trim()),
        whatsapp: normalizeBannerUrl(document.getElementById("supWa").value.trim()),
        instagram: normalizeBannerUrl(document.getElementById("supIg").value.trim()),
        tiktok: normalizeBannerUrl(document.getElementById("supTk").value.trim()),
        twitter: normalizeBannerUrl(document.getElementById("supTw").value.trim()),
        discord: normalizeBannerUrl(document.getElementById("supDc").value.trim())
      };
      await setDoc(doc(db, "app_config", "public"), { socialLinks: nextSocialLinks }, { merge: true });
      showToast("Support ও সব সোশ্যাল মিডিয়া লিংক সেভ হয়েছে!", "success");
    } catch (err) {
      showToast("Support লিংক সেভ ব্যর্থ: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function renderAdminPrivacyPolicy(container) {
  const pp = getPrivacyPolicyConfig();
  const draftRows = pp.sec2Rows.map((r) => ({ ...r }));
  const draftCards = pp.sec6Cards.map((c) => ({ ...c }));

  const g0 = pp.sec1Groups[0] || { heading: "Account information", items: [] };
  const g1 = pp.sec1Groups[1] || { heading: "Payment and wallet information", items: [] };
  const g2 = pp.sec1Groups[2] || { heading: "Match and activity information", items: [] };

  container.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
      <p class="row-sub" style="margin:0;">Privacy Policy পেজের প্রতিটি সেকশন, টেবিল, কার্ড এবং কন্টাক্ট বাটন এখান থেকে কন্ট্রোল করুন।</p>
      <button type="button" id="admPpLiveViewBtn" class="btn btn-sky btn-xs">লাইভ পেজ দেখুন</button>
    </div>

    <form id="admPrivacyPolicyForm" class="stack-form">
      <div class="card-surface">
        <h3 class="card-title">১. হেডার ও ব্র্যান্ডিং</h3>
        <div class="form-grid-2">
          <div class="form-group">
            <label for="admPpTitle">পেজ শিরোনাম (Heading)</label>
            <input id="admPpTitle" type="text" required value="${esc(pp.title)}" placeholder="Privacy Policy" />
          </div>
          <div class="form-group">
            <label for="admPpUpdated">Last updated তারিখ</label>
            <input id="admPpUpdated" type="text" required value="${esc(pp.lastUpdated)}" placeholder="November 2026" />
          </div>
        </div>
        <div class="form-group">
          <label for="admPpBrand">অ্যাপ / ব্র্যান্ডের নাম</label>
          <input id="admPpBrand" type="text" required value="${esc(pp.brandName)}" placeholder="BooyahDesk" />
        </div>
        <div class="form-group">
          <label for="admPpTagline">ফুটার সংক্ষিপ্ত বিবরণ (Short Description)</label>
          <textarea id="admPpTagline" rows="2">${esc(pp.tagline)}</textarea>
        </div>
        <div class="form-group">
          <label for="admPpIntro">উপরের ভূমিকা (Intro Paragraph)</label>
          <textarea id="admPpIntro" required rows="4">${esc(pp.introText)}</textarea>
        </div>
      </div>

      <div class="card-surface">
        <h3 class="card-title">২. Section 1 — Information we collect</h3>
        <div class="form-group">
          <label for="admPpSec1Title">Section 1 শিরোনাম</label>
          <input id="admPpSec1Title" type="text" required value="${esc(pp.sec1Title)}" />
        </div>
        <div class="form-group">
          <label for="admPpG0Head">সাব-সেকশন ১ শিরোনাম</label>
          <input id="admPpG0Head" type="text" value="${esc(g0.heading)}" />
        </div>
        <div class="form-group">
          <label for="admPpG0Items">সাব-সেকশন ১ পয়েন্টসমূহ (প্রতি লাইনে একটি পয়েন্ট)</label>
          <textarea id="admPpG0Items" rows="4">${esc(g0.items.join("\n"))}</textarea>
        </div>
        <div class="form-group">
          <label for="admPpG1Head">সাব-সেকশন ২ শিরোনাম</label>
          <input id="admPpG1Head" type="text" value="${esc(g1.heading)}" />
        </div>
        <div class="form-group">
          <label for="admPpG1Items">সাব-সেকশন ২ পয়েন্টসমূহ (প্রতি লাইনে একটি পয়েন্ট)</label>
          <textarea id="admPpG1Items" rows="4">${esc(g1.items.join("\n"))}</textarea>
        </div>
        <div class="form-group">
          <label for="admPpG2Head">সাব-সেকশন ৩ শিরোনাম</label>
          <input id="admPpG2Head" type="text" value="${esc(g2.heading)}" />
        </div>
        <div class="form-group">
          <label for="admPpG2Items">সাব-সেকশন ৩ পয়েন্টসমূহ (প্রতি লাইনে একটি পয়েন্ট)</label>
          <textarea id="admPpG2Items" rows="4">${esc(g2.items.join("\n"))}</textarea>
        </div>
      </div>

      <div class="card-surface">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <h3 class="card-title" style="margin:0;">৩. Section 2 — তথ্য ব্যবহার টেবিল</h3>
          <button type="button" id="admPpAddRowBtn" class="btn btn-emerald btn-xs">+ নতুন সারি</button>
        </div>
        <div class="form-group">
          <label for="admPpSec2Title">Section 2 শিরোনাম</label>
          <input id="admPpSec2Title" type="text" required value="${esc(pp.sec2Title)}" />
        </div>
        <div id="admPpSec2RowsWrap"></div>
      </div>

      <div class="card-surface">
        <h3 class="card-title">৪. Section 3, 4 ও 5 — Sharing, Security ও Retention</h3>
        <div class="form-group">
          <label for="admPpSec3Title">Section 3 শিরোনাম</label>
          <input id="admPpSec3Title" type="text" value="${esc(pp.sec3Title)}" />
        </div>
        <div class="form-group">
          <label for="admPpSec3Items">Section 3 পয়েন্টসমূহ (প্রতি লাইনে একটি; খালি রাখলে লুকাবে)</label>
          <textarea id="admPpSec3Items" rows="3">${esc(pp.sec3Items.join("\n"))}</textarea>
        </div>
        <div class="form-group">
          <label for="admPpSec4Title">Section 4 শিরোনাম</label>
          <input id="admPpSec4Title" type="text" required value="${esc(pp.sec4Title)}" />
        </div>
        <div class="form-group">
          <label for="admPpSec4Items">Security পয়েন্টসমূহ (প্রতি লাইনে একটি পয়েন্ট)</label>
          <textarea id="admPpSec4Items" required rows="5">${esc(pp.sec4Items.join("\n"))}</textarea>
        </div>
        <div class="form-group">
          <label for="admPpSec4Alert">হলুদ সতর্কবার্তা বক্স (Security Callout)</label>
          <textarea id="admPpSec4Alert" rows="3">${esc(pp.sec4Alert)}</textarea>
        </div>
        <div class="form-group">
          <label for="admPpSec5Title">Section 5 শিরোনাম</label>
          <input id="admPpSec5Title" type="text" value="${esc(pp.sec5Title)}" />
        </div>
        <div class="form-group">
          <label for="admPpSec5Items">Data Retention পয়েন্টসমূহ (প্রতি লাইনে একটি)</label>
          <textarea id="admPpSec5Items" rows="3">${esc(pp.sec5Items.join("\n"))}</textarea>
        </div>
      </div>

      <div class="card-surface">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <h3 class="card-title" style="margin:0;">৫. Section 6 — Your rights and choices</h3>
          <button type="button" id="admPpAddCardBtn" class="btn btn-emerald btn-xs">+ নতুন কার্ড</button>
        </div>
        <div class="form-group">
          <label for="admPpSec6Title">Section 6 শিরোনাম</label>
          <input id="admPpSec6Title" type="text" value="${esc(pp.sec6Title)}" />
        </div>
        <div id="admPpSec6CardsWrap"></div>
      </div>

      <div class="card-surface">
        <h3 class="card-title">৬. Section 7, 8 ও 9 — Storage, Updates ও Contact</h3>
        <div class="form-group">
          <label for="admPpSec7Title">Section 7 শিরোনাম</label>
          <input id="admPpSec7Title" type="text" value="${esc(pp.sec7Title)}" />
        </div>
        <div class="form-group">
          <label for="admPpSec7Text">Section 7 বিস্তারিত</label>
          <textarea id="admPpSec7Text" rows="3">${esc(pp.sec7Text)}</textarea>
        </div>
        <div class="form-group">
          <label for="admPpSec8Title">Section 8 শিরোনাম</label>
          <input id="admPpSec8Title" type="text" value="${esc(pp.sec8Title)}" />
        </div>
        <div class="form-group">
          <label for="admPpSec8Text">Section 8 বিস্তারিত</label>
          <textarea id="admPpSec8Text" rows="3">${esc(pp.sec8Text)}</textarea>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label for="admPpSec9Title">Section 9 শিরোনাম</label>
            <input id="admPpSec9Title" type="text" value="${esc(pp.sec9Title)}" />
          </div>
          <div class="form-group">
            <label for="admPpContactPrompt">যোগাযোগের নির্দেশনা</label>
            <input id="admPpContactPrompt" type="text" value="${esc(pp.contactPrompt)}" />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label for="admPpTelegram">Telegram Support লিংক</label>
            <input id="admPpTelegram" type="text" maxlength="300" value="${esc(pp.telegramUrl)}" placeholder="https://t.me/..." />
          </div>
          <div class="form-group">
            <label for="admPpEmail">Support Email</label>
            <input id="admPpEmail" type="email" maxlength="140" value="${esc(pp.contactEmail)}" placeholder="support@booyahdesk.com" />
          </div>
        </div>
        <div class="form-group">
          <label for="admPpSupportLabel">তৃতীয় বাটনের লেখা (Support page)</label>
          <input id="admPpSupportLabel" type="text" value="${esc(pp.supportPageLabel)}" placeholder="Support page" />
        </div>
        <div class="admin-btn-row" style="margin-top:12px;">
          <button type="submit" id="admPpSaveBtn" class="btn btn-primary" style="flex:1;">Privacy Policy সেভ করুন</button>
          <button type="button" id="admPpResetDefaultBtn" class="btn btn-outline">ডিফল্ট রিসেট</button>
        </div>
      </div>
    </form>
  `;

  const renderTableRowsEditor = () => {
    const wrap = document.getElementById("admPpSec2RowsWrap");
    if (!wrap) return;
    wrap.innerHTML = draftRows
      .map(
        (r, i) => `
      <div class="adm-pp-pair-row">
        <div class="form-group"><label>Purpose #${i + 1}</label><input type="text" class="adm-pp-r-purpose" data-idx="${i}" value="${esc(r.purpose)}" /></div>
        <div class="form-group"><label>Information used</label><input type="text" class="adm-pp-r-info" data-idx="${i}" value="${esc(r.infoUsed)}" /></div>
        <button type="button" class="btn btn-danger btn-xs adm-pp-r-del" data-idx="${i}">&#10005;</button>
      </div>`
      )
      .join("");
  };

  const renderRightsCardsEditor = () => {
    const wrap = document.getElementById("admPpSec6CardsWrap");
    if (!wrap) return;
    wrap.innerHTML = draftCards
      .map(
        (c, i) => `
      <div class="adm-pp-pair-row">
        <div class="form-group"><label>অধিকার শিরোনাম #${i + 1}</label><input type="text" class="adm-pp-c-title" data-idx="${i}" value="${esc(c.title)}" /></div>
        <div class="form-group"><label>বর্ণনা</label><input type="text" class="adm-pp-c-desc" data-idx="${i}" value="${esc(c.desc)}" /></div>
        <button type="button" class="btn btn-danger btn-xs adm-pp-c-del" data-idx="${i}">&#10005;</button>
      </div>`
      )
      .join("");
  };

  renderTableRowsEditor();
  renderRightsCardsEditor();

  document.getElementById("admPpSec2RowsWrap")?.addEventListener("input", (e) => {
    const i = Number(e.target.dataset.idx);
    if (Number.isNaN(i) || !draftRows[i]) return;
    if (e.target.classList.contains("adm-pp-r-purpose")) draftRows[i].purpose = e.target.value;
    else if (e.target.classList.contains("adm-pp-r-info")) draftRows[i].infoUsed = e.target.value;
  });

  document.getElementById("admPpSec2RowsWrap")?.addEventListener("click", (e) => {
    const del = e.target.closest(".adm-pp-r-del");
    if (!del) return;
    const i = Number(del.dataset.idx);
    if (!Number.isNaN(i) && draftRows.length > 1) {
      draftRows.splice(i, 1);
      renderTableRowsEditor();
    }
  });

  document.getElementById("admPpAddRowBtn")?.addEventListener("click", () => {
    draftRows.push({ purpose: "", infoUsed: "" });
    renderTableRowsEditor();
  });

  document.getElementById("admPpSec6CardsWrap")?.addEventListener("input", (e) => {
    const i = Number(e.target.dataset.idx);
    if (Number.isNaN(i) || !draftCards[i]) return;
    if (e.target.classList.contains("adm-pp-c-title")) draftCards[i].title = e.target.value;
    else if (e.target.classList.contains("adm-pp-c-desc")) draftCards[i].desc = e.target.value;
  });

  document.getElementById("admPpSec6CardsWrap")?.addEventListener("click", (e) => {
    const del = e.target.closest(".adm-pp-c-del");
    if (!del) return;
    const i = Number(del.dataset.idx);
    if (!Number.isNaN(i)) {
      draftCards.splice(i, 1);
      renderRightsCardsEditor();
    }
  });

  document.getElementById("admPpAddCardBtn")?.addEventListener("click", () => {
    draftCards.push({ title: "", desc: "" });
    renderRightsCardsEditor();
  });

  document.getElementById("admPpLiveViewBtn")?.addEventListener("click", () => {
    state.privacyReturnView = "admin";
    navigateTo("privacy");
  });

  document.getElementById("admPpResetDefaultBtn")?.addEventListener("click", async () => {
    const btn = document.getElementById("admPpResetDefaultBtn");
    if (btn) btn.disabled = true;
    try {
      const defPp = structuredClone(DEFAULT_APP_CONFIG.privacyPolicy);
      await setDoc(doc(db, "app_config", "public"), { privacyPolicy: defPp }, { merge: true });
      state.appConfig.privacyPolicy = defPp;
      renderAdminPrivacyPolicy(container);
      showToast("Privacy Policy ডিফল্ট ফরম্যাটে রিসেট হয়েছে!", "success");
    } catch (err) {
      if (btn) btn.disabled = false;
      showToast("রিসেট ব্যর্থ: " + (err.message || ""), "error");
    }
  });

  document.getElementById("admPrivacyPolicyForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById("admPpSaveBtn");
    if (submitBtn) submitBtn.disabled = true;
    try {
      const splitLines = (id) =>
        (document.getElementById(id)?.value || "")
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean);

      const sec1Groups = [
        { heading: document.getElementById("admPpG0Head").value.trim() || "Account information", items: splitLines("admPpG0Items") },
        { heading: document.getElementById("admPpG1Head").value.trim() || "Payment and wallet information", items: splitLines("admPpG1Items") },
        { heading: document.getElementById("admPpG2Head").value.trim() || "Match and activity information", items: splitLines("admPpG2Items") }
      ].filter((g) => g.items.length > 0);

      const payload = {
        title: document.getElementById("admPpTitle").value.trim() || "Privacy Policy",
        lastUpdated: document.getElementById("admPpUpdated").value.trim() || "November 2026",
        brandName: document.getElementById("admPpBrand").value.trim() || "BooyahDesk",
        tagline: document.getElementById("admPpTagline").value.trim(),
        introText: document.getElementById("admPpIntro").value.trim(),
        sec1Title: document.getElementById("admPpSec1Title").value.trim() || "Information we collect",
        sec1Groups: sec1Groups.length ? sec1Groups : structuredClone(DEFAULT_APP_CONFIG.privacyPolicy.sec1Groups),
        sec2Title: document.getElementById("admPpSec2Title").value.trim() || "How we use your information",
        sec2Rows: draftRows.filter((r) => r.purpose.trim() || r.infoUsed.trim()),
        sec3Title: document.getElementById("admPpSec3Title").value.trim() || "Who we share information with",
        sec3Items: splitLines("admPpSec3Items"),
        sec4Title: document.getElementById("admPpSec4Title").value.trim() || "Data security",
        sec4Items: splitLines("admPpSec4Items"),
        sec4Alert: document.getElementById("admPpSec4Alert").value.trim(),
        sec5Title: document.getElementById("admPpSec5Title").value.trim() || "Data retention",
        sec5Items: splitLines("admPpSec5Items"),
        sec6Title: document.getElementById("admPpSec6Title").value.trim() || "Your rights and choices",
        sec6Cards: draftCards.filter((c) => c.title.trim() || c.desc.trim()),
        sec7Title: document.getElementById("admPpSec7Title").value.trim() || "Cookies and local storage",
        sec7Text: document.getElementById("admPpSec7Text").value.trim(),
        sec8Title: document.getElementById("admPpSec8Title").value.trim() || "Changes to this policy",
        sec8Text: document.getElementById("admPpSec8Text").value.trim(),
        sec9Title: document.getElementById("admPpSec9Title").value.trim() || "Contact us",
        contactPrompt: document.getElementById("admPpContactPrompt").value.trim() || "Questions or requests about this policy can be sent to:",
        telegramUrl: normalizeBannerUrl(document.getElementById("admPpTelegram").value.trim()),
        contactEmail: document.getElementById("admPpEmail").value.trim(),
        supportPageLabel: document.getElementById("admPpSupportLabel").value.trim() || "Support page",
        text: document.getElementById("admPpIntro").value.trim()
      };

      const prevSl = state.appConfig?.socialLinks || {};
      await setDoc(
        doc(db, "app_config", "public"),
        {
          privacyPolicy: payload,
          socialLinks: { ...prevSl, privacyPolicyText: payload.introText }
        },
        { merge: true }
      );
      state.appConfig.privacyPolicy = payload;
      showToast("Privacy Policy আপডেট ও সেভ হয়েছে!", "success");
    } catch (err) {
      showToast("Privacy Policy সেভ ব্যর্থ: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function renderAdminDeveloperInfo(container) {
  const dev = {
    ...DEFAULT_APP_CONFIG.developerInfo,
    ...(state.appConfig?.developerInfo || {})
  };

  container.innerHTML = `
    <div class="card-surface">
      <h3 class="card-title">Developer Info কাস্টমাইজেশন</h3>
      <p class="card-desc">প্রোফাইলের <strong>ABOUT → Developer Info</strong> অপশনে ইউজাররা যেসব তথ্য দেখতে পাবে, তার সব লেখা এখান থেকে ইচ্ছেমতো পরিবর্তন করুন।</p>
      <form id="admDeveloperInfoForm" class="stack-form">
        <div class="form-grid-2">
          <div class="form-group">
            <label for="admDevTitle">মোডাল শিরোনাম</label>
            <input id="admDevTitle" type="text" required value="${esc(dev.title)}" />
          </div>
          <div class="form-group">
            <label for="admDevBrand">ব্র্যান্ড / অ্যাপ নাম</label>
            <input id="admDevBrand" type="text" required value="${esc(dev.brandTitle)}" />
          </div>
        </div>
        <div class="form-group">
          <label for="admDevSub">পরিচিতি / সাবটাইটেল</label>
          <textarea id="admDevSub" rows="2">${esc(dev.subtitle)}</textarea>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label for="admDevName">Developer নাম / টিম</label>
            <input id="admDevName" type="text" value="${esc(dev.developerName)}" />
          </div>
          <div class="form-group">
            <label for="admDevPlatform">Platform</label>
            <input id="admDevPlatform" type="text" value="${esc(dev.platform)}" />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label for="admDevWebsite">Website URL</label>
            <input id="admDevWebsite" type="text" maxlength="200" value="${esc(dev.website)}" />
          </div>
          <div class="form-group">
            <label for="admDevVersion">Version</label>
            <input id="admDevVersion" type="text" maxlength="40" value="${esc(dev.version)}" />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label for="admDevEngine">Core Engine / বৈশিষ্ট্য</label>
            <input id="admDevEngine" type="text" value="${esc(dev.coreEngine)}" />
          </div>
          <div class="form-group">
            <label for="admDevEmail">Contact / ইমেইল (ঐচ্ছিক)</label>
            <input id="admDevEmail" type="text" maxlength="140" value="${esc(dev.contactEmail)}" placeholder="support@..." />
          </div>
        </div>
        <div class="form-group">
          <label for="admDevExtraHead">নিচের কার্ডের শিরোনাম</label>
          <input id="admDevExtraHead" type="text" value="${esc(dev.extraHeading)}" />
        </div>
        <div class="form-group">
          <label for="admDevExtraText">নিচের কার্ডের বিস্তারিত লেখা</label>
          <textarea id="admDevExtraText" rows="3">${esc(dev.extraText)}</textarea>
        </div>
        <div class="admin-btn-row">
          <button type="submit" class="btn btn-primary">Developer Info সেভ করুন</button>
          <button type="button" id="admDevPreviewBtn" class="btn btn-sky">প্রিভিউ দেখুন</button>
        </div>
      </form>
    </div>
  `;

  const collectDevPayload = () => ({
    title: document.getElementById("admDevTitle").value.trim() || "Developer Info",
    brandTitle: document.getElementById("admDevBrand").value.trim(),
    subtitle: document.getElementById("admDevSub").value.trim(),
    developerName: document.getElementById("admDevName").value.trim(),
    platform: document.getElementById("admDevPlatform").value.trim(),
    website: document.getElementById("admDevWebsite").value.trim(),
    version: document.getElementById("admDevVersion").value.trim(),
    coreEngine: document.getElementById("admDevEngine").value.trim(),
    contactEmail: document.getElementById("admDevEmail").value.trim(),
    extraHeading: document.getElementById("admDevExtraHead").value.trim(),
    extraText: document.getElementById("admDevExtraText").value.trim()
  });

  document.getElementById("admDevPreviewBtn")?.addEventListener("click", () => {
    pushAdminPage({ type: "dev_preview", data: collectDevPayload() });
  });

  document.getElementById("admDeveloperInfoForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;
    try {
      const payload = collectDevPayload();
      await setDoc(doc(db, "app_config", "public"), { developerInfo: payload }, { merge: true });
      showToast("Developer Info আপডেট ও সেভ হয়েছে!", "success");
    } catch (err) {
      showToast("Developer Info সেভ ব্যর্থ: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function renderAdminPaymentSettings(container) {
  const cfg = state.appConfig || DEFAULT_APP_CONFIG;
  const lim = cfg.limits || DEFAULT_APP_CONFIG.limits;
  const pm = cfg.paymentMethods || DEFAULT_APP_CONFIG.paymentMethods;
  const startVal = lim.withdrawStartTime || "09:00";
  const endVal = lim.withdrawEndTime || "22:00";

  container.innerHTML = `
    <div class="card-surface">
      <h3 class="card-title">Payment, Deposit ও Withdraw সেটিংস</h3>
      <p class="card-desc">bKash, Nagad ও Rocket পেমেন্ট নম্বর এবং ডিপোজিট ও উইথড্র লিমিট ও চালু থাকার সময় এখান থেকে নিয়ন্ত্রণ করুন।</p>
      <form id="admPaymentSettingsForm" class="stack-form">
        <div class="form-grid-2">
          <div class="form-group"><label for="payBkash">bKash নম্বর</label><input id="payBkash" type="text" maxlength="20" value="${esc(pm.bkash?.number || "")}" placeholder="017..." /></div>
          <div class="form-group"><label for="payNagad">Nagad নম্বর</label><input id="payNagad" type="text" maxlength="20" value="${esc(pm.nagad?.number || "")}" placeholder="018..." /></div>
        </div>
        <div class="form-group">
          <label for="payRocket">Rocket নম্বর</label>
          <input id="payRocket" type="text" maxlength="20" value="${esc(pm.rocket?.number || "")}" placeholder="019..." />
        </div>
        <div class="form-grid-2">
          <div class="form-group"><label for="payMinDep">সর্বনিম্ন ডিপোজিট (৳)</label><input id="payMinDep" type="number" min="10" max="100000" required value="${lim.minDeposit ?? 20}" /></div>
          <div class="form-group"><label for="payMaxDep">সর্বোচ্চ ডিপোজিট (৳)</label><input id="payMaxDep" type="number" min="10" max="100000" required value="${lim.maxDeposit ?? 25000}" /></div>
        </div>
        <div class="form-grid-2">
          <div class="form-group"><label for="payMinWd">সর্বনিম্ন উইথড্র (৳)</label><input id="payMinWd" type="number" min="10" max="100000" required value="${lim.minWithdraw ?? 50}" /></div>
          <div class="form-group"><label for="payMaxWd">সর্বোচ্চ উইথড্র (৳)</label><input id="payMaxWd" type="number" min="10" max="100000" required value="${lim.maxWithdraw ?? 25000}" /></div>
        </div>
        <div class="form-grid-2">
          <div class="form-group"><label for="payMaxWdPerDay">দিনে সর্বোচ্চ উইথড্র লিমিট (০ = সীমাহীন)</label><input id="payMaxWdPerDay" type="number" min="0" max="50" required value="${lim.maxWithdrawPerDay ?? 2}" /></div>
          <div class="form-group">
            <label for="payWdTimeEnabled">উইথড্র টাইম উইন্ডো চালু?</label>
            <select id="payWdTimeEnabled">
              <option value="false" ${!lim.withdrawTimeEnabled ? "selected" : ""}>না (২৪ ঘণ্টা চালু)</option>
              <option value="true" ${lim.withdrawTimeEnabled ? "selected" : ""}>হ্যাঁ (নির্দিষ্ট সময়)</option>
            </select>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-group"><label for="payWdStart">উইথড্র শুরুর সময় (BD)</label><input id="payWdStart" type="time" value="${esc(startVal)}" /></div>
          <div class="form-group"><label for="payWdEnd">উইথড্র শেষের সময় (BD)</label><input id="payWdEnd" type="time" value="${esc(endVal)}" /></div>
        </div>
        <p id="payWdPreviewHint" class="row-sub" style="margin:0;color:#38bdf8;font-weight:600;"></p>
        <button type="submit" class="btn btn-primary btn-full">পেমেন্ট ও ডিপোজিট/উইথড্র সেটিংস সেভ করুন</button>
      </form>
    </div>
  `;

  const updateWindowPreview = () => {
    const hintEl = document.getElementById("payWdPreviewHint");
    if (!hintEl) return;
    const isOn = document.getElementById("payWdTimeEnabled")?.value === "true";
    const s = document.getElementById("payWdStart")?.value || "09:00";
    const en = document.getElementById("payWdEnd")?.value || "22:00";
    hintEl.textContent = isOn
      ? `ইউজাররা দেখতে পাবে: ${formatWithdrawWindowBD(s, en)}`
      : "ইউজাররা দেখতে পাবে: ২৪ ঘণ্টা খোলা";
  };
  updateWindowPreview();
  document.getElementById("payWdTimeEnabled")?.addEventListener("change", updateWindowPreview);
  document.getElementById("payWdStart")?.addEventListener("input", updateWindowPreview);
  document.getElementById("payWdEnd")?.addEventListener("input", updateWindowPreview);

  document.getElementById("admPaymentSettingsForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const minDeposit = Number(document.getElementById("payMinDep").value);
    const maxDeposit = Number(document.getElementById("payMaxDep").value);
    const minWithdraw = Number(document.getElementById("payMinWd").value);
    const maxWithdraw = Number(document.getElementById("payMaxWd").value);
    const maxWithdrawPerDay = Math.min(50, Math.max(0, Number(document.getElementById("payMaxWdPerDay").value || 0)));
    const withdrawTimeEnabled = document.getElementById("payWdTimeEnabled").value === "true";
    const withdrawStartTime = document.getElementById("payWdStart").value || "09:00";
    const withdrawEndTime = document.getElementById("payWdEnd").value || "22:00";

    if (!Number.isFinite(minDeposit) || !Number.isFinite(maxDeposit) || minDeposit < 10 || maxDeposit > 100000 || minDeposit > maxDeposit) {
      return showToast("ডিপোজিট লিমিট সঠিক দিন (সর্বনিম্ন ১০ এবং সর্বোচ্চ ১,০০,০০০-এর মধ্যে)।", "warning");
    }
    if (!Number.isFinite(minWithdraw) || !Number.isFinite(maxWithdraw) || minWithdraw < 10 || maxWithdraw > 100000 || minWithdraw > maxWithdraw) {
      return showToast("উইথড্র লিমিট সঠিক দিন (সর্বনিম্ন ১০ এবং সর্বোচ্চ ১,০০,০০০-এর মধ্যে)।", "warning");
    }

    if (submitBtn) submitBtn.disabled = true;
    try {
      await setDoc(
        doc(db, "app_config", "public"),
        {
          paymentMethods: {
            bkash: { number: document.getElementById("payBkash").value.trim(), type: "Personal", active: true },
            nagad: { number: document.getElementById("payNagad").value.trim(), type: "Personal", active: true },
            rocket: { number: document.getElementById("payRocket").value.trim(), type: "Personal", active: true }
          },
          limits: {
            ...state.appConfig.limits,
            minDeposit,
            maxDeposit,
            minWithdraw,
            maxWithdraw,
            maxWithdrawPerDay,
            withdrawTimeEnabled,
            withdrawStartTime,
            withdrawEndTime
          }
        },
        { merge: true }
      );
      showToast("Payment ও Deposit/Withdraw সেটিংস সেভ হয়েছে!", "success");
    } catch (err) {
      showToast("পেমেন্ট সেটিংস সেভ করতে সমস্যা হয়েছে: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function renderAdminImagePreviewPage(container, src, title = "ছবির প্রিভিউ") {
  const safeSrc = sanitizeSafeUrl(src, true);
  container.innerHTML = `
    <div class="card-surface">
      <div class="adm-fullpage-image-box">
        ${
          safeSrc
            ? `<img src="${esc(safeSrc)}" alt="${esc(title)}" referrerpolicy="no-referrer" />`
            : `<div class="empty-state">ছবি পাওয়া যায়নি।</div>`
        }
      </div>
      <div class="admin-btn-row" style="margin-top:14px;">
        <button type="button" id="admImgPreviewBackBtn" class="btn btn-outline btn-full">ফিরে যান</button>
      </div>
    </div>
  `;
  document.getElementById("admImgPreviewBackBtn")?.addEventListener("click", () => popAdminPage());
}

function renderAdminTextPreviewPage(container, title, body) {
  container.innerHTML = `
    <div class="card-surface">
      <div class="ch-rules-modal-box">
        <p class="ch-rules-modal-sub">${esc(title || "প্রিভিউ")}</p>
        <div class="ch-rules-modal-body">${esc(body || "")}</div>
      </div>
      <div class="admin-btn-row" style="margin-top:14px;">
        <button type="button" id="admTextPreviewBackBtn" class="btn btn-outline btn-full">ফিরে যান</button>
      </div>
    </div>
  `;
  document.getElementById("admTextPreviewBackBtn")?.addEventListener("click", () => popAdminPage());
}

function renderAdminDevPreviewPage(container, data) {
  const dev = {
    ...DEFAULT_APP_CONFIG.developerInfo,
    ...(state.appConfig?.developerInfo || {}),
    ...(data || {})
  };
  const infoRows = [
    dev.developerName ? `<div><strong>Developer:</strong> ${esc(dev.developerName)}</div>` : "",
    dev.platform ? `<div><strong>Platform:</strong> ${esc(dev.platform)}</div>` : "",
    dev.website ? `<div><strong>Website:</strong> ${esc(dev.website)}</div>` : "",
    dev.coreEngine ? `<div><strong>Core Engine:</strong> ${esc(dev.coreEngine)}</div>` : "",
    dev.version ? `<div><strong>Version:</strong> ${esc(dev.version)}</div>` : "",
    dev.contactEmail ? `<div><strong>Contact:</strong> ${esc(dev.contactEmail)}</div>` : ""
  ]
    .filter(Boolean)
    .join("");

  container.innerHTML = `
    <div class="card-surface">
      <div class="stack-form">
        <div class="admin-item-card" style="margin:0;">
          ${dev.brandTitle ? `<h4 class="card-title" style="margin-bottom:4px;">${esc(dev.brandTitle)}</h4>` : ""}
          ${dev.subtitle ? `<p class="row-sub" style="white-space:pre-line;">${esc(dev.subtitle)}</p>` : ""}
          ${infoRows ? `<div style="margin-top:10px;display:flex;flex-direction:column;gap:6px;" class="row-sub">${infoRows}</div>` : ""}
        </div>
        ${
          dev.extraHeading || dev.extraText
            ? `<div class="admin-item-card" style="margin:0;">
                 ${dev.extraHeading ? `<strong>${esc(dev.extraHeading)}</strong>` : ""}
                 ${dev.extraText ? `<p class="row-sub" style="margin-top:4px;white-space:pre-line;">${esc(dev.extraText)}</p>` : ""}
               </div>`
            : ""
        }
      </div>
      <div class="admin-btn-row" style="margin-top:14px;">
        <button type="button" id="admDevPreviewBackBtn" class="btn btn-outline btn-full">ফিরে যান</button>
      </div>
    </div>
  `;
  document.getElementById("admDevPreviewBackBtn")?.addEventListener("click", () => popAdminPage());
}

// Admin click delegates (Full-Screen Hub + Page Stack Navigation & Actions)
function setupAdminDelegation() {
  // Delegated click animation on action buttons & cards inside Admin Panel
  document.getElementById("view-admin")?.addEventListener("click", (e) => {
    const targetBtn = e.target.closest(".btn, .adm-accordion-btn, .adm-hub-card, .adm-menu-card");
    if (!targetBtn) return;
    targetBtn.classList.remove("is-adm-clicked");
    void targetBtn.offsetWidth;
    targetBtn.classList.add("is-adm-clicked");
    setTimeout(() => targetBtn.classList.remove("is-adm-clicked"), 420);
  });

  document.getElementById("adminPasscodeForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const inputEl = document.getElementById("adminPasscodeInput");
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const entered = String(inputEl?.value || "").trim();
    if (!entered || !state.isAdmin) return;

    if (submitBtn) submitBtn.disabled = true;
    try {
      let unlocked = false;
      let matchedHash = "";
      if (isActiveRootOwner(state.user)) {
        unlocked = entered === state.adminPasscode;
      } else if (state.delegatedAdminRole) {
        const role = state.delegatedAdminRole;
        if (!role.passHash || !role.passSalt) {
          showToast("এই অ্যাকাউন্টের জন্য এখনো অ্যাডমিন পাসওয়ার্ড সেট করা হয়নি।", "warning");
          return;
        }
        const enteredHash = await hashRolePasscode(entered, role.passSalt);
        unlocked = enteredHash === role.passHash;
        if (unlocked) matchedHash = role.passHash;
      }

      if (unlocked) {
        state.adminUnlocked = true;
        state.unlockedPassHash = matchedHash;
        state.adminPageStack = [];
        if (inputEl) inputEl.value = "";
        renderAdminView(true);
        showToast("অ্যাডমিন প্যানেল আনলক হয়েছে!", "success");
        requestNotificationPermissionPrompt(false);
      } else {
        showToast("ভুল পাসওয়ার্ড / পাসকোড!", "error");
      }
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  document.getElementById("adminExitToAppBtn")?.addEventListener("click", () => {
    closeAdminFullscreenTextEditor(false);
    state.adminPageStack = [];
    navigateTo("profile");
  });

  document.getElementById("adminSubPageBackBtn")?.addEventListener("click", () => {
    popAdminPage();
  });

  document.getElementById("lockAdminBtn")?.addEventListener("click", () => {
    closeAdminFullscreenTextEditor(false);
    state.adminUnlocked = false;
    state.adminPageStack = [];
    renderAdminView(true);
  });

  const admTabContent = document.getElementById("adminTabContent");
  admTabContent?.addEventListener("focusin", (e) => {
    const ta = e.target.closest("textarea");
    if (ta && admTabContent.contains(ta)) {
      openAdminFullscreenTextEditor(ta);
    }
  });
  admTabContent?.addEventListener("click", (e) => {
    const ta = e.target.closest("textarea");
    if (ta && admTabContent.contains(ta)) {
      openAdminFullscreenTextEditor(ta);
    }
  });

  document.getElementById("admFullTextInput")?.addEventListener("input", () => {
    const input = document.getElementById("admFullTextInput");
    const targetEl = adminTextEditorSession.targetEl;
    if (input && targetEl && targetEl.value !== input.value) {
      targetEl.value = input.value;
      targetEl.dispatchEvent(new Event("input", { bubbles: true }));
    }
    updateAdminTextEditorFooterUI();
  });

  document.getElementById("admFullTextBackBtn")?.addEventListener("click", () => {
    closeAdminFullscreenTextEditor(true);
  });

  document.getElementById("admFullTextDoneBtn")?.addEventListener("click", () => {
    closeAdminFullscreenTextEditor(true);
  });

  document.getElementById("admFullTextResetBtn")?.addEventListener("click", () => {
    const input = document.getElementById("admFullTextInput");
    const targetEl = adminTextEditorSession.targetEl;
    if (!input) return;
    input.value = adminTextEditorSession.initialValue;
    if (targetEl) {
      targetEl.value = input.value;
      targetEl.dispatchEvent(new Event("input", { bubbles: true }));
    }
    updateAdminTextEditorFooterUI();
    input.focus({ preventScroll: true });
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isAdminTextEditorOpen()) {
      e.preventDefault();
      closeAdminFullscreenTextEditor(true);
    }
  });

  document.getElementById("adminHubBody")?.addEventListener("click", (e) => {
    const hubCard = e.target.closest("[data-adm-hub-open]");
    if (!hubCard) return;
    const type = hubCard.dataset.admHubOpen;
    if (type) pushAdminPage({ type });
  });

  document.getElementById("adminSubPageAction")?.addEventListener("click", (e) => {
    const goHub = e.target.closest("[data-adm-go-hub]");
    if (goHub) {
      resetAdminPages();
      return;
    }
    const openMatchFormBtn = e.target.closest("[data-adm-open-match-form]");
    if (openMatchFormBtn) {
      pushAdminPage({
        type: "match_form",
        categoryId: openMatchFormBtn.dataset.admOpenMatchForm || "all",
        matchId: ""
      });
      return;
    }
    const openRuleFormBtn = e.target.closest("[data-adm-open-rule-form]");
    if (openRuleFormBtn) {
      const raw = openRuleFormBtn.dataset.admOpenRuleForm;
      pushAdminPage({
        type: "rule_form",
        ruleIdx: raw === "new" ? -1 : Number(raw)
      });
    }
  });

  document.getElementById("adminTabContent")?.addEventListener("click", async (e) => {
    // Admin Custom Challenge Filters & Auto-Seen on Unread Cards
    const admChFilterBtn = e.target.closest("[data-adm-ch-filter]");
    if (admChFilterBtn) {
      state.adminChallengeFilter = admChFilterBtn.dataset.admChFilter;
      renderAdminView(true);
      return;
    }
    const admChCardEl = e.target.closest("[data-adm-ch-card]");
    if (admChCardEl && admChCardEl.dataset.unseen === "1") {
      const seenCid = admChCardEl.dataset.admChCard;
      const localC = state.customChallenges.find((x) => x.id === seenCid);
      if (localC) localC.adminSeen = true;
      admChCardEl.dataset.unseen = "0";
      admChCardEl.classList.remove("adm-ch-card-unseen");
      admChCardEl.classList.add("adm-ch-card-seen");
      updateDoc(doc(db, "custom_challenges", seenCid), { adminSeen: true }).catch(() => {});
      if (e.target.closest("[data-adm-ch-mark-seen]")) {
        renderAdminView(true);
        return;
      }
    }

    // Generic full-screen sub-page openers (Content, Settings, Top-Up Settings, Create Match Rules, etc.)
    const openPageBtn = e.target.closest("[data-adm-open-page]");
    if (openPageBtn) {
      const targetType = openPageBtn.dataset.admOpenPage;
      if (targetType) pushAdminPage({ type: targetType });
      return;
    }

    // Admin Matches -> Category Grid click -> Full-Screen Category Matches Page
    const matchCatBtn = e.target.closest("[data-adm-match-cat]");
    if (matchCatBtn) {
      pushAdminPage({ type: "matches_cat", categoryId: matchCatBtn.dataset.admMatchCat || "all" });
      return;
    }

    // Admin Matches -> "+ নতুন ম্যাচ" -> Full-Screen Match Form Page
    const openMatchFormBtn = e.target.closest("[data-adm-open-match-form]");
    if (openMatchFormBtn) {
      pushAdminPage({
        type: "match_form",
        categoryId: openMatchFormBtn.dataset.admOpenMatchForm || "all",
        matchId: ""
      });
      return;
    }

    // Category Card -> Full-Screen Category Add/Edit Page
    const catOpen = e.target.closest("[data-adm-cat-open]");
    if (catOpen) {
      pushAdminPage({ type: "category_form", catId: catOpen.dataset.admCatOpen || "new" });
      return;
    }

    // Game Rules -> Full-Screen Add/Edit Rule Page
    const ruleFormBtn = e.target.closest("[data-adm-open-rule-form]");
    if (ruleFormBtn) {
      const raw = ruleFormBtn.dataset.admOpenRuleForm;
      pushAdminPage({ type: "rule_form", ruleIdx: raw === "new" ? -1 : Number(raw) });
      return;
    }

    // Popups & Banners -> Full-Screen Form Pages
    const editPopBtn = e.target.closest("[data-adm-edit-popup]");
    if (editPopBtn) {
      pushAdminPage({ type: "content_popup_form", editIdx: Number(editPopBtn.dataset.admEditPopup) });
      return;
    }
    const addPopBtn = e.target.closest("[data-adm-add-popup-btn]");
    if (addPopBtn) {
      pushAdminPage({ type: "content_popup_form", editIdx: -1 });
      return;
    }
    const editBanBtn = e.target.closest("[data-adm-edit-banner]");
    if (editBanBtn) {
      pushAdminPage({ type: "content_banner_form", editIdx: Number(editBanBtn.dataset.admEditBanner) });
      return;
    }
    const addBanBtn = e.target.closest("[data-adm-add-banner-btn]");
    if (addBanBtn) {
      pushAdminPage({ type: "content_banner_form", editIdx: -1 });
      return;
    }

    // View full-size proof screenshot safely in Full-Screen Page
    const proofImg = e.target.closest("[data-view-proof-img]");
    if (proofImg) {
      const safeSrc = sanitizeSafeUrl(proofImg.dataset.viewProofImg, true);
      if (safeSrc) {
        pushAdminPage({ type: "image_preview", src: safeSrc, title: "চ্যালেঞ্জ জয়ের স্ক্রিনশট" });
      }
      return;
    }

    // Inspect user info (ID code, Username, Gmail) -> Full-Screen User Inspect Page
    const inspectUserBtn = e.target.closest("[data-adm-inspect-user]");
    if (inspectUserBtn) {
      if (!hasAdminPermission("users")) {
        showToast("ইউজারের পূর্ণ তথ্য দেখার অ্যাক্সেস নেই।", "warning");
        return;
      }
      pushAdminPage({
        type: "user_inspect",
        uid: String(inspectUserBtn.dataset.admInspectUser || "").trim(),
        fallbackName: String(inspectUserBtn.dataset.fallbackName || "Player").trim(),
        fallbackNumId: String(inspectUserBtn.dataset.fallbackNumid || "").trim()
      });
      return;
    }

    // Deposit Approve
    const depApprove = e.target.closest("[data-adm-dep-approve]");
    if (depApprove) {
      const d = state.adminDeposits.find((x) => x.id === depApprove.dataset.admDepApprove);
      if (!d) return;
      depApprove.disabled = true;
      try {
        await runTransaction(db, async (tx) => {
          const depRef = doc(db, "deposits", d.id);
          const uRef = doc(db, "users", d.uid);
          const [depSnap, uSnap] = await Promise.all([tx.get(depRef), tx.get(uRef)]);
          if (!depSnap.exists()) throw new Error("ডিপোজিট রিকোয়েস্ট পাওয়া যায়নি।");
          if (depSnap.data().status !== "pending") throw new Error("এই ডিপোজিটটি ইতিমধ্যে প্রসেস করা হয়েছে।");
          if (!uSnap.exists()) throw new Error("ইউজার পাওয়া যায়নি।");

          const depAmt = Number(depSnap.data().amount || d.amount || 0);
          tx.update(depRef, { status: "approved", processedAt: serverTimestamp() });
          tx.update(uRef, { depositBalance: Number(uSnap.data().depositBalance || 0) + depAmt, updatedAt: serverTimestamp() });
          const txId = `tx_dep_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
          tx.set(doc(db, "transactions", txId), {
            id: txId, uid: d.uid, type: "deposit", amount: depAmt,
            title: `ডিপোজিট অনুমোদিত (${d.method.toUpperCase()})`, description: `TrxID: ${d.trxId}`,
            balanceType: "deposit", createdAtMs: Date.now(), createdAt: serverTimestamp()
          });
          const nid = `notif_dep_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
          tx.set(doc(db, "notifications", nid), {
            id: nid, uid: d.uid, title: "ডিপোজিট সফল!", message: `আপনার ৳${depAmt} ডিপোজিট অনুমোদিত হয়ে ব্যালেন্সে যোগ হয়েছে।`,
            type: "success", read: false, createdAtMs: Date.now(), createdAt: serverTimestamp()
          });
        });
        playUiSound("deposit");
        showToast("ডিপোজিট অনুমোদিত হয়েছে!", "success");
      } catch (err) {
        depApprove.disabled = false;
        showToast(err.message || "ডিপোজিট অনুমোদন করতে সমস্যা হয়েছে।", "error");
      }
      return;
    }

    // Deposit Reject -> Full-Screen Reject Reason Page
    const depReject = e.target.closest("[data-adm-dep-reject]");
    if (depReject) {
      pushAdminPage({ type: "deposit_reject", depositId: depReject.dataset.admDepReject });
      return;
    }

    // Withdraw Paid
    const wdPaid = e.target.closest("[data-adm-wd-paid]");
    if (wdPaid) {
      const w = state.adminWithdrawals.find((x) => x.id === wdPaid.dataset.admWdPaid);
      if (!w) return;
      wdPaid.disabled = true;
      try {
        await runTransaction(db, async (tx) => {
          const wRef = doc(db, "withdrawals", w.id);
          const wSnap = await tx.get(wRef);
          if (!wSnap.exists() || wSnap.data().status !== "pending") {
            throw new Error("এই উইথড্র রিকোয়েস্ট ইতিমধ্যে প্রসেস করা হয়েছে।");
          }
          tx.update(wRef, { status: "paid", processedAt: serverTimestamp() });
          const nid = `notif_wd_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
          tx.set(doc(db, "notifications", nid), {
            id: nid, uid: w.uid, title: "উইথড্র পেমেন্ট সম্পন্ন!", message: `আপনার ৳${w.amount} (${w.method.toUpperCase()} - ${w.phone}) পাঠানো হয়েছে।`,
            type: "success", read: false, createdAtMs: Date.now(), createdAt: serverTimestamp()
          });
        });
        const shortName = String(w.userName || "Player").trim().split(/\s+/)[0].slice(0, 24);
        const feedId = `feed_wd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await setDoc(doc(db, "live_feed", feedId), {
          id: feedId,
          type: "withdraw",
          text: `${shortName} এইমাত্র উইথড্র পেয়েছেন`,
          amount: Number(w.amount || 0),
          createdAtMs: Date.now(),
          createdAt: serverTimestamp()
        });
        showToast("উইথড্র Paid মার্ক করা হয়েছে!", "success");
      } catch (err) {
        wdPaid.disabled = false;
        showToast(err.message || "উইথড্র আপডেট করতে সমস্যা হয়েছে।", "error");
      }
      return;
    }

    // Withdraw Reject & Auto Refund
    const wdReject = e.target.closest("[data-adm-wd-reject]");
    if (wdReject) {
      const w = state.adminWithdrawals.find((x) => x.id === wdReject.dataset.admWdReject);
      if (!w) return;
      wdReject.disabled = true;
      try {
        await runTransaction(db, async (tx) => {
          const wRef = doc(db, "withdrawals", w.id);
          const uRef = doc(db, "users", w.uid);
          const [wSnap, uSnap] = await Promise.all([tx.get(wRef), tx.get(uRef)]);
          if (!wSnap.exists() || wSnap.data().status !== "pending") {
            throw new Error("এই উইথড্রটি ইতিমধ্যে প্রসেস করা হয়েছে।");
          }
          if (!uSnap.exists()) throw new Error("ইউজার পাওয়া যায়নি।");
          const refundAmt = Number(wSnap.data().amount || w.amount || 0);
          tx.update(wRef, { status: "rejected", rejectReason: "অ্যাডমিন দ্বারা বাতিল ও রিফান্ডকৃত", processedAt: serverTimestamp() });
          tx.update(uRef, { winningBalance: Number(uSnap.data().winningBalance || 0) + refundAmt, updatedAt: serverTimestamp() });
          const txId = `tx_wdref_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
          tx.set(doc(db, "transactions", txId), {
            id: txId, uid: w.uid, type: "refund", amount: refundAmt,
            title: "উইথড্র রিফান্ড", description: `${w.method.toUpperCase()} উইথড্র রিজেক্ট রিফান্ড`,
            balanceType: "winning", createdAtMs: Date.now(), createdAt: serverTimestamp()
          });
          const nid = `notif_wdref_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
          tx.set(doc(db, "notifications", nid), {
            id: nid, uid: w.uid, title: "উইথড্র রিফান্ড হয়েছে", message: `আপনার ৳${refundAmt} উইথড্র বাতিল হওয়ায় টাকা Winning Balance-এ রিফান্ড হয়েছে।`,
            type: "warning", read: false, createdAtMs: Date.now(), createdAt: serverTimestamp()
          });
        });
        showToast("উইথড্র রিজেক্ট ও টাকা রিফান্ড হয়েছে!", "success");
      } catch (err) {
        wdReject.disabled = false;
        showToast(err.message || "উইথড্র রিফান্ড ব্যর্থ হয়েছে।", "error");
      }
      return;
    }

    // Diamond Top-Up Complete / Reject & Auto Refund
    const topupDone = e.target.closest("[data-adm-topup-done]");
    if (topupDone) {
      const t = state.adminTopups.find((x) => x.id === topupDone.dataset.admTopupDone);
      if (!t) return;
      topupDone.disabled = true;
      try {
        await runTransaction(db, async (tx) => {
          const tRef = doc(db, "topup_orders", t.id);
          const tSnap = await tx.get(tRef);
          if (!tSnap.exists() || tSnap.data().status !== "pending") {
            throw new Error("এই অর্ডারটি ইতিমধ্যে প্রসেস করা হয়েছে।");
          }
          tx.update(tRef, {
            status: "completed",
            adminNote: "ডায়মন্ড ডেলিভারি সম্পন্ন হয়েছে",
            processedAt: serverTimestamp()
          });
          const nid = `notif_topup_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
          tx.set(doc(db, "notifications", nid), {
            id: nid,
            uid: t.uid,
            title: "ডায়মন্ড টপ-আপ সম্পন্ন!",
            message: `আপনার ${t.packageName} (UID: ${t.playerUid}) সফলভাবে পাঠানো হয়েছে।`,
            type: "success",
            read: false,
            createdAtMs: Date.now(),
            createdAt: serverTimestamp()
          });
        });
        showToast("ডায়মন্ড অর্ডার Completed মার্ক হয়েছে!", "success");
      } catch (err) {
        topupDone.disabled = false;
        showToast(err.message || "অর্ডার আপডেট করতে সমস্যা হয়েছে।", "error");
      }
      return;
    }

    const topupRej = e.target.closest("[data-adm-topup-reject]");
    if (topupRej) {
      const t = state.adminTopups.find((x) => x.id === topupRej.dataset.admTopupReject);
      if (!t) return;
      topupRej.disabled = true;
      try {
        await runTransaction(db, async (tx) => {
          const tRef = doc(db, "topup_orders", t.id);
          const uRef = doc(db, "users", t.uid);
          const [tSnap, uSnap] = await Promise.all([tx.get(tRef), tx.get(uRef)]);
          if (!tSnap.exists() || tSnap.data().status !== "pending") {
            throw new Error("এই অর্ডারটি ইতিমধ্যে প্রসেস করা হয়েছে।");
          }
          if (!uSnap.exists()) throw new Error("ইউজার পাওয়া যায়নি।");
          const refundPrice = Number(tSnap.data().price || t.price || 0);
          tx.update(tRef, {
            status: "rejected",
            adminNote: "UID বা প্যাকেজ বাতিলকৃত ও টাকা রিফান্ড হয়েছে",
            processedAt: serverTimestamp()
          });
          tx.update(uRef, {
            depositBalance: Number(uSnap.data().depositBalance || 0) + refundPrice,
            updatedAt: serverTimestamp()
          });
          const txId = `tx_topref_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
          tx.set(doc(db, "transactions", txId), {
            id: txId,
            uid: t.uid,
            type: "refund",
            amount: refundPrice,
            title: `ডায়মন্ড অর্ডার রিফান্ড (${t.packageName})`,
            description: `UID: ${t.playerUid}`,
            balanceType: "deposit",
            createdAtMs: Date.now(),
            createdAt: serverTimestamp()
          });
          const nid = `notif_topref_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
          tx.set(doc(db, "notifications", nid), {
            id: nid,
            uid: t.uid,
            title: "ডায়মন্ড অর্ডার রিফান্ড হয়েছে",
            message: `${t.packageName} অর্ডার বাতিল হওয়ায় ৳${refundPrice} আপনার Deposit Balance-এ রিফান্ড হয়েছে।`,
            type: "warning",
            read: false,
            createdAtMs: Date.now(),
            createdAt: serverTimestamp()
          });
        });
        showToast("টপ-আপ অর্ডার রিজেক্ট ও টাকা রিফান্ড হয়েছে!", "success");
      } catch (err) {
        topupRej.disabled = false;
        showToast(err.message || "অর্ডার রিফান্ড ব্যর্থ হয়েছে।", "error");
      }
      return;
    }

    // Disputes Resolve / Dismiss
    const dispResolve = e.target.closest("[data-adm-disp-resolve]");
    if (dispResolve) {
      const d = state.adminDisputes.find((x) => x.id === dispResolve.dataset.admDispResolve);
      if (!d) return;
      dispResolve.disabled = true;
      try {
        await updateDoc(doc(db, "disputes", d.id), { status: "resolved", processedAt: serverTimestamp() });
        const nid = `notif_disp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await setDoc(doc(db, "notifications", nid), {
          id: nid,
          uid: d.uid,
          title: "ডিসপিউট সমাধান হয়েছে",
          message: `"${d.matchTitle}" ম্যাচে ${d.suspectedIgn}-এর বিরুদ্ধে আপনার রিপোর্টের সমাধান করা হয়েছে।`,
          type: "success",
          read: false,
          createdAtMs: Date.now(),
          createdAt: serverTimestamp()
        });
        showToast("ডিসপিউট Resolved করা হয়েছে!", "success");
      } catch (err) {
        dispResolve.disabled = false;
        showToast("ডিসপিউট আপডেট করতে সমস্যা: " + (err.message || ""), "error");
      }
      return;
    }

    const dispDismiss = e.target.closest("[data-adm-disp-dismiss]");
    if (dispDismiss) {
      const d = state.adminDisputes.find((x) => x.id === dispDismiss.dataset.admDispDismiss);
      if (!d) return;
      dispDismiss.disabled = true;
      try {
        await updateDoc(doc(db, "disputes", d.id), { status: "dismissed", processedAt: serverTimestamp() });
        const nid = `notif_disp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await setDoc(doc(db, "notifications", nid), {
          id: nid,
          uid: d.uid,
          title: "ডিসপিউট পর্যালোচিত হয়েছে",
          message: `"${d.matchTitle}" ম্যাচে ${d.suspectedIgn}-এর বিরুদ্ধে পর্যাপ্ত প্রমাণ না পাওয়ায় রিপোর্টটি বন্ধ করা হয়েছে।`,
          type: "info",
          read: false,
          createdAtMs: Date.now(),
          createdAt: serverTimestamp()
        });
        showToast("ডিসপিউট Dismissed করা হয়েছে।", "info");
      } catch (err) {
        dispDismiss.disabled = false;
        showToast("ডিসপিউট আপডেট করতে সমস্যা: " + (err.message || ""), "error");
      }
      return;
    }

    // Match Full-Screen Sub-Pages (Room, Result, Preview, Roster, Edit)
    const admRoom = e.target.closest("[data-adm-room]");
    if (admRoom) {
      pushAdminPage({ type: "match_room", matchId: admRoom.dataset.admRoom });
      return;
    }
    const admRes = e.target.closest("[data-adm-result]");
    if (admRes) {
      pushAdminPage({ type: "match_result", matchId: admRes.dataset.admResult });
      return;
    }
    const admPreview = e.target.closest("[data-adm-preview-match]");
    if (admPreview) {
      pushAdminPage({ type: "match_preview", matchId: admPreview.dataset.admPreviewMatch });
      return;
    }
    const admRoster = e.target.closest("[data-adm-roster]");
    if (admRoster) {
      pushAdminPage({ type: "match_roster", matchId: admRoster.dataset.admRoster });
      return;
    }
    const editM = e.target.closest("[data-adm-edit-match]");
    if (editM) {
      const m = state.matches.find((x) => x.id === editM.dataset.admEditMatch);
      pushAdminPage({
        type: "match_form",
        categoryId: m?.categoryId || "all",
        matchId: editM.dataset.admEditMatch
      });
      return;
    }

    // Clone & Delete Match
    const cloneM = e.target.closest("[data-adm-clone-match]");
    if (cloneM) {
      const m = state.matches.find((x) => x.id === cloneM.dataset.admCloneMatch);
      if (m) {
        try {
          const nid = `match_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
          const nextStart = Date.now() + 24 * 3600 * 1000;
          await setDoc(doc(db, "matches", nid), {
            ...m,
            id: nid,
            matchNumber: generateMatchNumber(),
            title: m.title,
            randomPlayer:
              String(m.gameMode || "").trim().toLowerCase() === "duo" || String(m.gameMode || "").trim().toLowerCase() === "squad"
                ? Boolean(m.randomPlayer)
                : false,
            filledSlots: 0,
            takenSlots: [],
            slotTeams: {},
            slotProfiles: {},
            results: [],
            status: "upcoming",
            startTime: nextStart,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
          await setDoc(doc(db, "matches", nid, "private", "room"), { roomId: "", roomPassword: "" });
          playUiSound("match_create");
          const feeText = Number(m.entryFee || 0) <= 0 ? "FREE" : `৳${m.entryFee}`;
          publishBroadcastNotification(
            `নতুন ম্যাচ যোগ হয়েছে: ${m.title}`,
            `${m.gameMode} (${m.map}) · ফি: ${feeText} · প্রাইজ: ৳${m.totalPrize} · সময়: ${formatDateTimeBD(nextStart).time}`,
            "success"
          );
          showToast("ম্যাচ ক্লোন করা হয়েছে!", "success");
        } catch (err) {
          showToast("ক্লোন করতে সমস্যা: " + (err.message || ""), "error");
        }
      }
      return;
    }

    const delM = e.target.closest("[data-adm-del-match]");
    if (delM) {
      const targetId = delM.dataset.admDelMatch;
      const targetMatch = state.matches.find((x) => x.id === targetId);
      const activeFilled = Number(targetMatch?.filledSlots || 0);
      if (targetMatch && activeFilled > 0 && targetMatch.status !== "completed" && targetMatch.status !== "cancelled") {
        showToast("এই ম্যাচে প্লেয়ার জয়েন করা আছে! ডিলিট করার আগে প্লেয়ার/রিফান্ড থেকে সবাইকে রিফান্ড করুন।", "warning");
        return;
      }
      try {
        await deleteDoc(doc(db, "matches", targetId, "private", "room")).catch(() => {});
        await deleteDoc(doc(db, "matches", targetId));
        showToast("ম্যাচ ডিলিট হয়েছে।", "info");
      } catch (err) {
        showToast("ডিলিট ব্যর্থ: " + (err.message || ""), "error");
      }
      return;
    }

    // Delete Popup / Banner / Promo
    const delPop = e.target.closest("[data-adm-del-popup]");
    if (delPop) {
      const idx = Number(delPop.dataset.admDelPopup);
      const next = (state.appConfig.popups || []).filter((_, i) => i !== idx);
      try {
        await setDoc(doc(db, "app_config", "public"), { popups: next }, { merge: true });
        state.appConfig.popups = next;
        showToast("পপআপ বার্তা ডিলিট হয়েছে।", "info");
        renderAdminView(true);
      } catch (err) {
        showToast("ডিলিট ব্যর্থ: " + (err.message || ""), "error");
      }
      return;
    }
    const delBan = e.target.closest("[data-adm-del-banner]");
    if (delBan) {
      const idx = Number(delBan.dataset.admDelBanner);
      const next = (state.appConfig.banners || []).filter((_, i) => i !== idx);
      try {
        await setDoc(doc(db, "app_config", "public"), { banners: next }, { merge: true });
        state.appConfig.banners = next;
        showToast("ব্যানার ডিলিট হয়েছে।", "info");
        renderAdminView(true);
      } catch (err) {
        showToast("ডিলিট ব্যর্থ: " + (err.message || ""), "error");
      }
      return;
    }
    const delPr = e.target.closest("[data-adm-del-promo]");
    if (delPr) {
      try {
        await deleteDoc(doc(db, "promo_codes", delPr.dataset.admDelPromo));
        showToast("প্রোমো কোড ডিলিট হয়েছে।", "info");
        renderAdminView(true);
      } catch (err) {
        showToast("ডিলিট ব্যর্থ: " + (err.message || ""), "error");
      }
      return;
    }

    // User Ban & Direct Balance Add Full-Screen Page
    const banBtn = e.target.closest("[data-adm-ban-user]");
    if (banBtn) {
      if (!hasAdminPermission("users")) return;
      const u = state.adminUsers.find((x) => x.uid === banBtn.dataset.admBanUser);
      if (u) {
        try {
          await updateDoc(doc(db, "users", u.uid), { banned: !u.banned });
          showToast(u.banned ? "ইউজার Unban করা হয়েছে।" : "ইউজার Ban করা হয়েছে।", "info");
        } catch (err) {
          showToast("স্ট্যাটাস আপডেট ব্যর্থ: " + (err.message || ""), "error");
        }
      }
      return;
    }
    const addBalBtn = e.target.closest("[data-adm-add-bal]");
    if (addBalBtn) {
      if (!hasAdminPermission("users")) return;
      pushAdminPage({ type: "user_add_balance", uid: addBalBtn.dataset.admAddBal });
      return;
    }

    // Admin Custom Challenges: Approve Winner / Refund / Ban & Refund / Room ID
    const admChWin = e.target.closest("[data-adm-ch-win]");
    if (admChWin && !admChWin.disabled) {
      const [cid, winnerUid] = admChWin.dataset.admChWin.split(":");
      const c = state.customChallenges.find((x) => x.id === cid);
      if (!c || !winnerUid) return;
      admChWin.disabled = true;
      try {
        let finalPrize = 0;
        let winnerIgn = c.creatorUid === winnerUid ? c.creatorIgn : c.opponentIgn;
        await runTransaction(db, async (tx) => {
          const cRef = doc(db, "custom_challenges", cid);
          const wRef = doc(db, "users", winnerUid);
          const lRef = doc(db, "leaderboard", winnerUid);
          const [cSnap, wSnap, lSnap] = await Promise.all([tx.get(cRef), tx.get(wRef), tx.get(lRef)]);
          if (!cSnap.exists() || !wSnap.exists()) throw new Error("চ্যালেঞ্জ বা উইনার পাওয়া যায়নি।");
          const cData = cSnap.data();
          if (cData.status === "completed" || cData.status === "cancelled") {
            throw new Error("এই চ্যালেঞ্জের ফলাফল ইতিমধ্যে নিষ্পত্তি হয়েছে।");
          }
          const wData = wSnap.data();
          const pool = Number(cData.entryFee || 0) * 2;
          const commPct = Number(cData.commissionPercent ?? 10);
          const commAmt = Math.round((pool * commPct) / 100);
          finalPrize = Math.max(0, pool - commAmt);
          winnerIgn = cData.creatorUid === winnerUid ? cData.creatorIgn : cData.opponentIgn;

          const curMonth = getCurrentMonthKey();
          const prevLb = lSnap.exists() ? lSnap.data() : {};
          const sameUserMonth = wData.monthlyKey === curMonth;
          const nextTotalWins = Number(wData.totalWins || 0) + 1;
          const nextTotalEarned = Number(wData.totalEarned || 0) + finalPrize;
          const nextMonthlyEarned = (sameUserMonth ? Number(wData.monthlyEarned || 0) : 0) + finalPrize;
          const nextMonthlyWins = (sameUserMonth ? Number(wData.monthlyWins || 0) : 0) + 1;
          const nowMs = Date.now();

          tx.update(wRef, {
            winningBalance: Number(wData.winningBalance || 0) + finalPrize,
            totalEarned: nextTotalEarned,
            totalWins: nextTotalWins,
            monthlyKey: curMonth,
            monthlyEarned: nextMonthlyEarned,
            monthlyWins: nextMonthlyWins,
            updatedAt: serverTimestamp()
          });
          tx.set(
            lRef,
            {
              uid: winnerUid,
              numericId: wData.numericId,
              name: wData.name,
              ign: wData.ign || winnerIgn,
              username: wData.username || `player_${wData.numericId || ""}`,
              photoURL: String(wData.photoURL || "").slice(0, 150000),
              avatarId: String(wData.avatarId || "initial").slice(0, 24),
              totalKills: Number(wData.totalKills || prevLb.totalKills || 0),
              totalWins: nextTotalWins,
              totalEarned: nextTotalEarned,
              matchesPlayed: Number(wData.matchesPlayed || prevLb.matchesPlayed || 0),
              monthlyKey: curMonth,
              monthlyEarned: nextMonthlyEarned,
              monthlyWins: nextMonthlyWins,
              lastEarnedAtMs: nowMs
            },
            { merge: true }
          );
          tx.update(cRef, {
            status: "completed",
            winnerUid,
            winnerIgn,
            winnerPrize: finalPrize,
            commissionAmount: commAmt,
            adminSeen: true,
            completedAtMs: Date.now(),
            resolvedAtMs: Date.now(),
            updatedAt: serverTimestamp()
          });

          const txId = `tx_chwin_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          tx.set(doc(db, "transactions", txId), {
            id: txId,
            uid: winnerUid,
            type: "challenge_win",
            amount: finalPrize,
            title: `কাস্টম চ্যালেঞ্জ জয়: ${cData.title}`,
            description: `${cData.mode} জিতে ৳${finalPrize} উইনিং ব্যালেন্সে যোগ হয়েছে`,
            balanceType: "winning",
            createdAtMs: Date.now(),
            createdAt: serverTimestamp()
          });
          const nid = `notif_chwin_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          tx.set(doc(db, "notifications", nid), {
            id: nid,
            uid: winnerUid,
            title: "অভিনন্দন! কাস্টম চ্যালেঞ্জ জিতেছেন",
            message: `"${cData.title}" জিতে ৳${finalPrize} আপনার Winning Balance-এ যোগ হয়েছে!`,
            type: "success",
            read: false,
            createdAtMs: Date.now(),
            createdAt: serverTimestamp()
          });
        });

        const feedId = `feed_ch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await setDoc(doc(db, "live_feed", feedId), {
          id: feedId,
          type: "challenge",
          text: `${winnerIgn} (${c.mode} কাস্টম) জিতলেন`,
          amount: finalPrize,
          createdAtMs: Date.now(),
          createdAt: serverTimestamp()
        });
        showToast(`উইনার ${winnerIgn}-কে ৳${finalPrize} পাঠানো হয়েছে!`, "success");
      } catch (err) {
        admChWin.disabled = false;
        showToast(err.message || "উইনার অনুমোদন করতে সমস্যা হয়েছে।", "error");
      }
      return;
    }

    const admChRefund = e.target.closest("[data-adm-ch-refund]");
    if (admChRefund && !admChRefund.disabled) {
      const cid = admChRefund.dataset.admChRefund;
      const c = state.customChallenges.find((x) => x.id === cid);
      if (!c) return;
      admChRefund.disabled = true;
      try {
        await runTransaction(db, async (tx) => {
          const cRef = doc(db, "custom_challenges", cid);
          const cSnap = await tx.get(cRef);
          if (!cSnap.exists()) throw new Error("চ্যালেঞ্জ পাওয়া যায়নি।");
          const cData = cSnap.data();
          if (cData.status === "completed" || cData.status === "cancelled") {
            throw new Error("ইতিমধ্যে নিষ্পত্তি হয়ে গেছে।");
          }
          const fee = Number(cData.entryFee || 0);
          const uids = [cData.creatorUid, ...(cData.opponentUid ? [cData.opponentUid] : [])];
          const uSnaps = await Promise.all(uids.map((uid) => tx.get(doc(db, "users", uid))));

          uids.forEach((uid, idx) => {
            const uSnap = uSnaps[idx];
            if (!uSnap.exists()) return;
            tx.update(doc(db, "users", uid), {
              depositBalance: Number(uSnap.data().depositBalance || 0) + fee,
              updatedAt: serverTimestamp()
            });
            const txId = `tx_chadmref_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
            tx.set(doc(db, "transactions", txId), {
              id: txId,
              uid,
              type: "refund",
              amount: fee,
              title: `কাস্টম চ্যালেঞ্জ রিফান্ড: ${cData.title}`,
              description: "অ্যাডমিন দ্বারা বাতিল ও রিফান্ড",
              balanceType: "deposit",
              createdAtMs: Date.now(),
              createdAt: serverTimestamp()
            });
            const nid = `notif_chref_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
            tx.set(doc(db, "notifications", nid), {
              id: nid,
              uid,
              title: "কাস্টম চ্যালেঞ্জ রিফান্ড",
              message: `"${cData.title}" বাতিল হওয়ায় ৳${fee} আপনার ব্যালেন্সে রিফান্ড করা হয়েছে।`,
              type: "info",
              read: false,
              createdAtMs: Date.now(),
              createdAt: serverTimestamp()
            });
          });
          tx.update(cRef, {
            status: "cancelled",
            adminSeen: true,
            resolvedAtMs: Date.now(),
            updatedAt: serverTimestamp()
          });
        });
        showToast("চ্যালেঞ্জ বাতিল ও প্লেয়ারদের টাকা রিফান্ড সম্পন্ন হয়েছে!", "success");
      } catch (err) {
        admChRefund.disabled = false;
        showToast(err.message || "রিফান্ড করতে সমস্যা হয়েছে।", "error");
      }
      return;
    }

    const admChBanRefund = e.target.closest("[data-adm-ch-ban-refund]");
    if (admChBanRefund) {
      const [cid, targetUid] = String(admChBanRefund.dataset.admChBanRefund || "").split(":");
      if (!targetUid) return;

      const uObj = state.adminUsers.find((x) => x.uid === targetUid);
      let curBanned = Boolean(uObj?.banned);
      if (!uObj) {
        try {
          const uSnap = await getDoc(doc(db, "users", targetUid));
          if (uSnap.exists()) curBanned = Boolean(uSnap.data().banned);
        } catch {}
      }

      if (curBanned) {
        try {
          await updateDoc(doc(db, "users", targetUid), {
            banned: false,
            updatedAt: serverTimestamp()
          });
          showToast("ইউজার ID আনব্যান করা হয়েছে!", "info");
        } catch (err) {
          showToast("আনব্যান আপডেট ব্যর্থ: " + (err.message || ""), "error");
        }
        return;
      }

      pushAdminPage({ type: "challenge_ban_refund", cid, targetUid });
      return;
    }

    const admChRoom = e.target.closest("[data-adm-ch-room]");
    if (admChRoom) {
      pushAdminPage({ type: "challenge_room", cid: admChRoom.dataset.admChRoom });
    }
  });
}

// ============================================================================
// Global Interactive Wiring & Boot
// ============================================================================
function renderAll() {
  renderHeaderAndNotice();
  renderHeroSlider();
  renderLiveSocialTicker();
  renderHomeCategories();
  renderHomeQuests();
  renderHomeFaqs();
  renderSocialLinks();
  renderHomeChatFab();
  renderMatchesView();
  renderMatchDetailsView();
  renderChallengesView();
  renderLeaderboardView();
  renderWalletView();
  renderDiamondStore();
  renderShopStore();
  renderProfileView();
  renderReferView();
  renderRulesView();
  renderPrivacyPolicyView();
  renderLudoView();
  renderAdminView();
  syncLangSwitchButtons();
  applyDomLanguage(document.body, getAppLang());
}

function setupGlobalEvents() {
  // Hero slider controls (arrow buttons, dot click, touch/pointer swipe & banner link/tab click)
  document.getElementById("heroPrevBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    const len = (state.appConfig.banners || []).filter((b) => b.imageUrl).length;
    if (len > 1) {
      state.heroIndex = (state.heroIndex - 1 + len) % len;
      updateHeroSliderPosition();
      startHeroAutoTimer();
    }
  });
  document.getElementById("heroNextBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    const len = (state.appConfig.banners || []).filter((b) => b.imageUrl).length;
    if (len > 1) {
      state.heroIndex = (state.heroIndex + 1) % len;
      updateHeroSliderPosition();
      startHeroAutoTimer();
    }
  });
  document.getElementById("heroDots").addEventListener("click", (e) => {
    e.stopPropagation();
    const dot = e.target.closest("[data-hero-dot]");
    if (!dot) return;
    const idx = Number(dot.dataset.heroDot);
    if (!Number.isNaN(idx)) {
      state.heroIndex = idx;
      updateHeroSliderPosition();
      startHeroAutoTimer();
    }
  });

  const heroTrack = document.getElementById("heroSliderTrack");
  const heroWrap = heroTrack?.parentElement;
  if (heroWrap && heroTrack) {
    let isDragging = false;
    let isHorizontalDrag = null;
    let startX = 0;
    let startY = 0;
    let currentDx = 0;

    heroWrap.addEventListener("pointerdown", (e) => {
      if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
      if (e.target.closest(".slider-arrow, .slider-dots")) return;
      const banners = (state.appConfig.banners || []).filter((b) => b.imageUrl);
      if (!banners.length) return;
      isDragging = true;
      isHorizontalDrag = null;
      heroDidSwipe = false;
      startX = e.clientX;
      startY = e.clientY;
      currentDx = 0;
      stopHeroAutoTimer();
    });

    window.addEventListener("pointermove", (e) => {
      if (!isDragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (isHorizontalDrag === null) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        if (Math.abs(dy) > Math.abs(dx)) {
          isDragging = false;
          startHeroAutoTimer();
          return;
        }
        isHorizontalDrag = true;
        heroDidSwipe = true;
        heroTrack.classList.add("is-dragging");
      }

      if (isHorizontalDrag) {
        const len = (state.appConfig.banners || []).filter((b) => b.imageUrl).length;
        currentDx = len > 1 ? dx : dx * 0.25;
        heroTrack.style.transform = `translateX(calc(-${state.heroIndex * 100}% + ${currentDx}px))`;
      }
    });

    const finishHeroDrag = () => {
      if (!isDragging) return;
      isDragging = false;
      heroTrack.classList.remove("is-dragging");
      const len = (state.appConfig.banners || []).filter((b) => b.imageUrl).length;
      const wrapWidth = heroWrap.clientWidth || 320;
      const threshold = Math.min(60, wrapWidth * 0.16);

      if (isHorizontalDrag && len > 1) {
        if (currentDx < -threshold) {
          state.heroIndex = (state.heroIndex + 1) % len;
        } else if (currentDx > threshold) {
          state.heroIndex = (state.heroIndex - 1 + len) % len;
        }
      }

      updateHeroSliderPosition();
      startHeroAutoTimer();
      if (heroDidSwipe) {
        setTimeout(() => {
          heroDidSwipe = false;
        }, 120);
      }
    };

    window.addEventListener("pointerup", finishHeroDrag);
    window.addEventListener("pointercancel", finishHeroDrag);
    heroWrap.addEventListener("dragstart", (e) => e.preventDefault());
  }

  heroTrack.addEventListener("click", (e) => {
    if (heroDidSwipe) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const anchor = e.target.closest("a.hero-slide");
    if (anchor) return;
    const s = e.target.closest("[data-slide-tab]");
    if (s && s.dataset.slideTab) {
      executeInAppTabAction(s.dataset.slideTab, s.dataset.slideCat || "");
    }
  });

  // Quick actions
  document.querySelectorAll("[data-quick]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const q = btn.dataset.quick;
      if (q === "deposit" || q === "withdraw") {
        state.walletTab = q;
        navigateTo("wallet");
        document.querySelector(`[data-wallet-tab="${q}"]`)?.click();
      } else if (q === "daily") {
        claimDailyBonus();
      } else if (q === "refer") {
        state.referReturnView = "home";
        state.referTab = "info";
        navigateTo("refer");
      }
    });
  });

  // Profile topbar Bangla / English language switch
  document.getElementById("profileLangSwitch")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-set-lang]");
    if (!btn) return;
    const nextLang = btn.dataset.setLang === "en" ? "en" : "bn";
    if (getAppLang() === nextLang) return;
    setAppLang(nextLang, { applyNow: false });
    const seo = VIEW_SEO_META[state.activeView] || VIEW_SEO_META.home;
    document.title = translateText(seo.title, nextLang);
    const descEl = document.querySelector('meta[name="description"]');
    if (descEl) descEl.setAttribute("content", translateText(seo.desc, nextLang));
    renderAll();
    showToast(
      nextLang === "en" ? "Language switched to English" : "অ্যাপের ভাষা বাংলা করা হয়েছে",
      "success"
    );
  });

  // Categories & Matches navigation
  document.getElementById("viewAllMatchesBtn").addEventListener("click", () => {
    state.activeCategory = null;
    navigateTo("matches");
  });
  document.getElementById("matchesBackBtn").addEventListener("click", () => {
    state.activeCategory = null;
    navigateTo("home");
  });
  document.getElementById("matchDetailsBackBtn")?.addEventListener("click", () => {
    navigateTo(state.matchDetailsReturnView || "matches");
  });
  document.getElementById("referBackBtn")?.addEventListener("click", () => {
    navigateTo(state.referReturnView || "home");
  });
  document.querySelectorAll("[data-refer-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.referTab = btn.dataset.referTab === "leaderboard" ? "leaderboard" : "info";
      renderReferView();
    });
  });
  document.getElementById("rulesBackBtn")?.addEventListener("click", () => {
    navigateTo(state.rulesReturnView || "profile");
  });
  document.getElementById("communityChatBackBtn")?.addEventListener("click", () => {
    navigateTo(state.chatReturnView || "home");
  });
  document.getElementById("homeCategoryGrid").addEventListener("click", (e) => {
    const card = e.target.closest("[data-open-category]");
    if (card) {
      state.activeCategory = card.dataset.openCategory;
      state.matchTab = "ongoing";
      navigateTo("matches");
    }
  });

  // Match tabs & status filters
  document.querySelectorAll("[data-match-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.matchTab = btn.dataset.matchTab;
      document.querySelectorAll("[data-match-tab]").forEach((b) => b.classList.toggle("active", b === btn));
      document.getElementById("matchStatusFilterRow").classList.toggle("hidden", state.matchTab !== "ongoing");
      renderMatchesView();
    });
  });
  document.querySelectorAll("[data-status-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.matchStatusFilter = btn.dataset.statusFilter;
      document.querySelectorAll("[data-status-filter]").forEach((b) => b.classList.toggle("active", b === btn));
      renderMatchesView();
    });
  });

  // Home Quests modal open, filters & claims
  document.getElementById("openQuestsModalBtn")?.addEventListener("click", () => {
    renderHomeQuests();
    openModal("questsModal");
  });

  document.querySelectorAll("[data-quest-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.questFilter = btn.dataset.questFilter;
      document.querySelectorAll("[data-quest-filter]").forEach((b) => b.classList.toggle("active", b === btn));
      renderHomeQuests();
    });
  });

  document.getElementById("homeQuestsGrid")?.addEventListener("click", (e) => {
    const claimBtn = e.target.closest("[data-claim-quest]");
    if (claimBtn) claimQuestReward(claimBtn.dataset.claimQuest);
  });

  // Match card click delegates
  document.getElementById("matchesListContainer").addEventListener("click", (e) => {
    const remBtn = e.target.closest("[data-toggle-reminder]");
    if (remBtn) return toggleMatchReminder(remBtn.dataset.toggleReminder);

    const joinBtn = e.target.closest("[data-open-join]");
    if (joinBtn) return openJoinMatchModal(joinBtn.dataset.openJoin);

    const roomBtn = e.target.closest("[data-open-room]");
    if (roomBtn) return openRoomDetailsModal(roomBtn.dataset.openRoom);

    const slotsBtn = e.target.closest("[data-open-slots]");
    if (slotsBtn) {
      const m = state.matches.find((x) => x.id === slotsBtn.dataset.openSlots);
      if (!m) return;
      const modeCount = getMatchModePlayerCount(m.gameMode);
      const maxSlots = Math.max(1, Number(m.maxSlots || 48));
      let html = `<div class="slot-grid">`;
      for (let i = 1; i <= maxSlots; i++) {
        const occ = isSlotOccupied(m, i);
        const prof = (m.slotProfiles || {})[String(i)] || null;
        const isPartial = Boolean(occ && prof?.isPartialSolo && isRandomTeamMatch(m));
        const team = (m.slotTeams || {})[String(i)] || "";
        const partialCount = isPartial && Array.isArray(prof?.members) ? prof.members.length : 0;
        const label = isPartial ? `#${i} (${partialCount}/${modeCount})` : `#${i}`;
        html += `<div class="slot-tile ${occ ? "taken" : ""}" title="${esc(team)}">${label}</div>`;
      }
      html += `</div>`;
      document.getElementById("infoModalTitle").textContent = `স্লট তালিকা (${m.filledSlots}/${maxSlots})`;
      document.getElementById("infoModalBody").innerHTML = html;
      openModal("infoModal");
      return;
    }

    const rulesBtn = e.target.closest("[data-open-rules]");
    if (rulesBtn) {
      const m = state.matches.find((x) => x.id === rulesBtn.dataset.openRules);
      if (!m) return;
      const linkedRule = m.ruleId ? getConfiguredGameRulesList().find((r) => r.id === m.ruleId) : null;
      const ruleBodyText = linkedRule?.rules || m.rules || "সততার সাথে খেলুন।";
      document.getElementById("infoModalTitle").textContent = linkedRule?.name ? `${linkedRule.name} — Rules` : "ম্যাচের নিয়মকানুন (Rules)";
      document.getElementById("infoModalBody").innerHTML = `<p style="white-space:pre-line;line-height:1.65;">${esc(ruleBodyText)}</p>`;
      openModal("infoModal");
      return;
    }

    const prizeBtn = e.target.closest("[data-open-prize]");
    if (prizeBtn) {
      const m = state.matches.find((x) => x.id === prizeBtn.dataset.openPrize);
      if (!m) return;
      openTournamentPrizePoolModal(m);
      return;
    }

    const disputeBtn = e.target.closest("[data-open-dispute]");
    if (disputeBtn) return openDisputeModal(disputeBtn.dataset.openDispute);

    if (e.target.closest("button, a, input, select, textarea, label")) return;
    const cardEl = e.target.closest("[data-open-match-details]");
    if (cardEl) openMatchDetails(cardEl.dataset.openMatchDetails);
  });

  // Match Details interactive delegates
  const mdContainer = document.getElementById("matchDetailsContainer");
  mdContainer?.addEventListener("click", (e) => {
    const remBtn = e.target.closest("[data-toggle-reminder]");
    if (remBtn) return toggleMatchReminder(remBtn.dataset.toggleReminder);

    const joinBtn = e.target.closest("[data-open-join]");
    if (joinBtn) {
      const preSlot = joinBtn.dataset.preselectSlot ? Number(joinBtn.dataset.preselectSlot) : null;
      return openJoinMatchModal(joinBtn.dataset.openJoin, preSlot);
    }

    const roomBtn = e.target.closest("[data-open-room]");
    if (roomBtn) return openRoomDetailsModal(roomBtn.dataset.openRoom);

    const disputeBtn = e.target.closest("[data-open-dispute]");
    if (disputeBtn) return openDisputeModal(disputeBtn.dataset.openDispute);
  });

  mdContainer?.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const openRow = e.target.closest(".md-team-card.open-clickable[data-open-join]");
    if (!openRow) return;
    e.preventDefault();
    const preSlot = openRow.dataset.preselectSlot ? Number(openRow.dataset.preselectSlot) : null;
    openJoinMatchModal(openRow.dataset.openJoin, preSlot);
  });

  // Match Result modal from both Matches & Leaderboard
  document.body.addEventListener("click", (e) => {
    const resBtn = e.target.closest("[data-open-result]");
    if (!resBtn) return;
    const m = state.matches.find((x) => x.id === resBtn.dataset.openResult);
    if (!m) return;
    const results = m.results || [];
    document.getElementById("infoModalTitle").textContent = `ফলাফল: ${m.title}`;
    document.getElementById("infoModalBody").innerHTML = results.length
      ? [...results]
          .sort((a, b) => (a.rank || 99) - (b.rank || 99))
          .map(
            (r) =>
              `<div class="history-row" style="margin-bottom:8px;"><div><strong>#${r.rank || "-"} · ${esc(r.teamName)}</strong><p class="row-sub">স্লট #${r.slot} · ${r.kills} কিল</p></div><strong class="tabular" style="color:#34d399;">৳${r.prize}</strong></div>`
          )
          .join("")
      : `<p>ফলাফল এখনো প্রকাশিত হয়নি।</p>`;
    openModal("infoModal");
  });

  // Leaderboard Mode Tabs (Monthly Top 100 / Lifetime Top 200)
  document.querySelectorAll("[data-lb-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.lbMode = btn.dataset.lbMode === "lifetime" ? "lifetime" : "monthly";
      renderLeaderboardView();
    });
  });

  // Notifications Modal + Browser/PWA Push Permission Prompt
  document.getElementById("notifBellBtn").addEventListener("click", () => {
    const renderNotifModal = () => {
      document.getElementById("infoModalTitle").textContent = "নোটিফিকেশন";
      const list = state.notifications;
      const hasPersonalUnread = Boolean(state.user && list.some((n) => !n.read && n.uid === state.user.uid));
      const perm = "Notification" in window ? Notification.permission : "unsupported";
      let permBanner = "";
      if (perm === "granted") {
        permBanner = `<div class="notif-perm-banner granted"><span>✓ লাইভ ব্রাউজার/PWA পুশ ও সাউন্ড অ্যালার্ট চালু আছে</span></div>`;
      } else if (perm === "default") {
        permBanner = `
          <div class="notif-perm-banner">
            <span>নতুন ম্যাচ, Room ID/Pass ও রিকোয়েস্টের সাথে সাথে অ্যালার্ট পেতে চালু করুন:</span>
            <button type="button" id="enablePushNotifBtn" class="btn btn-sky btn-xs">চালু করুন (Allow)</button>
          </div>`;
      } else if (perm === "denied") {
        permBanner = `<div class="notif-perm-banner denied"><span>ব্রাউজারে নোটিফিকেশন ব্লক করা আছে—সাইট সেটিংস থেকে Allow করলে পুশ অ্যালার্ট পাবেন।</span></div>`;
      }

      document.getElementById("infoModalBody").innerHTML = `
        ${permBanner}
        ${hasPersonalUnread ? `<button type="button" id="markAllReadBtn" class="btn btn-outline btn-xs" style="margin-bottom:12px;">সব পঠিত করুন</button>` : ""}
        ${
          list.length
            ? list
                .map(
                  (n) => `
            <div class="history-row" style="margin-bottom:8px;${n.read ? "opacity:0.7" : "border-color:rgba(245,158,11,0.4)"}">
              <div><p class="row-title">${esc(n.title)}</p><p class="row-sub">${esc(n.message)}</p></div>
            </div>`
                )
                .join("")
            : `<p>কোনো নোটিফিকেশন নেই।</p>`
        }
      `;
      document.getElementById("enablePushNotifBtn")?.addEventListener("click", async () => {
        await requestNotificationPermissionPrompt(true);
        renderNotifModal();
      });

      document.getElementById("markAllReadBtn")?.addEventListener("click", async (ev) => {
        const btn = ev.currentTarget;
        if (!state.user) return;
        const unread = state.notifications.filter((n) => !n.read && n.uid === state.user.uid).slice(0, 450);
        if (!unread.length) return;
        btn.disabled = true;
        try {
          const batch = writeBatch(db);
          unread.forEach((n) => batch.update(doc(db, "notifications", n.id), { read: true }));
          await batch.commit();
          showToast("সব নোটিফিকেশন পঠিত হয়েছে।", "success");
          closeModal("infoModal");
        } catch (err) {
          btn.disabled = false;
          showToast("নোটিফিকেশন আপডেট করা যায়নি।", "error");
        }
      });
    };

    renderNotifModal();
    openModal("infoModal");
  });

  // Announcement Popup Controls (buttons, clickable dots, touch/pointer swipe & link CTA)
  const closeAnn = () => {
    state.popupDismissedThisSession = true;
    closeModal("announcementModal");
  };
  document.getElementById("annCloseBtn").addEventListener("click", closeAnn);
  document.getElementById("annDismissBtn").addEventListener("click", closeAnn);
  document.getElementById("openAnnouncementPopupBtn").addEventListener("click", () => maybeShowAnnouncementPopup(true));
  document.getElementById("annPrevBtn").addEventListener("click", () => {
    const active = getActivePopups();
    if (active.length <= 1) return;
    state.popupIndex = (state.popupIndex - 1 + active.length) % active.length;
    updatePopupSliderPosition();
  });
  document.getElementById("annNextBtn").addEventListener("click", () => {
    const active = getActivePopups();
    if (active.length <= 1) return;
    state.popupIndex = (state.popupIndex + 1) % active.length;
    updatePopupSliderPosition();
  });
  document.getElementById("annDots").addEventListener("click", (e) => {
    const dot = e.target.closest("[data-ann-dot]");
    if (!dot) return;
    const idx = Number(dot.dataset.annDot);
    if (!Number.isNaN(idx)) {
      state.popupIndex = idx;
      updatePopupSliderPosition();
    }
  });
  document.getElementById("annActionBtn").addEventListener("click", (e) => {
    const targetTab = e.currentTarget.dataset.ctaTab || "matches";
    const targetCat = e.currentTarget.dataset.ctaCat || "";
    closeAnn();
    executeInAppTabAction(targetTab, targetCat);
  });
  document.getElementById("annActionLink").addEventListener("click", () => {
    closeAnn();
  });

  const annViewport = document.getElementById("annSliderViewport");
  const annTrack = document.getElementById("annSliderTrack");
  if (annViewport && annTrack) {
    let annDragging = false;
    let annHorizontal = null;
    let annStartX = 0;
    let annStartY = 0;
    let annDx = 0;

    annViewport.addEventListener("pointerdown", (e) => {
      if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
      if (e.target.closest("#annCloseBtn")) return;
      const active = getActivePopups();
      if (!active.length) return;
      annDragging = true;
      annHorizontal = null;
      annDidSwipe = false;
      annStartX = e.clientX;
      annStartY = e.clientY;
      annDx = 0;
    });

    window.addEventListener("pointermove", (e) => {
      if (!annDragging) return;
      const dx = e.clientX - annStartX;
      const dy = e.clientY - annStartY;

      if (annHorizontal === null) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        if (Math.abs(dy) > Math.abs(dx)) {
          annDragging = false;
          return;
        }
        annHorizontal = true;
        annDidSwipe = true;
        annTrack.classList.add("is-dragging");
      }

      if (annHorizontal) {
        const len = getActivePopups().length;
        annDx = len > 1 ? dx : dx * 0.25;
        annTrack.style.transform = `translateX(calc(-${state.popupIndex * 100}% + ${annDx}px))`;
      }
    });

    const finishAnnDrag = () => {
      if (!annDragging) return;
      annDragging = false;
      annTrack.classList.remove("is-dragging");
      const len = getActivePopups().length;
      const width = annViewport.clientWidth || 300;
      const threshold = Math.min(60, width * 0.16);

      if (annHorizontal && len > 1) {
        if (annDx < -threshold) {
          state.popupIndex = (state.popupIndex + 1) % len;
        } else if (annDx > threshold) {
          state.popupIndex = (state.popupIndex - 1 + len) % len;
        }
      }

      updatePopupSliderPosition();
      if (annDidSwipe) {
        setTimeout(() => {
          annDidSwipe = false;
        }, 120);
      }
    };

    window.addEventListener("pointerup", finishAnnDrag);
    window.addEventListener("pointercancel", finishAnnDrag);
    annViewport.addEventListener("dragstart", (e) => e.preventDefault());

    annTrack.addEventListener("click", (e) => {
      if (annDidSwipe) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const mediaLink = e.target.closest("a.announcement-media-wrap");
      if (mediaLink) {
        closeAnn();
      }
    });
  }

  // Floating Home Community Chat Button
  document.getElementById("homeChatFab")?.addEventListener("click", () => {
    openCommunityChatModal();
  });

  // Privacy Policy Modal
  document.getElementById("openPrivacyBtn").addEventListener("click", () => {
    openPrivacyPolicyModal();
  });

  // Full Guide Tutorial Modal (Dynamically controlled from Admin FULL GUIDE section)
  document.getElementById("openFullGuideBtn")?.addEventListener("click", () => {
    openFullGuideModal();
  });

  // Daily Lucky Spin Modal (Luxury Dark-Gold Rotating Wheel + Admin Secret Weights)
  const buildSpinWheelSVG = (rewards) => {
    const n = rewards.length;
    const sliceDeg = 360 / n;
    const cx = 140;
    const cy = 140;
    const outerRimR = 136;
    const sliceR = 120;
    const innerArchR = 113;

    let maxAmount = -1;
    let maxIdx = -1;
    rewards.forEach((item, i) => {
      const amt = Number(item.amount || 0);
      if (amt > maxAmount) {
        maxAmount = amt;
        maxIdx = i;
      }
    });

    const buildSliceIcon = (amt, isJackpot) => {
      if (isJackpot) {
        return `
          <g transform="translate(-10,-10)">
            <path d="M5 6 C5 3.5, 15 3.5, 15 6 L13.5 8 L17.5 13 C18.5 16.5, 15.5 19, 10 19 C4.5 19, 1.5 16.5, 2.5 13 L6.5 8 Z" fill="url(#spinGoldCoin)" stroke="#5c3305" stroke-width="1"/>
            <rect x="6.2" y="7" width="7.6" height="1.8" rx="0.9" fill="#fef3c7"/>
            <text x="10" y="15.2" fill="#451a03" font-family="Rajdhani, sans-serif" font-size="8.5" font-weight="900" text-anchor="middle">৳</text>
          </g>
        `;
      }
      if (amt >= 10) {
        return `
          <g transform="translate(-10,-10)">
            <path d="M5.5 6 C5.5 3.8, 14.5 3.8, 14.5 6 L13.2 8 L16.8 12.8 C17.8 16, 15 18.5, 10 18.5 C5 18.5, 2.2 16, 3.2 12.8 L6.8 8 Z" fill="url(#spinGoldCoin)" stroke="#6b3e07" stroke-width="0.9"/>
            <rect x="6.5" y="7.1" width="7" height="1.5" rx="0.7" fill="#fef08a"/>
            <text x="10" y="15" fill="#451a03" font-family="Rajdhani, sans-serif" font-size="7.8" font-weight="900" text-anchor="middle">৳</text>
          </g>
        `;
      }
      if (amt > 0) {
        return `
          <g transform="translate(-10,-10)">
            <circle cx="8" cy="12" r="5.5" fill="url(#spinGoldCoin)" stroke="#6b3e07" stroke-width="0.9"/>
            <circle cx="13" cy="9.5" r="5.2" fill="url(#spinGoldCoin)" stroke="#6b3e07" stroke-width="0.9"/>
            <text x="13" y="12.2" fill="#451a03" font-family="Rajdhani, sans-serif" font-size="7.2" font-weight="900" text-anchor="middle">৳</text>
          </g>
        `;
      }
      return `
        <g transform="translate(-10,-10)">
          <circle cx="8" cy="11.5" r="5.2" fill="url(#spinSilverCoin)" stroke="#475569" stroke-width="0.9"/>
          <circle cx="13" cy="9.5" r="4.8" fill="url(#spinSilverCoin)" stroke="#475569" stroke-width="0.9"/>
          <text x="13" y="12" fill="#1e293b" font-family="Rajdhani, sans-serif" font-size="7" font-weight="900" text-anchor="middle">★</text>
        </g>
      `;
    };

    const slicesMarkup = rewards
      .map((item, idx) => {
        const startDeg = idx * sliceDeg;
        const endDeg = (idx + 1) * sliceDeg;
        const startRad = ((startDeg - 90) * Math.PI) / 180;
        const endRad = ((endDeg - 90) * Math.PI) / 180;
        const x1 = cx + sliceR * Math.cos(startRad);
        const y1 = cy + sliceR * Math.sin(startRad);
        const x2 = cx + sliceR * Math.cos(endRad);
        const y2 = cy + sliceR * Math.sin(endRad);
        const largeArc = sliceDeg > 180 ? 1 : 0;

        const isJackpot = idx === maxIdx && maxAmount > 0;
        const fill = isJackpot
          ? "url(#spinJackpotSlice)"
          : idx % 2 === 0
            ? "url(#spinSlateDark)"
            : "url(#spinSlateAlt)";

        const ax1 = cx + innerArchR * Math.cos(startRad + 0.03);
        const ay1 = cy + innerArchR * Math.sin(startRad + 0.03);
        const ax2 = cx + innerArchR * Math.cos(endRad - 0.03);
        const ay2 = cy + innerArchR * Math.sin(endRad - 0.03);

        const midDeg = startDeg + sliceDeg / 2;
        const midRad = ((midDeg - 90) * Math.PI) / 180;

        const iconR = n >= 12 ? 97 : 95;
        const ix = cx + iconR * Math.cos(midRad);
        const iy = cy + iconR * Math.sin(midRad);

        const textR = n >= 12 ? 66 : 64;
        const tx = cx + textR * Math.cos(midRad);
        const ty = cy + textR * Math.sin(midRad);
        const label = String(item.label || `৳${Number(item.amount || 0)}`).slice(0, 10);
        const fontSize = n >= 12 ? 9.5 : n >= 9 ? 10.5 : 11.5;
        const textRot = midDeg > 180 ? midDeg + 90 : midDeg - 90;
        const iconRot = midDeg;
        const amt = Number(item.amount || 0);

        return `
          <path d="M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${sliceR} ${sliceR} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z" fill="${fill}" stroke="#c89742" stroke-width="1.8" stroke-linejoin="round" />
          <path d="M ${ax1.toFixed(2)} ${ay1.toFixed(2)} A ${innerArchR} ${innerArchR} 0 ${largeArc} 1 ${ax2.toFixed(2)} ${ay2.toFixed(2)}" fill="none" stroke="${isJackpot ? "#fde68a" : "#926928"}" stroke-width="0.9" opacity="0.75" />
          <g transform="translate(${ix.toFixed(2)}, ${iy.toFixed(2)}) rotate(${iconRot.toFixed(2)}) scale(${n >= 12 ? 0.84 : 0.94})">
            ${buildSliceIcon(amt, isJackpot)}
          </g>
          <text x="${tx.toFixed(2)}" y="${ty.toFixed(2)}" fill="${isJackpot ? "#fef3c7" : "#f3e8c8"}" font-family="Rajdhani, sans-serif" font-size="${fontSize}" font-weight="800" text-anchor="middle" dominant-baseline="central" transform="rotate(${textRot.toFixed(2)} ${tx.toFixed(2)} ${ty.toFixed(2)})">${esc(label)}</text>
        `;
      })
      .join("");

    const studs = Array.from({ length: 18 })
      .map((_, i) => {
        const deg = (i * 360) / 18;
        const rad = ((deg - 90) * Math.PI) / 180;
        const sx = cx + 128 * Math.cos(rad);
        const sy = cy + 128 * Math.sin(rad);
        const bright = i % 3 === 0;
        return `
          <circle cx="${sx.toFixed(2)}" cy="${sy.toFixed(2)}" r="${bright ? 3.2 : 2.3}" fill="${bright ? "#fef3c7" : "#d4a24c"}" opacity="${bright ? 0.98 : 0.85}" />
          ${bright ? `<circle cx="${sx.toFixed(2)}" cy="${sy.toFixed(2)}" r="5.5" fill="#fde68a" opacity="0.22" />` : ""}
        `;
      })
      .join("");

    return `
      <svg viewBox="0 0 280 280" class="spin-wheel-svg" aria-hidden="true">
        <defs>
          <radialGradient id="spinSlateDark" cx="50%" cy="50%" r="70%">
            <stop offset="0%" stop-color="#171d28" />
            <stop offset="100%" stop-color="#232c3c" />
          </radialGradient>
          <radialGradient id="spinSlateAlt" cx="50%" cy="50%" r="70%">
            <stop offset="0%" stop-color="#1d2432" />
            <stop offset="100%" stop-color="#2a3446" />
          </radialGradient>
          <radialGradient id="spinJackpotSlice" cx="30%" cy="50%" r="80%">
            <stop offset="0%" stop-color="#ea8c15" />
            <stop offset="62%" stop-color="#b45c0c" />
            <stop offset="100%" stop-color="#6b3005" />
          </radialGradient>
          <linearGradient id="spinGoldCoin" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fef08a" />
            <stop offset="50%" stop-color="#eab308" />
            <stop offset="100%" stop-color="#a16207" />
          </linearGradient>
          <linearGradient id="spinSilverCoin" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#f8fafc" />
            <stop offset="55%" stop-color="#cbd5e1" />
            <stop offset="100%" stop-color="#64748b" />
          </linearGradient>
        </defs>
        <circle cx="${cx}" cy="${cy}" r="${outerRimR}" fill="#121722" stroke="#d4a24c" stroke-width="2" />
        <circle cx="${cx}" cy="${cy}" r="122.5" fill="none" stroke="#8f6524" stroke-width="1.6" />
        ${slicesMarkup}
        <circle cx="${cx}" cy="${cy}" r="${sliceR}" fill="none" stroke="#e5b963" stroke-width="2.2" />
        <circle cx="${cx}" cy="${cy}" r="33" fill="none" stroke="#d4a24c" stroke-width="2" />
        ${studs}
      </svg>
    `;
  };

  const buildSpinPointerSVG = () => `
    <svg viewBox="0 0 48 60" aria-hidden="true">
      <defs>
        <linearGradient id="ptrShieldFrame" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#f1f5f9" />
          <stop offset="50%" stop-color="#94a3b8" />
          <stop offset="100%" stop-color="#475569" />
        </linearGradient>
        <linearGradient id="ptrGoldTrim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#fde68a" />
          <stop offset="100%" stop-color="#926928" />
        </linearGradient>
        <linearGradient id="ptrCrystalGem" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#a5f3fc" />
          <stop offset="48%" stop-color="#06b6d4" />
          <stop offset="100%" stop-color="#0f766e" />
        </linearGradient>
      </defs>
      <path d="M24 2 L44 13 L40 31 L24 58 L8 31 L4 13 Z" fill="url(#ptrShieldFrame)" stroke="#1e293b" stroke-width="1.5" />
      <path d="M24 6 L39 15 L36 29 L24 50 L12 29 L9 15 Z" fill="#18202c" stroke="url(#ptrGoldTrim)" stroke-width="1.4" />
      <path d="M24 10 L34 17 L31 28 L24 41 L17 28 L14 17 Z" fill="url(#ptrCrystalGem)" />
      <path d="M24 10 L24 41 L17 28 L14 17 Z" fill="#cffafe" opacity="0.28" />
      <path d="M22.5 41 L25.5 41 L24 57 Z" fill="url(#ptrShieldFrame)" />
    </svg>
  `;

  const pickWeightedSpinIndex = (rewards) => {
    const positive = [];
    let totalWeight = 0;
    rewards.forEach((r, idx) => {
      const w = Math.max(0, Number(r.chance ?? 0));
      if (w > 0) {
        totalWeight += w;
        positive.push({ idx, w });
      }
    });
    if (totalWeight <= 0 || !positive.length) {
      return Math.floor(Math.random() * rewards.length);
    }
    let roll = Math.random() * totalWeight;
    for (const item of positive) {
      if (roll < item.w) return item.idx;
      roll -= item.w;
    }
    return positive[positive.length - 1].idx;
  };

  let spinInProgress = false;
  document.getElementById("openLuckySpinBtn")?.addEventListener("click", () => {
    if (!state.user || !state.profile) return openAuthModal("login");
    if (requireVerifiedPhone(() => document.getElementById("openLuckySpinBtn")?.click())) return;
    if (state.profile.banned) return showToast("আপনার অ্যাকাউন্ট ব্যান অবস্থায় রয়েছে।", "error");
    if (spinInProgress) return showToast("স্পিন প্রসেস চলছে, অনুগ্রহ করে কয়েক সেকেন্ড অপেক্ষা করুন।", "info");
    const lastSpin = Number(state.profile.lastSpinClaim || 0);
    const cooldownMs = 20 * 3600 * 1000;
    const remMs = cooldownMs - (Date.now() - lastSpin);
    const canSpin = remMs <= 0;
    const remHrs = Math.max(1, Math.ceil(remMs / 3600000));
    const rewards = Array.isArray(state.appConfig.spinRewards) && state.appConfig.spinRewards.length >= 2
      ? state.appConfig.spinRewards
      : DEFAULT_APP_CONFIG.spinRewards;

    document.getElementById("infoModalTitle").textContent = "ডেইলি লাকি স্পিন (Lucky Spin)";
    document.getElementById("infoModalBody").innerHTML = `
      <div class="spin-wheel-box">
        <p class="row-sub">প্রতি ২০ ঘণ্টায় একবার চাকা ঘুরিয়ে জিতে নিন আকর্ষণীয় গেম বোনাস!</p>
        <div class="spin-wheel-stage">
          <div class="spin-pointer" aria-hidden="true">${buildSpinPointerSVG()}</div>
          <div class="spin-wheel-outer">
            <div id="spinWheelRotator" class="spin-wheel-rotator" style="transform: rotate(0deg);">
              ${buildSpinWheelSVG(rewards)}
            </div>
          </div>
          <div class="spin-wheel-hub">SPIN</div>
        </div>
        <div id="spinResultDisplay" class="spin-result-display tabular">${canSpin ? "চাকা ঘোরাতে প্রস্তুত!" : `${remHrs}h বাকি`}</div>
        <p id="spinStatusHint" class="row-sub">${canSpin ? "নিচের বাটনে ট্যাপ করে বোর্ডটি ঘোরান" : "আপনি আজকের লাকি স্পিন ব্যবহার করেছেন।"}</p>
      </div>
      <button type="button" id="spinNowBtn" class="btn btn-primary btn-full" ${canSpin ? "" : "disabled"}>${canSpin ? "এখনই স্পিন করুন!" : `${remHrs} ঘণ্টা পর আবার চেষ্টা করুন`}</button>
    `;
    openModal("infoModal");

    document.getElementById("spinNowBtn")?.addEventListener("click", (ev) => {
      if (spinInProgress) return;
      spinInProgress = true;
      const btn = ev.currentTarget;
      btn.disabled = true;
      const rotator = document.getElementById("spinWheelRotator");
      const display = document.getElementById("spinResultDisplay");
      const hint = document.getElementById("spinStatusHint");

      const winIdx = pickWeightedSpinIndex(rewards);
      const winSlice = rewards[winIdx];
      const won = Math.min(1000, Math.max(0, Number(winSlice.amount || 0)));
      const winLabel = String(winSlice.label || `৳${won}`);

      const sliceDeg = 360 / rewards.length;
      const centerDeg = (winIdx + 0.5) * sliceDeg;
      const jitter = (Math.random() - 0.5) * (sliceDeg * 0.45);
      const landingMod = (360 - ((centerDeg + jitter) % 360) + 360) % 360;
      const finalRotation = 7 * 360 + landingMod;

      display.textContent = "চাকা ঘুরছে...";
      hint.textContent = "কাঁটা কোথায় থামে দেখুন!";
      playSpinWheelSound(4550);

      if (rotator) {
        rotator.style.transform = "rotate(0deg)";
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            rotator.style.transform = `rotate(${finalRotation.toFixed(2)}deg)`;
          });
        });
      }

      setTimeout(async () => {
        stopActiveSpinSound();
        const liveDisplay = document.getElementById("spinResultDisplay");
        const liveHint = document.getElementById("spinStatusHint");
        const liveBtn = document.getElementById("spinNowBtn");
        try {
          await runTransaction(db, async (tx) => {
            const uRef = doc(db, "users", state.user.uid);
            const uSnap = await tx.get(uRef);
            if (!uSnap.exists()) throw new Error("ইউজার প্রোফাইল পাওয়া যায়নি।");
            const uData = uSnap.data();
            if (uData.banned === true) throw new Error("আপনার অ্যাকাউন্ট ব্যান অবস্থায় রয়েছে।");
            const lastClaim = Number(uData.lastSpinClaim || 0);
            if (Date.now() - lastClaim < cooldownMs) {
              throw new Error("আজকের লাকি স্পিন ইতিমধ্যে সম্পন্ন হয়েছে।");
            }
            const nowMs = Date.now();
            tx.update(uRef, {
              depositBalance: Number(uData.depositBalance || 0) + won,
              lastSpinClaim: nowMs,
              updatedAt: serverTimestamp()
            });
            if (won > 0) {
              const txId = `tx_spin_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
              tx.set(doc(db, "transactions", txId), {
                id: txId,
                uid: state.user.uid,
                type: "lucky_spin",
                amount: won,
                title: "ডেইলি লাকি স্পিন বোনাস",
                description: `স্পিন করে ${winLabel} (৳${won}) গেম ব্যালেন্সে যোগ হয়েছে`,
                balanceType: "deposit",
                createdAtMs: nowMs,
                createdAt: serverTimestamp()
              });
            }
          });
          playSpinOutcomeSound(won > 0);
          if (liveDisplay) liveDisplay.textContent = won > 0 ? `জিতেছেন: ${winLabel}!` : `${winLabel} (পরের বার চেষ্টা করুন)`;
          if (liveHint) liveHint.textContent = won > 0 ? `অভিনন্দন! ৳${won} আপনার ডিপোজিট ব্যালেন্সে যোগ হয়েছে।` : "এবার বোনাস ওঠেনি, ২০ ঘণ্টা পর আবার স্পিন করুন!";
          if (liveBtn) liveBtn.textContent = "স্পিন সম্পন্ন হয়েছে";
          showToast(won > 0 ? `লাকি স্পিনে ৳${won} জিতেছেন!` : "এবার বোনাস ওঠেনি, পরের বার চেষ্টা করুন!", won > 0 ? "success" : "info");
        } catch (err) {
          if (liveBtn) liveBtn.disabled = false;
          showToast(err.message || "স্পিন প্রসেস করতে সমস্যা হয়েছে।", "error");
        } finally {
          spinInProgress = false;
        }
      }, 4700);
    });
  });

  document.getElementById("maintenanceAdminBtn").addEventListener("click", () => openAuthModal("login"));
}

// Capture ?ref=CODE from URL if present
const urlParams = new URLSearchParams(window.location.search);
if (urlParams.get("ref")) {
  localStorage.setItem("bd_pending_ref", urlParams.get("ref").trim().toUpperCase());
}

setupPWA();
setupAuthHandlers();
setupWalletForms();
setupProfileForms();
setupChallengeHandlers();
setupAdminDelegation();
setupGlobalEvents();
initLudoModule({
  db,
  fs: {
    collection,
    doc,
    getDoc,
    getDocs,
    setDoc,
    updateDoc,
    deleteDoc,
    query,
    where,
    orderBy,
    limit,
    startAfter,
    onSnapshot,
    runTransaction,
    writeBatch,
    serverTimestamp
  },
  state,
  helpers: {
    esc,
    showToast,
    openModal,
    closeModal,
    navigateTo,
    openAuthModal,
    openPhoneVerifyModal,
    isUserPhoneVerified,
    buildAvatarInnerHtml,
    playUiSound,
    handleFirestoreError,
    getEffectiveAppLogoUrl,
    sanitizeSafeUrl
  }
});
setAppLang(getAppLang(), { applyNow: true });
startLanguageObserver();
attachPublicListeners();

onAuthStateChanged(auth, async (user) => {
  state.user = user;
  state.delegatedAdminRole = null;
  state.rootRevoked = false;
  state.rootStatusLoaded = false;
  syncComputedAdminState(user);
  syncLiveTickerAuthScope(user?.uid || "");
  if (user) {
    attachUserListeners(user);
    try {
      await ensureUserProfile(user);
      sweepExpiredOpenChallenges();
      if (state.isSuperAdmin) {
        await seedDefaultsIfAdmin(user);
      }
      if (hasAdminPermission("matches")) {
        autoSyncExpiredMatchesToLive();
      }
    } catch (err) {
      if (isOfflineFirestoreErr(err)) {
        console.warn("Firestore temporarily offline during auth bootstrap; live listener will sync once online.");
      } else {
        console.error("Auth bootstrap error:", err);
        showToast("অ্যাকাউন্ট লোড করতে সমস্যা হয়েছে, আবার চেষ্টা করুন।", "error");
      }
    }
  } else {
    detachUserListeners();
  }
  renderAll();
});
