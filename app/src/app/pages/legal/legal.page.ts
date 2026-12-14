import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { Location } from '@angular/common';
import { IonContent, IonHeader, IonIcon, IonToolbar } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowBackOutline } from 'ionicons/icons';
import { map } from 'rxjs';
import { I18nService } from '../../core/i18n.service';
import { LangToggleComponent } from '../../shared/lang-toggle.component';
import { LogoComponent } from '../../shared/logo.component';
import { TERMS_VERSION } from '../../core/legal-version';

interface Section {
  h: string;
  p: string[];
}
type Doc = { title: string; updated: string; sections: Section[] };

const LAST_UPDATED = TERMS_VERSION;

const TERMS: Record<'en' | 'bn', Doc> = {
  en: {
    title: 'Terms & Conditions',
    updated: `Last updated: ${LAST_UPDATED}`,
    sections: [
      { h: '1. What OfferGari is', p: [
        'OfferGari is a technology platform that connects passengers with independent drivers of bikes, e-bikes, cabs, totos and autos in Kolkata. OfferGari does not own vehicles and is not a transport operator.',
        'The passenger offers a fare and drivers accept or counter-offer. The fare agreed in the app is paid directly to the driver in cash or by UPI. OfferGari does not take a commission on rides.',
      ] },
      { h: '2. Your account', p: [
        'Give your real name and your own mobile number. You are responsible for everything done with your account.',
        'An account can be logged in on one phone at a time. Logging in on a new phone signs the old phone out.',
        'Keep your password secret. If you forget it you can reset it in the app with the details you registered with.',
      ] },
      { h: '3. Booking, scheduling and cancelling', p: [
        'Choose pickup and drop from the location list. If a place is missing you can suggest it; it appears for everyone after admin approval.',
        'Scheduled rides must be booked at least 20 minutes and at most 7 days ahead. OfferGari starts looking for a driver about 10 minutes before the time. A driver is not guaranteed.',
        'You may cancel free of charge before a driver accepts and within the grace period after acceptance. A late cancellation can carry a fee paid to the driver; new bookings stay locked until it is paid.',
      ] },
      { h: '4. Parcel delivery', p: [
        'Parcels are carried by bike only. Give a correct receiver name and phone number; the receiver phone is shared only with the driver who takes the job.',
        'Do not send cash, jewellery, illegal, dangerous, flammable or banned items, live animals, or anything heavier than one person can carry safely on a bike. The sender is responsible for the contents.',
      ] },
      { h: '5. Drivers', p: [
        'Drivers must hold a valid driving licence, registration certificate, identity proof and all permits needed for their vehicle, and must upload them for verification.',
        'Drivers receive ride requests only while verified and while their subscription pass is active. Pass fees are paid to OfferGari by UPI and are activated after admin approval of the UPI transaction ID.',
        'A change of vehicle type or number requires a new admin approval.',
      ] },
      { h: '6. Safety and conduct', p: [
        'Be respectful. Use the start PIN to begin a trip. Follow traffic laws and wear a helmet on two-wheelers.',
        'Harassment, fraud, fake bookings or misuse lead to suspension or a permanent block.',
      ] },
      { h: '7. Payments', p: [
        'UPI payments go from your UPI app directly to the receiver. OfferGari cannot reverse a UPI payment; contact your bank or UPI app for disputes about a transfer.',
      ] },
      { h: '8. Your responsibility and OfferGari\'s liability', p: [
        'OfferGari only provides the app that lets passengers and drivers find each other. The ride, the parcel delivery and the payment are an agreement directly between the passenger and the driver.',
        'Every passenger and every driver is fully responsible for their own actions, behaviour, safety, belongings, parcels, payments and for following the law (driving licence, permits, traffic rules, helmets, seat belts).',
        'To the fullest extent the law allows, OfferGari, its owners and staff are not responsible or liable for any accident, injury, death, illness, loss, theft, damage to vehicles, goods or parcels, delay, missed trip, fare or payment dispute, misbehaviour, harassment or any other incident that happens before, during or after a ride or delivery booked through the app.',
        'Any claim about such an incident must be made against the person responsible (the driver or the passenger) and, where relevant, their insurance or the police. OfferGari will help by sharing trip details with the police when the law requires it.',
        'OfferGari provides the app "as is" and does not guarantee that a driver will be available, that the app will work without interruption, or that locations and fare suggestions are exact. Nothing in these terms takes away rights that cannot be excluded under Indian law, including consumer law.',
      ] },
      { h: '9. Map and location data', p: [
        'Location names and positions in the app include data from OpenStreetMap, © OpenStreetMap contributors, available under the Open Database License (openstreetmap.org/copyright). Check the pickup point on the ground; report wrong places to support.',
      ] },
      { h: '10. Changes and law', p: [
        'We may update these terms; the app shows the date of the latest version. These terms are governed by the laws of India and the courts of Kolkata, West Bengal.',
      ] },
    ],
  },
  bn: {
    title: 'শর্তাবলী',
    updated: `সর্বশেষ আপডেট: ${LAST_UPDATED}`,
    sections: [
      { h: '১. OfferGari কী', p: [
        'OfferGari একটি প্রযুক্তি প্ল্যাটফর্ম যা কলকাতায় যাত্রীদের সঙ্গে বাইক, ই-বাইক, ক্যাব, টোটো ও অটোর স্বাধীন চালকদের যুক্ত করে। OfferGari গাড়ির মালিক বা পরিবহন সংস্থা নয়।',
        'যাত্রী ভাড়া প্রস্তাব করেন, চালক তা গ্রহণ বা পাল্টা প্রস্তাব করেন। অ্যাপে ঠিক হওয়া ভাড়া সরাসরি চালককে নগদে বা UPI-তে দিতে হয়। রাইড থেকে OfferGari কোনো কমিশন নেয় না।',
      ] },
      { h: '২. আপনার অ্যাকাউন্ট', p: [
        'আসল নাম ও নিজের মোবাইল নম্বর দিন। অ্যাকাউন্ট থেকে যা কিছু হয় তার দায় আপনার।',
        'একটি অ্যাকাউন্ট একসময়ে একটি ফোনেই লগইন থাকে। নতুন ফোনে লগইন করলে পুরোনো ফোন থেকে লগআউট হয়ে যাবে।',
        'পাসওয়ার্ড গোপন রাখুন। ভুলে গেলে রেজিস্ট্রেশনের তথ্য দিয়ে অ্যাপেই নতুন পাসওয়ার্ড সেট করা যায়।',
      ] },
      { h: '৩. বুকিং, শিডিউল ও বাতিল', p: [
        'লোকেশন তালিকা থেকে পিকআপ ও ড্রপ বেছে নিন। কোনো জায়গা না থাকলে প্রস্তাব করতে পারেন; অ্যাডমিন অনুমোদনের পর সবাই দেখতে পাবে।',
        'শিডিউল রাইড অন্তত ২০ মিনিট আগে এবং সর্বোচ্চ ৭ দিন আগে বুক করা যায়। নির্ধারিত সময়ের প্রায় ১০ মিনিট আগে চালক খোঁজা শুরু হয়। চালক পাওয়ার নিশ্চয়তা নেই।',
        'চালক গ্রহণের আগে এবং গ্রহণের পর নির্দিষ্ট সময়ের মধ্যে বিনা খরচে বাতিল করা যায়। দেরিতে বাতিল করলে চালককে ফি দিতে হতে পারে; তা না দেওয়া পর্যন্ত নতুন বুকিং বন্ধ থাকবে।',
      ] },
      { h: '৪. পার্সেল ডেলিভারি', p: [
        'পার্সেল শুধু বাইকে যায়। প্রাপকের সঠিক নাম ও ফোন নম্বর দিন; ফোন নম্বর শুধু যে চালক কাজটি নেবেন তাঁকেই দেখানো হয়।',
        'নগদ টাকা, গয়না, বেআইনি, বিপজ্জনক, দাহ্য বা নিষিদ্ধ জিনিস, জীবন্ত প্রাণী বা বাইকে নিরাপদে বহন করা যায় না এমন ভারী জিনিস পাঠাবেন না। জিনিসের দায় প্রেরকের।',
      ] },
      { h: '৫. চালক', p: [
        'চালকের বৈধ ড্রাইভিং লাইসেন্স, রেজিস্ট্রেশন সার্টিফিকেট, পরিচয়পত্র ও প্রয়োজনীয় সব পারমিট থাকতে হবে এবং যাচাইয়ের জন্য আপলোড করতে হবে।',
        'যাচাই সম্পূর্ণ এবং পাস চালু থাকলেই চালক রাইডের অনুরোধ পাবেন। পাসের টাকা UPI-তে OfferGari-কে দিতে হয় এবং UPI ট্রানজ্যাকশন আইডি অ্যাডমিন অনুমোদনের পর পাস চালু হয়।',
        'গাড়ির ধরন বা নম্বর বদলাতে নতুন করে অ্যাডমিন অনুমোদন লাগবে।',
      ] },
      { h: '৬. নিরাপত্তা ও আচরণ', p: [
        'সম্মান বজায় রাখুন। যাত্রা শুরু করতে স্টার্ট পিন ব্যবহার করুন। ট্রাফিক আইন মানুন এবং দু-চাকায় হেলমেট পরুন।',
        'হয়রানি, প্রতারণা, ভুয়ো বুকিং বা অপব্যবহারে অ্যাকাউন্ট সাময়িক বা স্থায়ীভাবে বন্ধ হতে পারে।',
      ] },
      { h: '৭. পেমেন্ট', p: [
        'UPI পেমেন্ট আপনার UPI অ্যাপ থেকে সরাসরি প্রাপকের কাছে যায়। OfferGari UPI পেমেন্ট ফেরত দিতে পারে না; লেনদেন নিয়ে সমস্যা হলে আপনার ব্যাংক বা UPI অ্যাপে যোগাযোগ করুন।',
      ] },
      { h: '৮. আপনার দায়িত্ব ও OfferGari-র দায়', p: [
        'OfferGari শুধু একটি অ্যাপ দেয় যার মাধ্যমে যাত্রী ও চালক একে অপরকে খুঁজে পান। রাইড, পার্সেল ডেলিভারি ও পেমেন্ট সরাসরি যাত্রী ও চালকের মধ্যে চুক্তি।',
        'প্রত্যেক যাত্রী ও চালক নিজের কাজ, আচরণ, নিরাপত্তা, জিনিসপত্র, পার্সেল, পেমেন্ট এবং আইন মেনে চলার (ড্রাইভিং লাইসেন্স, পারমিট, ট্রাফিক নিয়ম, হেলমেট, সিট বেল্ট) জন্য সম্পূর্ণ দায়ী।',
        'আইন যতটা অনুমতি দেয়, অ্যাপে বুক করা রাইড বা ডেলিভারির আগে, চলাকালীন বা পরে কোনো দুর্ঘটনা, আঘাত, মৃত্যু, অসুস্থতা, ক্ষতি, চুরি, গাড়ি বা জিনিস বা পার্সেলের ক্ষতি, দেরি, ছুটে যাওয়া যাত্রা, ভাড়া বা পেমেন্ট নিয়ে বিবাদ, দুর্ব্যবহার, হয়রানি বা অন্য যেকোনো ঘটনার জন্য OfferGari, এর মালিক ও কর্মীরা দায়ী নন।',
        'এমন ঘটনার দাবি দায়ী ব্যক্তির (চালক বা যাত্রী) বিরুদ্ধে এবং প্রয়োজনে তাঁর বিমা বা পুলিশের কাছে করতে হবে। আইন অনুযায়ী প্রয়োজন হলে OfferGari পুলিশকে যাত্রার তথ্য দিয়ে সাহায্য করবে।',
        'OfferGari অ্যাপটি "যেমন আছে" ভিত্তিতে দেয়; চালক পাওয়া, অ্যাপ সবসময় চালু থাকা বা লোকেশন ও ভাড়ার প্রস্তাব একদম নির্ভুল হওয়ার নিশ্চয়তা দেয় না। ভারতীয় আইনে (ভোক্তা আইন সহ) যে অধিকার বাদ দেওয়া যায় না, তা এই শর্তে কমে না।',
      ] },
      { h: '৯. ম্যাপ ও লোকেশনের তথ্য', p: [
        'অ্যাপের জায়গার নাম ও অবস্থানে OpenStreetMap-এর তথ্য রয়েছে, © OpenStreetMap contributors, Open Database License অনুযায়ী (openstreetmap.org/copyright)। পিকআপ পয়েন্ট নিজে দেখে নিন; ভুল জায়গা সাপোর্টে জানান।',
      ] },
      { h: '১০. পরিবর্তন ও আইন', p: [
        'আমরা এই শর্তাবলী আপডেট করতে পারি; অ্যাপে সর্বশেষ সংস্করণের তারিখ দেখানো থাকে। এই শর্তাবলী ভারতের আইন এবং কলকাতা, পশ্চিমবঙ্গের আদালতের অধীন।',
      ] },
    ],
  },
};

