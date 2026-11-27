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
  const safeDict = UI_PHRASES_I18N[lang] || UI_PHRASES_I18N.mr;
  const safeLevels = LEVEL_LABELS_I18N[lang] || LEVEL_LABELS_I18N.mr;
  const orderedHazards = cleanHazards(
    Array.isArray(alert?.hazards) && alert.hazards.length > 0
      ? alert.hazards
      : [alert?.disaster_type || "other"]
  );
  const lvlKey = String(alert?.level || "high").toLowerCase();
  const levelLabel = safeLevels[lvlKey] || String(alert?.level || "High");
  const hazardLabel = formatHazardPhrase(orderedHazards, lang);

  const talukaIds = Array.isArray(alert?.taluka_ids) ? alert.taluka_ids : [];
  const areaNames = talukaIds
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
      ? `${levelLabel} ${hazardLabel} ${safeDict.alertSuffix} — ${areaLabel}`
      : `${levelLabel.toUpperCase()} ${hazardLabel} ${safeDict.alertSuffix} — ${areaLabel}`;

  const advice =
    lvlKey === "critical" || lvlKey === "high"
      ? safeDict.safetyAdvice
      : safeDict.moderateAdvice;

  const message =
    lang === "mr"
      ? `${areaLabel} मध्ये ${levelLabel} ${hazardLabel} धोका. ${advice}`
      : `${levelLabel} ${hazardLabel} risk in ${areaLabel}. ${advice}`;

  const note =
    typeof alert?.custom_note === "string" && alert.custom_note.trim()
      ? alert.custom_note.trim()
      : null;
  return { title, message, note };
}

export function withLang(href: string, lang: AlertLang): string {
  const sep = href.includes("?") ? "&" : "?";
  return `${href}${sep}lang=${lang}`;
}

export const SOS_TYPE_LABELS_I18N: Record<AlertLang, Record<string, string>> = {
  mr: {
    flood: "पूर",
    landslide: "भूस्खलन",
    fire: "आग",
    medical: "वैद्यकीय मदत",
    trapped_person: "अडकलेली व्यक्ती",
    other: "इतर आपत्ती",
  },
  en: {
    flood: "Flood",
    landslide: "Landslide",
    fire: "Fire",
    medical: "Medical Emergency",
    trapped_person: "Trapped Person",
    other: "Other Emergency",
  },
};

export interface HazardSafetyGuide {
  hazard: string;
  doList: string[];
  avoidList: string[];
}

