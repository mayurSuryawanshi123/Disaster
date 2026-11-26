-- ==============================================================================
-- DisasterOps Demo Seed Data: Shelters, Resource Stock & Rescue Teams
-- File: supabase/seed/demo_resources.sql
--
-- All seeded shelters and rescue teams use the "Demo: " name prefix so they
-- can be cleanly identified and removed:
--   DELETE FROM public.rescue_teams WHERE name LIKE 'Demo:%';
--   DELETE FROM public.shelters WHERE name LIKE 'Demo:%';
-- ==============================================================================

-- 1. Seed 8 Demo Shelters across Pune Division
WITH shelter_seed (
    district_name,
    taluka_name,
    name,
    address,
    lat,
    lon,
    capacity,
    current_occupancy,
    contact_name,
    contact_phone,
    has_food,
    has_water,
    has_medical
) AS (
    VALUES
        ('Pune', 'Pune City', 'Demo: Shivajinagar Civic Relief Camp', 'PMC School No. 12, Shivajinagar, Pune', 18.5308, 73.8475, 250, 60, 'Suresh Deshmukh', '+919822001101', true, true, true),
        ('Pune', 'Mulshi', 'Demo: Mulshi Valley School Shelter', 'Zilla Parishad High School, Paud, Mulshi', 18.5260, 73.6110, 120, 105, 'Anjali Kulkarni', '+919822001102', true, true, false),
        ('Pune', 'Baramati', 'Demo: Baramati Community Hall', 'MIDC Cultural Bhavan, Baramati', 18.1552, 74.5782, 180, 40, 'Prakash Jagtap', '+919822001103', true, true, true),
        ('Satara', 'Karad', 'Demo: Karad Preeti Sangam Relief Center', 'Taluka Sports Complex, Karad, Satara', 17.2898, 74.1845, 200, 175, 'Vikas Chavan', '+919822001104', true, true, true),
        ('Satara', 'Mahabaleshwar', 'Demo: Mahabaleshwar Hilltop Shelter', 'Municipal Transit Hall, Mahabaleshwar', 17.9245, 73.6592, 80, 80, 'Meena Shinde', '+919822001105', true, true, false),
        ('Sangli', 'Miraj', 'Demo: Miraj Railway Relief Camp', 'Station Road Community Center, Miraj, Sangli', 16.8275, 74.6458, 300, 90, 'Rajendra Patil', '+919822001106', true, true, true),
        ('Solapur', 'Pandharpur', 'Demo: Pandharpur Bhima Transit Camp', 'Bhakt Niwas Sector B, Pandharpur, Solapur', 17.6768, 75.3274, 220, 55, 'Mahesh Bhosale', '+919822001107', true, true, false),
        ('Kolhapur', 'Karvir', 'Demo: Kolhapur Panchganga Stadium Camp', 'Khasbag Maidan Pavilion, Karvir, Kolhapur', 16.6962, 74.2289, 350, 110, 'Sunita Pawar', '+919822001108', true, true, true)
)
INSERT INTO public.shelters (
    name,
    taluka_id,
    address,
    lat,
    lon,
    capacity,
    current_occupancy,
    contact_name,
    contact_phone,
    has_food,
    has_water,
    has_medical,
    is_active
)
SELECT
    s.name,
    t.id,
    s.address,
    s.lat,
    s.lon,
    s.capacity,
    s.current_occupancy,
    s.contact_name,
    s.contact_phone,
    s.has_food,
    s.has_water,
    s.has_medical,
    true
FROM shelter_seed s
JOIN public.districts d ON d.name = s.district_name
JOIN public.talukas t ON t.district_id = d.id AND t.name = s.taluka_name
WHERE NOT EXISTS (
    SELECT 1 FROM public.shelters existing WHERE existing.name = s.name
);

