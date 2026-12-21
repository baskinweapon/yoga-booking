import { plural } from './plural.js';
import { weatherEmoji } from './weatherEmoji.js';
import type { Messages } from './types.js';

const p = (n: number, one: string, other: string) => plural('en', n, { one, other });

/** «2 hours» / «1 hour» / «30 minutes» */
function span(min: number): string {
  if (min % 60 === 0) {
    const h = min / 60;
    return `${h} ${p(h, 'hour', 'hours')}`;
  }
  return `${min} ${p(min, 'minute', 'minutes')}`;
}

export const en: Messages = {
  buttons: {
    openSchedule: 'Open Schedule',
    openScheduleWelcome: 'Open Schedule ✨',
    viewMyBookings: 'View My Bookings',
    manageBooking: 'Manage Booking',
    manageBookings: 'Manage Bookings',
    findAnotherClass: 'Find Another Class',
    findAClass: 'Find a Class',
    bookNow: 'Book Now',
    openTeacherStudio: 'Open Teacher Studio',
    approve: '✅ Approve',
    reject: '✖️ Decline',
    openApplications: 'Open applications',
    whoIsComing: 'Who’s coming',
    openMyYogi: 'Open my yogi',
    openTheApp: 'Open the App',
    imComing: "I'm coming 🙏",
    youreComing: "✓ You're coming",
    cantMakeIt: "Can't make it",
    yesRelease: 'Yes, release my spot',
    keepSpot: 'Keep my spot',
    addToCalendar: '📅 Add to calendar',
    faqWhere: '📍 Where we practise',
    faqPrices: '💳 Prices',
    faqContact: '💬 Ask the studio',
    groupChat: '💬 Open the group chat',
    bookThisClass: 'Book this class ✨',
  },

  block: {
    duration: (min) =>
      min >= 1440 && min % 1440 === 0
        ? `${min / 1440} ${p(min / 1440, 'day', 'days')}`
        : min >= 120
          ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`
          : `${min} min`,
    withTeacher: (teacher) => `with ${teacher}`,
    price: (ils) => (ils === 0 ? '🎁 <b>Free class</b>' : `💳 ₪${ils}`),
  },

  dm: {
    bookingConfirmed: (block, reminderMin) =>
      `✨ <b>You're booked in!</b>\n\n${block}\n\n` +
      `We'll send you a gentle reminder ${span(reminderMin)} before class. See you on the mat 🌿`,
    bookingCancelled: (block) =>
      `🍃 <b>Your spot has been released</b>\n\n${block}\n\n` +
      `No worries — life happens. We hope to see you at another class soon.`,
    reminder: (block, minutes, withButtons) => {
      const h = Math.round(minutes / 60);
      const when = minutes >= 90 ? `in about ${h} ${p(h, 'hour', 'hours')}` : `in ${minutes} ${p(minutes, 'minute', 'minutes')}`;
      return (
        `🌤 <b>Gentle reminder — your class starts ${when}</b>\n\n${block}\n\n` +
        `Bring water, arrive a few minutes early to settle in, and leave the rest to us. ` +
        (withButtons
          ? `Tap <b>I'm coming</b> so your teacher knows — or free up your spot if plans changed, so someone from the waitlist can join.`
          : `Can't make it? Free up your spot so someone else can join 🙏`)
      );
    },
    classCancelled: (block, reason) =>
      `🍂 <b>Class cancelled</b>\n\n${block}${reason}\n\n` +
      `We're truly sorry for the change. Pick another time in the schedule — your mat is waiting.`,
    classRescheduled: (block) =>
      `🔄 <b>Your class has a new time</b>\n\n${block}\n\n` +
      `You're still booked in. If the new time doesn't work for you, free up your spot in the app.`,
    classMoved: (block) =>
      `📍 <b>Your class has moved to a new place</b>\n\n${block}\n\n` +
      `You're still booked in. If the new place doesn't work for you, free up your spot in the app.`,
    waitlistBooked: (block) =>
      `🎉 <b>A spot opened up — you're in!</b>\n\n${block}\n\n` +
      `You were next on the waitlist, so we booked you automatically. ` +
      `Can't make it after all? Release the spot in the app so the next person can join 🙏`,
    spotOpen: (block) =>
      `✨ <b>A spot just opened</b>\n\n${block}\n\n` +
      `The class starts soon, so the spot goes to whoever books first. Want it? Tap below 🌿`,
    followNewClass: (teacher, block, n) =>
      (n > 1 ? `🌿 <b>${teacher} added ${n} new classes</b>\n\nThe first one:\n\n${block}` : `🌿 <b>New class with ${teacher}</b>\n\n${block}`) +
      `\n\nYou follow ${teacher}, so we let you know first. Book while there are spots.`,
    followSubstitute: (teacher, block) =>
      `🔁 <b>${teacher} is teaching this class</b>\n\n${block}\n\nYou follow ${teacher}, so we thought you'd like to know.`,
    payTo: (note, deposit) =>
      `\n\n💳 <b>Payment goes directly to your teacher</b>` +
      (deposit ? ` — a ₪${deposit} deposit holds your spot` : ``) +
      `:\n${note}`,
    teacherBooked: (s, block, c) => `🌿 <b>New booking: ${s}</b>\n\n${block}\n\n${c}`,
    teacherCancelled: (s, block, c) => `↩️ <b>${s} cancelled</b>\n\n${block}\n\n${c}`,
    teacherFromWaitlist: (s, block, c) => `🔁 <b>${s} got a spot from the waitlist</b>\n\n${block}\n\n${c}`,
    teacherCounts: (b, cap, unpaid) => `👥 Booked <b>${b}/${cap}</b>` + (unpaid ? ` · 💳 not paid yet: <b>${unpaid}</b>` : ``),
    teacherDigest: (lines, n, people) =>
      `🌙 <b>Tomorrow you teach ${n === 1 ? 'one class' : `${n} classes`}</b> · ${people} booked\n\n${lines.join('\n')}\n\nSleep well — see you on the mat 🌿`,
    teacherMessage: (sender, block, text) => `💬 <b>Message from ${sender}</b>\n\n${text}\n\n<i>About your booking:</i>\n${block}`,
    paymentReceived: (teacher, block) => `✅ <b>${teacher} got your payment</b>\n\n${block}\n\nSee you on the mat 🌿`,
    teacherWelcome: (studio) =>
      `🪷 <b>Welcome to the ${studio} teaching team!</b>\n\n` +
      `Your <b>Teacher Studio</b> is now open in the app: add classes at your favourite beaches, parks and studios, ` +
      `see who's coming, and share pose breakdowns with the Asana Lab.\n\nWe're so glad you're here 🤍`,
    teacherApplication: (a) =>
      `🧘 <b>New teacher application</b>\n\n<b>${a.name}</b> · ${a.profile}\n🎨 ${a.styles}\n🗣 ${a.languages}` + (a.experience ? `\n📜 ${a.experience}` : '') + `\n\n${a.about}`,
    applicationReceived: (studio) =>
      `🌿 <b>Your application is in!</b>\n\nThank you for wanting to teach at ${studio}. The studio team will look at it soon and reply here in Telegram.`,
    applicationRejected: (studio) =>
      `🍃 <b>About your teacher application</b>\n\nThank you for reaching out to ${studio}. Right now we can’t add new teachers — but we’d love to see you on the mat, and you’re welcome to apply again later.`,
    yogiLevelUp: (level, unlocked, practices) =>
      `✨ <b>Your yogi reached level ${level}!</b>\n\n` +
      `${practices} ${practices === 1 ? 'practice' : 'practices'} at the studio and in meditation — every one of them counts.` +
      (unlocked.length ? `\n\n<b>New in the wardrobe:</b>\n` + unlocked.map((x) => `• ${x}`).join('\n') + `\n\nOpen the Yogi tab to try them on 🌿` : `\n\nKeep going 🌿`),
    yogiRewards: {
      2: 'Sunset and lavender mats, a headband',
      3: 'Crop top, flared pants, new outfit colors and bead bracelets',
      4: 'A braid, curls, twin buns and new hair colors',
      5: 'Hoop earrings and a lotus flower',
      6: 'The gold set and gold anklets',
      7: 'Mala — meditation beads with a tassel',
      8: 'Terracotta and ocean mats',
      9: 'Choker — a gold chain with a crescent',
      10: 'Candles by the mat',
      11: 'Plum and moss outfits',
      12: 'Thin gold bangles',
      13: 'Singing bowl',
      14: 'Copper and platinum hair',
      15: 'Flower crown',
      16: 'Incense with a wisp of smoke',
      17: 'Gold armbands',
      18: 'A plant in a terracotta pot',
      19: 'Indigo and blossom mats',
      20: 'Crystals: amethyst, clear quartz and rose quartz',
      21: 'Rose and midnight outfits',
      22: 'Gold circlet with a green stone',
      23: 'Golden and teal eyes',
      24: 'Paper lanterns',
      25: 'Golden sandalwood mala',
      26: 'Lilac and teal hair',
      27: 'Pearl and night mats',
      28: 'Saffron and emerald outfits',
      29: 'Rose petals around the mat',
      30: 'The golden lotus — the highest reward 🙏',
    },
  },

  bot: {
    welcome: (studio) =>
      `🙏 <b>Welcome to ${studio}</b>\n\n` +
      `Browse the week's classes, book your spot in a single tap, and we'll send you a gentle reminder ` +
      `before class begins.\n\nYour mat is waiting 🌿`,
    inviteAlready: (studio) => `🪷 You're already part of the ${studio} team — your Teacher Studio is waiting in the app.`,
    inviteInvalid: "🍃 This invite link isn't valid. Please ask the studio for a fresh one.",
    inviteExpired: '🍃 This invite link has expired. Please ask the studio for a fresh one.',
    inviteUsed: '🍃 This invite link has already been used. Please ask the studio for a new one.',
    schedule: "Here's what's on the mat for the next two weeks:",
    myEmpty: "You don't have any upcoming classes yet. Find one that feels right for you 🌿",
    myTitle: 'Your upcoming classes',
    cancelledByStudio: 'Cancelled by the studio',
    fallback: 'You can browse the schedule and book your class right here 👇',
    myMore: (n) => `…and ${n} more in the app.`,
    faqWhereTitle: '📍 <b>Where we practise</b>',
    faqWhereEmpty: 'Each class shows its place in the app — open a class to see the map.',
    faqPrices: ({ classMin, classMax, eventMin, free }) =>
      '💳 <b>Prices</b>\n\n' +
      (classMin != null ? `• Classes: ${classMin === classMax ? `₪${classMin}` : `₪${classMin}–₪${classMax}`}\n` : '') +
      (eventMin != null ? `• Workshops and events: from ₪${eventMin}\n` : '') +
      (free ? '• Some classes are free — look for 🎁 in the schedule\n' : '') +
      '\nThe exact price is on every class in the app. You pay your teacher directly, or use a class pass if you have one.',
    faqContact: (hasGroup) =>
      '💬 <b>Ask the studio</b>\n\n' +
      (hasGroup
        ? 'Write to us in the group chat — the team and teachers answer there.'
        : 'Reply to any class message or ask your teacher at the next class.'),
    inlineSwitch: 'Share a class',
    inlineEmpty: 'No upcoming classes match',
    inlineInvite: 'Join me for yoga?',
    inlineSpots: (free) => (free <= 0 ? 'Fully booked — waitlist open' : `${free} ${free === 1 ? 'spot' : 'spots'} left`),
  },

  reminder: {
    notYours: "This button isn't for you 🙂",
    askRelease: 'Release your spot? Someone from the waitlist can take it.',
    askReleaseLate: (min) =>
      `Class starts in less than ${span(min)}, so this counts as a late cancellation. Release your spot?`,
    released: (block) =>
      `🍃 <b>Your spot has been released</b>\n\n${block}\n\n` +
      `Thank you for letting us know — it means someone else gets to practise. Hope to see you at another class soon.`,
    releasedToast: 'Spot released 🙏',
    toast: (code, deadlineMin) => {
      switch (code) {
        case 'confirmed': return 'Wonderful — see you on the mat 🌿';
        case 'kept': return 'Your spot is safe 🌿';
        case 'booking-missing': return 'This booking no longer exists';
        case 'booking-inactive': return 'This booking is no longer active';
        case 'class-cancelled': return 'This class has been cancelled';
        case 'class-started': return 'This class has already started';
        case 'not-booked': return "You're not booked for this class";
        case 'cancel-deadline': return `Bookings can be cancelled up to ${span(deadlineMin)} before class`;
        case 'error': return 'Something went wrong — please try again in the app';
      }
    },
  },

  feedback: {
    ask: (block, teacher) =>
      `🌿 <b>How was your practice yesterday?</b>\n\n${block}\n\nOne tap is enough — only ${teacher} will see your answer.`,
    optOut: "🔕 Don't ask me after classes",
    thanks: (teacher) =>
      `🙏 <b>Thank you!</b>\n\nIf you'd like, write a few words for ${teacher} — just send them here in the next couple of hours.`,
    thanksBad: (teacher) =>
      `🙏 <b>Thank you for being honest.</b>\n\nWhat could be better? Write it here in the next couple of hours — only ${teacher} will read it.`,
    toast: 'Thank you 🌿',
    commentSaved: (teacher) => `🌿 Passed on to ${teacher}. Thank you!`,
    optedOut: "🌿 Got it — I won't ask after classes anymore.",
    gone: 'This question is no longer active',
    teacherNote: (student, mood, className, comment) =>
      `💬 <b>${student}</b> about ${className}: ${mood}\n\n<i>${comment}</i>`,
  },

  commands: {
    start: 'Welcome & open the app',
    schedule: 'Class schedule',
    my: 'My bookings',
  },
  application: {
    approvedBy: (n) => `✅ Approved by ${n}`,
    rejectedBy: (n) => `✖️ Declined by ${n}`,
    already: (ok) => (ok ? 'Already approved' : 'Already declined'),
    notAllowed: 'Only studio admins and admins of the studio group can do this',
  },
  weather: {
    line: (w) => `${weatherEmoji(w.code)} ${w.tempC}° · wind ${w.windKmh} km/h · rain ${w.rainPct}%` + (w.sunset ? ` · sunset ${w.sunset}` : ''),
    bring: '🧴 Bring water and a towel — and a warm layer if it’s cool.',
    bad: '⚠️ The forecast isn’t great — keep an eye on messages from your teacher.',
  },
};