const PRIVACY: Record<'en' | 'bn', Doc> = {
  en: {
    title: 'Privacy Policy',
    updated: `Last updated: ${LAST_UPDATED}`,
    sections: [
      { h: 'What we collect', p: [
        'Account: name, mobile number, password (stored only as a secure hash), profile photo and, for drivers, vehicle type and number, UPI ID and verification documents.',
        'Location: your GPS position while you use the app — to suggest the nearest pickup point, to share your exact pickup with your assigned driver, and (drivers) to match nearby requests while online.',
        'Trips: pickup, drop, fares, ratings, cancellations, parcel receiver details, scheduled times and place suggestions.',
      ] },
      { h: 'How we use it', p: [
        'To run the service: match riders and drivers, show trip details to both sides, verify drivers, prevent fraud, handle support and send ride notifications.',
        'We do not sell your personal data and we do not show third-party advertising.',
      ] },
      { h: 'Who can see what', p: [
        'Nearby drivers see the pickup and drop landmarks, the offered fare and your first name and rating — not your phone number or exact GPS.',
        'Only the driver who accepts your ride sees your phone number, photo and exact pickup location, and only during the trip. Parcel receiver phone numbers are shown only to that driver.',
        'Passengers see their driver\'s name, photo, phone, vehicle number, rating and UPI ID.',
        'Admins see account details and driver documents to verify drivers and resolve disputes. We share data with authorities only when the law requires it.',
      ] },
      { h: 'Storage and security', p: [
        'Data is stored on secured servers. Documents are visible only to you and to admins. Live location sharing stops when the trip ends.',
      ] },
      { h: 'Your choices', p: [
        'You can update your name and photo in Profile, turn off location permission in phone settings (some features will stop working), and ask support on WhatsApp to delete your account. We keep trip records that the law requires us to keep.',
      ] },
      { h: 'Children', p: ['OfferGari is not meant for use by children under 18 without a parent or guardian.'] },
      { h: 'Changes', p: ['We will update this page when our practices change and show the new date above.'] },
    ],
  },
  bn: {
    title: 'গোপনীয়তা নীতি',
    updated: `সর্বশেষ আপডেট: ${LAST_UPDATED}`,
    sections: [
      { h: 'আমরা কী তথ্য নিই', p: [
        'অ্যাকাউন্ট: নাম, মোবাইল নম্বর, পাসওয়ার্ড (শুধু নিরাপদ হ্যাশ হিসেবে রাখা হয়), প্রোফাইল ছবি এবং চালকদের ক্ষেত্রে গাড়ির ধরন ও নম্বর, UPI আইডি ও যাচাইয়ের কাগজপত্র।',
        'লোকেশন: অ্যাপ ব্যবহারের সময় আপনার GPS — কাছের পিকআপ পয়েন্ট দেখাতে, নির্দিষ্ট চালককে সঠিক পিকআপ জানাতে এবং (চালকদের) অনলাইনে থাকাকালীন কাছের অনুরোধ মেলাতে।',
        'যাত্রা: পিকআপ, ড্রপ, ভাড়া, রেটিং, বাতিল, পার্সেল প্রাপকের তথ্য, শিডিউলের সময় ও জায়গার প্রস্তাব।',
      ] },
      { h: 'কীভাবে ব্যবহার করি', p: [
        'পরিষেবা চালাতে: যাত্রী ও চালক মেলানো, দুই পক্ষকে যাত্রার তথ্য দেখানো, চালক যাচাই, প্রতারণা রোধ, সাপোর্ট ও রাইডের নোটিফিকেশন পাঠানো।',
        'আমরা আপনার ব্যক্তিগত তথ্য বিক্রি করি না এবং তৃতীয় পক্ষের বিজ্ঞাপন দেখাই না।',
      ] },
      { h: 'কে কী দেখতে পায়', p: [
        'কাছের চালকরা পিকআপ ও ড্রপ ল্যান্ডমার্ক, প্রস্তাবিত ভাড়া এবং আপনার নামের প্রথম অংশ ও রেটিং দেখেন — ফোন নম্বর বা সঠিক GPS নয়।',
        'শুধু যে চালক রাইড গ্রহণ করেন তিনিই যাত্রার সময় আপনার ফোন নম্বর, ছবি ও সঠিক পিকআপ লোকেশন দেখেন। পার্সেল প্রাপকের ফোন নম্বরও শুধু সেই চালক দেখেন।',
        'যাত্রীরা চালকের নাম, ছবি, ফোন, গাড়ির নম্বর, রেটিং ও UPI আইডি দেখেন।',
        'চালক যাচাই ও অভিযোগ মেটাতে অ্যাডমিন অ্যাকাউন্টের তথ্য ও কাগজপত্র দেখেন। আইন অনুযায়ী প্রয়োজন হলেই কর্তৃপক্ষকে তথ্য দেওয়া হয়।',
      ] },
      { h: 'সংরক্ষণ ও নিরাপত্তা', p: [
        'তথ্য সুরক্ষিত সার্ভারে রাখা হয়। কাগজপত্র শুধু আপনি ও অ্যাডমিন দেখতে পান। যাত্রা শেষ হলে লাইভ লোকেশন শেয়ার বন্ধ হয়ে যায়।',
      ] },
      { h: 'আপনার পছন্দ', p: [
        'প্রোফাইলে নাম ও ছবি বদলাতে পারেন, ফোনের সেটিংসে লোকেশন অনুমতি বন্ধ করতে পারেন (কিছু সুবিধা কাজ করবে না), এবং WhatsApp সাপোর্টে অ্যাকাউন্ট মুছে ফেলার অনুরোধ করতে পারেন। আইন অনুযায়ী প্রয়োজনীয় যাত্রার রেকর্ড আমরা রেখে দিই।',
      ] },
      { h: 'শিশু', p: ['১৮ বছরের কম বয়সীদের অভিভাবক ছাড়া OfferGari ব্যবহারের জন্য নয়।'] },
      { h: 'পরিবর্তন', p: ['নিয়ম বদলালে এই পাতা আপডেট করা হবে এবং উপরে নতুন তারিখ দেখানো হবে।'] },
    ],
  },
};

