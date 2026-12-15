/** Strings for Dual Mode (a rider who also drives part-time) and the "On my way" filter. */
export const DUAL: Record<string, { en: string; bn: string }> = {
  'menu.drivePartTime': { en: '💼 Earn extra: drive part-time', bn: '💼 পার্ট-টাইম চালিয়ে আয় করুন' },
  'menu.drivePartTimeStatus': { en: '💼 Part-time driving: my application', bn: '💼 পার্ট-টাইম ড্রাইভিং: আমার আবেদন' },
  'menu.toDriver': { en: '🔁 Switch to Driver Mode', bn: '🔁 ড্রাইভার মোডে যান' },
  'common.goOfflineFirst': { en: 'You will go offline and stop getting rides. Continue?', bn: 'আপনি অফলাইন হয়ে যাবেন, রাইড আসবে না। চালিয়ে যাবেন?' },
  'menu.toRider': { en: '🔁 Switch to Rider Mode', bn: '🔁 যাত্রী মোডে যান' },

  'dual.title': { en: 'Drive part-time', bn: 'পার্ট-টাইম চালান' },
  'dual.hero': { en: 'Going to office or college anyway? Earn on the way.', bn: 'অফিস বা কলেজে তো যাচ্ছেনই? পথেই আয় করুন।' },
  'dual.b1': { en: 'Carry passengers AND parcels with the same account', bn: 'একই অ্যাকাউন্টে যাত্রী ও পার্সেল দুটোই নিন' },
  'dual.b2': { en: '"On my way": only get rides going your direction', bn: '"আমার পথে": শুধু আপনার দিকের রাইড পাবেন' },
  'dual.b3': { en: '{days}-day free trial, then a 4-hour pass from ₹{price}', bn: '{days} দিন ফ্রি, তারপর ৪ ঘণ্টার পাস ₹{price} থেকে' },
  'dual.b4': { en: 'Switch between Rider and Driver mode from the menu', bn: 'মেনু থেকে যাত্রী ও ড্রাইভার মোড বদলান' },
  'dual.rules': {
    en: 'You must be 18+, hold a valid driving licence, and the vehicle must be insured and in your or your family\'s name.',
    bn: 'বয়স ১৮+, বৈধ ড্রাইভিং লাইসেন্স, এবং গাড়ির ইনস্যুরেন্স থাকতে হবে ও গাড়ি আপনার বা পরিবারের নামে হতে হবে।',
  },
  'dual.step1': { en: '1. Your vehicle', bn: '১. আপনার গাড়ি' },
  'dual.step2': { en: '2. Details', bn: '২. বিবরণ' },
  'dual.step3': { en: '3. Documents', bn: '৩. ডকুমেন্ট' },
  'dual.plate': { en: 'Vehicle number', bn: 'গাড়ির নম্বর' },
  'dual.upi': { en: 'Your UPI ID (riders pay you here)', bn: 'আপনার UPI ID (যাত্রীরা এখানে টাকা দেবেন)' },
  'dual.helmet': {
    en: 'I will always carry 2 helmets (mine + passenger\'s)',
    bn: 'আমি সবসময় ২টি হেলমেট রাখব (আমার + যাত্রীর)',
  },
  'dual.ebikeNote': { en: 'E-Bike: no licence or RC needed. Upload a photo of the vehicle instead.', bn: 'ই-বাইক: লাইসেন্স বা RC লাগবে না। গাড়ির ছবি দিন।' },
  'dual.next': { en: 'Save & continue', bn: 'সেভ করে এগিয়ে যান' },
  'dual.edit': { en: 'Change vehicle details', bn: 'গাড়ির বিবরণ বদলান' },
  'dual.st.NOT_SUBMITTED': { en: 'Upload the documents below to apply', bn: 'আবেদন করতে নিচের ডকুমেন্টগুলো দিন' },
  'dual.st.PENDING': { en: '⏳ Documents sent. Admin will check them soon (usually within 24 hours).', bn: '⏳ ডকুমেন্ট পাঠানো হয়েছে। অ্যাডমিন শীঘ্রই দেখবেন (সাধারণত ২৪ ঘণ্টার মধ্যে)।' },
  'dual.st.REJECTED': { en: '⚠️ Please fix and re-upload:', bn: '⚠️ ঠিক করে আবার দিন:' },
  'dual.st.APPROVED': { en: '✅ Approved! You can drive now.', bn: '✅ অনুমোদিত! এখন চালাতে পারবেন।' },
  'dual.trialUntil': { en: 'Free trial till {date}', bn: '{date} পর্যন্ত ফ্রি ট্রায়াল' },
  'dual.goDriver': { en: 'Switch to Driver Mode', bn: 'ড্রাইভার মোডে যান' },
  'dual.switched.DRIVER': { en: 'Driver Mode on. Go online to get rides and parcels.', bn: 'ড্রাইভার মোড চালু। রাইড ও পার্সেল পেতে অনলাইন হন।' },
  'dual.switched.RIDER': { en: 'Rider Mode on. Book a ride any time.', bn: 'যাত্রী মোড চালু। যেকোনো সময় রাইড বুক করুন।' },
  'doc.SELFIE': { en: 'Your selfie (face clearly visible)', bn: 'আপনার সেলফি (মুখ পরিষ্কার দেখা যাবে)' },

  // ---- On my way ----
  'way.title': { en: '🧭 On my way', bn: '🧭 আমার পথে' },
  'way.hint': { en: 'Going somewhere? Get only rides and parcels in that direction.', bn: 'কোথাও যাচ্ছেন? শুধু সেই দিকের রাইড ও পার্সেল পাবেন।' },
  'way.set': { en: 'Set where I am going', bn: 'কোথায় যাচ্ছি বেছে নিন' },
  'way.to': { en: 'Going to {name}', bn: '{name} যাচ্ছি' },
  'way.until': { en: 'Only rides on the way • till {time}', bn: 'শুধু পথের রাইড • {time} পর্যন্ত' },
  'way.clear': { en: 'Take all rides', bn: 'সব রাইড নিন' },
  'way.saved': { en: 'You will get rides going your way', bn: 'এখন আপনার পথের রাইডই পাবেন' },
};

/** Bengali for the new server error messages. */
export const DUAL_ERRORS_BN: Record<string, string> = {
  'Apply to drive part-time first': 'আগে পার্ট-টাইম চালানোর আবেদন করুন',
  'Switch to Rider Mode first': 'আগে যাত্রী মোডে যান',
  'Choose your vehicle': 'আপনার গাড়ি বেছে নিন',
  'Promise to carry a helmet for you and your passenger': 'আপনার ও যাত্রীর হেলমেট রাখার প্রতিশ্রুতি দিন',
  'Your documents are not approved yet': 'আপনার ডকুমেন্ট এখনও অনুমোদিত হয়নি',
  'Finish or cancel your current ride first': 'আগে চলতি রাইড শেষ বা বাতিল করুন',
  'You have a booked ride within the next hour': 'আগামী এক ঘণ্টার মধ্যে আপনার একটি বুক করা রাইড আছে',
  'This document is not needed': 'এই ডকুমেন্ট লাগবে না',
  'Choose where you are going': 'কোথায় যাচ্ছেন বেছে নিন',
  'Mode changed on another screen, try again': 'অন্য স্ক্রিনে মোড বদলেছে, আবার চেষ্টা করুন',
  'You are already approved. Contact support to change your vehicle.': 'আপনি আগেই অনুমোদিত। গাড়ি বদলাতে সাপোর্টে যোগাযোগ করুন।',
};