-- 2. Seed Resource Stock across 5 Talukas (one primary hub per district)
WITH stock_seed (district_name, taluka_name, resource_name, quantity_available) AS (
    VALUES
        -- Pune City hub
        ('Pune', 'Pune City', 'Food Packets', 1200),
        ('Pune', 'Pune City', 'Drinking Water', 5000),
        ('Pune', 'Pune City', 'First-Aid Kits', 140),
        ('Pune', 'Pune City', 'Blankets', 600),
        ('Pune', 'Pune City', 'Tents', 45),
        ('Pune', 'Pune City', 'Life Jackets', 80),
        ('Pune', 'Pune City', 'Rescue Boats', 12),
        ('Pune', 'Pune City', 'Stretchers', 35),
        ('Pune', 'Pune City', 'Torches', 150),
        ('Pune', 'Pune City', 'Ambulances', 8),
        ('Pune', 'Pune City', 'Tarpaulins', 220),
        ('Pune', 'Pune City', 'Generators', 14),

        -- Karad hub (Satara)
        ('Satara', 'Karad', 'Food Packets', 800),
        ('Satara', 'Karad', 'Drinking Water', 3200),
        ('Satara', 'Karad', 'First-Aid Kits', 65),
        ('Satara', 'Karad', 'Blankets', 300),
        ('Satara', 'Karad', 'Life Jackets', 40),
        ('Satara', 'Karad', 'Rescue Boats', 6),
        ('Satara', 'Karad', 'Torches', 75),
        ('Satara', 'Karad', 'Generators', 5),

        -- Miraj hub (Sangli)
        ('Sangli', 'Miraj', 'Food Packets', 650),
        ('Sangli', 'Miraj', 'Drinking Water', 2500),
        ('Sangli', 'Miraj', 'First-Aid Kits', 15),
        ('Sangli', 'Miraj', 'Tents', 18),
        ('Sangli', 'Miraj', 'Life Jackets', 50),
        ('Sangli', 'Miraj', 'Rescue Boats', 8),
        ('Sangli', 'Miraj', 'Ambulances', 4),

        -- Pandharpur hub (Solapur)
        ('Solapur', 'Pandharpur', 'Food Packets', 500),
        ('Solapur', 'Pandharpur', 'Drinking Water', 4000),
        ('Solapur', 'Pandharpur', 'Blankets', 200),
        ('Solapur', 'Pandharpur', 'Tarpaulins', 90),
        ('Solapur', 'Pandharpur', 'Stretchers', 12),
        ('Solapur', 'Pandharpur', 'Generators', 4),

        -- Karvir hub (Kolhapur)
        ('Kolhapur', 'Karvir', 'Food Packets', 950),
        ('Kolhapur', 'Karvir', 'Drinking Water', 3500),
        ('Kolhapur', 'Karvir', 'First-Aid Kits', 90),
        ('Kolhapur', 'Karvir', 'Life Jackets', 110),
        ('Kolhapur', 'Karvir', 'Rescue Boats', 14),
        ('Kolhapur', 'Karvir', 'Tents', 30),
        ('Kolhapur', 'Karvir', 'Torches', 120),
        ('Kolhapur', 'Karvir', 'Ambulances', 6)
)
INSERT INTO public.resource_stock (resource_type_id, taluka_id, quantity_available)
SELECT
    rt.id,
    t.id,
    ss.quantity_available
FROM stock_seed ss
JOIN public.districts d ON d.name = ss.district_name
JOIN public.talukas t ON t.district_id = d.id AND t.name = ss.taluka_name
JOIN public.resource_types rt ON rt.name = ss.resource_name
ON CONFLICT (resource_type_id, taluka_id) DO UPDATE
SET quantity_available = EXCLUDED.quantity_available,
    updated_at = now();

-- 3. Seed 5 Demo Rescue Teams across Pune Division
WITH team_seed (district_name, taluka_name, name, member_count, speciality, status, lat, lon) AS (
    VALUES
        ('Pune', 'Pune City', 'Demo: Alpha Flood Response', 8, 'Swift-water & urban flood rescue', 'available'::team_status, 18.5246, 73.8562),
        ('Pune', 'Mulshi', 'Demo: Bravo Ghat Landslide Unit', 6, 'Landslide & ghat rope rescue', 'available'::team_status, 18.5030, 73.5170),
        ('Satara', 'Karad', 'Demo: Charlie Koyna Boat Squad', 10, 'Boat evacuation & river rescue', 'available'::team_status, 17.2915, 74.1810),
        ('Sangli', 'Miraj', 'Demo: Delta Krishna Medical Unit', 7, 'Medical triage & shelter evacuation', 'available'::team_status, 16.8325, 74.6400),
        ('Kolhapur', 'Karvir', 'Demo: Echo Panchganga Rapid Unit', 9, 'Heavy rain & flood evacuation', 'available'::team_status, 16.7068, 74.2412)
)
INSERT INTO public.rescue_teams (
    name,
    taluka_id,
    member_count,
    speciality,
    status,
    lat,
    lon,
    is_active
)
SELECT
    ts.name,
    t.id,
    ts.member_count,
    ts.speciality,
    ts.status,
    ts.lat,
    ts.lon,
    true
FROM team_seed ts
JOIN public.districts d ON d.name = ts.district_name
JOIN public.talukas t ON t.district_id = d.id AND t.name = ts.taluka_name
WHERE NOT EXISTS (
    SELECT 1 FROM public.rescue_teams existing WHERE existing.name = ts.name
);