/** /legal/terms and /legal/privacy — bilingual, readable without logging in. */
@Component({
  selector: 'app-legal',
  standalone: true,
  imports: [IonHeader, IonToolbar, IonContent, IonIcon, LogoComponent, LangToggleComponent],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <div class="bar">
          <button class="icon-btn" (click)="back()" aria-label="Back"><ion-icon name="arrow-back-outline"></ion-icon></button>
          <og-logo [size]="26"></og-logo>
          <og-lang-toggle></og-lang-toggle>
        </div>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="page legal">
        <h1>{{ doc().title }}</h1>
        <small class="muted">{{ doc().updated }}</small>
        @for (s of doc().sections; track s.h) {
          <section>
            <h2>{{ s.h }}</h2>
            @for (p of s.p; track $index) {
              <p>{{ p }}</p>
            }
          </section>
        }
        <p class="contact">{{ contact() }}</p>
      </div>
    </ion-content>
  `,
  styles: [
    `
      .bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 12px; }
      .page { padding: 8px 18px 40px; }
      h1 { margin: 6px 0 2px; font-size: 24px; font-weight: 900; }
      section { background: #1f2937; border: 1px solid #374151; border-radius: 16px; padding: 4px 14px 8px; margin-top: 12px; }
      .contact { margin-top: 18px; color: #facc15; font-weight: 700; text-align: center; }
    `,
  ],
})
export class LegalPage {
  private route = inject(ActivatedRoute);
  private location = inject(Location);
  private i18n = inject(I18nService);

  private kind = toSignal(this.route.paramMap.pipe(map((p) => p.get('doc') || 'terms')), { initialValue: 'terms' });
  doc = computed(() => {
    const lang = this.i18n.lang() === 'bn' ? 'bn' : 'en';
    return (this.kind() === 'privacy' ? PRIVACY : TERMS)[lang];
  });
  // No phone number on this page: support is reached from the app menu.
  contact = computed(() =>
    this.i18n.lang() === 'bn' ? 'সাহায্য দরকার? অ্যাপের মেনু থেকে "WhatsApp সাপোর্ট" খুলুন।' : 'Need help? Open "WhatsApp support" from the app menu.'
  );

  constructor() {
    addIcons({ arrowBackOutline });
  }

  back() {
    this.location.back();
  }
}
