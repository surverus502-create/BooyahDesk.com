// ============================================================================
// BooyahDesk - Complete Bilingual Engine (Bangla <-> English)
// ============================================================================

const LANG_STORAGE_KEY = "bd_app_lang";
let currentLang = "bn";

try {
  const saved = localStorage.getItem(LANG_STORAGE_KEY);
  if (saved === "en" || saved === "bn") {
    currentLang = saved;
  }
} catch {
  currentLang = "bn";
}

export function getAppLang() {
  return currentLang === "en" ? "en" : "bn";
}

export function isEnglish() {
  return getAppLang() === "en";
}

export function t(bnText, enText, langOverride = null) {
  const lang = langOverride || currentLang;
  return lang === "en" ? enText : bnText;
}

const BN_DIGIT_MAP = {
  "০": "0",
  "১": "1",
  "২": "2",
  "৩": "3",
  "৪": "4",
  "৫": "5",
  "৬": "6",
  "৭": "7",
  "৮": "8",
  "৯": "9"
};

function bnDigitsToEn(str) {
  return String(str || "").replace(/[০-৯]/g, (d) => BN_DIGIT_MAP[d] || d);
}

// ============================================================================
// Exact Dictionaries: Bangla -> English & English -> Bangla
// ============================================================================
const BN_TO_EN = {
  // Brand & Meta / Global
  "BooyahDesk-এ স্বাগতম!": "Welcome to BooyahDesk!",
  "ইন্টারনেট সংযোগ বিচ্ছিন্ন রয়েছে — অফলাইন ক্যাশ থেকে তথ্য দেখানো হচ্ছে।": "No internet connection — showing data from offline cache.",
  "BooyahDesk আপডেট চলছে": "BooyahDesk Update in Progress",
  "সিস্টেম আরও উন্নত করার জন্য সাময়িক মেইনটেন্যান্স চলছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।": "Temporary maintenance is underway to improve the system. Please try again shortly.",
  "আপনার ইউজার আইডি": "Your User ID",
  "নোটিফিকেশন": "Notifications",
  "লগইন": "Login",
  "লগইন করুন": "Log In",
  "লগইন / রেজিস্টার": "Login / Register",
  "রেজিস্টার": "Register",
  "পাসওয়ার্ড রিসেট": "Reset Password",
  "পাসওয়ার্ড রিসেট করুন": "Reset Password",
  "BooyahDesk লগইন": "BooyahDesk Login",
  "রিসেট লিংক পাঠান": "Send Reset Link",
  "Google দিয়ে সাইন-ইন করুন": "Sign in with Google",
  "অথবা Email দিয়ে": "Or continue with Email",
  "ইমেইল": "Email",
  "পাসওয়ার্ড": "Password",
  "কমপক্ষে ৬ অক্ষর": "At least 6 characters",
  "সাধারণ": "General",
  "সাধারণ নোটিশ": "General Notice",
  "জরুরি নোটিশ": "Urgent Notice",
  "সতর্ক বার্তা": "Warning",
  "নোটিশ": "Notice",
  "হোমে ফিরুন": "Back to Home",
  "ফিরে যান": "Go Back",
  "বন্ধ করুন": "Close",
  "ঠিক আছে": "OK",
  "বুঝেছি": "Got It",
  "আগের": "Prev",
  "পরবর্তী": "Next",
  "ভিজিট লিংক ↗": "Visit Link ↗",
  "ম্যাচ দেখুন": "View Matches",
  "কপি": "Copy",
  "কপি করা হয়েছে!": "Copied!",
  "কপি করতে সমস্যা হয়েছে, ম্যানুয়ালি কপি করুন।": "Failed to copy, please copy manually.",
  "লোড হচ্ছে...": "Loading...",
  "প্রস্তুত...": "Preparing...",
  "পাঠান": "Send",
  "বাতিল": "Cancel",
  "সেভ করুন": "Save",
  "ডিলিট": "Delete",
  "এডিট": "Edit",
  "ক্লোন": "Clone",
  "প্রিভিউ": "Preview",
  "রিফান্ড": "Refund",
  "প্রোফাইল": "Profile",
  "অ্যাকাউন্ট তথ্য, প্রোমো কোড ও কমিউনিটি": "Account info, promo code & community",
  "সকল ম্যাচ": "All Matches",
  "ম্যাচসমূহ": "Matches",
  "ফ্রি ফায়ার | কাস্টম রুম": "Free Fire | Custom Rooms",
  "ফ্রি ফায়ার | কাস্টম রুম | রিয়েল-টাইম স্লট": "Free Fire | Custom Rooms | Real-Time Slots",

  // Bottom Navigation
  "হোম": "Home",
  "ম্যাচ": "Matches",
  "লিডারবোর্ড": "Leaderboard",
  "ওয়ালেট": "Wallet",

  // Home View
  "ডিপোজিট": "Deposit",
  "উইথড্র": "Withdraw",
  "ডেইলি বোনাস": "Daily Bonus",
  "রেফার": "Refer",
  "মিশন ও টাস্ক": "Missions & Quests",
  "Create / তৈরী": "Create Match",
  "টুর্নামেন্ট ক্যাটাগরি": "Tournament Categories",
  "BooyahDesk-এর সেরা ফ্রি ফায়ার ম্যাচসমূহ": "Top Free Fire matches on BooyahDesk",
  "সব ম্যাচ দেখুন": "View All",
  "যোগাযোগ ও কমিউনিটি": "Contact & Community",
  "যেকোনো সমস্যায় সাপোর্ট টিমের সাথে যোগাযোগ করুন": "Contact our support team anytime for help",
  "ঘোষণা দেখুন": "Announcements",
  "BooyahDesk সম্পর্কে সাধারণ প্রশ্ন (FAQ)": "Frequently Asked Questions (FAQ)",
  "বাংলাদেশের Free Fire কাস্টম রুম টুর্নামেন্ট ও ওয়ালেট গাইড": "Bangladesh Free Fire Custom Room Tournament & Wallet Guide",
  "BooyahDesk-এ Free Fire টুর্নামেন্টে কীভাবে জয়েন করব?": "How do I join a Free Fire tournament on BooyahDesk?",
  "BooyahDesk-এ লগইন করে BR Match, Clash Squad, Lone Wolf, Katana vs Katana, CS 2v2 বা Free Match থেকে পছন্দের ম্যাচ বেছে নিন, খালি স্লট সিলেক্ট করে শুধু আপনার Free Fire আইডির নাম (IGN) দিয়ে জয়েন কনফার্ম করুন।": "Log in to BooyahDesk, choose a match from BR Match, Clash Squad, Lone Wolf, Katana vs Katana, CS 2v2, or Free Match, select an empty slot, enter your Free Fire ID Name (IGN), and confirm join.",
  "Custom Room ID ও Password কখন ও কোথায় পাওয়া যায়?": "When and where do I get the Custom Room ID & Password?",
  "অ্যান্টি-লিক সুরক্ষার জন্য প্রতিটি ম্যাচ শুরুর ১০ মিনিট আগে জয়েন করা প্লেয়ারদের ম্যাচ কার্ডে": "For anti-leak security, 10 minutes before match start, joined players unlock the",
  "Room ID দেখুন": "View Room ID",
  "বাটনটি আনলক হয় এবং ইন-গেম রুম আইডি ও পাসওয়ার্ড দেখা যায়।": "button on the match card to view the in-game Room ID and Password.",
  "bKash, Nagad ও Rocket দিয়ে ডিপোজিট এবং উইথড্র কীভাবে কাজ করে?": "How do bKash, Nagad & Rocket deposits and withdrawals work?",
  "ওয়ালেট অপশন থেকে bKash, Nagad বা Rocket-এ Send Money করে TrxID সাবমিট করলে ডিপোজিট ব্যালেন্স যোগ হয়। ম্যাচ জিতে পাওয়া Winning Balance থেকে সরাসরি bKash, Nagad বা Rocket-এ টাকা উইথড্র করতে পারবেন।": "Go to Wallet, Send Money to our bKash, Nagad, or Rocket number and submit the TrxID to credit your Deposit Balance. Winning Balance earned from matches can be withdrawn directly via bKash, Nagad, or Rocket.",
  "BooyahDesk-এ কি ফ্রি ম্যাচ, ডেইলি স্পিন ও ডায়মন্ড টপ-আপ সুবিধা আছে?": "Are Free Matches, Daily Spin, and Diamond Top-Up available on BooyahDesk?",
  "হ্যাঁ, BooyahDesk-এ পেইড ম্যাচের পাশাপাশি FREE এন্ট্রি ম্যাচ, ডেইলি লাকি স্পিন বোনাস, রেফারেল বোনাস এবং দ্রুত Free Fire Diamond Top-Up সুবিধা রয়েছে।": "Yes! Along with paid tournaments, BooyahDesk offers FREE entry matches, Daily Lucky Spin bonuses, referral rewards, and fast Free Fire Diamond Top-Up.",

  // Categories
  "ফ্রি ফায়ার | ফুল ম্যাপ | সোলো / ডুও / স্কোয়াড": "Free Fire | Full Map | Solo / Duo / Squad",
  "৪ বনাম ৪ কাস্টম রুম | আনলিমিটেড অ্যামো": "4v4 Custom Room | Unlimited Ammo",
  "স্পেশাল কাতানা চ্যালেঞ্জ | ক্লোজ ফাইট": "Special Katana Challenge | Close Fight",
  "২ বনাম ২ ক্ল্যাশ স্কোয়াড | ফাস্ট ম্যাচ": "2v2 Clash Squad | Fast Match",
  "ফ্রি ফায়ার | ১ বনাম ১ / ২ বনাম ২": "Free Fire | 1v1 / 2v2",
  "১ বনাম ১ স্পেশাল | হাই রিওয়ার্ড": "1v1 Special | High Reward",
  "প্রো-লিগ স্কোয়াড টুর্নামেন্ট | মেগা প্রাইজ": "Pro-League Squad Tournament | Mega Prize",
  "বিআর সার্ভাইভাল | কিল + বুইয়া রিওয়ার্ড": "BR Survival | Kill + Booyah Reward",
  "বিনামূল্যে জয়েন করুন | প্র্যাকটিস ও পুরস্কার": "Join Free | Practice & Rewards",

  // Matches & Details
  "চলমান ম্যাচ": "Ongoing",
  "আমার ম্যাচ": "My Matches",
  "রিমাইন্ডার": "Reminders",
  "ফলাফল": "Results",
  "ম্যাচের সম্পূর্ণ তথ্য, প্রাইজ পুল ও টিম লিস্ট": "Full match info, prize pool & team list",
  "আপনার জয়েন করা ম্যাচ দেখতে লগইন করুন।": "Please log in to view your joined matches.",
  "আপনি এখনো কোনো ম্যাচে \"আমাকে মনে করিয়ে দাও\" বুকমার্ক সেট করেননি।": "You haven't bookmarked any match reminders yet.",
  "এই ফিল্টারে কোনো ম্যাচ পাওয়া যায়নি।": "No matches found for this filter.",
  "লগইন প্রয়োজন": "Login Required",
  "লগইন করে জয়েন করুন": "Log in to Join",
  "ম্যাচ ফলাফল দেখুন": "View Match Results",
  "ম্যাচ চলছে (LIVE)": "Match Running (LIVE)",
  "ইন-গেম রুম অ্যাক্টিভ": "In-game room active",
  "ম্যাচ সমাপ্ত": "Match Completed",
  "শুরু হওয়ার সময় হয়েছে": "Starting Now",
  "ফলাফল প্রকাশিত": "Results Published",
  "রুম আপডেট চেক করুন": "Check Room Update",
  "স্লট পূর্ণ": "Match Full",
  "স্লট পূর্ণ (Match Full)": "Slots Full (Match Full)",
  "জয়েন করুন (FREE)": "Join Now (FREE)",
  "ঘণ্টা মিনিট সেকেন্ড": "Hours Mins Secs",
  "এন্ট্রি ফি": "Entry Fee",
  "পুরস্কার": "Prize",
  "পার কিল": "Per Kill",
  "প্রতি কিল": "Per Kill",
  "Prize Pool দেখুন": "View Prize Pool",
  "প্রাইজ পুল": "Prize Pool",
  "রিমাইন্ডার সেট ✓": "Reminder Set ✓",
  "রিমাইন্ডার সরান ✓": "Remove Reminder ✓",
  "আমাকে মনে করিয়ে দাও": "Remind Me",
  "🔔 রিমাইন্ডার সেট ✓": "🔔 Reminder Set ✓",
  "🔕 রিমাইন্ডার দিন": "🔕 Set Reminder",
  "৫–১০ মিনিট আগে অ্যালার্ট": "Alert 5–10m before start",
  "ম্যাচ সম্পন্ন": "Match Completed",
  "ম্যাচটি পাওয়া যায়নি।": "Match not found.",
  "ম্যাচ পাওয়া যায়নি": "Match Not Found",
  "দুঃখিত, এই ম্যাচটি আর উপলব্ধ নেই।": "Sorry, this match is no longer available.",
  "র‍্যান্ডম পার্টনার অপেক্ষমাণ": "Waiting for Random Partner",
  "Solo প্লেয়ার জয়েন করলে অটো-যুক্ত হবে": "Auto-assigned when a Solo player joins",
  "সরাসরি এই স্লটে জয়েন করুন": "Join directly in this slot",
  "সততার সাথে খেলুন। হ্যাক, টিম-আপ বা এমুলেটর ব্যবহার সম্পূর্ণ নিষিদ্ধ।": "Play fairly. Hacking, teaming, or unauthorized emulators are strictly prohibited.",
  "LIVE · ম্যাচটি এই মুহূর্তে চলছে (ইন-গেম রুম অ্যাক্টিভ)": "LIVE · Match is currently in progress (In-game room active)",
  "COMPLETED · ম্যাচটি সম্পন্ন হয়েছে এবং ফলাফল প্রকাশিত": "COMPLETED · Match finished & results published",
  "শুরু হওয়ার সময় হয়ে গেছে — Room ID চেক করুন": "Match time reached — Check Room ID",
  "ম্যাচে জয়েন করুন": "Join Match",
  "খালি স্লট সিলেক্ট করুন:": "Select an Empty Slot:",
  "নির্বাচিত স্লট (লকড)": "Selected Slot (Locked)",
  "সব স্লট পূর্ণ হয়ে গেছে!": "All slots are full!",
  "র‍্যান্ডম ম্যাচমেকিং:": "Random Matchmaking:",
  "১/৪ অংশ ফি": "1/4 Entry Fee",
  "অর্ধেক ফি": "Half Fee",
  "স্থায়ী স্কোয়াড Auto-Fill": "Auto-Fill Permanent Squad",
  "স্থায়ী স্কোয়াড তথ্য Auto-Fill হয়েছে!": "Permanent squad details auto-filled!",
  "একটি খালি স্লট সিলেক্ট করুন।": "Please select an empty slot.",
  "সব প্লেয়ারের Free Fire ID-এর নাম (IGN) দিন।": "Please enter Free Fire ID Name (IGN) for all players.",
  "পর্যাপ্ত ব্যালেন্স নেই! দয়া করে আগে ওয়ালেটে ডিপোজিট করুন।": "Insufficient balance! Please deposit in your Wallet first.",
  "পর্যাপ্ত ব্যালেন্স নেই!": "Insufficient balance!",
  "আপনি ইতিমধ্যে এই ম্যাচে জয়েন করেছেন!": "You have already joined this match!",
  "এই ম্যাচের সময় শুরু হয়ে গেছে, এখন জয়েন করা যাবে না।": "Match has already started, joining is closed.",
  "এই ম্যাচের সময় শুরু হয়ে গেছে (LIVE), এখন জয়েন করা যাবে না।": "This match is already LIVE, joining is closed.",
  "এই ম্যাচে Random Player মোড চালু নেই।": "Random Player mode is not enabled for this match.",
  "এই স্লটটি ইতিমধ্যে বুক হয়ে গেছে!": "This slot is already booked!",
  "ম্যাচ এন্ট্রি ফি সঠিক নয়।": "Invalid match entry fee.",
  "ম্যাচ বা ইউজার পাওয়া যায়নি।": "Match or user not found.",
  "জয়েন করতে সমস্যা হয়েছে।": "Failed to join match.",
  "ম্যাচে জয়েন সফল!": "Successfully Joined Match!",
  "রুম আইডি ও পাসওয়ার্ড": "Room ID & Password",
  "অ্যান্টি-লিক প্রোটেকশন সক্রিয়": "Anti-Leak Protection Active",
  "এখনো প্রকাশ করা হয়নি": "Not published yet",
  "Room ID কপি হয়েছে!": "Room ID copied!",
  "Password কপি হয়েছে!": "Password copied!",
  "রুম তথ্য লোড করা যায়নি।": "Failed to load room details.",
  "ম্যাচ শুরুর ১০ মিনিট আগে Room ID ও Password এখানে আপডেট করা হয়। সঠিক স্লটে বসুন।": "Room ID & Password update here 10 minutes before match start. Join your assigned slot.",
  "ম্যাচের নিয়মকানুন (Rules)": "Match Rules & Regulations",
  "সততার সাথে খেলুন।": "Play fairly.",
  "ফলাফল এখনো প্রকাশিত হয়নি।": "Results have not been published yet.",
  "টপ পজিশন ভিত্তিক আলাদা প্রাইজ মানি সেট করা হয়নি।": "No rank-wise prize breakdown set.",

  // Report Dispute Modal
  "চিটিং / নিয়ম ভঙ্গ রিপোর্ট করুন": "Report Cheating / Rule Violation",
  "— সঠিক প্রমাণসহ রিপোর্ট দিলে অ্যাডমিন দ্রুত ব্যবস্থা নেবেন।": "— Submit accurate proof and Admin will take action quickly.",
  "অভিযুক্ত প্লেয়ারের IGN (ইন-গেম নাম)": "Suspected Player IGN (In-Game Name)",
  "যেমন: HACKER_BD": "e.g. HACKER_BD",
  "অভিযোগের ধরন": "Report Reason",
  "অন্যান্য": "Other",
  "প্রমাণের লিংক (Screenshot / Video URL - ঐচ্ছিক)": "Proof Link (Screenshot / Video URL - Optional)",
  "বিস্তারিত বিবরণ": "Detailed Description",
  "কীভাবে নিয়ম ভঙ্গ করেছে তা লিখুন...": "Describe how they violated the rules...",
  "রিপোর্ট সাবমিট করুন": "Submit Report",
  "সঠিক প্রমাণ লিংক দিন (https://...)।": "Please enter a valid proof URL (https://...).",
  "আপনার রিপোর্ট অ্যাডমিনের কাছে পাঠানো হয়েছে!": "Your report has been sent to Admin!",

  // Wallet
  "ডিপোজিট, উইথড্র ও ট্রানজেকশন হিস্ট্রি": "Deposits, withdrawals & transaction history",
  "ওয়ালেট অ্যাক্সেস করতে লগইন করুন": "Log in to Access Wallet",
  "ডিপোজিট, উইথড্র ও ট্রানজেকশন হিস্ট্রি দেখতে আপনার BooyahDesk অ্যাকাউন্টে সাইন-ইন করুন।": "Sign in to your BooyahDesk account to deposit, withdraw, and view transaction history.",
  "ডিপোজিট / গেম ব্যালেন্স": "Deposit / Game Balance",
  "ম্যাচে জয়েন করার জন্য": "For joining matches",
  "উইনিং ব্যালেন্স": "Winning Balance",
  "সরাসরি উইথড্রযোগ্য": "Directly withdrawable",
  "মোট ব্যবহারযোগ্য:": "Total Available:",
  "মোট আয়:": "Total Earned:",
  "হিস্ট্রি": "History",
  "ব্যালেন্স ডিপোজিট করুন": "Deposit Balance",
  "নিচের অ্যাডমিন নম্বরে": "Use",
  "করে TrxID ও আপনার প্রেরক নম্বর দিন।": "to the admin number below, then submit your TrxID and sender phone number.",
  "bKash Personal নম্বর": "bKash Personal Number",
  "সর্বনিম্ন ডিপোজিট ৳ ২০": "Minimum deposit ৳ 20",
  "টাকার পরিমাণ (৳)": "Amount (৳)",
  "যেমন: 100": "e.g. 100",
  "যে নম্বর থেকে টাকা পাঠিয়েছেন (১১ ডিজিট)": "Sender Mobile Number (11 digits)",
  "যেমন: BGH7K9M2P1": "e.g. BGH7K9M2P1",
  "ডিপোজিট রিকোয়েস্ট পাঠান": "Submit Deposit Request",
  "টাকা উইথড্র করুন": "Withdraw Funds",
  "শুধুমাত্র": "Only your",
  "থেকে উইথড্র করা যাবে। রিজেক্ট হলে টাকা অটো রিফান্ড হবে।": "can be withdrawn. Rejected requests are automatically refunded.",
  "সর্বনিম্ন উইথড্র ৳ ৫০": "Minimum withdrawal ৳ 50",
  "অ্যাকাউন্টের ধরন": "Account Type",
  "রিসিভার মোবাইল নম্বর (১১ ডিজিট)": "Receiver Mobile Number (11 digits)",
  "উইথড্র পরিমাণ (৳)": "Withdraw Amount (৳)",
  "উইথড্র রিকোয়েস্ট সাবমিট করুন": "Submit Withdraw Request",
  "সব ট্রানজেকশন": "All Transactions",
  "টপ-আপ / শপ": "Top Up / Shop",
  "দৈনিক উইথড্র: সীমাহীন": "Daily Withdraw: Unlimited",
  "সময়সীমা:": "Hours:",
  "২৪ ঘণ্টা খোলা": "Open 24 Hours",
  "আজকের উইথড্র:": "Today's Withdrawals:",
  "চালু থাকার সময়:": "Active Window:",

  // Profile View & Modals
  "প্রোফাইল দেখতে লগইন করুন": "Log in to View Profile",
  "আপনার প্রোফাইল, ব্যালেন্স, প্রোমো কোড ও কমিউনিটি চ্যাট দেখতে লগইন বা নতুন অ্যাকাউন্ট তৈরি করুন।": "Log in or create an account to manage your profile, balance, promo codes, and community chat.",
  "BooyahDesk অ্যাডমিন কন্ট্রোল": "BooyahDesk Admin Control",
  "শুধুমাত্র অনুমোদিত অ্যাডমিন (rakib.hassan.425326@gmail.com)-এর জন্য।": "Restricted to authorized admin (rakib.hassan.425326@gmail.com).",
  "Admin Panel খুলুন": "Open Admin Panel",
  "প্রোমো কোড রিডিম করুন": "Redeem Promo Code",
  "অ্যাডমিনের দেওয়া প্রোমো কোড বসিয়ে সাথে সাথে গেম ব্যালেন্স পান।": "Enter an admin promo code to get instant game balance.",
  "যেমন: BOOYAH50": "e.g. BOOYAH50",
  "প্রোমো কোড": "Promo Code",
  "রিডিম করুন": "Redeem",
  "বন্ধুদের ইনভাইট করুন ও রেফার বোনাস জিতুন": "Invite friends & earn referral bonuses",
  "সর্বোচ্চ আয়কারী ও শীর্ষ খেলোয়াড়দের লিডারবোর্ড": "Top earners & leading players leaderboard",
  "সব খেলোয়াড়ের সাথে লাইভ কমিউনিটি চ্যাট": "Live community chat with all players",
  "যেকোনো প্রশ্নের তাৎক্ষণিক স্মার্ট উত্তর পান": "Get instant smart answers to any question",
  "অ্যাডমিন Telegram, WhatsApp ও ডিরেক্ট হেল্প": "Admin Telegram, WhatsApp & direct help",
  "টুর্নামেন্ট, কাস্টম চ্যালেঞ্জ ও খেলার নিয়মাবলী": "Tournament, custom challenge & match rules",
  "BooyahDesk প্ল্যাটফর্ম, ভার্সন ও ডেভেলপার তথ্য": "BooyahDesk platform, version & developer info",
  "তথ্য সুরক্ষা, নিরাপত্তা ও গোপনীয়তা নীতি": "Data security, safety & privacy policy",
  "হোম স্ক্রিনে BooyahDesk অ্যাপ ইনস্টল করুন": "Install BooyahDesk app on your home screen",
  "Edit Info ও গেমিং প্রোফাইল": "Edit Info & Gaming Profile",
  "প্রোফাইল তথ্য": "Profile Info",
  "স্থায়ী স্কোয়াড": "Permanent Squad",
  "আপনার নাম": "Your Name",
  "যেমন: BD_KING_FF": "e.g. BD_KING_FF",
  "যেমন: 1928374650": "e.g. 1928374650",
  "মোবাইল নম্বর (১১ ডিজিট BD)": "Mobile Number (11 digits BD)",
  "তথ্য সেভ করুন": "Save Info",
  "যাচাই ও সেভ হচ্ছে...": "Checking & Saving...",
  "স্কোয়াড সেভ করুন": "Save Squad",
  "শুধু ইংরেজি অক্ষর, সংখ্যা, _ এবং - ব্যবহার করা যাবে (ইউজারনেম ইউনিক হতে হবে)।": "Only letters, numbers, _ and - allowed (username must be unique).",
  "স্থায়ী স্কোয়াডের ৪ জন প্লেয়ারের Free Fire ID Name সেভ করে রাখলে Duo বা Squad ম্যাচে ১-ক্লিকে Auto-Fill করতে পারবেন।": "Save all 4 permanent squad players' Free Fire ID Names for 1-click Auto-Fill in Duo or Squad matches.",
  "প্লেয়ার ১ Free Fire ID Name": "Player 1 Free Fire ID Name",
  "প্লেয়ার ২ Free Fire ID Name": "Player 2 Free Fire ID Name",
  "প্লেয়ার ৩ Free Fire ID Name": "Player 3 Free Fire ID Name",
  "প্লেয়ার ৪ Free Fire ID Name": "Player 4 Free Fire ID Name",
  "প্লেয়ার ১-এর Free Fire ID Name লিখুন": "Enter Player 1 Free Fire ID Name",
  "প্লেয়ার ২-এর Free Fire ID Name লিখুন": "Enter Player 2 Free Fire ID Name",
  "প্লেয়ার ৩-এর Free Fire ID Name লিখুন": "Enter Player 3 Free Fire ID Name",
  "প্লেয়ার ৪-এর Free Fire ID Name লিখুন": "Enter Player 4 Free Fire ID Name",
  "প্রোফাইল সফলভাবে আপডেট হয়েছে!": "Profile updated successfully!",
  "৪ জন প্লেয়ারের স্থায়ী স্কোয়াড তথ্য সেভ হয়েছে!": "4-player permanent squad saved!",
  "সঠিক ১১ ডিজিটের BD মোবাইল নম্বর দিন (013–019...)।": "Enter a valid 11-digit BD mobile number (013–019...).",
  "বর্তমান পাসওয়ার্ড": "Current Password",
  "বর্তমান পাসওয়ার্ড দিন": "Enter current password",
  "নতুন পাসওয়ার্ড": "New Password",
  "কমপক্ষে ৬ অক্ষরের নতুন পাসওয়ার্ড": "New password (min 6 characters)",
  "পাসওয়ার্ড আপডেট করুন": "Update Password",
  "পাসওয়ার্ড সফলভাবে আপডেট হয়েছে!": "Password updated successfully!",
  "নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।": "New password must be at least 6 characters.",
  "আপনি Google অ্যাকাউন্ট দিয়ে সাইন-ইন করেছেন, তাই পাসওয়ার্ড পরিবর্তনের প্রয়োজন নেই।": "You signed in with Google, so you don't need to change a password here.",
  "ভেরিফিকেশন ইমেইল পাঠানো হয়েছে! ইনবক্স বা Spam চেক করুন।": "Verification email sent! Check your Inbox or Spam.",
  "ইমেইল ভেরিফায়েড!": "Email verified!",
  "এখনো ভেরিফায়েড হয়নি।": "Not verified yet.",

  // Others, Top Up, Shop
  "ডায়মন্ড টপ-আপ ও গেমিং প্রোডাক্ট শপ": "Diamond top-up & gaming product shop",
  "Top Up — ডায়মন্ড শপ": "Top Up — Diamond Shop",
  "Free Fire ডায়মন্ড ও মেম্বারশিপ সরাসরি আপনার গেম UID-তে": "Free Fire Diamonds & Memberships straight to your Game UID",
  "অর্ডার করতে লগইন করুন": "Log in to Order",
  "ডায়মন্ড প্যাকেজ দেখতে পারছেন—অর্ডার করতে BooyahDesk অ্যাকাউন্টে সাইন-ইন করুন।": "You can browse packages — sign in to your BooyahDesk account to place an order.",
  "Free Fire ডায়মন্ড ও মেম্বারশিপ প্যাকেজ": "Free Fire Diamond & Membership Packages",
  "সরাসরি আপনার ওয়ালেট ব্যালেন্স (Deposit/Winning) দিয়ে গেম UID-তে ডায়মন্ড টপ-আপ করুন।": "Top up Diamonds to your Game UID directly using your Wallet Balance (Deposit/Winning).",
  "আপনার Free Fire Player UID": "Your Free Fire Player UID",
  "প্যাকেজ সিলেক্ট করুন": "Select a Package",
  "আমার ডায়মন্ড অর্ডারসমূহ": "My Diamond Orders",
  "ডায়মন্ড টপ-আপ বর্তমানে বন্ধ রয়েছে": "Diamond Top-Up is Currently Unavailable",
  "এই মুহূর্তে ডায়মন্ড ও মেম্বারশিপ টপ-আপ সেবা সাময়িকভাবে বন্ধ (Not Available) আছে। পুনরায় চালু হলে এখান থেকেই অর্ডার করতে পারবেন।": "Diamond & membership top-up is temporarily unavailable. You can order here once resumed.",
  "বর্তমানে কোনো ডায়মন্ড অফার যুক্ত করা নেই।": "No diamond offers are currently available.",
  "আপনার টপ-আপ অর্ডার হিস্ট্রি দেখতে লগইন করুন।": "Log in to view your top-up order history.",
  "এখনো কোনো ডায়মন্ড টপ-আপ অর্ডার নেই।": "No diamond top-up orders yet.",

  "Shop — গেমিং প্রোডাক্ট": "Shop — Gaming Products",
  "Level Up Pass, Booyah Pass ও স্পেশাল গেমিং আইটেম": "Level Up Pass, Booyah Pass & Special Gaming Items",
  "শপ প্রোডাক্ট অর্ডার করতে আপনার BooyahDesk অ্যাকাউন্টে লগইন করুন।": "Log in to your BooyahDesk account to order shop products.",
  "প্রোডাক্ট ব্রাউজ করুন": "Browse Products",
  "যেকোনো প্রোডাক্ট সিলেক্ট করে আপনার Free Fire UID দিলে ওয়ালেট ব্যালেন্স থেকে ইনস্ট্যান্ট অর্ডার হবে।": "Select any product and enter your Free Fire UID to place an instant order from your wallet balance.",
  "আপনার Free Fire Player UID / আইডি নম্বর": "Your Free Fire Player UID / ID Number",
  "প্রোডাক্ট সিলেক্ট করুন": "Select a Product",
  "আমার শপ অর্ডারসমূহ": "My Shop Orders",
  "শপ বর্তমানে বন্ধ রয়েছে": "Shop is Currently Unavailable",
  "এই মুহূর্তে গেমিং প্রোডাক্ট শপ সাময়িকভাবে বন্ধ (Not Available) আছে। পুনরায় চালু হলে এখান থেকেই অর্ডার করতে পারবেন।": "The gaming product shop is temporarily unavailable. You can order here once resumed.",
  "বর্তমানে কোনো শপ প্রোডাক্ট যুক্ত করা নেই।": "No shop products are currently available.",
  "আপনার শপ অর্ডার হিস্ট্রি দেখতে লগইন করুন।": "Log in to view your shop order history.",
  "এখনো কোনো শপ অর্ডার নেই।": "No shop orders yet.",

  // Refer & Earn
  "বন্ধুদের আমন্ত্রণ জানান ও বোনাস জিতুন": "Invite friends & earn cash bonuses",
  "রেফার কোড পেতে লগইন করুন": "Log in to Get Referral Code",
  "আপনার পার্সোনাল রেফার কোড, ইনভাইট লিংক ও বোনাস ট্র্যাক করতে BooyahDesk অ্যাকাউন্টে লগইন বা রেজিস্টার করুন।": "Log in or register on BooyahDesk to get your personal referral code, invite link, and track bonuses.",
  "Leaderboard দেখুন": "View Leaderboard",

  // Custom Challenges
  "কাস্টম চ্যালেঞ্জ (1v1 / 4v4)": "Custom Challenges (1v1 / 4v4)",
  "নিজের ম্যাচ তৈরী করুন বা অন্য প্লেয়ারের চ্যালেঞ্জ একসেপ্ট করুন": "Create your own match or accept another player's challenge",
  "Create / তৈরী বর্তমানে বন্ধ আছে": "Custom Challenges Currently Disabled",
  "অ্যাডমিন সাময়িকভাবে কাস্টম চ্যালেঞ্জ (1v1 / 2v2 / 4v4) তৈরি ও গ্রহণ বন্ধ রেখেছেন। কিছুক্ষণ পর আবার চেষ্টা করুন।": "Admin has temporarily disabled creating or accepting custom challenges (1v1 / 2v2 / 4v4). Please try again later.",
  "চ্যালেঞ্জ তালিকা": "Challenges List",
  "ম্যাচ তৈরী করুন": "Create Match",
  "আমার": "Mine",
  "নতুন কাস্টম চ্যালেঞ্জ পাবলিশ করুন": "Publish a New Custom Challenge",
  "আপনার নির্ধারিত এন্ট্রি ফি এখনই ব্যালেন্স থেকে হোল্ড করা হবে। কেউ একসেপ্ট করলে আপনি নিজেই কাস্টম রুম তৈরি করে Live সেকশন থেকে Room ID ও Password দেবেন।": "Your entry fee is held from your balance now. Once someone accepts, create the custom room and share Room ID & Password from the Live section.",
  "চ্যালেঞ্জের নাম / শিরোনাম": "Challenge Title",
  "যেমন: 1v1 Desert Eagle Only": "e.g. 1v1 Desert Eagle Only",
  "ম্যাচ মোড": "Match Mode",
  "ম্যাপ সিলেক্ট করুন": "Select Map",
  "এন্ট্রি ফি (৳) [সর্বনিম্ন ১০]": "Entry Fee (৳) [Min 10]",
  "মোট পুল:": "Total Pool:",
  "আপনার Free Fire ID Name": "Your Free Fire ID Name",
  "যেমন: BD_SNIPER": "e.g. BD_SNIPER",
  "আপনার Free Fire UID": "Your Free Fire UID",
  "যেমন: 2458193041": "e.g. 2458193041",
  "কাস্টম রুমের শর্ত ও বিস্তারিত (Limited Ammo, Gun, Round ইত্যাদি)": "Custom Room Rules & Details (Limited Ammo, Gun, Rounds, etc.)",
  "যেমন: Limited Ammo: No, 7 Rounds, Character Skill: No, Only Headshot/One-tap...": "e.g. Limited Ammo: No, 7 Rounds, Character Skill: No, Headshot Only...",
  "চ্যালেঞ্জ পাবলিশ করুন": "Publish Challenge",
  "উইনিং প্রাইজ": "Winning Prize",
  "প্ল্যাটফর্ম ফি": "Platform Fee",
  "তৈরি করেছেন:": "Created by:",
  "প্রতিপক্ষ:": "Opponent:",
  "অপেক্ষমাণ...": "Waiting...",
  "Upcoming (ওপেন)": "Upcoming (Open)",
  "রিপাবলিশ সময়": "Republish Window",
  "পুনরায় পাবলিশ": "Republish",
  "Live (খেলা চলছে)": "Live (In Progress)",
  "Completed (রিভিউ)": "Completed (Review)",
  "Completed (সমাপ্ত)": "Completed (Finished)",
  "বাতিল / রিফান্ড": "Cancelled / Refunded",
  "Room ID / Pass দিন": "Set Room ID / Pass",
  "Room ID / Pass দেখুন": "View Room ID / Pass",
  "ফলাফল / সমস্যা ও স্ক্রিনশট দিন": "Submit Result / Proof Screenshot",
  "ফলাফল / প্রমাণ দিন": "Result / Proof",
  "প্রমাণ / বিবরণ আপডেট": "Update Proof / Details",
  "প্রমাণ আপডেট": "Update Proof",
  "কাস্টম চ্যালেঞ্জ Room ID ও Pass": "Custom Challenge Room ID & Pass",
  "এখনো সেট করা হয়নি": "Not set yet",
  "চ্যালেঞ্জ:": "Challenge:",
  "· রুম তৈরি করবেন:": "· Room Host:",
  "Room ID সেট/আপডেট করুন": "Set / Update Room ID",
  "Room ID/Pass সেভ করুন": "Save Room ID/Pass",
  "এই মুহূর্তে কোনো Upcoming কাস্টম চ্যালেঞ্জ নেই।": "No Upcoming custom challenges right now.",
  "আপনার কোনো Live কাস্টম চ্যালেঞ্জ নেই। Upcoming থেকে একসেপ্ট করুন অথবা নতুন তৈরি করুন।": "You have no Live custom challenges. Accept one from Upcoming or create a new one.",
  "আপনার Live কাস্টম চ্যালেঞ্জ দেখতে লগইন করুন।": "Log in to view your Live custom challenges.",
  "আপনার কোনো Completed কাস্টম চ্যালেঞ্জ নেই।": "You have no Completed custom challenges.",
  "আপনার Completed কাস্টম চ্যালেঞ্জ দেখতে লগইন করুন।": "Log in to view your Completed custom challenges.",
  "আপনার তৈরি করা এবং জয়েন করা কাস্টম রুম দেখতে লগইন করুন।": "Log in to view custom rooms you created or joined.",
  "আপনি এখনো কোনো কাস্টম রুম জয়েন বা একসেপ্ট করেননি।": "You haven't joined or accepted any custom room yet.",
  "কাস্টম চ্যালেঞ্জ পাবলিশ হয়েছে! Upcoming ও All-এ ৫ মিনিটের জন্য দেখা যাবে।": "Custom challenge published! Visible in Upcoming & All for 5 minutes.",
  "চ্যালেঞ্জ পুনরায় পাবলিশ হয়েছে! Upcoming-এ ৫ মিনিটের জন্য দেখা যাচ্ছে।": "Challenge republished! Visible in Upcoming for 5 minutes.",
  "এই চ্যালেঞ্জটি একসেপ্ট করার ৫ মিনিট সময় শেষ হয়ে গেছে।": "The 5-minute accept window for this challenge has expired.",
  "পুনরায় পাবলিশের ১ মিনিট সময় শেষ হয়ে গেছে।": "The 1-minute republish window has expired.",
  "চ্যালেঞ্জ একসেপ্ট হয়েছে! Live সেকশন থেকে Room ID/Pass এবং প্রমাণ দেখুন।": "Challenge accepted! Check Room ID/Pass and proof in the Live section.",
  "চ্যালেঞ্জ বাতিল হয়েছে এবং এন্ট্রি ফি রিফান্ড করা হয়েছে!": "Challenge cancelled and entry fee refunded!",

  // Community Chat
  "লাইভ প্লেয়ার চ্যাট · টেক্সট, ছবি ও ভয়েস": "Live player chat · Text, image & voice",
  "টেক্সট, ছবি বা ভয়েস মেসেজে খেলোয়াড়দের সাথে ভদ্রভাবে কথা বলুন। স্প্যাম বা গালাগালি করলে অ্যাকাউন্ট ব্যান হবে।": "Be respectful when chatting with text, images, or voice. Spam or abuse will result in an account ban.",
  "চ্যাট লোড হচ্ছে...": "Loading chat...",
  "ছবি পাঠান": "Send Image",
  "ভয়েস মেসেজ রেকর্ড করুন": "Record Voice Message",
  "মেসেজ লিখুন বা ছবি/ভয়েস দিন...": "Write a message, image, or voice...",
  "ভয়েস রেকর্ড হচ্ছে...": "Recording voice...",
  "ছবি পাঠানোর জন্য প্রস্তুত (চাইলে ক্যাপশন লিখুন)": "Image ready to send (add an optional caption)",
  "এখনো কোনো মেসেজ নেই। প্রথম মেসেজটি আপনিই পাঠান!": "No messages yet. Be the first to say hello!",
  "চ্যাট লোড করতে সমস্যা হয়েছে।": "Failed to load chat messages.",
  "মাইক্রোফোন পারমিশন পাওয়া যায়নি বা চালু করা যায়নি।": "Microphone permission denied or could not start recording.",
  "আপনার ব্রাউজারে ভয়েস মেসেজ রেকর্ড সাপোর্ট নেই।": "Voice recording is not supported in this browser.",
  "ভয়েস মেসেজটি একটু বেশি বড় হয়ে গেছে (সর্বোচ্চ ২৫ সেকেন্ড পাঠান)।": "Voice message is too large (keep under 25 seconds).",

  // Quests, Lucky Spin, Support, Notifications, Privacy, Install
  "তথ্য": "Information",
  "মিশন ও টাস্ক (Quests)": "Missions & Quests",
  "ডেইলি ও সাপ্তাহিক চ্যালেঞ্জ পূরণ করে অতিরিক্ত বোনাস জিতুন": "Complete daily & weekly challenges to earn extra bonuses",
  "সব": "All",
  "ডেইলি": "Daily",
  "সাপ্তাহিক": "Weekly",
  "ডেইলি লাকি স্পিন (Lucky Spin)": "Daily Lucky Spin",
  "প্রতি ২০ ঘণ্টায় একবার চাকা ঘুরিয়ে জিতে নিন আকর্ষণীয় গেম বোনাস!": "Spin once every 20 hours to win exciting game bonuses!",
  "চাকা ঘোরাতে প্রস্তুত!": "Ready to spin!",
  "নিচের বাটনে ট্যাপ করে বোর্ডটি ঘোরান": "Tap the button below to spin the wheel",
  "আপনি আজকের লাকি স্পিন ব্যবহার করেছেন।": "You have already used today's Lucky Spin.",
  "এখনই স্পিন করুন!": "Spin Now!",
  "চাকা ঘুরছে...": "Spinning...",
  "কাঁটা কোথায় থামে দেখুন!": "Watch where the pointer lands!",
  "সব পঠিত করুন": "Mark All Read",
  "কোনো নোটিফিকেশন নেই।": "No notifications yet.",
  "সব নোটিফিকেশন পঠিত হয়েছে।": "All notifications marked as read.",
  "নতুন ম্যাচ, Room ID/Pass ও রিকোয়েস্টের সাথে সাথে অ্যালার্ট পেতে চালু করুন:": "Enable alerts to receive instant updates on matches, Room ID/Pass & requests:",
  "চালু করুন (Allow)": "Enable (Allow)",
  "✓ লাইভ ব্রাউজার/PWA পুশ ও সাউন্ড অ্যালার্ট চালু আছে": "✓ Live browser/PWA push & sound alerts enabled",
  "ব্রাউজারে নোটিফিকেশন ব্লক করা আছে—সাইট সেটিংস থেকে Allow করলে পুশ অ্যালার্ট পাবেন।": "Notifications are blocked in your browser — allow them in site settings to get alerts.",
  "লাইভ পুশ ও সাউন্ড নোটিফিকেশন চালু হয়েছে!": "Live push & sound notifications enabled!",
  "এই ব্রাউজার পুশ নোটিফিকেশন সাপোর্ট করে না।": "This browser does not support push notifications.",
  "পুশ নোটিফিকেশন আগে থেকেই চালু আছে!": "Push notifications are already enabled!",
  "ব্রাউজার সেটিংস থেকে Notifications Allow করুন।": "Please allow Notifications in browser settings.",
  "নোটিফিকেশন অনুমতি দেওয়া হয়নি।": "Notification permission not granted.",
  "Support (সরাসরি সাপোর্ট)": "Direct Support",
  "যেকোনো ডিপোজিট, উইথড্র বা রুম সমস্যায় আমাদের অফিসিয়াল চ্যানেলে যোগাযোগ করুন:": "For deposit, withdrawal, or room issues, contact us via our official channels:",
  "যোগাযোগ ↗": "Contact ↗",
  "এই মুহূর্তে কোনো সাপোর্ট লিংক সেট করা হয়নি।": "No support links are configured right now.",
  "এই মুহূর্তে কোনো গেম রুলস যুক্ত করা হয়নি।": "No game rules added right now.",
  "AI Support (ইনস্ট্যান্ট অ্যাসিস্ট্যান্ট)": "AI Support (Instant Assistant)",
  "স্বাগতম BooyahDesk AI Support-এ! ডিপোজিট, উইথড্র, Room ID, ডায়মন্ড শপ বা ম্যাচের নিয়ম সম্পর্কে যেকোনো প্রশ্ন করুন।": "Welcome to BooyahDesk AI Support! Ask anything about deposits, withdrawals, Room IDs, diamond top-up, or match rules.",
  "আপনার প্রশ্ন লিখুন...": "Type your question...",
  "জিজ্ঞাসা করুন": "Ask",
  "সরাসরি অ্যাডমিন সাপোর্ট (Support) দেখুন": "Open Direct Admin Support",
  "bKash/Nagad ডিপোজিট নিয়ম": "bKash/Nagad Deposit Rules",
  "উইথড্র সময় ও লিমিট": "Withdraw Timing & Limits",
  "Room ID কখন পাবো?": "When do I get Room ID?",
  "ডায়মন্ড টপ-আপ নিয়ম": "Diamond Top-Up Guide",
  "রেফার ও ডেইলি বোনাস": "Refer & Daily Bonus",
  "খেলা ও হ্যাকিং নিয়ম": "Fair Play & Anti-Hack Rules",
  "আপনি": "You",
  "অ্যাপটি ইতিমধ্যে ইনস্টল করা আছে ✓": "App is already installed ✓",
  "BooyahDesk অ্যাপ ইনস্টল সম্পন্ন হয়েছে!": "BooyahDesk app installed!",
  "BooyahDesk ইতিমধ্যে আপনার হোম স্ক্রিনে ইনস্টল করা আছে!": "BooyahDesk is already installed on your home screen!",
  "iPhone / iPad-এ ইনস্টল করুন": "Install on iPhone / iPad",
  "অ্যাপ ইনস্টল করুন (PWA)": "Install App (PWA)",

  // Admin Panel
  "টুর্নামেন্ট, ওয়ালেট, শপ ও ইউজার কন্ট্রোল সেন্টার": "Tournament, wallet, shop & user control center",
  "অনুমোদিত নয় (Access Denied)": "Access Denied",
  "হোমে ফিরে যান": "Back to Home",
  "অ্যাডমিন প্যানেল আনলক করুন": "Unlock Admin Panel",
  "পাসকোড লিখুন": "Enter passcode",
  "আনলক করুন": "Unlock",
  "অ্যাপের প্রতিটি সেকশন এখান থেকে কন্ট্রোল করুন": "Control every section of the app from here",
  "লক করুন": "Lock",
  "মেনু": "Menu",
  "সেকশন": "Sections",
  "ক্যাটাগরি": "Categories",
  "ম্যাচ ও রেজাল্ট": "Matches & Results",
  "কাস্টম চ্যালেঞ্জ": "Custom Challenges",
  "টপ-আপ": "Top-Up",
  "ইউজার": "Users",
  "কোনো ডিপোজিট রিকোয়েস্ট নেই।": "No deposit requests.",
  "কোনো উইথড্র রিকোয়েস্ট নেই।": "No withdrawal requests.",
  "কোনো টপ-আপ বা শপ অর্ডার নেই।": "No top-up or shop orders.",
  "Approve করুন": "Approve",
  "Reject করুন": "Reject",
  "Paid মার্ক করুন": "Mark Paid",
  "Completed মার্ক করুন": "Mark Completed",
  "+ নতুন ম্যাচ তৈরি করুন": "+ Create New Match",
  "সব ক্যাটাগরি (ALL)": "All Categories (ALL)",
  "← সব ক্যাটাগরি": "← All Categories",
  "ম্যাচ সেভ করুন": "Save Match",
  "রেজাল্ট ও প্রাইজ": "Results & Prize",
  "প্লেয়ার/রিফান্ড": "Players / Refund",
  "ব্রডকাস্ট নোটিফিকেশন পাঠান": "Send Broadcast Notification",
  "শিরোনাম": "Title",
  "বার্তা": "Message",
  "সকল ইউজারকে পাঠান": "Send to All Users",
  "টপ-আপ ও শপ অর্ডারসমূহ": "Top-Up & Shop Orders",
  "মোট ইউজার": "Total Users",
  "সক্রিয় ম্যাচ": "Active Matches",
  "পেন্ডিং ডিপোজিট / উইথড্র": "Pending Deposits / Withdraws",
  "পেন্ডিং টপ-আপ / ডিসপিউট": "Pending Top-Ups / Disputes",

  // Auth / Errors
  "সফলভাবে Google দিয়ে সাইন-ইন হয়েছে!": "Signed in with Google successfully!",
  "লগইন সফল হয়েছে!": "Logged in successfully!",
  "পাসওয়ার্ড রিসেট লিংক আপনার ইমেইলে পাঠানো হয়েছে।": "Password reset link sent to your email.",
  "লগআউট সম্পন্ন হয়েছে।": "Logged out successfully.",
  "সফলভাবে লগইন হয়েছে!": "Logged in successfully!",
  "অ্যাকাউন্টের স্থিতি": "Account Status",
  "অনুগ্রহ করে একটি ইউজারনেম লিখুন।": "Please enter a username.",
  "ইউজারনেম কমপক্ষে ৩ থেকে সর্বোচ্চ ৩২ অক্ষরের হতে হবে।": "Username must be 3 to 32 characters long.",
  "ইউজারনেমে শুধু ইংরেজি অক্ষর (a-z), সংখ্যা (0-9), আন্ডারস্কোর (_) এবং হাইফেন (-) ব্যবহার করা যাবে।": "Username can only use English letters (a-z), numbers (0-9), underscore (_), and hyphen (-).",
  "এই ইউজারনেমটি ইতিমধ্যেই অন্য কেউ ব্যবহার করছে। অনুগ্রহ করে অন্য একটি ইউজারনেম দিন।": "This username is already taken. Please choose another username.",
  "ইউজারের তথ্য দেখুন": "View User Info",
  "ইউজারের তথ্য": "User Info",
  "আইডি কোড": "ID Code",
  "ইউজারনেম": "Username",
  "জিমেইল": "Gmail",
  "তথ্য পাওয়া যায়নি": "Not available",
  "তৈরি করেছেন": "Created by",
  "প্রতিপক্ষ": "Opponent",
  "তৈরী": "Creator",
  "তৈরী:": "Creator:",
  "একসেপ্ট": "Accepter",
  "একসেপ্ট:": "Accepter:",
  "এই চ্যালেঞ্জটি ইতিমধ্যে নিষ্পত্তি হয়েছে, তাই আলাদা রিফান্ড প্রযোজ্য নয়।": "This challenge is already settled, so no separate refund applies.",
  "💬 চ্যাট": "💬 Chat",
  "💬 চ্যাট হিস্ট্রি": "💬 Chat History",
  "টেক্সট লিখুন বা ভয়েস রেকর্ড করুন...": "Write a text or record a voice note...",
  "ম্যাচটি শেষ হয়েছে — চ্যাট হিস্ট্রি শুধু দেখা যাবে।": "Match ended — chat history is read-only.",
  "এখনো কোনো মেসেজ নেই। প্রতিপক্ষের সাথে কথা বলতে মেসেজ বা ভয়েস পাঠান!": "No messages yet. Send a text or voice message to chat with your opponent!",
  "🔒 শুধুমাত্র আপনি এবং": "🔒 Only you and",
  "এই চ্যাট দেখতে পারবেন। এখানে শুধু টেক্সট ও ভয়েস মেসেজ পাঠানো যাবে (ছবি বা ফাইল শেয়ার বন্ধ)।": "can view this chat. Only text and voice messages are allowed (images & files disabled).",
  "ভয়েস মেসেজ": "Voice Message",
  "📜 রুলস": "📜 Rules",
  "Create Match রুলস": "Create Match Rules",
  "হোম হাব": "Home Hub",
  "+ নতুন ম্যাচ": "+ New Match",
  "+ নতুন Rules": "+ New Rules",
  "প্রিভিউ দেখুন": "Preview",
  "Create Match Rules সেভ করুন": "Save Create Match Rules",
  "Create Match Rules আপডেট ও সেভ হয়েছে!": "Create Match Rules updated & saved!",
  "Rules কন্ট্রোল": "Rules Control",
  "Create Match ও গেম রুলস": "Create Match & Game Rules",
  "Create Match ও সব গেমের নিয়মাবলী ম্যানেজ করুন": "Manage Create Match & all game rules",
  "Create / তৈরী ম্যাচের কার্ডের 📜 রুলস এখান থেকে পরিবর্তন করুন": "Edit the 📜 Rules shown on Create Match cards here",
  "টুর্নামেন্টের গেম ক্যাটাগরি যোগ, এডিট ও সাজান": "Add, edit, and order tournament game categories",
  "রুম আইডি, রেজাল্ট, প্রাইজ ও স্লট কন্ট্রোল করুন": "Control room IDs, results, prizes, and slots",
  "হোম ব্যানার, মারকিউ নোটিশ ও পপআপ ঘোষণা সেট করুন": "Set home banners, marquee notice, and popup announcements",
  "রেফার বোনাস, লাকি স্পিন, প্রোমো ও পাসকোড কন্ট্রোল": "Control referral bonus, lucky spin, promos, and passcode",
  "অ্যাপ লোগো, রেফার বোনাস, লাকি স্পিন, প্রোমো ও পাসকোড": "App logo, referral bonus, lucky spin, promos & passcode",
  "ক্যাটাগরি অনুযায়ী সব ম্যাচের রুম আইডি, স্লট ও ফলাফল পরিচালনা করুন।": "Manage room IDs, slots, and results for matches by category.",
  "হোম ও ম্যাচ সেকশনের গেম ক্যাটাগরিগুলো যোগ, পরিবর্তন বা হাইড করুন।": "Add, update, or hide game categories shown on Home and Matches.",
  "প্রতিটি গেমের নিয়মাবলী ও ক্রম পরিবর্তন করুন।": "Manage each game's rules and display order.",
  "বিস্তারিত লিখুন": "Write Details",
  "সম্পন্ন ✓": "Done ✓",
  "আগের লেখা": "Reset",
  "এখানে বিস্তারিত লিখুন...": "Write details here...",
  "টুর্নামেন্ট ও ম্যাচ কন্ট্রোল": "Tournament & Match Control",
  "ওয়ালেট, পেমেন্ট ও অর্ডার": "Wallet, Payments & Orders",
  "অ্যাপ কনটেন্ট, সেটিংস ও তথ্য": "App Content, Settings & Info",
  "দ্রুত কন্ট্রোল ও সুইচ": "Quick Controls & Switches",
  "ড্যাশবোর্ড ও ব্রডকাস্ট": "Dashboard & Broadcast",
  "স্লাইডার ও নোটিশ": "Sliders & Notices",
  "সেটিংস ও প্রোমো": "Settings & Promo",
  "কমিউনিটি চ্যাট": "Community Chat",
  "Support ও সোশ্যাল": "Support & Social",
  "পেমেন্ট ও লিমিট": "Payments & Limits",
  "টপ-আপ ও শপ সেটিং": "Top-Up & Shop Settings",
  "Create / তৈরী সেটিং": "Create Match Settings",
  "ডিসপিউট ও রিপোর্ট": "Disputes & Reports",
  "টপ-আপ ও শপ অর্ডার": "Top-Up & Shop Orders",
  "ডিপোজিট রিকোয়েস্ট": "Deposit Requests",
  "উইথড্র রিকোয়েস্ট": "Withdraw Requests",
  "ডিপোজিট রিজেক্ট কারণ": "Deposit Reject Reason",
  "ক্যাটাগরি এডিট করুন": "Edit Category",
  "নতুন ক্যাটাগরি যোগ করুন": "Add New Category",
  "ম্যাচ এডিট করুন": "Edit Match",
  "নতুন ম্যাচ তৈরি করুন": "Create New Match",
  "স্লট প্রিভিউ": "Slot Preview",
  "প্লেয়ার তালিকা ও রিফান্ড": "Player List & Refund",
  "ব্যালেন্স যোগ করুন": "Add Balance",
  "ইউজার ম্যানেজমেন্ট": "User Management",
  "প্রশ্ন ও উত্তর (FAQ)": "Questions & Answers (FAQ)",
  "Privacy Policy পেজের সব সেকশন ও লেখা কাস্টমাইজ করুন": "Customize every section and text of the Privacy Policy page",
  "Privacy Policy পেজের প্রতিটি সেকশন, টেবিল, কার্ড এবং কন্টাক্ট বাটন এখান থেকে কন্ট্রোল করুন।": "Control every section, table, card, and contact button of the Privacy Policy page here.",
  "লাইভ পেজ দেখুন": "View Live Page",
  "১. হেডার ও ব্র্যান্ডিং": "1. Header & Branding",
  "পেজ শিরোনাম (Heading)": "Page Heading",
  "Last updated তারিখ": "Last Updated Date",
  "অ্যাপ / ব্র্যান্ডের নাম": "App / Brand Name",
  "ফুটার সংক্ষিপ্ত বিবরণ (Short Description)": "Footer Short Description",
  "উপরের ভূমিকা (Intro Paragraph)": "Intro Paragraph",
  "২. Section 1 — Information we collect": "2. Section 1 — Information we collect",
  "Section 1 শিরোনাম": "Section 1 Title",
  "সাব-সেকশন ১ শিরোনাম": "Subsection 1 Heading",
  "সাব-সেকশন ১ পয়েন্টসমূহ (প্রতি লাইনে একটি পয়েন্ট)": "Subsection 1 Points (one per line)",
  "সাব-সেকশন ২ শিরোনাম": "Subsection 2 Heading",
  "সাব-সেকশন ২ পয়েন্টসমূহ (প্রতি লাইনে একটি পয়েন্ট)": "Subsection 2 Points (one per line)",
  "সাব-সেকশন ৩ শিরোনাম": "Subsection 3 Heading",
  "সাব-সেকশন ৩ পয়েন্টসমূহ (প্রতি লাইনে একটি পয়েন্ট)": "Subsection 3 Points (one per line)",
  "৩. Section 2 — তথ্য ব্যবহার টেবিল": "3. Section 2 — Data Usage Table",
  "+ নতুন সারি": "+ Add Row",
  "Section 2 শিরোনাম": "Section 2 Title",
  "৪. Section 3, 4 ও 5 — Sharing, Security ও Retention": "4. Sections 3, 4 & 5 — Sharing, Security & Retention",
  "Section 3 শিরোনাম": "Section 3 Title",
  "Section 3 পয়েন্টসমূহ (প্রতি লাইনে একটি; খালি রাখলে লুকাবে)": "Section 3 Points (one per line; empty hides section)",
  "Section 4 শিরোনাম": "Section 4 Title",
  "Security পয়েন্টসমূহ (প্রতি লাইনে একটি পয়েন্ট)": "Security Points (one per line)",
  "হলুদ সতর্কবার্তা বক্স (Security Callout)": "Yellow Security Callout Box",
  "Section 5 শিরোনাম": "Section 5 Title",
  "Data Retention পয়েন্টসমূহ (প্রতি লাইনে একটি)": "Data Retention Points (one per line)",
  "৫. Section 6 — Your rights and choices": "5. Section 6 — Your rights and choices",
  "+ নতুন কার্ড": "+ Add Card",
  "Section 6 শিরোনাম": "Section 6 Title",
  "৬. Section 7, 8 ও 9 — Storage, Updates ও Contact": "6. Sections 7, 8 & 9 — Storage, Updates & Contact",
  "Section 7 শিরোনাম": "Section 7 Title",
  "Section 7 বিস্তারিত": "Section 7 Details",
  "Section 8 শিরোনাম": "Section 8 Title",
  "Section 8 বিস্তারিত": "Section 8 Details",
  "Section 9 শিরোনাম": "Section 9 Title",
  "যোগাযোগের নির্দেশনা": "Contact Prompt",
  "Telegram Support লিংক": "Telegram Support Link",
  "তৃতীয় বাটনের লেখা (Support page)": "Third Button Label (Support page)",
  "Privacy Policy সেভ করুন": "Save Privacy Policy",
  "ডিফল্ট রিসেট": "Reset to Default",
  "বর্ণনা": "Description",
  "Privacy Policy আপডেট ও সেভ হয়েছে!": "Privacy Policy updated & saved!",
  "Privacy Policy ডিফল্ট ফরম্যাটে রিসেট হয়েছে!": "Privacy Policy reset to default!",
  "একটি মোবাইল নম্বর কেবল একটি অ্যাকাউন্টেই একবার ব্যবহার করা যাবে।": "Each mobile number can only be used once on one account.",
  "একটি মোবাইল নম্বর কেবল একটি অ্যাকাউন্টেই ব্যবহার করা যাবে।": "Each mobile number can only be used on one account.",
  "মোবাইল নম্বর ভেরিফাই করুন": "Verify Your Mobile Number",
  "ওয়ালেট, ম্যাচ জয়েন ও সব লেনদেন চালু করতে আপনার ১১ ডিজিটের মোবাইল নম্বর দিন। একটি নম্বর কেবল একটি অ্যাকাউন্টেই ব্যবহারযোগ্য।": "Enter your 11-digit mobile number to access Wallet, Matches, and all transactions. Each number works on one account only.",
  "অথবা Profile → Edit Info অপশন থেকেও নম্বর ভেরিফাই করতে পারবেন।": "You can also verify anytime from Profile → Edit Info.",
  "ভেরিফাই বাকি": "Unverified",
  "Verify করুন": "Verify",
  "আপডেট/Verify": "Update / Verify",
  "যাচাই হচ্ছে...": "Verifying...",
  "তথ্য যাচাই হচ্ছে...": "Checking details...",
  "মোবাইল নম্বর ভেরিফাই সম্পন্ন হয়েছে!": "Mobile number verified successfully!",
  "একটি মোবাইল নম্বর কেবল একটি অ্যাকাউন্টেই একবার ব্যবহার করা যাবে। ভেরিফাইয়ের পর আর পরিবর্তন করা যাবে না।": "Each mobile number can only be used once on one account and cannot be changed after verification.",
  "ভেরিফাইড নম্বর লক করা আছে। জরুরি পরিবর্তনের জন্য অ্যাডমিনের সাথে যোগাযোগ করুন।": "Verified number is locked. Contact Admin for emergency changes.",
  "ভেরিফাইড মোবাইল নম্বর পরিবর্তন করা যাবে না। জরুরি প্রয়োজনে অ্যাডমিনের সাথে যোগাযোগ করুন।": "Verified mobile number cannot be changed. Please contact Admin if needed.",
  "মোবাইল নম্বর": "Mobile Number",
  "আনভেরিফাইড নম্বর": "Unverified Number",
  "আনভেরিফাইড নম্বর — নতুন ১১ ডিজিটের নম্বর দিন": "Unverified Number — enter an 11-digit number",
  "নম্বর পরিবর্তন করতে সরাসরি নম্বরের উপর টাচ করুন": "Tap directly on the number to edit",
  "ইউজারের মোবাইল নম্বর আপডেট হয়েছে!": "User's mobile number updated!",
  "গত ২৪ ঘণ্টায় কোনো মেসেজ নেই। প্রথম মেসেজটি আপনিই পাঠান!": "No messages in the last 24 hours. Send the first message!",
  "ভেরিফাইড মোবাইল নম্বর মুছে ফেলা যাবে না; চাইলে নতুন ১১ ডিজিটের নম্বর দিতে পারেন।": "Verified mobile number cannot be cleared; you can replace it with a new 11-digit number.",
  "আপনার দেওয়া মোবাইল নম্বরটি অন্য অ্যাকাউন্টে ব্যবহৃত হওয়ায় নম্বরটি ভেরিফাই করা যায়নি। অনুগ্রহ করে নতুন নম্বর দিন।": "That mobile number is already used on another account. Please verify a different number.",
  "ডায়মন্ড টপ-আপ, গেমিং শপ ও ১v১ লুডু গেম": "Diamond Top-Up, Gaming Shop & 1v1 Ludo Game",
  "যেকোনো টিয়ারে ট্যাপ করলে ৬০ সেকেন্ডে রিয়েল-টাইম ম্যাচ শুরু হবে": "Tap any tier to start a real-time match within 60 seconds",
  "লুডু গেম সাময়িকভাবে বন্ধ আছে": "Ludo Game Temporarily Paused",
  "অ্যাডমিন সাময়িকভাবে লুডু ম্যাচ চালু বন্ধ রেখেছেন। কিছুক্ষণ পর আবার চেষ্টা করুন।": "Admin has temporarily disabled Ludo matches. Please try again later.",
  "একই টিয়ারে প্রতিপক্ষ খোঁজা হচ্ছে...": "Searching for an opponent in the same tier...",
  "বাতিল করুন": "Cancel",
  "আপনার চলমান লুডু ম্যাচে পুনরায় সংযুক্ত করা হচ্ছে। অনুগ্রহ করে অপেক্ষা করুন...": "Reconnecting you to your ongoing Ludo match. Please wait...",
  "ম্যাচ Leave করবেন?": "Leave Match?",
  "খেলা চালিয়ে যান": "Continue Playing",
  "হ্যাঁ, Leave করুন": "Yes, Leave",
  "নেটওয়ার্ক বিচ্ছিন্ন · টার্ন টাইমার চলছে": "Disconnected · Turn timer running",
  "অনলাইন · খেলছেন": "Online · Playing",
  "আপনার চাল — ডাইস রোল করুন": "Your turn — Roll the dice",
  "টোকেন সিলেক্ট করুন": "Select a token",
  "প্রতিপক্ষের চাল চলছে": "Opponent's turn",
  "প্রতিপক্ষের চালের অপেক্ষায়...": "Waiting for opponent's move...",
  "আপনার চাল।": "Your turn.",
  "ডাইস রোল করুন!": "Roll the dice!",
  "কোনো বৈধ চাল নেই — প্রতিপক্ষের পালা।": "No legal moves — opponent's turn.",
  "টানা তিনবার ৬ পড়েছে — চাল বাতিল!": "Three consecutive 6s — turn skipped!",
  "বৈধ টোকেন সিলেক্ট করুন।": "Select a valid token.",
  "সব ৪টি টোকেন হোমে পৌঁছেছে — আপনি বিজয়ী!": "All 4 tokens reached home — you win!",
  "চমৎকার! প্রতিপক্ষের টোকেন কেটে বোনাস চাল পেয়েছেন।": "Nice capture! You earned a bonus turn.",
  "টোকেন হোমে পৌঁছেছে! বোনাস চাল পেয়েছেন।": "Token reached home! Bonus turn awarded.",
  "৬-এর জন্য আরও একটি বোনাস চাল! ডাইস রোল করুন।": "Bonus turn for rolling a 6! Roll again.",
  "চাল সম্পন্ন হয়েছে — প্রতিপক্ষের পালা।": "Move complete — opponent's turn.",
  "টার্নের সময় শেষ — প্রতিপক্ষের পালা।": "Turn time expired — opponent's turn.",
  "অভিনন্দন! আপনি বিজয়ী": "Congratulations! You Won",
  "ম্যাচ পরাজিত": "Match Lost",
  "প্রতিপক্ষ ম্যাচ থেকে Leave করায় আপনি জিতেছেন!": "Opponent left the match — you win!",
  "আপনি ম্যাচ থেকে Leave করেছেন।": "You left the match.",
  "সব ৪টি টোকেন হোমে পৌঁছে দিয়ে আপনি জিতেছেন!": "You won by getting all 4 tokens home!",
  "Winning Balance-এ অটো যুক্ত হয়েছে ✓": "Credited automatically to Winning Balance ✓",
  "Winning Balance-এ যুক্ত হচ্ছে...": "Crediting to Winning Balance...",
  "হারানো বেট ফেরতযোগ্য নয়।": "Lost bet is non-refundable.",
  "লুডু লবিতে ফিরুন": "Back to Ludo Lobby",
  "লুডু গেম সেটিং": "Ludo Game Settings",
  "টিয়ার, বেট, উইন ও কমিশন %": "Tiers, Bet, Win & Commission %",
  "টিয়ার, বেট, উইন অ্যামাউন্ট ও কমিশন % নিয়ন্ত্রণ": "Control tiers, bets, win amounts & commission %",
  "নিচে টেনে উপরের বড় ম্যাচ দেখুন · যেকোনো কার্ডে ট্যাপ করুন": "Pull down to browse higher tiers above · Tap any card to play",
  "অভিনন্দন! ম্যাচ বিজয়": "Congratulations! Victory",
  "পরবর্তী ম্যাচে আবার চেষ্টা করুন": "Better luck in the next match",
  "Winning Balance-এ যুক্ত হয়েছে ✓": "Credited to Winning Balance ✓",
  "লুডু গেম কন্ট্রোল (Others → Ludo)": "Ludo Game Control (Others → Ludo)",
  "প্ল্যাটফর্ম কমিশন (%) ও টিয়ার অ্যামাউন্ট": "Platform Commission (%) & Tier Amounts",
  "কমিশন অনুযায়ী সব উইন হিসাব করুন": "Recalculate All Wins by Commission",
  "+ নতুন টিয়ার যোগ করুন": "+ Add New Tier",
  "সেটিং সংরক্ষণ করুন": "Save Settings",
  "সক্রিয় ও সাম্প্রতিক লুডু ম্যাচ": "Active & Recent Ludo Matches",
  "রিফ্রেশ": "Refresh",

  // Admin Access & Sub-Admin Delegation
  "Admin Access কন্ট্রোল": "Admin Access Control",
  "ইমেইল দিয়ে আলাদা অ্যাডমিন অ্যাক্সেস ও পারমিশন দিন": "Assign admin access & permissions by email",
  "সুপার অ্যাডমিন অ্যাক্সেস কন্ট্রোল": "Super Admin Access Control",
  "🛡️ সাব-অ্যাডমিন প্যানেল": "🛡️ Sub-Admin Panel",
  "নতুন অ্যাডমিন অ্যাক্সেস দিন": "Grant New Admin Access",
  "এডিট বাতিল": "Cancel Edit",
  "যাকে অ্যাডমিন অ্যাক্সেস দেবেন তার ভেরিফায়েড Gmail ঠিকানা লিখুন এবং নিচের প্রতিটি অপশনের পাশে টিক মার্ক দিয়ে সেভ করুন।": "Enter the sub-admin's verified Gmail address and check each section you want them to control.",
  "সাব-অ্যাডমিনের ইমেইল (Gmail)": "Sub-Admin Email (Gmail)",
  "পরিচিতি বা পদের নাম (ঐচ্ছিক)": "Role Label / Note (Optional)",
  "যেমন: ম্যাচ মডারেটর / পেমেন্ট অ্যাডমিন": "e.g. Match Moderator / Payment Admin",
  "অ্যাক্সেস এখনই চালু (Active) রাখুন": "Keep access Active immediately",
  "সব টিক দিন": "Select All",
  "সব আনচেক": "Clear All",
  "অ্যাক্সেস সেভ ও চালু করুন": "Save & Enable Access",
  "পরিবর্তন সেভ করুন": "Save Changes",
  "অনুমোদিত অ্যাডমিন তালিকা": "Authorized Admin List",
  "এখনো কোনো সাব-অ্যাডমিন ইমেইল যুক্ত করা হয়নি। উপরে ইমেইল ও পারমিশন টিক দিয়ে সেভ করুন।": "No sub-admin emails added yet. Enter an email and tick permissions above to save.",
  "কোনো পারমিশন নেই": "No permissions",
  "অ্যাক্সেস এডিট": "Edit Access",
  "অ্যাক্সেস বন্ধ": "Pause Access",
  "অ্যাক্সেস চালু": "Enable Access",
  "মুছে ফেলুন": "Delete",
  "নিশ্চিত মুছে ফেলুন?": "Confirm Delete?",
  "শুধুমাত্র সুপার অ্যাডমিন এই পেজটি ব্যবহার করতে পারবেন।": "Only the Super Admin can use this page.",
  "শুধুমাত্র সুপার অ্যাডমিন পাসকোড পরিবর্তন করতে পারবেন।": "Only the Super Admin can change the passcode.",
  "সঠিক ইমেইল ঠিকানা লিখুন (যেমন: example@gmail.com)।": "Please enter a valid email address (e.g. example@gmail.com).",
  "সুপার অ্যাডমিনের নিজস্ব ইমেইল পরিবর্তন করা যাবে না।": "The Super Admin's own email cannot be modified.",
  "কমপক্ষে ১টি অ্যাডমিন সেকশনের পাশে টিক মার্ক দিন।": "Please tick at least 1 admin section permission.",
  "নিশ্চিত করতে আবার 'নিশ্চিত মুছে ফেলুন?' বাটনে চাপ দিন।": "Tap 'Confirm Delete?' again to remove this admin access.",
  "দ্রুত কন্ট্রোল সুইচ": "Quick Control Switches",
  "হাব থেকে মেইনটেন্যান্স ও ডেইলি বোনাস টগল": "Toggle Maintenance & Daily Bonus from Hub",
  "ইউজার তথ্য, ব্যালেন্স যোগ ও Ban/Unban": "User info, balance credit & Ban/Unban",
  "গেম ক্যাটাগরি যোগ, এডিট ও অর্ডার": "Add, edit & reorder game categories",
  "ম্যাচ তৈরি, Room ID, রেজাল্ট ও রিফান্ড": "Create matches, Room ID, results & refunds",
  "1v1/2v2/4v4 প্রুফ রিভিউ ও পেমেন্ট": "1v1/2v2/4v4 proof review & payout",
  "চিটিং ও নিয়ম ভঙ্গের অভিযোগ সমাধান": "Resolve cheating & rule violation reports",
  "Create Match ও গেম রুলস এডিট": "Edit Create Match & game rules",
  "কাস্টম চ্যালেঞ্জ সিস্টেম On/Off": "Toggle Custom Challenges On/Off",
  "টিয়ার, বেট, উইন ও কমিশন % নিয়ন্ত্রণ": "Control tiers, bets, wins & commission %",
  "ডিপোজিট রিকোয়েস্ট Approve / Reject": "Approve / Reject deposit requests",
  "উইথড্র পেমেন্ট ও অটো রিফান্ড": "Withdraw payouts & auto refunds",
  "ডায়মন্ড ও শপ অর্ডার ডেলিভারি": "Diamond & shop order delivery",
  "bKash, Nagad, Rocket ও সময়সীমা": "bKash, Nagad, Rocket & schedule limits",
  "ডায়মন্ড প্যাক ও শপ প্রোডাক্ট": "Diamond packs & shop products",
  "লাইভ আয়-ব্যয় ও ব্রডকাস্ট মেসেজ": "Live stats & broadcast messages",
  "নোটিশ বার, পপআপ ও ব্যানার স্লাইডার": "Notice bar, popups & banner slider",
  "রেফার, ডেইলি বোনাস, স্পিন ও প্রোমো": "Refer, daily bonus, spin & promo codes",
  "চ্যাট লোগো পরিবর্তন ও মেসেজ ডিলিট": "Change chat logo & delete messages",
  "ডেইলি ও সাপ্তাহিক মিশন নিয়ন্ত্রণ": "Control daily & weekly quests",
  "হোম FAQ প্রশ্নোত্তর যোগ ও এডিট": "Add & edit home FAQ items",
  "টিউটোরিয়াল ও গাইড ম্যানেজমেন্ট": "Tutorial & guide management",
  "অফিসিয়াল সাপোর্ট চ্যানেল ও লিংক": "Official support channels & links",
  "নীতিমালা ও শর্তাবলী এডিটর": "Privacy policy & terms editor",
  "ABOUT → Developer Info কাস্টমাইজ": "Customize ABOUT → Developer Info",
  "অ্যাডমিন কন্ট্রোল (Full Control)": "Admin Control (Full Control)",
  "সর্বোচ্চ ক্ষমতা: সব সেকশন, পাসকোড ও যেকোনো অ্যাডমিন ইমেইল এডিট/ডিলিট": "Full Power: All sections, passcode & edit/delete any admin email",
  "👑 ফুল অ্যাডমিন কন্ট্রোল": "👑 Full Admin Control",
  "ফুল কন্ট্রোল সক্রিয়": "Full Control Active",
  "প্রাথমিক সুপার অ্যাডমিন (Root)": "Primary Super Admin (Root)",
  "প্রাথমিক সুপার অ্যাডমিন": "Primary Super Admin",
  "👑 ফুল অ্যাডমিন কন্ট্রোল (সকল পারমিশন)": "👑 Full Admin Control (All Permissions)",
  "⚠️ পাসওয়ার্ড সেট করা নেই": "⚠️ Password Not Set",
  "অ্যাডমিনের ইমেইল (Gmail)": "Admin Email (Gmail)",
  "অ্যাডমিন প্যানেল পাসওয়ার্ড *": "Admin Panel Password *",
  "কমপক্ষে ৪ অক্ষরের পাসওয়ার্ড দিন": "Enter password (min 4 characters)",
  "নতুন পাসওয়ার্ড (খালি রাখলে আগেরটি থাকবে)": "New password (leave blank to keep current)",
  "নতুন পাসওয়ার্ড দিন (কমপক্ষে ৪ অক্ষর)": "Enter new password (min 4 characters)",
  "দেখুন": "Show",
  "লুকান": "Hide",
  "এই পাসওয়ার্ড দিয়েই সে অ্যাডমিন প্যানেলে লগইন করতে পারবে।": "They will use this password to log in to the Admin Panel.",
  "নতুন পাসওয়ার্ড দিলে সেভ হবে; খালি রাখলে আগের পাসকোডই বহাল থাকবে।": "Enter a new password to update, or leave blank to keep existing passcode.",
  "পাসওয়ার্ড পরিবর্তন করতে চাইলে নতুন লিখুন; আগেরটি রাখতে খালি রাখুন।": "Enter a new password to update, or leave blank to keep current.",
  "এই ইমেইলের জন্য এখনো পাসওয়ার্ড সেট করা নেই—নতুন পাসওয়ার্ড সেট করুন।": "No password is set for this email yet — please set a new password.",
  "নিরাপত্তার জন্য অ্যাডমিন পাসওয়ার্ড দিন।": "Enter your Admin password for security.",
  "অ্যাডমিন পাসওয়ার্ড লিখুন": "Enter Admin Password",
  "ভুল পাসওয়ার্ড / পাসকোড!": "Incorrect password / passcode!",
  "এই অ্যাকাউন্টের জন্য এখনো অ্যাডমিন পাসওয়ার্ড সেট করা হয়নি।": "No admin password has been set for this account yet.",
  "আপনার অ্যাডমিন পাসওয়ার্ড পরিবর্তন করা হয়েছে—নতুন পাসওয়ার্ড দিয়ে লগইন করুন।": "Your admin password was updated — please log in with the new password.",
  "শুধুমাত্র অনুমোদিত অ্যাডমিন অ্যাকাউন্টের জন্য।": "Restricted to authorized admin accounts.",
  "এই অ্যাডমিন প্যানেলটি শুধুমাত্র অনুমোদিত অ্যাডমিন অ্যাকাউন্টের জন্য সংরক্ষিত।": "This Admin Panel is restricted to authorized admin accounts only.",
  "শুধুমাত্র ফুল কন্ট্রোল বা সুপার অ্যাডমিন পাসকোড পরিবর্তন করতে পারবেন।": "Only Full Control or Super Admins can change the passcode.",
  "শুধুমাত্র ফুল কন্ট্রোল বা সুপার অ্যাডমিন এই পেজটি ব্যবহার করতে পারবেন।": "Only Full Control or Super Admins can access this page.",
  "আপনার নিজস্ব অ্যাডমিন অ্যাকাউন্টে প্রবেশের নতুন পাসওয়ার্ড সেট করুন।": "Set a new password for logging into your Admin account.",
  "নতুন পাসওয়ার্ড / পাসকোড (কমপক্ষে ৪ অক্ষর)": "New Password / Passcode (min 4 chars)",
  "নতুন পাসওয়ার্ড লিখুন": "Enter new password",
  "পাসওয়ার্ড কমপক্ষে ৪ থেকে সর্বোচ্চ ৩২ অক্ষরের দিন।": "Password must be between 4 and 32 characters.",
  "অ্যাডমিন পাসওয়ার্ড ৪ থেকে ৩২ অক্ষরের মধ্যে দিন।": "Admin password must be 4 to 32 characters.",
  "অ্যাডমিন প্যানেল লগইনের জন্য একটি পাসওয়ার্ড সেট করুন (কমপক্ষে ৪ অক্ষর)।": "Please set an Admin Panel login password (min 4 characters).",
  "নিজের অ্যাডমিন কন্ট্রোল সরালে আর কোনো ফুল-কন্ট্রোল অ্যাডমিন থাকবে না—আগে অন্য কাউকে Admin Control দিন।": "Removing your own Admin Control leaves no full-control admin — grant Admin Control to someone else first.",
  "নিজের অ্যাক্সেস বন্ধ করলে আর কোনো ফুল-কন্ট্রোল অ্যাডমিন থাকবে না—আগে অন্য কাউকে Admin Control দিন।": "Pausing your own access leaves no full-control admin — grant Admin Control to someone else first.",
  "নিজের ইমেইল মুছলে আর কোনো ফুল-কন্ট্রোল অ্যাডমিন থাকবে না—আগে অন্য কাউকে Admin Control দিন।": "Deleting your own email leaves no full-control admin — grant Admin Control to someone else first.",
  "নিজের অ্যাক্সেস বন্ধ করলে আর কোনো ফুল-কন্ট্রোল অ্যাডমিন থাকবে না।": "Pausing your own access would leave no full-control admin.",
  "এখনো কোনো অ্যাডমিন ইমেইল যুক্ত করা হয়নি। উপরে ইমেইল, পাসওয়ার্ড ও পারমিশন টিক দিয়ে সেভ করুন।": "No admin emails added yet. Enter an email, password & permissions above to save.",
  "ম্যাচের অপশন": "Match options",
  "চ্যাট পোল তৈরি, লোগো ও মেসেজ নিয়ন্ত্রণ": "Create chat polls, manage logo & messages",
  "কমিউনিটি চ্যাট ও পোল": "Community Chat & Polls",
  "অ্যাডমিন পোল তৈরি ও চ্যাট লোগো নিয়ন্ত্রণ করুন": "Create admin polls & manage chat logo",
  "পোল তৈরি ও চ্যাট লোগো": "Create polls & chat logo",
  "📊 কমিউনিটি চ্যাট পোল (Admin Only)": "📊 Community Chat Polls (Admin Only)",
  "শুধুমাত্র অ্যাডমিন এখান থেকে কমিউনিটি চ্যাটে পোল প্রকাশ, ভোট বন্ধ/চালু এবং ডিলিট করতে পারবেন। ইউজাররা চ্যাটের উপরে লাইভ ভোট দিতে পারবেন।": "Only Admins can publish, open/close, and delete polls in Community Chat. Players can vote live above the chat feed.",
  "পোলের প্রশ্ন / বিষয় *": "Poll Question / Topic *",
  "যেমন: আগামীকাল কোন মোডের টুর্নামেন্ট চান?": "e.g., Which tournament mode do you want tomorrow?",
  "ভোটের অপশন (সর্বনিম্ন ২টি, সর্বোচ্চ ৬টি)": "Poll Options (min 2, max 6)",
  "+ অপশন যোগ করুন": "+ Add Option",
  "পোল পাবলিশ করুন": "Publish Poll",
  "পোল তালিকা লোড হচ্ছে...": "Loading polls list...",
  "এখনো কোনো কমিউনিটি পোল তৈরি করা হয়নি।": "No community polls have been created yet.",
  "পোলের প্রশ্ন কমপক্ষে ৩ অক্ষরের দিন।": "Poll question must be at least 3 characters.",
  "কমপক্ষে ২টি সঠিক ভোটের অপশন দিন।": "Please enter at least 2 valid poll options.",
  "সর্বোচ্চ ৬টি অপশন দেওয়া যাবে।": "Maximum 6 options are allowed.",
  "নতুন পোল কমিউনিটি চ্যাটে পাবলিশ হয়েছে!": "New poll published to Community Chat!",
  "ভোট বন্ধ করুন": "Close Voting",
  "পুনরায় চালু করুন": "Reopen Voting",
  "নিশ্চিত ডিলিট?": "Confirm Delete?",
  "পোলে ভোট গ্রহণ পুনরায় চালু হয়েছে!": "Poll voting reopened!",
  "পোলের ভোট গ্রহণ বন্ধ করা হয়েছে।": "Poll voting closed.",
  "পোলটি ডিলিট করা হয়েছে!": "Poll deleted!",
  "পোল লোড করতে সমস্যা হয়েছে।": "Failed to load polls.",
  "📊 কমিউনিটি পোল": "📊 Community Poll",
  "📊 পোল": "📊 Poll",
  "ভোট বন্ধ": "Voting Closed",
  "দেখুন ▼": "Show ▼",
  "লুকান ▲": "Hide ▲",
  "অ্যাডমিন ভোট গ্রহণ বন্ধ করেছেন": "Admin closed voting for this poll",
  "ভোট দেওয়া হয়েছে (চাইলে অন্য অপশনে পরিবর্তন করতে পারেন)": "Voted (tap another option to change your vote)",
  "পছন্দের অপশনে ট্যাপ করে ভোট দিন": "Tap an option to cast your vote",
  "ব্যান করা অ্যাকাউন্ট থেকে ভোট দেওয়া যাবে না।": "Banned accounts cannot vote in polls.",
  "পোলটি পাওয়া যায়নি বা মুছে ফেলা হয়েছে।": "Poll not found or has been removed.",
  "এই পোলে ভোট গ্রহণ বন্ধ করা হয়েছে।": "Voting is closed for this poll.",
  "সঠিক অপশন সিলেক্ট করুন।": "Please select a valid option.",
  "🔒 নিজের অ্যাক্সেস (ডিলিট/বন্ধ সুরক্ষিত)": "🔒 Own Access (Delete/Pause Protected)",
  "নিরাপত্তার কারণে নিজের অ্যাডমিন অ্যাক্সেস বন্ধ বা অ্যাডমিন কন্ট্রোল সরানো যাবে না।": "For security reasons, you cannot pause your own access or remove your own Admin Control.",
  "নিরাপত্তার কারণে নিজের অ্যাডমিন অ্যাক্সেস নিজে বন্ধ করা যাবে না।": "For security reasons, you cannot pause your own Admin access.",
  "নিরাপত্তার কারণে নিজের অ্যাডমিন অ্যাক্সেস নিজে ডিলিট করা যাবে না।": "For security reasons, you cannot delete your own Admin access.",
  "ম্যাচ বাতিল হওয়ায় এন্ট্রি ফি রিফান্ড": "Entry fee refund due to match cancellation",
  "সঠিক Room ID ও Password দিন।": "Please enter valid Room ID & Password.",
  "ম্যাচটি ইতিমধ্যে বাতিল হয়ে গেছে।": "This match has already been cancelled."
};

