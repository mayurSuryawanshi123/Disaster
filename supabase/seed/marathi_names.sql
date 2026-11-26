-- Proofread by a Marathi speaker before use
-- ==============================================================================
-- DisasterOps Marathi Geography Seed: Pune Division (5 Districts, 58 Talukas)
-- File: supabase/seed/marathi_names.sql
-- Depends on: 003_seed_talukas.sql, 008_alerts.sql
-- ==============================================================================

-- 1. Seed Marathi names for the 5 Districts of Pune Division
UPDATE public.districts AS d
SET name_mr = v.name_mr
FROM (
    VALUES
        ('Pune', 'पुणे'),
        ('Satara', 'सातारा'),
        ('Sangli', 'सांगली'),
        ('Solapur', 'सोलापूर'),
        ('Kolhapur', 'कोल्हापूर')
) AS v(name, name_mr)
WHERE d.name = v.name;

-- 2. Seed Marathi names for all 58 Talukas of Pune Division
WITH taluka_mr (district_name, taluka_name, name_mr) AS (
    VALUES
        -- Pune District (14 talukas)
        ('Pune', 'Haveli', 'हवेली'),
        ('Pune', 'Pune City', 'पुणे शहर'),
        ('Pune', 'Mulshi', 'मुळशी'),
        ('Pune', 'Bhor', 'भोर'),
        ('Pune', 'Maval', 'मावळ'),
        ('Pune', 'Velhe', 'वेल्हे'),
        ('Pune', 'Purandar', 'पुरंदर'),
        ('Pune', 'Baramati', 'बारामती'),
        ('Pune', 'Indapur', 'इंदापूर'),
        ('Pune', 'Daund', 'दौंड'),
        ('Pune', 'Shirur', 'शिरूर'),
        ('Pune', 'Khed', 'खेड'),
        ('Pune', 'Ambegaon', 'आंबेगाव'),
        ('Pune', 'Junnar', 'जुन्नर'),

        -- Satara District (11 talukas)
        ('Satara', 'Satara', 'सातारा'),
        ('Satara', 'Koregaon', 'कोरेगाव'),
        ('Satara', 'Wai', 'वाई'),
        ('Satara', 'Mahabaleshwar', 'महाबळेश्वर'),
        ('Satara', 'Jaoli', 'जावळी'),
        ('Satara', 'Patan', 'पाटण'),
        ('Satara', 'Karad', 'कराड'),
        ('Satara', 'Khatav', 'खटाव'),
        ('Satara', 'Man', 'माण'),
        ('Satara', 'Phaltan', 'फलटण'),
        ('Satara', 'Khandala', 'खंडाळा'),

        -- Sangli District (10 talukas)
        ('Sangli', 'Miraj', 'मिरज'),
        ('Sangli', 'Tasgaon', 'तासगाव'),
        ('Sangli', 'Kavathe Mahankal', 'कवठे महांकाळ'),
        ('Sangli', 'Jat', 'जत'),
        ('Sangli', 'Khanapur', 'खानापूर'),
        ('Sangli', 'Atpadi', 'आटपाडी'),
        ('Sangli', 'Palus', 'पलूस'),
        ('Sangli', 'Walwa', 'वाळवा'),
        ('Sangli', 'Shirala', 'शिराळा'),
        ('Sangli', 'Kadegaon', 'कडेगाव'),

        -- Solapur District (11 talukas)
        ('Solapur', 'North Solapur', 'उत्तर सोलापूर'),
        ('Solapur', 'South Solapur', 'दक्षिण सोलापूर'),
        ('Solapur', 'Akkalkot', 'अक्कलकोट'),
        ('Solapur', 'Barshi', 'बार्शी'),
        ('Solapur', 'Karmala', 'करमाळा'),
        ('Solapur', 'Madha', 'माढा'),
        ('Solapur', 'Malshiras', 'माळशिरस'),
        ('Solapur', 'Mangalvedha', 'मंगळवेढा'),
        ('Solapur', 'Pandharpur', 'पंढरपूर'),
        ('Solapur', 'Sangola', 'सांगोला'),
        ('Solapur', 'Mohol', 'मोहोळ'),

        -- Kolhapur District (12 talukas)
        ('Kolhapur', 'Karvir', 'करवीर'),
        ('Kolhapur', 'Panhala', 'पन्हाळा'),
        ('Kolhapur', 'Shahuwadi', 'शाहूवाडी'),
        ('Kolhapur', 'Radhanagari', 'राधानगरी'),
        ('Kolhapur', 'Kagal', 'कागल'),
        ('Kolhapur', 'Hatkanangale', 'हातकणंगले'),
        ('Kolhapur', 'Shirol', 'शिरोळ'),
        ('Kolhapur', 'Gaganbawada', 'गगनबावडा'),
        ('Kolhapur', 'Bhudargad', 'भुदरगड'),
        ('Kolhapur', 'Gadhinglaj', 'गडहिंग्लज'),
        ('Kolhapur', 'Ajra', 'आजरा'),
        ('Kolhapur', 'Chandgad', 'चंदगड')
)
UPDATE public.talukas AS t
SET name_mr = m.name_mr
FROM taluka_mr m
JOIN public.districts d ON d.name = m.district_name
WHERE t.district_id = d.id
  AND t.name = m.taluka_name;
