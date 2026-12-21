import { plural } from './plural.js';
import { weatherEmoji } from './weatherEmoji.js';
import type { Messages } from './types.js';

/** «שעה» / «שעתיים» / «3 שעות» / «דקה» / «30 דקות» */
function span(min: number): string {
  if (min % 60 === 0) {
    const h = min / 60;
    return plural('he', h, { one: 'שעה', two: 'שעתיים', other: `${h} שעות` });
  }
  return plural('he', min, { one: 'דקה', other: `${min} דקות` });
}

/** Префикс מ־/כ־ пишется слитно со словом и через макаф — с цифрой. */
const prefixed = (prefix: string, s: string) => (/^\d/.test(s) ? `${prefix}־${s}` : `${prefix}${s}`);

export const he: Messages = {
  buttons: {
    openSchedule: 'מערכת השיעורים',
    openScheduleWelcome: 'למערכת השיעורים ✨',
    viewMyBookings: 'ההרשמות שלי',
    manageBooking: 'ניהול ההרשמה',
    manageBookings: 'ההרשמות שלי',
    findAnotherClass: 'מציאת שיעור אחר',
    findAClass: 'מציאת שיעור',
    bookNow: 'להרשמה עכשיו',
    openTeacherStudio: 'פתיחת Teacher Studio',
    approve: '✅ לאשר',
    reject: '✖️ לדחות',
    openApplications: 'לפתוח בקשות',
    whoIsComing: 'מי נרשם',
    openMyYogi: 'לפתוח את היוגי שלי',
    openTheApp: 'פתיחת האפליקציה',
    imComing: 'אגיע 🙏',
    youreComing: '✓ נתראה בשיעור',
    cantMakeIt: 'לא אוכל להגיע',
    yesRelease: 'כן, לשחרר את המקום',
    keepSpot: 'להשאיר את המקום',
    addToCalendar: '📅 הוספה ליומן',
    faqWhere: '📍 איפה מתרגלים',
    faqPrices: '💳 מחירים',
    faqContact: '💬 לפנות לסטודיו',
    groupChat: '💬 לצ׳אט הקבוצה',
    bookThisClass: 'להירשם לשיעור ✨',
  },

  block: {
    duration: (min) =>
      min >= 1440 && min % 1440 === 0
        ? `${min / 1440} ימים`
        : min >= 120
          ? `${Math.floor(min / 60)} שע׳${min % 60 ? ` ${min % 60} דק׳` : ''}`
          : `${min} דק׳`,
    withTeacher: (teacher) => `עם ${teacher}`,
    price: (ils) => (ils === 0 ? '🎁 <b>שיעור חינם</b>' : `💳 ₪${ils}`),
  },

  dm: {
    bookingConfirmed: (block, reminderMin) =>
      `✨ <b>נרשמתם בהצלחה!</b>\n\n${block}\n\n` +
      `נשלח לכם תזכורת עדינה ${span(reminderMin)} לפני השיעור. נתראה על המזרן 🌿`,
    bookingCancelled: (block) =>
      `🍃 <b>המקום שלכם שוחרר</b>\n\n${block}\n\n` +
      `הכול בסדר — החיים קורים. נשמח לראות אתכם בשיעור אחר בקרוב.`,
    reminder: (block, minutes, withButtons) => {
      const h = Math.round(minutes / 60);
      const when = minutes >= 90 ? `בעוד ${prefixed('כ', span(h * 60))}` : `בעוד ${span(minutes)}`;
      return (
        `🌤 <b>תזכורת עדינה — השיעור שלכם מתחיל ${when}</b>\n\n${block}\n\n` +
        `קחו איתכם מים, הגיעו כמה דקות מוקדם כדי להתמקם בנחת, ואת כל השאר השאירו לנו. ` +
        (withButtons
          ? `לחצו <b>אגיע</b> כדי שנדע לחכות לכם — או שחררו את המקום אם התוכניות השתנו, כדי שמישהו מרשימת ההמתנה יוכל להצטרף.`
          : `לא תוכלו להגיע? שחררו את המקום כדי שמישהו אחר יוכל להצטרף 🙏`)
      );
    },
    classCancelled: (block, reason) =>
      `🍂 <b>השיעור בוטל</b>\n\n${block}${reason}\n\n` +
      `אנחנו מצטערים מאוד על השינוי. בחרו מועד אחר במערכת השיעורים — המזרן שלכם מחכה.`,
    classRescheduled: (block) =>
      `🔄 <b>לשיעור שלכם נקבע מועד חדש</b>\n\n${block}\n\n` +
      `ההרשמה שלכם נשמרה. אם המועד החדש לא מתאים לכם, אפשר לשחרר את המקום באפליקציה.`,
    classMoved: (block) =>
      `📍 <b>השיעור שלכם עבר למקום חדש</b>\n\n${block}\n\n` +
      `ההרשמה שלכם נשמרה. אם המקום החדש לא מתאים לכם, אפשר לשחרר את המקום באפליקציה.`,
    waitlistBooked: (block) =>
      `🎉 <b>התפנה מקום — נרשמתם!</b>\n\n${block}\n\n` +
      `הגיע תורכם ברשימת ההמתנה, אז רשמנו אתכם אוטומטית. ` +
      `בכל זאת לא תוכלו להגיע? שחררו את המקום באפליקציה כדי שהבאים בתור יוכלו להצטרף 🙏`,
    spotOpen: (block) =>
      `✨ <b>בדיוק התפנה מקום</b>\n\n${block}\n\n` +
      `השיעור מתחיל בקרוב, אז המקום יישמר למי שיירשם ראשון. רוצים אותו? לחצו למטה 🌿`,
    followNewClass: (teacher, block, n) =>
      (n > 1 ? `🌿 <b>${teacher} הוסיפו ${n} שיעורים חדשים</b>\n\nהראשון מביניהם:\n\n${block}` : `🌿 <b>שיעור חדש עם ${teacher}</b>\n\n${block}`) +
      `\n\nאתם עוקבים אחרי ${teacher}, אז אנחנו מעדכנים אתכם ראשונים. כדאי להירשם כל עוד יש מקום.`,
    followSubstitute: (teacher, block) =>
      `🔁 <b>${teacher} מעבירים את השיעור הזה</b>\n\n${block}\n\nאתם עוקבים אחרי ${teacher}, אז חשבנו שתרצו לדעת.`,
    payTo: (note, deposit) =>
      `\n\n💳 <b>התשלום ישירות למורה</b>` +
      (deposit ? ` (מקדמה של ₪${deposit} שומרת את המקום)` : ``) +
      `:\n${note}`,
    teacherBooked: (s, block, c) => `🌿 <b>הרשמה חדשה: ${s}</b>\n\n${block}\n\n${c}`,
    teacherCancelled: (s, block, c) => `↩️ <b>${s} ביטלו את ההרשמה</b>\n\n${block}\n\n${c}`,
    teacherFromWaitlist: (s, block, c) => `🔁 <b>${s} קיבלו מקום מרשימת ההמתנה</b>\n\n${block}\n\n${c}`,
    teacherCounts: (b, cap, unpaid) => `👥 נרשמו <b>${b}/${cap}</b>` + (unpaid ? ` · 💳 עוד לא שילמו: <b>${unpaid}</b>` : ``),
    teacherDigest: (lines, n, people) =>
      `🌙 <b>מחר יש לכם ${n === 1 ? 'שיעור אחד' : `${n} שיעורים`}</b> · ${people} נרשמו\n\n${lines.join('\n')}\n\nערב טוב — נתראה על המזרן 🌿`,
    teacherMessage: (sender, block, text) => `💬 <b>הודעה מ־${sender}</b>\n\n${text}\n\n<i>לגבי ההרשמה שלכם:</i>\n${block}`,
    paymentReceived: (teacher, block) => `✅ <b>${teacher}: התשלום התקבל</b>\n\n${block}\n\nנתראה על המזרן 🌿`,
    teacherWelcome: (studio) =>
      `🪷 <b>ברוכים הבאים לצוות המורים של ${studio}!</b>\n\n` +
      `ה־<b>Teacher Studio</b> שלכם פתוח עכשיו באפליקציה: הוסיפו שיעורים בחופים, בפארקים ובסטודיו האהובים עליכם, ` +
      `ראו מי מגיע, ושתפו פירוקי תנוחות ב־Asana Lab.\n\nאנחנו כל כך שמחים שאתם כאן 🤍`,
    teacherApplication: (a) =>
      `🧘 <b>בקשה חדשה להצטרף כמורה</b>\n\n<b>${a.name}</b> · ${a.profile}\n🎨 ${a.styles}\n🗣 ${a.languages}` + (a.experience ? `\n📜 ${a.experience}` : '') + `\n\n${a.about}`,
    applicationReceived: (studio) =>
      `🌿 <b>הבקשה נשלחה!</b>\n\nתודה שאתם רוצים ללמד ב־${studio}. צוות הסטודיו יעבור עליה בקרוב ויענה כאן בטלגרם.`,
    applicationRejected: (studio) =>
      `🍃 <b>לגבי הבקשה שלכם</b>\n\nתודה שפניתם ל־${studio}. כרגע אנחנו לא מצרפים מורים חדשים — נשמח לראות אתכם על המזרן, ואפשר להגיש שוב בהמשך.`,
    yogiLevelUp: (level, unlocked, practices) =>
      `✨ <b>היוגי שלך הגיע לרמה ${level}!</b>\n\n` +
      `תרגולים בסטודיו ובמדיטציה: ${practices}. כל אחד מהם נחשב.` +
      (unlocked.length ? `\n\n<b>חדש בארון הבגדים:</b>\n` + unlocked.map((x) => `• ${x}`).join('\n') + `\n\nהיכנסו ללשונית «יוגי» כדי למדוד 🌿` : `\n\nכל הכבוד, להמשיך כך 🌿`),
    yogiRewards: {
      2: 'מזרני שקיעה ולבנדר, סרט לשיער',
      3: 'טופ קצר, מכנסי התרחבות, צבעי בגדים חדשים וצמידי חרוזים',
      4: 'צמה, תלתלים, שני קוקיות וצבעי שיער חדשים',
      5: 'עגילי חישוק ופרח לוטוס',
      6: 'סט הזהב וצמידי רגל מזהב',
      7: 'מאלה — חרוזי מדיטציה עם ציצית',
      8: 'מזרנים בצבע טרקוטה ואוקיינוס',
      9: 'צ׳וקר — שרשרת זהב עם סהר',
      10: 'נרות ליד המזרן',
      11: 'בגדים בצבע שזיף וטחב',
      12: 'צמידי זהב דקים',
      13: 'קערה מזמרת',
      14: 'שיער בצבע נחושת ופלטינה',
      15: 'זר פרחים',
      16: 'קטורת עם עשן עדין',
      17: 'צמידי זהב לזרוע',
      18: 'עציץ בכלי טרקוטה',
      19: 'מזרנים אינדיגו ופריחה',
      20: 'קריסטלים: אמטיסט, קוורץ שקוף וקוורץ ורוד',
      21: 'בגדים בצבע ורד וחצות',
      22: 'קשת זהב עם אבן ירוקה',
      23: 'עיניים בצבע זהב וטורקיז',
      24: 'פנסי נייר',
      25: 'מאלה זהב מעץ סנדל',
      26: 'שיער לילך וטורקיז',
      27: 'מזרנים פנינה ולילה',
      28: 'בגדים בצבע זעפרן ואזמרגד',
      29: 'עלי ורדים סביב המזרן',
      30: 'לוטוס הזהב — הפרס הגבוה ביותר 🙏',
    },
  },

  bot: {
    welcome: (studio) =>
      `🙏 <b>ברוכים הבאים ל־${studio}</b>\n\n` +
      `עיינו בשיעורי השבוע, שריינו מקום בלחיצה אחת, ואנחנו נשלח לכם תזכורת עדינה לפני תחילת השיעור.` +
      `\n\nהמזרן שלכם מחכה 🌿`,
    inviteAlready: (studio) => `🪷 אתם כבר חלק מהצוות של ${studio} — ה־Teacher Studio שלכם מחכה באפליקציה.`,
    inviteInvalid: '🍃 קישור ההזמנה הזה אינו תקף. בקשו מהסטודיו קישור חדש.',
    inviteExpired: '🍃 תוקף קישור ההזמנה הזה פג. בקשו מהסטודיו קישור חדש.',
    inviteUsed: '🍃 כבר נעשה שימוש בקישור ההזמנה הזה. בקשו מהסטודיו קישור חדש.',
    schedule: 'זה מה שמחכה לכם על המזרן בשבועיים הקרובים:',
    myEmpty: 'עדיין אין לכם שיעורים קרובים. מצאו שיעור שמרגיש לכם נכון 🌿',
    myTitle: 'השיעורים הקרובים שלכם',
    cancelledByStudio: 'בוטל על ידי הסטודיו',
    fallback: 'אפשר לעיין במערכת השיעורים ולהירשם לשיעור ממש כאן 👇',
    myMore: (n) => `…ועוד ${n} באפליקציה.`,
    faqWhereTitle: '📍 <b>איפה מתרגלים</b>',
    faqWhereEmpty: 'המקום מופיע בכל שיעור באפליקציה — פתחו שיעור כדי לראות מפה.',
    faqPrices: ({ classMin, classMax, eventMin, free }) =>
      '💳 <b>מחירים</b>\n\n' +
      (classMin != null ? `• שיעורים: ${classMin === classMax ? `₪${classMin}` : `₪${classMin}–₪${classMax}`}\n` : '') +
      (eventMin != null ? `• סדנאות ואירועים: החל מ־₪${eventMin}\n` : '') +
      (free ? '• יש שיעורים בחינם — מסומנים ב־🎁 במערכת\n' : '') +
      '\nהמחיר המדויק מופיע בכל שיעור באפליקציה. התשלום ישירות למורה או בכרטיסייה, אם יש לכם.',
    faqContact: (hasGroup) =>
      '💬 <b>לפנות לסטודיו</b>\n\n' +
      (hasGroup ? 'כתבו לנו בצ׳אט הקבוצה — הצוות והמורים עונים שם.' : 'שאלו את המורה בשיעור הקרוב.'),
    inlineSwitch: 'לשתף שיעור',
    inlineEmpty: 'אין שיעורים מתאימים',
    inlineInvite: 'באים איתי ליוגה?',
    inlineSpots: (free) => (free <= 0 ? 'מלא — אפשר להצטרף לרשימת ההמתנה' : free === 1 ? 'נשאר מקום אחד' : `נשארו ${free} מקומות`),
  },

  reminder: {
    notYours: 'הכפתור הזה לא מיועד לכם 🙂',
    askRelease: 'לשחרר את המקום? מישהו מרשימת ההמתנה יוכל לתפוס אותו.',
    askReleaseLate: (min) =>
      `השיעור מתחיל בעוד פחות ${prefixed('מ', span(min))}, ולכן זה ייחשב ביטול מאוחר. לשחרר את המקום?`,
    released: (block) =>
      `🍃 <b>המקום שלכם שוחרר</b>\n\n${block}\n\n` +
      `תודה שעדכנתם — כך מישהו אחר יוכל לתרגל. נשמח לראות אתכם בשיעור אחר בקרוב.`,
    releasedToast: 'המקום שוחרר 🙏',
    toast: (code, deadlineMin) => {
      switch (code) {
        case 'confirmed': return 'נפלא — נתראה על המזרן 🌿';
        case 'kept': return 'המקום שלכם שמור 🌿';
        case 'booking-missing': return 'ההרשמה הזו כבר לא קיימת';
        case 'booking-inactive': return 'ההרשמה הזו כבר לא פעילה';
        case 'class-cancelled': return 'השיעור הזה בוטל';
        case 'class-started': return 'השיעור כבר התחיל';
        case 'not-booked': return 'אינכם רשומים לשיעור הזה';
        case 'cancel-deadline': return `אפשר לבטל הרשמה עד ${span(deadlineMin)} לפני השיעור`;
        case 'error': return 'משהו השתבש — נסו שוב באפליקציה';
      }
    },
  },

  feedback: {
    ask: (block, teacher) =>
      `🌿 <b>איך היה התרגול אתמול?</b>\n\n${block}\n\nמספיקה לחיצה אחת — רק ${teacher} יראו את התשובה.`,
    optOut: '🔕 לא לשאול אחרי שיעורים',
    thanks: (teacher) =>
      `🙏 <b>תודה!</b>\n\nאם תרצו, כתבו כמה מילים ל${teacher} — פשוט שלחו אותן כאן בשעתיים הקרובות.`,
    thanksBad: (teacher) =>
      `🙏 <b>תודה על הכנות.</b>\n\nמה אפשר לשפר? כתבו כאן בשעתיים הקרובות — רק ${teacher} יקראו.`,
    toast: 'תודה 🌿',
    commentSaved: (teacher) => `🌿 העברנו ל${teacher}. תודה!`,
    optedOut: '🌿 בסדר, לא אשאל יותר אחרי שיעורים.',
    gone: 'השאלה הזו כבר לא פעילה',
    teacherNote: (student, mood, className, comment) =>
      `💬 <b>${student}</b> על ${className}: ${mood}\n\n<i>${comment}</i>`,
  },

  commands: {
    start: 'ברוכים הבאים ופתיחת האפליקציה',
    schedule: 'מערכת השיעורים',
    my: 'ההרשמות שלי',
  },
  application: {
    approvedBy: (n) => `✅ אושר — ${n}`,
    rejectedBy: (n) => `✖️ נדחה — ${n}`,
    already: (ok) => (ok ? 'הבקשה כבר אושרה' : 'הבקשה כבר נדחתה'),
    notAllowed: 'רק מנהלי הסטודיו ומנהלי הקבוצה יכולים לעשות זאת',
  },
  weather: {
    line: (w) => `${weatherEmoji(w.code)} ${w.tempC}° · רוח ${w.windKmh} קמ״ש · גשם ${w.rainPct}%` + (w.sunset ? ` · שקיעה ${w.sunset}` : ''),
    bring: '🧴 הביאו מים ומגבת, ואם קריר — משהו חם.',
    bad: '⚠️ התחזית לא מזהירה — עקבו אחרי הודעות מהמורה.',
  },
};
