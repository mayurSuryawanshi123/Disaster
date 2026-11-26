export type AlertLang = "mr" | "en";

export const MARATHI_SMS_MAX_UNITS = 70;
export const ENGLISH_SMS_MAX_CHARS = 160;

export const HAZARD_LABELS_I18N: Record<AlertLang, Record<string, string>> = {
  mr: {
    flood: "पूर",
    landslide: "भूस्खलन",
    fire: "आग",
    earthquake: "भूकंप",
    cyclone: "चक्रीवादळ",
    heavy_rain: "अतिवृष्टी",
    other: "आपत्ती",
  },
  en: {
    flood: "Flood",
    landslide: "Landslide",
    fire: "Fire",
    earthquake: "Earthquake",
    cyclone: "Cyclone",
    heavy_rain: "Heavy Rain",
    other: "Other Hazard",
  },
};

export const LEVEL_LABELS_I18N: Record<AlertLang, Record<string, string>> = {
  mr: {
    low: "कमी",
    moderate: "मध्यम",
    high: "उच्च",
    critical: "अतिगंभीर",
  },
  en: {
    low: "Low",
    moderate: "Moderate",
    high: "High",
    critical: "Critical",
  },
};

export const UI_PHRASES_I18N = {
  mr: {
    notificationsTitle: "सूचना",
    notificationsSubtitle: "तुमच्या तालुक्यासाठी आणि विभागासाठी आपत्ती सूचना",
    unread: "न वाचलेल्या",
    read: "वाचलेल्या",
    all: "सर्व",
    markRead: "वाचले म्हणून नोंदवा",
    markAllRead: "सर्व वाचले म्हणून नोंदवा",
    noNotifications: "अद्याप कोणत्याही सूचना नाहीत.",
    noUnreadNotifications: "न वाचलेल्या सूचना नाहीत.",
    noReadNotifications: "वाचलेल्या सूचना नाहीत.",
    viewAllNotifications: "सर्व सूचना पहा",
    openNotifications: "सूचना पहा",
    validUntil: "वैधता",
    readAt: "वाचले",
    noteLabel: "टीप",
    simulated: "सराव सूचना",
    cancelled: "रद्द",
    settingsTitle: "सेटिंग्ज",
    settingsSubtitle: "तुमचा तालुका, भाषा आणि सूचना प्राधान्ये निवडा",
    settingsCardTitle: "सूचना प्राधान्ये आणि तालुका",
    settingsCardDesc: "स्थानिक धोक्यांच्या सूचनांसाठी तुमचा तालुका व भाषा निवडा",
    homeTalukaLabel: "मूळ तालुका",
    homeTalukaHelp: "तुमच्या निवडलेल्या तालुक्यासाठी उच्च आणि अतिगंभीर सूचना येथे दिसतील.",
    preferredLanguageLabel: "सूचना व एसएमएस भाषा",
    inAppToggleTitle: "ॲपमधील तालुका सूचना",
    inAppToggleDesc: "तुमच्या तालुक्यात उच्च किंवा अतिगंभीर धोका असल्यास ॲपमध्ये सूचना मिळवा.",
    smsToggleTitle: "अतिगंभीर एसएमएस सूचना",
    smsToggleDesc: "केवळ अतिगंभीर इशाऱ्यांसाठी तुमच्या मोबाईलवर मराठी/इंग्रजी एसएमएस मिळवा.",
    saveSettings: "सेटिंग्ज जतन करा",
    savingSettings: "जतन करत आहे...",
    settingsSaved: "सेटिंग्ज जतन केल्या.",
    registerTitle: "नवीन खाते तयार करा",
    registerSubtitle: "घटना नोंदवण्यासाठी आणि पुणे विभाग सूचना मिळवण्यासाठी नोंदणी करा",
    fullNameLabel: "पूर्ण नाव",
    mobileLabel: "भारतीय मोबाईल क्रमांक",
    mobileHelp: "एसएमएस ओटीपी आणि अतिगंभीर सूचनांसाठी १० अंकी क्रमांक (+91XXXXXXXXXX).",
    selectTalukaPlaceholder: "तुमचा तालुका निवडा...",
    emailLabel: "ईमेल",
    passwordLabel: "पासवर्ड",
    createAccountBtn: "नोंदणी करा",
    creatingAccountBtn: "नोंदणी सुरू आहे...",
    alreadyHaveAccount: "आधीच खाते आहे?",
    signInLink: "साइन इन करा",
    alertSuffix: "इशारा",
    safetyAdvice: "सुरक्षित ठिकाणी जा. DisasterOps ॲप पहा.",
    moderateAdvice: "सतर्क राहा आणि स्थानिक प्रशासनाच्या सूचनांचे पालन करा.",
    etc: "इ.",
  },
  en: {
    notificationsTitle: "Notifications",
    notificationsSubtitle: "In-app hazard alerts for your home taluka and division updates",
    unread: "Unread",
    read: "Read",
    all: "All",
    markRead: "Mark as read",
    markAllRead: "Mark all read",
    noNotifications: "No notifications received yet.",
    noUnreadNotifications: "No unread notifications.",
    noReadNotifications: "No read notifications yet.",
    viewAllNotifications: "View all notifications",
    openNotifications: "Open notifications",
    validUntil: "Valid until",
    readAt: "Read",
    noteLabel: "Note",
    simulated: "Simulated",
    cancelled: "Cancelled",
    settingsTitle: "Settings",
    settingsSubtitle: "Manage your home taluka, language, and alert notification preferences",
    settingsCardTitle: "Alert Preferences & Home Taluka",
    settingsCardDesc: "Choose your home taluka and language for hazard alerts",
    homeTalukaLabel: "Home Taluka",
    homeTalukaHelp: "High and critical alerts issued for this taluka appear in your notifications and active banner.",
    preferredLanguageLabel: "Alert & SMS Language",
    inAppToggleTitle: "In-app taluka alerts",
    inAppToggleDesc: "Receive notifications in the app whenever a High or Critical hazard alert affects your home taluka.",
    smsToggleTitle: "Critical SMS alerts",
    smsToggleDesc: "Receive SMS alerts strictly for Critical alerts. Moderate and High alerts do not send SMS.",
    saveSettings: "Save settings",
    savingSettings: "Saving...",
    settingsSaved: "Settings saved.",
    registerTitle: "Create account",
    registerSubtitle: "Register to report incidents and receive Pune Division alerts",
    fullNameLabel: "Full Name",
    mobileLabel: "Indian Mobile Number",
    mobileHelp: "10-digit Indian mobile (stored as +91XXXXXXXXXX) for SMS 2FA and critical alerts.",
    selectTalukaPlaceholder: "Select your taluka...",
    emailLabel: "Email",
    passwordLabel: "Password",
    createAccountBtn: "Create account",
    creatingAccountBtn: "Creating account...",
    alreadyHaveAccount: "Already have an account?",
    signInLink: "Sign in",
    alertSuffix: "Alert",
    safetyAdvice: "Move to safety. Open the DisasterOps app.",
    moderateAdvice: "Stay alert and follow local authority advisories.",
    etc: "etc.",
  },
} as const;

