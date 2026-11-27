// IMPORTANT: Verify every telephone number against official Maharashtra state and district government sources before submission.

export interface EmergencyNumberEntry {
  id: string;
  number: string;
  labelEn: string;
  labelMr: string;
  scopeEn: string;
  scopeMr: string;
  primary?: boolean;
}

export const EMERGENCY_NUMBERS: EmergencyNumberEntry[] = [
  {
    id: "er-112",
    number: "112",
    labelEn: "National Emergency Response (ERSS)",
    labelMr: "राष्ट्रीय आपत्कालीन क्रमांक (ERSS)",
    scopeEn: "All life-threatening emergencies (24x7)",
    scopeMr: "सर्व जीवघेण्या आपत्तींसाठी (२४x७)",
    primary: true,
  },
  {
    id: "er-108",
    number: "108",
    labelEn: "Ambulance & Medical Emergency",
    labelMr: "रुग्णवाहिका व वैद्यकीय मदत",
    scopeEn: "Maharashtra Emergency Medical Services",
    scopeMr: "महाराष्ट्र आपत्कालीन वैद्यकीय सेवा",
  },
  {
    id: "er-101",
    number: "101",
    labelEn: "Fire Brigade",
    labelMr: "अग्निशमन दल",
    scopeEn: "Fire and structural rescue",
    scopeMr: "आग व बचाव कार्य",
  },
  {
    id: "er-100",
    number: "100",
    labelEn: "Police Control Room",
    labelMr: "पोलीस नियंत्रण कक्ष",
    scopeEn: "Law enforcement & immediate rescue coordination",
    scopeMr: "कायदा व सुव्यवस्था आणि तात्काळ मदत",
  },
  {
    id: "sdma-1070",
    number: "1070",
    labelEn: "Maharashtra State Disaster Control Room",
    labelMr: "राज्य आपत्ती व्यवस्थापन नियंत्रण कक्ष",
    scopeEn: "State EOC helpline (verify official listing)",
    scopeMr: "राज्य आपत्कालीन कक्ष (अधिकृत क्रमांकाची खात्री करा)",
  },
  {
    id: "ddma-1077",
    number: "1077",
    labelEn: "District Disaster Control Room (DDMA)",
    labelMr: "जिल्हा आपत्ती नियंत्रण कक्ष (DDMA)",
    scopeEn: "Pune / Satara / Sangli / Solapur / Kolhapur collectorate toll-free (verify locally)",
    scopeMr: "पुणे / सातारा / सांगली / सोलापूर / कोल्हापूर जिल्हाधिकारी कार्यालय (खात्री करा)",
  },
  {
    id: "pune-ddma",
    number: "020-26123371",
    labelEn: "Pune District Control Room",
    labelMr: "पुणे जिल्हा आपत्ती नियंत्रण कक्ष",
    scopeEn: "District Collectorate EOC, Pune (verify official source)",
    scopeMr: "जिल्हाधिकारी कार्यालय, पुणे (अधिकृत स्रोतावरून खात्री करा)",
  },
];
