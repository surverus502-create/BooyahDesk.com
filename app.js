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
  persistentLocalCache,
  persistentMultipleTabManager,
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
  onSnapshot,
  runTransaction,
  writeBatch,
  serverTimestamp,
  increment
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig, BRAND_CONFIG } from "./firebase-config.js";

// Initialize Firebase with long-polling fallback & resilient local cache
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const fsDbId = firebaseConfig.firestoreDatabaseId || undefined;
let db;
try {
  db = initializeFirestore(
    app,
    {
      experimentalForceLongPolling: true,
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
    },
    fsDbId
  );
} catch {
  try {
    db = initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        localCache: memoryLocalCache()
      },
      fsDbId
    );
  } catch {
    db = fsDbId ? getFirestore(app, fsDbId) : getFirestore(app);
  }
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

// Validate Firestore connection on startup with retry before flagging config errors
async function testFirestoreConnection() {
  for (let i = 0; i < 3; i++) {
    try {
      await getDocFromServer(doc(db, "app_config", "public"));
      return;
    } catch (err) {
      if (isOfflineFirestoreErr(err)) {
        if (i < 2) {
          await sleepMs(1200 * (i + 1));
          continue;
        }
        if (typeof navigator === "undefined" || navigator.onLine !== false) {
          console.error("Please check your Firebase configuration.");
        }
      }
      return;
    }
  }
}
testFirestoreConnection();

function handleFirestoreError(error, operationType, path) {
  if (isOfflineFirestoreErr(error)) {
    console.warn(`Firestore offline retry (${operationType} ${path || ""}):`, error?.message || error);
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
    title: "Privacy Policy & Fair Play Rules",
    text:
      "BooyahDesk-এ অংশগ্রহণকারী সকল প্লেয়ারের তথ্য সুরক্ষিত রাখা হয়। কোনো প্রকার হ্যাক, ফাইল ইউজ, এমুলেটর (অনুমোদিত না হলে) বা ফেক TrxID ব্যবহার করলে অ্যাকাউন্ট ব্যান ও ব্যালেন্স বাজেয়াপ্ত করা হবে। ম্যাচ শুরুর ১০ মিনিট আগে Room ID ও Password দেওয়া হয়।"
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
        "১. Solo, Duo বা Squad প্রতিটি ম্যাচে অবশ্যই নিজের নির্ধারিত স্লটে বসতে হবে।\n২. Solo ম্যাচে কোনোরকম টিমিং করা সম্পূর্ণ নিষিদ্ধ—প্রমাণিত হলে অ্যাকাউন্ট ব্যান ও পুরস্কার বাতিল হবে।\n৩. হ্যাক, ফাইল ইউজ, এমুলেটর (অনুমোদিত না হলে) বা বাগ অ্যাবিউজ করা যাবে না।\n৪. ম্যাচ শুরুর ১০ মিনিট আগে Room ID ও Password আনলক হয়; সময়মতো রুমে জয়েন করুন।\n৫. ম্যাচ শেষে সঠিক Free Fire IGN ম্যাচ অনুযায়ী কিল ও প্রাইজ যোগ হবে।"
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
  ]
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
  adminUnlocked: false,
  adminPasscode: "2026",
  activeView: "home",
  rulesReturnView: "profile",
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

function showToast(message, type = "info") {
  const container = document.getElementById("toastContainer");
  if (!container) return;
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = message;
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

function isStrictAdminUser(user) {
  return Boolean(
    user &&
    user.email &&
    user.email.toLowerCase() === BRAND_CONFIG.adminEmail.toLowerCase() &&
    user.emailVerified === true
  );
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
    if (nowMs - prevMs < 900) return;
    if (kind === "notify" && nowMs - Number(lastSoundPlayedAt.get("deposit") || 0) < 1600) {
      return;
    }
    lastSoundPlayedAt.set(kind, nowMs);

    const ctx = ensureAudioContextUnlocked();
    if (!ctx) return;
    const now = ctx.currentTime;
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
  admin: {
    title: "অ্যাডমিন কন্ট্রোল প্যানেল | BooyahDesk",
    desc: "BooyahDesk ম্যাচ, ওয়ালেট, স্পিন এবং ইউজার ম্যানেজমেন্ট ড্যাশবোর্ড।"
  }
};

function navigateTo(view) {
  if (view === "admin" && !state.isAdmin) {
    showToast("শুধুমাত্র অনুমোদিত অ্যাডমিন প্রবেশ করতে পারবেন।", "error");
    return;
  }
  state.activeView = view;
  document.body.dataset.view = view;
  const seo = VIEW_SEO_META[view] || VIEW_SEO_META.home;
  document.title = seo.title;
  const descEl = document.querySelector('meta[name="description"]');
  if (descEl) descEl.setAttribute("content", seo.desc);

  document.querySelectorAll(".view-section").forEach((sec) => {
    sec.classList.toggle("active", sec.id === `view-${view}`);
  });
  document.querySelectorAll(".bottom-nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.nav === view || (view === "match-details" && btn.dataset.nav === "matches"));
  });
  window.scrollTo({ top: 0, behavior: "smooth" });
  renderAll();
}

let activeChatRecorderCleanup = null;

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
    if (typeof activeChatRecorderCleanup === "function") {
      activeChatRecorderCleanup();
      activeChatRecorderCleanup = null;
    }
    if (typeof state.chatUnsub === "function") {
      state.chatUnsub();
      state.chatUnsub = null;
    }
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
  if (navBtn) navigateTo(navBtn.dataset.nav);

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
  const syncOnline = () => offlineBanner?.classList.toggle("hidden", navigator.onLine);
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
            ...DEFAULT_APP_CONFIG.privacyPolicy,
            ...(raw.privacyPolicy || {}),
            text:
              raw.privacyPolicy?.text ??
              raw.socialLinks?.privacyPolicyText ??
              DEFAULT_APP_CONFIG.privacyPolicy.text
          },
          developerInfo: {
            ...DEFAULT_APP_CONFIG.developerInfo,
            ...(raw.developerInfo || {})
          }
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
      renderChallengesView();
      renderLeaderboardView();
      renderAdminView();
    },
    (err) => handleFirestoreError(err, "list", "custom_challenges")
  );

  state.unsubs.push(uConfig, uCats, uMatches, uLb, uLbMonthly, uRefLb, uLive, uChallenges);
}

async function seedDefaultsIfAdmin(user) {
  if (!isStrictAdminUser(user)) return;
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

async function ensureUserProfile(user, extraName = "", pendingRefCode = "") {
  if (!user || !user.uid) return;
  if (ensureProfileInFlight.has(user.uid)) {
    return ensureProfileInFlight.get(user.uid);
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
      const displayName = (extraName || user.displayName || emailFallback).slice(0, 80);
      const referralCode = `BD${numericId}`;
      const newProfile = {
        uid: user.uid,
        numericId,
        email: (user.email || "").slice(0, 160),
        emailVerified: Boolean(user.emailVerified),
        name: displayName,
        firstName: displayName.split(" ")[0] || "",
        lastName: displayName.split(" ").slice(1).join(" ") || "",
        username: `player_${numericId}`,
        ign: "",
        gameUid: "",
        phone: "",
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
        username: `player_${numericId}`,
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

      const codeToApply = (pendingRefCode || localStorage.getItem("bd_pending_ref") || "").trim().toUpperCase();
      if (codeToApply) {
        localStorage.removeItem("bd_pending_ref");
        state.profile = newProfile;
        await applyReferralCode(codeToApply, true);
      }
    } else {
      const d = existing.data();
      if (d && d.banned === false && d.emailVerified !== Boolean(user.emailVerified)) {
        await updateDoc(userRef, {
          emailVerified: Boolean(user.emailVerified),
          updatedAt: serverTimestamp()
        });
      }
    }
  })().finally(() => {
    ensureProfileInFlight.delete(user.uid);
  });

  ensureProfileInFlight.set(user.uid, task);
  return task;
}

function detachUserListeners() {
  if (typeof state.chatUnsub === "function") {
    state.chatUnsub();
    state.chatUnsub = null;
  }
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
  state.adminUnlocked = false;
}

function attachUserListeners(user) {
  detachUserListeners();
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
      renderAdminView();
    },
    (err) => handleFirestoreError(err, "list", "deposits")
  );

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
      renderAdminView();
    },
    (err) => handleFirestoreError(err, "list", "withdrawals")
  );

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

  const uAdmPromos = onSnapshot(
    collection(db, "promo_codes"),
    (snap) => {
      state.promoCodes = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderAdminView();
    },
    (err) => handleFirestoreError(err, "list", "promo_codes")
  );

  const uSecret = onSnapshot(
    doc(db, "admin_secrets", "config"),
    (snap) => {
      if (snap.exists()) {
        state.adminPasscode = snap.data().passcode || "2026";
      }
    },
    (err) => handleFirestoreError(err, "get", "admin_secrets/config")
  );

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

  state.adminUnsubs.push(uAdmDep, uAdmWd, uAdmTopups, uAdmDisputes, uAdmUsers, uAdmPromos, uSecret, uAdmChallenges);
}

const autoDeletedChallengeIds = new Set();
function sweepExpiredSettledChallenges() {
  if (!state.isAdmin) return;
  const now = Date.now();
  const tenMinMs = 10 * 60 * 1000;
  (state.customChallenges || []).forEach((c) => {
    if (c.status !== "completed" && c.status !== "cancelled") return;
    const resolvedAt = Number(c.resolvedAtMs || c.completedAtMs || 0);
    if (!resolvedAt || now - resolvedAt < tenMinMs) return;
    if (autoDeletedChallengeIds.has(c.id)) return;
    autoDeletedChallengeIds.add(c.id);
    deleteDoc(doc(db, "custom_challenges", c.id)).catch(() => {
      autoDeletedChallengeIds.delete(c.id);
    });
  });
}

setInterval(() => {
  if (state.isAdmin) {
    sweepExpiredSettledChallenges();
    if (state.activeView === "admin" && state.adminTab === "challenges" && state.adminUnlocked) {
      renderAdminView();
    }
  }
}, 30000);

// ============================================================================
// Auth Modal & Actions
// ============================================================================
function openAuthModal(mode = "login") {
  state.authMode = mode;
  document.querySelectorAll("[data-auth-mode]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.authMode === mode);
  });
  document.getElementById("authNameGroup").classList.toggle("hidden", mode !== "register");
  document.getElementById("authReferGroup").classList.toggle("hidden", mode !== "register");
  document.getElementById("authPasswordGroup").classList.toggle("hidden", mode === "forgot");

  const titles = {
    login: "BooyahDesk লগইন",
    register: "নতুন অ্যাকাউন্ট তৈরি করুন",
    forgot: "পাসওয়ার্ড রিসেট করুন"
  };
  const submitTexts = {
    login: "লগইন করুন",
    register: "রেজিস্টার করুন",
    forgot: "রিসেট লিংক পাঠান"
  };
  document.getElementById("authModalTitle").textContent = titles[mode];
  document.getElementById("authSubmitBtn").textContent = submitTexts[mode];

  const pendingRef = localStorage.getItem("bd_pending_ref");
  if (pendingRef && mode === "register") {
    document.getElementById("authReferInput").value = pendingRef;
  }

  openModal("authModal");
}

function setupAuthHandlers() {
  document.querySelectorAll("[data-auth-mode]").forEach((btn) => {
    btn.addEventListener("click", () => openAuthModal(btn.dataset.authMode));
  });

  document.getElementById("headerAuthBtn").addEventListener("click", () => {
    if (state.user) navigateTo("profile");
    else openAuthModal("login");
  });

  document.getElementById("googleSignInBtn").addEventListener("click", async () => {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      await ensureUserProfile(cred.user);
      closeModal("authModal");
      showToast("সফলভাবে Google দিয়ে সাইন-ইন হয়েছে!", "success");
    } catch (err) {
      showToast("Google সাইন-ইন ব্যর্থ হয়েছে: " + (err.message || ""), "error");
    }
  });

  document.getElementById("authEmailForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("authEmailInput").value.trim();
    const password = document.getElementById("authPasswordInput").value;
    const name = document.getElementById("authNameInput").value.trim();
    const refCode = document.getElementById("authReferInput").value.trim().toUpperCase();

    try {
      if (state.authMode === "login") {
        await signInWithEmailAndPassword(auth, email, password);
        closeModal("authModal");
        showToast("লগইন সফল হয়েছে!", "success");
      } else if (state.authMode === "register") {
        if (!name) return showToast("আপনার নাম লিখুন।", "warning");
        if (password.length < 6) return showToast("পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।", "warning");
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        await updateProfile(cred.user, { displayName: name });
        await sendEmailVerification(cred.user).catch(() => {});
        await ensureUserProfile(cred.user, name, refCode);
        closeModal("authModal");
        showToast("অ্যাকাউন্ট তৈরি হয়েছে! ভেরিফিকেশন ইমেইল পাঠানো হয়েছে।", "success");
      } else {
        await sendPasswordResetEmail(auth, email);
        showToast("পাসওয়ার্ড রিসেট লিংক আপনার ইমেইলে পাঠানো হয়েছে।", "success");
        openAuthModal("login");
      }
    } catch (err) {
      showToast(err.message || "অথেনটিকেশন সমস্যা হয়েছে।", "error");
    }
  });

  document.getElementById("logoutBtn")?.addEventListener("click", async () => {
    await signOut(auth);
    showToast("লগআউট সম্পন্ন হয়েছে।", "info");
    navigateTo("home");
  });
}