export function smsUnits(text: string): number {
  return (text || "").length;
}

export function cleanHazards(hazards: string[]): string[] {
  const seen: string[] = [];
  for (const h of hazards) {
    const key = (h || "").trim().toLowerCase();
    if (key && !seen.includes(key)) {
      seen.push(key);
    }
  }
  return seen.length > 0 ? seen : ["other"];
}

export function formatHazardPhrase(hazards: string[], lang: AlertLang = "mr"): string {
  const ordered = cleanHazards(hazards);
  const dict = HAZARD_LABELS_I18N[lang];
  const labels = ordered.map((h) => {
    const label = dict[h] || (lang === "en" ? h.replace(/_/g, " ") : dict.other);
    return lang === "en" ? label.toLowerCase() : label;
  });
  if (labels.length <= 2) return labels.join(", ");
  return `${labels[0]}, ${labels[1]} ${UI_PHRASES_I18N[lang].etc}`;
}

export function formatMarathiSms(
  level: string,
  hazards: string[],
  talukaNameMr: string
): string {
  const levelKey = (level || "critical").trim().toLowerCase();
  const levelMr = LEVEL_LABELS_I18N.mr[levelKey] || LEVEL_LABELS_I18N.mr.critical;
  const ordered = cleanHazards(hazards);
  const taluka = (talukaNameMr || "").trim().replace(/\s+/g, " ") || "पुणे";

  const candidates: string[] = [formatHazardPhrase(ordered, "mr")];
  if (ordered.length > 1) {
    const first = HAZARD_LABELS_I18N.mr[ordered[0]] || "आपत्ती";
    candidates.push(`${first} इ.`);
  }
  candidates.push(HAZARD_LABELS_I18N.mr[ordered[0]] || "आपत्ती");

  for (const haz of candidates) {
    const templates = [
      `${levelMr} ${haz} धोका: ${taluka}. सुरक्षित ठिकाणी जा. DisasterOps ॲप पहा.`,
      `${levelMr} ${haz} धोका: ${taluka}. ॲप पहा.`,
      `${levelMr} ${haz}: ${taluka}. ॲप पहा.`,
      `${haz}: ${taluka}. ॲप पहा.`,
      `${haz}: ${taluka}.`,
    ];
    for (const msg of templates) {
      if (smsUnits(msg) <= MARATHI_SMS_MAX_UNITS) return msg;
    }
  }

  const hazShort = HAZARD_LABELS_I18N.mr[ordered[0]] || "आपत्ती";
  return `${hazShort}: ${taluka}.`.slice(0, MARATHI_SMS_MAX_UNITS);
}

