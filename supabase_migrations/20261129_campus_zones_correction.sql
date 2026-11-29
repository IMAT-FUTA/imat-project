-- Campus zones correction 2026-11-29: replace the invented zone list with
-- FUTA's real geography (Obanla vs Obakekere, named halls, three gates).
-- Renames keep the same zone ids, so defect/member links survive.
-- Workshop Area becomes Lecture Theatres & Auditoria (it had no defects);
-- its workshops are covered by the Obanla Academic Core + Obakekere zones.

UPDATE campus_zones SET name = 'Obanla Academic Core — Schools & Library', description = 'School buildings for SOC, SLS, SPS, SEMS, SET, SESE, SIMME, SAAT, SLIT and SBMS/CHS, the (former SEET) Engineering building, Albert Ilemobade Library, SAAT/SEET libraries, DRC/CRC and the Engineering Central Workshop.' WHERE id = '89ea0cf2-8501-4b6f-9e64-de31b33bda45';
UPDATE campus_zones SET name = 'Senate & Administration — Obanla', description = 'Senate Building and New Senate Building, Student Affairs Division (behind T.I. Francis Auditorium) and central admin offices around the roundabout.' WHERE id = '3a32c4e1-63bb-4c40-8bc0-c25b6319bb20';
UPDATE campus_zones SET name = 'Obanla Student Residential — Malu Road Halls', description = 'Jibowu Hall (+ Annexes 1–3), Jadesola, Adeniyi, Adeboye, Awosika, FUTASCOOP, Abiola and Oba Adesida halls along Malu Road.' WHERE id = '7f0386d3-9cc7-48f0-ac3b-8bc47b3e48d2';
UPDATE campus_zones SET name = 'Obakekere — South Gate / Mini Campus', description = 'South Gate, Akindeko Hall and Bisi Balogun Postgraduate Hall, Junior Staff Quarters, Works Section, staff primary/secondary schools, Great Hall, Printing Press, Physics/Chemistry/Microbiology and FAT/EWM/CSP labs, Agricultural/Mechanical/FWT workshops and the old (closed) Health Centre.' WHERE id = 'c5422a80-bacc-4f8f-aa4e-b0abd62f20c3';
UPDATE campus_zones SET name = 'North Gate & Obanla Entrance', description = 'North Gate on the Akure–Owo Expressway (A122), the entrance roundabout, shuttle/tricycle park and gate security post.' WHERE id = '9f4250ff-8200-4dff-8f65-83d74073105e';
UPDATE campus_zones SET name = 'Sports Complex', description = 'FUTA Sports Complex: Main Pitch (stadium + running track), Mini Pitch, basketball, volleyball, tennis, handball and table-tennis courts, Indoor Sport House and the Gym, opposite the Obafemi Awolowo Auditorium.' WHERE id = '44afb4b0-cb7f-496b-a5bc-7a6ad8a8e7aa';
UPDATE campus_zones SET name = 'Staff Quarters — Obanla (Senior)', description = 'Senior Staff Quarters off Staff Quarters Road, Obanla (Junior Staff Quarters are in the Obakekere zone).' WHERE id = 'fe79a024-5538-444f-8814-cfe5289fe13e';
UPDATE campus_zones SET name = 'Lecture Theatres & Auditoria', description = 'LT1, LT2, 2-in-1 and 3-in-1 Lecture Theatres, FBN and ETF Lecture Theatres, 1000-Seater Theatre, SOC Lecture Theatre, T.I. Francis Auditorium, Obafemi Awolowo Auditorium (2,500) and Hilltop Auditorium / CCE halls.' WHERE id = 'fc436740-b30b-4358-8b27-435967cf3179';

INSERT INTO campus_zones (name, description, zone_area_factor) VALUES
  ('Student Life & Commercial — SUB / Aluta Market', 'Student Union Building (SUB), Aluta Market, banks and ATMs (Wema, FirstBank, GTBank, UBA, Zenith), University Bookshop, FUTA Bakery, printing shops and food outlets.', 3),
  ('Health Centre & Worship', 'New FUTA Clinic on Malu/Oduduwa Road, Chapel of Faith (opposite CRC, Obanla) and FUTA Central Mosque (Obanla), plus LT2 Mosque.', 3),
  ('Teaching & Research Farm, Botanical Garden & Wildlife Park', 'SAAT Teaching and Research Farm (crops, fish farm, cattle ranch, poultry, feed mill, greenhouses), Botanical Garden / Akure Tech Hub, Prof. T.A. Afolayan Wildlife Park and the CRET solar plant, between Obanla and Obakekere.', 2),
  ('West Gate & Apatapiti Access', 'West Gate and its approach road toward Apatapiti.', 2);

-- Defect moves + title fixes (wrong zone names embedded in the old records).
UPDATE defects SET campus_zone_id = 'fc436740-b30b-4358-8b27-435967cf3179', title = 'Damaged lecture hall ceiling' WHERE id = 'DEF-8227CD';
UPDATE defects SET title = 'Cracked hostel wall in the Malu Road halls' WHERE id = 'DEF-34A7F3';
UPDATE defects SET title = 'Pothole on campus road near North Gate', description = REPLACE(description, 'by the Main Gate', 'by the North Gate') WHERE id = 'DEF-3F58B6';
UPDATE defects SET title = 'Cracked walkway slab near the Obanla academic core', description = REPLACE(description, 'near the Academic Block', 'near the Obanla academic core') WHERE id = 'DEF-CEFBB6';
UPDATE defects SET title = 'Broken classroom door' WHERE id = 'DEF-20E5DE';

-- Evidence descriptions + titles that named the old zones.
UPDATE evidence_gallery SET description = REPLACE(description, 'in Hostel Zone A', 'in the Malu Road halls') WHERE id = '2111c045-a0d7-4b94-be8c-0b2abfc7aa7b';
UPDATE evidence_gallery SET description = REPLACE(description, 'in the Academic Block lecture hall', 'in the lecture hall') WHERE id = 'aaf6102e-8add-475e-a973-51fca3a8bf7e';
UPDATE evidence_gallery SET title = 'Pothole near the North Gate — patched' WHERE id = 'b5df1b8a-0b27-4e21-a51f-e37386cf6757';

-- Published test article that named the old zone.
UPDATE announcements SET title = 'Walkway Repairs Begin at the Obanla Academic Core', body = REPLACE(body, 'near the Academic Block', 'near the Obanla academic core') WHERE id = '2d56cbbd-82df-4490-af96-15e4ae65fa9f';