export const SAFETY_TIPS_I18N: Record<AlertLang, Record<string, HazardSafetyGuide>> = {
  mr: {
    flood: {
      hazard: "flood",
      doList: [
        "पाणी वाढत असल्यास त्वरित उंच आणि सुरक्षित ठिकाणी जा.",
        "पिण्याचे शुद्ध पाणी, कोरडे अन्न, टॉर्च व महत्त्वाची कागदपत्रे सोबत ठेवा.",
        "विद्युत पुरवठा आणि गॅस बंद करा.",
      ],
      avoidList: [
        "वाहत्या पाण्यातून चालत किंवा वाहन चालवत जाऊ नका.",
        "विजेच्या खांबांजवळ किंवा मोकळ्या तारांजवळ जाऊ नका.",
      ],
    },
    landslide: {
      hazard: "landslide",
      doList: [
        "डोंगरउतारावर तडे किंवा आवाज जाणवल्यास त्वरित सुरक्षित मोकळ्या जागी जा.",
        "स्थानिक प्रशासन व एनडीआरएफच्या सूचनांचे पालन करा.",
      ],
      avoidList: [
        "दरडी कोसळण्याचा धोका असलेल्या रस्त्यांवरून प्रवास टाळा.",
        "पावसाळ्यात घसरत्या उताराखाली थांबू नका.",
      ],
    },
    fire: {
      hazard: "fire",
      doList: [
        "लगेच इमारतीबाहेर पडा आणि १०१ किंवा ११२ वर कळवा.",
        "धूर असल्यास नाक-तोंड ओल्या कापडाने झाकून खाली वाकून बाहेर पडा.",
      ],
      avoidList: [
        "लिफ्टचा वापर करू नका; पायऱ्यांचा वापर करा.",
        "आग विझवण्याचा धोकादायक प्रयत्न एकट्याने करू नका.",
      ],
    },
    earthquake: {
      hazard: "earthquake",
      doList: [
        "भूकंपादरम्यान मजबूत टेबलाखाली 'झुका, झाका आणि धरून ठेवा' (Drop, Cover, Hold).",
        "कंपन थांबल्यावर मोकळ्या मैदानात शांतपणे बाहेर पडा.",
      ],
      avoidList: [
        "भिंती, काचा, कपाटे व विजेच्या तारांपासून दूर राहा.",
        "अफवांवर विश्वास ठेवू नका.",
      ],
    },
    cyclone: {
      hazard: "cyclone",
      doList: [
        "घराची दारे-खिडक्या घट्ट बंद ठेवा आणि सुरक्षित पक्क्या घरात किंवा निवारा केंद्रात थांबा.",
        "मोबाईल चार्ज ठेवा आणि अधिकृत हवामान सूचना ऐका.",
      ],
      avoidList: [
        "वादळात झाडांखाली किंवा कच्च्या छताखाली थांबू नका.",
        "बाहेर पडणे टाळा.",
      ],
    },
    heavy_rain: {
      hazard: "heavy_rain",
      doList: [
        "सखल भागात राहणाऱ्यांनी निवारा केंद्राची माहिती जवळ ठेवा.",
        "नदी, नाले व पुलांवरील पाणी पातळीकडे लक्ष ठेवा.",
      ],
      avoidList: [
        "पाण्याखाली गेलेल्या पुलावरून किंवा रस्त्यावरून जाऊ नका.",
        "वीज कडाडताना उघड्यावर किंवा झाडाखाली उभे राहू नका.",
      ],
    },
  },
  en: {
    flood: {
      hazard: "flood",
      doList: [
        "Move to higher ground immediately if water levels start rising.",
        "Keep drinking water, torch, medicines, and vital documents ready.",
        "Turn off main electricity and gas valves before leaving.",
      ],
      avoidList: [
        "Do not walk, swim, or drive through moving floodwater.",
        "Stay away from submerged power lines and poles.",
      ],
    },
    landslide: {
      hazard: "landslide",
      doList: [
        "Evacuate immediately if you notice cracks on slopes or unusual rumbling.",
        "Follow district administration and ghat road closure advisories.",
      ],
      avoidList: [
        "Avoid travel on vulnerable ghat corridors during intense rain.",
        "Do not shelter at the base of steep saturated slopes.",
      ],
    },
    fire: {
      hazard: "fire",
      doList: [
        "Evacuate calmly and call 101 or 112 right away.",
        "Stay low under smoke and cover nose/mouth with a damp cloth.",
      ],
      avoidList: [
        "Never use elevators during a fire.",
        "Do not re-enter the building until cleared by fire responders.",
      ],
    },
    earthquake: {
      hazard: "earthquake",
      doList: [
        "Drop, Cover under sturdy furniture, and Hold on until shaking stops.",
        "Move calmly to an open outdoor area away from buildings afterwards.",
      ],
      avoidList: [
        "Stay away from windows, tall shelves, and overhead power lines.",
        "Do not use lifts or spread unverified rumors.",
      ],
    },
    cyclone: {
      hazard: "cyclone",
      doList: [
        "Secure doors/windows and remain inside a sturdy structure or shelter.",
        "Keep emergency battery packs charged and monitor IMD updates.",
      ],
      avoidList: [
        "Do not take shelter under trees or weak tin roofs during high gusts.",
        "Avoid unnecessary outdoor travel until winds subside.",
      ],
    },
    heavy_rain: {
      hazard: "heavy_rain",
      doList: [
        "Check nearby open shelters if you live in waterlogging-prone areas.",
        "Monitor local river and nalla water levels.",
      ],
      avoidList: [
        "Never cross flooded bridges, causeways, or waterlogged roads.",
        "Avoid standing under isolated trees during lightning.",
      ],
    },
  },
};