// ============================================================================
// Rendering: Header, Notice Bar, Hero Slider, Announcement Popup
// ============================================================================
function renderHeaderAndNotice() {
  const cfg = state.appConfig;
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
// Live Social Proof Ticker & Daily / Weekly Quests
// ============================================================================
function renderLiveSocialTicker() {
  const feed = state.liveFeed || [];
  const targets = [
    { wrap: document.getElementById("liveSocialTicker"), track: document.getElementById("liveSocialTickerTrack") },
    { wrap: document.getElementById("walletSocialTicker"), track: document.getElementById("walletSocialTickerTrack") }
  ];

  targets.forEach(({ wrap, track }) => {
    if (!wrap || !track) return;
    if (!feed.length) {
      wrap.classList.add("hidden");
      track.innerHTML = "";
      return;
    }
    wrap.classList.remove("hidden");
    const itemsHtml = feed
      .slice(0, 12)
      .map((item) => {
        const amt = Number(item.amount || 0);
        const icon = item.type === "withdraw" ? "💸" : item.type === "challenge" ? "⚔️" : "🏆";
        return `<span class="live-ticker-item">${icon} ${esc(item.text || "")} ${amt > 0 ? `<strong>৳${amt}</strong>` : ""}</span>`;
      })
      .join("");
    track.innerHTML = itemsHtml + itemsHtml;
  });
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
  if (!state.isAdmin) return;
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

  let list = state.matches.filter((m) => getEffectiveMatchStatus(m) !== "cancelled");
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
        roleLabel: modeCount === 1 ? "Free Fire IGN" : `Player ${idx + 1}`,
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
    roleLabel: modeCount === 1 ? "Free Fire IGN" : `Player ${idx + 1}`,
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
  if (updated && state.activeView === "match-details") {
    renderMatchDetailsView();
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
      (state.profile.permanentSquad.members || []).some((mb) => mb.ign)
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
    const ignEls = [...document.querySelectorAll(".join-ign-input")];
    if (ignEls[0] && !ignEls[0].value.trim() && state.profile?.ign) {
      ignEls[0].value = state.profile.ign;
    }
    const members = sq.members || [];
    for (let idx = 1; idx < ignEls.length; idx++) {
      const m = members[idx - 1];
      if (m && m.ign) ignEls[idx].value = m.ign;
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
    const details = document.getElementById("dispDetails").value.trim().slice(0, 1000);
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

  let items = [];
  if (state.historyFilter === "deposits") {
    items = state.deposits.map((d) => ({
      title: `ডিপোজিট (${d.method.toUpperCase()}) · ${d.trxId}`,
      sub: `${d.senderPhone}${d.rejectReason ? ` · কারণ: ${d.rejectReason}` : ""}`,
      amount: `+৳${d.amount}`,
      status: d.status
    }));
  } else if (state.historyFilter === "withdrawals") {
    items = state.withdrawals.map((w) => ({
      title: `উইথড্র (${w.method.toUpperCase()} - ${w.accountType})`,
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
    items = state.transactions.map((t) => ({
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
    if (state.profile.banned) return showToast("আপনার অ্যাকাউন্ট ব্যান অবস্থায় রয়েছে।", "error");
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const elig = getWithdrawEligibility();
    if (!elig.allowed) {
      return showToast(elig.blockReason || "এই মুহূর্তে উইথড্র চালু নেই।", "warning");
    }
    const accountType = document.getElementById("wdAccountType").value;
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
          accountType,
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
          description: `${phone} (${accountType})`,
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
            <input id="profUsername" type="text" maxlength="40" value="${esc(p.username || "")}" placeholder="username" />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label for="profIgn">Free Fire IGN</label>
            <input id="profIgn" type="text" maxlength="40" value="${esc(p.ign || "")}" placeholder="যেমন: BD_KING_FF" />
          </div>
          <div class="form-group">
            <label for="profGameUid">Free Fire Game UID</label>
            <input id="profGameUid" type="text" maxlength="30" value="${esc(p.gameUid || "")}" placeholder="যেমন: 1928374650" />
          </div>
        </div>
        <div class="form-group">
          <label for="profPhone">মোবাইল নম্বর (১১ ডিজিট BD)</label>
          <input id="profPhone" type="tel" maxlength="11" value="${esc(p.phone || "")}" placeholder="017XXXXXXXX" />
        </div>
        <button type="submit" class="btn btn-primary btn-full">তথ্য সেভ করুন</button>
      </form>
    </div>

    <div data-edit-panel="squad" class="${activeTab === "squad" ? "" : "hidden"}">
      <p class="row-sub" style="margin-bottom:10px;">একবার টিমমেটদের Free Fire গেম আইডির নাম (IGN) সেভ করলে Duo বা Squad ম্যাচে ১-ক্লিকে Auto-Fill করতে পারবেন। প্লেয়ার ১ হিসেবে আপনার নিজের প্রোফাইল IGN অটো বসবে।</p>
      <form id="permanentSquadForm" class="stack-form">
        <div class="form-group">
          <label for="sqIgn2">টিমমেট ২ গেম আইডির নাম (IGN)</label>
          <input id="sqIgn2" type="text" maxlength="40" value="${esc(members[0]?.ign || "")}" placeholder="টিমমেট ২-এর Free Fire নাম লিখুন" />
        </div>
        <div class="form-group">
          <label for="sqIgn3">টিমমেট ৩ গেম আইডির নাম (IGN)</label>
          <input id="sqIgn3" type="text" maxlength="40" value="${esc(members[1]?.ign || "")}" placeholder="টিমমেট ৩-এর Free Fire নাম লিখুন" />
        </div>
        <div class="form-group">
          <label for="sqIgn4">টিমমেট ৪ গেম আইডির নাম (IGN)</label>
          <input id="sqIgn4" type="text" maxlength="40" value="${esc(members[2]?.ign || "")}" placeholder="টিমমেট ৪-এর Free Fire নাম লিখুন" />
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

  document.getElementById("profileEditForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const phone = document.getElementById("profPhone").value.trim();
    if (phone && !BD_PHONE_REGEX.test(phone)) {
      return showToast("সঠিক ১১ ডিজিটের BD মোবাইল নম্বর দিন (013–019...)।", "error");
    }
    const cleanUsername = document.getElementById("profUsername").value.trim().replace(/^@+/, "").slice(0, 40);
    const payload = {
      firstName: document.getElementById("profFirstName").value.trim().slice(0, 40),
      lastName: document.getElementById("profLastName").value.trim().slice(0, 40),
      name: document.getElementById("profName").value.trim().slice(0, 80) || "Player",
      username: cleanUsername || `player_${p.numericId}`,
      ign: document.getElementById("profIgn").value.trim().slice(0, 40),
      gameUid: document.getElementById("profGameUid").value.trim().slice(0, 30),
      phone,
      updatedAt: serverTimestamp()
    };
    try {
      await updateDoc(doc(db, "users", state.user.uid), payload);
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
      showToast("প্রোফাইল সেভ করতে সমস্যা: " + (err.message || ""), "error");
    }
  });

  document.getElementById("permanentSquadForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const permanentSquad = {
      teamName: "",
      members: [
        { ign: document.getElementById("sqIgn2").value.trim().slice(0, 40), uid: "" },
        { ign: document.getElementById("sqIgn3").value.trim().slice(0, 40), uid: "" },
        { ign: document.getElementById("sqIgn4").value.trim().slice(0, 40), uid: "" }
      ]
    };
    try {
      await updateDoc(doc(db, "users", state.user.uid), { permanentSquad, updatedAt: serverTimestamp() });
      showToast("স্থায়ী স্কোয়াড তথ্য সেভ হয়েছে!", "success");
      closeModal("infoModal");
    } catch (err) {
      showToast("স্কোয়াড সেভ করতে সমস্যা: " + (err.message || ""), "error");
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
      showToast("ইমেইল পাঠাতে সমস্যা: " + (err.message || ""), "error");
    }
  });

  document.getElementById("refreshVerifyBtn")?.addEventListener("click", async () => {
    await state.user.reload();
    state.isAdmin = isStrictAdminUser(auth.currentUser);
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
      showToast("পাসওয়ার্ড আপডেট ব্যর্থ: " + (err.message || "বর্তমান পাসওয়ার্ড ভুল।"), "error");
    }
  });
}

function openCommunityChatModal() {
  if (!state.user || !state.profile) return openAuthModal("login");
  if (typeof activeChatRecorderCleanup === "function") {
    activeChatRecorderCleanup();
    activeChatRecorderCleanup = null;
  }
  if (typeof state.chatUnsub === "function") {
    state.chatUnsub();
    state.chatUnsub = null;
  }

  document.getElementById("infoModalTitle").textContent = "Community Chat (লাইভ প্লেয়ার চ্যাট)";
  document.getElementById("infoModalBody").innerHTML = `
    <div class="chat-modal-wrap">
      <p class="row-sub">টেক্সট, ছবি বা ভয়েস মেসেজে খেলোয়াড়দের সাথে ভদ্রভাবে কথা বলুন। স্প্যাম বা গালাগালি করলে অ্যাকাউন্ট ব্যান হবে।</p>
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
  openModal("infoModal");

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
      document.getElementById("chatRecSendBtn")?.addEventListener("click", () => stopRecordingResources(false));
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

  const qChat = query(collection(db, "community_chat"), orderBy("createdAtMs", "desc"), limit(60));
  state.chatUnsub = onSnapshot(
    qChat,
    (snap) => {
      const msgs = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => Number(a.createdAtMs || 0) - Number(b.createdAtMs || 0));

      if (!feedEl) return;
      if (!msgs.length) {
        feedEl.innerHTML = `<div class="empty-state">এখনো কোনো মেসেজ নেই। প্রথম মেসেজটি আপনিই পাঠান!</div>`;
        return;
      }

      feedEl.innerHTML = msgs
        .map((m) => {
          const mine = m.uid === state.user.uid;
          const canDel = mine || state.isAdmin;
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

function openPrivacyPolicyModal() {
  const pp = state.appConfig.privacyPolicy || {};
  const title = pp.title || "Privacy Policy & Fair Play Rules";
  const text =
    pp.text ??
    state.appConfig.socialLinks?.privacyPolicyText ??
    DEFAULT_APP_CONFIG.socialLinks.privacyPolicyText;
  document.getElementById("infoModalTitle").textContent = title;
  document.getElementById("infoModalBody").innerHTML = `<p style="white-space:pre-line;line-height:1.65;">${esc(text)}</p>`;
  openModal("infoModal");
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

function renderChallengeCardHTML(c) {
  const uid = state.user?.uid || "";
  const isCreator = Boolean(uid && c.creatorUid === uid);
  const isOpponent = Boolean(uid && c.opponentUid === uid);
  const fee = Number(c.entryFee || 0);
  const commPct = Number(c.commissionPercent ?? state.appConfig.limits?.customChallengeCommissionPercent ?? 10);
  const pool = fee * 2;
  const prize = Number(c.winnerPrize || Math.round(pool * (1 - commPct / 100)));

  const statusLabels = {
    open: { text: "Upcoming (ওপেন)", cls: "status-pending" },
    accepted: { text: "Live (খেলা চলছে)", cls: "status-approved" },
    proof_submitted: { text: "Completed (রিভিউ)", cls: "status-pending" },
    completed: { text: "Completed (সমাপ্ত)", cls: "status-paid" },
    cancelled: { text: "বাতিল / রিফান্ড", cls: "status-rejected" }
  };
  const st = statusLabels[c.status] || { text: c.status, cls: "status-pending" };

  let actionsHtml = "";
  if (c.status === "open") {
    if (isCreator) {
      actionsHtml = `<button type="button" class="btn btn-danger-outline btn-xs" data-cancel-challenge="${esc(c.id)}">বাতিল ও রিফান্ড (৳${fee})</button>`;
    } else if (state.user) {
      actionsHtml = `<button type="button" class="btn btn-primary btn-full" data-accept-challenge="${esc(c.id)}">একসেপ্ট করুন (এন্ট্রি ফি ৳${fee})</button>`;
    } else {
      actionsHtml = `<button type="button" class="btn btn-sky btn-full" data-open-auth="login">লগইন করে একসেপ্ট করুন</button>`;
    }
  } else if (c.status === "accepted" && (isCreator || isOpponent)) {
    actionsHtml = `
      <button type="button" class="btn btn-sky btn-xs" data-challenge-room="${esc(c.id)}">${isCreator ? "Room ID / Pass দিন" : "Room ID / Pass দেখুন"}</button>
      <button type="button" class="btn btn-emerald btn-xs" data-challenge-proof="${esc(c.id)}">ফলাফল / সমস্যা ও স্ক্রিনশট দিন</button>
    `;
  } else if (c.status === "proof_submitted" && (isCreator || isOpponent)) {
    actionsHtml = `
      <button type="button" class="btn btn-sky btn-xs" data-challenge-room="${esc(c.id)}">Room ID / Pass</button>
      <button type="button" class="btn btn-outline btn-xs" data-challenge-proof="${esc(c.id)}">প্রমাণ / বিবরণ আপডেট</button>
    `;
  }

  return `
  <article class="challenge-card">
    <div class="challenge-card-head">
      <div>
        <h3 class="row-title">${esc(c.title)}</h3>
        <p class="row-sub">${esc(c.mode)} · ${esc(c.map)} · কাস্টম রুম: Creator</p>
      </div>
      <span class="status-label ${st.cls}">${esc(st.text)}</span>
    </div>

    <div class="challenge-meta-grid">
      <div><span>এন্ট্রি ফি</span><strong class="tabular">৳${fee}</strong></div>
      <div><span>উইনিং প্রাইজ</span><strong class="tabular" style="color:#34d399;">৳${prize}</strong></div>
      <div><span>প্ল্যাটফর্ম ফি</span><strong class="tabular">${commPct}%</strong></div>
    </div>

    <div class="challenge-players-row">
      <span>তৈরি করেছেন: <strong>${esc(c.creatorIgn)}</strong> ${c.creatorGameUid ? `<span class="ch-uid-tag">UID: ${esc(c.creatorGameUid)}</span>` : ""}</span>
      <span>প্রতিপক্ষ: <strong>${c.opponentIgn ? esc(c.opponentIgn) : "অপেক্ষমাণ..."}</strong> ${c.opponentGameUid ? `<span class="ch-uid-tag">UID: ${esc(c.opponentGameUid)}</span>` : ""}</span>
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

    ${actionsHtml ? `<div class="admin-btn-row" style="margin-top:2px;">${actionsHtml}</div>` : ""}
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
  const isParticipantOrAdmin = (c) =>
    Boolean(state.isAdmin || (uid && (c.creatorUid === uid || c.opponentUid === uid)));

  document.querySelectorAll("[data-ch-filter]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.chFilter === state.challengeFilter);
  });

  const all = state.customChallenges || [];
  const filter = state.challengeFilter || "all";
  let filtered = [];

  if (filter === "upcoming") {
    filtered = all.filter((c) => c.status === "open");
  } else if (filter === "live") {
    filtered = all.filter((c) => c.status === "accepted" && isParticipantOrAdmin(c));
  } else if (filter === "completed") {
    filtered = all.filter(
      (c) => (c.status === "proof_submitted" || c.status === "completed" || c.status === "cancelled") && isParticipantOrAdmin(c)
    );
  } else {
    // All: Live (only Creator/Opponent/Admin) + Upcoming (everyone)
    filtered = all
      .filter((c) => c.status === "open" || (c.status === "accepted" && isParticipantOrAdmin(c)))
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
    ? filtered.map((c) => renderChallengeCardHTML(c)).join("")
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
    ? all.filter((c) => c.creatorUid === uid).sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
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
        ? targetList.map((c) => renderChallengeCardHTML(c)).join("")
        : `<div class="empty-state">${myEmptyText}</div>`;
    }
  }
}

function openAcceptChallengeModal(cid) {
  if (state.appConfig?.customChallengeEnabled === false) {
    return showToast("Create / তৈরী বর্তমানে বন্ধ আছে।", "warning");
  }
  if (!state.user || !state.profile) return openAuthModal("login");
  if (state.profile.banned) return showToast("আপনার অ্যাকাউন্ট ব্যান অবস্থায় রয়েছে।", "error");

  const c = state.customChallenges.find((x) => x.id === cid);
  if (!c || c.status !== "open") return showToast("এই চ্যালেঞ্জটি আর ওপেন নেই।", "warning");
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

async function cancelOpenChallenge(cid) {
  if (!state.user) return openAuthModal("login");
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
      tx.update(cRef, { status: "cancelled", updatedAt: serverTimestamp() });
      tx.update(uRef, {
        depositBalance: Number(uData.depositBalance || 0) + refundAmt,
        lastChallengeRefundId: cid,
        updatedAt: serverTimestamp()
      });

      const txId = `tx_chref_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      tx.set(doc(db, "transactions", txId), {
        id: txId,
        uid: state.user.uid,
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
      if (submitBtn) submitBtn.disabled = true;
      try {
        await setDoc(doc(db, "custom_challenges", cid, "private", "room"), {
          roomId,
          roomPassword,
          updatedAt: serverTimestamp()
        });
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
        <label for="chProofUrl">অথবা ছবির লিংক (URL - ঐচ্ছিক)</label>
        <input id="chProofUrl" type="url" value="${uploadedDataUrl && !uploadedDataUrl.startsWith("data:") ? esc(uploadedDataUrl) : ""}" placeholder="https://..." />
      </div>
      <div class="form-group">
        <label for="chProofNote">বিস্তারিত বর্ণনা (কে জিতেছে / কোনো সমস্যা হলে লিখুন)</label>
        <textarea id="chProofNote" required maxlength="500" placeholder="যেমন: আমি ৭-৩ রাউন্ডে জিতেছি, অথবা প্রতিপক্ষ নিয়ম ভঙ্গ করেছে...">${esc(existingProof?.note || "")}</textarea>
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
    const urlInputRaw = document.getElementById("chProofUrl").value.trim();
    const cleanUrlInput = urlInputRaw ? normalizeBannerUrl(urlInputRaw) : "";
    if (urlInputRaw && !cleanUrlInput) {
      return showToast("সঠিক ছবির URL দিন (https://...)।", "warning");
    }
    const note = document.getElementById("chProofNote").value.trim().slice(0, 500);
    const finalImg = sanitizeSafeUrl((cleanUrlInput || uploadedDataUrl || "").slice(0, 320000), true);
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
    if (state.profile.banned) return showToast("আপনার অ্যাকাউন্ট ব্যান অবস্থায় রয়েছে।", "error");
    const submitBtn = e.target.querySelector('button[type="submit"]');

    const title = document.getElementById("chTitle").value.trim().slice(0, 100);
    const mode = document.getElementById("chMode").value;
    const map = document.getElementById("chMap").value;
    const rawFeeNum = Number(document.getElementById("chEntryFee").value);
    const entryFee = Number.isFinite(rawFeeNum) ? Math.round(rawFeeNum) : NaN;
    const creatorIgn = document.getElementById("chCreatorIgn").value.trim().slice(0, 60);
    const creatorGameUid = document.getElementById("chCreatorGameUid").value.trim().slice(0, 30);
    const rules = document.getElementById("chRules").value.trim().slice(0, 1000);
    const commPct = Math.min(50, Math.max(0, Number(state.appConfig.limits?.customChallengeCommissionPercent ?? 10)));

    if (title.length < 2) return showToast("সঠিক চ্যালেঞ্জের নাম দিন।", "warning");
    if (!creatorIgn) return showToast("আপনার Free Fire IGN দিন।", "warning");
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
          createdAtMs: Date.now(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });

        const txId = `tx_ch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        tx.set(doc(db, "transactions", txId), {
          id: txId,
          uid: state.user.uid,
          type: "challenge_create",
          amount: -entryFee,
          title: `কাস্টম চ্যালেঞ্জ তৈরি: ${title}`,
          description: `${mode} · ${map}`,
          balanceType: "deposit",
          createdAtMs: Date.now(),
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
      showToast("কাস্টম চ্যালেঞ্জ পাবলিশ হয়েছে! Upcoming সেকশনে সবাই দেখতে পাবে।", "success");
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
    const canBtn = e.target.closest("[data-cancel-challenge]");
    if (canBtn) return cancelOpenChallenge(canBtn.dataset.cancelChallenge);
    const roomBtn = e.target.closest("[data-challenge-room]");
    if (roomBtn) return openChallengeRoomModal(roomBtn.dataset.challengeRoom, false);
    const proofBtn = e.target.closest("[data-challenge-proof]");
    if (proofBtn) return openChallengeProofModal(proofBtn.dataset.challengeProof);
  };

  document.getElementById("openChallengesList")?.addEventListener("click", handleChallengeListClick);
  document.getElementById("myChallengesList")?.addEventListener("click", handleChallengeListClick);
}

// ============================================================================
// Admin Panel (Strictly Locked to Verified rakib.hassan.425326@gmail.com)
// ============================================================================
function renderAdminView(force = false) {
  if (state.activeView !== "admin") return;

  const deniedBox = document.getElementById("adminDeniedBox");
  const gateBox = document.getElementById("adminPasscodeGate");
  const workspace = document.getElementById("adminWorkspace");

  if (!state.isAdmin) {
    deniedBox.classList.remove("hidden");
    gateBox.classList.add("hidden");
    workspace.classList.add("hidden");
    return;
  }

  deniedBox.classList.add("hidden");
  if (!state.adminUnlocked) {
    gateBox.classList.remove("hidden");
    workspace.classList.add("hidden");
    return;
  }

  gateBox.classList.add("hidden");
  workspace.classList.remove("hidden");

  const pendingDepCount = state.adminDeposits.filter((d) => d.status === "pending").length;
  const pendingWdCount = state.adminWithdrawals.filter((w) => w.status === "pending").length;
  const pendingTopupCount = state.adminTopups.filter((t) => t.status === "pending").length;
  const unseenCompletedCount = (state.customChallenges || []).filter(
    (c) => c.status === "proof_submitted" && c.adminSeen !== true
  ).length;
  const openDisputeCount = state.adminDisputes.filter((d) => d.status === "open").length;
  const depBadge = document.getElementById("admPendingDepBadge");
  if (depBadge) depBadge.textContent = pendingDepCount;
  const wdBadge = document.getElementById("admPendingWdBadge");
  if (wdBadge) wdBadge.textContent = pendingWdCount;
  const topupBadge = document.getElementById("admPendingTopupBadge");
  if (topupBadge) topupBadge.textContent = pendingTopupCount;
  const chBadge = document.getElementById("admPendingChallengeBadge");
  if (chBadge) chBadge.textContent = unseenCompletedCount;
  const dispBadge = document.getElementById("admOpenDisputeBadge");
  if (dispBadge) dispBadge.textContent = openDisputeCount;
  document.querySelectorAll("[data-admin-tab]").forEach((b) => b.classList.toggle("active", b.dataset.adminTab === state.adminTab));

  const content = document.getElementById("adminTabContent");
  if (!force && content && content.children.length > 0) {
    const active = document.activeElement;
    const isTypingInAdmin =
      active &&
      content.contains(active) &&
      ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName);
    const hasActiveEdit = ["admMatchEditId", "admCatEditId", "admPopEditIdx", "admBanEditIdx", "admRuleEditIdx"].some(
      (id) => Boolean(document.getElementById(id)?.value)
    );
    const isMatchFormOpen = state.adminTab === "matches" && state.adminMatchFormOpen;
    if (isTypingInAdmin || hasActiveEdit || isMatchFormOpen) return;
  }

  const tab = state.adminTab;

  if (tab === "overview") renderAdminOverview(content);
  else if (tab === "deposits") renderAdminDeposits(content);
  else if (tab === "withdrawals") renderAdminWithdrawals(content);
  else if (tab === "topups") renderAdminTopups(content);
  else if (tab === "topup_settings") renderAdminTopupSettings(content);
  else if (tab === "create_settings") renderAdminCreateSettings(content);
  else if (tab === "community_chat") renderAdminCommunityChatSettings(content);
  else if (tab === "matches") renderAdminMatches(content);
  else if (tab === "challenges") renderAdminChallenges(content);
  else if (tab === "disputes") renderAdminDisputes(content);
  else if (tab === "categories") renderAdminCategories(content);
  else if (tab === "content") renderAdminContent(content);
  else if (tab === "settings") renderAdminSettings(content);
  else if (tab === "users") renderAdminUsers(content);
  else if (tab === "quests") renderAdminQuests(content);
  else if (tab === "faqs") renderAdminFaqs(content);
  else if (tab === "guides") renderAdminGuides(content);
  else if (tab === "rules") renderAdminRules(content);
  else if (tab === "support") renderAdminSupport(content);
  else if (tab === "privacy_policy") renderAdminPrivacyPolicy(content);
  else if (tab === "developer_info") renderAdminDeveloperInfo(content);
  else if (tab === "payment") renderAdminPaymentSettings(content);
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

function renderAdminDeposits(container) {
  if (!state.adminDeposits.length) {
    container.innerHTML = `<div class="empty-state">কোনো ডিপোজিট রিকোয়েস্ট নেই।</div>`;
    return;
  }
  container.innerHTML = state.adminDeposits
    .map(
      (d) => `
      <div class="admin-item-card">
        <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <div>
            <strong>${esc(d.userName)} (#${d.userNumericId}) · ৳${d.amount}</strong>
            <p class="row-sub">${esc(d.method.toUpperCase())} · নম্বর: ${esc(d.senderPhone)} · TrxID: <code>${esc(d.trxId)}</code></p>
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
      </div>`
    )
    .join("");
}

function renderAdminWithdrawals(container) {
  if (!state.adminWithdrawals.length) {
    container.innerHTML = `<div class="empty-state">কোনো উইথড্র রিকোয়েস্ট নেই।</div>`;
    return;
  }
  container.innerHTML = state.adminWithdrawals
    .map(
      (w) => `
      <div class="admin-item-card">
        <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <div>
            <strong>${esc(w.userName)} (#${w.userNumericId}) · ৳${w.amount}</strong>
            <p class="row-sub">${esc(w.method.toUpperCase())} (${esc(w.accountType)}) · নম্বর: ${esc(w.phone)}</p>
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
      </div>`
    )
    .join("");
}

function sortMatchesSoonestFirst(a, b) {
  const ta = Number(a?.startTime || 0) > 0 ? Number(a.startTime) : Number.MAX_SAFE_INTEGER;
  const tb = Number(b?.startTime || 0) > 0 ? Number(b.startTime) : Number.MAX_SAFE_INTEGER;
  return ta - tb;
}

function renderAdminMatches(container) {
  const selectedCatId = state.adminMatchCategory;

  // 1) Category Selection Grid (ALL first + all categories)
  if (!selectedCatId) {
    const totalMatches = state.matches.length;
    const totalActive = state.matches.filter((m) => {
      const st = getEffectiveMatchStatus(m);
      return st === "upcoming" || st === "live";
    }).length;

    container.innerHTML = `
      <p class="row-sub" style="margin-bottom:10px;">যেকোনো ক্যাটাগরি (অথবা <strong>ALL</strong>) সিলেক্ট করে ওই ক্যাটাগরির ম্যাচ দেখা, এডিট, ডিলিট ও নতুন ম্যাচ তৈরি করুন।</p>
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
            const catMatches = state.matches.filter((m) => m.categoryId === c.id);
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
    return;
  }

  // Validate selected category still exists if not "all"
  const isAll = selectedCatId === "all";
  const selectedCat = isAll ? null : state.categories.find((c) => c.id === selectedCatId);
  if (!isAll && !selectedCat) {
    state.adminMatchCategory = null;
    state.adminMatchFormOpen = false;
    return renderAdminMatches(container);
  }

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
  const catOptions = state.categories
    .map(
      (c) =>
        `<option value="${esc(c.id)}" ${!isAll && c.id === selectedCatId ? "selected" : ""}>${esc(c.name)}</option>`
    )
    .join("");
  const mapOptions = FF_MAPS.map((mp) => `<option value="${esc(mp)}">${esc(mp)}</option>`).join("");

  const catNameMap = Object.fromEntries(state.categories.map((c) => [c.id, c.name]));
  const rawList = isAll ? [...state.matches] : state.matches.filter((m) => m.categoryId === selectedCatId);

  // Active matches (upcoming/live) sorted soonest-start-first -> furthest-start-last; ended/cancelled below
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

  const defaultThumb = selectedCat?.imageUrl || "./cat-lonewolf.jpg";
  const headingTitle = isAll ? "সব ক্যাটাগরি (ALL)" : selectedCat.name;

  container.innerHTML = `
    <div class="adm-match-subbar">
      <div class="adm-match-sub-left">
        <button type="button" id="admMatchBackBtn" class="btn btn-outline btn-xs">← সব ক্যাটাগরি</button>
        <div class="adm-match-sub-title">
          <strong>${esc(headingTitle)}</strong>
          <span class="tabular">মোট ${sortedMatches.length} টি ম্যাচ · আগে শুরু হওয়া ম্যাচ উপরে</span>
        </div>
      </div>
      <button type="button" id="admOpenNewMatchBtn" class="btn btn-primary btn-xs">+ নতুন ম্যাচ তৈরি করুন</button>
    </div>

    <div id="admMatchFormWrap" class="card-surface ${state.adminMatchFormOpen ? "" : "hidden"}" style="margin-bottom:14px;">
      <div class="adm-match-form-head">
        <h3 class="card-title">নতুন ম্যাচ তৈরি / এডিট করুন</h3>
        <button type="button" id="admMCancelEdit" class="btn btn-outline btn-xs">বন্ধ করুন</button>
      </div>
      <form id="admMatchForm" class="stack-form">
        <input type="hidden" id="admMatchEditId" value="" />
        <div class="form-grid-2">
          <div class="form-group"><label>ম্যাচ শিরোনাম</label><input id="admMTitle" required placeholder="যেমন: লোন উলফ #০২" /></div>
          <div class="form-group"><label>ক্যাটাগরি</label><select id="admMCat">${catOptions}</select></div>
        </div>
        <div class="form-grid-2">
          <div class="form-group"><label>গেম মোড</label><select id="admMMode"><option>Solo</option><option>Duo</option><option>Squad</option></select></div>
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
          <div class="form-group"><label>এন্ট্রি ফি (৳) [খালি রাখলে FREE]</label><input id="admMFee" type="number" min="0" placeholder="খালি রাখলে FREE দেখাবে" value="" /></div>
          <div class="form-group"><label>মোট পুরস্কার (৳)</label><input id="admMPrize" type="number" min="0" required value="160" /></div>
        </div>
        <div class="form-grid-2">
          <div class="form-group"><label>প্রতি কিল (৳) [ঐচ্ছিক]</label><input id="admMKill" type="number" min="0" placeholder="খালি রাখলে ০ দেখাবে" value="" /></div>
          <div class="form-group"><label>মোট স্লট</label><input id="admMSlots" type="number" min="2" required value="4" /></div>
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
          <div class="form-group"><label>স্ট্যাটাস</label><select id="admMStatus"><option value="upcoming">upcoming</option><option value="live">live</option><option value="completed">completed</option></select></div>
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
          <div class="form-group"><label>YouTube Live URL (ঐচ্ছিক)</label><input id="admMYt" placeholder="https://youtube.com/live/..." /></div>
        </div>
        <div class="form-group">
          <label for="admMRuleSelect">ম্যাচের নিয়মকানুন (Rules সিলেক্ট করুন)</label>
          <select id="admMRuleSelect" required></select>
          <input type="hidden" id="admMLegacyRules" value="" />
          <span id="admMRulePreviewHint" class="adm-img-size-hint"></span>
        </div>
        <div class="admin-btn-row">
          <button type="submit" class="btn btn-primary">ম্যাচ সেভ করুন</button>
          <button type="button" id="admMResetBtn" class="btn btn-outline">বাতিল</button>
        </div>
      </form>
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

  // Default datetime input
  const setDefaultMatchStart = () => {
    const defDt = new Date(Date.now() + 3600 * 1000);
    defDt.setMinutes(defDt.getMinutes() - defDt.getTimezoneOffset());
    const startEl = document.getElementById("admMStart");
    if (startEl) startEl.value = defDt.toISOString().slice(0, 16);
  };
  setDefaultMatchStart();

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

  syncAdminMatchRuleSelect();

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
  syncRandomPlayerFieldUI(false);

  document.getElementById("admMMode")?.addEventListener("change", () => syncRandomPlayerFieldUI());
  document.getElementById("admMRandomPlayer")?.addEventListener("change", () => syncRandomPlayerFieldUI());

  const closeAndResetMatchForm = () => {
    const form = document.getElementById("admMatchForm");
    if (form) form.reset();
    const editEl = document.getElementById("admMatchEditId");
    if (editEl) editEl.value = "";
    if (!isAll) {
      const catSel = document.getElementById("admMCat");
      if (catSel) catSel.value = selectedCatId;
    }
    populateAdminMediaField("admMThumb", "admMThumbData", "admMThumbPreview", "admMThumbClear", defaultThumb, defaultThumb || "./cat-br.jpg");
    syncPriceMoneyTriggerDisplay([]);
    syncAdminMatchRuleSelect();
    syncRandomPlayerFieldUI(false);
    const subBtn = form?.querySelector('button[type="submit"]');
    if (subBtn) subBtn.textContent = "ম্যাচ সেভ করুন";
    setDefaultMatchStart();
    state.adminMatchFormOpen = false;
    document.getElementById("admMatchFormWrap")?.classList.add("hidden");
  };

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

  document.getElementById("admMatchBackBtn")?.addEventListener("click", () => {
    state.adminMatchCategory = null;
    state.adminMatchFormOpen = false;
    renderAdminView(true);
  });

  document.getElementById("admOpenNewMatchBtn")?.addEventListener("click", () => {
    closeAndResetMatchForm();
    state.adminMatchFormOpen = true;
    const wrap = document.getElementById("admMatchFormWrap");
    if (wrap) {
      wrap.classList.remove("hidden");
      wrap.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    document.getElementById("admMTitle")?.focus();
  });

  document.getElementById("admMCancelEdit")?.addEventListener("click", () => {
    closeAndResetMatchForm();
    renderAdminView(true);
  });

  document.getElementById("admMResetBtn")?.addEventListener("click", () => {
    closeAndResetMatchForm();
    renderAdminView(true);
  });

  document.getElementById("admMatchForm").addEventListener("submit", async (e) => {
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
      closeAndResetMatchForm();
      showToast("ম্যাচ সেভ হয়েছে!", "success");
      renderAdminView(true);
    } catch (err) {
      showToast("ম্যাচ সেভ করতে সমস্যা হয়েছে: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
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

function renderAdminTopupSettings(container) {
  const isTopupEnabled = state.appConfig?.topupEnabled !== false;
  const isShopEnabled = state.appConfig?.shopEnabled !== false;
  const rawPkgs = Array.isArray(state.appConfig?.diamondPackages)
    ? state.appConfig.diamondPackages
    : DEFAULT_APP_CONFIG.diamondPackages;
  const draftPkgs = rawPkgs.map((p, i) => ({
    id: String(p.id || `pkg_${i + 1}`),
    name: String(p.name || ""),
    diamonds: Number(p.diamonds || 0),
    price: Number(p.price || 10),
    badge: String(p.badge || "")
  }));

  const rawProds = Array.isArray(state.appConfig?.shopProducts)
    ? state.appConfig.shopProducts
    : DEFAULT_APP_CONFIG.shopProducts;
  const draftProds = rawProds.map((p, i) => ({
    id: String(p.id || `sp_${i + 1}`),
    name: String(p.name || ""),
    desc: String(p.desc || ""),
    price: Number(p.price || 10),
    badge: String(p.badge || "")
  }));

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
        <button type="submit" class="btn btn-primary">+ নতুন অফার যুক্ত করুন</button>
      </form>
    </div>

    <div class="card-surface" style="margin-bottom:16px;">
      <div class="adm-topup-status-bar" style="margin-bottom:6px;">
        <h3 class="card-title" style="margin:0;">ডায়মন্ড অফার ও মূল্য নিয়ন্ত্রণ (${draftPkgs.length}টি)</h3>
        ${draftPkgs.length ? `<button type="button" id="admSaveAllPkgsBtn" class="btn btn-emerald btn-xs">সব পরিবর্তন সেভ করুন</button>` : ""}
      </div>
      <p class="row-sub">যেকোনো অফারের দাম বাড়াতে/কমাতে, নাম বদলাতে বা আগের অফার ডিলিট করতে নিচের কন্ট্রোল ব্যবহার করুন।</p>
      <div id="admTopupPkgRows"></div>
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

    <div class="card-surface" style="margin-bottom:14px;">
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
        <button type="submit" class="btn btn-primary">+ নতুন শপ প্রোডাক্ট যুক্ত করুন</button>
      </form>
    </div>

    <div class="card-surface" style="margin-bottom:16px;">
      <div class="adm-topup-status-bar" style="margin-bottom:6px;">
        <h3 class="card-title" style="margin:0;">শপ প্রোডাক্ট তালিকা ও মূল্য নিয়ন্ত্রণ (${draftProds.length}টি)</h3>
        ${draftProds.length ? `<button type="button" id="admSaveAllShopBtn" class="btn btn-emerald btn-xs">সব প্রোডাক্ট সেভ করুন</button>` : ""}
      </div>
      <div id="admShopProdRows"></div>
    </div>
  `;

  const savePkgsToDb = async (pkgsList, msg = "ডায়মন্ড অফার আপডেট হয়েছে!") => {
    const cleaned = pkgsList.map((p, idx) => ({
      id: String(p.id || `pkg_${Date.now()}_${idx}`),
      name: String(p.name || "").trim() || `Offer #${idx + 1}`,
      diamonds: Math.max(0, Math.round(Number(p.diamonds || 0))),
      price: Math.min(50000, Math.max(10, Math.round(Number(p.price || 10)))),
      badge: String(p.badge || "").trim()
    }));
    await setDoc(doc(db, "app_config", "public"), { diamondPackages: cleaned }, { merge: true });
    showToast(msg, "success");
  };

  const saveProdsToDb = async (prodsList, msg = "শপ প্রোডাক্ট আপডেট হয়েছে!") => {
    const cleaned = prodsList.map((p, idx) => ({
      id: String(p.id || `sp_${Date.now()}_${idx}`),
      name: String(p.name || "").trim() || `Product #${idx + 1}`,
      desc: String(p.desc || "").trim(),
      price: Math.min(50000, Math.max(10, Math.round(Number(p.price || 10)))),
      badge: String(p.badge || "").trim()
    }));
    await setDoc(doc(db, "app_config", "public"), { shopProducts: cleaned }, { merge: true });
    showToast(msg, "success");
  };

  const renderPkgRows = () => {
    const wrap = document.getElementById("admTopupPkgRows");
    if (!wrap) return;
    if (!draftPkgs.length) {
      wrap.innerHTML = `<div class="empty-state" style="margin-top:8px;">কোনো ডায়মন্ড অফার নেই। উপর থেকে নতুন অফার যুক্ত করুন।</div>`;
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

  const renderShopRows = () => {
    const wrap = document.getElementById("admShopProdRows");
    if (!wrap) return;
    if (!draftProds.length) {
      wrap.innerHTML = `<div class="empty-state" style="margin-top:8px;">কোনো শপ প্রোডাক্ট নেই। উপর থেকে নতুন প্রোডাক্ট যুক্ত করুন।</div>`;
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

  renderPkgRows();
  renderShopRows();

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
    draftPkgs.push({
      id: `pkg_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name,
      diamonds,
      price,
      badge
    });
    if (submitBtn) submitBtn.disabled = true;
    try {
      await savePkgsToDb(draftPkgs, "নতুন ডায়মন্ড অফার যুক্ত হয়েছে!");
      e.target.reset();
      renderAdminView(true);
    } catch (err) {
      draftPkgs.pop();
      showToast("অফার যুক্ত করতে সমস্যা: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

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
        await savePkgsToDb(draftPkgs, `${draftPkgs[idx].name} (৳${Math.round(pVal)}) সেভ হয়েছে!`);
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
        await savePkgsToDb(draftPkgs, "অফার ডিলিট হয়েছে!");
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
      await savePkgsToDb(draftPkgs, "সব ডায়মন্ড অফারের মূল্য ও তথ্য সেভ হয়েছে!");
      renderAdminView(true);
    } catch (err) {
      showToast("সেভ করতে সমস্যা: " + (err.message || ""), "error");
    } finally {
      btn.disabled = false;
    }
  });

  // Shop Admin Handlers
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
    draftProds.push({
      id: `sp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name,
      desc,
      price,
      badge
    });
    if (submitBtn) submitBtn.disabled = true;
    try {
      await saveProdsToDb(draftProds, "নতুন শপ প্রোডাক্ট যুক্ত হয়েছে!");
      e.target.reset();
      renderAdminView(true);
    } catch (err) {
      draftProds.pop();
      showToast("প্রোডাক্ট যুক্ত করতে সমস্যা: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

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
        await saveProdsToDb(draftProds, `${draftProds[idx].name} (৳${Math.round(pVal)}) সেভ হয়েছে!`);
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
        await saveProdsToDb(draftProds, "প্রোডাক্ট ডিলিট হয়েছে!");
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
      await saveProdsToDb(draftProds, "সব শপ প্রোডাক্ট সেভ হয়েছে!");
      renderAdminView(true);
    } catch (err) {
      showToast("সেভ করতে সমস্যা: " + (err.message || ""), "error");
    } finally {
      btn.disabled = false;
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

function renderAdminCommunityChatSettings(container) {
  const savedLogo = sanitizeSafeUrl(state.appConfig?.communityChatLogo || "", true);
  const STAGE_SIZE = 240;
  const CIRCLE_DIAM = 220;
  const MINI_DIAM = 56;
  const OUT_SIZE = 256;

  container.innerHTML = `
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

function openAdminCategoryModal(cat = null) {
  const isEdit = Boolean(cat && cat.id);
  const nextOrder = state.categories.reduce((mx, c) => Math.max(mx, Number(c.order || 0)), 0) + 1;
  document.getElementById("infoModalTitle").textContent = isEdit
    ? `ক্যাটাগরি এডিট: ${cat.name || ""}`
    : "নতুন ক্যাটাগরি যোগ করুন (Add New)";

  document.getElementById("infoModalBody").innerHTML = `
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
      </div>
    </form>
  `;

  openModal("infoModal");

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

  document.querySelectorAll("[data-cat-img-preset]").forEach((btn) => {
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

  document.getElementById("admCatForm").addEventListener("submit", async (e) => {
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
      closeModal("infoModal");
      showToast(editId ? "ক্যাটাগরি আপডেট হয়েছে!" : "নতুন ক্যাটাগরি যোগ হয়েছে!", "success");
      renderAdminView(true);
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
        closeModal("infoModal");
        showToast("ক্যাটাগরি ডিলিট হয়েছে।", "info");
        renderAdminView(true);
      } catch (err) {
        showToast("ক্যাটাগরি ডিলিট ব্যর্থ: " + (err.message || ""), "error");
        delBtn.disabled = false;
      }
    });
  }
}

function renderAdminCategories(container) {
  container.innerHTML = `
    <p class="row-sub" style="margin-bottom:10px;">নতুন যোগ করতে <strong>Add New</strong>-এ এবং এডিট বা ডিলিট করতে যেকোনো ক্যাটাগরি কার্ডের উপর ক্লিক করুন।</p>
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
  const cfg = state.appConfig;
  const popups = cfg.popups || [];
  const banners = cfg.banners || [];
  const openKey = state.adminContentAccordion;
  const chevronSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" class="adm-accordion-chevron" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M6 9l6 6 6-6"/></svg>`;

  container.innerHTML = `
    <div class="adm-accordion-list">
      <div class="adm-accordion-item ${openKey === "notice" ? "is-open" : ""}" data-adm-acc-item="content:notice">
        <button type="button" class="adm-accordion-btn" data-adm-accordion="content:notice">
          <span class="adm-accordion-title">স্ক্রলিং মারকিউ নোটিশ বার</span>
          ${chevronSvg}
        </button>
        <div class="adm-accordion-body">
          <div class="card-surface">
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
              <div class="form-group"><label>নোটিশ লেখা</label><textarea id="admNoticeText">${esc(cfg.notice?.text || "")}</textarea></div>
              <button type="submit" class="btn btn-primary">নোটিশ আপডেট করুন</button>
            </form>
          </div>
        </div>
      </div>

      <div class="adm-accordion-item ${openKey === "popup" ? "is-open" : ""}" data-adm-acc-item="content:popup">
        <button type="button" class="adm-accordion-btn" data-adm-accordion="content:popup">
          <span class="adm-accordion-title">ইন-অ্যাপ পপআপ বার্তা (লিংক যোগ/এডিট)</span>
          ${chevronSvg}
        </button>
        <div class="adm-accordion-body">
          <div class="card-surface">
            <form id="admAddPopupForm" class="stack-form">
              <input type="hidden" id="admPopEditIdx" value="" />
              <div class="form-grid-2">
                <div class="form-group"><label>ব্যাজ (যেমন: ঘোষণা)</label><input id="admPopBadge" required value="ঘোষণা" /></div>
                <div class="form-group"><label>শিরোনাম</label><input id="admPopTitle" required placeholder="পপআপ টাইটেল" /></div>
              </div>
              <div class="form-grid-2">
                <div class="form-group">
                  <label>পপআপ ছবি (URL বা ফাইল)</label>
                  <input id="admPopImg" value="./popup-rules.jpg" placeholder="https://... বা ./popup-rules.jpg" />
                  <input type="hidden" id="admPopImgData" value="" />
                  <div class="adm-img-upload-row">
                    <img id="admPopImgPreview" class="adm-img-preview-thumb" src="./popup-rules.jpg" alt="Preview" referrerpolicy="no-referrer" />
                    <label class="btn btn-sky btn-xs" for="admPopImgFile" style="cursor:pointer;">ফাইল থেকে ছবি</label>
                    <input id="admPopImgFile" type="file" accept="image/*" class="hidden" />
                    <button type="button" id="admPopImgClear" class="btn btn-outline btn-xs hidden">রিসেট</button>
                  </div>
                  <span class="adm-img-size-hint">রেকমেন্ডেড সাইজ: 1280×720 px (16:9)</span>
                </div>
                <div class="form-group"><label>বাটন লেখা</label><input id="admPopCta" value="ম্যাচ দেখুন" /></div>
              </div>
              <div class="form-grid-2">
                <div class="form-group"><label>পপআপ লিংক URL (ঐচ্ছিক)</label><input id="admPopLinkUrl" placeholder="https://t.me/... বা যেকোনো লিংক" /></div>
                <div class="form-group">
                  <label>অ্যাপের ভেতরের ট্যাব (লিংক না দিলে)</label>
                  <select id="admPopCtaTab">
                    ${buildInAppActionOptionsHtml("matches")}
                  </select>
                </div>
              </div>
              <div class="form-group hidden" id="admPopCatGroup">
                <label for="admPopCatId">নির্দিষ্ট ক্যাটাগরি বেছে নিন</label>
                <select id="admPopCatId">
                  ${buildCategorySelectOptionsHtml("")}
                </select>
              </div>
              <div class="form-group"><label>বিস্তারিত বার্তা</label><textarea id="admPopMsg" required placeholder="নিয়ম বা ঘোষণার বিস্তারিত"></textarea></div>
              <div class="admin-btn-row">
                <button type="submit" id="admPopSubmitBtn" class="btn btn-primary">নতুন পপআপ স্লাইড যোগ করুন</button>
                <button type="button" id="admPopCancelEdit" class="btn btn-outline hidden">রিসেট</button>
              </div>
            </form>
            <div style="margin-top:12px;">
              ${popups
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
                .join("")}
            </div>
          </div>
        </div>
      </div>

      <div class="adm-accordion-item ${openKey === "banner" ? "is-open" : ""}" data-adm-acc-item="content:banner">
        <button type="button" class="adm-accordion-btn" data-adm-accordion="content:banner">
          <span class="adm-accordion-title">হিরো স্লাইডার ব্যানার (লিংক যোগ/এডিট)</span>
          ${chevronSvg}
        </button>
        <div class="adm-accordion-body">
          <div class="card-surface">
            <form id="admAddBannerForm" class="stack-form">
              <input type="hidden" id="admBanEditIdx" value="" />
              <div class="form-grid-2">
                <div class="form-group">
                  <label>ব্যানার ছবি (URL বা ফাইল)</label>
                  <input id="admBanImg" value="./hero-arena.jpg" placeholder="https://... বা ./hero-arena.jpg" />
                  <input type="hidden" id="admBanImgData" value="" />
                  <div class="adm-img-upload-row">
                    <img id="admBanImgPreview" class="adm-img-preview-thumb" src="./hero-arena.jpg" alt="Preview" referrerpolicy="no-referrer" />
                    <label class="btn btn-sky btn-xs" for="admBanImgFile" style="cursor:pointer;">ফাইল থেকে ছবি</label>
                    <input id="admBanImgFile" type="file" accept="image/*" class="hidden" />
                    <button type="button" id="admBanImgClear" class="btn btn-outline btn-xs hidden">রিসেট</button>
                  </div>
                  <span class="adm-img-size-hint">রেকমেন্ডেড সাইজ: 1280×560 px (16:7)</span>
                </div>
                <div class="form-group"><label>টাইটেল</label><input id="admBanTitle" required placeholder="টুর্নামেন্ট শিরোনাম" /></div>
              </div>
              <div class="form-group"><label>সাবটাইটেল</label><input id="admBanSub" placeholder="সংক্ষিপ্ত বিবরণ" /></div>
              <div class="form-grid-2">
                <div class="form-group"><label>ব্যানার লিংক URL (ঐচ্ছিক)</label><input id="admBanLinkUrl" placeholder="https://t.me/... বা যেকোনো লিংক" /></div>
                <div class="form-group">
                  <label>অ্যাপের ভেতরের ট্যাব (লিংক না দিলে)</label>
                  <select id="admBanLinkTab">
                    ${buildInAppActionOptionsHtml("matches")}
                  </select>
                </div>
              </div>
              <div class="form-group hidden" id="admBanCatGroup">
                <label for="admBanCatId">নির্দিষ্ট ক্যাটাগরি বেছে নিন</label>
                <select id="admBanCatId">
                  ${buildCategorySelectOptionsHtml("")}
                </select>
              </div>
              <div class="admin-btn-row">
                <button type="submit" id="admBanSubmitBtn" class="btn btn-primary">স্লাইডারে ব্যানার যোগ করুন</button>
                <button type="button" id="admBanCancelEdit" class="btn btn-outline hidden">রিসেট</button>
              </div>
            </form>
            <div style="margin-top:12px;">
              ${banners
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
                .join("")}
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  document.getElementById("admNoticeForm").addEventListener("submit", async (e) => {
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

  const syncPopCatVisibility = () => {
    const sel = document.getElementById("admPopCtaTab");
    const grp = document.getElementById("admPopCatGroup");
    if (sel && grp) grp.classList.toggle("hidden", sel.value !== "category");
  };
  document.getElementById("admPopCtaTab")?.addEventListener("change", syncPopCatVisibility);

  const syncBanCatVisibility = () => {
    const sel = document.getElementById("admBanLinkTab");
    const grp = document.getElementById("admBanCatGroup");
    if (sel && grp) grp.classList.toggle("hidden", sel.value !== "category");
  };
  document.getElementById("admBanLinkTab")?.addEventListener("change", syncBanCatVisibility);

  const resetPopupForm = () => {
    document.getElementById("admPopEditIdx").value = "";
    document.getElementById("admPopBadge").value = "ঘোষণা";
    document.getElementById("admPopTitle").value = "";
    populateAdminMediaField("admPopImg", "admPopImgData", "admPopImgPreview", "admPopImgClear", "./popup-rules.jpg", "./popup-rules.jpg");
    document.getElementById("admPopCta").value = "ম্যাচ দেখুন";
    document.getElementById("admPopLinkUrl").value = "";
    document.getElementById("admPopCtaTab").value = "matches";
    const popCatEl = document.getElementById("admPopCatId");
    if (popCatEl && popCatEl.options.length) popCatEl.selectedIndex = 0;
    syncPopCatVisibility();
    document.getElementById("admPopMsg").value = "";
    document.getElementById("admPopSubmitBtn").textContent = "নতুন পপআপ স্লাইড যোগ করুন";
    document.getElementById("admPopCancelEdit").classList.add("hidden");
  };

  document.getElementById("admPopCancelEdit").addEventListener("click", () => {
    resetPopupForm();
    renderAdminView(true);
  });

  document.getElementById("admAddPopupForm").addEventListener("submit", async (e) => {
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

    const existing = [...(state.appConfig.popups || [])];
    const isEditing = editIdxStr !== "" && Number(editIdxStr) >= 0 && Number(editIdxStr) < existing.length;
    const prev = isEditing ? existing[Number(editIdxStr)] : null;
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
      order: prev?.order || existing.length + 1
    };

    if (isEditing) {
      existing[Number(editIdxStr)] = popupObj;
    } else {
      existing.push(popupObj);
    }

    if (submitBtn) submitBtn.disabled = true;
    try {
      await setDoc(doc(db, "app_config", "public"), { popups: existing }, { merge: true });
      publishBroadcastNotification(
        `${popupObj.badge || "ঘোষণা"}: ${popupObj.title}`,
        popupObj.message.slice(0, 180),
        "info"
      );
      resetPopupForm();
      showToast(isEditing ? "পপআপ বার্তা ও লিংক আপডেট হয়েছে!" : "পপআপ স্লাইড যোগ হয়েছে!", "success");
      renderAdminView(true);
    } catch (err) {
      showToast("পপআপ সেভ করতে সমস্যা হয়েছে: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  const resetBannerForm = () => {
    document.getElementById("admBanEditIdx").value = "";
    populateAdminMediaField("admBanImg", "admBanImgData", "admBanImgPreview", "admBanImgClear", "./hero-arena.jpg", "./hero-arena.jpg");
    document.getElementById("admBanTitle").value = "";
    document.getElementById("admBanSub").value = "";
    document.getElementById("admBanLinkUrl").value = "";
    document.getElementById("admBanLinkTab").value = "matches";
    const banCatEl = document.getElementById("admBanCatId");
    if (banCatEl && banCatEl.options.length) banCatEl.selectedIndex = 0;
    syncBanCatVisibility();
    document.getElementById("admBanSubmitBtn").textContent = "স্লাইডারে ব্যানার যোগ করুন";
    document.getElementById("admBanCancelEdit").classList.add("hidden");
  };

  document.getElementById("admBanCancelEdit").addEventListener("click", () => {
    resetBannerForm();
    renderAdminView(true);
  });

  document.getElementById("admAddBannerForm").addEventListener("submit", async (e) => {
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

    const existing = [...(state.appConfig.banners || [])];
    const isEditing = editIdxStr !== "" && Number(editIdxStr) >= 0 && Number(editIdxStr) < existing.length;
    const bannerObj = {
      id: isEditing ? (existing[Number(editIdxStr)].id || `b_${Date.now()}`) : `b_${Date.now()}`,
      imageUrl: resolveAdminMediaValue("admBanImg", "admBanImgData", "./hero-arena.jpg"),
      title: document.getElementById("admBanTitle").value.trim(),
      subtitle: document.getElementById("admBanSub").value.trim(),
      linkUrl: cleanLinkUrl,
      linkTab: linkTabVal,
      linkCatId: linkCatVal
    };

    if (isEditing) {
      existing[Number(editIdxStr)] = bannerObj;
    } else {
      existing.push(bannerObj);
    }

    if (submitBtn) submitBtn.disabled = true;
    try {
      await setDoc(doc(db, "app_config", "public"), { banners: existing }, { merge: true });
      publishBroadcastNotification(
        `নতুন ব্যানার আপডেট: ${bannerObj.title}`,
        (bannerObj.subtitle || "হোম স্ক্রিনে নতুন টুর্নামেন্ট ব্যানার যোগ হয়েছে।").slice(0, 180),
        "info"
      );
      resetBannerForm();
      showToast(isEditing ? "হিরো ব্যানার ও লিংক আপডেট হয়েছে!" : "হিরো ব্যানার যোগ হয়েছে!", "success");
      renderAdminView(true);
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
      .filter((c) => c.status === "open")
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
            <p class="row-sub ch-meta-sub">
              তৈরী: <strong>${esc(creatorLabel)}</strong> ${c.creatorGameUid ? `<span class="ch-uid-tag">FF UID: ${esc(c.creatorGameUid)}</span>` : ""} (#${c.creatorNumericId || "---"})
            </p>
            <p class="row-sub ch-meta-sub">
              একসেপ্ট: ${c.opponentIgn ? `<strong>${esc(oppLabel)}</strong> ${c.opponentGameUid ? `<span class="ch-uid-tag">FF UID: ${esc(c.opponentGameUid)}</span>` : ""} (#${c.opponentNumericId || "---"})` : "অপেক্ষমাণ..."}
            </p>
          </div>
          <span class="status-label status-${c.status === "completed" ? "approved" : c.status === "cancelled" ? "rejected" : "pending"}">${esc(c.status)}</span>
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
          <button type="button" class="btn ${creatorU?.banned ? "btn-outline" : "btn-danger-outline"} btn-xs" data-adm-ch-ban="${esc(c.creatorUid)}">${creatorU?.banned ? `Unban ${esc(creatorLabel)}` : `Ban ${esc(creatorLabel)}`}</button>
          ${
            c.opponentUid
              ? `<button type="button" class="btn ${oppU?.banned ? "btn-outline" : "btn-danger-outline"} btn-xs" data-adm-ch-ban="${esc(c.opponentUid)}">${oppU?.banned ? `Unban ${esc(oppLabel)}` : `Ban ${esc(oppLabel)}`}</button>`
              : ""
          }
          <button type="button" class="btn btn-sky btn-xs" data-adm-ch-room="${esc(c.id)}">Room ID/Pass দেখুন</button>
          ${isUnseenCompleted ? `<button type="button" class="btn btn-outline btn-xs" data-adm-ch-mark-seen="${esc(c.id)}">দেখা হয়েছে</button>` : ""}
        </div>
      </div>`;
      })
      .join("");
}

function renderAdminSettings(container) {
  const cfg = state.appConfig;
  const spinRewards = Array.isArray(cfg.spinRewards) && cfg.spinRewards.length >= 2
    ? cfg.spinRewards
    : DEFAULT_APP_CONFIG.spinRewards;
  const openKey = state.adminSettingsAccordion;
  const chevronSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" class="adm-accordion-chevron" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M6 9l6 6 6-6"/></svg>`;

  container.innerHTML = `
    <div class="adm-accordion-list">
      <div class="adm-accordion-item ${openKey === "general" ? "is-open" : ""}" data-adm-acc-item="settings:general">
        <button type="button" class="adm-accordion-btn" data-adm-accordion="settings:general">
          <span class="adm-accordion-title">রেফার বোনাস, কাস্টম চ্যালেঞ্জ কমিশন ও মেইনটেন্যান্স</span>
          ${chevronSvg}
        </button>
        <div class="adm-accordion-body">
          <div class="card-surface">
            <form id="admSettingsForm" class="stack-form">
              <div class="form-group"><label>Maintenance Mode</label><select id="setMaint"><option value="false" ${!cfg.maintenanceMode ? "selected" : ""}>Off</option><option value="true" ${cfg.maintenanceMode ? "selected" : ""}>On</option></select></div>
              <div class="form-grid-2">
                <div class="form-group"><label>রেফার বোনাস (৳) (সর্বোচ্চ ৫০০)</label><input id="setRefer" type="number" min="0" max="500" required value="${cfg.limits?.referralBonusAmount ?? 15}" /></div>
                <div class="form-group"><label>কাস্টম চ্যালেঞ্জ অ্যাপ কমিশন (%)</label><input id="setChCommPct" type="number" min="0" max="50" required value="${cfg.limits?.customChallengeCommissionPercent ?? 10}" /></div>
              </div>
              <button type="submit" class="btn btn-primary">সেটিংস সেভ করুন</button>
            </form>
          </div>
        </div>
      </div>

      <div class="adm-accordion-item ${openKey === "dailyBonus" ? "is-open" : ""}" data-adm-acc-item="settings:dailyBonus">
        <button type="button" class="adm-accordion-btn" data-adm-accordion="settings:dailyBonus">
          <span class="adm-accordion-title">ডেইলি বোনাস কন্ট্রোল</span>
          ${chevronSvg}
        </button>
        <div class="adm-accordion-body">
          <div class="card-surface">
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
              <button type="submit" class="btn btn-primary">ডেইলি বোনাস সেভ করুন</button>
            </form>
          </div>
        </div>
      </div>

      <div class="adm-accordion-item ${openKey === "spin" ? "is-open" : ""}" data-adm-acc-item="settings:spin">
        <button type="button" class="adm-accordion-btn" data-adm-accordion="settings:spin">
          <span class="adm-accordion-title">ডেইলি লাকি স্পিন বোর্ড ও গোপন উইনিং চান্স (%)</span>
          ${chevronSvg}
        </button>
        <div class="adm-accordion-body">
          <div class="card-surface">
            <p class="row-sub" style="margin-bottom:10px;">বোর্ডে কোন ঘরে কত টাকা লেখা থাকবে এবং সেটি পড়ার সম্ভাবনা কত % তা এখান থেকে সেট করুন। এই <strong>% (চান্স)</strong> ইউজারদের কাছে সম্পূর্ণ গোপন থাকবে—ইউজাররা শুধু টাকার অঙ্ক দেখবে।</p>
            <form id="admSpinConfigForm" class="stack-form">
              <div id="admSpinRows"></div>
              <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                <span id="admSpinTotalPct" class="row-sub" style="font-weight:700;color:var(--accent-amber);">মোট চান্স: 100%</span>
                <button type="button" id="admAddSpinSliceBtn" class="btn btn-outline btn-xs">+ নতুন স্লাইস যোগ করুন</button>
              </div>
              <button type="submit" class="btn btn-primary">স্পিন বোর্ড সেভ করুন</button>
            </form>
          </div>
        </div>
      </div>

      <div class="adm-accordion-item ${openKey === "promo" ? "is-open" : ""}" data-adm-acc-item="settings:promo">
        <button type="button" class="adm-accordion-btn" data-adm-accordion="settings:promo">
          <span class="adm-accordion-title">প্রোমো কোড ম্যানেজমেন্ট</span>
          ${chevronSvg}
        </button>
        <div class="adm-accordion-body">
          <div class="card-surface">
            <form id="admPromoForm" class="stack-form">
              <div class="form-grid-2">
                <div class="form-group"><label>কোড (যেমন: BOOYAH20)</label><input id="admPrCode" required /></div>
                <div class="form-group"><label>বোনাস (৳)</label><input id="admPrAmt" type="number" required value="20" /></div>
              </div>
              <div class="form-group"><label>সর্বোচ্চ ব্যবহার লিমিট</label><input id="admPrMax" type="number" required value="50" /></div>
              <button type="submit" class="btn btn-primary">প্রোমো কোড তৈরি করুন</button>
            </form>
            <div style="margin-top:12px;">
              ${state.promoCodes
                .map(
                  (pr) => `
                <div class="history-row" style="margin-bottom:8px;">
                  <div><strong>${esc(pr.code)}</strong> · ৳${pr.amount} <p class="row-sub">ব্যবহৃত: ${pr.usedCount}/${pr.maxUses}</p></div>
                  <button type="button" class="btn btn-danger btn-xs" data-adm-del-promo="${esc(pr.code)}">ডিলিট</button>
                </div>`
                )
                .join("")}
            </div>
          </div>
        </div>
      </div>

      <div class="adm-accordion-item ${openKey === "passcode" ? "is-open" : ""}" data-adm-acc-item="settings:passcode">
        <button type="button" class="adm-accordion-btn" data-adm-accordion="settings:passcode">
          <span class="adm-accordion-title">অ্যাডমিন পাসকোড পরিবর্তন</span>
          ${chevronSvg}
        </button>
        <div class="adm-accordion-body">
          <div class="card-surface">
            <form id="admPassChangeForm" class="inline-refer-form">
              <input id="admNewPassInput" type="password" required placeholder="নতুন পাসকোড" />
              <button type="submit" class="btn btn-secondary btn-sm">পরিবর্তন</button>
            </form>
          </div>
        </div>
      </div>
    </div>
  `;

  // Spin Slices Editor State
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

  document.getElementById("admSpinRows").addEventListener("input", (e) => {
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

  document.getElementById("admSpinRows").addEventListener("click", (e) => {
    const delBtn = e.target.closest(".adm-spin-del");
    if (!delBtn || draftSlices.length <= 2) return;
    const idx = Number(delBtn.dataset.idx);
    draftSlices.splice(idx, 1);
    renderSpinDraftRows();
  });

  document.getElementById("admAddSpinSliceBtn").addEventListener("click", () => {
    if (draftSlices.length >= 16) return showToast("সর্বোচ্চ ১৬টি স্লাইস রাখা যাবে।", "warning");
    draftSlices.push({ id: `sp_${Date.now()}`, label: "৳5", amount: 5, chance: 10 });
    renderSpinDraftRows();
  });

  document.getElementById("admSpinConfigForm").addEventListener("submit", async (e) => {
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

  document.getElementById("admDailyBonusForm").addEventListener("submit", async (e) => {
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

  document.getElementById("admSettingsForm").addEventListener("submit", async (e) => {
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

  document.getElementById("admPromoForm").addEventListener("submit", async (e) => {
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
    } catch (err) {
      showToast("প্রোমো কোড তৈরি করতে সমস্যা: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  document.getElementById("admPassChangeForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const passcode = document.getElementById("admNewPassInput").value.trim();
    if (!passcode) return;
    if (submitBtn) submitBtn.disabled = true;
    try {
      await setDoc(doc(db, "admin_secrets", "config"), { passcode, updatedAt: serverTimestamp() });
      state.adminPasscode = passcode;
      e.target.reset();
      showToast("অ্যাডমিন পাসকোড আপডেট হয়েছে!", "success");
    } catch (err) {
      showToast("পাসকোড আপডেট ব্যর্থ হয়েছে: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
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
        (u.ign || "").toLowerCase().includes(term)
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
          <button type="button" class="btn btn-emerald btn-xs" data-adm-add-bal="${esc(u.uid)}">ব্যালেন্স যোগ</button>
          <button type="button" class="btn ${u.banned ? "btn-sky" : "btn-danger"} btn-xs" data-adm-ban-user="${esc(u.uid)}">${u.banned ? "Unban" : "Ban"}</button>
        </div>
      </div>`
      )
      .join("");
  };
  renderFiltered();
  document.getElementById("admUserSearch").addEventListener("input", (e) => renderFiltered(e.target.value));
}

function renderAdminQuests(container) {
  const questsList = Array.isArray(state.appConfig.quests)
    ? state.appConfig.quests
    : DEFAULT_APP_CONFIG.quests;

  const allowedTypes = ["matches_played", "deposit_amount", "squad_wins", "kills", "referrals"];
  const draftQuests = questsList.map((q, idx) => ({
    id: q.id || `q_${idx + 1}`,
    title: q.title || "",
    desc: q.desc || "",
    cycle: q.cycle === "weekly" ? "weekly" : "daily",
    type: allowedTypes.includes(q.type) ? q.type : "matches_played",
    target: Math.max(1, Number(q.target || 1)),
    reward: Math.min(1000, Math.max(1, Number(q.reward || 5)))
  }));

  const sanitizeQuestPayload = (list) =>
    list.slice(0, 20).map((q, idx) => ({
      id: String(q.id || `q_${idx + 1}`).replace(/[^a-zA-Z0-9_\-]/g, "_").slice(0, 50),
      title: String(q.title || "").trim().slice(0, 80) || "মিশন",
      desc: String(q.desc || "").trim().slice(0, 140) || "টার্গেট পূরণ করে বোনাস জিতুন",
      cycle: q.cycle === "weekly" ? "weekly" : "daily",
      type: allowedTypes.includes(q.type) ? q.type : "matches_played",
      target: Math.min(100000, Math.max(1, Number(q.target || 1))),
      reward: Math.min(1000, Math.max(1, Number(q.reward || 5)))
    }));

  const saveQuestsToDb = async (list, msg = "মিশন ও টাস্ক আপডেট সেভ হয়েছে!") => {
    const cleaned = sanitizeQuestPayload(list);
    await setDoc(doc(db, "app_config", "public"), { quests: cleaned }, { merge: true });
    showToast(msg, "success");
  };

  container.innerHTML = `
    <div class="card-surface" style="margin-bottom:14px;">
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
        <button type="submit" class="btn btn-emerald">+ নতুন মিশন যোগ ও সেভ করুন</button>
      </form>
    </div>

    <div class="card-surface">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
        <div>
          <h3 class="card-title" style="margin-bottom:2px;">সক্রিয় মিশন ও টাস্ক তালিকা (<span id="admQuestCountBadge">${draftQuests.length}</span>টি)</h3>
          <p class="row-sub">যেকোনো মিশন এডিট করে "সব মিশন সেভ করুন" চাপুন অথবা সাথে সাথে ডিলিট করুন।</p>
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
      qWrap.innerHTML = `<div class="empty-state">কোনো মিশন নেই। উপরের ফর্ম থেকে নতুন মিশন যোগ করুন।</div>`;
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

  document.getElementById("newQType").addEventListener("change", (e) => {
    const lbl = document.getElementById("newQTargetLabel");
    if (lbl) {
      lbl.textContent = e.target.value === "deposit_amount"
        ? "টার্গেট ডিপোজিট পরিমাণ (৳)"
        : "টার্গেট সংখ্যা (ম্যাচ / কিল / রেফার)";
    }
  });

  document.getElementById("admNewQuestForm").addEventListener("submit", async (e) => {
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
      e.target.reset();
      renderQuestDraftRows();
    } catch (err) {
      draftQuests.shift();
      showToast("মিশন যোগ করতে সমস্যা হয়েছে: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  document.getElementById("admQuestRows").addEventListener("input", (e) => {
    const idx = Number(e.target.dataset.qidx);
    if (Number.isNaN(idx) || !draftQuests[idx]) return;
    if (e.target.classList.contains("adm-q-title")) draftQuests[idx].title = e.target.value;
    else if (e.target.classList.contains("adm-q-desc")) draftQuests[idx].desc = e.target.value;
    else if (e.target.classList.contains("adm-q-cycle")) draftQuests[idx].cycle = e.target.value;
    else if (e.target.classList.contains("adm-q-type")) {
      draftQuests[idx].type = e.target.value;
      renderQuestDraftRows();
    }
    else if (e.target.classList.contains("adm-q-target")) draftQuests[idx].target = Number(e.target.value || 1);
    else if (e.target.classList.contains("adm-q-reward")) draftQuests[idx].reward = Number(e.target.value || 5);
  });

  document.getElementById("admQuestRows").addEventListener("click", async (e) => {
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

  document.getElementById("admQuestsForm").addEventListener("submit", async (e) => {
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

function renderAdminFaqs(container) {
  const faqList = Array.isArray(state.appConfig.faqs)
    ? state.appConfig.faqs
    : DEFAULT_APP_CONFIG.faqs;

  const draftFaqs = faqList.map((f, idx) => ({
    id: f.id || `faq_${idx + 1}`,
    question: f.question || "",
    answer: f.answer || ""
  }));

  const sanitizeFaqPayload = (list) =>
    list
      .filter((f) => String(f.question || "").trim() || String(f.answer || "").trim())
      .slice(0, 30)
      .map((f, idx) => ({
        id: String(f.id || `faq_${idx + 1}`).replace(/[^a-zA-Z0-9_\-]/g, "_").slice(0, 50),
        question: String(f.question || "").trim().slice(0, 220) || "প্রশ্ন",
        answer: String(f.answer || "").trim().slice(0, 1200) || ""
      }));

  const saveFaqsToDb = async (list, msg = "প্রশ্ন ও উত্তর সেভ হয়েছে!") => {
    const cleaned = sanitizeFaqPayload(list);
    await setDoc(doc(db, "app_config", "public"), { faqs: cleaned }, { merge: true });
    showToast(msg, "success");
  };

  container.innerHTML = `
    <div class="card-surface" style="margin-bottom:14px;">
      <h3 class="card-title">নতুন প্রশ্ন ও উত্তর যোগ করুন</h3>
      <p class="card-desc">হোম স্ক্রিনের "BooyahDesk সম্পর্কে সাধারণ প্রশ্ন (FAQ)" সেকশনে নতুন প্রশ্ন ও উত্তর যুক্ত করুন।</p>
      <form id="admNewFaqForm" class="stack-form">
        <div class="form-group">
          <label for="admNewFaqQ">প্রশ্ন (Question)</label>
          <input id="admNewFaqQ" type="text" required maxlength="220" placeholder="যেমন: ম্যাচের টাকা কত মিনিটে পাওয়া যায়?" />
        </div>
        <div class="form-group">
          <label for="admNewFaqA">উত্তর (Answer)</label>
          <textarea id="admNewFaqA" required maxlength="1200" placeholder="বিস্তারিত উত্তর এখানে লিখুন..."></textarea>
        </div>
        <button type="submit" class="btn btn-emerald">+ নতুন প্রশ্ন ও উত্তর যোগ করুন</button>
      </form>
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
      wrap.innerHTML = `<div class="empty-state">কোনো প্রশ্ন ও উত্তর নেই। উপরের ফর্ম থেকে নতুন যুক্ত করুন।</div>`;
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
          <input type="text" class="adm-faq-q" data-fidx="${idx}" required maxlength="220" value="${esc(f.question)}" />
        </div>
        <div class="form-group" style="margin-top:8px;">
          <label>উত্তর</label>
          <textarea class="adm-faq-a" data-fidx="${idx}" required maxlength="1200">${esc(f.answer)}</textarea>
        </div>
      </div>`
      )
      .join("");
  };

  renderFaqRows();

  document.getElementById("admNewFaqForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (draftFaqs.length >= 30) return showToast("সর্বোচ্চ ৩০টি প্রশ্ন রাখা যাবে।", "warning");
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
      e.target.reset();
      renderFaqRows();
    } catch (err) {
      draftFaqs.pop();
      showToast("প্রশ্ন যোগ করতে সমস্যা হয়েছে: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  document.getElementById("admFaqRows").addEventListener("input", (e) => {
    const idx = Number(e.target.dataset.fidx);
    if (Number.isNaN(idx) || !draftFaqs[idx]) return;
    if (e.target.classList.contains("adm-faq-q")) draftFaqs[idx].question = e.target.value;
    else if (e.target.classList.contains("adm-faq-a")) draftFaqs[idx].answer = e.target.value;
  });

  document.getElementById("admFaqRows").addEventListener("click", async (e) => {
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

  document.getElementById("admFaqsForm").addEventListener("submit", async (e) => {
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

function renderAdminGuides(container) {
  const guideList = Array.isArray(state.appConfig.fullGuides)
    ? state.appConfig.fullGuides
    : DEFAULT_APP_CONFIG.fullGuides;

  const draftGuides = guideList.map((g, idx) => ({
    id: g.id || `guide_${idx + 1}`,
    title: g.title || "",
    body: g.body || "",
    linkUrl: g.linkUrl || ""
  }));

  const sanitizeGuidePayload = (list) =>
    list
      .filter((g) => String(g.title || "").trim() || String(g.body || "").trim())
      .slice(0, 30)
      .map((g, idx) => ({
        id: String(g.id || `guide_${idx + 1}`).replace(/[^a-zA-Z0-9_\-]/g, "_").slice(0, 50),
        title: String(g.title || "").trim().slice(0, 140) || "গাইড",
        body: String(g.body || "").trim().slice(0, 1800) || "",
        linkUrl: sanitizeSafeUrl(g.linkUrl || "") || ""
      }));

  const saveGuidesToDb = async (list, msg = "FULL GUIDE তালিকা সেভ হয়েছে!") => {
    const cleaned = sanitizeGuidePayload(list);
    await setDoc(doc(db, "app_config", "public"), { fullGuides: cleaned }, { merge: true });
    showToast(msg, "success");
  };

  container.innerHTML = `
    <div class="card-surface" style="margin-bottom:14px;">
      <h3 class="card-title">নতুন গাইড যোগ করুন (FULL GUIDE)</h3>
      <p class="card-desc">হোম স্ক্রিনের "FULL GUIDE" বাটনে ক্লিক করলে ইউজাররা যে গাইড ও টিউটোরিয়াল দেখতে পাবে তা এখান থেকে যোগ বা পরিবর্তন করুন।</p>
      <form id="admNewGuideForm" class="stack-form">
        <div class="form-group">
          <label for="admNewGuideTitle">গাইডের শিরোনাম</label>
          <input id="admNewGuideTitle" type="text" required maxlength="140" placeholder="যেমন: ১. কীভাবে ম্যাচে জয়েন করবেন" />
        </div>
        <div class="form-group">
          <label for="admNewGuideBody">গাইডের বিস্তারিত বিবরণ</label>
          <textarea id="admNewGuideBody" required maxlength="1800" placeholder="ধাপে ধাপে নিয়ম বা নির্দেশনা লিখুন..."></textarea>
        </div>
        <div class="form-group">
          <label for="admNewGuideLink">ভিডিও / টিউটোরিয়াল লিংক (ঐচ্ছিক)</label>
          <input id="admNewGuideLink" type="url" maxlength="400" placeholder="https://youtube.com/..." />
        </div>
        <button type="submit" class="btn btn-emerald">+ নতুন গাইড যোগ ও সেভ করুন</button>
      </form>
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
      wrap.innerHTML = `<div class="empty-state">কোনো গাইড যুক্ত নেই। উপরের ফর্ম থেকে নতুন গাইড যোগ করুন।</div>`;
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
          <input type="text" class="adm-guide-title" data-gidx="${idx}" required maxlength="140" value="${esc(g.title)}" />
        </div>
        <div class="form-group" style="margin-top:8px;">
          <label>বিস্তারিত গাইড</label>
          <textarea class="adm-guide-body" data-gidx="${idx}" required maxlength="1800">${esc(g.body)}</textarea>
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

  document.getElementById("admNewGuideForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (draftGuides.length >= 30) return showToast("সর্বোচ্চ ৩০টি গাইড রাখা যাবে।", "warning");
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
      e.target.reset();
      renderGuideRows();
    } catch (err) {
      draftGuides.pop();
      showToast("গাইড যোগ করতে সমস্যা হয়েছে: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  document.getElementById("admGuideRows").addEventListener("input", (e) => {
    const idx = Number(e.target.dataset.gidx);
    if (Number.isNaN(idx) || !draftGuides[idx]) return;
    if (e.target.classList.contains("adm-guide-title")) draftGuides[idx].title = e.target.value;
    else if (e.target.classList.contains("adm-guide-body")) draftGuides[idx].body = e.target.value;
    else if (e.target.classList.contains("adm-guide-link")) draftGuides[idx].linkUrl = e.target.value;
  });

  document.getElementById("admGuideRows").addEventListener("click", async (e) => {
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

  document.getElementById("admGuidesForm").addEventListener("submit", async (e) => {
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

function renderAdminRules(container) {
  const sourceRules = Array.isArray(state.appConfig?.gameRules) && state.appConfig.gameRules.length
    ? state.appConfig.gameRules
    : DEFAULT_APP_CONFIG.gameRules;

  const draftRules = sourceRules.map((r, idx) => ({
    id: r.id || `rule_${idx + 1}`,
    name: r.name || "",
    subtitle: r.subtitle || "Game rules and regulations",
    imageUrl: r.imageUrl || "./cat-br.jpg",
    rules: r.rules || ""
  }));

  const sanitizeRulesPayload = (list) =>
    list
      .filter((r) => String(r.name || "").trim() || String(r.rules || "").trim())
      .slice(0, 25)
      .map((r, idx) => ({
        id: String(r.id || `rule_${idx + 1}`).replace(/[^a-zA-Z0-9_\-]/g, "_").slice(0, 50),
        name: String(r.name || "").trim().slice(0, 60) || "GAME RULES",
        subtitle: String(r.subtitle || "").trim().slice(0, 100) || "Game rules and regulations",
        imageUrl: sanitizeSafeUrl(r.imageUrl || "", true) || "./cat-br.jpg",
        rules: String(r.rules || "").trim().slice(0, 3000) || "সততার সাথে খেলুন।"
      }));

  const saveRulesToDb = async (list, msg = "গেম রুলস সেভ হয়েছে!") => {
    const cleaned = sanitizeRulesPayload(list);
    await setDoc(doc(db, "app_config", "public"), { gameRules: cleaned }, { merge: true });
    showToast(msg, "success");
  };

  container.innerHTML = `
    <div class="card-surface" style="margin-bottom:14px;">
      <h3 class="card-title">গেম Rules যোগ ও এডিট করুন</h3>
      <p class="card-desc">ইউজার প্রোফাইলের <strong>Rules</strong> পেজে যে গেম লিস্ট কার্ড ও বিস্তারিত নিয়মাবলী দেখাবে, এখান থেকে সেগুলো কন্ট্রোল করুন।</p>
      <form id="admRuleForm" class="stack-form">
        <input type="hidden" id="admRuleEditIdx" value="" />
        <div class="form-grid-2">
          <div class="form-group">
            <label for="admRuleName">গেমের নাম (যেমন: BR MATCH)</label>
            <input id="admRuleName" type="text" required maxlength="60" placeholder="BR MATCH / CLASH SQUAD" />
          </div>
          <div class="form-group">
            <label for="admRuleSub">সাবটাইটেল</label>
            <input id="admRuleSub" type="text" maxlength="100" value="Game rules and regulations" placeholder="Game rules and regulations" />
          </div>
        </div>
        <div class="form-group">
          <label>গেমের ছবি (URL বা গ্যালারি থেকে ফাইল)</label>
          <input id="admRuleImg" value="./cat-br.jpg" placeholder="https://... বা ./cat-br.jpg" />
          <input type="hidden" id="admRuleImgData" value="" />
          <div class="adm-img-upload-row">
            <img id="admRuleImgPreview" class="adm-img-preview-thumb" src="./cat-br.jpg" alt="Rule Game Preview" referrerpolicy="no-referrer" />
            <label class="btn btn-sky btn-xs" for="admRuleImgFile" style="cursor:pointer;">ফাইল থেকে ছবি</label>
            <input id="admRuleImgFile" type="file" accept="image/*" class="hidden" />
            <button type="button" id="admRuleImgClear" class="btn btn-outline btn-xs hidden">রিসেট</button>
          </div>
          <span class="adm-img-size-hint">রেকমেন্ডেড সাইজ: 360×360 px (বর্গাকার 1:1)</span>
        </div>
        <div class="form-group">
          <label for="admRuleBody">বিস্তারিত নিয়মাবলী (Expandable Details)</label>
          <textarea id="admRuleBody" required maxlength="3000" rows="5" placeholder="১. নিয়ম এক...&#10;২. নিয়ম দুই..."></textarea>
        </div>
        <div class="admin-btn-row">
          <button type="submit" id="admRuleSubmitBtn" class="btn btn-emerald">+ নতুন গেম Rules যোগ করুন</button>
          <button type="button" id="admRuleCancelEdit" class="btn btn-outline hidden">রিসেট</button>
        </div>
      </form>
    </div>

    <div class="card-surface">
      <h3 class="card-title">বর্তমান গেম Rules তালিকা (<span id="admRuleCountBadge">${draftRules.length}</span>টি)</h3>
      <p class="row-sub" style="margin-bottom:10px;">যেকোনো কার্ডের "এডিট" চাপুন, উপরে-নিচে সাজান অথবা ডিলিট করুন।</p>
      <div id="admRulesListWrap"></div>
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

  const resetRuleForm = () => {
    const editIdxEl = document.getElementById("admRuleEditIdx");
    if (editIdxEl) editIdxEl.value = "";
    const nameEl = document.getElementById("admRuleName");
    if (nameEl) nameEl.value = "";
    const subEl = document.getElementById("admRuleSub");
    if (subEl) subEl.value = "Game rules and regulations";
    const bodyEl = document.getElementById("admRuleBody");
    if (bodyEl) bodyEl.value = "";
    populateAdminMediaField("admRuleImg", "admRuleImgData", "admRuleImgPreview", "admRuleImgClear", "./cat-br.jpg", "./cat-br.jpg");
    const subBtn = document.getElementById("admRuleSubmitBtn");
    if (subBtn) subBtn.textContent = "+ নতুন গেম Rules যোগ করুন";
    document.getElementById("admRuleCancelEdit")?.classList.add("hidden");
  };

  const renderRuleRows = () => {
    const wrap = document.getElementById("admRulesListWrap");
    const countEl = document.getElementById("admRuleCountBadge");
    if (countEl) countEl.textContent = String(draftRules.length);
    if (!wrap) return;
    if (!draftRules.length) {
      wrap.innerHTML = `<div class="empty-state">কোনো গেম রুলস নেই। উপরের ফর্ম থেকে নতুন যোগ করুন।</div>`;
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
            <button type="button" class="btn btn-sky btn-xs adm-rule-edit" data-ridx="${idx}">এডিট</button>
            <button type="button" class="btn btn-danger btn-xs adm-rule-del" data-ridx="${idx}">বাদ দিন</button>
          </div>
        </div>`;
      })
      .join("");
  };

  renderRuleRows();

  document.getElementById("admRuleCancelEdit")?.addEventListener("click", () => {
    resetRuleForm();
  });

  document.getElementById("admRuleForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const editIdxStr = document.getElementById("admRuleEditIdx").value;
    const isEditing = editIdxStr !== "" && Number(editIdxStr) >= 0 && Number(editIdxStr) < draftRules.length;
    if (!isEditing && draftRules.length >= 25) {
      return showToast("সর্বোচ্চ ২৫টি গেম রুলস কার্ড যোগ করা যাবে।", "warning");
    }
    const submitBtn = document.getElementById("admRuleSubmitBtn");
    const prev = isEditing ? draftRules[Number(editIdxStr)] : null;
    const item = {
      id: prev?.id || `rule_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name: document.getElementById("admRuleName").value.trim(),
      subtitle: document.getElementById("admRuleSub").value.trim() || "Game rules and regulations",
      imageUrl: resolveAdminMediaValue("admRuleImg", "admRuleImgData", "./cat-br.jpg"),
      rules: document.getElementById("admRuleBody").value.trim()
    };

    const nextList = [...draftRules];
    if (isEditing) nextList[Number(editIdxStr)] = item;
    else nextList.push(item);

    if (submitBtn) submitBtn.disabled = true;
    try {
      await saveRulesToDb(nextList, isEditing ? "গেম Rules আপডেট হয়েছে!" : "নতুন গেম Rules যোগ হয়েছে!");
      draftRules.splice(0, draftRules.length, ...nextList);
      resetRuleForm();
      renderRuleRows();
    } catch (err) {
      showToast("Rules সেভ করতে সমস্যা হয়েছে: " + (err.message || ""), "error");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  document.getElementById("admRulesListWrap")?.addEventListener("click", async (e) => {
    const editBtn = e.target.closest(".adm-rule-edit");
    if (editBtn) {
      const idx = Number(editBtn.dataset.ridx);
      const r = draftRules[idx];
      if (!r) return;
      document.getElementById("admRuleEditIdx").value = String(idx);
      document.getElementById("admRuleName").value = r.name || "";
      document.getElementById("admRuleSub").value = r.subtitle || "Game rules and regulations";
      document.getElementById("admRuleBody").value = r.rules || "";
      populateAdminMediaField("admRuleImg", "admRuleImgData", "admRuleImgPreview", "admRuleImgClear", r.imageUrl || "./cat-br.jpg", "./cat-br.jpg");
      document.getElementById("admRuleSubmitBtn").textContent = "Rules আপডেট করুন";
      document.getElementById("admRuleCancelEdit")?.classList.remove("hidden");
      document.getElementById("admRuleForm")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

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
        if (document.getElementById("admRuleEditIdx")?.value === String(idx)) resetRuleForm();
        renderRuleRows();
      } catch (err) {
        delBtn.disabled = false;
        showToast("ডিলিট ব্যর্থ হয়েছে: " + (err.message || ""), "error");
      }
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
  const pp = state.appConfig?.privacyPolicy || {};
  const curTitle = pp.title || "Privacy Policy & Fair Play Rules";
  const curText =
    pp.text ??
    state.appConfig?.socialLinks?.privacyPolicyText ??
    DEFAULT_APP_CONFIG.socialLinks.privacyPolicyText;

  container.innerHTML = `
    <div class="card-surface">
      <h3 class="card-title">Privacy Policy কাস্টমাইজেশন</h3>
      <p class="card-desc">প্রোফাইলের <strong>Privacy Policy</strong> ও হোম ফুটারে থাকা <strong>Privacy Policy & Rules</strong>-এর শিরোনাম এবং সম্পূর্ণ লেখা এখান থেকে পরিবর্তন করুন।</p>
      <form id="admPrivacyPolicyForm" class="stack-form">
        <div class="form-group">
          <label for="admPpTitle">পপআপ শিরোনাম (Title)</label>
          <input id="admPpTitle" type="text" required maxlength="120" value="${esc(curTitle)}" placeholder="Privacy Policy & Fair Play Rules" />
        </div>
        <div class="form-group">
          <label for="admPpText">Privacy Policy বিস্তারিত লেখা</label>
          <textarea id="admPpText" required maxlength="6000" rows="9" placeholder="আপনার অ্যাপের প্রাইভেসি ও ফেয়ার-প্লে নীতিমালা লিখুন...">${esc(curText)}</textarea>
        </div>
        <div class="admin-btn-row">
          <button type="submit" class="btn btn-primary">Privacy Policy সেভ করুন</button>
          <button type="button" id="admPpPreviewBtn" class="btn btn-sky">প্রিভিউ দেখুন</button>
        </div>
      </form>
    </div>
  `;

  document.getElementById("admPpPreviewBtn")?.addEventListener("click", () => {
    const t = document.getElementById("admPpTitle").value.trim() || "Privacy Policy & Fair Play Rules";
    const body = document.getElementById("admPpText").value.trim();
    document.getElementById("infoModalTitle").textContent = t;
    document.getElementById("infoModalBody").innerHTML = `<p style="white-space:pre-line;line-height:1.65;">${esc(body)}</p>`;
    openModal("infoModal");
  });

  document.getElementById("admPrivacyPolicyForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;
    try {
      const title = document.getElementById("admPpTitle").value.trim() || "Privacy Policy & Fair Play Rules";
      const text = document.getElementById("admPpText").value.trim();
      const prevSl = state.appConfig?.socialLinks || {};
      await setDoc(
        doc(db, "app_config", "public"),
        {
          privacyPolicy: { title, text },
          socialLinks: { ...prevSl, privacyPolicyText: text }
        },
        { merge: true }
      );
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
            <input id="admDevTitle" type="text" required maxlength="80" value="${esc(dev.title)}" />
          </div>
          <div class="form-group">
            <label for="admDevBrand">ব্র্যান্ড / অ্যাপ নাম</label>
            <input id="admDevBrand" type="text" required maxlength="80" value="${esc(dev.brandTitle)}" />
          </div>
        </div>
        <div class="form-group">
          <label for="admDevSub">পরিচিতি / সাবটাইটেল</label>
          <textarea id="admDevSub" maxlength="600" rows="2">${esc(dev.subtitle)}</textarea>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label for="admDevName">Developer নাম / টিম</label>
            <input id="admDevName" type="text" maxlength="100" value="${esc(dev.developerName)}" />
          </div>
          <div class="form-group">
            <label for="admDevPlatform">Platform</label>
            <input id="admDevPlatform" type="text" maxlength="120" value="${esc(dev.platform)}" />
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
            <input id="admDevEngine" type="text" maxlength="200" value="${esc(dev.coreEngine)}" />
          </div>
          <div class="form-group">
            <label for="admDevEmail">Contact / ইমেইল (ঐচ্ছিক)</label>
            <input id="admDevEmail" type="text" maxlength="140" value="${esc(dev.contactEmail)}" placeholder="support@..." />
          </div>
        </div>
        <div class="form-group">
          <label for="admDevExtraHead">নিচের কার্ডের শিরোনাম</label>
          <input id="admDevExtraHead" type="text" maxlength="100" value="${esc(dev.extraHeading)}" />
        </div>
        <div class="form-group">
          <label for="admDevExtraText">নিচের কার্ডের বিস্তারিত লেখা</label>
          <textarea id="admDevExtraText" maxlength="1200" rows="3">${esc(dev.extraText)}</textarea>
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
    const prev = collectDevPayload();
    const prevAppConfigDev = state.appConfig.developerInfo;
    state.appConfig.developerInfo = prev;
    openDeveloperInfoModal();
    state.appConfig.developerInfo = prevAppConfigDev;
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

// Admin click delegates (Deposit, Withdraw, Matches Room/Result/Roster, Categories, Popups/Banners, Users)
function setupAdminDelegation() {
  // Delegated click animation on action buttons & pill accordions inside Admin Panel
  document.getElementById("view-admin")?.addEventListener("click", (e) => {
    const targetBtn = e.target.closest(".btn, .adm-accordion-btn");
    if (!targetBtn) return;
    targetBtn.classList.remove("is-adm-clicked");
    void targetBtn.offsetWidth;
    targetBtn.classList.add("is-adm-clicked");
    setTimeout(() => targetBtn.classList.remove("is-adm-clicked"), 420);
  });

  document.getElementById("adminPasscodeForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const entered = document.getElementById("adminPasscodeInput").value.trim();
    if (entered === state.adminPasscode) {
      state.adminUnlocked = true;
      document.getElementById("adminPasscodeInput").value = "";
      renderAdminView(true);
      showToast("অ্যাডমিন প্যানেল আনলক হয়েছে!", "success");
      requestNotificationPermissionPrompt(false);
    } else {
      showToast("ভুল পাসকোড!", "error");
    }
  });

  document.getElementById("lockAdminBtn").addEventListener("click", () => {
    state.adminUnlocked = false;
    renderAdminView(true);
  });

  const openAdminQuickMenu = () => {
    const cfg = state.appConfig || DEFAULT_APP_CONFIG;
    const isMaint = Boolean(cfg.maintenanceMode);
    const isDailyOn = cfg.limits?.dailyBonusEnabled !== false;
    const dailyAmt = Number(cfg.limits?.dailyBonusAmount ?? 5);

    const openDisputeCount = (state.adminDisputes || []).filter((d) => d.status === "open").length;
    const curTab = state.adminTab;

    document.getElementById("infoModalTitle").textContent = "অ্যাডমিন ৩-লাইন মেনু";
    document.getElementById("infoModalBody").innerHTML = `
      <div class="adm-quick-menu-wrap">
        <div class="adm-quick-menu-section">
          <h4>দ্রুত কন্ট্রোল ও সুইচ</h4>
          <div class="adm-quick-toggle-list">
            <div class="adm-quick-toggle-row">
              <div class="adm-quick-toggle-info">
                <strong>মেইনটেন্যান্স মোড</strong>
                <span>${isMaint ? "অ্যাপ বর্তমানে মেইনটেন্যান্সে আছে" : "অ্যাপ স্বাভাবিকভাবে চালু আছে"}</span>
              </div>
              <button type="button" id="qmToggleMaintBtn" class="btn ${isMaint ? "btn-danger" : "btn-emerald"} btn-xs">${isMaint ? "চালু (বন্ধ করুন)" : "বন্ধ (চালু করুন)"}</button>
            </div>
            <div class="adm-quick-toggle-row">
              <div class="adm-quick-toggle-info">
                <strong>ডেইলি বোনাস (৳${dailyAmt})</strong>
                <span>${isDailyOn ? "ইউজাররা প্রতিদিন বোনাস ক্লেইম করতে পারবে" : "ডেইলি বোনাস সাময়িক বন্ধ"}</span>
              </div>
              <button type="button" id="qmToggleDailyBtn" class="btn ${isDailyOn ? "btn-emerald" : "btn-secondary"} btn-xs">${isDailyOn ? "চালু" : "বন্ধ"}</button>
            </div>
            <div class="adm-quick-toggle-row">
              <div class="adm-quick-toggle-info">
                <strong>ডিপোজিট ও অ্যালার্ট সাউন্ড</strong>
                <span>টাকা অ্যাড হলে অটোমেটিক সাউন্ড বাজবে</span>
              </div>
              <button type="button" id="qmTestSoundBtn" class="btn btn-sky btn-xs">সাউন্ড টেস্ট</button>
            </div>
          </div>
        </div>

        <div class="adm-quick-menu-section">
          <h4>সেকশন২</h4>
          <div class="adm-quick-nav-grid">
            <button type="button" class="adm-quick-nav-btn ${curTab === "overview" ? "is-active" : ""}" data-qm-tab="overview"><span>ড্যাশবোর্ড</span><span>&#8250;</span></button>
            <button type="button" class="adm-quick-nav-btn ${curTab === "disputes" ? "is-active" : ""}" data-qm-tab="disputes"><span>ডিসপিউট ${openDisputeCount > 0 ? `<span class="mini-count">${openDisputeCount}</span>` : ""}</span><span>&#8250;</span></button>
            <button type="button" class="adm-quick-nav-btn ${curTab === "topup_settings" ? "is-active" : ""}" data-qm-tab="topup_settings"><span>টপ আপ সেটিং</span><span>&#8250;</span></button>
            <button type="button" class="adm-quick-nav-btn ${curTab === "create_settings" ? "is-active" : ""}" data-qm-tab="create_settings"><span>Create / তৈরী সেটিং</span><span>&#8250;</span></button>
            <button type="button" class="adm-quick-nav-btn ${curTab === "community_chat" ? "is-active" : ""}" data-qm-tab="community_chat"><span>কমিউনিটি চ্যাট</span><span>&#8250;</span></button>
            <button type="button" class="adm-quick-nav-btn ${curTab === "content" ? "is-active" : ""}" data-qm-tab="content"><span>স্লাইডার ও নোটিশ</span><span>&#8250;</span></button>
            <button type="button" class="adm-quick-nav-btn ${curTab === "settings" ? "is-active" : ""}" data-qm-tab="settings"><span>সেটিংস ও প্রোমো</span><span>&#8250;</span></button>
            <button type="button" class="adm-quick-nav-btn ${curTab === "quests" ? "is-active" : ""}" data-qm-tab="quests"><span>মিশন ও টাস্ক</span><span>&#8250;</span></button>
            <button type="button" class="adm-quick-nav-btn ${curTab === "faqs" ? "is-active" : ""}" data-qm-tab="faqs"><span>প্রশ্ন ও উত্তর</span><span>&#8250;</span></button>
            <button type="button" class="adm-quick-nav-btn ${curTab === "guides" ? "is-active" : ""}" data-qm-tab="guides"><span>FULL GUIDE</span><span>&#8250;</span></button>
            <button type="button" class="adm-quick-nav-btn ${curTab === "rules" ? "is-active" : ""}" data-qm-tab="rules"><span>rules</span><span>&#8250;</span></button>
            <button type="button" class="adm-quick-nav-btn ${curTab === "support" ? "is-active" : ""}" data-qm-tab="support"><span>support</span><span>&#8250;</span></button>
            <button type="button" class="adm-quick-nav-btn ${curTab === "privacy_policy" ? "is-active" : ""}" data-qm-tab="privacy_policy"><span>Privacy policy</span><span>&#8250;</span></button>
            <button type="button" class="adm-quick-nav-btn ${curTab === "developer_info" ? "is-active" : ""}" data-qm-tab="developer_info"><span>developer info</span><span>&#8250;</span></button>
            <button type="button" class="adm-quick-nav-btn ${curTab === "payment" ? "is-active" : ""}" data-qm-tab="payment"><span>payment</span><span>&#8250;</span></button>
          </div>
        </div>
      </div>
    `;
    openModal("infoModal");

    document.getElementById("qmToggleMaintBtn")?.addEventListener("click", async (ev) => {
      const b = ev.currentTarget;
      b.disabled = true;
      try {
        const nextVal = !Boolean(state.appConfig?.maintenanceMode);
        await setDoc(doc(db, "app_config", "public"), { maintenanceMode: nextVal }, { merge: true });
        showToast(nextVal ? "মেইনটেন্যান্স মোড চালু হয়েছে।" : "মেইনটেন্যান্স মোড বন্ধ হয়েছে।", "success");
        openAdminQuickMenu();
      } catch (err) {
        b.disabled = false;
        showToast("আপডেট ব্যর্থ: " + (err.message || ""), "error");
      }
    });

    document.getElementById("qmToggleDailyBtn")?.addEventListener("click", async (ev) => {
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
        openAdminQuickMenu();
      } catch (err) {
        b.disabled = false;
        showToast("আপডেট ব্যর্থ: " + (err.message || ""), "error");
      }
    });

    document.getElementById("qmTestSoundBtn")?.addEventListener("click", () => {
      playUiSound("deposit");
      showToast("ডিপোজিট ক্রেডিট সাউন্ড বাজানো হয়েছে!", "success");
    });

    document.querySelectorAll("[data-qm-tab]").forEach((navBtn) => {
      navBtn.addEventListener("click", () => {
        const targetTab = navBtn.dataset.qmTab;
        const targetAcc = navBtn.dataset.qmAcc || null;
        if (targetTab === "settings" && targetAcc) {
          state.adminSettingsAccordion = targetAcc;
        }
        state.adminMatchFormOpen = false;
        state.adminTab = targetTab;
        document.querySelectorAll("[data-admin-tab]").forEach((b) => b.classList.toggle("active", b.dataset.adminTab === targetTab));
        closeModal("infoModal");
        renderAdminView(true);
      });
    });
  };

  document.getElementById("adminMenuBtn")?.addEventListener("click", () => {
    openAdminQuickMenu();
  });

  document.querySelectorAll("[data-admin-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextTab = btn.dataset.adminTab;
      if (nextTab === "matches" && state.adminTab === "matches") {
        state.adminMatchCategory = null;
      }
      state.adminMatchFormOpen = false;
      state.adminTab = nextTab;
      document.querySelectorAll("[data-admin-tab]").forEach((b) => b.classList.toggle("active", b === btn));
      renderAdminView(true);
    });
  });

  document.getElementById("adminTabContent").addEventListener("click", async (e) => {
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

    // Admin Matches -> Category Grid click
    const matchCatBtn = e.target.closest("[data-adm-match-cat]");
    if (matchCatBtn) {
      state.adminMatchCategory = matchCatBtn.dataset.admMatchCat;
      state.adminMatchFormOpen = false;
      renderAdminView(true);
      return;
    }
    // Collapsible long pill accordion toggle
    const accBtn = e.target.closest("[data-adm-accordion]");
    if (accBtn) {
      const [scope, key] = String(accBtn.dataset.admAccordion || "").split(":");
      const currentItem = accBtn.closest(".adm-accordion-item");
      const willOpen = !currentItem?.classList.contains("is-open");
      if (scope === "content") {
        state.adminContentAccordion = willOpen ? key : null;
      } else if (scope === "settings") {
        state.adminSettingsAccordion = willOpen ? key : null;
      }
      const listWrap = accBtn.closest(".adm-accordion-list");
      listWrap?.querySelectorAll(".adm-accordion-item").forEach((item) => {
        item.classList.toggle("is-open", willOpen && item === currentItem);
      });
      return;
    }
    // View full-size proof screenshot safely in modal
    const proofImg = e.target.closest("[data-view-proof-img]");
    if (proofImg) {
      const safeSrc = sanitizeSafeUrl(proofImg.dataset.viewProofImg, true);
      if (safeSrc) {
        document.getElementById("infoModalTitle").textContent = "চ্যালেঞ্জ জয়ের স্ক্রিনশট";
        document.getElementById("infoModalBody").innerHTML = `<img src="${esc(safeSrc)}" alt="Full proof" style="width:100%;max-height:70vh;object-fit:contain;border-radius:10px;" />`;
        openModal("infoModal");
      }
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
    }

    // Deposit Reject
    const depReject = e.target.closest("[data-adm-dep-reject]");
    if (depReject) {
      const d = state.adminDeposits.find((x) => x.id === depReject.dataset.admDepReject);
      if (!d) return;
      document.getElementById("infoModalTitle").textContent = "ডিপোজিট রিজেক্ট কারণ";
      document.getElementById("infoModalBody").innerHTML = `
        <form id="rejectDepForm" class="stack-form">
          <div class="form-group"><label>কারণ লিখুন</label><input id="rejDepReason" required value="TrxID বা পরিমাণ সঠিক নয়" /></div>
          <button type="submit" class="btn btn-danger btn-full">রিজেক্ট কনফার্ম করুন</button>
        </form>`;
      openModal("infoModal");
      document.getElementById("rejectDepForm").addEventListener("submit", async (ev) => {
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
              id: nid, uid: d.uid, title: "ডিপোজিট বাতিল হয়েছে", message: `৳${d.amount} ডিপোজিট বাতিল হয়েছে। কারণ: ${reason}`,
              type: "warning", read: false, createdAtMs: Date.now(), createdAt: serverTimestamp()
            });
          });
          closeModal("infoModal");
          showToast("ডিপোজিট রিজেক্ট করা হয়েছে।", "info");
        } catch (err) {
          showToast(err.message || "ডিপোজিট রিজেক্ট ব্যর্থ হয়েছে।", "error");
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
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
    }

    // Disputes Resolve / Dismiss
    const dispResolve = e.target.closest("[data-adm-disp-resolve]");
    if (dispResolve) {
      const d = state.adminDisputes.find((x) => x.id === dispResolve.dataset.admDispResolve);
      if (!d) return;
      dispResolve.disabled = true;
      try {
        await updateDoc(doc(db, "disputes", d.id), { status: "resolved", processedAt: serverTimestamp() });
        const nid = `notif_disp_${Date.now()}`;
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
    }

    const dispDismiss = e.target.closest("[data-adm-disp-dismiss]");
    if (dispDismiss) {
      const d = state.adminDisputes.find((x) => x.id === dispDismiss.dataset.admDispDismiss);
      if (!d) return;
      dispDismiss.disabled = true;
      try {
        await updateDoc(doc(db, "disputes", d.id), { status: "dismissed", processedAt: serverTimestamp() });
        const nid = `notif_disp_${Date.now()}`;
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
    }

    // Room ID & Password Modal + Notify Joined Players
    const admRoom = e.target.closest("[data-adm-room]");
    if (admRoom) {
      const mid = admRoom.dataset.admRoom;
      const roomSnap = await getDoc(doc(db, "matches", mid, "private", "room"));
      const cur = roomSnap.exists() ? roomSnap.data() : { roomId: "", roomPassword: "" };
      document.getElementById("infoModalTitle").textContent = "Room ID ও Password আপডেট";
      document.getElementById("infoModalBody").innerHTML = `
        <form id="admRoomForm" class="stack-form">
          <div class="form-group"><label>Room ID</label><input id="admRoomIdIn" required value="${esc(cur.roomId || "")}" /></div>
          <div class="form-group"><label>Room Password</label><input id="admRoomPassIn" required value="${esc(cur.roomPassword || "")}" /></div>
          <button type="submit" class="btn btn-primary btn-full">সেভ করুন ও প্লেয়ারদের নোটিফাই করুন</button>
        </form>`;
      openModal("infoModal");
      document.getElementById("admRoomForm").addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const submitBtn = ev.target.querySelector('button[type="submit"]');
        const roomId = document.getElementById("admRoomIdIn").value.trim();
        const roomPassword = document.getElementById("admRoomPassIn").value.trim();
        if (submitBtn) submitBtn.disabled = true;
        try {
          await setDoc(doc(db, "matches", mid, "private", "room"), { roomId, roomPassword, updatedAt: serverTimestamp() });
          const regs = await getDocs(query(collection(db, "registrations"), where("matchId", "==", mid)));
          const joinedRegs = regs.docs.filter((r) => r.data().status === "joined");
          const mObj = state.matches.find((x) => x.id === mid);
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
          closeModal("infoModal");
          showToast("Room ID/Pass আপডেট ও প্লেয়ারদের নোটিফাই করা হয়েছে!", "success");
        } catch (err) {
          showToast("Room ID আপডেট করতে সমস্যা: " + (err.message || ""), "error");
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }

    // Match Result & Auto Prize Distributor
    const admRes = e.target.closest("[data-adm-result]");
    if (admRes) {
      const mid = admRes.dataset.admResult;
      const mObj = state.matches.find((x) => x.id === mid);
      const regsSnap = await getDocs(query(collection(db, "registrations"), where("matchId", "==", mid)));
      const regs = regsSnap.docs
        .map((d) => d.data())
        .filter((r) => r.status === "joined")
        .sort((a, b) => Number(a.slotNumber || 0) - Number(b.slotNumber || 0));

      document.getElementById("infoModalTitle").textContent = `রেজাল্ট ও প্রাইজ: ${mObj?.title || ""}`;
      document.querySelector("#infoModal .modal-card")?.classList.add("modal-lg");
      if (!regs.length) {
        document.getElementById("infoModalBody").innerHTML = `<p>এই ম্যাচে কোনো জয়েন করা প্লেয়ার নেই।</p>`;
        openModal("infoModal");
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

      document.getElementById("infoModalBody").innerHTML = `
        <p class="card-desc">প্রতি স্লটের Kill, Rank ও Total Prize (প্রতি কিল ৳${mObj?.perKill || 0}) লিখে পাবলিশ করুন:</p>
        <form id="admDistResultForm" class="stack-form">
          <div class="adm-res-list">${rowsHtml}</div>
          <button type="submit" class="btn btn-emerald btn-full">রেজাল্ট পাবলিশ ও Winning Balance-এ পাঠান</button>
        </form>`;
      openModal("infoModal");

      document.getElementById("admDistResultForm").addEventListener("submit", async (ev) => {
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
          await updateDoc(doc(db, "matches", mid), { status: "completed", results: mergedResults, updatedAt: serverTimestamp() });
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
          closeModal("infoModal");
          showToast("রেজাল্ট ও প্রাইজ সফলভাবে বণ্টন করা হয়েছে!", "success");
        } catch (err) {
          showToast("রেজাল্ট পাবলিশ করতে সমস্যা: " + (err.message || ""), "error");
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }

    // Match Slot Preview Modal (Who joined which slot)
    const admPreview = e.target.closest("[data-adm-preview-match]");
    if (admPreview) {
      const mid = admPreview.dataset.admPreviewMatch;
      const mObj = state.matches.find((x) => x.id === mid);
      if (!mObj) return;
      document.getElementById("infoModalTitle").textContent = `স্লট প্রিভিউ: ${mObj.title}`;
      document.querySelector("#infoModal .modal-card")?.classList.add("modal-lg");
      const infoBody = document.getElementById("infoModalBody");
      infoBody.innerHTML = `<p class="row-sub">স্লট তথ্য লোড হচ্ছে...</p>`;
      openModal("infoModal");

      let joinedRegs = [];
      try {
        const regsSnap = await getDocs(query(collection(db, "registrations"), where("matchId", "==", mid)));
        joinedRegs = regsSnap.docs.map((d) => d.data()).filter((r) => r.status === "joined");
      } catch {}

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

      infoBody.innerHTML = `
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
        <div class="md-teams-grid" id="admPreviewSlotsGrid">${slotItems.map((s) => s.html).join("")}</div>
      `;

      infoBody.onclick = (ev) => {
        const filterBtn = ev.target.closest("[data-adm-prev-filter]");
        if (!filterBtn) return;
        const mode = filterBtn.dataset.admPrevFilter;
        infoBody.querySelectorAll("[data-adm-prev-filter]").forEach((b) => {
          const isAct = b === filterBtn;
          b.classList.toggle("btn-primary", isAct);
          b.classList.toggle("btn-secondary", !isAct);
          b.classList.toggle("active", isAct);
        });
        infoBody.querySelectorAll("[data-adm-slot-state]").forEach((card) => {
          const st = card.dataset.admSlotState;
          const show = mode === "all" || mode === st;
          card.classList.toggle("hidden", !show);
        });
      };
      return;
    }

    // Match Roster / Refund 1 or Cancel All
    const admRoster = e.target.closest("[data-adm-roster]");
    if (admRoster) {
      const mid = admRoster.dataset.admRoster;
      const mObj = state.matches.find((x) => x.id === mid);
      const regsSnap = await getDocs(query(collection(db, "registrations"), where("matchId", "==", mid)));
      const regs = regsSnap.docs.map((d) => d.data()).filter((r) => r.status === "joined");
      const infoBody = document.getElementById("infoModalBody");
      document.getElementById("infoModalTitle").textContent = `প্লেয়ার তালিকা: ${mObj?.title || ""}`;
      infoBody.innerHTML = `
        ${regs.length ? `<button type="button" class="btn btn-danger btn-full" id="cancelAllMatchBtn" style="margin-bottom:12px;">পুরো ম্যাচ ক্যানসেল ও সবাইকে রিফান্ড</button>` : `<p>কোনো জয়েন করা প্লেয়ার নেই।</p>`}
        ${regs
          .map(
            (r) => `
          <div class="history-row" style="margin-bottom:8px;">
            <div><strong>স্লট #${r.slotNumber} · ${esc(r.teamName)}</strong><p class="row-sub">ID #${r.userNumericId} · ৳${r.entryFeePaid}</p></div>
            <button type="button" class="btn btn-danger btn-xs" data-refund-one="${esc(r.id)}">রিফান্ড</button>
          </div>`
          )
          .join("")}
      `;
      openModal("infoModal");

      const refundSingle = async (reg) => {
        await runTransaction(db, async (tx) => {
          const uRef = doc(db, "users", reg.uid);
          const regRef = doc(db, "registrations", reg.id);
          const mRef = doc(db, "matches", mid);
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

      infoBody.onclick = async (ev) => {
        const one = ev.target.closest("[data-refund-one]");
        if (one && !one.disabled) {
          const targetReg = regs.find((r) => r.id === one.dataset.refundOne);
          if (targetReg) {
            one.disabled = true;
            try {
              await refundSingle(targetReg);
              closeModal("infoModal");
              showToast("প্লেয়ারকে রিফান্ড ও স্লট খালি করা হয়েছে!", "success");
            } catch (err) {
              one.disabled = false;
              showToast("রিফান্ড করতে সমস্যা: " + (err.message || ""), "error");
            }
          }
        }
        if (ev.target.id === "cancelAllMatchBtn" && !ev.target.disabled) {
          ev.target.disabled = true;
          try {
            for (const r of regs) await refundSingle(r);
            await updateDoc(doc(db, "matches", mid), {
              status: "cancelled",
              filledSlots: 0,
              takenSlots: [],
              slotTeams: {},
              slotProfiles: {},
              updatedAt: serverTimestamp()
            });
            closeModal("infoModal");
            showToast("ম্যাচ ক্যানসেল ও সবাইকে রিফান্ড সম্পন্ন হয়েছে!", "success");
          } catch (err) {
            ev.target.disabled = false;
            showToast("ম্যাচ ক্যানসেল করতে সমস্যা: " + (err.message || ""), "error");
          }
        }
      };
    }

    // Edit / Clone / Delete Match
    const editM = e.target.closest("[data-adm-edit-match]");
    if (editM) {
      const m = state.matches.find((x) => x.id === editM.dataset.admEditMatch);
      if (m) {
        state.adminMatchFormOpen = true;
        const formWrap = document.getElementById("admMatchFormWrap");
        if (formWrap) formWrap.classList.remove("hidden");
        document.getElementById("admMatchEditId").value = m.id;
        document.getElementById("admMTitle").value = m.title;
        document.getElementById("admMCat").value = m.categoryId;
        document.getElementById("admMMode").value = m.gameMode;
        const randWrap = document.getElementById("admMRandomPlayerWrap");
        const randChk = document.getElementById("admMRandomPlayer");
        const randState = document.getElementById("admMRandomPlayerState");
        const randTitle = document.getElementById("admMRandomPlayerTitle");
        const randSub = document.getElementById("admMRandomPlayerSub");
        const isTeamRandomMode = m.gameMode === "Duo" || m.gameMode === "Squad";
        randWrap?.classList.toggle("hidden", !isTeamRandomMode);
        if (randTitle) {
          randTitle.textContent = m.gameMode === "Squad" ? "Random Player (Solo/Squad অপশন)" : "Random Player (Solo/Duo অপশন)";
        }
        if (randSub) {
          randSub.textContent =
            m.gameMode === "Squad"
              ? "ON করলে Squad ম্যাচে ইউজার Solo (১/৪ অংশ ফি) অথবা Squad (পুরো স্লট ফি) সিলেক্ট করে জয়েন করতে পারবে এবং Solo প্লেয়াররা অটো-পেয়ার হবে।"
              : "ON করলে Duo ম্যাচে ইউজার Solo (অর্ধেক ফি) অথবা Duo (পুরো স্লট ফি) সিলেক্ট করে জয়েন করতে পারবে এবং Solo প্লেয়াররা অটো-পেয়ার হবে।";
        }
        if (randChk) {
          randChk.checked = isTeamRandomMode && Boolean(m.randomPlayer);
          randChk.closest(".adm-switch")?.classList.toggle("is-on", randChk.checked);
        }
        if (randState) randState.textContent = isTeamRandomMode && m.randomPlayer ? "ON" : "OFF";
        const mapSel = document.getElementById("admMMap");
        const targetMap = m.map || "Bermuda";
        if (mapSel && ![...mapSel.options].some((o) => o.value === targetMap)) {
          const opt = document.createElement("option");
          opt.value = targetMap;
          opt.textContent = targetMap;
          mapSel.appendChild(opt);
        }
        if (mapSel) mapSel.value = targetMap;
        document.getElementById("admMFee").value = Number(m.entryFee || 0) <= 0 ? "" : m.entryFee;
        document.getElementById("admMPrize").value = m.totalPrize;
        document.getElementById("admMKill").value = Number(m.perKill || 0) <= 0 ? "" : m.perKill;
        document.getElementById("admMSlots").value = m.maxSlots;
        document.getElementById("admMStatus").value = getEffectiveMatchStatus(m);
        if (m.startTime) {
          const dtVal = new Date(Number(m.startTime));
          dtVal.setMinutes(dtVal.getMinutes() - dtVal.getTimezoneOffset());
          document.getElementById("admMStart").value = dtVal.toISOString().slice(0, 16);
        }
        populateAdminMediaField("admMThumb", "admMThumbData", "admMThumbPreview", "admMThumbClear", m.thumbnailUrl || "", "./cat-br.jpg");
        syncPriceMoneyTriggerDisplay(extractMatchTopPrizes(m));
        document.getElementById("admMYt").value = m.youtubeStreamUrl || "";
        syncAdminMatchRuleSelect(m.ruleId || "", m.rules || "");
        const subBtn = document.querySelector('#admMatchForm button[type="submit"]');
        if (subBtn) subBtn.textContent = "ম্যাচ আপডেট করুন";
        (formWrap || document.getElementById("admMatchForm"))?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }

    const cloneM = e.target.closest("[data-adm-clone-match]");
    if (cloneM) {
      const m = state.matches.find((x) => x.id === cloneM.dataset.admCloneMatch);
      if (m) {
        try {
          const nid = `match_${Date.now()}`;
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
    }

    // Visual Category Grid Open (Add New or Edit/Delete Modal)
    const catOpen = e.target.closest("[data-adm-cat-open]");
    if (catOpen) {
      const targetId = catOpen.dataset.admCatOpen;
      if (targetId === "new") {
        openAdminCategoryModal(null);
      } else {
        const c = state.categories.find((x) => x.id === targetId);
        if (c) openAdminCategoryModal(c);
      }
      return;
    }

    // Edit / Delete Popup / Banner / Promo
    const editPop = e.target.closest("[data-adm-edit-popup]");
    if (editPop) {
      const idx = Number(editPop.dataset.admEditPopup);
      const p = (state.appConfig.popups || [])[idx];
      if (p && document.getElementById("admPopEditIdx")) {
        state.adminContentAccordion = "popup";
        document.querySelector('[data-adm-acc-item="content:popup"]')?.classList.add("is-open");
        document.getElementById("admPopEditIdx").value = String(idx);
        document.getElementById("admPopBadge").value = p.badge || "ঘোষণা";
        document.getElementById("admPopTitle").value = p.title || "";
        populateAdminMediaField("admPopImg", "admPopImgData", "admPopImgPreview", "admPopImgClear", p.imageUrl || "./popup-rules.jpg", "./popup-rules.jpg");
        document.getElementById("admPopCta").value = p.ctaText || "ম্যাচ দেখুন";
        document.getElementById("admPopLinkUrl").value = p.linkUrl || "";
        const popTabSel = document.getElementById("admPopCtaTab");
        popTabSel.value = IN_APP_ACTION_LABELS[p.ctaTab] ? p.ctaTab : "matches";
        const popCatSel = document.getElementById("admPopCatId");
        if (popCatSel && p.ctaCatId) popCatSel.value = p.ctaCatId;
        document.getElementById("admPopCatGroup")?.classList.toggle("hidden", popTabSel.value !== "category");
        document.getElementById("admPopMsg").value = p.message || "";
        document.getElementById("admPopSubmitBtn").textContent = "পপআপ বার্তা আপডেট করুন";
        document.getElementById("admPopCancelEdit").classList.remove("hidden");
        document.getElementById("admAddPopupForm").scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
    const delPop = e.target.closest("[data-adm-del-popup]");
    if (delPop) {
      state.adminContentAccordion = "popup";
      const idx = Number(delPop.dataset.admDelPopup);
      const next = (state.appConfig.popups || []).filter((_, i) => i !== idx);
      await setDoc(doc(db, "app_config", "public"), { popups: next }, { merge: true }).catch(() => {});
    }
    const editBan = e.target.closest("[data-adm-edit-banner]");
    if (editBan) {
      const idx = Number(editBan.dataset.admEditBanner);
      const b = (state.appConfig.banners || [])[idx];
      if (b && document.getElementById("admBanEditIdx")) {
        state.adminContentAccordion = "banner";
        document.querySelector('[data-adm-acc-item="content:banner"]')?.classList.add("is-open");
        document.getElementById("admBanEditIdx").value = String(idx);
        populateAdminMediaField("admBanImg", "admBanImgData", "admBanImgPreview", "admBanImgClear", b.imageUrl || "./hero-arena.jpg", "./hero-arena.jpg");
        document.getElementById("admBanTitle").value = b.title || "";
        document.getElementById("admBanSub").value = b.subtitle || "";
        document.getElementById("admBanLinkUrl").value = b.linkUrl || "";
        const banTabSel = document.getElementById("admBanLinkTab");
        banTabSel.value = IN_APP_ACTION_LABELS[b.linkTab] ? b.linkTab : "matches";
        const banCatSel = document.getElementById("admBanCatId");
        if (banCatSel && b.linkCatId) banCatSel.value = b.linkCatId;
        document.getElementById("admBanCatGroup")?.classList.toggle("hidden", banTabSel.value !== "category");
        document.getElementById("admBanSubmitBtn").textContent = "ব্যানার আপডেট করুন";
        document.getElementById("admBanCancelEdit").classList.remove("hidden");
        document.getElementById("admAddBannerForm").scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
    const delBan = e.target.closest("[data-adm-del-banner]");
    if (delBan) {
      state.adminContentAccordion = "banner";
      const idx = Number(delBan.dataset.admDelBanner);
      const next = (state.appConfig.banners || []).filter((_, i) => i !== idx);
      await setDoc(doc(db, "app_config", "public"), { banners: next }, { merge: true }).catch(() => {});
    }
    const delPr = e.target.closest("[data-adm-del-promo]");
    if (delPr) {
      state.adminSettingsAccordion = "promo";
      await deleteDoc(doc(db, "promo_codes", delPr.dataset.admDelPromo)).catch(() => {});
    }

    // User Ban & Direct Balance Credit
    const banBtn = e.target.closest("[data-adm-ban-user]");
    if (banBtn) {
      const u = state.adminUsers.find((x) => x.uid === banBtn.dataset.admBanUser);
      if (u) {
        try {
          await updateDoc(doc(db, "users", u.uid), { banned: !u.banned });
          showToast(u.banned ? "ইউজার Unban করা হয়েছে।" : "ইউজার Ban করা হয়েছে।", "info");
        } catch (err) {
          showToast("স্ট্যাটাস আপডেট ব্যর্থ: " + (err.message || ""), "error");
        }
      }
    }
    const addBalBtn = e.target.closest("[data-adm-add-bal]");
    if (addBalBtn) {
      const u = state.adminUsers.find((x) => x.uid === addBalBtn.dataset.admAddBal);
      if (!u) return;
      document.getElementById("infoModalTitle").textContent = `ব্যালেন্স যোগ: ${u.name}`;
      document.getElementById("infoModalBody").innerHTML = `
        <form id="admDirectBalForm" class="stack-form">
          <div class="form-group"><label>ব্যালেন্স ধরন</label><select id="admBalType"><option value="depositBalance">Deposit Balance</option><option value="winningBalance">Winning Balance</option></select></div>
          <div class="form-group"><label>টাকার পরিমাণ (৳)</label><input id="admBalAmt" type="number" min="1" required value="50" /></div>
          <button type="submit" class="btn btn-primary btn-full">ব্যালেন্স যোগ করুন</button>
        </form>`;
      openModal("infoModal");
      document.getElementById("admDirectBalForm").addEventListener("submit", async (ev) => {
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
              id: nid, uid: u.uid, title: "অ্যাডমিন ব্যালেন্স আপডেট",
              message: `আপনার অ্যাকাউন্টে অ্যাডমিন ৳${amt} যোগ করেছেন।`,
              type: "success", read: false, createdAtMs: Date.now(), createdAt: serverTimestamp()
            });
          });
          closeModal("infoModal");
          showToast("ব্যালেন্স যোগ হয়েছে!", "success");
        } catch (err) {
          showToast(err.message || "ব্যালেন্স যোগ করতে সমস্যা হয়েছে।", "error");
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }

    // Admin Custom Challenges: Approve Winner / Refund / Room ID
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

          const txId = `tx_chwin_${Date.now()}`;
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
          const nid = `notif_chwin_${Date.now()}`;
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
            const txId = `tx_chadmref_${Date.now()}_${idx}`;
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
            const nid = `notif_chref_${Date.now()}_${idx}`;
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
    }

    const admChBan = e.target.closest("[data-adm-ch-ban]");
    if (admChBan) {
      const targetUid = admChBan.dataset.admChBan;
      if (targetUid) {
        try {
          const uObj = state.adminUsers.find((x) => x.uid === targetUid);
          let curBanned = Boolean(uObj?.banned);
          if (!uObj) {
            const uSnap = await getDoc(doc(db, "users", targetUid));
            if (uSnap.exists()) curBanned = Boolean(uSnap.data().banned);
          }
          const nextBanned = !curBanned;
          await updateDoc(doc(db, "users", targetUid), {
            banned: nextBanned,
            updatedAt: serverTimestamp()
          });
          showToast(nextBanned ? "ইউজার ID ব্যান করা হয়েছে!" : "ইউজার ID আনব্যান করা হয়েছে!", "info");
        } catch (err) {
          showToast("ব্যান আপডেট ব্যর্থ: " + (err.message || ""), "error");
        }
      }
    }

    const admChRoom = e.target.closest("[data-adm-ch-room]");
    if (admChRoom) {
      return openChallengeRoomModal(admChRoom.dataset.admChRoom, true);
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
  renderAdminView();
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
attachPublicListeners();

onAuthStateChanged(auth, async (user) => {
  state.user = user;
  state.isAdmin = isStrictAdminUser(user);
  if (user) {
    attachUserListeners(user);
    try {
      await ensureUserProfile(user);
      if (state.isAdmin) {
        await seedDefaultsIfAdmin(user);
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
