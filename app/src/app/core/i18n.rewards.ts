/** Strings for the recharge chart, 4-hour shift pass, Refer & Earn, partner coupons, VIP and web notifications. */
export const REWARDS: Record<string, { en: string; bn: string }> = {
  // ---- passes ----
  'pass.name.SHIFT4': { en: '4-Hour Shift Pass', bn: '৪ ঘণ্টার শিফট পাস' },
  'pass.name.DAY': { en: '24-Hour Pass', bn: '২৪ ঘণ্টার পাস' },
  'pass.name.WEEK': { en: '7-Day Pass', bn: '৭ দিনের পাস' },
  'pass.name.MONTH': { en: '30-Day Pass', bn: '৩০ দিনের পাস' },
  'pass.short.SHIFT4': { en: '4 hr', bn: '৪ ঘণ্টা' },
  'pass.short.DAY': { en: 'day', bn: 'দিন' },
  'pass.short.WEEK': { en: 'week', bn: 'সপ্তাহ' },
  'pass.short.MONTH': { en: 'month', bn: 'মাস' },
  'pass.sheetHint': { en: 'Longer passes save more', bn: 'লম্বা পাসে বেশি সাশ্রয়' },
  'pass.shiftRule': {
    en: 'The 4 hours start when you go online. A trip in progress always finishes.',
    bn: 'অনলাইন হলেই ৪ ঘণ্টা শুরু হবে। চলতি ট্রিপ সবসময় শেষ করতে পারবেন।',
  },
  'pass.shiftReady': { en: '{n} × 4-hour shift ready: starts when you go online', bn: '{n}টি ৪ ঘণ্টার শিফট তৈরি: অনলাইন হলেই শুরু' },
  'pass.shiftBanked': { en: '{n} × 4-hour shift saved for later', bn: '{n}টি ৪ ঘণ্টার শিফট পরের জন্য রাখা আছে' },

  // ---- refer & earn ----
  'menu.refer': { en: 'Refer & Earn', bn: 'রেফার করে আয় করুন' },
  'refer.title': { en: 'Refer & Earn', bn: 'রেফার করে আয় করুন' },
  'refer.codeField': { en: "Friend's referral code (optional)", bn: 'বন্ধুর রেফারেল কোড (ঐচ্ছিক)' },
  'refer.codePh': { en: 'e.g. K7M2QX', bn: 'যেমন K7M2QX' },
  'refer.yourCode': { en: 'Your referral code', bn: 'আপনার রেফারেল কোড' },
  'refer.copy': { en: 'Copy', bn: 'কপি' },
  'refer.share': { en: 'Share', bn: 'শেয়ার' },
  'refer.copied': { en: 'Code copied', bn: 'কোড কপি হয়েছে' },
  'refer.howDriver': {
    en: 'Ask driver friends to enter your code when they sign up in OfferGari.',
    bn: 'ড্রাইভার বন্ধুদের বলুন OfferGari-তে সাইন আপের সময় আপনার কোড দিতে।',
  },
  'refer.howRider': {
    en: 'Ask friends to enter your code when they sign up as a passenger.',
    bn: 'বন্ধুদের বলুন যাত্রী হিসেবে সাইন আপের সময় আপনার কোড দিতে।',
  },
  'refer.ruleD1': { en: '+{days} free pass days for every friend', bn: 'প্রতি বন্ধুর জন্য +{days} দিন ফ্রি পাস' },
  'refer.ruleD2': {
    en: 'Counted when the friend’s documents are approved and they finish {trips} trips',
    bn: 'বন্ধুর ডকুমেন্ট অনুমোদিত হয়ে {trips}টি ট্রিপ শেষ হলে গোনা হবে',
  },
  'refer.ruleD3': { en: '{target} friends in one month: +{bonus} bonus days', bn: 'এক মাসে {target} জন বন্ধু: +{bonus} দিন বোনাস' },
  'refer.ruleR1': { en: 'Counted after the friend’s first ride', bn: 'বন্ধুর প্রথম রাইডের পরে গোনা হবে' },
  'refer.ruleR2': { en: 'Every {n} friends: 1 free late cancellation (no ₹30 fee)', bn: 'প্রতি {n} জন বন্ধু: ১টি ফ্রি দেরিতে বাতিল (₹৩০ লাগবে না)' },
  'refer.ruleR3': {
    en: 'Every {n} friends: VIP Rider for {days} days ⭐ (drivers see you first)',
    bn: 'প্রতি {n} জন বন্ধু: {days} দিনের VIP রাইডার ⭐ (ড্রাইভাররা আগে দেখবে)',
  },
  'refer.joined': { en: 'Joined', bn: 'যোগ দিয়েছে' },
  'refer.rewarded': { en: 'Rewarded', bn: 'পুরস্কার পেয়েছেন' },
  'refer.thisMonth': { en: 'This month', bn: 'এই মাসে' },
  'refer.monthProgress': { en: '{n} of {target} friends this month', bn: 'এই মাসে {target} জনের মধ্যে {n} জন' },
  'refer.waivers': { en: 'Free late cancellations', bn: 'ফ্রি দেরিতে বাতিল' },
  'refer.vipUntil': { en: 'VIP Rider until {date}', bn: '{date} পর্যন্ত VIP রাইডার' },
  'refer.friends': { en: 'Your friends', bn: 'আপনার বন্ধুরা' },
  'refer.noFriends': { en: 'No friends yet. Share your code!', bn: 'এখনো কেউ নেই। কোড শেয়ার করুন!' },
  'refer.pending': { en: 'Pending', bn: 'অপেক্ষায়' },
  'refer.done': { en: 'Rewarded ✓', bn: 'পুরস্কার পেয়েছেন ✓' },
  'refer.docsPending': { en: 'Documents not approved yet', bn: 'ডকুমেন্ট এখনো অনুমোদিত হয়নি' },
  'refer.docsOk': { en: 'Documents approved', bn: 'ডকুমেন্ট অনুমোদিত' },
  'refer.trips': { en: 'Trips {n}/{need}', bn: 'ট্রিপ {n}/{need}' },
  'refer.shareText': {
    en: 'Join OfferGari, Kolkata’s ride app where you name your fare. Use my referral code {code} when you sign up: https://offergari.onrender.com',
    bn: 'OfferGari-তে যোগ দিন, কলকাতার রাইড অ্যাপ যেখানে ভাড়া আপনি ঠিক করেন। সাইন আপের সময় আমার রেফারেল কোড {code} দিন: https://offergari.onrender.com',
  },
  'refer.coupons': { en: 'Partner coupons', bn: 'পার্টনার কুপন' },
  'refer.couponsHint': { en: 'Show the code at the shop to get the offer.', bn: 'অফার পেতে দোকানে কোডটি দেখান।' },
  'refer.unlockRides': { en: 'Unlocks after {n} rides ({have}/{n})', bn: '{n}টি রাইডের পর আনলক ({have}/{n})' },
  'refer.unlockRefs': { en: 'Unlocks after {n} friends ({have}/{n})', bn: '{n} জন বন্ধুর পর আনলক ({have}/{n})' },
  'refer.validTill': { en: 'Valid till {date}', bn: '{date} পর্যন্ত বৈধ' },
  'refer.waiverUsed': { en: 'Free cancellation used: no fee this time 🎁', bn: 'ফ্রি বাতিল ব্যবহার হলো: এবার কোনো জরিমানা নেই 🎁' },

  // ---- VIP on the driver's alert ----
  'alert.vip': { en: 'VIP rider', bn: 'VIP যাত্রী' },

  // ---- website notifications ----
  'webpush.title': { en: 'Turn on notifications', bn: 'নোটিফিকেশন চালু করুন' },
  'webpush.body': {
    en: 'Get ride updates, recharge approvals and rewards even when this tab is closed.',
    bn: 'ট্যাব বন্ধ থাকলেও রাইডের খবর, রিচার্জ অনুমোদন ও পুরস্কারের খবর পান।',
  },
  'webpush.btn': { en: 'Turn on', bn: 'চালু করুন' },
  'webpush.on': { en: 'Notifications are on 🔔', bn: 'নোটিফিকেশন চালু হয়েছে 🔔' },
  'webpush.denied': {
    en: 'Notifications are blocked. Allow them from the 🔒 icon next to the web address.',
    bn: 'নোটিফিকেশন বন্ধ আছে। ওয়েব ঠিকানার পাশের 🔒 আইকন থেকে চালু করুন।',
  },
  'webpush.failed': { en: 'Could not turn on notifications. Try again.', bn: 'নোটিফিকেশন চালু করা গেল না। আবার চেষ্টা করুন।' },
};