export const PUBLIC_UI_I18N = {
  mr: {
    portalTitle: "पुणे विभाग सार्वजनिक आपत्ती माहिती पोर्टल",
    portalSubtitle: "लॉगिनशिवाय थेट धोका स्थिती, निवारा केंद्रे, हवामान अंदाज व आपत्कालीन मदत",
    signIn: "साइन इन",
    navHome: "मुख्यपृष्ठ",
    navMap: "नकाशा",
    navRisk: "धोका पातळी",
    navShelters: "निवारा केंद्रे",
    navAlerts: "सूचना",
    navSafety: "सुरक्षा मार्गदर्शन",
    navSos: "आपत्कालीन मदत (SOS)",
    lifeNotice:
      "जीवघेण्या आपत्कालीन परिस्थितीत तात्काळ ११२ वर कॉल करा. हे पोर्टल २४x७ निरीक्षण केले जात नाही.",
    dataUpdatedPrefix: "माहिती अद्यतन:",
    activeAlertsHeading: "सक्रिय आपत्ती सूचना",
    earlierAlertsHeading: "मागील ७ दिवसांतील सूचना",
    noActiveAlerts: "सध्या कोणतीही सक्रिय सार्वजनिक सूचना नाही.",
    highestRiskHeading: "सध्या सर्वाधिक धोका असलेले तालुके",
    quickActionsHeading: "तात्काळ सेवा",
    actionFindShelter: "जवळचे निवारा केंद्र शोधा",
    actionRiskMap: "धोका नकाशा पहा",
    actionReportSos: "आपत्कालीन मदत नोंदवा (SOS)",
    actionSafetyNumbers: "आपत्कालीन क्रमांक व सुरक्षा",
    criticalLabel: "अतिगंभीर",
    highLabel: "उच्च",
    moderateLabel: "मध्यम",
    lowLabel: "कमी",
    talukasLabel: "तालुके",
    forecastHorizon: "पुढील २४–७२ तास",
    infoBadge: "माहितीपूर्ण (स्थिर धोका)",
    cycloneIndirectNote: "अप्रत्यक्ष प्रभाव (पुणे विभाग किनारपट्टीपासून दूर आहे)",
    weatherHeading: "हवामान आणि पुढील २४–७२ तास अंदाज",
    nearbySheltersHeading: "जिल्ह्यातील खुली निवारा केंद्रे",
    verifiedIncidentsHeading: "पडताळलेल्या घटना (अंदाजे स्थान)",
    safetyTipsHeading: "सुरक्षा उपाययोजना",
    findNearestBtn: "जवळचे निवारा केंद्र शोधा",
    privacyNoteGeolocation:
      "गोपनीयता टीप: अंतर केवळ तुमच्या ब्राउझरमध्ये मोजले जाते. तुमचे स्थान सर्व्हरवर पाठवले किंवा जतन केले जात नाही.",
    directionsLink: "Google Maps दिशा",
    listViewLabel: "यादी स्वरूपात पहा",
    mapViewLabel: "नकाशा पहा",
  },
  en: {
    portalTitle: "Pune Division Public Disaster Portal",
    portalSubtitle: "No-login hazard status, open shelters, 24–72h forecasts, and emergency guidance",
    signIn: "Sign in",
    navHome: "Overview",
    navMap: "Risk Map",
    navRisk: "Risk Table",
    navShelters: "Shelters",
    navAlerts: "Alerts",
    navSafety: "Safety & 112",
    navSos: "Report SOS",
    lifeNotice:
      "For life-threatening emergencies call 112 immediately. This portal is not monitored 24x7.",
    dataUpdatedPrefix: "Data updated",
    activeAlertsHeading: "Active Public Alerts",
    earlierAlertsHeading: "Earlier Alerts (Last 7 Days)",
    noActiveAlerts: "No active public alerts right now.",
    highestRiskHeading: "Highest Risk Right Now",
    quickActionsHeading: "Quick Actions",
    actionFindShelter: "Find Nearest Shelter",
    actionRiskMap: "View Risk Map",
    actionReportSos: "Report Emergency (SOS)",
    actionSafetyNumbers: "Emergency Numbers & Safety",
    criticalLabel: "Critical",
    highLabel: "High",
    moderateLabel: "Moderate",
    lowLabel: "Low",
    talukasLabel: "talukas",
    forecastHorizon: "Next 24-72 hours",
    infoBadge: "Information (static hazard)",
    cycloneIndirectNote: "Indirect influence (inland division)",
    weatherHeading: "Weather & Next 24-72 Hours Forecast",
    nearbySheltersHeading: "Open Shelters in District",
    verifiedIncidentsHeading: "Recent Verified Incidents (Coarse Location)",
    safetyTipsHeading: "Safety Tips for Elevated Hazards",
    findNearestBtn: "Find nearest shelter",
    privacyNoteGeolocation:
      "Privacy note: Distance is computed client-side only in your browser. Your coordinates are never sent to the server, stored, or logged.",
    directionsLink: "Directions (Google Maps)",
    listViewLabel: "List view",
    mapViewLabel: "Map view",
  },
} as const;