const EN_TO_BN = {
  // Header, Profile & Nav labels that appear in English inside index.html/app.js
  "Install App": "অ্যাপ ইনস্টল",
  "Admin": "অ্যাডমিন",
  "Admin Panel": "অ্যাডমিন প্যানেল",
  "Edit Info": "তথ্য এডিট",
  "Change Password": "পাসওয়ার্ড পরিবর্তন",
  "Change Cover": "কভার বদলান",
  "Log out": "লগআউট",
  "Matches": "ম্যাচ",
  "Wins": "জয়",
  "Balance": "ব্যালেন্স",
  "PROMO CODE": "প্রোমো কোড",
  "COMMUNITY": "কমিউনিটি",
  "HELP": "সহায়তা",
  "ABOUT": "অ্যাপ সম্পর্কে",
  "Refer & Earn": "রেফার ও আয়",
  "Top Players": "টপ প্লেয়ার",
  "Community Chat": "কমিউনিটি চ্যাট",
  "AI Support": "AI সাপোর্ট",
  "Support": "সাপোর্ট",
  "Rules": "নিয়মাবলী",
  "Developer Info": "ডেভেলপার তথ্য",
  "Privacy Policy": "গোপনীয়তা নীতি",
  "Privacy Policy & Rules": "প্রাইভেসি পলিসি ও নিয়মাবলী",
  "FULL GUIDE": "সম্পূর্ণ গাইড",
  "Others": "অন্যান্য",
  "Top Up": "টপ-আপ",
  "Shop": "শপ",
  "Buy Diamonds": "ডায়মন্ড কিনুন",
  "Browse Products": "প্রোডাক্ট দেখুন",
  "All": "সব",
  "Upcoming": "আপকামিং",
  "Live": "লাইভ",
  "Completed": "সম্পন্ন",
  "Monthly": "মাসিক",
  "Lifetime": "লাইফটাইম",
  "Rankings": "র‌্যাঙ্কিং",
  "Ranked by total prize money won": "মোট জেতা প্রাইজ মানি অনুযায়ী তালিকা",
  "Match Details": "ম্যাচ বিস্তারিত",
  "Refer Info": "রেফার তথ্য",
  "Leaderboard": "লিডারবোর্ড",
  "Game rules and regulations": "গেম খেলার নিয়ম ও নীতিমালা",
  "Created": "তৈরীকৃত",
  "Joined": "জয়েনকৃত",
  "First Name": "নামের প্রথম অংশ",
  "Last Name": "নামের শেষ অংশ",
  "First name": "প্রথম নাম",
  "Last name": "শেষ নাম",
  "Display Name": "প্রদর্শিত নাম",
  "Username": "ইউজারনেম",
  "Username (Unique)": "ইউজারনেম (ইউনিক)",
  "Username (@)": "ইউজারনেম (@)",
  "Email": "ইমেইল",
  "Enter your email": "আপনার ইমেইল লিখুন",
  "Password": "পাসওয়ার্ড",
  "At least 6 characters": "কমপক্ষে ৬ অক্ষর",
  "Confirm Password": "কনফার্ম পাসওয়ার্ড",
  "Re-enter password": "পাসওয়ার্ড পুনরায় লিখুন",
  "Referral Code (Optional)": "রেফার কোড (ঐচ্ছিক)",
  "Enter referral code if you have one": "থাকলে রেফার কোড লিখুন",
  "Continue with Google": "Google দিয়ে এগিয়ে যান",
  "Or register with Email": "অথবা ইমেইল দিয়ে রেজিস্টার করুন",
  "Create New Account": "নতুন অ্যাকাউন্ট খুলুন",
  "Create Account": "অ্যাকাউন্ট তৈরি করুন",
  "Login": "লগইন",
  "Register": "রেজিস্টার",
  "Reset Password": "পাসওয়ার্ড রিসেট",
  "Checking username...": "ইউজারনেম যাচাই হচ্ছে...",
  "Creating Account...": "অ্যাকাউন্ট তৈরি হচ্ছে...",
  "Free Fire ID Name": "Free Fire ID নাম",
  "Free Fire Game UID": "Free Fire গেম UID",
  "Personal": "পার্সোনাল",
  "Agent": "এজেন্ট",
  "BooyahDesk Admin Panel": "BooyahDesk অ্যাডমিন প্যানেল",
  "LIVE": "লাইভ",
  "FREE": "ফ্রি",
  "Please enter your first name.": "অনুগ্রহ করে নামের প্রথম অংশ লিখুন।",
  "Please enter your last name.": "অনুগ্রহ করে নামের শেষ অংশ লিখুন।",
  "Please enter your email address.": "অনুগ্রহ করে ইমেইল ঠিকানা লিখুন।",
  "Please enter a username.": "অনুগ্রহ করে একটি ইউজারনেম লিখুন।",
  "Username must be 3 to 32 characters long.": "ইউজারনেম কমপক্ষে ৩ থেকে সর্বোচ্চ ৩২ অক্ষরের হতে হবে।",
  "Username can only use English letters (a-z), numbers (0-9), underscore (_), and hyphen (-).": "ইউজারনেমে শুধু ইংরেজি অক্ষর (a-z), সংখ্যা (0-9), _ এবং - ব্যবহার করা যাবে।",
  "This username is already taken. Please choose another username.": "এই ইউজারনেমটি ইতিমধ্যেই অন্য কেউ ব্যবহার করছে। অনুগ্রহ করে অন্য একটি ইউজারনেম দিন।",
  "Password must be at least 6 characters long.": "পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।",
  "Passwords do not match. Please check Confirm Password.": "পাসওয়ার্ড দুটি মেলেনি। কনফার্ম পাসওয়ার্ড চেক করুন।",
  "Account created! You are now logged in automatically.": "অ্যাকাউন্ট তৈরি হয়েছে! আপনি স্বয়ংক্রিয়ভাবে লগইন হয়ে গেছেন।",
  "Registration failed. Please try again.": "রেজিস্ট্রেশন সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।",
  "Too many attempts in a short time. Please wait a few minutes and try again.": "অনেকবার ভুল বা অতিরিক্ত চেষ্টা করা হয়েছে! নিরাপত্তার কারণে সাময়িকভাবে ব্লক করা হয়েছে—কিছুক্ষণ পর আবার চেষ্টা করুন।",
  "This email is already registered. Please log in instead.": "এই ইমেইল দিয়ে আগেই অ্যাকাউন্ট খোলা আছে। অনুগ্রহ করে লগইন করুন।",
  "Please enter a valid email address.": "ইমেইল ঠিকানাটি সঠিক নয়। অনুগ্রহ করে একটি সঠিক ইমেইল লিখুন।",
  "Password is too weak. Please use at least 6 characters.": "পাসওয়ার্ডটি দুর্বল। কমপক্ষে ৬ অক্ষরের শক্তিশালী পাসওয়ার্ড দিন।",
  "Ludo": "লুডু",
  "1v1 Real-Time Cash Match": "১v১ রিয়েল-টাইম ক্যাশ ম্যাচ",
  "Ludo Game": "লুডু গেম",
  "Exit / Back": "বাহির / ফিরুন",
  "Reconnecting...": "পুনরায় সংযুক্ত হচ্ছে...",
  "Leave": "ছেড়ে দিন",
  "Admin Access": "অ্যাডমিন অ্যাক্সেস",
  "ACTIVE": "সক্রিয়",
  "PAUSED": "বন্ধ",
  "অ্যাপ লোগো, রেফার, স্পিন, প্রোমো, পাসকোড": "App Logo, Refer, Spin, Promo, Passcode",
  "অ্যাপ লোগো, রেফার, ডেইলি বোনাস, স্পিন": "App Logo, Refer, Daily Bonus, Spin",
  "অ্যাপ লোগো, রেফার, ডেইলি বোনাস, স্পিন ও প্রোমো": "App Logo, Refer, Daily Bonus, Spin & Promo",
  "অ্যাপের লোগো পরিবর্তন": "Change App Logo",
  "নতুন লোগো আপলোড, ক্রপ ও প্রিভিউ সেট করুন": "Upload, crop & preview a new app logo",
  "কাস্টম লোগো চালু আছে · হোম, Matches, Leaderboard ও Wallet": "Custom logo active · Home, Matches, Leaderboard & Wallet",
  "ডিফল্ট লোগো চালু আছে · হোম, Matches, Leaderboard ও Wallet": "Default logo active · Home, Matches, Leaderboard & Wallet",
  "নতুন লোগো আপলোড বা ছবির URL দিয়ে হাত দিয়ে টেনে ও জুম করে ফ্রেমে বসান। সেভ করলে Home, Matches, Leaderboard এবং Wallet-এর উপরের বারে নতুন লোগো দেখা যাবে।": "Upload a new logo or paste an image URL, then drag & zoom to fit the frame. Saving updates the logo across Home, Matches, Leaderboard, and Wallet top bars.",
  "গ্যালারি / ফাইল থেকে ছবি নিন": "Choose from Gallery / File",
  "ডিফল্ট লোগো": "Default Logo",
  "অথবা ছবির URL দিন (ঐচ্ছিক)": "Or paste Image URL (Optional)",
  "উপর থেকে নতুন লোগো সিলেক্ট করলে এখানে টেনে ও জুম করে এডজাস্ট করতে পারবেন": "Select a new logo above to drag and zoom it inside this frame",
  "মাঝে আনুন": "Center",
  "হেডার প্রিভিউ": "Header Preview",
  "Matches, Leaderboard ও Wallet-এ যেমন দেখাবে": "How it appears on Matches, Leaderboard & Wallet",
  "লোগো সেভ করুন": "Save App Logo",
  "অ্যাপের লোগো সেভ হয়েছে!": "App logo saved successfully!",
  "ডিফল্ট অ্যাপ লোগো চালু হয়েছে!": "Default app logo restored!",
  "ছবি লোড হয়েছে! আঙুল দিয়ে টেনে ও জুম করে ফ্রেমে বসান।": "Image loaded! Drag and zoom to position it in the frame."
};

