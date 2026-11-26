-- ==============================================================================
-- DisasterOps Seed Data: Pune Division Districts & Talukas (Maharashtra)
-- File: supabase/migrations/003_seed_talukas.sql
--
-- NOTE: Taluka headquarters coordinates (lat, lon) and elevations (elevation_m)
-- are best-effort approximations and should be verified against official
-- Survey of India / Maharashtra revenue records before production calibration.
-- ==============================================================================

-- 1. Insert the 5 Districts of Pune Division
INSERT INTO public.districts (name)
VALUES
    ('Pune'),
    ('Satara'),
    ('Sangli'),
    ('Solapur'),
    ('Kolhapur')
ON CONFLICT (name) DO NOTHING;

-- 2. Insert all 58 Talukas mapped to their respective Districts
WITH seed_data (district_name, taluka_name, lat, lon, is_ghat, river_basin, seismic_zone, elevation_m, notes) AS (
    VALUES
        -- Pune District (14 talukas)
        ('Pune', 'Haveli', 18.4636, 73.9255, false, 'Mula-Mutha', 'III', 560, 'Peri-urban taluka surrounding Pune City; Mutha and Mula drainage'),
        ('Pune', 'Pune City', 18.5204, 73.8567, false, 'Mula-Mutha', 'III', 560, 'Urban core at Mula-Mutha confluence; urban flash-flood prone'),
        ('Pune', 'Mulshi', 18.5011, 73.5131, true, 'Mula-Mutha', 'III', 650, 'Western Ghats heavy rainfall zone; Mulshi dam catchment'),
        ('Pune', 'Bhor', 18.1494, 73.8414, true, 'Nira', 'III', 590, 'Ghat foothills and Bhatghar dam catchment'),
        ('Pune', 'Maval', 18.7537, 73.4057, true, 'Mula-Mutha', 'III', 625, 'Lonavala-Khandala ghat corridor; high monsoon rainfall and landslide risk'),
        ('Pune', 'Velhe', 18.2932, 73.6352, true, 'Mula-Mutha', 'III', 720, 'Steep Sahyadri terrain; Panshet and Varasgaon catchments'),
        ('Pune', 'Purandar', 18.2830, 74.0315, false, 'Nira', 'III', 735, 'Saswad plateau and Karha sub-basin'),
        ('Pune', 'Baramati', 18.1517, 74.5767, false, 'Nira', 'III', 540, 'Eastern semi-arid plains along Nira/Karha'),
        ('Pune', 'Indapur', 18.1135, 75.0258, false, 'Bhima', 'III', 525, 'Ujani backwaters and Bhima-Nira confluence zone'),
        ('Pune', 'Daund', 18.4647, 74.5786, false, 'Bhima', 'III', 530, 'Bhima river plains; downstream of Pune urban releases'),
        ('Pune', 'Shirur', 18.8271, 74.3747, false, 'Ghod', 'III', 545, 'Ghod-Bhima plains in north-eastern Pune district'),
        ('Pune', 'Khed', 18.8555, 73.8819, true, 'Bhima', 'III', 610, 'Rajgurunagar and Bhimashankar western slopes; Bhama-Askhed catchment'),
        ('Pune', 'Ambegaon', 19.0439, 73.8336, true, 'Ghod', 'III', 660, 'Dimbhe dam and Bhimashankar Sahyadri ghat zone'),
        ('Pune', 'Junnar', 19.2089, 73.8744, true, 'Ghod', 'III', 690, 'Kukadi-Mina valleys and Naneghat/Malshej ghat slopes'),

        -- Satara District (11 talukas)
        ('Satara', 'Satara', 17.6805, 74.0183, false, 'Krishna', 'III', 742, 'District headquarters on upper Krishna-Venna basin'),
        ('Satara', 'Koregaon', 17.7016, 74.1628, false, 'Krishna', 'III', 655, 'Krishna-Vasna valley east of Satara'),
        ('Satara', 'Wai', 17.9535, 73.8936, true, 'Krishna', 'III', 718, 'Upper Krishna valley below Panchgani-Mahabaleshwar plateau; Dhom dam'),
        ('Satara', 'Mahabaleshwar', 17.9237, 73.6586, true, 'Krishna', 'III', 1353, 'High-altitude Sahyadri plateau; extreme monsoon rainfall & landslide zone'),
        ('Satara', 'Jaoli', 17.7689, 73.8294, true, 'Krishna', 'III', 810, 'Medha & Kas plateau; Venna-Koyna upper catchment'),
        ('Satara', 'Patan', 17.3728, 73.9006, true, 'Koyna', 'IV', 585, 'Koyna dam & reservoir zone; Seismic Zone IV'),
        ('Satara', 'Karad', 17.2894, 74.1817, false, 'Koyna', 'IV', 566, 'Krishna-Koyna Preeti Sangam confluence; flood-prone and Seismic Zone IV'),
        ('Satara', 'Khatav', 17.6531, 74.3647, false, 'Other', 'III', 710, 'Yerala sub-basin rain-shadow area'),
        ('Satara', 'Man', 17.7082, 74.5442, false, 'Other', 'III', 680, 'Dahiwadi drought-prone eastern Satara'),
        ('Satara', 'Phaltan', 17.9896, 74.4326, false, 'Nira', 'III', 568, 'Nira right-bank plains'),
        ('Satara', 'Khandala', 18.0669, 74.0209, false, 'Nira', 'III', 630, 'Khambatki ghat northern approach and Nira valley'),

        -- Sangli District (10 talukas)
        ('Sangli', 'Miraj', 16.8302, 74.6425, false, 'Krishna', 'III', 554, 'Krishna river plains; Sangli-Miraj urban flood zone'),
        ('Sangli', 'Tasgaon', 17.0324, 74.6022, false, 'Other', 'III', 580, 'Yerala-Agrani transitional plains'),
        ('Sangli', 'Kavathe Mahankal', 17.0074, 74.8595, false, 'Other', 'III', 610, 'Agrani sub-basin semi-arid belt'),
        ('Sangli', 'Jat', 17.0494, 75.2153, false, 'Other', 'III', 630, 'Easternmost Sangli plateau bordering Karnataka'),
        ('Sangli', 'Khanapur', 17.2564, 74.7213, false, 'Other', 'III', 670, 'Vita plateau; Yerala upper-middle reach'),
        ('Sangli', 'Atpadi', 17.4201, 74.9377, false, 'Other', 'III', 645, 'Man river / drought-prone north-east Sangli'),
        ('Sangli', 'Palus', 17.0956, 74.4494, false, 'Krishna', 'III', 560, 'Krishna alluvial plains downstream of Karad'),
        ('Sangli', 'Walwa', 17.0504, 74.3247, false, 'Warna', 'IV', 565, 'Islampur & Krishna-Warna confluence; flood-prone and Seismic Zone IV'),
        ('Sangli', 'Shirala', 16.9854, 74.1322, true, 'Warna', 'IV', 605, 'Chandoli/Warna dam catchment; high ghat rain and Seismic Zone IV'),
        ('Sangli', 'Kadegaon', 17.3016, 74.3316, false, 'Krishna', 'III', 595, 'Krishna-Yerala interfluve'),

        -- Solapur District (11 talukas)
        ('Solapur', 'North Solapur', 17.6599, 75.9064, false, 'Bhima', 'III', 458, 'Solapur city & Sina sub-basin plains'),
        ('Solapur', 'South Solapur', 17.5236, 75.8758, false, 'Bhima', 'III', 445, 'Bhima-Sina confluence zone'),
        ('Solapur', 'Akkalkot', 17.5226, 76.2054, false, 'Bhima', 'III', 460, 'Bori-Bhima eastern border plains'),
        ('Solapur', 'Barshi', 18.2347, 75.6929, false, 'Bhima', 'III', 515, 'Sina upper-middle catchment on Balaghat edge'),
        ('Solapur', 'Karmala', 18.4044, 75.1970, false, 'Bhima', 'III', 540, 'Ujani reservoir northern shore'),
        ('Solapur', 'Madha', 18.0277, 75.5125, false, 'Bhima', 'III', 505, 'Sina-Bhima central Solapur plains'),
        ('Solapur', 'Malshiras', 17.8555, 74.9102, false, 'Nira', 'III', 525, 'Nira-Bhima western Solapur'),
        ('Solapur', 'Mangalvedha', 17.5105, 75.4480, false, 'Bhima', 'III', 465, 'Man-Bhima southern plains'),
        ('Solapur', 'Pandharpur', 17.6793, 75.3312, false, 'Bhima', 'III', 468, 'Chandrabhaga (Bhima) river flood corridor downstream of Ujani'),
        ('Solapur', 'Sangola', 17.4347, 75.1935, false, 'Other', 'III', 515, 'Man river dryland plains'),
        ('Solapur', 'Mohol', 17.8132, 75.6419, false, 'Bhima', 'III', 475, 'Sina-Bhima central corridor'),

        -- Kolhapur District (12 talukas)
        ('Kolhapur', 'Karvir', 16.7050, 74.2433, false, 'Panchganga', 'III', 569, 'Kolhapur city; Panchganga flood plain'),
        ('Kolhapur', 'Panhala', 16.8114, 74.1072, false, 'Panchganga', 'III', 845, 'Hill fort ridge between Warna and Kasari valleys'),
        ('Kolhapur', 'Shahuwadi', 16.9056, 73.9478, true, 'Warna', 'IV', 640, 'Amba ghat & Warna upper catchment; Seismic Zone IV'),
        ('Kolhapur', 'Radhanagari', 16.4106, 73.9922, true, 'Panchganga', 'III', 620, 'Radhanagari & Dajipur ghat; Bhogawati dam extreme rain'),
        ('Kolhapur', 'Kagal', 16.5784, 74.3156, false, 'Panchganga', 'III', 555, 'Dudhganga-Vedganga valley'),
        ('Kolhapur', 'Hatkanangale', 16.7441, 74.4325, false, 'Panchganga', 'III', 550, 'Ichalkaranji & lower Panchganga flood zone'),
        ('Kolhapur', 'Shirol', 16.7376, 74.6078, false, 'Krishna', 'III', 540, 'Narsobachi Wadi; Panchganga-Krishna confluence flood zone'),
        ('Kolhapur', 'Gaganbawada', 16.5446, 73.8350, true, 'Panchganga', 'III', 670, 'Karul/Bhuibawada ghats; highest rainfall taluka in Maharashtra'),
        ('Kolhapur', 'Bhudargad', 16.2564, 74.1422, false, 'Panchganga', 'III', 610, 'Gargoti & Vedganga upper valley'),
        ('Kolhapur', 'Gadhinglaj', 16.2289, 74.3496, false, 'Other', 'III', 625, 'Hiranyakeshi river valley'),
        ('Kolhapur', 'Ajra', 16.1204, 74.2096, true, 'Other', 'III', 655, 'Amboli-Ajra Sahyadri foothills; Hiranyakeshi headwaters'),
        ('Kolhapur', 'Chandgad', 15.9464, 74.1795, true, 'Other', 'IV', 700, 'Tilari-Amboli ghat zone; Ghataprabha/Tamraparni & Seismic Zone IV')
)
INSERT INTO public.talukas (
    district_id,
    name,
    lat,
    lon,
    is_ghat,
    river_basin,
    seismic_zone,
    elevation_m,
    notes
)
SELECT
    d.id,
    s.taluka_name,
    s.lat,
    s.lon,
    s.is_ghat,
    s.river_basin,
    s.seismic_zone,
    s.elevation_m,
    s.notes
FROM seed_data s
JOIN public.districts d ON d.name = s.district_name
ON CONFLICT (district_id, name) DO UPDATE SET
    lat = EXCLUDED.lat,
    lon = EXCLUDED.lon,
    is_ghat = EXCLUDED.is_ghat,
    river_basin = EXCLUDED.river_basin,
    seismic_zone = EXCLUDED.seismic_zone,
    elevation_m = EXCLUDED.elevation_m,
    notes = EXCLUDED.notes;
