/** Strings for stops in between, the waiting timer / fee, no-show fee and Feedback & Support. */
export const TRIP: Record<string, { en: string; bn: string }> = {
  // ---- stops ----
  'stop.add': { en: 'Add a stop', bn: 'স্টপ যোগ করুন' },
  'stop.label': { en: 'Stop {n}', bn: 'স্টপ {n}' },
  'stop.max': { en: 'You can add up to {n} stops', bn: 'সর্বোচ্চ {n}টি স্টপ যোগ করা যায়' },
  'stop.remove': { en: 'Remove stop', bn: 'স্টপ সরান' },
  'stop.count': { en: '{n} stop(s) on the way', bn: 'পথে {n}টি স্টপ' },

  // ---- waiting ----
  'wait.free': { en: 'Free waiting time', bn: 'ফ্রি অপেক্ষার সময়' },
  'wait.freeHint': {
    en: 'Your driver is waiting. Please come now: after this, ₹{per}/min waiting charge.',
    bn: 'ড্রাইভার অপেক্ষা করছেন। এখনই আসুন: এরপর প্রতি মিনিট ₹{per} অপেক্ষার চার্জ।',
  },
  'wait.freeHintDriver': { en: 'Then the rider pays ₹{per}/min for waiting.', bn: 'এরপর যাত্রী প্রতি মিনিট ₹{per} অপেক্ষার চার্জ দেবেন।' },
  'wait.paid': { en: 'Waiting charge: +₹{fee}', bn: 'অপেক্ষার চার্জ: +₹{fee}' },
  'wait.paidHint': { en: '₹{per}/min • {min} min charged • up to {max} min', bn: 'প্রতি মিনিট ₹{per} • {min} মিনিট চার্জ • সর্বোচ্চ {max} মিনিট' },
  'wait.over': { en: 'Waiting time over (+₹{fee})', bn: 'অপেক্ষার সময় শেষ (+₹{fee})' },
  'wait.overRider': {
    en: 'The driver may now cancel. You would then pay a ₹{fee} no-show fee.',
    bn: 'ড্রাইভার এখন বাতিল করতে পারেন। তাহলে ₹{fee} জরিমানা দিতে হবে।',
  },
  'wait.overDriver': { en: 'Passenger not here? You can cancel and get ₹{fee}.', bn: 'যাত্রী আসেননি? বাতিল করে ₹{fee} পাবেন।' },
  'wait.included': { en: 'incl. ₹{fee} waiting ({min} min)', bn: '₹{fee} অপেক্ষার চার্জ সহ ({min} মিনিট)' },
  'noshow.btn': { en: '🚫 Passenger didn\'t come: cancel + ₹{fee}', bn: '🚫 যাত্রী আসেননি: বাতিল + ₹{fee}' },
  'noshow.confirmTitle': { en: 'Passenger didn\'t come?', bn: 'যাত্রী আসেননি?' },
  'noshow.confirmMsg': {
    en: 'The ride is cancelled and the passenger must pay you ₹{fee} on your UPI before booking again. Confirm only if they really did not come.',
    bn: 'রাইড বাতিল হবে, আবার বুক করার আগে যাত্রীকে আপনার UPI-তে ₹{fee} দিতে হবে। সত্যিই না এলে তবেই নিশ্চিত করুন।',
  },
  'noshow.done': { en: 'Cancelled. You will get ₹{fee} on your UPI: confirm it on your dashboard when it arrives.', bn: 'বাতিল হয়েছে। আপনার UPI-তে ₹{fee} আসবে: এলে ড্যাশবোর্ডে নিশ্চিত করুন।' },

  // ---- support ----
  'menu.supportFeedback': { en: '🆘 Feedback & Support', bn: '🆘 মতামত ও সাহায্য' },
  'sup.title': { en: 'Feedback & Support', bn: 'মতামত ও সাহায্য' },
  'sup.intro': {
    en: 'Tell us about any problem: app, payment, fare, behaviour or fraud. Our team checks every request and replies here.',
    bn: 'যেকোনো সমস্যা জানান: অ্যাপ, পেমেন্ট, ভাড়া, ব্যবহার বা প্রতারণা। আমাদের টিম প্রতিটি অনুরোধ দেখে এখানে উত্তর দেবে।',
  },
  'sup.category': { en: 'What is it about?', bn: 'কী নিয়ে?' },
  'sup.ride': { en: 'Which ride? (optional)', bn: 'কোন রাইড? (ঐচ্ছিক)' },
  'sup.noRide': { en: 'Not about a ride', bn: 'রাইড নিয়ে নয়' },
  'sup.message': { en: 'Describe the problem', bn: 'সমস্যাটি লিখুন' },
  'sup.placeholder': { en: 'What happened? When? Any details help us act quickly.', bn: 'কী হয়েছে? কখন? বিস্তারিত লিখলে দ্রুত ব্যবস্থা নিতে পারব।' },
  'sup.send': { en: 'Send to OfferGari team', bn: 'OfferGari টিমকে পাঠান' },
  'sup.sent': { en: 'Sent ✓ We will reply soon.', bn: 'পাঠানো হয়েছে ✓ শীঘ্রই উত্তর দেব।' },
  'sup.mine': { en: 'My requests', bn: 'আমার অনুরোধ' },
  'sup.none': { en: 'No requests yet', bn: 'এখনও কোনো অনুরোধ নেই' },
  'sup.st.OPEN': { en: 'Checking', bn: 'দেখা হচ্ছে' },
  'sup.st.RESOLVED': { en: 'Resolved', bn: 'সমাধান হয়েছে' },
  'sup.st.REJECTED': { en: 'Closed', bn: 'বন্ধ' },
  'sup.reply': { en: 'Reply', bn: 'উত্তর' },
  'sup.whatsapp': { en: 'Urgent? WhatsApp support', bn: 'জরুরি? WhatsApp সাপোর্ট' },
  'sup.c.APP_PROBLEM': { en: '📱 App problem', bn: '📱 অ্যাপের সমস্যা' },
  'sup.c.PAYMENT': { en: '💸 Payment', bn: '💸 পেমেন্ট' },
  'sup.c.FARE': { en: '🧾 Fare / extra money', bn: '🧾 ভাড়া / বেশি টাকা' },
  'sup.c.DRIVER_BEHAVIOUR': { en: '🧑‍✈️ Driver behaviour', bn: '🧑‍✈️ ড্রাইভারের ব্যবহার' },
  'sup.c.RIDER_BEHAVIOUR': { en: '🧍 Passenger behaviour', bn: '🧍 যাত্রীর ব্যবহার' },
  'sup.c.FRAUD': { en: '🚨 Fraud', bn: '🚨 প্রতারণা' },
  'sup.c.SAFETY': { en: '🛡️ Safety', bn: '🛡️ নিরাপত্তা' },
  'sup.c.SUGGESTION': { en: '💡 Suggestion', bn: '💡 পরামর্শ' },
  'sup.c.OTHER': { en: '❓ Other', bn: '❓ অন্যান্য' },
  'search.radius': { en: 'Searching drivers within {km} km', bn: '{km} কিমির মধ্যে ড্রাইভার খোঁজা হচ্ছে' },
  'search.rings': { en: 'First 1 km, then 2 km, then 3 km • up to 5 min', bn: 'প্রথমে ১ কিমি, তারপর ২ কিমি, তারপর ৩ কিমি • ৫ মিনিট পর্যন্ত' },
  'search.noneTitle': { en: 'No driver available right now', bn: 'এখন কোনো ড্রাইভার নেই' },
  'search.noneMsg': {
    en: 'Right now no driver is available in this area (we searched up to 3 km for 5 minutes). Try again with ₹10 more?',
    bn: 'এই এলাকায় এখন কোনো ড্রাইভার নেই (৫ মিনিট ধরে ৩ কিমি পর্যন্ত খোঁজা হয়েছে)। ₹10 বাড়িয়ে আবার চেষ্টা করবেন?',
  },
  'alert.rejected': {
    en: 'Rider said no to ₹{amount}. Please make a suitable price, or accept ₹{fare} to get this ride.',
    bn: 'যাত্রী ₹{amount} নেননি। উপযুক্ত দাম দিন, অথবা ₹{fare}-এ রাজি হয়ে রাইডটি নিন।',
  },
  'alert.again': { en: 'Still looking for a driver', bn: 'এখনও ড্রাইভার খোঁজা হচ্ছে' },
};

export const TRIP_ERRORS_BN: Record<string, string> = {
  'You can add at most 2 stops': 'সর্বোচ্চ ২টি স্টপ যোগ করা যায়',
  'Invalid stops': 'স্টপ সঠিক নয়',
  'Counter bid must be +₹10 to +₹50': 'কাউন্টার বিড +₹১০ থেকে +₹৫০ হতে হবে',
  'Please describe the problem (at least 5 letters)': 'সমস্যাটি লিখুন (অন্তত ৫ অক্ষর)',
  'You already have 5 open requests. Please wait for a reply.': 'আপনার ৫টি অনুরোধ খোলা আছে। উত্তরের অপেক্ষা করুন।',
};
