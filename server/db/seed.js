import bcrypt from 'bcryptjs';
import { db } from './database.js';
import { PROPERTY_TYPES } from '../../shared/constants.js';

export function seedDatabase() {
  // 1. Seed property sequences for all 10 property types
  const insertSeq = db.prepare(`
    INSERT OR IGNORE INTO property_sequences (property_type, prefix, last_number)
    VALUES (?, ?, 0)
  `);
  for (const pt of PROPERTY_TYPES) {
    insertSeq.run(pt.value, pt.code);
  }

  // 2. Seed configurable system settings (separated from hardcoded business rules)
  const defaultSettings = [
    ['company_name', 'فيلا لأعمال السمسرة', 'اسم الشركة في الواجهة والمطبوعات', 'general'],
    ['company_activity', 'إدارة العقارات والاستثمارات — الكويت', 'نشاط الشركة في الواجهة والمطبوعات', 'general'],
    ['company_phone', '22458899 / 99887766', 'تليفونات الشركة الرسمية', 'general'],
    ['company_address', 'الكويت - شرق - برج العاصمة التجاري - الدور 14', 'عنوان الشركة في المطبوعات والكتب', 'general'],
    ['company_email', 'villa.kw@hotmail.com', 'البريد الإلكتروني', 'social'],
    ['company_twitter', 'villaa_kw', 'حساب تويتر (X)', 'social'],
    ['company_instagram', 'villa.kw', 'حساب الانستغرام', 'social'],
    ['company_tiktok', 'villa_kw', 'حساب تيكتوك', 'social'],
    ['company_logo', '/villa-logo.png', 'شعار الشركة (اللوغو)', 'general'],
    ['code_pad_length', '4', 'عدد خانات التسلسل الرقمي لرمز العقار', 'numbering'],
    ['stale_alert_days', '30', 'عدد الأيام لإصدار تنبيه عدم التحديث/المتابعة', 'alerts'],
    ['default_commission_rate', '1.0', 'نسبة العمولة الافتراضية (%)', 'commissions'],
    ['default_office_share_percent', '50', 'نسبة المكتب من صافي العمولة (%)', 'commissions'],
    ['default_employee_share_percent', '50', 'نسبة الموظف من صافي العمولة (%)', 'commissions'],
  ];

  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO system_settings (key, value, label, category)
    VALUES (?, ?, ?, ?)
  `);
  for (const row of defaultSettings) {
    insertSetting.run(...row);
  }

  // Check if users already exist
  const userCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  if (userCount > 0) {
    // Ensure demo manager & coordinator exist for quick role switching
    const empHash = bcrypt.hashSync('123456', 10);
    db.prepare(`UPDATE users SET job_role = 'super_admin' WHERE username = 'admin'`).run();
    db.prepare(`INSERT OR IGNORE INTO users (username, password_hash, full_name, role, job_role, phone, can_view_owner_details, is_active) VALUES ('manager', ?, 'فهد السالم (مدير المبيعات)', 'employee', 'sales_manager', '99223344', 1, 1)`).run(empHash);
    db.prepare(`INSERT OR IGNORE INTO users (username, password_hash, full_name, role, job_role, phone, can_view_owner_details, is_active) VALUES ('coord', ?, 'نورة العجمي (سكرتارية)', 'employee', 'coordinator', '99334455', 0, 1)`).run(empHash);
    return;
  }

  const adminHash = bcrypt.hashSync('admin123', 10);
  const empHash = bcrypt.hashSync('123456', 10);

  const insertUser = db.prepare(`
    INSERT INTO users (username, password_hash, full_name, role, job_role, phone, can_view_owner_details, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)
  `);

  const adminId = insertUser.run('admin', adminHash, 'علي (المدير العام)', 'admin', 'super_admin', '99001122', 1).lastInsertRowid;
  const emp1Id = insertUser.run('khaled', empHash, 'خالد العتيبي', 'employee', 'agent', '99112233', 0).lastInsertRowid;
  const emp2Id = insertUser.run('sara', empHash, 'سارة المطيري', 'employee', 'agent', '99445566', 0).lastInsertRowid;
  insertUser.run('manager', empHash, 'فهد السالم (مدير المبيعات)', 'employee', 'sales_manager', '99223344', 1);
  insertUser.run('coord', empHash, 'نورة العجمي (سكرتارية)', 'employee', 'coordinator', '99334455', 0);

  // Cooperating offices
  const insertOffice = db.prepare(`
    INSERT INTO cooperating_offices (office_name, contact_person, phones, covered_areas, default_commission_split, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const office1Id = insertOffice.run(
    'مكتب الديرة العقاري',
    'أبو فهد العنزي',
    JSON.stringify(['99881122', '22443355']),
    JSON.stringify(['حولي', 'السالمية', 'الجابرية', 'الرميثية']),
    50,
    'مكتب متعاون موثوق في العقارات الاستثمارية',
    adminId
  ).lastInsertRowid;

  const office2Id = insertOffice.run(
    'شركة الصفاة للوساطة العقارية',
    'طلال الرشيد',
    JSON.stringify(['66778899']),
    JSON.stringify(['العاصمة', 'ضاحية عبد الله السالم', 'الفيحاء', 'الشامية']),
    40,
    'تخصص قسائم وأراضي سكنية في المناطق الداخلية',
    adminId
  ).lastInsertRowid;

  // Clients
  const insertClient = db.prepare(`
    INSERT INTO clients (full_name, civil_id, phone, secondary_phone, address, client_type, budget_min, budget_max, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const owner1Id = insertClient.run(
    'عبد الله محمد الصباح', '275010101234', '99554433', '22556677',
    'ضاحية عبد الله السالم - ق2', 'owner', null, null,
    'مالك مباشر يفضل التواصل مساءً', adminId
  ).lastInsertRowid;

  const buyer1Id = insertClient.run(
    'ناصر فهد الدوسري', '282051205678', '66112233', '',
    'السرة - ق4', 'buyer', 450000, 650000,
    'يبحث عن قسيمة في السرة أو قرطبة', emp1Id
  ).lastInsertRowid;

  const investor1Id = insertClient.run(
    'شركة المرقاب القابضة', '10045588', '97778888', '22401020',
    'شرق - برج الراية', 'investor', 1200000, 2500000,
    'مستثمر في العمارات الاستثمارية والتجارية', adminId
  ).lastInsertRowid;

  // Client communication log
  db.prepare(`
    INSERT INTO client_communications (client_id, user_id, contact_date, channel, summary, next_followup_date)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(buyer1Id, emp1Id, '2026-11-25', 'call', 'تم عرض قسيمة في السرة وأبدى العميل اهتماماً بالمعاينة', '2026-12-01');

  // Properties (using proper sequences)
  const insertProp = db.prepare(`
    INSERT INTO properties (
      property_code, is_draft, operation_type, property_type,
      governorate, area, block, street, avenue, plot_number,
      area_sqm, dimensions, frontage, setback, site_nature,
      general_specs, technical_specs,
      asking_price, current_offer_price, monthly_income, annual_income, roi_percent,
      source_type, owner_client_id, owner_name_override, owner_phone_override,
      hide_owner_from_staff, cooperating_office_id, office_commission_agreement,
      notes, created_by, created_at, updated_at, last_followup_at, next_followup_date, followup_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // 1. Villa in Surra (V-0001) - Stale > 30 days to showcase alert!
  const p1Id = insertProp.run(
    'V-0001', 0, 'sale', 'villa',
    'العاصمة', 'السرة', '4', '12', '2', '45',
    500, '20 × 25 م', '20 م', '12 م', 'بطن وظهر',
    JSON.stringify({ floors: '3 أدوار وسرداب', rooms: 7, bathrooms: 9, elevator: true, central_ac: true, parking: 6 }),
    JSON.stringify({ building_age: '4 سنوات', finishing: 'سوبر ديلوكس', rented_floor: 'لا يوجد - سكن المالك' }),
    580000, 550000, 0, 0, 0,
    'direct_owner', owner1Id, '', '',
    1, null, '',
    'قسيمة نظيفة جداً مع حديقة ومسبح داخلي - بيانات المالك محجوبة عن الموظفين',
    adminId, '2026-10-15 10:00:00', '2026-10-15 10:00:00', '2026-10-15 10:00:00', '2026-12-02', 'available'
  ).lastInsertRowid;
  db.prepare(`UPDATE property_sequences SET last_number = 1 WHERE property_type = 'villa'`).run();

  db.prepare(`
    INSERT INTO property_offers (property_id, offer_amount, offer_date, bidder_name, notes, recorded_by)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(p1Id, 535000, '2026-10-20', 'عميل مباشر', 'سوم مبدئي غير جاد', adminId);
  db.prepare(`
    INSERT INTO property_offers (property_id, offer_amount, offer_date, bidder_name, notes, recorded_by)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(p1Id, 550000, '2026-11-05', 'ناصر الدوسري', 'سوم جاد وبانتظار رد المالك', emp1Id);

  // 2. Investment Building in Salmiya (B-0001) with income units
  const p2Id = insertProp.run(
    'B-0001', 0, 'sale', 'investment_building',
    'حولي', 'السالمية', '10', 'المغيرة بن شعبة', '', '18',
    750, '25 × 30 م', '25 م', '8 م', 'زاوية',
    JSON.stringify({ floors: '8 أدوار + سرداب + محلين', elevator: true, central_ac: true, parking: 18 }),
    JSON.stringify({ building_floors: 8, total_apartments: 24, occupancy_rate: '95%', license_type: 'استثماري' }),
    1650000, 1580000, 10850, 130200, 7.89,
    'cooperating_office', null, 'ملاك السالمية العقارية', '99881122',
    0, office1Id, 'تقسيم العمولة 50% لفيلا و 50% لمكتب الديرة',
    'مدخول فعلي موثق بعقود إيجار سارية',
    emp1Id, '2026-11-20 12:00:00', '2026-11-26 15:00:00', '2026-11-26 15:00:00', '2026-12-03', 'available'
  ).lastInsertRowid;
  db.prepare(`UPDATE property_sequences SET last_number = 1 WHERE property_type = 'investment_building'`).run();

  const insertUnit = db.prepare(`
    INSERT INTO property_income_units (property_id, unit_category, model_name, unit_count, monthly_rent, area_sqm, rooms_count, bathrooms_count, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertUnit.run(p2Id, 'apartment_model', 'نموذج أ (غرفتين وصالة)', 16, 350, 85, 2, 2, 'مؤجرة بالكامل');
  insertUnit.run(p2Id, 'apartment_model', 'نموذج ب (3 غرف وصالة)', 8, 450, 115, 3, 2, 'شقتان بالدور');
  insertUnit.run(p2Id, 'shop', 'محل تجاري أرضي', 2, 650, 40, null, 1, 'واجهة على الشارع الرئيسي');
  insertUnit.run(p2Id, 'basement', 'سرداب مواقف ومخزن', 1, 350, 600, null, null, 'مؤجر لمستثمر');

  // 3. Land in Abu Fatira (L-0001)
  insertProp.run(
    'L-0001', 0, 'sale', 'land',
    'مبارك الكبير', 'أبو فطيرة', '5', '15', '', '112',
    400, '16 × 25 م', '16 م', '9 م', 'شارع واحد',
    JSON.stringify({ electricity: 'متوفرة', water: 'متوفرة' }),
    JSON.stringify({ land_use: 'سكن خاص', soil_test: 'منجز', build_status: 'أرض فضاء' }),
    315000, 305000, 0, 0, 0,
    'cooperating_office', null, '', '',
    0, office2Id, 'اتفاقية 50/50 عند إتمام البيع',
    'أرض مستوية قريبة من الخدمات',
    emp2Id, '2026-11-24 09:30:00', '2026-11-24 09:30:00', '2026-11-24 09:30:00', '2026-12-05', 'negotiating'
  );
  db.prepare(`UPDATE property_sequences SET last_number = 1 WHERE property_type = 'land'`).run();

  // 4. Draft property (no property_code!)
  insertProp.run(
    null, 1, 'rent', 'ownership_apartment',
    'حولي', 'الشعب', '8', '4', '', '22',
    160, '', '', '', 'شارع واحد',
    JSON.stringify({ rooms: 3, bathrooms: 3, maid_room: true }),
    JSON.stringify({ floor_number: 5, sea_view: true }),
    850, null, 0, 0, 0,
    'direct_owner', owner1Id, '', '',
    0, null, '',
    'مسودة بانتظار استكمال الصور من المالك',
    emp1Id, '2026-11-28 14:00:00', '2026-11-28 14:00:00', '2026-11-28 14:00:00', null, 'available'
  );

  // Client Requests for Smart Matching
  const insertReq = db.prepare(`
    INSERT INTO client_requests (client_id, operation_type, property_type, preferred_governorates, preferred_areas, budget_min, budget_max, min_area_sqm, notes, status, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
  `);
  insertReq.run(
    buyer1Id, 'sale', 'villa',
    JSON.stringify(['العاصمة']), JSON.stringify(['السرة', 'قرطبة', 'اليرموك']),
    450000, 620000, 400, 'يفضل بطن وظهر أو زاوية', emp1Id
  );
  insertReq.run(
    investor1Id, 'sale', 'investment_building',
    JSON.stringify(['حولي', 'العاصمة']), JSON.stringify(['السالمية', 'حولي', 'بنيد القار']),
    1200000, 2000000, 600, 'عائد لا يقل عن 7%', adminId
  );

  // Sample Deal
  db.prepare(`
    INSERT INTO deals (deal_number, property_id, client_id, cooperating_office_id, employee_id, deal_type, deal_value, commission_rate, total_commission, office_share, employee_share, cooperating_office_share, commission_status, deal_date, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'DEAL-2026-001', p2Id, investor1Id, office1Id, emp1Id,
    'sale', 1600000, 1.0, 16000, 4000, 4000, 8000,
    'pending', '2026-11-27', 'صفقة مبدئية بانتظار توقيع العقد النهائي'
  );

  // Sample Appointments
  db.prepare(`
    INSERT INTO appointments (property_id, client_id, employee_id, title, appointment_type, scheduled_at, status, notes)
    VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
  `).run(p1Id, buyer1Id, emp1Id, 'معاينة قسيمة السرة V-0001', 'viewing', '2026-11-30 16:30', 'العميل سيحضر مع المهندس');
}