// Dynamic Pattern Translators (Bangla -> English)
const BN_TO_EN_PATTERNS = [
  [/^আজকের ম্যাচ \((.+)\)$/s, "Today's Matches ($1)"],
  [/^আগামীকালের ম্যাচ \((.+)\)$/s, "Tomorrow's Matches ($1)"],
  [/^ম্যাচের সময়সূচি \((.+)\)$/s, "Match Schedule ($1)"],
  [/^বাকি স্লট \((\d+)\)$/, "Slots Left ($1)"],
  [/^প্লেয়ার তালিকা \((\d+) জন\)$/, "Player List ($1 Players)"],
  [/^প্লেয়ার (\d+) Free Fire আইডির নাম \(IGN\)$/, "Player $1 Free Fire ID Name"],
  [/^প্লেয়ার (\d+)-এর Free Fire ID নাম লিখুন$/, "Enter Player $1 Free Fire ID Name"],
  [/^প্লেয়ার তালিকা: (.*)$/, "Player List: $1"],
  [/^স্লট তালিকা \((\d+)\/(\d+)\)$/, "Slot List ($1/$2)"],
  [/^স্লট #(\S+) · (.+)$/, "Slot #$1 · $2"],
  [/^স্লট #(\S+) নিশ্চিত ✓$/, "Slot #$1 Confirmed ✓"],
  [/^সফলভাবে স্লট #(\S+)-এ জয়েন হয়েছে!$/, "Successfully joined Slot #$1!"],
  [/^জয়েন করেছেন \((?:স্লট|Slot) #(\S+)\) · Room ID দেখুন$/, "Joined (Slot #$1) · View Room ID"],
  [/^জয়েন করুন \((.+)\)$/, "Join ($1)"],
  [/^জয়েন: (.+)$/, "Join: $1"],
  [/^কনফার্ম জয়েন \((.+)\)$/, "Confirm Join ($1)"],
  [/^কনফার্ম একসেপ্ট \((.+?) কাটবে\)$/, "Confirm Accept (Deducts $1)"],
  [/^বাতিল ও রিফান্ড \((.+)\)$/, "Cancel & Refund ($1)"],
  [/^রিফান্ড \((.+)\)$/, "Refund ($1)"],
  [/^"(.+)"-এর সময় শেষ হওয়ায় ডিলিট হয়েছে এবং (.+) ওয়ালেটে রিফান্ড করা হয়েছে!$/, "\"$1\" expired, removed, and $2 refunded to your wallet!"],
  [/^একসেপ্ট করুন \(এন্ট্রি ফি (.+)\)$/, "Accept (Entry Fee $1)"],
  [/^লগইন করে একসেপ্ট করুন$/, "Log in to Accept"],
  [/^চ্যালেঞ্জ একসেপ্ট: (.+)$/, "Accept Challenge: $1"],
  [/^💬 (.+) — প্রাইভেট চ্যাট$/, "💬 $1 — Private Chat"],
  [/^ভয়েস মেসেজ \((\d+) সেকেন্ড\)$/, "Voice Message ($1 sec)"],
  [/^মোট এন্ট্রি ফি:$/, "Total Entry Fee:"],
  [/^আপনার মোট ব্যালেন্স:$/, "Your Total Balance:"],
  [/^আপনার ব্যালেন্স: (.+)$/, "Your Balance: $1"],
  [/^সর্বনিম্ন ডিপোজিট (.+) · সর্বোচ্চ (.+)$/, "Min Deposit $1 · Max $2"],
  [/^সর্বনিম্ন উইথড্র (.+) · সর্বোচ্চ (.+) · শুধু Winning Balance থেকে$/, "Min Withdraw $1 · Max $2 · From Winning Balance only"],
  [/^ডিপোজিট \((.+)\) · (.+)$/, "Deposit ($1) · $2"],
  [/^উইথড্র \((.+)\)$/, "Withdraw ($1)"],
  [/^অর্ডার করুন: (.+)$/, "Order: $1"],
  [/^ফলাফল: (.+)$/, "Results: $1"],
  [/^ম্যাচটি শুরু হতে (.+) বাকি$/, "Starts in $1"],
  [/^আর মাত্র (\d+) মিনিট!?$/, "Only $1 min left!"],
  [/^(\d+) মিনিট$/, "$1 min"],
  [/^(\d+)h বাকি$/, "$1h left"],
  [/^(\d+) ঘণ্টা পর আবার চেষ্টা করুন$/, "Try again in $1 hours"],
  [/^(\d+) সেকেন্ড$/, "$1 sec"],
  [/^(\d+) টি ম্যাচ \((\d+) সক্রিয়\)$/, "$1 Matches ($2 Active)"],
  [/^(\d+) জন$/, "$1 Players"],
  [/^(\d+) বার$/, "$1 times"],
  [/^প্রতি কিল ৳(\d+)$/, "Per Kill ৳$1"],
  [/^ম্যাচ:$/, "Match:"],
  [/^· আপনার স্লট:$/, "· Your Slot:"],
  [/^মোড:$/, "Mode:"],
  [/^· ম্যাপ:$/, "· Map:"],
  [/^· এন্ট্রি ফি:$/, "· Entry Fee:"],
  [/^অপেক্ষমাণ$/, "Pending"],
  [/^অনুমোদিত$/, "Approved"],
  [/^রিজেক্টেড$/, "Rejected"],
  [/^সম্পন্ন$/, "Completed"],
  [/^বাতিল$/, "Cancelled"],
  [/^ফি ([\d.]+)%$/, "Fee $1%"],
  [/^প্রতিপক্ষ পাওয়া গেছে! ৳(\d+) বেট কেটে বোর্ড চালু হচ্ছে\.\.\.$/, "Opponent found! Deducting ৳$1 bet and starting board..."],
  [/^এখন Leave করলে আপনি হেরে যাবেন, আপনার বেট ৳(\d+) কাটা থাকবে এবং প্রতিপক্ষ বিজয়ী হবে।$/, "Leaving now forfeits the match, keeps your ৳$1 bet deducted, and awards the win to your opponent."],
  [/^(\d+)টি সক্রিয় ইমেইল · মোট (\d+)টি$/, "$1 active emails · $2 total"],
  [/^(\d+)টি অনুমোদিত সেকশন$/, "$1 Granted Sections"],
  [/^মোট (\d+)টি · সক্রিয় (\d+)টি$/, "$1 total · $2 active"],
  [/^(\d+) \/ (\d+) সিলেক্টেড$/, "$1 / $2 selected"],
  [/^অ্যাক্সেস এডিট: (.+)$/, "Edit Access: $1"],
  [/^(.+)-এর অ্যাক্সেস আপডেট হয়েছে!$/, "Updated admin access for $1!"],
  [/^(.+)-কে অ্যাডমিন অ্যাক্সেস দেওয়া হয়েছে!$/, "Granted admin access to $1!"],
  [/^(.+)-এর অ্যাক্সেস চালু করা হয়েছে।$/, "Activated admin access for $1."],
  [/^(.+)-এর অ্যাক্সেস বন্ধ করা হয়েছে।$/, "Paused admin access for $1."],
  [/^(.+)-এর অ্যাডমিন অ্যাক্সেস সম্পূর্ণ মুছে ফেলা হয়েছে!$/, "Completely removed admin access for $1!"],
  [/^(.+)-কে পাসওয়ার্ডসহ অ্যাডমিন অ্যাক্সেস দেওয়া হয়েছে!$/, "Granted admin access with password to $1!"]
];

// Clean inline word/fragment replacements inside longer Bangla sentences when not matched whole
const BN_INLINE_TOKENS = [
  ["(পুরো স্লট · Solo)", "(Full Slot · Solo)"],
  ["(পুরো স্লট · Duo)", "(Full Slot · Duo)"],
  ["(পুরো স্লট · Squad)", "(Full Slot · Squad)"],
  ["(অর্ধেক ফি · Solo)", "(Half Fee · Solo)"],
  ["(১/৪ অংশ ফি · Solo)", "(1/4 Fee · Solo)"],
  ["অর্ডার করুন", "Order Now"],
  ["জয়েন করুন", "Join Now"],
  ["প্রোফাইল দেখুন", "View Profile"],
  ["লগইন করুন", "Log In"],
  ["সাইন-ইন করুন", "Sign In"],
  ["রিডিম করুন", "Redeem"],
  ["সেভ করুন", "Save"],
  ["কপি করুন", "Copy"],
  ["বিস্তারিত দেখুন", "View Details"],
  ["অপেক্ষমাণ", "Pending"],
  ["অনুমোদিত", "Approved"],
  ["রিজেক্টেড", "Rejected"],
  ["সম্পন্ন", "Completed"],
  ["মিনিট আগে", "min ago"],
  ["ঘণ্টা আগে", "hours ago"],
  ["দিন আগে", "days ago"],
  ["জিতেছেন!", "won!"],
  ["কিল", "Kills"],
  ["উইন্স", "Wins"],
  ["ব্যালেন্স", "Balance"]
];

export function translateText(rawText, targetLang = currentLang) {
  const str = String(rawText ?? "");
  if (!str) return str;

  const lead = (str.match(/^\s*/) || [""])[0];
  const trail = (str.match(/\s*$/) || [""])[0];
  const core = str.slice(lead.length, str.length - trail.length);
  if (!core) return str;

  if (targetLang === "en") {
    // Convert Bengali digits first for numeric consistency in lookup & output
    const normalizedCore = bnDigitsToEn(core);

    if (BN_TO_EN[core]) return lead + BN_TO_EN[core] + trail;
    if (BN_TO_EN[normalizedCore]) return lead + BN_TO_EN[normalizedCore] + trail;

    // Special exact mixed UI strings that have Bangla when EN mode is active
    if (core === "Create / তৈরী") return lead + "Create Match" + trail;
    if (core === "Top Up — ডায়মন্ড শপ") return lead + "Top Up — Diamond Shop" + trail;
    if (core === "Shop — গেমিং প্রোডাক্ট") return lead + "Shop — Gaming Products" + trail;

    for (const [regex, replacement] of BN_TO_EN_PATTERNS) {
      if (regex.test(normalizedCore)) {
        return lead + normalizedCore.replace(regex, replacement) + trail;
      }
    }

    // Fallback inline replacements if text still contains Bengali
    if (/[\u0980-\u09FF]/.test(normalizedCore)) {
      let out = normalizedCore;
      for (const [bnFrag, enFrag] of BN_INLINE_TOKENS) {
        const normFrag = bnDigitsToEn(bnFrag);
        if (out.includes(bnFrag)) out = out.split(bnFrag).join(enFrag);
        if (normFrag !== bnFrag && out.includes(normFrag)) out = out.split(normFrag).join(enFrag);
      }
      return lead + out + trail;
    }

    return lead + normalizedCore + trail;
  }

  // Target language: Bangla ('bn')
  if (EN_TO_BN[core]) {
    return lead + EN_TO_BN[core] + trail;
  }
  return str;
}

// ============================================================================
// Safe DOM Subtree Translation Engine (Zero flickering & preserves inputs)
// ============================================================================
const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "SVG", "PATH", "CIRCLE", "RECT", "LINE", "POLYGON", "DEFS", "LINEARGRADIENT", "RADIALGRADIENT", "STOP", "POLYLINE", "TEXTAREA", "CODE", "PRE"]);
const SKIP_SELECTORS = [
  "#profileLangSwitch",
  "[data-i18n-skip='true']",
  "#profileDisplayName",
  "#profileUsernameLine",
  "#profileEmailMetaLine",
  "#depositAdminNumber",
  ".pay-number",
  ".room-cred-val",
  ".chat-msg-text",
  ".lb-podium-name",
  ".lb-row-name",
  ".ludo-corner-uname",
  ".ludo-home-brand-name"
];

let _applyingDomLang = false;
let _langObserver = null;
let _queuedLangRefresh = false;

function shouldSkipElement(el) {
  if (!el || el.nodeType !== 1) return false;
  if (SKIP_TAGS.has(el.tagName)) return true;
  if (el.hasAttribute("data-i18n-skip")) return true;
  for (const sel of SKIP_SELECTORS) {
    if (el.matches && el.matches(sel)) return true;
  }
  return false;
}

export function applyDomLanguage(root = document.body, targetLang = currentLang) {
  if (!root || typeof document === "undefined") return;
  _applyingLangGuard(() => {
    walkElement(root, targetLang);
  });
}

function _applyingLangGuard(fn) {
  const prev = _applyingDomLang;
  _applyingDomLang = true;
  try {
    fn();
  } finally {
    _applyingDomLang = prev;
  }
}

function walkElement(el, targetLang) {
  if (!el || shouldSkipElement(el)) return;

  // Translate element attributes (placeholder, title, aria-label)
  if (el.nodeType === 1 && typeof el.getAttribute === "function") {
    if ("placeholder" in el) {
      const curPh = el.getAttribute("placeholder");
      if (curPh) {
        if (el.dataset.i18nOrigPh === undefined || curPh !== el.dataset.i18nLastAppliedPh) {
          el.dataset.i18nOrigPh = curPh;
        }
        const translatedPh = translateText(el.dataset.i18nOrigPh, targetLang);
        el.dataset.i18nLastAppliedPh = translatedPh;
        if (curPh !== translatedPh) {
          el.setAttribute("placeholder", translatedPh);
        }
      }
    }

    const curTitle = el.getAttribute("title");
    if (curTitle) {
      if (el.dataset.i18nOrigTitle === undefined || curTitle !== el.dataset.i18nLastAppliedTitle) {
        el.dataset.i18nOrigTitle = curTitle;
      }
      const translatedTitle = translateText(el.dataset.i18nOrigTitle, targetLang);
      el.dataset.i18nLastAppliedTitle = translatedTitle;
      if (curTitle !== translatedTitle) el.setAttribute("title", translatedTitle);
    }

    const curAria = el.getAttribute("aria-label");
    if (curAria) {
      if (el.dataset.i18nOrigAria === undefined || curAria !== el.dataset.i18nLastAppliedAria) {
        el.dataset.i18nOrigAria = curAria;
      }
      const translatedAria = translateText(el.dataset.i18nOrigAria, targetLang);
      el.dataset.i18nLastAppliedAria = translatedAria;
      if (curAria !== translatedAria) el.setAttribute("aria-label", translatedAria);
    }
  }

  const children = el.childNodes;
  for (let i = 0; i < children.length; i++) {
    const node = children[i];
    if (node.nodeType === 3) {
      const val = node.nodeValue || "";
      if (!val.trim()) continue;
      if (node._i18nSourceText === undefined) {
        node._i18nSourceText = val;
      }
      const nextVal = translateText(node._i18nSourceText, targetLang);
      if (node.nodeValue !== nextVal) {
        node.nodeValue = nextVal;
      }
    } else if (node.nodeType === 1) {
      walkElement(node, targetLang);
    }
  }
}

export function syncLangSwitchButtons() {
  const btns = document.querySelectorAll("#profileLangSwitch [data-set-lang]");
  btns.forEach((btn) => {
    const isActive = btn.dataset.setLang === currentLang;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-pressed", isActive ? "true" : "false");
  });
}

export function setAppLang(lang, { applyNow = true } = {}) {
  const next = lang === "en" ? "en" : "bn";
  currentLang = next;
  try {
    localStorage.setItem(LANG_STORAGE_KEY, next);
  } catch {
    // Ignore storage quota issues
  }
  if (typeof document !== "undefined") {
    document.documentElement.lang = next;
    syncLangSwitchButtons();
    if (applyNow && document.body) {
      applyDomLanguage(document.body, next);
    }
  }
  return next;
}

export function startLanguageObserver() {
  if (typeof MutationObserver === "undefined" || typeof document === "undefined" || !document.body) return;
  if (_langObserver) return;

  _langObserver = new MutationObserver((mutations) => {
    if (_applyingDomLang || !mutations.length) return;
    if (_queuedLangRefresh) return;
    _queuedLangRefresh = true;
    queueMicrotask(() => {
      _queuedLangRefresh = false;
      applyDomLanguage(document.body, currentLang);
    });
  });

  _langObserver.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true
  });
}