export interface LocalizedTalukaInfo {
  name: string;
  name_mr?: string | null;
}

export interface AlertRenderInput {
  disaster_type: string;
  hazards?: string[] | null;
  level: string;
  taluka_ids?: string[] | null;
  valid_until?: string;
  custom_note?: string | null;
  title?: string | null;
  message?: string | null;
}

export function renderLocalizedAlert(
  alert: AlertRenderInput,
  lang: AlertLang,
  talukaLookup?: Record<string, LocalizedTalukaInfo>
): { title: string; message: string; note: string | null } {
  const orderedHazards = cleanHazards(
    alert.hazards && alert.hazards.length > 0 ? alert.hazards : [alert.disaster_type]
  );
  const lvlKey = (alert.level || "high").toLowerCase();
  const levelLabel = LEVEL_LABELS_I18N[lang][lvlKey] || alert.level;
  const hazardLabel = formatHazardPhrase(orderedHazards, lang);

  const areaNames = (alert.taluka_ids || [])
    .map((tid) => {
      const info = talukaLookup?.[tid];
      if (!info) return null;
      return lang === "mr" ? info.name_mr || info.name : info.name;
    })
    .filter((v): v is string => Boolean(v));

  const areaLabel =
    areaNames.length === 0
      ? lang === "mr"
        ? "पुणे विभाग"
        : "Pune Division"
      : areaNames.length === 1
        ? areaNames[0]
        : areaNames.length === 2
          ? areaNames.join(", ")
          : lang === "mr"
            ? `${areaNames[0]}, ${areaNames[1]} (+${areaNames.length - 2})`
            : `${areaNames[0]}, ${areaNames[1]} (+${areaNames.length - 2} more)`;

  const title =
    lang === "mr"
      ? `${levelLabel} ${hazardLabel} ${UI_PHRASES_I18N.mr.alertSuffix} — ${areaLabel}`
      : `${levelLabel.toUpperCase()} ${hazardLabel} ${UI_PHRASES_I18N.en.alertSuffix} — ${areaLabel}`;

  const advice =
    lvlKey === "critical" || lvlKey === "high"
      ? UI_PHRASES_I18N[lang].safetyAdvice
      : UI_PHRASES_I18N[lang].moderateAdvice;

  const message =
    lang === "mr"
      ? `${areaLabel} मध्ये ${levelLabel} ${hazardLabel} धोका. ${advice}`
      : `${levelLabel} ${hazardLabel} risk in ${areaLabel}. ${advice}`;

  const note = alert.custom_note?.trim() ? alert.custom_note.trim() : null;
  return { title, message, note };
}
